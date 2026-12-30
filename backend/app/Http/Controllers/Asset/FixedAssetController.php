<?php

namespace App\Http\Controllers\Asset;

use App\Http\Controllers\BaseController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Fixed asset register. Assets themselves are kept through the generic table
 * API; this controller holds the actions that must not be done from the
 * browser: moving an asset, disposing of it, and running depreciation for a
 * period so the same period is never charged twice.
 */
class FixedAssetController extends BaseController
{
    public function show(Request $request, string $id)
    {
        $asset = DB::table('fixed_assets')->where('id', $id)->first();
        if (!$asset) {
            return $this->error('Asset not found.', 404);
        }

        return $this->success($this->asset($id));
    }

    /** Move an asset to another location, department or custodian. */
    public function transfer(Request $request, string $id)
    {
        $data = $request->validate([
            'movement_date' => ['required', 'date'],
            'to_location' => ['nullable', 'string', 'max:200'],
            'to_custodian' => ['nullable', 'string', 'max:150'],
            'department' => ['nullable', 'string', 'max:150'],
            'reference_no' => ['nullable', 'string', 'max:100'],
            'reason' => ['nullable', 'string', 'max:300'],
        ]);

        $asset = DB::table('fixed_assets')->where('id', $id)->first();
        if (!$asset) {
            return $this->error('Asset not found.', 404);
        }
        if ($asset->status !== 'active') {
            return $this->error('A ' . $asset->status . ' asset cannot be transferred.', 422);
        }
        if (empty($data['to_location']) && empty($data['to_custodian'])) {
            return $this->error('Give a new location or a new custodian.', 422);
        }

        $user = $request->user();
        $now = now();

        DB::transaction(function () use ($id, $asset, $data, $user, $now) {
            DB::table('asset_movements')->insert([
                'id' => (string) Str::uuid(),
                'asset_id' => $id,
                'movement_type' => 'transfer',
                'movement_date' => $data['movement_date'],
                'from_location' => $asset->location,
                'to_location' => $data['to_location'] ?? $asset->location,
                'from_custodian' => $asset->custodian_name,
                'to_custodian' => $data['to_custodian'] ?? $asset->custodian_name,
                'reference_no' => $data['reference_no'] ?? null,
                'reason' => $data['reason'] ?? null,
                'branch_id' => $asset->branch_id,
                'created_by' => $user?->id,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            DB::table('fixed_assets')->where('id', $id)->update(array_filter([
                'location' => $data['to_location'] ?? null,
                'custodian_name' => $data['to_custodian'] ?? null,
                'department' => $data['department'] ?? null,
            ], fn ($v) => $v !== null) + ['updated_at' => $now]);
        });

        return $this->success($this->asset($id), 'Asset transferred.');
    }

    /** Take an asset out of the register: sold, scrapped or written off. */
    public function dispose(Request $request, string $id)
    {
        $data = $request->validate([
            'disposal_date' => ['required', 'date'],
            'disposal_value' => ['nullable', 'numeric', 'min:0'],
            'disposal_reason' => ['nullable', 'string', 'max:300'],
            'status' => ['required', 'string', 'in:disposed,written_off'],
        ]);

        $asset = DB::table('fixed_assets')->where('id', $id)->first();
        if (!$asset) {
            return $this->error('Asset not found.', 404);
        }
        if ($asset->status !== 'active') {
            return $this->error('This asset is already ' . $asset->status . '.', 422);
        }

        $user = $request->user();
        $now = now();

        DB::transaction(function () use ($id, $asset, $data, $user, $now) {
            DB::table('fixed_assets')->where('id', $id)->update([
                'status' => $data['status'],
                'disposal_date' => $data['disposal_date'],
                'disposal_value' => $data['disposal_value'] ?? null,
                'disposal_reason' => $data['disposal_reason'] ?? null,
                'condition' => 'scrap',
                'updated_at' => $now,
            ]);

            DB::table('asset_movements')->insert([
                'id' => (string) Str::uuid(),
                'asset_id' => $id,
                'movement_type' => 'disposal',
                'movement_date' => $data['disposal_date'],
                'from_location' => $asset->location,
                'amount' => $data['disposal_value'] ?? null,
                'reason' => $data['disposal_reason'] ?? null,
                'branch_id' => $asset->branch_id,
                'created_by' => $user?->id,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        });

        return $this->success($this->asset($id), 'Asset ' . $data['status'] . '.');
    }

    /**
     * Charge depreciation for one period across every active asset. A period
     * already charged for an asset is skipped, so running it twice changes
     * nothing.
     */
    public function runDepreciation(Request $request)
    {
        $data = $request->validate([
            'period_start' => ['required', 'date'],
            'period_end' => ['required', 'date', 'after_or_equal:period_start'],
            'branch_id' => ['nullable', 'string', 'max:36'],
        ]);

        $start = \Carbon\Carbon::parse($data['period_start']);
        $end = \Carbon\Carbon::parse($data['period_end']);
        $months = max(1, $start->diffInMonths($end->copy()->addDay()));

        $query = DB::table('fixed_assets')->where('status', 'active')->whereNull('deleted_at');
        if (!empty($data['branch_id'])) {
            $query->where('branch_id', $data['branch_id']);
        }
        $assets = $query->get();

        $categories = DB::table('asset_categories')->get()->keyBy('id');

        $user = $request->user();
        $now = now();
        $runNo = $this->nextNumber('asset_depreciation_entries', 'run_no', 'DEP');

        $charged = 0;
        $skipped = 0;
        $total = 0.0;

        DB::transaction(function () use ($assets, $categories, $data, $end, $months, $user, $now, $runNo, &$charged, &$skipped, &$total) {
            foreach ($assets as $asset) {
                $already = DB::table('asset_depreciation_entries')
                    ->where('asset_id', $asset->id)
                    ->where('period_end', $end->toDateString())
                    ->exists();
                if ($already) {
                    $skipped++;
                    continue;
                }

                $cat = $asset->category_id ? ($categories[$asset->category_id] ?? null) : null;
                $rate = (float) ($asset->depreciation_rate ?? $cat->depreciation_rate ?? 0);
                $method = $asset->depreciation_method ?: ($cat->depreciation_method ?? 'straight_line');
                if ($rate <= 0) {
                    $skipped++;
                    continue;
                }

                $cost = (float) $asset->purchase_cost;
                $salvage = (float) $asset->salvage_value;
                $accumulated = (float) $asset->accumulated_depreciation;
                $opening = $cost - $accumulated;

                $base = $method === 'reducing_balance' ? $opening : ($cost - $salvage);
                $amount = round($base * ($rate / 100) * ($months / 12), 2);

                // Never depreciate past the salvage value.
                $depreciable = max(0, $opening - $salvage);
                $amount = min($amount, $depreciable);
                if ($amount <= 0) {
                    $skipped++;
                    continue;
                }

                DB::table('asset_depreciation_entries')->insert([
                    'id' => (string) Str::uuid(),
                    'asset_id' => $asset->id,
                    'run_no' => $runNo,
                    'period_start' => $data['period_start'],
                    'period_end' => $data['period_end'],
                    'opening_value' => $opening,
                    'depreciation_amount' => $amount,
                    'closing_value' => $opening - $amount,
                    'branch_id' => $asset->branch_id,
                    'created_by' => $user?->id,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);

                DB::table('fixed_assets')->where('id', $asset->id)->update([
                    'accumulated_depreciation' => $accumulated + $amount,
                    'updated_at' => $now,
                ]);

                $charged++;
                $total += $amount;
            }
        });

        return $this->success([
            'run_no' => $runNo,
            'period_start' => $data['period_start'],
            'period_end' => $data['period_end'],
            'months' => $months,
            'assets_charged' => $charged,
            'assets_skipped' => $skipped,
            'total_depreciation' => round($total, 2),
        ], 'Depreciation run complete.');
    }

    /** Register summary: count and written-down value by category. */
    public function summary(Request $request)
    {
        $rows = DB::table('fixed_assets as a')
            ->leftJoin('asset_categories as c', 'c.id', '=', 'a.category_id')
            ->whereNull('a.deleted_at')
            ->where('a.status', 'active')
            ->groupBy('c.name')
            ->selectRaw('COALESCE(c.name, \'Uncategorised\') as category, COUNT(*) as asset_count, SUM(a.purchase_cost) as cost, SUM(a.accumulated_depreciation) as depreciation, SUM(a.purchase_cost - a.accumulated_depreciation) as written_down_value')
            ->get();

        return $this->success($rows);
    }

    private function asset(string $id): array
    {
        return [
            'asset' => DB::table('fixed_assets')->where('id', $id)->first(),
            'movements' => DB::table('asset_movements')->where('asset_id', $id)->orderByDesc('movement_date')->get(),
            'depreciation' => DB::table('asset_depreciation_entries')->where('asset_id', $id)->orderByDesc('period_end')->limit(24)->get(),
        ];
    }

    private function nextNumber(string $table, string $column, string $prefix): string
    {
        $like = $prefix . '-' . now()->format('Ymd') . '-';
        $last = DB::table($table)->where($column, 'like', $like . '%')->max($column);
        $next = $last ? ((int) substr($last, strlen($like))) + 1 : 1;

        return $like . str_pad((string) $next, 4, '0', STR_PAD_LEFT);
    }
}
