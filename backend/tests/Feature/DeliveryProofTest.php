<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class DeliveryProofTest extends TestCase
{
    use RefreshDatabase;

    private function actAsSuperAdmin(): User
    {
        $user = new User();
        $user->id = (string) Str::uuid();
        $user->username = 'pod_' . Str::random(5);
        $user->name = 'Delivery Admin';
        $user->email = 'pod' . Str::random(4) . '@test.local';
        $user->password = bcrypt('secret');
        $user->employee_id = null;
        $user->save();

        $this->actingAs($user, 'sanctum');

        return $user;
    }

    private function payload(array $override = []): array
    {
        return array_merge([
            'delivery_date' => '2026-12-30',
            'challan_no' => 'DC-20261230-0001',
            'customer_name' => 'Marico Bangladesh Ltd',
            'delivery_address' => 'Mouchak, Gazipur',
            'received_by_name' => 'Store Officer Hasan',
            'received_by_designation' => 'Store Officer',
            'driver_name' => 'Jamal',
            'vehicle_no' => 'Dhaka Metro Ta-11-2233',
            'signature_path' => 'attachments/pod/sign-1.png',
            'latitude' => 23.998,
            'longitude' => 90.418,
            'items' => [
                ['description' => 'Parachute 100ml bottle', 'uom' => 'pcs', 'challan_qty' => 1000, 'received_qty' => 980, 'damaged_qty' => 5],
                ['description' => 'Cap 28mm', 'uom' => 'pcs', 'challan_qty' => 1000, 'received_qty' => 1000],
            ],
        ], $override);
    }

    public function test_a_delivery_proof_sums_the_received_short_and_damaged_quantities(): void
    {
        $this->actAsSuperAdmin();

        $res = $this->postJson('/api/v1/delivery-proofs', $this->payload())->assertCreated();

        $this->assertStringStartsWith('POD-', $res->json('data.proof.pod_no'));
        $this->assertSame('pending', $res->json('data.proof.status'));
        $this->assertEquals(1980.0, (float) $res->json('data.proof.delivered_qty'));
        $this->assertEquals(15.0, (float) $res->json('data.proof.shortage_qty'));
        $this->assertEquals(5.0, (float) $res->json('data.proof.damaged_qty'));
        $this->assertCount(2, $res->json('data.items'));
    }

    public function test_more_cannot_be_received_than_the_challan_carried(): void
    {
        $this->actAsSuperAdmin();

        $this->postJson('/api/v1/delivery-proofs', $this->payload([
            'items' => [['description' => 'Cap 28mm', 'challan_qty' => 100, 'received_qty' => 120]],
        ]))->assertStatus(422);

        $this->assertSame(0, DB::table('delivery_proofs')->count());
    }

    public function test_sales_confirms_the_delivery_from_the_inbox(): void
    {
        $this->actAsSuperAdmin();

        $id = $this->postJson('/api/v1/delivery-proofs', $this->payload())->assertCreated()->json('data.proof.id');

        $pending = $this->getJson('/api/v1/approvals/pending?module=delivery_proof')->assertOk();
        $this->assertContains($id, array_column($pending->json('data.items') ?? [], 'id'));

        $this->postJson("/api/v1/approvals/delivery_proof/{$id}/approve", ['note' => 'Receipt matches'])->assertOk();

        $row = DB::table('delivery_proofs')->where('id', $id)->first();
        $this->assertSame('confirmed', $row->status);
        $this->assertNotNull($row->confirmed_at);

        // It cannot be confirmed twice.
        $this->postJson("/api/v1/approvals/delivery_proof/{$id}/approve")->assertStatus(422);
    }

    public function test_a_disputed_delivery_keeps_its_reason(): void
    {
        $this->actAsSuperAdmin();

        $id = $this->postJson('/api/v1/delivery-proofs', $this->payload())->assertCreated()->json('data.proof.id');

        $this->postJson("/api/v1/approvals/delivery_proof/{$id}/reject", ['note' => 'Customer reports 40 pcs short'])->assertOk();

        $row = DB::table('delivery_proofs')->where('id', $id)->first();
        $this->assertSame('disputed', $row->status);
        $this->assertSame('Customer reports 40 pcs short', $row->dispute_reason);
        $this->assertNull($row->confirmed_at);
    }
}
