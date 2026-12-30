<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Store requisition & issue slip — the paper slip a section sends to the store
 * asking for material, and the issue slip the store writes when it hands it over.
 *
 * store_requisitions / store_requisition_items  what a section asks for
 * store_issues / store_issue_items             what the store actually issued
 *
 * Issuing posts stock out of the store warehouse through StockService, so the
 * stock ledger stays the single source of truth.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('store_requisitions')) {
            Schema::create('store_requisitions', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->string('req_no', 50)->unique();
                $table->date('req_date');
                $table->string('department', 150)->nullable();
                $table->uuid('section_id')->nullable();
                $table->uuid('requested_by')->nullable();          // employee
                $table->string('requested_by_name', 150)->nullable();
                $table->uuid('warehouse_id')->nullable();          // store it is asked from
                $table->string('purpose', 300)->nullable();
                $table->string('required_by', 30)->nullable();     // date the floor needs it
                // pending | approved | rejected | partially_issued | issued | closed | cancelled
                $table->string('status', 20)->default('pending');
                $table->uuid('branch_id')->nullable();
                $table->uuid('created_by')->nullable();
                $table->uuid('approved_by')->nullable();
                $table->timestamp('approved_at')->nullable();
                $table->string('remarks', 500)->nullable();
                $table->timestamps();
                $table->softDeletes();

                $table->index('req_date');
                $table->index('status');
                $table->index('branch_id');
            });
        }

        if (!Schema::hasTable('store_requisition_items')) {
            Schema::create('store_requisition_items', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->uuid('requisition_id');
                $table->uuid('item_id');
                $table->string('description', 300)->nullable();
                $table->string('uom', 30)->nullable();
                $table->decimal('requested_qty', 18, 4)->default(0);
                $table->decimal('approved_qty', 18, 4)->default(0);
                $table->decimal('issued_qty', 18, 4)->default(0);
                $table->string('remarks', 300)->nullable();
                $table->timestamps();

                $table->index('requisition_id');
                $table->index('item_id');
            });
        }

        if (!Schema::hasTable('store_issues')) {
            Schema::create('store_issues', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->string('issue_no', 50)->unique();
                $table->date('issue_date');
                $table->uuid('requisition_id')->nullable();
                $table->uuid('warehouse_id');
                $table->string('issued_to', 150)->nullable();
                $table->string('department', 150)->nullable();
                $table->uuid('section_id')->nullable();
                $table->string('status', 20)->default('issued');   // issued | cancelled
                $table->uuid('branch_id')->nullable();
                $table->uuid('created_by')->nullable();
                $table->string('remarks', 500)->nullable();
                $table->timestamps();
                $table->softDeletes();

                $table->index('issue_date');
                $table->index('requisition_id');
                $table->index('branch_id');
            });
        }

        if (!Schema::hasTable('store_issue_items')) {
            Schema::create('store_issue_items', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->uuid('issue_id');
                $table->uuid('requisition_item_id')->nullable();
                $table->uuid('item_id');
                $table->string('uom', 30)->nullable();
                $table->decimal('qty', 18, 4)->default(0);
                $table->decimal('unit_cost', 18, 4)->default(0);
                $table->string('remarks', 300)->nullable();
                $table->timestamps();

                $table->index('issue_id');
                $table->index('item_id');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('store_issue_items');
        Schema::dropIfExists('store_issues');
        Schema::dropIfExists('store_requisition_items');
        Schema::dropIfExists('store_requisitions');
    }
};
