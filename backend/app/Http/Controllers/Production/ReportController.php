<?php

namespace App\Http\Controllers\Production;

use App\Http\Controllers\BaseController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class ReportController extends BaseController
{
    private function dateScope($q, Request $request, string $col)
    {
        if ($request->filled('date_from')) {
            $q->whereDate($col, '>=', $request->date_from);
        }
        if ($request->filled('date_to')) {
            $q->whereDate($col, '<=', $request->date_to);
        }

        return $q;
    }

    /** Daily production sheet: date + shift + section + machine wise. */
    public function daily(Request $request)
    {
        $q = DB::table('prod_entry_lines as l')
            ->join('prod_entries as e', 'e.id', '=', 'l.entry_id')
            ->leftJoin('prod_sections as s', 's.id', '=', 'e.section_id')
            ->leftJoin('prod_shifts as sh', 'sh.id', '=', 'e.shift_id')
            ->leftJoin('prod_machines as m', 'm.id', '=', 'l.machine_id')
            ->leftJoin('prod_moulds as mo', 'mo.id', '=', 'l.mould_id')
            ->leftJoin('item_master as i', 'i.id', '=', 'l.output_item_id')
            ->whereNull('e.deleted_at')
            ->where('e.status', '!=', 'cancelled')
            ->select(
                'e.entry_date', 'e.entry_no', 'e.status', 'e.stage_type',
                'sh.name as shift_name', 's.name as section_name',
                'm.code as machine_code', 'm.name as machine_name',
                'mo.code as mould_code', 'i.item_name as product_name',
                'l.quantity_good', 'l.quantity_reject', 'l.target_qty',
                'l.efficiency_pct', 'l.qty_handed_over'
            );
        $this->dateScope($q, $request, 'e.entry_date');
        foreach (['section_id' => 'e.section_id', 'shift_id' => 'e.shift_id', 'stage_type' => 'e.stage_type'] as $k => $col) {
            if ($request->filled($k)) {
                $q->where($col, $request->$k);
            }
        }

        return $this->success($q->orderBy('e.entry_date')->orderBy('m.code')->get());
    }

    /** Machine-wise output and efficiency. */
    public function byMachine(Request $request)
    {
        $q = DB::table('prod_entry_lines as l')
            ->join('prod_entries as e', 'e.id', '=', 'l.entry_id')
            ->leftJoin('prod_machines as m', 'm.id', '=', 'l.machine_id')
            ->leftJoin('prod_sections as s', 's.id', '=', 'm.section_id')
            ->whereNull('e.deleted_at')->where('e.status', '!=', 'cancelled')
            ->groupBy('m.id', 'm.code', 'm.name', 'm.machine_class', 's.name')
            ->select(
                'm.code as machine_code', 'm.name as machine_name', 'm.machine_class',
                's.name as section_name',
                DB::raw('SUM(l.quantity_good) as total_good'),
                DB::raw('SUM(l.quantity_reject) as total_reject'),
                DB::raw('SUM(l.target_qty) as total_target'),
                DB::raw('ROUND(AVG(l.efficiency_pct), 2) as avg_efficiency')
            );
        $this->dateScope($q, $request, 'e.entry_date');

        return $this->success($q->orderBy('m.code')->get());
    }

    /** Mould-wise output, with owner. */
    public function byMould(Request $request)
    {
        $q = DB::table('prod_entry_lines as l')
            ->join('prod_entries as e', 'e.id', '=', 'l.entry_id')
            ->join('prod_moulds as mo', 'mo.id', '=', 'l.mould_id')
            ->leftJoin('customers as c', 'c.id', '=', 'mo.customer_id')
            ->whereNull('e.deleted_at')->where('e.status', '!=', 'cancelled')
            ->groupBy('mo.id', 'mo.code', 'mo.name', 'mo.ownership', 'mo.cavity_count', 'c.name')
            ->select(
                'mo.code as mould_code', 'mo.name as mould_name', 'mo.ownership',
                'mo.cavity_count', 'c.name as customer_name',
                DB::raw('COUNT(l.id) as run_count'),
                DB::raw('SUM(l.quantity_good) as total_good'),
                DB::raw('SUM(l.quantity_reject) as total_reject')
            );
        $this->dateScope($q, $request, 'e.entry_date');
        if ($request->filled('ownership')) {
            $q->where('mo.ownership', $request->ownership);
        }
        if ($request->filled('customer_id')) {
            $q->where('mo.customer_id', $request->customer_id);
        }

        return $this->success($q->orderBy('mo.code')->get());
    }

    /** Day vs Night. */
    public function byShift(Request $request)
    {
        $q = DB::table('prod_entry_lines as l')
            ->join('prod_entries as e', 'e.id', '=', 'l.entry_id')
            ->leftJoin('prod_shifts as sh', 'sh.id', '=', 'e.shift_id')
            ->leftJoin('prod_sections as s', 's.id', '=', 'e.section_id')
            ->whereNull('e.deleted_at')->where('e.status', '!=', 'cancelled')
            ->groupBy('sh.id', 'sh.name', 's.id', 's.name')
            ->select(
                'sh.name as shift_name', 's.name as section_name',
                DB::raw('SUM(l.quantity_good) as total_good'),
                DB::raw('SUM(l.quantity_reject) as total_reject'),
                DB::raw('ROUND(AVG(l.efficiency_pct), 2) as avg_efficiency')
            );
        $this->dateScope($q, $request, 'e.entry_date');

        return $this->success($q->orderBy('sh.name')->get());
    }

    /** What is lying on the floor, not yet handed over. */
    public function pendingBalance(Request $request)
    {
        $q = DB::table('prod_entry_lines as l')
            ->join('prod_entries as e', 'e.id', '=', 'l.entry_id')
            ->leftJoin('prod_sections as s', 's.id', '=', 'e.section_id')
            ->leftJoin('item_master as i', 'i.id', '=', 'l.output_item_id')
            ->whereNull('e.deleted_at')
            ->where('e.status', 'approved')
            ->whereRaw('l.quantity_good > l.qty_handed_over')
            ->groupBy('s.name', 'i.item_name', 'l.is_final_stage')
            ->select(
                's.name as section_name', 'i.item_name as product_name',
                'l.is_final_stage',
                DB::raw('SUM(l.quantity_good - l.qty_handed_over) as pending_qty')
            );
        $this->dateScope($q, $request, 'e.entry_date');

        return $this->success($q->orderBy('s.name')->get());
    }

    /** Raw material consumed at store receives. */
    public function consumption(Request $request)
    {
        $q = DB::table('prod_consumptions as c')
            ->join('prod_receipt_lines as rl', 'rl.id', '=', 'c.receipt_line_id')
            ->join('prod_receipts as r', 'r.id', '=', 'rl.receipt_id')
            ->leftJoin('item_master as m', 'm.id', '=', 'c.material_id')
            ->leftJoin('item_master as p', 'p.id', '=', 'rl.product_id')
            ->whereNull('r.deleted_at')
            ->where('r.status', 'approved')
            ->groupBy('m.item_name', 'p.item_name', 'c.stage_type')
            ->select(
                'p.item_name as product_name', 'm.item_name as material_name', 'c.stage_type',
                DB::raw('SUM(c.quantity) as total_qty'),
                DB::raw('SUM(c.amount) as total_amount')
            );
        $this->dateScope($q, $request, 'r.receipt_date');

        return $this->success($q->orderBy('p.item_name')->get());
    }

    /** Store receives of finished goods, with cost. */
    public function storeReceipts(Request $request)
    {
        $q = DB::table('prod_receipt_lines as rl')
            ->join('prod_receipts as r', 'r.id', '=', 'rl.receipt_id')
            ->leftJoin('item_master as p', 'p.id', '=', 'rl.product_id')
            ->leftJoin('warehouses as w', 'w.id', '=', 'r.warehouse_id')
            ->leftJoin('prod_sections as s', 's.id', '=', 'r.from_section_id')
            ->whereNull('r.deleted_at')
            ->where('r.receipt_type', 'store')
            ->select(
                'r.receipt_no', 'r.receipt_date', 'r.status',
                's.name as from_section', 'w.name as warehouse_name',
                'p.item_name as product_name',
                'rl.qty_received', 'rl.qty_shortage', 'rl.material_cost', 'rl.unit_cost'
            );
        $this->dateScope($q, $request, 'r.receipt_date');

        return $this->success($q->orderByDesc('r.receipt_date')->get());
    }

    /** Rejection / wastage. */
    public function rejection(Request $request)
    {
        $q = DB::table('prod_entry_lines as l')
            ->join('prod_entries as e', 'e.id', '=', 'l.entry_id')
            ->leftJoin('prod_machines as m', 'm.id', '=', 'l.machine_id')
            ->leftJoin('item_master as i', 'i.id', '=', 'l.output_item_id')
            ->whereNull('e.deleted_at')->where('e.status', '!=', 'cancelled')
            ->groupBy('m.code', 'i.item_name', 'e.stage_type')
            ->select(
                'm.code as machine_code', 'i.item_name as product_name', 'e.stage_type',
                DB::raw('SUM(l.quantity_good) as total_good'),
                DB::raw('SUM(l.quantity_reject) as total_reject'),
                DB::raw('ROUND(SUM(l.quantity_reject) / NULLIF(SUM(l.quantity_good + l.quantity_reject), 0) * 100, 2) as reject_pct')
            );
        $this->dateScope($q, $request, 'e.entry_date');

        return $this->success($q->orderByDesc('total_reject')->get());
    }
}
