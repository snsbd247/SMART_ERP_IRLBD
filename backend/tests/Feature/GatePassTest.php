<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class GatePassTest extends TestCase
{
    use RefreshDatabase;

    private function actAsSuperAdmin(): User
    {
        $user = new User();
        $user->id = (string) Str::uuid();
        $user->username = 'gate_' . Str::random(5);
        $user->name = 'Gate Admin';
        $user->email = 'gate' . Str::random(4) . '@test.local';
        $user->password = bcrypt('secret');
        $user->employee_id = null;
        $user->save();

        $this->actingAs($user, 'sanctum');

        return $user;
    }

    private function createPass(string $type = 'outward_returnable'): string
    {
        $res = $this->postJson('/api/v1/gate-passes', [
            'pass_type' => $type,
            'pass_date' => '2026-12-30',
            'party_name' => 'Acme Engineering',
            'vehicle_no' => 'DHAKA METRO TA 11-2233',
            'driver_name' => 'Rahim',
            'purpose' => 'Mould sent out for repair',
            'expected_return_date' => '2027-01-10',
            'items' => [
                ['description' => 'Mould 500ml bottle', 'qty' => 1, 'uom' => 'pcs'],
                ['description' => 'Spare core pins', 'qty' => 8, 'uom' => 'pcs'],
            ],
        ]);

        $res->assertCreated();

        return $res->json('data.pass.id');
    }

    public function test_a_gate_pass_is_created_with_its_items_and_waits_for_approval(): void
    {
        $this->actAsSuperAdmin();
        $id = $this->createPass();

        $row = DB::table('gate_passes')->where('id', $id)->first();
        $this->assertSame('pending', $row->status);
        $this->assertStringStartsWith('GP-', $row->pass_no);
        $this->assertSame(2, DB::table('gate_pass_items')->where('gate_pass_id', $id)->count());
    }

    public function test_a_gate_pass_shows_in_the_approval_inbox_and_can_be_approved(): void
    {
        $this->actAsSuperAdmin();
        $id = $this->createPass();

        $this->getJson('/api/v1/approvals/pending?module=gate_pass')
            ->assertOk()
            ->assertJsonPath('data.items.0.id', $id);

        $this->postJson("/api/v1/approvals/gate_pass/$id/approve")
            ->assertOk()
            ->assertJsonPath('data.status', 'approved');

        $this->assertDatabaseHas('approval_log', [
            'entity_type' => 'gate_pass',
            'entity_id' => $id,
            'action' => 'approve',
            'after_status' => 'approved',
        ]);
    }

    public function test_goods_cannot_leave_the_gate_before_approval(): void
    {
        $this->actAsSuperAdmin();
        $id = $this->createPass();

        $this->postJson("/api/v1/gate-passes/$id/gate-out")->assertStatus(422);
        $this->assertNull(DB::table('gate_passes')->where('id', $id)->value('gate_out_at'));
    }

    public function test_the_security_desk_stamps_gate_out_then_gate_in_with_returned_quantities(): void
    {
        $this->actAsSuperAdmin();
        $id = $this->createPass();
        $this->postJson("/api/v1/approvals/gate_pass/$id/approve")->assertOk();

        $this->postJson("/api/v1/gate-passes/$id/gate-out", ['security_name' => 'Guard Karim'])
            ->assertOk()
            ->assertJsonPath('data.pass.status', 'out')
            ->assertJsonPath('data.pass.security_name', 'Guard Karim');

        $items = DB::table('gate_pass_items')->where('gate_pass_id', $id)->get();
        $returns = $items->map(fn ($i) => ['id' => $i->id, 'returned_qty' => $i->qty])->all();

        $this->postJson("/api/v1/gate-passes/$id/gate-in", ['returns' => $returns])
            ->assertOk()
            ->assertJsonPath('data.pass.status', 'returned');

        $row = DB::table('gate_passes')->where('id', $id)->first();
        $this->assertNotNull($row->gate_out_at);
        $this->assertNotNull($row->gate_in_at);
        $this->assertEquals(1, (float) DB::table('gate_pass_items')->where('gate_pass_id', $id)
            ->where('description', 'Mould 500ml bottle')->value('returned_qty'));
    }

    public function test_the_visitor_register_records_check_in_and_check_out(): void
    {
        $this->actAsSuperAdmin();

        $in = $this->postJson('/api/v1/visitor-logs/in', [
            'visitor_name' => 'Mr Hasan',
            'company' => 'Marico Bangladesh',
            'whom_to_meet' => 'GM Production',
            'person_count' => 2,
        ])->assertCreated();

        $id = $in->json('data.id');
        $this->assertSame('in', $in->json('data.status'));
        $this->assertStringStartsWith('VS-', $in->json('data.visit_no'));

        $this->postJson("/api/v1/visitor-logs/$id/out")
            ->assertOk()
            ->assertJsonPath('data.status', 'out');

        // A second check-out is refused, so the register cannot be stamped twice.
        $this->postJson("/api/v1/visitor-logs/$id/out")->assertStatus(422);
    }

    public function test_the_vehicle_register_records_odometer_readings(): void
    {
        $this->actAsSuperAdmin();

        $in = $this->postJson('/api/v1/vehicle-logs/in', [
            'vehicle_no' => 'DHAKA METRO TA 11-2233',
            'vehicle_type' => 'Covered van',
            'in_km' => 48210,
        ])->assertCreated();

        $id = $in->json('data.id');

        $this->postJson("/api/v1/vehicle-logs/$id/out", ['out_km' => 48255])
            ->assertOk()
            ->assertJsonPath('data.status', 'out');

        $row = DB::table('vehicle_logs')->where('id', $id)->first();
        $this->assertEquals(48210, (float) $row->in_km);
        $this->assertEquals(48255, (float) $row->out_km);
        $this->assertNotNull($row->out_at);
    }

    public function test_a_guest_cannot_use_the_gate_register(): void
    {
        app('auth')->forgetGuards();

        $this->postJson('/api/v1/visitor-logs/in', ['visitor_name' => 'Nobody'])->assertStatus(401);
    }
}
