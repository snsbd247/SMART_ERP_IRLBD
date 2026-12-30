<?php

namespace App\Http\Controllers\Security;

use App\Http\Controllers\BaseController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Gate pass & security register.
 *
 * Gate passes are created here (so the pass number and the item lines are
 * written in one transaction), approved through the unified approval inbox,
 * and then stamped out/in by the security desk. Visitor and vehicle registers
 * are plain in/out stamps with no approval step.
 */
class GatePassController extends BaseController
{
    // ───────────────────────────── gate passes ─────────────────────────────

    public function store(Request $request)
    {
        $data = $request->validate([
            'pass_type' => 'required|string|in:inward,outward_returnable,outward_non_returnable',
            'pass_date' => 'required|date',
            'party_type' => 'nullable|string|max:30',
            'party_name' => 'nullable|string|max:200',
            'reference_type' => 'nullable|string|max:50',
            'reference_no' => 'nullable|string|max:100',
            'vehicle_no' => 'nullable|string|max:50',
            'driver_name' => 'nullable|string|max:150',
            'driver_mobile' => 'nullable|string|max:30',
            'carried_by' => 'nullable|string|max:150',
            'purpose' => 'nullable|string|max:300',
            'expected_return_date' => 'nullable|date',
            'branch_id' => 'nullable|string|max:36',
            'remarks' => 'nullable|string|max:500',
            'items' => 'required|array|min:1',
            'items.*.description' => 'required|string|max:300',
            'items.*.item_id' => 'nullable|string|max:36',
            'items.*.uom' => 'nullable|string|max:30',
            'items.*.qty' => 'required|numeric|min:0',
            'items.*.remarks' => 'nullable|string|max:300',
        ]);

        $user = $request->user();
        $id = (string) Str::uuid();
        $now = now();

        DB::transaction(function () use ($data, $id, $user, $now) {
            DB::table('gate_passes')->insert([
                'id' => $id,
                'pass_no' => $this->nextNumber('gate_passes', 'pass_no', 'GP'),
                'pass_type' => $data['pass_type'],
                'pass_date' => $data['pass_date'],
                'party_type' => $data['party_type'] ?? null,
                'party_name' => $data['party_name'] ?? null,
                'reference_type' => $data['reference_type'] ?? null,
                'reference_no' => $data['reference_no'] ?? null,
                'vehicle_no' => $data['vehicle_no'] ?? null,
                'driver_name' => $data['driver_name'] ?? null,
                'driver_mobile' => $data['driver_mobile'] ?? null,
                'carried_by' => $data['carried_by'] ?? null,
                'purpose' => $data['purpose'] ?? null,
                'expected_return_date' => $data['expected_return_date'] ?? null,
                'status' => 'pending',
                'branch_id' => $data['branch_id'] ?? null,
                'created_by' => $user?->id,
                'remarks' => $data['remarks'] ?? null,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            foreach ($data['items'] as $line) {
                DB::table('gate_pass_items')->insert([
                    'id' => (string) Str::uuid(),
                    'gate_pass_id' => $id,
                    'item_id' => $line['item_id'] ?? null,
                    'description' => $line['description'],
                    'uom' => $line['uom'] ?? null,
                    'qty' => $line['qty'],
                    'returned_qty' => 0,
                    'remarks' => $line['remarks'] ?? null,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
        });

        return $this->created($this->pass($id), 'Gate pass created and sent for approval.');
    }

    public function show(Request $request, string $id)
    {
        $pass = $this->pass($id);
        if (!$pass) return $this->error('Gate pass not found.', 404);

        return $this->success($pass);
    }

    /** Called by the unified approval inbox. */
    public function approve(Request $request, string $id)
    {
        return $this->decide($request, $id, 'approved');
    }

    /** Called by the unified approval inbox. */
    public function reject(Request $request, string $id)
    {
        return $this->decide($request, $id, 'rejected');
    }

    private function decide(Request $request, string $id, string $target)
    {
        $row = DB::table('gate_passes')->where('id', $id)->whereNull('deleted_at')->first();
        if (!$row) return $this->error('Gate pass not found.', 404);
        if ($row->status !== 'pending') {
            return $this->error('This gate pass is no longer pending (status: ' . $row->status . ').', 422);
        }

        DB::table('gate_passes')->where('id', $id)->update([
            'status' => $target,
            'approved_by' => $target === 'approved' ? $request->user()?->id : null,
            'approved_at' => $target === 'approved' ? now() : null,
            'remarks' => $request->input('note') ?: $row->remarks,
            'updated_at' => now(),
        ]);

        return $this->success($this->pass($id), $target === 'approved' ? 'Approved.' : 'Rejected.');
    }

    /** Security desk stamps the goods leaving the gate. */
    public function gateOut(Request $request, string $id)
    {
        $data = $request->validate(['security_name' => 'nullable|string|max:150']);

        $row = DB::table('gate_passes')->where('id', $id)->whereNull('deleted_at')->first();
        if (!$row) return $this->error('Gate pass not found.', 404);
        if ($row->status !== 'approved') {
            return $this->error('Only an approved gate pass can leave the gate (status: ' . $row->status . ').', 422);
        }

        DB::table('gate_passes')->where('id', $id)->update([
            'status' => 'out',
            'gate_out_at' => now(),
            'security_name' => $data['security_name'] ?? $request->user()?->name,
            'updated_at' => now(),
        ]);

        return $this->success($this->pass($id), 'Gate out recorded.');
    }

    /** Security desk stamps the goods coming back (returnable passes). */
    public function gateIn(Request $request, string $id)
    {
        $data = $request->validate([
            'security_name' => 'nullable|string|max:150',
            'returns' => 'nullable|array',
            'returns.*.id' => 'required|string|max:36',
            'returns.*.returned_qty' => 'required|numeric|min:0',
        ]);

        $row = DB::table('gate_passes')->where('id', $id)->whereNull('deleted_at')->first();
        if (!$row) return $this->error('Gate pass not found.', 404);
        if (!in_array($row->status, ['out', 'approved'], true)) {
            return $this->error('This gate pass is not out of the gate (status: ' . $row->status . ').', 422);
        }

        DB::transaction(function () use ($data, $id, $request) {
            foreach ($data['returns'] ?? [] as $line) {
                DB::table('gate_pass_items')
                    ->where('id', $line['id'])->where('gate_pass_id', $id)
                    ->update(['returned_qty' => $line['returned_qty'], 'updated_at' => now()]);
            }

            DB::table('gate_passes')->where('id', $id)->update([
                'status' => 'returned',
                'gate_in_at' => now(),
                'security_name' => $data['security_name'] ?? $request->user()?->name,
                'updated_at' => now(),
            ]);
        });

        return $this->success($this->pass($id), 'Gate in recorded.');
    }

    // ───────────────────────── visitor register ─────────────────────────

    public function visitorIn(Request $request)
    {
        $data = $request->validate([
            'visitor_name' => 'required|string|max:150',
            'mobile' => 'nullable|string|max:30',
            'company' => 'nullable|string|max:200',
            'address' => 'nullable|string|max:300',
            'purpose' => 'nullable|string|max:300',
            'whom_to_meet' => 'nullable|string|max:150',
            'department' => 'nullable|string|max:100',
            'person_count' => 'nullable|integer|min:1',
            'id_card_type' => 'nullable|string|max:50',
            'id_card_no' => 'nullable|string|max:80',
            'vehicle_no' => 'nullable|string|max:50',
            'badge_no' => 'nullable|string|max:50',
            'branch_id' => 'nullable|string|max:36',
            'remarks' => 'nullable|string|max:500',
        ]);

        $id = (string) Str::uuid();
        DB::table('visitor_logs')->insert(array_merge($data, [
            'id' => $id,
            'visit_no' => $this->nextNumber('visitor_logs', 'visit_no', 'VS'),
            'person_count' => $data['person_count'] ?? 1,
            'in_at' => now(),
            'status' => 'in',
            'security_name' => $request->user()?->name,
            'created_by' => $request->user()?->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]));

        return $this->created(DB::table('visitor_logs')->where('id', $id)->first(), 'Visitor checked in.');
    }

    public function visitorOut(Request $request, string $id)
    {
        $row = DB::table('visitor_logs')->where('id', $id)->whereNull('deleted_at')->first();
        if (!$row) return $this->error('Visitor entry not found.', 404);
        if ($row->status === 'out') return $this->error('This visitor is already checked out.', 422);

        DB::table('visitor_logs')->where('id', $id)->update([
            'status' => 'out',
            'out_at' => now(),
            'updated_at' => now(),
        ]);

        return $this->success(DB::table('visitor_logs')->where('id', $id)->first(), 'Visitor checked out.');
    }

    // ───────────────────────── vehicle register ─────────────────────────

    public function vehicleIn(Request $request)
    {
        $data = $request->validate([
            'vehicle_no' => 'required|string|max:50',
            'vehicle_type' => 'nullable|string|max:50',
            'transporter' => 'nullable|string|max:200',
            'driver_name' => 'nullable|string|max:150',
            'driver_mobile' => 'nullable|string|max:30',
            'purpose' => 'nullable|string|max:300',
            'reference_type' => 'nullable|string|max:50',
            'reference_no' => 'nullable|string|max:100',
            'gate_pass_id' => 'nullable|string|max:36',
            'in_km' => 'nullable|numeric|min:0',
            'branch_id' => 'nullable|string|max:36',
            'remarks' => 'nullable|string|max:500',
        ]);

        $id = (string) Str::uuid();
        DB::table('vehicle_logs')->insert(array_merge($data, [
            'id' => $id,
            'log_no' => $this->nextNumber('vehicle_logs', 'log_no', 'VH'),
            'in_at' => now(),
            'status' => 'in',
            'security_name' => $request->user()?->name,
            'created_by' => $request->user()?->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]));

        return $this->created(DB::table('vehicle_logs')->where('id', $id)->first(), 'Vehicle checked in.');
    }

    public function vehicleOut(Request $request, string $id)
    {
        $data = $request->validate(['out_km' => 'nullable|numeric|min:0']);

        $row = DB::table('vehicle_logs')->where('id', $id)->whereNull('deleted_at')->first();
        if (!$row) return $this->error('Vehicle entry not found.', 404);
        if ($row->status === 'out') return $this->error('This vehicle is already checked out.', 422);

        DB::table('vehicle_logs')->where('id', $id)->update([
            'status' => 'out',
            'out_at' => now(),
            'out_km' => $data['out_km'] ?? $row->out_km,
            'updated_at' => now(),
        ]);

        return $this->success(DB::table('vehicle_logs')->where('id', $id)->first(), 'Vehicle checked out.');
    }

    // ─────────────────────────────── helpers ───────────────────────────────

    private function pass(string $id): ?array
    {
        $row = DB::table('gate_passes')->where('id', $id)->whereNull('deleted_at')->first();
        if (!$row) return null;

        return [
            'pass' => $row,
            'items' => DB::table('gate_pass_items')->where('gate_pass_id', $id)->orderBy('created_at')->get(),
        ];
    }

    private function nextNumber(string $table, string $column, string $prefix): string
    {
        $date = now()->format('Ymd');
        $like = "{$prefix}-{$date}-%";
        $last = DB::table($table)->where($column, 'like', $like)->max($column);
        $seq = $last ? ((int) substr($last, -4)) + 1 : 1;

        return sprintf('%s-%s-%04d', $prefix, $date, $seq);
    }
}
