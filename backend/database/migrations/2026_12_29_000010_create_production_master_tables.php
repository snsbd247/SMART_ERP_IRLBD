<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Production module — master/setup tables.
 *
 * Factory model (see docs/Production-Module.pdf):
 *   - Machines fall in two classes: moulding (EBM/IBM/Injection, uses a mould)
 *     and printing (no mould, keyed by product/SKU).
 *   - Machines are grouped into sections; each section has one in-charge per shift.
 *   - A finished product has a route of one or two stages. Only the final stage
 *     makes the product eligible for store (finished-goods) receive.
 */
return new class extends Migration
{
    public function up(): void
    {
        // ─── Sections (floor grouping of machines) ───────────────
        Schema::create('prod_sections', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('code', 30)->unique();
            $table->string('name', 150);
            $table->uuid('branch_id')->nullable();
            $table->boolean('is_active')->default(true);
            $table->text('notes')->nullable();
            $table->timestamps();
            $table->index('branch_id');
        });

        // ─── Production shifts (Day / Night) ─────────────────────
        Schema::create('prod_shifts', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('code', 20)->unique();     // DAY | NIGHT
            $table->string('name', 100);
            $table->time('start_time')->nullable();
            $table->time('end_time')->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestamps();
        });

        // ─── Machines ────────────────────────────────────────────
        Schema::create('prod_machines', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('code', 30)->unique();
            $table->string('name', 150);
            $table->string('machine_class', 20);      // moulding | printing
            $table->string('machine_type', 20);       // ebm | ibm | injection | printing
            $table->uuid('section_id')->nullable();
            $table->uuid('branch_id')->nullable();
            $table->string('status', 20)->default('running'); // running | stopped | maintenance
            $table->text('notes')->nullable();
            $table->timestamps();
            $table->index('section_id');
            $table->index('machine_class');
        });

        // ─── Moulds (moulding machines only) ─────────────────────
        Schema::create('prod_moulds', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('code', 30)->unique();
            $table->string('name', 150);
            $table->string('ownership', 20)->default('own');  // own | customer
            $table->uuid('customer_id')->nullable();          // required when ownership = customer
            $table->unsignedInteger('cavity_count')->default(1);
            $table->uuid('product_id')->nullable();           // what this mould produces
            $table->string('status', 20)->default('running');
            $table->text('notes')->nullable();
            $table->timestamps();
            $table->index('customer_id');
            $table->index('product_id');
        });

        // ─── Which machines a mould can run on ───────────────────
        Schema::create('prod_mould_machine', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('mould_id');
            $table->uuid('machine_id');
            $table->timestamps();
            $table->unique(['mould_id', 'machine_id']);
            $table->index('machine_id');
        });

        // ─── Shift in-charge mapping (section + shift -> user) ───
        Schema::create('prod_shift_incharges', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('section_id');
            $table->uuid('shift_id');
            $table->uuid('user_id');
            $table->date('effective_from')->nullable();
            $table->date('effective_to')->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestamps();
            $table->index(['section_id', 'shift_id']);
            $table->index('user_id');
        });

        // ─── Cycle time ──────────────────────────────────────────
        // Moulding: keyed by mould (+ machine). Printing: keyed by product (+ machine).
        Schema::create('prod_cycle_times', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('machine_id')->nullable();
            $table->uuid('mould_id')->nullable();
            $table->uuid('product_id')->nullable();
            $table->decimal('cycle_seconds', 10, 3);
            $table->unsignedInteger('cavity_override')->nullable(); // else mould.cavity_count
            $table->boolean('is_active')->default(true);
            $table->timestamps();
            $table->index(['mould_id', 'machine_id']);
            $table->index(['product_id', 'machine_id']);
        });

        // ─── Production route (per finished product) ─────────────
        Schema::create('prod_routes', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('name', 150);
            $table->uuid('product_id');               // the finished product
            $table->boolean('is_active')->default(true);
            $table->text('notes')->nullable();
            $table->timestamps();
            $table->index('product_id');
        });

        Schema::create('prod_route_stages', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('route_id');
            $table->unsignedInteger('seq')->default(1);
            $table->string('stage_type', 20);         // moulding | printing
            $table->uuid('input_item_id')->nullable();  // semi-finished input (stage 2)
            $table->uuid('output_item_id');             // what this stage produces
            $table->uuid('bom_id')->nullable();         // bill_of_materials for this stage
            $table->boolean('is_final')->default(false);// store receives after this stage
            $table->timestamps();
            $table->unique(['route_id', 'seq']);
            $table->index('output_item_id');
        });

        Schema::create('prod_route_stage_machines', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('stage_id');
            $table->uuid('machine_id');
            $table->timestamps();
            $table->unique(['stage_id', 'machine_id']);
            $table->index('machine_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('prod_route_stage_machines');
        Schema::dropIfExists('prod_route_stages');
        Schema::dropIfExists('prod_routes');
        Schema::dropIfExists('prod_cycle_times');
        Schema::dropIfExists('prod_shift_incharges');
        Schema::dropIfExists('prod_mould_machine');
        Schema::dropIfExists('prod_moulds');
        Schema::dropIfExists('prod_machines');
        Schema::dropIfExists('prod_shifts');
        Schema::dropIfExists('prod_sections');
    }
};
