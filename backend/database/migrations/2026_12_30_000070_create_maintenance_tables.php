<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Maintenance and breakdown log: the preventive schedule each machine is on,
 * every breakdown or repair with its downtime and root cause, and the spares
 * consumed on that job.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('maintenance_schedules')) {
            Schema::create('maintenance_schedules', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->uuid('asset_id')->nullable();
                $table->uuid('machine_id')->nullable();
                $table->string('title', 200);
                $table->string('task_description', 500)->nullable();
                $table->string('frequency_type', 20)->default('days'); // days | hours | shots
                $table->integer('frequency_value')->default(30);
                $table->date('last_done_date')->nullable();
                $table->date('next_due_date')->nullable();
                $table->string('responsible_name', 150)->nullable();
                $table->boolean('is_active')->default(true);
                $table->uuid('branch_id')->nullable();
                $table->uuid('created_by')->nullable();
                $table->timestamps();
                $table->softDeletes();

                $table->index('asset_id');
                $table->index('machine_id');
                $table->index('next_due_date');
            });
        }

        if (!Schema::hasTable('maintenance_logs')) {
            Schema::create('maintenance_logs', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->string('log_no', 50)->unique();
                $table->date('log_date');
                $table->string('log_type', 30)->default('breakdown'); // breakdown | preventive | repair | calibration
                $table->uuid('asset_id')->nullable();
                $table->uuid('machine_id')->nullable();
                $table->uuid('schedule_id')->nullable();
                $table->string('machine_name', 200)->nullable();
                $table->string('department', 150)->nullable();
                $table->string('reported_by_name', 150)->nullable();
                $table->timestamp('reported_at')->nullable();
                $table->string('problem', 500)->nullable();
                $table->string('root_cause', 500)->nullable();
                $table->string('action_taken', 1000)->nullable();
                $table->string('preventive_measure', 500)->nullable();
                $table->timestamp('started_at')->nullable();
                $table->timestamp('completed_at')->nullable();
                $table->integer('downtime_minutes')->nullable();
                $table->decimal('parts_cost', 18, 2)->default(0);
                $table->decimal('labour_cost', 18, 2)->default(0);
                $table->string('technician_name', 150)->nullable();
                $table->string('status', 20)->default('open'); // open | in_progress | completed | closed | cancelled
                $table->uuid('branch_id')->nullable();
                $table->uuid('created_by')->nullable();
                $table->uuid('approved_by')->nullable();
                $table->timestamp('approved_at')->nullable();
                $table->string('remarks', 500)->nullable();
                $table->timestamps();
                $table->softDeletes();

                $table->index('log_date');
                $table->index('status');
                $table->index('asset_id');
                $table->index('machine_id');
            });
        }

        if (!Schema::hasTable('maintenance_parts')) {
            Schema::create('maintenance_parts', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->uuid('log_id');
                $table->uuid('item_id')->nullable();
                $table->string('description', 300)->nullable();
                $table->string('uom', 30)->nullable();
                $table->decimal('qty', 18, 4)->default(0);
                $table->decimal('unit_cost', 18, 4)->default(0);
                $table->string('requisition_no', 50)->nullable();
                $table->timestamps();

                $table->index('log_id');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('maintenance_parts');
        Schema::dropIfExists('maintenance_logs');
        Schema::dropIfExists('maintenance_schedules');
    }
};
