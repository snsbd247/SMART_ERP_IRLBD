<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class QcInspectionTest extends TestCase
{
    use RefreshDatabase;

    private function actAsSuperAdmin(): User
    {
        $user = new User();
        $user->id = (string) Str::uuid();
        $user->username = 'qc_' . Str::random(5);
        $user->name = 'QC Admin';
        $user->email = 'qc' . Str::random(4) . '@test.local';
        $user->password = bcrypt('secret');
        $user->employee_id = null;
        $user->save();

        $this->actingAs($user, 'sanctum');

        return $user;
    }

    private function payload(array $override = []): array
    {
        return array_merge([
            'inspection_date' => '2026-12-30',
            'inspection_type' => 'incoming',
            'reference_type' => 'grn',
            'reference_no' => 'GRN-20261230-0001',
            'batch_no' => 'B-7781',
            'uom' => 'kg',
            'inspected_qty' => 100,
            'accepted_qty' => 92,
            'rejected_qty' => 5,
            'rework_qty' => 3,
            'result' => 'conditional',
            'rejection_reason' => 'Moisture above spec in two bags',
            'corrective_action' => 'Supplier informed; bags segregated',
            'params' => [
                ['parameter_name' => 'Moisture', 'uom' => '%', 'min_value' => 0, 'max_value' => 0.2, 'observed_value' => '0.35', 'result' => 'fail'],
                ['parameter_name' => 'Melt flow index', 'uom' => 'g/10min', 'min_value' => 2, 'max_value' => 4, 'observed_value' => '3.1', 'result' => 'pass'],
            ],
        ], $override);
    }

    public function test_an_inspection_is_recorded_pending_with_its_parameters(): void
    {
        $this->actAsSuperAdmin();

        $res = $this->postJson('/api/v1/qc-inspections', $this->payload())->assertCreated();

        $this->assertStringStartsWith('QC-', $res->json('data.inspection.inspection_no'));
        $this->assertSame('pending', $res->json('data.inspection.status'));
        $this->assertSame('conditional', $res->json('data.inspection.result'));
        $this->assertCount(2, $res->json('data.params'));
        $this->assertSame('QC Admin', $res->json('data.inspection.inspector_name'));
    }

    public function test_the_quantities_must_fit_inside_the_inspected_quantity(): void
    {
        $this->actAsSuperAdmin();

        $this->postJson('/api/v1/qc-inspections', $this->payload([
            'accepted_qty' => 90,
            'rejected_qty' => 20,
            'rework_qty' => 0,
        ]))->assertStatus(422);

        $this->assertSame(0, DB::table('qc_inspections')->count());
    }

    public function test_the_qc_manager_signs_an_inspection_off_from_the_inbox(): void
    {
        $this->actAsSuperAdmin();

        $id = $this->postJson('/api/v1/qc-inspections', $this->payload())->json('data.inspection.id');

        $pending = $this->getJson('/api/v1/approvals/pending?module=qc_inspection')->assertOk();
        $this->assertContains($id, array_column($pending->json('data.items') ?? [], 'id'));

        $this->postJson('/api/v1/approvals/qc_inspection/' . $id . '/approve', ['note' => 'Accepted with deviation'])->assertOk();

        $row = DB::table('qc_inspections')->where('id', $id)->first();
        $this->assertSame('approved', $row->status);
        $this->assertNotNull($row->approved_at);

        $this->assertDatabaseHas('approval_log', [
            'entity_type' => 'qc_inspection',
            'entity_id' => $id,
            'action' => 'approve',
            'after_status' => 'approved',
        ]);
    }

    public function test_the_parameter_master_falls_back_to_the_rows_that_fit_every_item(): void
    {
        $this->actAsSuperAdmin();

        $now = now();
        DB::table('qc_parameters')->insert([
            [
                'id' => (string) Str::uuid(), 'item_id' => null, 'parameter_name' => 'Visual defects',
                'inspection_type' => null, 'value_type' => 'pass_fail', 'is_active' => true,
                'sort_order' => 1, 'created_at' => $now, 'updated_at' => $now,
            ],
            [
                'id' => (string) Str::uuid(), 'item_id' => (string) Str::uuid(), 'parameter_name' => 'Wall thickness',
                'inspection_type' => 'final', 'value_type' => 'numeric', 'is_active' => true,
                'sort_order' => 2, 'created_at' => $now, 'updated_at' => $now,
            ],
        ]);

        $res = $this->getJson('/api/v1/qc-parameters?inspection_type=incoming')->assertOk();
        $names = array_column($res->json('data'), 'parameter_name');

        $this->assertContains('Visual defects', $names);
        $this->assertNotContains('Wall thickness', $names);
    }
}
