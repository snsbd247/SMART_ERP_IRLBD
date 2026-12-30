<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Customer complaints. Every call, email or visit is logged against the
 * customer and the challan it concerns, worked through with dated follow-ups,
 * and closed only after sales signs off the corrective action.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('customer_complaints')) {
            Schema::create('customer_complaints', function (Blueprint $table) {
                $table->char('id', 36)->primary();
                $table->string('complaint_no', 50)->unique();
                $table->date('complaint_date');
                $table->char('customer_id', 36)->nullable();
                $table->string('customer_name', 200)->nullable();
                $table->string('contact_person', 150)->nullable();
                $table->string('contact_phone', 50)->nullable();
                $table->string('channel', 30)->default('phone');   // phone|email|visit|whatsapp|other
                $table->string('category', 30)->default('quality'); // quality|delivery|billing|service|packaging|other
                $table->string('severity', 20)->default('medium');  // low|medium|high
                $table->char('item_id', 36)->nullable();
                $table->string('item_description', 300)->nullable();
                $table->string('challan_no', 100)->nullable();
                $table->string('invoice_no', 100)->nullable();
                $table->decimal('qty_affected', 18, 4)->default(0);
                $table->text('description')->nullable();
                $table->string('assigned_to_name', 150)->nullable();
                $table->string('root_cause', 500)->nullable();
                $table->string('corrective_action', 1000)->nullable();
                $table->string('preventive_action', 500)->nullable();
                $table->decimal('compensation_amount', 18, 2)->default(0);
                $table->decimal('replacement_qty', 18, 4)->default(0);
                $table->string('credit_note_no', 100)->nullable();
                $table->date('resolved_date')->nullable();
                $table->unsignedTinyInteger('satisfaction_rating')->nullable();
                $table->string('status', 20)->default('open'); // open|investigating|resolved|closed|rejected
                $table->string('decision_note', 300)->nullable();
                $table->char('branch_id', 36)->nullable();
                $table->char('created_by', 36)->nullable();
                $table->char('closed_by', 36)->nullable();
                $table->timestamp('closed_at')->nullable();
                $table->timestamps();
                $table->softDeletes();
                $table->index('complaint_date');
                $table->index('status');
                $table->index('customer_id');
                $table->index('category');
            });
        }

        if (!Schema::hasTable('complaint_followups')) {
            Schema::create('complaint_followups', function (Blueprint $table) {
                $table->char('id', 36)->primary();
                $table->char('complaint_id', 36);
                $table->date('action_date');
                $table->string('action_by_name', 150)->nullable();
                $table->string('action_taken', 1000);
                $table->string('next_step', 300)->nullable();
                $table->date('next_follow_up_date')->nullable();
                $table->char('created_by', 36)->nullable();
                $table->timestamps();
                $table->index('complaint_id');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('complaint_followups');
        Schema::dropIfExists('customer_complaints');
    }
};
