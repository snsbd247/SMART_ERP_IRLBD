<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A BOM is stated against a production batch size (e.g. "per 1000 pcs").
 * Existing rows keep base_quantity = 1, i.e. per-piece, so nothing changes
 * for data that is already there.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('bill_of_materials', function (Blueprint $table) {
            if (! Schema::hasColumn('bill_of_materials', 'base_quantity')) {
                $table->decimal('base_quantity', 15, 3)->default(1)->after('product_id');
            }
            if (! Schema::hasColumn('bill_of_materials', 'stage_type')) {
                $table->string('stage_type', 20)->nullable(); // moulding | printing
            }
        });
    }

    public function down(): void
    {
        Schema::table('bill_of_materials', function (Blueprint $table) {
            foreach (['base_quantity', 'stage_type'] as $col) {
                if (Schema::hasColumn('bill_of_materials', $col)) {
                    $table->dropColumn($col);
                }
            }
        });
    }
};
