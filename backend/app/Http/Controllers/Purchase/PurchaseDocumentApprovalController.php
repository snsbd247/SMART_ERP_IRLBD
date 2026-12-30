<?php

namespace App\Http\Controllers\Purchase;

use App\Http\Controllers\BaseController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Server-side approve/reject for purchase requisitions and purchase orders.
 *
 * Until now these two were approved straight from the browser through the
 * generic table API. Neither posts stock or accounting on approval — it is a
 * status change plus a purchase_audit_log row — so the same work is done here,
 * which lets the digital approval inbox decide them from a phone.
 *
 * GRNs and supplier bills are deliberately NOT here: their approval posts
 * inventory and a journal voucher from the browser, and moving that is a
 * separate job.
 */
class PurchaseDocumentApprovalController extends BaseController
{
    public function approveRequisition(Request $request, string $id)
    {
        return $this->setStatus($request, 'purchase_requisitions', 'pr_no', 'PR', $id, 'submitted', 'approved');
    }

    public function rejectRequisition(Request $request, string $id)
    {
        return $this->setStatus($request, 'purchase_requisitions', 'pr_no', 'PR', $id, 'submitted', 'rejected');
    }

    public function approveOrder(Request $request, string $id)
    {
        return $this->setStatus($request, 'purchase_orders_v2', 'po_no', 'PO', $id, 'pending_approval', 'approved');
    }

    public function rejectOrder(Request $request, string $id)
    {
        return $this->setStatus($request, 'purchase_orders_v2', 'po_no', 'PO', $id, 'pending_approval', 'cancelled');
    }

    private function setStatus(
        Request $request,
        string $table,
        string $noColumn,
        string $docType,
        string $id,
        string $expected,
        string $target
    ) {
        $row = DB::table($table)->where('id', $id)->first();
        if (!$row) {
            return $this->error('Document not found.', 404);
        }
        if ($row->status !== $expected) {
            return $this->error('This document is no longer pending (status: ' . $row->status . ').', 422);
        }

        $user = $request->user();
        $patch = ['status' => $target, 'updated_at' => now()];

        // Multi-step approval: honour purchase_approval_matrix when it is set up
        // for this document type and amount. With no matching rows the document
        // is approved in one step, exactly as before.
        if ($target === 'approved') {
            $steps = $this->matrixSteps($docType, $row);
            if (count($steps) > 0) {
                $index = (int) ($row->current_step ?? 0);
                $step = $steps[$index] ?? null;
                if (!$step) {
                    return $this->error('Approval step configuration has changed; please review the approval matrix.', 422);
                }
                if (!$this->mayApproveStep($user, $step)) {
                    return $this->error(
                        'This document is waiting for ' .
                        ($step->approver_role ?: 'the assigned approver') . ' at step ' . ($index + 1) . '.',
                        403
                    );
                }

                $isLastStep = $index + 1 >= count($steps);
                if ($isLastStep) {
                    $patch['current_step'] = $index + 1;
                    $patch['current_approver_id'] = null;
                } else {
                    // Stay pending and hand the document to the next approver.
                    $patch['status'] = $expected;
                    $patch['current_step'] = $index + 1;
                    $patch['current_approver_id'] = $steps[$index + 1]->approver_user_id;
                    $target = $expected;
                }
            }
        }

        if ($target === 'approved' && property_exists($row, 'approved_by')) {
            $patch['approved_by'] = $user?->id;
            $patch['approved_at'] = now();
        }
        if ($target !== 'approved'
            && !array_key_exists('current_approver_id', $patch)
            && property_exists($row, 'current_approver_id')) {
            $patch['current_approver_id'] = null;
        }

        DB::transaction(function () use ($table, $id, $patch, $docType, $row, $noColumn, $target, $expected, $user, $request) {
            DB::table($table)->where('id', $id)->update($patch);

            DB::table('purchase_audit_log')->insert([
                'id' => (string) Str::uuid(),
                'document_type' => $docType,
                'document_id' => $id,
                'document_no' => $row->{$noColumn} ?? null,
                'action' => $target === $expected && isset($patch['current_step'])
                    ? 'APPROVED_STEP_' . $patch['current_step']
                    : strtoupper($target),
                'performed_by' => $user?->id,
                'performed_by_name' => $user?->name,
                'notes' => $request->input('note'),
                'ip_address' => $request->ip(),
                'created_at' => now(),
            ]);
        });

        return $this->success([
            'id' => $id,
            'status' => $target,
        ], 'Status: ' . $target);
    }

    /**
     * The approval steps configured for this document, in order.
     *
     * A matrix row with a null branch or purchase type applies to all of them;
     * max_amount null means "and above".
     */
    private function matrixSteps(string $docType, object $row): array
    {
        $amount = (float) ($row->grand_total ?? $row->estimated_total ?? 0);

        return DB::table('purchase_approval_matrix')
            ->where('document_type', $docType)
            ->where('is_active', 1)
            ->where(fn ($q) => $q->whereNull('branch_id')->orWhere('branch_id', $row->branch_id ?? null))
            ->where(fn ($q) => $q->whereNull('purchase_type_id')->orWhere('purchase_type_id', $row->purchase_type_id ?? null))
            ->where(fn ($q) => $q->whereNull('min_amount')->orWhere('min_amount', '<=', $amount))
            ->where(fn ($q) => $q->whereNull('max_amount')->orWhere('max_amount', '>=', $amount))
            ->orderBy('step_order')
            ->get()
            ->all();
    }

    /** A named user, a named role, or a super admin may clear a step. */
    private function mayApproveStep(?\App\Models\User $user, object $step): bool
    {
        if (!$user) {
            return false;
        }
        if ($user->isSuperAdmin()) {
            return true;
        }
        if ($step->approver_user_id && $step->approver_user_id === $user->id) {
            return true;
        }
        if ($step->approver_role && $user->hasRole($step->approver_role)) {
            return true;
        }

        return false;
    }
}
