<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Production module — transaction tables.
 *
 * Flow:
 *   1. Section in-charge files a shift production entry (prod_entries + lines).
 *      -> output sits on the floor, no stock/raw-material effect yet.
 *   2. Printing in-charge receives from the moulding floor (prod_receipts type=printing),
 *      then files his own production entry for the printed output.
 *   3. Store receives the finished goods (prod_receipts type=store).
 *      -> THIS is where raw material is consumed (all stages of the route)
 *         and finished-goods stock is created.
 */
return new class extends Migration
{
    public function up(): void
    {
        // ─── Shift production entry (header) ─────────────────────
        Schema::create('prod_entries', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('entry_no', 30)->unique();
            $table->date('entry_date');
            $table->uuid('shift_id');
            $table->uuid('section_id');
            $table->string('stage_type', 20);                 // moulding | printing
            $table->string('status', 20)->default('draft');   // draft | approved | cancelled
            $table->uuid('branch_id')->nullable();
            $table->uuid('created_by')->nullable();
            $table->uuid('approved_by')->nullable();
            $table->timestamp('approved_at')->nullable();
            $table->text('notes')->nullable();
            $table->timestamps();
            $table->softDeletes();
            $table->index(['entry_date', 'shift_id']);
            $table->index('section_id');
            $table->index('status');
        });

        // ─── Shift production entry (machine-wise lines) ─────────
        Schema::create('prod_entry_lines', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('entry_id');
            $table->uuid('machine_id');
            $table->uuid('mould_id')->nullable();             // moulding only
            $table->uuid('route_id')->nullable();
            $table->uuid('route_stage_id')->nullable();
            $table->uuid('input_item_id')->nullable();        // consumed WIP (printing stage)
            $table->uuid('output_item_id');                   // produced item
            $table->decimal('quantity_good', 15, 3)->default(0);
            $table->decimal('quantity_reject', 15, 3)->default(0);
            $table->decimal('running_minutes', 10, 2)->nullable();
            $table->decimal('downtime_minutes', 10, 2)->nullable();
            $table->decimal('cycle_seconds', 10, 3)->nullable();   // snapshot at entry time
            $table->unsignedInteger('cavity_count')->nullable();   // snapshot
            $table->decimal('target_qty', 15, 3)->nullable();
            $table->decimal('efficiency_pct', 8, 2)->nullable();
            // How much of quantity_good has already been handed over to the
            // next stage (printing) or to the store. Guards over-receiving.
            $table->decimal('qty_handed_over', 15, 3)->default(0);
            $table->boolean('is_final_stage')->default(false);
            $table->text('remarks')->nullable();
            $table->timestamps();
            $table->index('entry_id');
            $table->index('machine_id');
            $table->index('output_item_id');
        });

        // ─── Receives: floor -> printing, and floor/printing -> store ───
        Schema::create('prod_receipts', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('receipt_no', 30)->unique();
            $table->string('receipt_type', 20);               // printing | store
            $table->date('receipt_date');
            $table->uuid('shift_id')->nullable();
            $table->uuid('from_section_id')->nullable();
            $table->uuid('to_section_id')->nullable();        // printing receive
            $table->uuid('warehouse_id')->nullable();         // store receive
            $table->string('status', 20)->default('draft');   // draft | approved | cancelled
            $table->uuid('branch_id')->nullable();
            $table->uuid('created_by')->nullable();
            $table->uuid('approved_by')->nullable();
            $table->timestamp('approved_at')->nullable();
            $table->text('notes')->nullable();
            $table->timestamps();
            $table->softDeletes();
            $table->index(['receipt_type', 'receipt_date']);
            $table->index('status');
        });

        Schema::create('prod_receipt_lines', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('receipt_id');
            $table->uuid('entry_line_id');                    // source production line
            $table->uuid('product_id');
            $table->decimal('qty_sent', 15, 3)->default(0);   // snapshot of what was offered
            $table->decimal('qty_received', 15, 3)->default(0);
            $table->decimal('qty_shortage', 15, 3)->default(0);
            // Costing, filled on a store receive when raw material is consumed.
            $table->decimal('material_cost', 15, 2)->default(0);
            $table->decimal('unit_cost', 15, 4)->default(0);
            $table->text('remarks')->nullable();
            $table->timestamps();
            $table->index('receipt_id');
            $table->index('entry_line_id');
            $table->index('product_id');
        });

        // ─── Raw material consumed at store receive ──────────────
        Schema::create('prod_consumptions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('receipt_line_id');
            $table->uuid('bom_id')->nullable();
            $table->string('stage_type', 20);                 // moulding | printing
            $table->uuid('material_id');
            $table->decimal('quantity', 15, 4);
            $table->decimal('rate', 15, 4)->default(0);
            $table->decimal('amount', 15, 2)->default(0);
            $table->timestamps();
            $table->index('receipt_line_id');
            $table->index('material_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('prod_consumptions');
        Schema::dropIfExists('prod_receipt_lines');
        Schema::dropIfExists('prod_receipts');
        Schema::dropIfExists('prod_entry_lines');
        Schema::dropIfExists('prod_entries');
    }
};
