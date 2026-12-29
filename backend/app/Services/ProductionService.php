<?php

namespace App\Services;

use App\Models\BillOfMaterial;
use App\Models\ItemMaster;
use App\Models\ProdConsumption;
use App\Models\ProdCycleTime;
use App\Models\ProdEntry;
use App\Models\ProdEntryLine;
use App\Models\ProdFloorAllocation;
use App\Models\ProdMould;
use App\Models\ProdReceipt;
use App\Models\ProdReceiptLine;
use App\Models\ProdRouteStage;
use App\Models\ProdShiftIncharge;
use Illuminate\Support\Facades\DB;

/**
 * Production module service.
 *
 * Stock rule (deliberate): a shift production entry never touches stock.
 * Raw material is consumed and finished-goods stock is created only when the
 * STORE receives the finished product (ProdReceipt of type "store").
 */
class ProductionService
{
    public function __construct(private StockService $stockService)
    {
    }

    // ───────────────────────── numbering ─────────────────────────

    private function nextNumber(string $table, string $column, string $prefix): string
    {
        $date = now()->format('Ymd');
        $like = "{$prefix}-{$date}-%";
        $last = DB::table($table)->where($column, 'like', $like)->max($column);
        $seq = $last ? ((int) substr($last, -4)) + 1 : 1;

        return sprintf('%s-%s-%04d', $prefix, $date, $seq);
    }

    // ─────────────────── cycle time / efficiency ─────────────────

    /**
     * Pieces per minute for a machine + mould (moulding) or machine + product (printing).
     * Returns [cycle_seconds, cavity, pieces_per_minute] — nulls when not configured.
     */
    public function capacity(string $machineId, ?string $mouldId, ?string $productId): array
    {
        $q = ProdCycleTime::where('is_active', true)->where('machine_id', $machineId);
        $ct = $mouldId
            ? (clone $q)->where('mould_id', $mouldId)->first()
            : (clone $q)->where('product_id', $productId)->first();

        // Fall back to a machine-independent setting.
        if (! $ct) {
            $q2 = ProdCycleTime::where('is_active', true)->whereNull('machine_id');
            $ct = $mouldId
                ? (clone $q2)->where('mould_id', $mouldId)->first()
                : (clone $q2)->where('product_id', $productId)->first();
        }

        if (! $ct || $ct->cycle_seconds <= 0) {
            return [null, null, null];
        }

        $cavity = $ct->cavity_override
            ?: ($mouldId ? (int) (ProdMould::find($mouldId)->cavity_count ?? 1) : 1);
        $ppm = (60 / (float) $ct->cycle_seconds) * $cavity;

        return [(float) $ct->cycle_seconds, $cavity, $ppm];
    }

    // ───────────────────── scoping & floor stock ─────────────────

    /**
     * A user mapped as a shift in-charge may only file for the sections/shifts
     * mapped to them. A user with no mapping at all (admin, manager) is not
     * restricted, so the existing roles keep working unchanged.
     */
    public function assertInchargeOf(?string $userId, ?string $sectionId, ?string $shiftId): void
    {
        if (! $userId) {
            return;
        }

        $mapped = ProdShiftIncharge::where('user_id', $userId)->where('is_active', true)->get();
        if ($mapped->isEmpty()) {
            return;
        }

        $ok = $mapped->contains(
            fn ($m) => (! $sectionId || $m->section_id === $sectionId)
                && (! $shiftId || $m->shift_id === $shiftId)
        );

        if (! $ok) {
            throw new \RuntimeException('You are not the in-charge of this section/shift.');
        }
    }

    /** Printing-receive lines of a product that still hold un-consumed floor stock, oldest first. */
    private function floorLines(string $productId)
    {
        return ProdReceiptLine::query()
            ->where('prod_receipt_lines.product_id', $productId)
            ->whereHas('receipt', fn ($q) => $q->where('receipt_type', 'printing')->where('status', 'approved'))
            ->join('prod_receipts', 'prod_receipts.id', '=', 'prod_receipt_lines.receipt_id')
            ->select('prod_receipt_lines.*')
            // withSum must come after the select: a later select() would drop it.
            ->withSum('allocations as allocated', 'quantity')
            ->orderBy('prod_receipts.receipt_date')
            ->orderBy('prod_receipts.receipt_no')
            ->get()
            ->filter(fn ($l) => (float) $l->qty_received - (float) $l->allocated > 0.0001)
            ->values();
    }

    /** Pieces of a product the printing floor still holds. */
    public function floorBalance(string $productId): float
    {
        return (float) $this->floorLines($productId)
            ->sum(fn ($l) => (float) $l->qty_received - (float) $l->allocated);
    }

    /** Draw `$qty` pieces off the printing floor, FIFO, and record where they came from. */
    private function allocateFloor(ProdEntryLine $entryLine, string $productId, float $qty): void
    {
        $lines = $this->floorLines($productId);
        $available = (float) $lines->sum(fn ($l) => (float) $l->qty_received - (float) $l->allocated);

        if ($qty > $available + 0.0001) {
            throw new \RuntimeException(
                "Only {$available} pieces were handed over to printing for this product; {$qty} cannot be entered."
            );
        }

        $left = $qty;
        foreach ($lines as $l) {
            if ($left <= 0.0001) {
                break;
            }
            $free = (float) $l->qty_received - (float) $l->allocated;
            $take = min($free, $left);
            ProdFloorAllocation::create([
                'entry_line_id' => $entryLine->id,
                'receipt_line_id' => $l->id,
                'quantity' => round($take, 3),
            ]);
            $left -= $take;
        }
    }

    // ───────────────────── shift production entry ────────────────

    public function createEntry(array $data, ?string $userId): ProdEntry
    {
        $this->assertInchargeOf($userId, $data['section_id'] ?? null, $data['shift_id'] ?? null);

        return DB::transaction(function () use ($data, $userId) {
            $entry = ProdEntry::create([
                'entry_no' => $this->nextNumber('prod_entries', 'entry_no', 'PE'),
                'entry_date' => $data['entry_date'],
                'shift_id' => $data['shift_id'],
                'section_id' => $data['section_id'],
                'stage_type' => $data['stage_type'],
                'status' => 'draft',
                'branch_id' => $data['branch_id'] ?? null,
                'created_by' => $userId,
                'notes' => $data['notes'] ?? null,
            ]);

            $this->syncEntryLines($entry, $data['lines']);

            return $entry->fresh(['lines.machine', 'lines.mould', 'lines.outputItem', 'shift', 'section']);
        });
    }

    public function updateEntry(ProdEntry $entry, array $data): ProdEntry
    {
        if ($entry->status !== 'draft') {
            throw new \RuntimeException('Only a draft entry can be edited.');
        }

        $this->assertInchargeOf(
            $entry->created_by,
            $data['section_id'] ?? $entry->section_id,
            $data['shift_id'] ?? $entry->shift_id
        );

        return DB::transaction(function () use ($entry, $data) {
            $entry->update(array_filter([
                'entry_date' => $data['entry_date'] ?? null,
                'shift_id' => $data['shift_id'] ?? null,
                'section_id' => $data['section_id'] ?? null,
                'notes' => $data['notes'] ?? null,
            ], fn ($v) => $v !== null));

            if (isset($data['lines'])) {
                ProdFloorAllocation::whereIn('entry_line_id', $entry->lines()->pluck('id'))->delete();
                $entry->lines()->delete();
                $this->syncEntryLines($entry, $data['lines']);
            }

            return $entry->fresh(['lines.machine', 'lines.mould', 'lines.outputItem']);
        });
    }

    private function syncEntryLines(ProdEntry $entry, array $lines): void
    {
        foreach ($lines as $l) {
            $stage = ! empty($l['route_stage_id']) ? ProdRouteStage::find($l['route_stage_id']) : null;

            $outputItem = $l['output_item_id']
                ?? $stage?->output_item_id
                ?? (! empty($l['mould_id']) ? ProdMould::find($l['mould_id'])?->product_id : null);

            if (! $outputItem) {
                throw new \RuntimeException('Output product could not be resolved for a production line.');
            }

            [$cycle, $cavity, $ppm] = $this->capacity(
                $l['machine_id'],
                $l['mould_id'] ?? null,
                $outputItem
            );

            $running = isset($l['running_minutes']) ? (float) $l['running_minutes'] : null;
            $target = ($ppm && $running) ? round($ppm * $running, 3) : null;
            $good = (float) ($l['quantity_good'] ?? 0);
            $eff = ($target && $target > 0) ? round($good / $target * 100, 2) : null;

            $created = ProdEntryLine::create([
                'entry_id' => $entry->id,
                'machine_id' => $l['machine_id'],
                'mould_id' => $l['mould_id'] ?? null,
                'route_id' => $l['route_id'] ?? $stage?->route_id,
                'route_stage_id' => $l['route_stage_id'] ?? null,
                'input_item_id' => $l['input_item_id'] ?? $stage?->input_item_id,
                'output_item_id' => $outputItem,
                'quantity_good' => $good,
                'quantity_reject' => $l['quantity_reject'] ?? 0,
                'running_minutes' => $running,
                'downtime_minutes' => $l['downtime_minutes'] ?? null,
                'cycle_seconds' => $cycle,
                'cavity_count' => $cavity,
                'target_qty' => $target,
                'efficiency_pct' => $eff,
                'qty_handed_over' => 0,
                'is_final_stage' => (bool) ($stage?->is_final ?? false),
                'remarks' => $l['remarks'] ?? null,
            ]);

            // A printing stage can only work on pieces the printing in-charge was
            // actually handed; draw them off the floor FIFO so the raw material of
            // the upstream stage can be traced at the store receive.
            if ($entry->stage_type === 'printing') {
                $inputItem = $l['input_item_id'] ?? $stage?->input_item_id;
                if (! $inputItem) {
                    throw new \RuntimeException('The input product of a printing line could not be resolved.');
                }
                $processed = $good + (float) ($l['quantity_reject'] ?? 0);
                if ($processed > 0) {
                    $this->allocateFloor($created, $inputItem, $processed);
                }
            }
        }
    }

    public function approveEntry(ProdEntry $entry, ?string $userId): ProdEntry
    {
        if ($entry->status !== 'draft') {
            throw new \RuntimeException('Only a draft entry can be approved.');
        }
        $entry->update([
            'status' => 'approved',
            'approved_by' => $userId,
            'approved_at' => now(),
        ]);

        return $entry->fresh('lines');
    }

    public function cancelEntry(ProdEntry $entry): ProdEntry
    {
        $handed = $entry->lines()->sum('qty_handed_over');
        if ($handed > 0) {
            throw new \RuntimeException('This entry has already been handed over; it can no longer be cancelled.');
        }
        // Cancelling gives any printing floor stock this entry drew on back.
        ProdFloorAllocation::whereIn('entry_line_id', $entry->lines()->pluck('id'))->delete();
        $entry->update(['status' => 'cancelled']);

        return $entry->fresh();
    }

    // ───────────────────── pending handover lists ────────────────

    /**
     * Lines waiting to be received.
     *   type "printing": approved non-final moulding output whose route has a next stage.
     *   type "store"   : approved final-stage output not yet taken into the store.
     */
    public function pending(string $type, array $filters = [])
    {
        $q = ProdEntryLine::query()
            ->select('prod_entry_lines.*')
            ->join('prod_entries', 'prod_entries.id', '=', 'prod_entry_lines.entry_id')
            ->whereNull('prod_entries.deleted_at')
            ->where('prod_entries.status', 'approved')
            ->whereRaw('prod_entry_lines.quantity_good > prod_entry_lines.qty_handed_over')
            ->with(['outputItem', 'machine', 'mould', 'entry.shift', 'entry.section']);

        $q->where('prod_entry_lines.is_final_stage', $type === 'store');

        if (! empty($filters['section_id'])) {
            $q->where('prod_entries.section_id', $filters['section_id']);
        }
        if (! empty($filters['date_from'])) {
            $q->whereDate('prod_entries.entry_date', '>=', $filters['date_from']);
        }
        if (! empty($filters['date_to'])) {
            $q->whereDate('prod_entries.entry_date', '<=', $filters['date_to']);
        }
        if (! empty($filters['product_id'])) {
            $q->where('prod_entry_lines.output_item_id', $filters['product_id']);
        }

        return $q->orderBy('prod_entries.entry_date')->get();
    }

    // ──────────────────────────── receives ───────────────────────

    public function createReceipt(array $data, ?string $userId): ProdReceipt
    {
        // The receiving in-charge must own the section he is receiving into.
        if (($data['receipt_type'] ?? null) === 'printing') {
            $this->assertInchargeOf($userId, $data['to_section_id'] ?? null, $data['shift_id'] ?? null);
        }

        return DB::transaction(function () use ($data, $userId) {
            $type = $data['receipt_type']; // printing | store

            $receipt = ProdReceipt::create([
                'receipt_no' => $this->nextNumber(
                    'prod_receipts', 'receipt_no', $type === 'store' ? 'SR' : 'PR'
                ),
                'receipt_type' => $type,
                'receipt_date' => $data['receipt_date'],
                'shift_id' => $data['shift_id'] ?? null,
                'from_section_id' => $data['from_section_id'] ?? null,
                'to_section_id' => $data['to_section_id'] ?? null,
                'warehouse_id' => $data['warehouse_id'] ?? null,
                'status' => 'draft',
                'branch_id' => $data['branch_id'] ?? null,
                'created_by' => $userId,
                'notes' => $data['notes'] ?? null,
            ]);

            foreach ($data['lines'] as $l) {
                $line = ProdEntryLine::findOrFail($l['entry_line_id']);
                $qty = (float) $l['qty_received'];
                $pending = (float) $line->quantity_good - (float) $line->qty_handed_over;

                if ($qty <= 0) {
                    throw new \RuntimeException('Received quantity must be greater than zero.');
                }
                if ($qty > $pending + 0.0001) {
                    throw new \RuntimeException(
                        "Cannot receive {$qty}; only {$pending} is pending on this production line."
                    );
                }
                if ($type === 'store' && ! $line->is_final_stage) {
                    throw new \RuntimeException('This item still has a production stage left; the store cannot receive it yet.');
                }
                if ($type === 'printing' && $line->is_final_stage) {
                    throw new \RuntimeException('This item needs no printing; it goes straight to the store.');
                }

                ProdReceiptLine::create([
                    'receipt_id' => $receipt->id,
                    'entry_line_id' => $line->id,
                    'product_id' => $line->output_item_id,
                    'qty_sent' => $pending,
                    'qty_received' => $qty,
                    'qty_shortage' => max(0, $pending - $qty),
                    'remarks' => $l['remarks'] ?? null,
                ]);
            }

            return $receipt->fresh(['lines.product', 'lines.entryLine']);
        });
    }

    /**
     * Approving a receipt is what makes it real.
     *   printing receive -> the source line is marked handed over (floor transfer only).
     *   store receive    -> raw material is consumed for every stage of the route and
     *                       the finished product enters stock.
     */
    public function approveReceipt(ProdReceipt $receipt, ?string $userId): ProdReceipt
    {
        if ($receipt->status !== 'draft') {
            throw new \RuntimeException('Only a draft receive can be approved.');
        }

        return DB::transaction(function () use ($receipt, $userId) {
            $receipt->load('lines.entryLine');

            foreach ($receipt->lines as $line) {
                $entryLine = $line->entryLine;
                $qty = (float) $line->qty_received;

                $pending = (float) $entryLine->quantity_good - (float) $entryLine->qty_handed_over;
                if ($qty > $pending + 0.0001) {
                    throw new \RuntimeException('Pending quantity changed; please review this receive.');
                }

                $entryLine->increment('qty_handed_over', $qty);

                if ($receipt->receipt_type === 'store') {
                    $cost = $this->consumeForStoreReceipt($receipt, $line, $entryLine, $qty);
                    $line->update([
                        'material_cost' => round($cost, 2),
                        'unit_cost' => $qty > 0 ? round($cost / $qty, 4) : 0,
                    ]);
                    $this->receiveFinishedGoods($receipt, $line, $qty, $cost);
                }
            }

            $receipt->update([
                'status' => 'approved',
                'approved_by' => $userId,
                'approved_at' => now(),
            ]);

            return $receipt->fresh(['lines.product', 'lines.consumptions.material']);
        });
    }

    /**
     * Consume raw material for every stage of the product's route, pro rata to the
     * quantity the store actually received. Returns the total material cost.
     */
    /**
     * Raw material is consumed against the pieces each stage actually *processed*,
     * not the pieces the store received: a rejected piece ate its material too.
     * The receiving stage is uplifted by its own good/reject ratio; the upstream
     * stages are traced through the printing floor allocations and uplifted by
     * their own ratio. Keyed by route_stage_id, with `__self` as the fallback.
     *
     * @return array<string,float>
     */
    private function processedByStage(ProdEntryLine $entryLine, float $qty): array
    {
        $good = (float) $entryLine->quantity_good;
        $reject = (float) $entryLine->quantity_reject;
        $own = $good > 0 ? $qty * ($good + $reject) / $good : $qty;

        $map = ['__self' => $own];
        if ($entryLine->route_stage_id) {
            $map[$entryLine->route_stage_id] = $own;
        }

        $allocs = $entryLine->allocations()->with('receiptLine.entryLine')->get();
        $allocTotal = (float) $allocs->sum('quantity');

        foreach ($allocs as $a) {
            $src = $a->receiptLine?->entryLine;
            if (! $src || ! $src->route_stage_id || $allocTotal <= 0) {
                continue;
            }
            $sGood = (float) $src->quantity_good;
            $sReject = (float) $src->quantity_reject;
            $share = (float) $a->quantity / $allocTotal;
            $up = $own * $share;
            $up = $sGood > 0 ? $up * ($sGood + $sReject) / $sGood : $up;
            $map[$src->route_stage_id] = ($map[$src->route_stage_id] ?? 0) + $up;
        }

        return $map;
    }

    private function consumeForStoreReceipt(
        ProdReceipt $receipt,
        ProdReceiptLine $line,
        ProdEntryLine $entryLine,
        float $qty
    ): float {
        $total = 0.0;
        $processed = $this->processedByStage($entryLine, $qty);

        $stages = $entryLine->route_id
            ? ProdRouteStage::where('route_id', $entryLine->route_id)->orderBy('seq')->get()
            : collect();

        // No route configured: fall back to a BOM registered against the product itself.
        if ($stages->isEmpty()) {
            $bom = BillOfMaterial::where('product_id', $line->product_id)->first();
            $stages = collect($bom ? [(object) ['bom_id' => $bom->id, 'stage_type' => 'moulding']] : []);
        }

        foreach ($stages as $stage) {
            if (empty($stage->bom_id)) {
                continue;
            }
            $bom = BillOfMaterial::with('items')->find($stage->bom_id);
            if (! $bom) {
                continue;
            }
            $base = (float) ($bom->base_quantity ?: 1);
            $stageQty = $processed[$stage->id ?? '__self'] ?? $processed['__self'];

            foreach ($bom->items as $item) {
                $useQty = (float) $item->quantity / $base * $stageQty;
                $material = ItemMaster::find($item->material_id);
                $rate = (float) ($material->cost_price ?? 0);
                $amount = $useQty * $rate;
                $total += $amount;

                $this->stockService->assertSufficient(
                    $item->material_id,
                    null,
                    $useQty,
                    $material->item_name ?? $item->material_id
                );

                $this->stockService->createLedgerEntry([
                    'transaction_type' => 'production_consumption',
                    'transaction_id' => $receipt->id,
                    'item_id' => $item->material_id,
                    'branch_id' => $receipt->branch_id,
                    'warehouse_id' => null,
                    'quantity_out' => $useQty,
                    'unit_cost' => $rate,
                    'reference_number' => $receipt->receipt_no,
                    'transaction_date' => $receipt->receipt_date,
                ]);

                ProdConsumption::create([
                    'receipt_line_id' => $line->id,
                    'bom_id' => $bom->id,
                    'stage_type' => $stage->stage_type ?? 'moulding',
                    'material_id' => $item->material_id,
                    'quantity' => round($useQty, 4),
                    'rate' => round($rate, 4),
                    'amount' => round($amount, 2),
                ]);
            }
        }

        return $total;
    }

    private function receiveFinishedGoods(ProdReceipt $receipt, ProdReceiptLine $line, float $qty, float $cost): void
    {
        $this->stockService->createLedgerEntry([
            'transaction_type' => 'production_receipt',
            'transaction_id' => $receipt->id,
            'item_id' => $line->product_id,
            'branch_id' => $receipt->branch_id,
            'warehouse_id' => $receipt->warehouse_id,
            'quantity_in' => $qty,
            'unit_cost' => $qty > 0 ? $cost / $qty : 0,
            'reference_number' => $receipt->receipt_no,
            'transaction_date' => $receipt->receipt_date,
        ]);

        if ($receipt->warehouse_id) {
            $this->stockService->updateWarehouseStock($line->product_id, $receipt->warehouse_id, $qty);
        }
    }

    public function cancelReceipt(ProdReceipt $receipt): ProdReceipt
    {
        if ($receipt->status === 'approved') {
            throw new \RuntimeException('An approved receive cannot be cancelled; reverse it instead.');
        }
        $receipt->update(['status' => 'cancelled']);

        return $receipt->fresh();
    }
}
