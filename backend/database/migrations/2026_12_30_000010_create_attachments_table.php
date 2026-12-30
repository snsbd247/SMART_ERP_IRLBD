<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * One scanned or uploaded document attached to any record in the system —
 * a supplier bill's original invoice, a bank advice, a customer's PO.
 *
 * The link is kept as (entity_type, entity_id) rather than a foreign key, so a
 * new module can attach files without a schema change. entity_type is not a
 * table name: it is a key from the whitelist in AttachmentController, which
 * also decides which permission may read it.
 *
 * The file itself lives on the private disk (storage/app/attachments/...), NOT
 * under storage/app/public, because these documents carry supplier prices,
 * bank details and customer terms. They are only ever served through the
 * authenticated download route.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('attachments')) {
            return;
        }

        Schema::create('attachments', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('branch_id')->nullable();

            $table->string('entity_type', 64);   // whitelist key, e.g. "supplier_bill"
            $table->uuid('entity_id');

            $table->string('path', 512);         // relative to the private disk
            $table->string('original_name', 255);
            $table->string('mime', 128);
            $table->unsignedBigInteger('size_bytes');
            $table->char('sha256', 64)->nullable();  // integrity check / duplicate detection

            $table->string('note', 500)->nullable();
            $table->uuid('uploaded_by')->nullable();

            $table->timestamps();
            $table->softDeletes();

            // The panel on a record always asks for one entity at a time.
            $table->index(['entity_type', 'entity_id']);
            $table->index('branch_id');
            $table->index('uploaded_by');
            $table->index('sha256');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('attachments');
    }
};
