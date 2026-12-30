<?php

namespace App\Http\Controllers\Delivery;

use App\Http\Controllers\BaseController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Proof of delivery. The driver or the delivery desk records who received the
 * goods, how much actually arrived and the signature or photo taken at the
 * gate; sales confirms it from the approvals inbox, or raises a dispute.
 */
class DeliveryProofController extends BaseController
{
    public function store(Request $request)
    {
        $data = $request->validate([
            'delivery_date' => ['required', 'date'],
            'challan_no' => ['nullable', 'string', 'max:100'],
            'challan_id' => ['nullable', 'string', 'max:36'],
            'customer_id' => ['nullable', 'string', 'max:36'],
            'customer_name' => ['nullable', 'string', 'max:200'],
            'delivery_address' => ['nullable', 'string', 'max:300'],
            'received_by_name' => ['required', 'string', 'max:150'],
            'received_by_designation' => ['nullable', 'string', 'max:150'],
            'received_by_phone' => ['nullable', 'string', 'max:50'],
            'received_at' => ['nullable', 'date'],
            'driver_name' => ['nullable', 'string', 'max:150'],
            'vehicle_no' => ['nullable', 'string', 'max:50'],
            'signature_path' => ['nullable', 'string', 'max:512'],
            'photo_path' => ['nullable', 'string', 'max:512'],
            'latitude' => ['nullable', 'numeric', 'between:-90,90'],
            'longitude' => ['nullable', 'numeric', 'between:-180,180'],
            'location_text' => ['nullable', 'string', 'max:300'],
            'remarks' => ['nullable', 'string', 'max:500'],
            'branch_id' => ['nullable', 'string', 'max:36'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.item_id' => ['nullable', 'string', 'max:36'],
            'items.*.description' => ['nullable', 'string', 'max:300'],
            'items.*.uom' => ['nullable', 'string', 'max:30'],
            'items.*.challan_qty' => ['required', 'numeric', 'min:0'],
            'items.*.received_qty' => ['required', 'numeric', 'min:0'],
            'items.*.damaged_qty' => ['nullable', 'numeric', 'min:0'],
            'items.*.remarks' => ['nullable', 'string', 'max:300'],
        ]);

        foreach ($data['items'] as $i => $item) {
            $received = (float) $item['received_qty'] + (float) ($item['damaged_qty'] ?? 0);
            if ($received > (float) $item['challan_qty'] + 0.0001) {
                return $this->error('Line ' . ($i + 1) . ': the received and damaged quantities together cannot exceed the challan quantity.', 422);
            }
        }

        $user = $request->user();
        $id = (string) Str::uuid();
        $delivered = 0.0;
        $shortage = 0.0;
        $damaged = 0.0;

        DB::transaction(function () use ($id, $data, $user, &$delivered, &$shortage, &$damaged) {
            $lines = [];
            foreach ($data['items'] as $item) {
                $challanQty = (float) $item['challan_qty'];
                $receivedQty = (float) $item['received_qty'];
                $damagedQty = (float) ($item['damaged_qty'] ?? 0);
                $shortQty = max(0, round($challanQty - $receivedQty - $damagedQty, 4));

                $delivered += $receivedQty;
                $shortage += $shortQty;
                $damaged += $damagedQty;

                $lines[] = [
                    'id' => (string) Str::uuid(),
                    'proof_id' => $id,
                    'item_id' => $item['item_id'] ?? null,
                    'description' => $item['description'] ?? null,
                    'uom' => $item['uom'] ?? null,
                    'challan_qty' => $challanQty,
                    'received_qty' => $receivedQty,
                    'shortage_qty' => $shortQty,
                    'damaged_qty' => $damagedQty,
                    'remarks' => $item['remarks'] ?? null,
                    'created_at' => now(),
                    'updated_at' => now(),
                ];
            }

            DB::table('delivery_proofs')->insert([
                'id' => $id,
                'pod_no' => $this->nextNumber('delivery_proofs', 'pod_no', 'POD'),
                'delivery_date' => $data['delivery_date'],
                'challan_no' => $data['challan_no'] ?? null,
                'challan_id' => $data['challan_id'] ?? null,
                'customer_id' => $data['customer_id'] ?? null,
                'customer_name' => $data['customer_name'] ?? null,
                'delivery_address' => $data['delivery_address'] ?? null,
                'received_by_name' => $data['received_by_name'],
                'received_by_designation' => $data['received_by_designation'] ?? null,
                'received_by_phone' => $data['received_by_phone'] ?? null,
                'received_at' => $data['received_at'] ?? now(),
                'delivered_qty' => round($delivered, 4),
                'shortage_qty' => round($shortage, 4),
                'damaged_qty' => round($damaged, 4),
                'driver_name' => $data['driver_name'] ?? null,
                'vehicle_no' => $data['vehicle_no'] ?? null,
                'signature_path' => $data['signature_path'] ?? null,
                'photo_path' => $data['photo_path'] ?? null,
                'latitude' => $data['latitude'] ?? null,
                'longitude' => $data['longitude'] ?? null,
                'location_text' => $data['location_text'] ?? null,
                'status' => 'pending',
                'remarks' => $data['remarks'] ?? null,
                'branch_id' => $data['branch_id'] ?? null,
                'created_by' => $user?->id,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            DB::table('delivery_proof_items')->insert($lines);
        });

        return $this->created($this->proof($id), 'Delivery proof recorded.');
    }

    public function show(string $id)
    {
        $data = $this->proof($id);

        return $data['proof'] ? $this->success($data) : $this->error('Delivery proof not found.', 404);
    }

    public function approve(Request $request, string $id)
    {
        return $this->decide($request, $id, 'confirmed');
    }

    public function reject(Request $request, string $id)
    {
        return $this->decide($request, $id, 'disputed');
    }

    private function decide(Request $request, string $id, string $status)
    {
        $row = DB::table('delivery_proofs')->where('id', $id)->first();
        if (!$row) {
            return $this->error('Delivery proof not found.', 404);
        }
        if ($row->status !== 'pending') {
            return $this->error('This delivery proof is already ' . $row->status . '.', 422);
        }

        $user = $request->user();
        DB::table('delivery_proofs')->where('id', $id)->update([
            'status' => $status,
            'confirmed_by' => $status === 'confirmed' ? $user?->id : null,
            'confirmed_at' => $status === 'confirmed' ? now() : null,
            'dispute_reason' => $status === 'disputed' ? ($request->input('note') ?: 'Disputed by sales') : null,
            'remarks' => $request->input('note') ?: $row->remarks,
            'updated_at' => now(),
        ]);

        return $this->success($this->proof($id), $status === 'confirmed' ? 'Delivery confirmed.' : 'Delivery disputed.');
    }

    /** The challans that have no delivery proof against them yet. */
    public function pendingChallans(Request $request)
    {
        if (!DB::getSchemaBuilder()->hasTable('delivery_challans')) {
            return $this->success([]);
        }

        $done = DB::table('delivery_proofs')->whereNull('deleted_at')->whereNotNull('challan_no')->pluck('challan_no')->all();

        $rows = DB::table('delivery_challans')
            ->select('dc_number', DB::raw('MAX(dc_date) as dc_date'), DB::raw('SUM(qty) as qty'), DB::raw('MAX(customer_id) as customer_id'))
            ->when($done, fn ($q) => $q->whereNotIn('dc_number', $done))
            ->groupBy('dc_number')
            ->orderByDesc(DB::raw('MAX(dc_date)'))
            ->limit((int) ($request->query('limit') ?: 100))
            ->get();

        return $this->success($rows);
    }

    private function proof(string $id): array
    {
        return [
            'proof' => DB::table('delivery_proofs')->where('id', $id)->first(),
            'items' => DB::table('delivery_proof_items')->where('proof_id', $id)->orderBy('created_at')->get(),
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
