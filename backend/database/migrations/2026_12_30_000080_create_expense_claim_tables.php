<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Expense claims and petty cash: what an employee spent and is claiming back,
 * and the petty cash box each payment is made from, with its running balance.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('expense_claims')) {
            Schema::create('expense_claims', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->string('claim_no', 50)->unique();
                $table->date('claim_date');
                $table->uuid('employee_id')->nullable();
                $table->string('employee_name', 150)->nullable();
                $table->string('department', 150)->nullable();
                $table->string('purpose', 300)->nullable();
                $table->decimal('total_amount', 18, 2)->default(0);
                $table->decimal('advance_adjustment', 18, 2)->default(0);
                $table->decimal('payable_amount', 18, 2)->default(0);
                $table->decimal('paid_amount', 18, 2)->default(0);
                $table->string('status', 20)->default('pending'); // pending | approved | rejected | paid
                $table->uuid('fund_id')->nullable();
                $table->uuid('branch_id')->nullable();
                $table->uuid('created_by')->nullable();
                $table->uuid('approved_by')->nullable();
                $table->timestamp('approved_at')->nullable();
                $table->timestamp('paid_at')->nullable();
                $table->string('remarks', 500)->nullable();
                $table->timestamps();
                $table->softDeletes();

                $table->index('claim_date');
                $table->index('status');
                $table->index('employee_id');
            });
        }

        if (!Schema::hasTable('expense_claim_items')) {
            Schema::create('expense_claim_items', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->uuid('claim_id');
                $table->date('expense_date')->nullable();
                $table->string('expense_head', 150)->nullable();
                $table->uuid('account_id')->nullable();
                $table->string('description', 300)->nullable();
                $table->string('bill_no', 100)->nullable();
                $table->decimal('amount', 18, 2)->default(0);
                $table->decimal('vat_amount', 18, 2)->default(0);
                $table->string('attachment_url', 512)->nullable();
                $table->timestamps();

                $table->index('claim_id');
            });
        }

        if (!Schema::hasTable('petty_cash_funds')) {
            Schema::create('petty_cash_funds', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->string('name', 150);
                $table->string('custodian_name', 150)->nullable();
                $table->uuid('custodian_id')->nullable();
                $table->decimal('float_amount', 18, 2)->default(0);
                $table->decimal('balance', 18, 2)->default(0);
                $table->uuid('account_id')->nullable();
                $table->boolean('is_active')->default(true);
                $table->uuid('branch_id')->nullable();
                $table->timestamps();
                $table->softDeletes();
            });
        }

        if (!Schema::hasTable('petty_cash_transactions')) {
            Schema::create('petty_cash_transactions', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->string('txn_no', 50)->unique();
                $table->uuid('fund_id');
                $table->date('txn_date');
                $table->string('txn_type', 20); // replenish | payment | return
                $table->decimal('amount', 18, 2)->default(0);
                $table->decimal('balance_after', 18, 2)->default(0);
                $table->string('expense_head', 150)->nullable();
                $table->uuid('account_id')->nullable();
                $table->string('description', 300)->nullable();
                $table->string('reference_no', 100)->nullable();
                $table->uuid('claim_id')->nullable();
                $table->uuid('voucher_id')->nullable();
                $table->uuid('branch_id')->nullable();
                $table->uuid('created_by')->nullable();
                $table->timestamps();

                $table->index('fund_id');
                $table->index('txn_date');
                $table->index('claim_id');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('petty_cash_transactions');
        Schema::dropIfExists('petty_cash_funds');
        Schema::dropIfExists('expense_claim_items');
        Schema::dropIfExists('expense_claims');
    }
};
