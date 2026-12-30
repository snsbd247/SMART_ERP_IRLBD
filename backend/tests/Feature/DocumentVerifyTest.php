<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * The public page behind a printed QR code: it must confirm a genuine document
 * without a login, and must not invent one that does not exist.
 */
class DocumentVerifyTest extends TestCase
{
    use RefreshDatabase;

    private function actAsSuperAdmin(): User
    {
        $user = new User();
        $user->id = (string) Str::uuid();
        $user->username = 'qr_' . Str::random(5);
        $user->name = 'QR Admin';
        $user->email = 'qr' . Str::random(4) . '@test.local';
        $user->password = bcrypt('secret');
        $user->employee_id = null;
        $user->save();

        $this->actingAs($user, 'sanctum');

        return $user;
    }

    public function test_a_gate_pass_qr_is_verified_without_logging_in(): void
    {
        $this->actAsSuperAdmin();

        $create = $this->postJson('/api/v1/gate-passes', [
            'pass_type' => 'outward_returnable',
            'pass_date' => '2026-12-30',
            'party_name' => 'Acme Engineering',
            'vehicle_no' => 'DHAKA METRO TA 11-2233',
            'purpose' => 'Mould out for repair',
            'items' => [
                ['description' => 'Mould half A', 'qty' => 1, 'uom' => 'pcs'],
                ['description' => 'Mould half B', 'qty' => 2, 'uom' => 'pcs'],
            ],
        ])->assertCreated();

        $passNo = $create->json('data.pass.pass_no');

        app('auth')->forgetGuards();

        $res = $this->getJson('/api/v1/public/doc-verify/gate-pass/' . $passNo)->assertOk();

        $this->assertSame('Gate Pass', $res->json('data.doc_type'));
        $this->assertSame($passNo, $res->json('data.number'));
        $this->assertSame('pending', $res->json('data.status'));
        $this->assertSame(2, $res->json('data.line_count'));
        $this->assertEquals(3, $res->json('data.total_qty'));

        $labels = array_column($res->json('data.details'), 'label');
        $this->assertContains('Party', $labels);
        $this->assertContains('Vehicle', $labels);
    }

    public function test_an_unknown_number_or_type_is_refused(): void
    {
        $this->getJson('/api/v1/public/doc-verify/gate-pass/GP-20261230-9999')->assertNotFound();
        $this->getJson('/api/v1/public/doc-verify/payroll/ANY')->assertNotFound();
    }
}
