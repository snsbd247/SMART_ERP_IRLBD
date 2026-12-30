<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('approval_log')) {
            Schema::create('approval_log', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->string('entity_type', 64);
                $table->uuid('entity_id');
                $table->string('entity_no', 100)->nullable();
                $table->uuid('branch_id')->nullable();
                $table->uuid('actor_user_id')->nullable();
                $table->string('actor_name', 150)->nullable();
                $table->string('action', 20);
                $table->string('before_status', 40)->nullable();
                $table->string('after_status', 40)->nullable();
                $table->string('note', 500)->nullable();
                $table->string('evidence', 20)->nullable();
                $table->string('signature_path', 512)->nullable();
                $table->string('ip', 45)->nullable();
                $table->string('user_agent', 255)->nullable();
                $table->timestamp('created_at')->nullable();
                $table->index(['entity_type', 'entity_id']);
                $table->index('actor_user_id');
                $table->index('created_at');
            });
        }

        if (!Schema::hasColumn('users', 'approval_pin')) {
            Schema::table('users', function (Blueprint $table) {
                $table->string('approval_pin', 255)->nullable()->after('password');
            });
        }

        if (!Schema::hasColumn('users', 'signature_path')) {
            Schema::table('users', function (Blueprint $table) {
                $table->string('signature_path', 512)->nullable()->after('approval_pin');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('approval_log');
        if (Schema::hasColumn('users', 'approval_pin')) {
            Schema::table('users', fn (Blueprint $t) => $t->dropColumn('approval_pin'));
        }
        if (Schema::hasColumn('users', 'signature_path')) {
            Schema::table('users', fn (Blueprint $t) => $t->dropColumn('signature_path'));
        }
    }
};
