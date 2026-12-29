<?php

namespace App\Http\Controllers\Production;

use App\Http\Controllers\BaseController;
use App\Models\ProdReceipt;
use App\Services\ProductionService;
use Illuminate\Http\Request;

class ReceiptController extends BaseController
{
    public function __construct(private ProductionService $service)
    {
    }

    /** Production lines still waiting to be received. */
    public function pending(Request $request)
    {
        $request->validate(['type' => 'required|in:printing,store']);

        return $this->success($this->service->pending($request->type, $request->only([
            'section_id', 'date_from', 'date_to', 'product_id',
        ])));
    }

    public function index(Request $request)
    {
        $q = ProdReceipt::with(['shift', 'fromSection', 'toSection', 'warehouse', 'creator', 'lines.product']);
        foreach (['receipt_type', 'status', 'from_section_id', 'warehouse_id'] as $f) {
            if ($request->filled($f)) {
                $q->where($f, $request->$f);
            }
        }
        if ($request->filled('date_from')) {
            $q->whereDate('receipt_date', '>=', $request->date_from);
        }
        if ($request->filled('date_to')) {
            $q->whereDate('receipt_date', '<=', $request->date_to);
        }

        return $this->success($q->orderByDesc('receipt_date')->orderByDesc('created_at')
            ->paginate($request->per_page ?? 50));
    }

    public function show($id)
    {
        return $this->success(
            ProdReceipt::with([
                'shift', 'fromSection', 'toSection', 'warehouse', 'creator', 'approver',
                'lines.product', 'lines.entryLine.machine', 'lines.consumptions.material',
            ])->findOrFail($id)
        );
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'receipt_type' => 'required|in:printing,store',
            'receipt_date' => 'required|date',
            'shift_id' => 'nullable|uuid|exists:prod_shifts,id',
            'from_section_id' => 'nullable|uuid|exists:prod_sections,id',
            'to_section_id' => 'nullable|uuid|exists:prod_sections,id',
            'warehouse_id' => 'nullable|uuid|exists:warehouses,id',
            'branch_id' => 'nullable|uuid|exists:branches,id',
            'notes' => 'nullable|string',
            'lines' => 'required|array|min:1',
            'lines.*.entry_line_id' => 'required|uuid|exists:prod_entry_lines,id',
            'lines.*.qty_received' => 'required|numeric|min:0.001',
            'lines.*.remarks' => 'nullable|string',
        ]);

        if ($data['receipt_type'] === 'store' && empty($data['warehouse_id'])) {
            return $this->error('A store receive must name the warehouse.', 422);
        }

        try {
            return $this->created($this->service->createReceipt($data, $request->user()?->id), 'Receive saved');
        } catch (\RuntimeException $e) {
            return $this->error($e->getMessage(), 422);
        }
    }

    public function approve(Request $request, $id)
    {
        try {
            return $this->success(
                $this->service->approveReceipt(ProdReceipt::findOrFail($id), $request->user()?->id),
                'Receive approved'
            );
        } catch (\RuntimeException $e) {
            return $this->error($e->getMessage(), 422);
        }
    }

    public function cancel($id)
    {
        try {
            return $this->success($this->service->cancelReceipt(ProdReceipt::findOrFail($id)), 'Receive cancelled');
        } catch (\RuntimeException $e) {
            return $this->error($e->getMessage(), 422);
        }
    }

    public function destroy($id)
    {
        $receipt = ProdReceipt::findOrFail($id);
        if ($receipt->status === 'approved') {
            return $this->error('An approved receive cannot be deleted.', 422);
        }
        $receipt->lines()->delete();
        $receipt->delete();

        return $this->success(null, 'Receive deleted');
    }
}
