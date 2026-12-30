<?php

namespace App\Http\Controllers;

use App\Models\ApprovalLog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * One place for every pending approval in the system.
 *
 * This controller NEVER reimplements a module's approval logic: when the module
 * already has an approve()/reject() endpoint, the call is forwarded to it so all
 * existing side effects (stock movements, accounting posting, period-close
 * checks) still run exactly as before. Only the audit trail is added here.
 */
class ApprovalController extends BaseController
{
    private const SIGNATURE_DISK = 'local';

    /**
     * The modules the approval inbox covers.
     *
     * controller / reject_controller are forwarded to with (Request, id).
     * When reject_controller is null the status is simply moved to "rejected".
     */
    private const MODULES = [
        'voucher' => [
            'label' => 'Voucher', 'table' => 'acc_vouchers', 'pending' => ['pending'],
            'no' => 'voucher_number', 'date' => 'voucher_date', 'amount' => 'total_amount',
            'extra' => 'voucher_type', 'permission' => 'accounts.edit',
            'controller' => \App\Http\Controllers\Accounting\VoucherController::class,
            'reject_controller' => \App\Http\Controllers\Accounting\VoucherController::class,
        ],
        'sales_invoice_v2' => [
            'label' => 'Sales Invoice', 'table' => 'sales_invoices_v2', 'pending' => ['draft'],
            'no' => 'invoice_number', 'date' => 'invoice_date', 'amount' => 'grand_total',
            'extra' => 'mode', 'permission' => 'sales.edit',
            'controller' => \App\Http\Controllers\Sales\SalesInvoiceController::class,
            'reject_controller' => null,
        ],
        'sales_return' => [
            'label' => 'Sales Return', 'table' => 'sales_returns', 'pending' => ['draft'],
            'no' => 'return_number', 'date' => 'return_date', 'amount' => 'total_amount',
            'extra' => null, 'permission' => 'sales_returns.edit',
            'controller' => \App\Http\Controllers\Sales\SalesReturnController::class,
            'reject_controller' => null,
        ],
        'purchase_return' => [
            'label' => 'Purchase Return', 'table' => 'purchase_returns_v2', 'pending' => ['draft'],
            'no' => 'return_no', 'date' => 'return_date', 'amount' => 'grand_total',
            'extra' => 'return_type', 'permission' => 'purchase_returns.edit',
            'controller' => \App\Http\Controllers\Purchase\PurchaseReturnController::class,
            'reject_controller' => null,
        ],
        'purchase_requisition' => [
            'label' => 'Purchase Requisition', 'table' => 'purchase_requisitions', 'pending' => ['submitted'],
            'no' => 'pr_no', 'date' => 'pr_date', 'amount' => 'estimated_total',
            'extra' => 'priority', 'permission' => 'purchase.edit',
            'controller' => \App\Http\Controllers\Purchase\PurchaseDocumentApprovalController::class,
            'approve_method' => 'approveRequisition',
            'reject_controller' => \App\Http\Controllers\Purchase\PurchaseDocumentApprovalController::class,
            'reject_method' => 'rejectRequisition',
        ],
        'purchase_order' => [
            'label' => 'Purchase Order', 'table' => 'purchase_orders_v2', 'pending' => ['pending_approval'],
            'no' => 'po_no', 'date' => 'po_date', 'amount' => 'grand_total',
            'extra' => null, 'permission' => 'purchase.edit',
            'controller' => \App\Http\Controllers\Purchase\PurchaseDocumentApprovalController::class,
            'approve_method' => 'approveOrder',
            'reject_controller' => \App\Http\Controllers\Purchase\PurchaseDocumentApprovalController::class,
            'reject_method' => 'rejectOrder',
        ],
        'stock_transfer' => [
            'label' => 'Stock Transfer', 'table' => 'stock_transfers', 'pending' => ['pending'],
            'no' => 'transfer_number', 'date' => 'transfer_date', 'amount' => 'quantity',
            'extra' => null, 'permission' => 'inventory.edit',
            'controller' => \App\Http\Controllers\Inventory\StockTransferController::class,
            'reject_controller' => null,
        ],
        'prod_entry' => [
            'label' => 'Production Entry', 'table' => 'prod_entries', 'pending' => ['draft'],
            'no' => 'entry_no', 'date' => 'entry_date', 'amount' => null,
            'extra' => 'stage_type', 'permission' => 'manufacturing.edit',
            'controller' => \App\Http\Controllers\Production\EntryController::class,
            'reject_controller' => null,
        ],
        'prod_receipt' => [
            'label' => 'Production Receipt', 'table' => 'prod_receipts', 'pending' => ['draft'],
            'no' => 'receipt_no', 'date' => 'receipt_date', 'amount' => null,
            'extra' => 'receipt_type', 'permission' => 'manufacturing.edit',
            'controller' => \App\Http\Controllers\Production\ReceiptController::class,
            'reject_controller' => null,
        ],
        'store_requisition' => [
            'label' => 'Store Requisition', 'table' => 'store_requisitions', 'pending' => ['pending'],
            'no' => 'req_no', 'date' => 'req_date', 'amount' => null,
            'extra' => 'department', 'permission' => 'inventory.edit',
            'controller' => \App\Http\Controllers\Store\StoreRequisitionController::class,
            'reject_controller' => \App\Http\Controllers\Store\StoreRequisitionController::class,
        ],
        'gate_pass' => [
            'label' => 'Gate Pass', 'table' => 'gate_passes', 'pending' => ['pending'],
            'no' => 'pass_no', 'date' => 'pass_date', 'amount' => null,
            'extra' => 'party_name', 'permission' => 'inventory.edit',
            'controller' => \App\Http\Controllers\Security\GatePassController::class,
            'reject_controller' => \App\Http\Controllers\Security\GatePassController::class,
        ],
        'qc_inspection' => [
            'label' => 'QC Inspection', 'table' => 'qc_inspections', 'pending' => ['pending'],
            'no' => 'inspection_no', 'date' => 'inspection_date', 'amount' => null,
            'extra' => 'result', 'permission' => 'inventory.edit',
            'controller' => \App\Http\Controllers\Quality\QcInspectionController::class,
            'reject_controller' => \App\Http\Controllers\Quality\QcInspectionController::class,
        ],
        'maintenance_log' => [
            'label' => 'Maintenance Job', 'table' => 'maintenance_logs', 'pending' => ['completed'],
            'no' => 'log_no', 'date' => 'log_date', 'amount' => null,
            'extra' => 'machine_name', 'permission' => 'inventory.edit',
            'controller' => \App\Http\Controllers\Maintenance\MaintenanceLogController::class,
            'reject_controller' => \App\Http\Controllers\Maintenance\MaintenanceLogController::class,
        ],
        'expense_claim' => [
            'label' => 'Expense Claim', 'table' => 'expense_claims', 'pending' => ['pending'],
            'no' => 'claim_no', 'date' => 'claim_date', 'amount' => 'payable_amount',
            'extra' => 'employee_name', 'permission' => 'accounts.edit',
            'controller' => \App\Http\Controllers\Expense\ExpenseClaimController::class,
            'reject_controller' => \App\Http\Controllers\Expense\ExpenseClaimController::class,
        ],
        'delivery_proof' => [
            'label' => 'Delivery Proof', 'table' => 'delivery_proofs', 'pending' => ['pending'],
            'no' => 'pod_no', 'date' => 'delivery_date', 'amount' => null,
            'extra' => 'customer_name', 'permission' => 'sales.edit',
            'controller' => \App\Http\Controllers\Delivery\DeliveryProofController::class,
            'reject_controller' => \App\Http\Controllers\Delivery\DeliveryProofController::class,
        ],
        'customer_complaint' => [
            'label' => 'Customer Complaint', 'table' => 'customer_complaints', 'pending' => ['resolved'],
            'no' => 'complaint_no', 'date' => 'complaint_date', 'amount' => 'compensation_amount',
            'extra' => 'customer_name', 'permission' => 'sales.edit',
            'controller' => \App\Http\Controllers\CRM\ComplaintController::class,
            'reject_controller' => \App\Http\Controllers\CRM\ComplaintController::class,
        ],
        'office_note' => [
            'label' => 'Office Note', 'table' => 'office_notes', 'pending' => ['pending'],
            'no' => 'note_no', 'date' => 'note_date', 'amount' => null,
            'extra' => 'subject', 'permission' => 'settings.edit',
            'controller' => \App\Http\Controllers\Office\NoticeController::class,
            'reject_controller' => \App\Http\Controllers\Office\NoticeController::class,
        ],
        'leave_request' => [
            'label' => 'Leave Request', 'table' => 'leave_requests', 'pending' => ['pending'],
            'no' => null, 'date' => 'start_date', 'amount' => null,
            'extra' => null, 'permission' => 'hrm.edit',
            'controller' => \App\Http\Controllers\HRM\LeaveRequestController::class,
            'reject_controller' => \App\Http\Controllers\HRM\LeaveRequestController::class,
        ],
        'overtime' => [
            'label' => 'Overtime', 'table' => 'overtime_records', 'pending' => ['pending'],
            'no' => null, 'date' => 'date', 'amount' => 'hours',
            'extra' => null, 'permission' => 'hrm.edit',
            'controller' => \App\Http\Controllers\HRM\OvertimeController::class,
            'reject_controller' => null,
        ],
    ];

    // ---------------------------------------------------------------- lookup

    public function modules(Request $request): JsonResponse
    {
        $user = $request->user();
        $out = [];
        foreach (self::MODULES as $key => $m) {
            $out[] = [
                'key' => $key,
                'label' => $m['label'],
                'can_approve' => (bool) ($user && $user->hasPermission($m['permission'])),
            ];
        }

        return $this->success($out);
    }

    /** Every pending document the signed-in user is allowed to approve. */
    public function pending(Request $request): JsonResponse
    {
        $user = $request->user();
        $only = $request->query('module');
        $items = [];
        $counts = [];

        foreach (self::MODULES as $key => $m) {
            if ($only && $only !== $key) {
                continue;
            }
            if (!$user || !$user->hasPermission($m['permission'])) {
                continue;
            }
            if (!Schema::hasTable($m['table'])) {
                continue;
            }

            $rows = $this->pendingRows($m, $user);
            $counts[$key] = count($rows);
            foreach ($rows as $row) {
                $items[] = $this->shape($key, $m, $row);
            }
        }

        usort($items, fn ($a, $b) => strcmp((string) $b['doc_date'], (string) $a['doc_date']));

        return $this->success([
            'counts' => $counts,
            'total' => array_sum($counts),
            'items' => $items,
        ]);
    }

    /** Pending counts only — cheap enough for a sidebar badge. */
    public function counts(Request $request): JsonResponse
    {
        $user = $request->user();
        $counts = [];
        foreach (self::MODULES as $key => $m) {
            if (!$user || !$user->hasPermission($m['permission']) || !Schema::hasTable($m['table'])) {
                continue;
            }
            $q = DB::table($m['table'])->whereIn('status', $m['pending']);
            $this->scopeBranch($q, $m['table'], $user);
            $this->scopeApprover($q, $m['table'], $user);
            if (Schema::hasColumn($m['table'], 'deleted_at')) {
                $q->whereNull('deleted_at');
            }
            $counts[$key] = (int) $q->count();
        }

        return $this->success(['counts' => $counts, 'total' => array_sum($counts)]);
    }

    /** The audit trail: for one document, or the newest entries overall. */
    public function history(Request $request): JsonResponse
    {
        $q = ApprovalLog::query()->orderByDesc('created_at');

        if ($request->filled('entity_type')) {
            $q->where('entity_type', $request->query('entity_type'));
        }
        if ($request->filled('entity_id')) {
            $q->where('entity_id', $request->query('entity_id'));
        }

        $rows = $q->limit(min((int) $request->query('limit', 100), 500))->get();

        return $this->success($rows->map(fn ($r) => [
            'id' => $r->id,
            'entity_type' => $r->entity_type,
            'entity_label' => self::MODULES[$r->entity_type]['label'] ?? $r->entity_type,
            'entity_id' => $r->entity_id,
            'entity_no' => $r->entity_no,
            'actor_name' => $r->actor_name,
            'action' => $r->action,
            'before_status' => $r->before_status,
            'after_status' => $r->after_status,
            'note' => $r->note,
            'evidence' => $r->evidence,
            'has_signature' => (bool) $r->signature_path,
            'ip' => $r->ip,
            'created_at' => optional($r->created_at)->toDateTimeString(),
        ]));
    }

    // --------------------------------------------------------------- actions

    public function approve(Request $request, string $type, string $id): JsonResponse
    {
        return $this->act($request, $type, $id, 'approve');
    }

    public function reject(Request $request, string $type, string $id): JsonResponse
    {
        return $this->act($request, $type, $id, 'reject');
    }

    private function act(Request $request, string $type, string $id, string $action): JsonResponse
    {
        $request->validate([
            'note' => 'nullable|string|max:500',
            'pin' => 'nullable|string|max:20',
        ]);

        $m = self::MODULES[$type] ?? null;
        if (!$m) {
            return $this->error('Unknown approval type.', 403);
        }

        $user = $request->user();
        if (!$user || !$user->hasPermission($m['permission'])) {
            return $this->error('You are not allowed to approve this document.', 403);
        }

        $row = DB::table($m['table'])->where('id', $id)->first();
        if (!$row) {
            return $this->error('Document not found.', 404);
        }

        $before = (string) ($row->status ?? '');
        if (!in_array($before, $m['pending'], true)) {
            return $this->error('This document is no longer pending (status: ' . $before . ').', 422);
        }

        // Signature / PIN evidence. A PIN is required only once the user has set one.
        $evidence = 'session';
        if (!empty($user->approval_pin)) {
            $pin = (string) $request->input('pin', '');
            if ($pin === '' || !Hash::check($pin, $user->approval_pin)) {
                return $this->error('Approval PIN is incorrect.', 422);
            }
            $evidence = 'pin';
        }
        if (!empty($user->signature_path)) {
            $evidence = $evidence === 'pin' ? 'pin+signature' : 'signature';
        }

        $result = $action === 'approve'
            ? $this->forwardApprove($request, $m, $id)
            : $this->forwardReject($request, $m, $id);

        if ($result instanceof JsonResponse && $result->getStatusCode() >= 400) {
            return $result;
        }

        $after = (string) (DB::table($m['table'])->where('id', $id)->value('status') ?? '');

        ApprovalLog::create([
            'entity_type' => $type,
            'entity_id' => $id,
            'entity_no' => $m['no'] ? ($row->{$m['no']} ?? null) : null,
            'branch_id' => $row->branch_id ?? $user->branch_id ?? null,
            'actor_user_id' => $user->id,
            'actor_name' => $user->name ?: $user->username,
            'action' => $action,
            'before_status' => $before,
            'after_status' => $after,
            'note' => $request->input('note'),
            'evidence' => $evidence,
            'signature_path' => $user->signature_path,
            'ip' => $request->ip(),
            'user_agent' => Str::limit((string) $request->userAgent(), 240, ''),
            'created_at' => now(),
        ]);

        $message = $action === 'reject'
            ? 'Rejected.'
            : ($after === $before
                ? 'Approved at your step — sent to the next approver.'
                : 'Approved.');

        return $this->success([
            'entity_type' => $type,
            'entity_id' => $id,
            'action' => $action,
            'status' => $after,
            'evidence' => $evidence,
        ], $message);
    }

    /** Hand over to the module's own approve() so every side effect still runs. */
    private function forwardApprove(Request $request, array $m, string $id)
    {
        /** @var object $controller */
        $controller = app($m['controller']);
        $method = $m['approve_method'] ?? 'approve';

        return $controller->$method($request, $id);
    }

    private function forwardReject(Request $request, array $m, string $id)
    {
        if ($m['reject_controller']) {
            /** @var object $controller */
            $controller = app($m['reject_controller']);
            $method = $m['reject_method'] ?? 'reject';

            return $controller->$method($request, $id);
        }

        // No module endpoint: move the status only, nothing is posted anywhere.
        $patch = ['status' => 'rejected'];
        if (Schema::hasColumn($m['table'], 'prev_status')) {
            $patch['prev_status'] = DB::table($m['table'])->where('id', $id)->value('status');
        }
        if (Schema::hasColumn($m['table'], 'updated_at')) {
            $patch['updated_at'] = now();
        }
        DB::table($m['table'])->where('id', $id)->update($patch);

        return null;
    }

    // ------------------------------------------------------- PIN & signature

    public function setPin(Request $request): JsonResponse
    {
        $request->validate([
            'pin' => 'required|string|min:4|max:12',
            'password' => 'required|string',
        ]);

        $user = $request->user();
        if (!Hash::check($request->input('password'), $user->password)) {
            return $this->error('Your account password is incorrect.', 422);
        }

        $user->forceFill(['approval_pin' => Hash::make($request->input('pin'))])->save();

        return $this->success(null, 'Approval PIN saved.');
    }

    public function clearPin(Request $request): JsonResponse
    {
        $request->validate(['password' => 'required|string']);

        $user = $request->user();
        if (!Hash::check($request->input('password'), $user->password)) {
            return $this->error('Your account password is incorrect.', 422);
        }

        $user->forceFill(['approval_pin' => null])->save();

        return $this->success(null, 'Approval PIN removed.');
    }

    public function storeSignature(Request $request): JsonResponse
    {
        $request->validate(['file' => 'required|file|max:2048']);

        $file = $request->file('file');
        $mime = (string) $file->getMimeType();
        $ext = ['image/png' => 'png', 'image/jpeg' => 'jpg', 'image/webp' => 'webp'][$mime] ?? null;
        if (!$ext) {
            return $this->error('A signature must be a PNG, JPG or WebP image.', 422);
        }

        $user = $request->user();
        $old = $user->signature_path;

        $path = $file->storeAs('signatures', $user->id . '-' . Str::uuid() . '.' . $ext, self::SIGNATURE_DISK);
        $user->forceFill(['signature_path' => $path])->save();

        if ($old && $old !== $path) {
            Storage::disk(self::SIGNATURE_DISK)->delete($old);
        }

        return $this->success(['path' => $path], 'Signature saved.');
    }

    /** Own signature, or another user's — used to show who signed a document. */
    public function showSignature(Request $request, ?string $userId = null)
    {
        $user = $request->user();
        $path = $userId && $userId !== $user->id
            ? DB::table('users')->where('id', $userId)->value('signature_path')
            : $user->signature_path;

        if (!$path || !Storage::disk(self::SIGNATURE_DISK)->exists($path)) {
            return $this->error('No signature on file.', 404);
        }

        return Storage::disk(self::SIGNATURE_DISK)->response($path, null, [
            'Content-Disposition' => 'inline',
        ]);
    }

    /** What the signed-in user has set up for approving. */
    public function me(Request $request): JsonResponse
    {
        $user = $request->user();

        return $this->success([
            'has_pin' => (bool) $user->approval_pin,
            'has_signature' => (bool) $user->signature_path,
        ]);
    }

    // --------------------------------------------------------------- helpers

    private function pendingRows(array $m, $user): array
    {
        $q = DB::table($m['table'])->whereIn('status', $m['pending']);
        $this->scopeBranch($q, $m['table'], $user);
        $this->scopeApprover($q, $m['table'], $user);
        if (Schema::hasColumn($m['table'], 'deleted_at')) {
            $q->whereNull('deleted_at');
        }
        $q->orderByDesc($m['date'])->limit(200);

        return $q->get()->all();
    }

    /**
     * Where a multi-step matrix has named the next approver, only that person
     * (and super admins) see the document in their inbox.
     */
    private function scopeApprover($query, string $table, $user): void
    {
        if (!$user || $user->isSuperAdmin() || !Schema::hasColumn($table, 'current_approver_id')) {
            return;
        }
        $query->where(function ($q) use ($user) {
            $q->whereNull('current_approver_id')->orWhere('current_approver_id', $user->id);
        });
    }

    /** Non-super-admins only see their own branch, where the table has one. */
    private function scopeBranch($query, string $table, $user): void
    {
        if (!$user || $user->isSuperAdmin() || !$user->branch_id) {
            return;
        }
        if (Schema::hasColumn($table, 'branch_id')) {
            $query->where(function ($q) use ($user) {
                $q->where('branch_id', $user->branch_id)->orWhereNull('branch_id');
            });
        }
    }

    private function shape(string $key, array $m, object $row): array
    {
        return [
            'entity_type' => $key,
            'entity_label' => $m['label'],
            'id' => $row->id,
            'doc_no' => $m['no'] ? ($row->{$m['no']} ?? null) : null,
            'doc_date' => $m['date'] ? ($row->{$m['date']} ?? null) : null,
            'amount' => $m['amount'] ? ($row->{$m['amount']} ?? null) : null,
            'extra' => $m['extra'] ? ($row->{$m['extra']} ?? null) : null,
            'status' => $row->status ?? null,
            'party' => $this->partyName($row),
            'requested_by' => $this->userName($row->created_by ?? null),
        ];
    }

    private function partyName(object $row): ?string
    {
        if (!empty($row->customer_id)) {
            return DB::table('customers')->where('id', $row->customer_id)->value('name');
        }
        if (!empty($row->supplier_id)) {
            return DB::table('suppliers')->where('id', $row->supplier_id)->value('name');
        }
        if (!empty($row->employee_id)) {
            $e = DB::table('employees')->where('id', $row->employee_id)->first(['first_name', 'last_name']);

            return $e ? trim(($e->first_name ?? '') . ' ' . ($e->last_name ?? '')) : null;
        }

        return null;
    }

    private function userName(?string $id): ?string
    {
        if (!$id) {
            return null;
        }
        static $cache = [];

        return $cache[$id] ??= DB::table('users')->where('id', $id)->value('name');
    }
}
