<?php

namespace App\Http\Controllers\CRM;

use App\Http\Controllers\BaseController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Customer complaints. A complaint is logged the moment the call comes in,
 * carried forward with dated follow-ups, then put up with its root cause and
 * corrective action; sales closes it from the approvals inbox.
 */
class ComplaintController extends BaseController
{
    public function store(Request $request)
    {
        $data = $request->validate([
            'complaint_date' => ['nullable', 'date'],
            'customer_id' => ['nullable', 'string', 'max:36'],
            'customer_name' => ['nullable', 'string', 'max:200'],
            'contact_person' => ['nullable', 'string', 'max:150'],
            'contact_phone' => ['nullable', 'string', 'max:50'],
            'channel' => ['nullable', 'in:phone,email,visit,whatsapp,other'],
            'category' => ['nullable', 'in:quality,delivery,billing,service,packaging,other'],
            'severity' => ['nullable', 'in:low,medium,high'],
            'item_id' => ['nullable', 'string', 'max:36'],
            'item_description' => ['nullable', 'string', 'max:300'],
            'challan_no' => ['nullable', 'string', 'max:100'],
            'invoice_no' => ['nullable', 'string', 'max:100'],
            'qty_affected' => ['nullable', 'numeric', 'min:0'],
            'description' => ['required', 'string'],
            'assigned_to_name' => ['nullable', 'string', 'max:150'],
            'branch_id' => ['nullable', 'string', 'max:36'],
        ]);

        $user = $request->user();
        $id = (string) Str::uuid();

        DB::table('customer_complaints')->insert([
            'id' => $id,
            'complaint_no' => $this->nextNumber('customer_complaints', 'complaint_no', 'CMP'),
            'complaint_date' => $data['complaint_date'] ?? now()->format('Y-m-d'),
            'customer_id' => $data['customer_id'] ?? null,
            'customer_name' => $data['customer_name'] ?? null,
            'contact_person' => $data['contact_person'] ?? null,
            'contact_phone' => $data['contact_phone'] ?? null,
            'channel' => $data['channel'] ?? 'phone',
            'category' => $data['category'] ?? 'quality',
            'severity' => $data['severity'] ?? 'medium',
            'item_id' => $data['item_id'] ?? null,
            'item_description' => $data['item_description'] ?? null,
            'challan_no' => $data['challan_no'] ?? null,
            'invoice_no' => $data['invoice_no'] ?? null,
            'qty_affected' => (float) ($data['qty_affected'] ?? 0),
            'description' => $data['description'],
            'assigned_to_name' => ($data['assigned_to_name'] ?? null) ?: $user?->name,
            'status' => 'open',
            'branch_id' => $data['branch_id'] ?? null,
            'created_by' => $user?->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return $this->created($this->complaint($id), 'Complaint logged.');
    }

    public function show(string $id)
    {
        $data = $this->complaint($id);

        return $data['complaint'] ? $this->success($data) : $this->error('Complaint not found.', 404);
    }

    /** A dated follow-up. The first one moves an open complaint to investigating. */
    public function addFollowUp(Request $request, string $id)
    {
        $data = $request->validate([
            'action_date' => ['nullable', 'date'],
            'action_taken' => ['required', 'string', 'max:1000'],
            'next_step' => ['nullable', 'string', 'max:300'],
            'next_follow_up_date' => ['nullable', 'date'],
            'action_by_name' => ['nullable', 'string', 'max:150'],
        ]);

        $row = DB::table('customer_complaints')->where('id', $id)->whereNull('deleted_at')->first();
        if (!$row) {
            return $this->error('Complaint not found.', 404);
        }
        if (in_array($row->status, ['closed', 'rejected'], true)) {
            return $this->error('This complaint is already ' . $row->status . '.', 422);
        }

        $user = $request->user();

        DB::transaction(function () use ($id, $data, $user, $row) {
            DB::table('complaint_followups')->insert([
                'id' => (string) Str::uuid(),
                'complaint_id' => $id,
                'action_date' => $data['action_date'] ?? now()->format('Y-m-d'),
                'action_by_name' => ($data['action_by_name'] ?? null) ?: $user?->name,
                'action_taken' => $data['action_taken'],
                'next_step' => $data['next_step'] ?? null,
                'next_follow_up_date' => $data['next_follow_up_date'] ?? null,
                'created_by' => $user?->id,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            if ($row->status === 'open') {
                DB::table('customer_complaints')->where('id', $id)->update([
                    'status' => 'investigating',
                    'updated_at' => now(),
                ]);
            }
        });

        return $this->success($this->complaint($id), 'Follow-up recorded.');
    }

    /** Put the complaint up for closing with its root cause and corrective action. */
    public function resolve(Request $request, string $id)
    {
        $data = $request->validate([
            'root_cause' => ['required', 'string', 'max:500'],
            'corrective_action' => ['required', 'string', 'max:1000'],
            'preventive_action' => ['nullable', 'string', 'max:500'],
            'compensation_amount' => ['nullable', 'numeric', 'min:0'],
            'replacement_qty' => ['nullable', 'numeric', 'min:0'],
            'credit_note_no' => ['nullable', 'string', 'max:100'],
            'resolved_date' => ['nullable', 'date'],
            'satisfaction_rating' => ['nullable', 'integer', 'between:1,5'],
        ]);

        $row = DB::table('customer_complaints')->where('id', $id)->whereNull('deleted_at')->first();
        if (!$row) {
            return $this->error('Complaint not found.', 404);
        }
        if (!in_array($row->status, ['open', 'investigating'], true)) {
            return $this->error('This complaint is already ' . $row->status . '.', 422);
        }

        DB::table('customer_complaints')->where('id', $id)->update([
            'root_cause' => $data['root_cause'],
            'corrective_action' => $data['corrective_action'],
            'preventive_action' => $data['preventive_action'] ?? null,
            'compensation_amount' => (float) ($data['compensation_amount'] ?? 0),
            'replacement_qty' => (float) ($data['replacement_qty'] ?? 0),
            'credit_note_no' => $data['credit_note_no'] ?? null,
            'resolved_date' => $data['resolved_date'] ?? now()->format('Y-m-d'),
            'satisfaction_rating' => $data['satisfaction_rating'] ?? null,
            'status' => 'resolved',
            'updated_at' => now(),
        ]);

        return $this->success($this->complaint($id), 'Resolution sent for sign-off.');
    }

    public function approve(Request $request, string $id)
    {
        return $this->decide($request, $id, 'closed');
    }

    public function reject(Request $request, string $id)
    {
        return $this->decide($request, $id, 'investigating');
    }

    private function decide(Request $request, string $id, string $status)
    {
        $row = DB::table('customer_complaints')->where('id', $id)->whereNull('deleted_at')->first();
        if (!$row) {
            return $this->error('Complaint not found.', 404);
        }
        if ($row->status !== 'resolved') {
            return $this->error('Only a resolved complaint can be signed off; this one is ' . $row->status . '.', 422);
        }

        $user = $request->user();
        DB::table('customer_complaints')->where('id', $id)->update([
            'status' => $status,
            'decision_note' => $request->input('note') ?: null,
            'closed_by' => $status === 'closed' ? $user?->id : null,
            'closed_at' => $status === 'closed' ? now() : null,
            'updated_at' => now(),
        ]);

        return $this->success(
            $this->complaint($id),
            $status === 'closed' ? 'Complaint closed.' : 'Sent back for more work.'
        );
    }

    /** Counts by status and category, for the dashboard strip. */
    public function summary(Request $request)
    {
        $from = $request->query('from');
        $to = $request->query('to');

        $base = DB::table('customer_complaints')->whereNull('deleted_at')
            ->when($from, fn ($q) => $q->whereDate('complaint_date', '>=', $from))
            ->when($to, fn ($q) => $q->whereDate('complaint_date', '<=', $to));

        return $this->success([
            'by_status' => (clone $base)->select('status', DB::raw('COUNT(*) as total'))->groupBy('status')->pluck('total', 'status'),
            'by_category' => (clone $base)->select('category', DB::raw('COUNT(*) as total'))->groupBy('category')->pluck('total', 'category'),
            'open_high' => (clone $base)->where('severity', 'high')->whereIn('status', ['open', 'investigating'])->count(),
            'compensation' => (float) (clone $base)->sum('compensation_amount'),
        ]);
    }

    private function complaint(string $id): array
    {
        return [
            'complaint' => DB::table('customer_complaints')->where('id', $id)->first(),
            'followups' => DB::table('complaint_followups')->where('complaint_id', $id)->orderBy('action_date')->get(),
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
