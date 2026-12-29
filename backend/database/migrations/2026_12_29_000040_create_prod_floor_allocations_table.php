<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Links a printing-stage production line to the printing-receive lines that
 * supplied its input, FIFO. This is what makes the printing floor a real
 * balance: a printing in-charge can only enter as many pieces as were handed
 * over to him, and the store receive can trace each finished piece back to the
 * moulding line it came from (needed for stage-wise material costing).
 */
return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('prod_floor_allocations')) {
            return;
        }

        Schema::create('prod_floor_allocations', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('entry_line_id');       // the stage that consumed the floor stock
            $table->uuid('receipt_line_id');     // the printing-receive line that supplied it
            $table->decimal('quantity', 15, 3);
            $table->timestamps();

            $table->index('entry_line_id');
            $table->index('receipt_line_id');
            $table->foreign('entry_line_id')->references('id')->on('prod_entry_lines')->cascadeOnDelete();
            $table->foreign('receipt_line_id')->references('id')->on('prod_receipt_lines')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('prod_floor_allocations');
    }
};
