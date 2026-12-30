<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Fixed asset register: every asset the company owns with its cost, location
 * and custodian, the depreciation already charged, and the record of a
 * transfer, a revaluation or a disposal.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('asset_categories')) {
            Schema::create('asset_categories', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->string('name', 150);
                $table->string('code', 50)->nullable();
                $table->decimal('depreciation_rate', 8, 4)->default(0);   // % a year
                $table->string('depreciation_method', 20)->default('straight_line'); // straight_line | reducing_balance
                $table->integer('useful_life_years')->nullable();
                $table->uuid('asset_account_id')->nullable();
                $table->uuid('depreciation_account_id')->nullable();
                $table->uuid('accumulated_account_id')->nullable();
                $table->boolean('is_active')->default(true);
                $table->timestamps();
                $table->softDeletes();
            });
        }

        if (!Schema::hasTable('fixed_assets')) {
            Schema::create('fixed_assets', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->string('asset_code', 50)->unique();
                $table->string('asset_name', 200);
                $table->uuid('category_id')->nullable();
                $table->string('asset_type', 50)->nullable();      // machine | vehicle | building | furniture | it
                $table->uuid('machine_id')->nullable();            // links a machine on the shop floor
                $table->string('serial_no', 150)->nullable();
                $table->string('model_no', 150)->nullable();
                $table->string('manufacturer', 150)->nullable();
                $table->date('purchase_date')->nullable();
                $table->string('supplier_name', 200)->nullable();
                $table->string('invoice_no', 100)->nullable();
                $table->decimal('purchase_cost', 18, 2)->default(0);
                $table->decimal('salvage_value', 18, 2)->default(0);
                $table->decimal('accumulated_depreciation', 18, 2)->default(0);
                $table->decimal('depreciation_rate', 8, 4)->nullable();  // overrides the category
                $table->string('depreciation_method', 20)->nullable();
                $table->integer('useful_life_years')->nullable();
                $table->date('commission_date')->nullable();
                $table->date('warranty_expiry')->nullable();
                $table->string('location', 200)->nullable();
                $table->string('department', 150)->nullable();
                $table->uuid('custodian_id')->nullable();
                $table->string('custodian_name', 150)->nullable();
                $table->string('condition', 30)->default('good');  // good | needs_repair | under_repair | scrap
                $table->string('status', 20)->default('active');   // active | transferred | disposed | written_off
                $table->date('disposal_date')->nullable();
                $table->decimal('disposal_value', 18, 2)->nullable();
                $table->string('disposal_reason', 300)->nullable();
                $table->string('photo_path', 512)->nullable();
                $table->string('remarks', 500)->nullable();
                $table->uuid('branch_id')->nullable();
                $table->uuid('created_by')->nullable();
                $table->timestamps();
                $table->softDeletes();

                $table->index('category_id');
                $table->index('status');
                $table->index('branch_id');
                $table->index('machine_id');
            });
        }

        if (!Schema::hasTable('asset_movements')) {
            Schema::create('asset_movements', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->uuid('asset_id');
                $table->string('movement_type', 30);   // transfer | revaluation | disposal | condition | custodian
                $table->date('movement_date');
                $table->string('from_location', 200)->nullable();
                $table->string('to_location', 200)->nullable();
                $table->string('from_custodian', 150)->nullable();
                $table->string('to_custodian', 150)->nullable();
                $table->decimal('amount', 18, 2)->nullable();   // revaluation or disposal value
                $table->string('reference_no', 100)->nullable();
                $table->string('reason', 300)->nullable();
                $table->uuid('branch_id')->nullable();
                $table->uuid('created_by')->nullable();
                $table->timestamps();

                $table->index('asset_id');
                $table->index('movement_date');
            });
        }

        if (!Schema::hasTable('asset_depreciation_entries')) {
            Schema::create('asset_depreciation_entries', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->uuid('asset_id');
                $table->string('run_no', 50)->nullable();
                $table->date('period_start');
                $table->date('period_end');
                $table->decimal('opening_value', 18, 2)->default(0);
                $table->decimal('depreciation_amount', 18, 2)->default(0);
                $table->decimal('closing_value', 18, 2)->default(0);
                $table->uuid('voucher_id')->nullable();
                $table->uuid('branch_id')->nullable();
                $table->uuid('created_by')->nullable();
                $table->timestamps();

                $table->index('asset_id');
                $table->index(['period_start', 'period_end']);
                $table->unique(['asset_id', 'period_end']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('asset_depreciation_entries');
        Schema::dropIfExists('asset_movements');
        Schema::dropIfExists('fixed_assets');
        Schema::dropIfExists('asset_categories');
    }
};
