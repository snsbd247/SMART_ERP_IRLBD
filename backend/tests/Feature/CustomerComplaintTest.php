<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class CustomerComplaintTest extends TestCase
{
    use RefreshDatabase;

    private function actAsSuperAdmin(): User
    {
        $user = new User();
        $user->id = (string) Str::uuid();
        $user->username = 'cmp_' . Str::random(5);
        $user->name = 'Sales Admin';
        $user->email = 'cmp' . Str::random(4) . '@test.local';
        $user->password = bcrypt('secret');
        $user->employee_id = null;
        $user->save();

        $this->actingAs($user, 'sanctum');

        return $user;
    }

    private function logComplaint(array $override = []): string
    {
        $response = $this->postJson('/api/v1/complaints', array_merge([
            'complaint_date' => '2026-12-30',
            'customer_name' => 'Marico Bangladesh Ltd',
            'contact_person' => 'Procurement Officer Nabil',
            'contact_phone' => '01711-000000',
            'channel' => 'phone',
            'category' => 'quality',
            'severity' => 'high',
            'item_description' => '250ml PET bottle',
            'challan_no' => 'DC-20261230-0001',
            'qty_affected' => 450,
            'description' => 'Neck finish is uneven on part of the lot, caps do not seal.',
        ], $override));

        $response->assertStatus(201);

        return $response->json('data.complaint.id');
    }

    public function test_a_complaint_is_logged_as_open_with_a_number(): void
    {
        $user = $this->actAsSuperAdmin();
        $id = $this->logComplaint();

        $row = DB::table('customer_complaints')->where('id', $id)->first();
        $this->assertStringStartsWith('CMP-', $row->complaint_no);
        $this->assertSame('open', $row->status);
        $this->assertSame('high', $row->severity);
        $this->assertEquals(450, (float) $row->qty_affected);
        $this->assertSame($user->name, $row->assigned_to_name);
    }

    public function test_a_follow_up_moves_the_complaint_to_investigating(): void
    {
        $this->actAsSuperAdmin();
        $id = $this->logComplaint();

        $this->postJson("/api/v1/complaints/{$id}/followups", [
            'action_date' => '2026-12-30',
            'action_taken' => 'Visited the customer store and pulled 30 bottles for checking.',
            'next_step' => 'Mould inspection on machine 4',
            'next_follow_up_date' => '2027-01-02',
        ])->assertStatus(200);

        $this->assertSame('investigating', DB::table('customer_complaints')->where('id', $id)->value('status'));
        $this->assertSame(1, DB::table('complaint_followups')->where('complaint_id', $id)->count());
    }

    public function test_a_resolved_complaint_is_closed_from_the_approvals_inbox(): void
    {
        $this->actAsSuperAdmin();
        $id = $this->logComplaint();

        // Nothing can be signed off before a resolution is put up.
        $this->postJson("/api/v1/approvals/customer_complaint/{$id}/approve")->assertStatus(422);

        $this->postJson("/api/v1/complaints/{$id}/resolve", [
            'root_cause' => 'Worn neck insert on mould 7.',
            'corrective_action' => 'Insert replaced, affected 450 pcs taken back and replaced free of cost.',
            'preventive_action' => 'Neck gauge check added to the preventive schedule.',
            'compensation_amount' => 0,
            'replacement_qty' => 450,
            'satisfaction_rating' => 4,
        ])->assertStatus(200);

        $this->assertSame('resolved', DB::table('customer_complaints')->where('id', $id)->value('status'));

        $pending = $this->getJson('/api/v1/approvals/pending?module=customer_complaint');
        $pending->assertStatus(200);
        $this->assertContains($id, array_column($pending->json('data.items'), 'id'));

        $this->postJson("/api/v1/approvals/customer_complaint/{$id}/approve", ['note' => 'Customer satisfied'])->assertStatus(200);

        $row = DB::table('customer_complaints')->where('id', $id)->first();
        $this->assertSame('closed', $row->status);
        $this->assertNotNull($row->closed_at);
        $this->assertEquals(450, (float) $row->replacement_qty);

        // A closed complaint takes no further follow-up.
        $this->postJson("/api/v1/complaints/{$id}/followups", ['action_taken' => 'Late note'])->assertStatus(422);
    }

    public function test_a_rejected_resolution_goes_back_for_more_work(): void
    {
        $this->actAsSuperAdmin();
        $id = $this->logComplaint(['severity' => 'medium']);

        $this->postJson("/api/v1/complaints/{$id}/resolve", [
            'root_cause' => 'Operator error',
            'corrective_action' => 'Told the operator to be careful.',
        ])->assertStatus(200);

        $this->postJson("/api/v1/approvals/customer_complaint/{$id}/reject", ['note' => 'Root cause is not proven'])
            ->assertStatus(200);

        $row = DB::table('customer_complaints')->where('id', $id)->first();
        $this->assertSame('investigating', $row->status);
        $this->assertSame('Root cause is not proven', $row->decision_note);
        $this->assertNull($row->closed_at);

        $summary = $this->getJson('/api/v1/complaints/summary');
        $summary->assertStatus(200);
        $this->assertSame(1, $summary->json('data.by_status.investigating'));
    }
}
