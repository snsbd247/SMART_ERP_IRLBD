<?php

namespace App\Http\Controllers\Quality;

use App\Http\Controllers\BaseController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Quality control inspections. The QC desk records what was checked, the
 * measured value of every parameter and how much is accepted, rejected or
 * sent for rework; the QC manager signs it off from the approvals inbox.
 */
class QcInspectionController extends BaseController
{
    public function store(Request $request)
    {
        $data = $request->validate([
            'inspection_date' => ['required', 'date'],
            'inspection_type' => ['required', 'string', 'max:30'],
            'reference_type' => ['nullable', 'string', 'max:50'],
            'reference_id' => ['nullable', 'string', 'max:36'],
            'reference_no' => ['nullable', 'string', 'max:100'],
            'item_id' => ['nullable', 'string', 'max:36'],
            'batch_no' => ['nullable', 'string', 'max:100'],
            'warehouse_id' => ['nullable', 'string', 'max:36'],
            'uom' => ['nullable', 'string', 'max:30'],
            'inspected_qty' => ['required', 'numeric', 'min:0'],
            'accepted_qty' => ['nullable', 'numeric', 'min:0'],
            'rejected_qty' => ['nullable', 'numeric', 'min:0'],
            'rework_qty' => ['nullable', 'numeric', 'min:0'],
            'result' => ['required', 'string', 'in:passed,failed,conditional'],
            'rejection_reason' => ['nullable', 'string', 'max:300'],
            'corrective_action' => ['nullable', 'string', 'max:500'],
            'inspector_name' => ['nullable', 'string', 'max:150'],
            'branch_id' => ['nullable', 'string', 'max:36'],
            'remarks' => ['nullable', 'string', 'max:500'],
            'params' => ['array'],
            'params.*.parameter_id' => ['nullable', 'string', 'max:36'],
            'params.*.parameter_name' => ['required_with:params', 'string', 'max:200'],
            'params.*.spec_text' => ['nullable', 'string', 'max:300'],
            'params.*.uom' => ['nullable', 'string', 'max:30'],
            'params.*.min_value' => ['nullable', 'numeric'],
            'params.*.max_value' => ['nullable', 'numeric'],
            'params.*.observed_value' => ['nullable', 'string', 'max:200'],
            'params.*.result' => ['nullable', 'string', 'in:pass,fail,na'],
            'params.*.remarks' => ['nullable', 'string', 'max:300'],
        ]);

        $inspected = (float) $data['inspected_qty'];
        $accepted = (float) ($data['accepted_qty'] ?? 0);
        $rejected = (float) ($data['rejected_qty'] ?? 0);
        $rework = (float) ($data['rework_qty'] ?? 0);

        if ($accepted + $rejected + $rework > $inspected + 0.0001) {
            return $this->error('Accepted, rejected and rework quantities together cannot exceed the inspected quantity.', 422);
        }

        $user = $request->user();
        $now = now();
        $id = (string) Str::uuid();
        $no = $this->nextNumber('qc_inspections', 'inspection_no', 'QC');

        DB::transaction(function () use ($data, $id, $no, $now, $user, $inspected, $accepted, $rejected, $rework) {
            DB::table('qc_inspections')->insert([
                'id' => $id,
                'inspection_no' => $no,
                'inspection_date' => $data['inspection_date'],
                'inspection_type' => $data['inspection_type'],
                'reference_type' => $data['reference_type'] ?? null,
                'reference_id' => $data['reference_id'] ?? null,
                'reference_no' => $data['reference_no'] ?? null,
                'item_id' => $data['item_id'] ?? null,
                'batch_no' => $data['batch_no'] ?? null,
                'warehouse_id' => $data['warehouse_id'] ?? null,
                'uom' => $data['uom'] ?? null,
                'inspected_qty' => $inspected,
                'accepted_qty' => $accepted,
                'rejected_qty' => $rejected,
                'rework_qty' => $rework,
                'result' => $data['result'],
                'rejection_reason' => $data['rejection_reason'] ?? null,
                'corrective_action' => $data['corrective_action'] ?? null,
                'inspector_name' => $data['inspector_name'] ?? $user?->name,
                'inspected_by' => $user?->id,
                'status' => 'pending',
                'branch_id' => $data['branch_id'] ?? null,
                'created_by' => $user?->id,
                'remarks' => $data['remarks'] ?? null,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            foreach ($data['params'] ?? [] as $p) {
                DB::table('qc_inspection_params')->insert([
                    'id' => (string) Str::uuid(),
                    'inspection_id' => $id,
                    'parameter_id' => $p['parameter_id'] ?? null,
                    'parameter_name' => $p['parameter_name'],
                    'spec_text' => $p['spec_text'] ?? null,
                    'uom' => $p['uom'] ?? null,
                    'min_value' => $p['min_value'] ?? null,
                    'max_value' => $p['max_value'] ?? null,
                    'observed_value' => $p['observed_value'] ?? null,
                    'result' => $p['result'] ?? 'pass',
                    'remarks' => $p['remarks'] ?? null,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
        });

        return $this->created($this->inspection($id), 'Inspection recorded and sent for sign-off.');
    }

    public function show(Request $request, string $id)
    {
        $data = $this->inspection($id);

        return $data['inspection'] ? $this->success($data) : $this->error('Inspection not found.', 404);
    }

    public function approve(Request $request, string $id)
    {
        return $this->decide($request, $id, 'approved');
    }

    public function reject(Request $request, string $id)
    {
        return $this->decide($request, $id, 'rejected');
    }

    private function decide(Request $request, string $id, string $status)
    {
        $row = DB::table('qc_inspections')->where('id', $id)->first();
        if (!$row) {
            return $this->error('Inspection not found.', 404);
        }
        if ($row->status !== 'pending') {
            return $this->error('This inspection is already ' . $row->status . '.', 422);
        }

        $user = $request->user();
        DB::table('qc_inspections')->where('id', $id)->update([
            'status' => $status,
            'approved_by' => $status === 'approved' ? $user?->id : null,
            'approved_at' => $status === 'approved' ? now() : null,
            'remarks' => $request->input('note') ?: $row->remarks,
            'updated_at' => now(),
        ]);

        return $this->success($this->inspection($id), 'Inspection ' . $status . '.');
    }

    /** The parameter master a QC form starts from, for an item or for everything. */
    public function parameters(Request $request)
    {
        $query = DB::table('qc_parameters')->where('is_active', true)->whereNull('deleted_at');

        if ($itemId = $request->query('item_id')) {
            $query->where(function ($q) use ($itemId) {
                $q->where('item_id', $itemId)->orWhereNull('item_id');
            });
        }
        if ($type = $request->query('inspection_type')) {
            $query->where(function ($q) use ($type) {
                $q->where('inspection_type', $type)->orWhereNull('inspection_type');
            });
        }

        return $this->success($query->orderBy('sort_order')->orderBy('parameter_name')->get());
    }

    private function inspection(string $id): array
    {
        return [
            'inspection' => DB::table('qc_inspections')->where('id', $id)->first(),
            'params' => DB::table('qc_inspection_params')->where('inspection_id', $id)->orderBy('created_at')->get(),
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
