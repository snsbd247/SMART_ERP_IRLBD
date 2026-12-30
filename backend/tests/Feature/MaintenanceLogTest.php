<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class MaintenanceLogTest extends TestCase
{
    use RefreshDatabase;

    private function actAsSuperAdmin(): User
    {
        $user = new User();
        $user->id = (string) Str::uuid();
        $user->username = 'mt_' . Str::random(5);
        $user->name = 'Maintenance Admin';
        $user->email = 'mt' . Str::random(4) . '@test.local';
        $user->password = bcrypt('secret');
        $user->employee_id = null;
        $user->save();

        $this->actingAs($user, 'sanctum');

        return $user;
    }

    private function report(array $override = []): string
    {
        $res = $this->postJson('/api/v1/maintenance-logs', array_merge([
            'log_date' => '2026-12-30',
            'log_type' => 'breakdown',
            'machine_name' => 'IBM-02',
            'department' => 'Blow Moulding',
            'problem' => 'Hydraulic oil leak at the clamp cylinder',
        ], $override))->assertCreated();

        return $res->json('data.log.id');
    }

    public function test_a_breakdown_is_reported_open_with_its_own_number(): void
    {
        $this->actAsSuperAdmin();

        $res = $this->postJson('/api/v1/maintenance-logs', [
            'log_date' => '2026-12-30',
            'log_type' => 'breakdown',
            'machine_name' => 'IBM-02',
            'problem' => 'Hydraulic oil leak at the clamp cylinder',
        ])->assertCreated();

        $this->assertStringStartsWith('MT-', $res->json('data.log.log_no'));
        $this->assertSame('open', $res->json('data.log.status'));
        $this->assertSame('Maintenance Admin', $res->json('data.log.reported_by_name'));
    }

    public function test_the_job_records_its_downtime_parts_and_root_cause(): void
    {
        $this->actAsSuperAdmin();
        $id = $this->report();

        $this->postJson("/api/v1/maintenance-logs/{$id}/start", [
            'started_at' => '2026-12-30 08:00:00',
            'technician_name' => 'Rafiq',
        ])->assertOk();

        $res = $this->postJson("/api/v1/maintenance-logs/{$id}/complete", [
            'completed_at' => '2026-12-30 11:30:00',
            'root_cause' => 'Worn cylinder seal',
            'action_taken' => 'Seal kit replaced and oil topped up',
            'preventive_measure' => 'Seal check added to the 90-day schedule',
            'labour_cost' => 500,
            'parts' => [
                ['description' => 'Seal kit 80mm', 'uom' => 'set', 'qty' => 1, 'unit_cost' => 2500],
                ['description' => 'Hydraulic oil 68', 'uom' => 'ltr', 'qty' => 10, 'unit_cost' => 180],
            ],
        ])->assertOk();

        $this->assertSame('completed', $res->json('data.log.status'));
        $this->assertSame(210, (int) $res->json('data.log.downtime_minutes'));
        $this->assertEquals(4300.0, (float) $res->json('data.log.parts_cost'));
        $this->assertCount(2, $res->json('data.parts'));
    }

    public function test_only_a_completed_job_can_be_signed_off(): void
    {
        $this->actAsSuperAdmin();
        $id = $this->report();

        $this->postJson("/api/v1/approvals/maintenance_log/{$id}/approve", ['note' => 'ok'])
            ->assertStatus(422);

        $this->postJson("/api/v1/maintenance-logs/{$id}/complete", [
            'action_taken' => 'Belt re-tensioned',
            'downtime_minutes' => 45,
        ])->assertOk();

        $pending = $this->getJson('/api/v1/approvals/pending?module=maintenance_log')->assertOk();
        $this->assertContains($id, array_column($pending->json('data.items') ?? [], 'id'));

        $this->postJson("/api/v1/approvals/maintenance_log/{$id}/approve", ['note' => 'Signed off'])->assertOk();

        $row = DB::table('maintenance_logs')->where('id', $id)->first();
        $this->assertSame('closed', $row->status);
        $this->assertNotNull($row->approved_at);
    }

    public function test_a_preventive_job_moves_its_schedule_to_the_next_due_date(): void
    {
        $this->actAsSuperAdmin();

        $scheduleId = (string) Str::uuid();
        DB::table('maintenance_schedules')->insert([
            'id' => $scheduleId,
            'title' => 'Gearbox oil change',
            'frequency_type' => 'days',
            'frequency_value' => 90,
            'next_due_date' => '2026-12-25',
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $due = $this->getJson('/api/v1/maintenance-schedules/due?as_of=2026-12-30')->assertOk();
        $this->assertContains($scheduleId, array_column($due->json('data') ?? [], 'id'));

        $id = $this->report(['log_type' => 'preventive', 'schedule_id' => $scheduleId]);
        $this->postJson("/api/v1/maintenance-logs/{$id}/complete", [
            'completed_at' => '2026-12-30 10:00:00',
            'action_taken' => 'Oil changed',
            'downtime_minutes' => 60,
        ])->assertOk();

        $schedule = DB::table('maintenance_schedules')->where('id', $scheduleId)->first();
        $this->assertSame('2026-12-30', substr((string) $schedule->last_done_date, 0, 10));
        $this->assertSame('2027-03-30', substr((string) $schedule->next_due_date, 0, 10));
    }
}
