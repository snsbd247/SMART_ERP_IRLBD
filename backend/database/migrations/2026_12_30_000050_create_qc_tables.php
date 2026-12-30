<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Quality control records: the parameter master the QC desk checks against,
 * the inspection itself (incoming material, in-process, final, pre-dispatch)
 * and the measured value of every parameter on that inspection.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('qc_parameters')) {
            Schema::create('qc_parameters', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->uuid('item_id')->nullable();          // null = applies to every item
                $table->string('parameter_name', 200);
                $table->string('inspection_type', 30)->nullable(); // incoming | in_process | final | pre_dispatch
                $table->string('value_type', 20)->default('numeric'); // numeric | text | pass_fail
                $table->string('uom', 30)->nullable();
                $table->decimal('min_value', 18, 4)->nullable();
                $table->decimal('max_value', 18, 4)->nullable();
                $table->string('spec_text', 300)->nullable();
                $table->integer('sort_order')->default(0);
                $table->boolean('is_active')->default(true);
                $table->uuid('branch_id')->nullable();
                $table->uuid('created_by')->nullable();
                $table->timestamps();
                $table->softDeletes();

                $table->index('item_id');
                $table->index('inspection_type');
            });
        }

        if (!Schema::hasTable('qc_inspections')) {
            Schema::create('qc_inspections', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->string('inspection_no', 50)->unique();
                $table->date('inspection_date');
                $table->string('inspection_type', 30)->default('incoming');
                $table->string('reference_type', 50)->nullable();  // grn | prod_receipt | delivery_challan
                $table->uuid('reference_id')->nullable();
                $table->string('reference_no', 100)->nullable();
                $table->uuid('item_id')->nullable();
                $table->string('batch_no', 100)->nullable();
                $table->uuid('warehouse_id')->nullable();
                $table->string('uom', 30)->nullable();
                $table->decimal('inspected_qty', 18, 4)->default(0);
                $table->decimal('accepted_qty', 18, 4)->default(0);
                $table->decimal('rejected_qty', 18, 4)->default(0);
                $table->decimal('rework_qty', 18, 4)->default(0);
                $table->string('result', 20)->default('pending'); // pending | passed | failed | conditional
                $table->string('rejection_reason', 300)->nullable();
                $table->string('corrective_action', 500)->nullable();
                $table->string('inspector_name', 150)->nullable();
                $table->uuid('inspected_by')->nullable();
                $table->string('status', 20)->default('pending'); // pending | approved | rejected
                $table->uuid('branch_id')->nullable();
                $table->uuid('created_by')->nullable();
                $table->uuid('approved_by')->nullable();
                $table->timestamp('approved_at')->nullable();
                $table->string('remarks', 500)->nullable();
                $table->timestamps();
                $table->softDeletes();

                $table->index('inspection_date');
                $table->index('status');
                $table->index('result');
                $table->index('item_id');
                $table->index(['reference_type', 'reference_id']);
            });
        }

        if (!Schema::hasTable('qc_inspection_params')) {
            Schema::create('qc_inspection_params', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->uuid('inspection_id');
                $table->uuid('parameter_id')->nullable();
                $table->string('parameter_name', 200);
                $table->string('spec_text', 300)->nullable();
                $table->string('uom', 30)->nullable();
                $table->decimal('min_value', 18, 4)->nullable();
                $table->decimal('max_value', 18, 4)->nullable();
                $table->string('observed_value', 200)->nullable();
                $table->string('result', 20)->default('pass'); // pass | fail | na
                $table->string('remarks', 300)->nullable();
                $table->timestamps();

                $table->index('inspection_id');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('qc_inspection_params');
        Schema::dropIfExists('qc_inspections');
        Schema::dropIfExists('qc_parameters');
    }
};
