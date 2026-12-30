<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class NoticeBoardTest extends TestCase
{
    use RefreshDatabase;

    private function actAsSuperAdmin(string $name = 'Office Admin'): User
    {
        $user = new User();
        $user->id = (string) Str::uuid();
        $user->username = 'ntc_' . Str::random(5);
        $user->name = $name;
        $user->email = 'ntc' . Str::random(4) . '@test.local';
        $user->password = bcrypt('secret');
        $user->employee_id = null;
        $user->save();

        $this->actingAs($user, 'sanctum');

        return $user;
    }

    public function test_a_published_notice_appears_on_the_board(): void
    {
        $this->actAsSuperAdmin();

        $response = $this->postJson('/api/v1/notices', [
            'title' => 'Eid holiday schedule',
            'body' => 'The factory stays closed from 10 to 14 April.',
            'category' => 'holiday',
            'priority' => 'high',
            'is_pinned' => true,
            'ack_required' => true,
        ]);

        $response->assertStatus(201);
        $notice = $response->json('data.notice');
        $this->assertStringStartsWith('NT-', $notice['notice_no']);
        $this->assertSame('published', $notice['status']);

        $board = $this->getJson('/api/v1/notices/board');
        $board->assertStatus(200);
        $items = $board->json('data.items');
        $this->assertCount(1, $items);
        $this->assertSame('Eid holiday schedule', $items[0]['title']);
        $this->assertFalse($items[0]['acknowledged']);
        $this->assertSame(1, $board->json('data.pending_ack'));
    }

    public function test_an_archived_notice_leaves_the_board(): void
    {
        $this->actAsSuperAdmin();

        $id = $this->postJson('/api/v1/notices', ['title' => 'Old circular'])->json('data.notice.id');

        $this->postJson("/api/v1/notices/{$id}/status", ['status' => 'archived'])->assertStatus(200);

        $this->assertCount(0, $this->getJson('/api/v1/notices/board')->json('data.items'));
        $this->assertSame('archived', DB::table('notices')->where('id', $id)->value('status'));

        // An archived notice can no longer collect read receipts.
        $this->postJson("/api/v1/notices/{$id}/acknowledge")->assertStatus(422);
    }

    public function test_a_read_receipt_is_recorded_once_per_person(): void
    {
        $user = $this->actAsSuperAdmin('Shift In-charge Rafiq');

        $id = $this->postJson('/api/v1/notices', [
            'title' => 'Safety shoes are mandatory on the floor',
            'ack_required' => true,
        ])->json('data.notice.id');

        $this->postJson("/api/v1/notices/{$id}/acknowledge", ['remarks' => 'Understood'])->assertStatus(200);
        $this->postJson("/api/v1/notices/{$id}/acknowledge")->assertStatus(200);

        $this->assertSame(1, DB::table('notice_acknowledgements')->where('notice_id', $id)->count());
        $this->assertSame('Shift In-charge Rafiq', DB::table('notice_acknowledgements')->where('notice_id', $id)->value('person_name'));

        $board = $this->getJson('/api/v1/notices/board');
        $this->assertTrue($board->json('data.items.0.acknowledged'));
        $this->assertSame(0, $board->json('data.pending_ack'));
    }

    public function test_an_office_note_is_signed_off_from_the_approvals_inbox(): void
    {
        $this->actAsSuperAdmin();

        $id = $this->postJson('/api/v1/office-notes', [
            'subject' => 'Request to replace the floor fan in moulding',
            'body' => 'The fan beside machine 4 has stopped.',
            'note_type' => 'memo',
            'to_name' => 'GM Admin',
            'department' => 'Moulding',
        ])->json('data.id');

        $this->assertStringStartsWith('ON-', DB::table('office_notes')->where('id', $id)->value('note_no'));

        $pending = $this->getJson('/api/v1/approvals/pending?module=office_note');
        $pending->assertStatus(200);
        $this->assertContains($id, array_column($pending->json('data.items'), 'id'));

        $this->postJson("/api/v1/approvals/office_note/{$id}/approve", ['note' => 'Arranged'])->assertStatus(200);
        $row = DB::table('office_notes')->where('id', $id)->first();
        $this->assertSame('approved', $row->status);
        $this->assertSame('Arranged', $row->decision_note);
        $this->assertNotNull($row->approved_at);

        // A second decision on the same note is refused.
        $this->postJson("/api/v1/approvals/office_note/{$id}/approve")->assertStatus(422);
    }
}
