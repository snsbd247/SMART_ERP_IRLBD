<?php

namespace App\Http\Controllers\Store;

use App\Http\Controllers\BaseController;
use App\Services\StockService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Store requisition & issue slip.
 *
 * A section raises a requisition, it is approved through the unified approval
 * inbox, and the store then issues against it. Issuing posts stock out of the
 * store warehouse through StockService, so the stock ledger stays correct.
 */
class StoreRequisitionController extends BaseController
{
    public function __construct(private StockService $stock)
    {
    }

    // ───────────────────────────── requisition ─────────────────────────────

    public function store(Request $request)
    {
        $data = $request->validate([
            'req_date' => 'required|date',
            'department' => 'nullable|string|max:150',
            'section_id' => 'nullable|string|max:36',
            'requested_by' => 'nullable|string|max:36',
            'requested_by_name' => 'nullable|string|max:150',
            'warehouse_id' => 'nullable|string|max:36',
            'purpose' => 'nullable|string|max:300',
            'required_by' => 'nullable|string|max:30',
            'branch_id' => 'nullable|string|max:36',
            'remarks' => 'nullable|string|max:500',
            'items' => 'required|array|min:1',
            'items.*.item_id' => 'required|string|max:36',
            'items.*.description' => 'nullable|string|max:300',
            'items.*.uom' => 'nullable|string|max:30',
            'items.*.requested_qty' => 'required|numeric|min:0.0001',
            'items.*.remarks' => 'nullable|string|max:300',
        ]);

        $id = (string) Str::uuid();
        $now = now();
        $user = $request->user();

        DB::transaction(function () use ($data, $id, $now, $user) {
            DB::table('store_requisitions')->insert([
                'id' => $id,
                'req_no' => $this->nextNumber('store_requisitions', 'req_no', 'SR'),
                'req_date' => $data['req_date'],
                'department' => $data['department'] ?? null,
                'section_id' => $data['section_id'] ?? null,
                'requested_by' => $data['requested_by'] ?? null,
                'requested_by_name' => $data['requested_by_name'] ?? $user?->name,
                'warehouse_id' => $data['warehouse_id'] ?? null,
                'purpose' => $data['purpose'] ?? null,
                'required_by' => $data['required_by'] ?? null,
                'status' => 'pending',
                'branch_id' => $data['branch_id'] ?? null,
                'created_by' => $user?->id,
                'remarks' => $data['remarks'] ?? null,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            foreach ($data['items'] as $line) {
                DB::table('store_requisition_items')->insert([
                    'id' => (string) Str::uuid(),
                    'requisition_id' => $id,
                    'item_id' => $line['item_id'],
                    'description' => $line['description'] ?? null,
                    'uom' => $line['uom'] ?? null,
                    'requested_qty' => $line['requested_qty'],
                    'approved_qty' => 0,
                    'issued_qty' => 0,
                    'remarks' => $line['remarks'] ?? null,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
        });

        return $this->created($this->requisition($id), 'Requisition created and sent for approval.');
    }

    public function show(Request $request, string $id)
    {
        $row = $this->requisition($id);
        if (!$row) return $this->error('Requisition not found.', 404);

        return $this->success($row);
    }

    /** Called by the unified approval inbox. */
    public function approve(Request $request, string $id)
    {
        $row = DB::table('store_requisitions')->where('id', $id)->whereNull('deleted_at')->first();
        if (!$row) return $this->error('Requisition not found.', 404);
        if ($row->status !== 'pending') {
            return $this->error('This requisition is no longer pending (status: ' . $row->status . ').', 422);
        }

        // An approver may cut the quantity down: approved_qty defaults to what was asked.
        $approved = collect($request->input('approved_qty', []))->all();

        DB::transaction(function () use ($id, $request, $approved) {
            foreach (DB::table('store_requisition_items')->where('requisition_id', $id)->get() as $line) {
                $qty = array_key_exists($line->id, $approved) ? (float) $approved[$line->id] : (float) $line->requested_qty;
                DB::table('store_requisition_items')->where('id', $line->id)
                    ->update(['approved_qty' => $qty, 'updated_at' => now()]);
            }

            DB::table('store_requisitions')->where('id', $id)->update([
                'status' => 'approved',
                'approved_by' => $request->user()?->id,
                'approved_at' => now(),
                'updated_at' => now(),
            ]);
        });

        return $this->success($this->requisition($id), 'Approved.');
    }

    /** Called by the unified approval inbox. */
    public function reject(Request $request, string $id)
    {
        $row = DB::table('store_requisitions')->where('id', $id)->whereNull('deleted_at')->first();
        if (!$row) return $this->error('Requisition not found.', 404);
        if ($row->status !== 'pending') {
            return $this->error('This requisition is no longer pending (status: ' . $row->status . ').', 422);
        }

        DB::table('store_requisitions')->where('id', $id)->update([
            'status' => 'rejected',
            'remarks' => $request->input('note') ?: $row->remarks,
            'updated_at' => now(),
        ]);

        return $this->success($this->requisition($id), 'Rejected.');
    }

    // ────────────────────────────── issue slip ──────────────────────────────

    /**
     * The store issues material against an approved requisition. Stock leaves
     * the store warehouse here, never at approval time.
     */
    public function issue(Request $request, string $id)
    {
        $data = $request->validate([
            'issue_date' => 'required|date',
            'warehouse_id' => 'required|string|max:36',
            'issued_to' => 'nullable|string|max:150',
            'remarks' => 'nullable|string|max:500',
            'lines' => 'required|array|min:1',
            'lines.*.requisition_item_id' => 'required|string|max:36',
            'lines.*.qty' => 'required|numeric|min:0',
            'lines.*.unit_cost' => 'nullable|numeric|min:0',
            'lines.*.remarks' => 'nullable|string|max:300',
        ]);

        $req = DB::table('store_requisitions')->where('id', $id)->whereNull('deleted_at')->first();
        if (!$req) return $this->error('Requisition not found.', 404);
        if (!in_array($req->status, ['approved', 'partially_issued'], true)) {
            return $this->error('Only an approved requisition can be issued (status: ' . $req->status . ').', 422);
        }

        $reqItems = DB::table('store_requisition_items')->where('requisition_id', $id)->get()->keyBy('id');
        $lines = array_values(array_filter($data['lines'], fn ($l) => (float) $l['qty'] > 0));
        if (count($lines) === 0) return $this->error('Nothing to issue.', 422);

        // Validate every line before touching stock.
        foreach ($lines as $line) {
            $reqItem = $reqItems->get($line['requisition_item_id']);
            if (!$reqItem) return $this->error('A line does not belong to this requisition.', 422);

            $remaining = (float) $reqItem->approved_qty - (float) $reqItem->issued_qty;
            if ((float) $line['qty'] > $remaining + 0.0001) {
                return $this->error(
                    'Issue quantity is more than the approved balance for one item (approved balance: ' . $remaining . ').',
                    422
                );
            }
            $this->stock->assertSufficient($reqItem->item_id, $data['warehouse_id'], (float) $line['qty']);
        }

        $issueId = (string) Str::uuid();
        $now = now();

        DB::transaction(function () use ($data, $lines, $reqItems, $req, $id, $issueId, $now, $request) {
            $issueNo = $this->nextNumber('store_issues', 'issue_no', 'SI');

            DB::table('store_issues')->insert([
                'id' => $issueId,
                'issue_no' => $issueNo,
                'issue_date' => $data['issue_date'],
                'requisition_id' => $id,
                'warehouse_id' => $data['warehouse_id'],
                'issued_to' => $data['issued_to'] ?? $req->requested_by_name,
                'department' => $req->department,
                'section_id' => $req->section_id,
                'status' => 'issued',
                'branch_id' => $req->branch_id,
                'created_by' => $request->user()?->id,
                'remarks' => $data['remarks'] ?? null,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            foreach ($lines as $line) {
                $reqItem = $reqItems->get($line['requisition_item_id']);
                $qty = (float) $line['qty'];
                $unitCost = (float) ($line['unit_cost'] ?? 0);

                DB::table('store_issue_items')->insert([
                    'id' => (string) Str::uuid(),
                    'issue_id' => $issueId,
                    'requisition_item_id' => $reqItem->id,
                    'item_id' => $reqItem->item_id,
                    'uom' => $reqItem->uom,
                    'qty' => $qty,
                    'unit_cost' => $unitCost,
                    'remarks' => $line['remarks'] ?? null,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);

                DB::table('store_requisition_items')->where('id', $reqItem->id)->update([
                    'issued_qty' => (float) $reqItem->issued_qty + $qty,
                    'updated_at' => $now,
                ]);

                // Stock leaves the store.
                $this->stock->createLedgerEntry([
                    'transaction_type' => 'store_issue',
                    'transaction_id' => $issueId,
                    'item_id' => $reqItem->item_id,
                    'branch_id' => $req->branch_id,
                    'warehouse_id' => $data['warehouse_id'],
                    'quantity_in' => 0,
                    'quantity_out' => $qty,
                    'unit_cost' => $unitCost,
                    'reference_number' => $issueNo,
                    'transaction_date' => $data['issue_date'],
                ]);
                $this->stock->updateWarehouseStock($reqItem->item_id, $data['warehouse_id'], -$qty);
                $this->stock->createBulkMovements(
                    [['product_id' => $reqItem->item_id, 'quantity' => $qty]],
                    'store_issue', 'store_issue', $issueId, $req->branch_id, -1,
                );
            }

            // Fully issued when nothing approved is left outstanding.
            $outstanding = DB::table('store_requisition_items')
                ->where('requisition_id', $id)
                ->whereRaw('issued_qty < approved_qty')
                ->count();

            DB::table('store_requisitions')->where('id', $id)->update([
                'status' => $outstanding > 0 ? 'partially_issued' : 'issued',
                'updated_at' => $now,
            ]);
        });

        return $this->created([
            'issue' => DB::table('store_issues')->where('id', $issueId)->first(),
            'items' => DB::table('store_issue_items')->where('issue_id', $issueId)->get(),
            'requisition' => $this->requisition($id),
        ], 'Material issued.');
    }

    public function showIssue(Request $request, string $id)
    {
        $issue = DB::table('store_issues')->where('id', $id)->whereNull('deleted_at')->first();
        if (!$issue) return $this->error('Issue slip not found.', 404);

        return $this->success([
            'issue' => $issue,
            'items' => DB::table('store_issue_items')->where('issue_id', $id)->get(),
        ]);
    }

    // ─────────────────────────────── helpers ───────────────────────────────

    private function requisition(string $id): ?array
    {
        $row = DB::table('store_requisitions')->where('id', $id)->whereNull('deleted_at')->first();
        if (!$row) return null;

        return [
            'requisition' => $row,
            'items' => DB::table('store_requisition_items')->where('requisition_id', $id)->orderBy('created_at')->get(),
            'issues' => DB::table('store_issues')->where('requisition_id', $id)->whereNull('deleted_at')->get(),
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
