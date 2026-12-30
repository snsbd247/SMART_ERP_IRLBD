<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Notice board and office notes: the circulars that used to be pinned on the
 * wall, plus the internal notes that used to travel on paper between desks.
 * Each notice keeps a read-receipt list so nobody can say they never saw it.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('notices')) {
            Schema::create('notices', function (Blueprint $table) {
                $table->char('id', 36)->primary();
                $table->string('notice_no', 50)->unique();
                $table->date('notice_date');
                $table->string('title', 250);
                $table->text('body')->nullable();
                $table->string('category', 50)->default('general'); // general|hr|safety|holiday|policy|urgent
                $table->string('priority', 20)->default('normal');   // normal|high|urgent
                $table->string('audience', 30)->default('all');      // all|department|branch
                $table->string('department', 150)->nullable();
                $table->date('publish_from')->nullable();
                $table->date('publish_until')->nullable();
                $table->boolean('is_pinned')->default(false);
                $table->boolean('ack_required')->default(false);
                $table->string('attachment_url', 512)->nullable();
                $table->string('status', 20)->default('published');  // draft|published|archived
                $table->char('branch_id', 36)->nullable();
                $table->char('created_by', 36)->nullable();
                $table->string('published_by_name', 150)->nullable();
                $table->timestamps();
                $table->softDeletes();
                $table->index('notice_date');
                $table->index('status');
                $table->index('category');
            });
        }

        if (!Schema::hasTable('notice_acknowledgements')) {
            Schema::create('notice_acknowledgements', function (Blueprint $table) {
                $table->char('id', 36)->primary();
                $table->char('notice_id', 36);
                $table->char('user_id', 36)->nullable();
                $table->char('employee_id', 36)->nullable();
                $table->string('person_name', 150)->nullable();
                $table->timestamp('acknowledged_at')->nullable();
                $table->string('remarks', 300)->nullable();
                $table->timestamps();
                $table->index('notice_id');
                $table->index('user_id');
            });
        }

        if (!Schema::hasTable('office_notes')) {
            Schema::create('office_notes', function (Blueprint $table) {
                $table->char('id', 36)->primary();
                $table->string('note_no', 50)->unique();
                $table->date('note_date');
                $table->string('subject', 250);
                $table->text('body')->nullable();
                $table->string('note_type', 30)->default('note'); // note|memo|instruction|explanation
                $table->string('from_name', 150)->nullable();
                $table->string('to_name', 150)->nullable();
                $table->string('department', 150)->nullable();
                $table->string('reference_no', 100)->nullable();
                $table->string('attachment_url', 512)->nullable();
                $table->string('status', 20)->default('pending'); // pending|approved|rejected|closed
                $table->string('decision_note', 300)->nullable();
                $table->char('branch_id', 36)->nullable();
                $table->char('created_by', 36)->nullable();
                $table->char('approved_by', 36)->nullable();
                $table->timestamp('approved_at')->nullable();
                $table->timestamps();
                $table->softDeletes();
                $table->index('note_date');
                $table->index('status');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('office_notes');
        Schema::dropIfExists('notice_acknowledgements');
        Schema::dropIfExists('notices');
    }
};
