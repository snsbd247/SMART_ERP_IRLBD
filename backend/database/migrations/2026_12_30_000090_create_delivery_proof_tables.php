<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Proof of delivery: who received the goods, how much actually arrived, the
 * receiver's signature or a photo, and where it was handed over. It replaces
 * the signed paper copy of the challan coming back from the customer.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('delivery_proofs')) {
            Schema::create('delivery_proofs', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->string('pod_no', 50)->unique();
                $table->date('delivery_date');
                $table->string('challan_no', 100)->nullable();
                $table->uuid('challan_id')->nullable();
                $table->uuid('customer_id')->nullable();
                $table->string('customer_name', 200)->nullable();
                $table->string('delivery_address', 300)->nullable();
                $table->string('received_by_name', 150);
                $table->string('received_by_designation', 150)->nullable();
                $table->string('received_by_phone', 50)->nullable();
                $table->timestamp('received_at')->nullable();
                $table->decimal('delivered_qty', 18, 4)->default(0);
                $table->decimal('shortage_qty', 18, 4)->default(0);
                $table->decimal('damaged_qty', 18, 4)->default(0);
                $table->string('driver_name', 150)->nullable();
                $table->string('vehicle_no', 50)->nullable();
                $table->string('signature_path', 512)->nullable();
                $table->string('photo_path', 512)->nullable();
                $table->decimal('latitude', 10, 7)->nullable();
                $table->decimal('longitude', 10, 7)->nullable();
                $table->string('location_text', 300)->nullable();
                $table->string('status', 20)->default('pending'); // pending | confirmed | disputed
                $table->string('dispute_reason', 300)->nullable();
                $table->string('remarks', 500)->nullable();
                $table->uuid('branch_id')->nullable();
                $table->uuid('created_by')->nullable();
                $table->uuid('confirmed_by')->nullable();
                $table->timestamp('confirmed_at')->nullable();
                $table->timestamps();
                $table->softDeletes();

                $table->index('delivery_date');
                $table->index('status');
                $table->index('challan_no');
                $table->index('customer_id');
            });
        }

        if (!Schema::hasTable('delivery_proof_items')) {
            Schema::create('delivery_proof_items', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->uuid('proof_id');
                $table->uuid('item_id')->nullable();
                $table->string('description', 300)->nullable();
                $table->string('uom', 30)->nullable();
                $table->decimal('challan_qty', 18, 4)->default(0);
                $table->decimal('received_qty', 18, 4)->default(0);
                $table->decimal('shortage_qty', 18, 4)->default(0);
                $table->decimal('damaged_qty', 18, 4)->default(0);
                $table->string('remarks', 300)->nullable();
                $table->timestamps();

                $table->index('proof_id');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('delivery_proof_items');
        Schema::dropIfExists('delivery_proofs');
    }
};
