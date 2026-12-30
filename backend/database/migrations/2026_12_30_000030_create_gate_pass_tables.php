<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Gate pass & security register — the factory's paper gate register, digitised.
 *
 * gate_passes      goods moving in or out of the gate (returnable or not)
 * gate_pass_items  what the pass covers, line by line
 * visitor_logs     visitor in/out register at the security desk
 * vehicle_logs     vehicle in/out register with odometer readings
 *
 * Every table is created only when missing, so re-running the migration on a
 * database that already has it is safe.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('gate_passes')) {
            Schema::create('gate_passes', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->string('pass_no', 50)->unique();
                // inward | outward_returnable | outward_non_returnable
                $table->string('pass_type', 30)->default('outward_non_returnable');
                $table->date('pass_date');
                $table->string('party_type', 30)->nullable();   // supplier | customer | employee | other
                $table->string('party_name', 200)->nullable();
                $table->string('reference_type', 50)->nullable(); // GRN | DC | PO | JOB | other
                $table->string('reference_no', 100)->nullable();
                $table->string('vehicle_no', 50)->nullable();
                $table->string('driver_name', 150)->nullable();
                $table->string('driver_mobile', 30)->nullable();
                $table->string('carried_by', 150)->nullable();
                $table->string('purpose', 300)->nullable();
                $table->date('expected_return_date')->nullable();
                // pending | approved | rejected | out | returned | closed | cancelled
                $table->string('status', 20)->default('pending');
                $table->uuid('branch_id')->nullable();
                $table->uuid('created_by')->nullable();
                $table->uuid('approved_by')->nullable();
                $table->timestamp('approved_at')->nullable();
                $table->timestamp('gate_out_at')->nullable();
                $table->timestamp('gate_in_at')->nullable();
                $table->string('security_name', 150)->nullable();
                $table->string('remarks', 500)->nullable();
                $table->timestamps();
                $table->softDeletes();

                $table->index('pass_date');
                $table->index('status');
                $table->index('branch_id');
                $table->index('vehicle_no');
            });
        }

        if (!Schema::hasTable('gate_pass_items')) {
            Schema::create('gate_pass_items', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->uuid('gate_pass_id');
                $table->uuid('item_id')->nullable();
                $table->string('description', 300);
                $table->string('uom', 30)->nullable();
                $table->decimal('qty', 18, 4)->default(0);
                $table->decimal('returned_qty', 18, 4)->default(0);
                $table->string('remarks', 300)->nullable();
                $table->timestamps();

                $table->index('gate_pass_id');
            });
        }

        if (!Schema::hasTable('visitor_logs')) {
            Schema::create('visitor_logs', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->string('visit_no', 50)->unique();
                $table->string('visitor_name', 150);
                $table->string('mobile', 30)->nullable();
                $table->string('company', 200)->nullable();
                $table->string('address', 300)->nullable();
                $table->string('purpose', 300)->nullable();
                $table->string('whom_to_meet', 150)->nullable();
                $table->string('department', 100)->nullable();
                $table->integer('person_count')->default(1);
                $table->string('id_card_type', 50)->nullable();
                $table->string('id_card_no', 80)->nullable();
                $table->string('vehicle_no', 50)->nullable();
                $table->string('badge_no', 50)->nullable();
                $table->string('photo_path', 512)->nullable();
                $table->timestamp('in_at')->nullable();
                $table->timestamp('out_at')->nullable();
                $table->string('status', 20)->default('in'); // in | out
                $table->uuid('branch_id')->nullable();
                $table->string('security_name', 150)->nullable();
                $table->string('remarks', 500)->nullable();
                $table->uuid('created_by')->nullable();
                $table->timestamps();
                $table->softDeletes();

                $table->index('in_at');
                $table->index('status');
                $table->index('branch_id');
            });
        }

        if (!Schema::hasTable('vehicle_logs')) {
            Schema::create('vehicle_logs', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->string('log_no', 50)->unique();
                $table->string('vehicle_no', 50);
                $table->string('vehicle_type', 50)->nullable();
                $table->string('transporter', 200)->nullable();
                $table->string('driver_name', 150)->nullable();
                $table->string('driver_mobile', 30)->nullable();
                $table->string('purpose', 300)->nullable();
                $table->string('reference_type', 50)->nullable();
                $table->string('reference_no', 100)->nullable();
                $table->uuid('gate_pass_id')->nullable();
                $table->timestamp('in_at')->nullable();
                $table->timestamp('out_at')->nullable();
                $table->decimal('in_km', 12, 2)->nullable();
                $table->decimal('out_km', 12, 2)->nullable();
                $table->string('status', 20)->default('in'); // in | out
                $table->uuid('branch_id')->nullable();
                $table->string('security_name', 150)->nullable();
                $table->string('remarks', 500)->nullable();
                $table->uuid('created_by')->nullable();
                $table->timestamps();
                $table->softDeletes();

                $table->index('in_at');
                $table->index('status');
                $table->index('vehicle_no');
                $table->index('branch_id');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('gate_pass_items');
        Schema::dropIfExists('gate_passes');
        Schema::dropIfExists('visitor_logs');
        Schema::dropIfExists('vehicle_logs');
    }
};
