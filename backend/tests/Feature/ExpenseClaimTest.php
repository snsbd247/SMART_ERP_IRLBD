<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class ExpenseClaimTest extends TestCase
{
    use RefreshDatabase;

    private function actAsSuperAdmin(): User
    {
        $user = new User();
        $user->id = (string) Str::uuid();
        $user->username = 'exp_' . Str::random(5);
        $user->name = 'Accounts Admin';
        $user->email = 'exp' . Str::random(4) . '@test.local';
        $user->password = bcrypt('secret');
        $user->employee_id = null;
        $user->save();

        $this->actingAs($user, 'sanctum');

        return $user;
    }

    private function fund(float $balance = 20000): string
    {
        $id = (string) Str::uuid();
        DB::table('petty_cash_funds')->insert([
            'id' => $id,
            'name' => 'Head Office Box',
            'custodian_name' => 'Shamim',
            'float_amount' => 20000,
            'balance' => $balance,
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return $id;
    }

    private function file(array $override = []): string
    {
        $res = $this->postJson('/api/v1/expense-claims', array_merge([
            'claim_date' => '2026-12-30',
            'employee_name' => 'Rafiq Islam',
            'department' => 'Maintenance',
            'purpose' => 'Spares bought from the local market',
            'advance_adjustment' => 500,
            'items' => [
                ['expense_date' => '2026-12-28', 'expense_head' => 'Spares', 'description' => 'Seal kit', 'bill_no' => 'M-112', 'amount' => 2500, 'vat_amount' => 375],
                ['expense_date' => '2026-12-29', 'expense_head' => 'Conveyance', 'description' => 'CNG fare', 'amount' => 300],
            ],
        ], $override))->assertCreated();

        return $res->json('data.claim.id');
    }

    public function test_a_claim_totals_its_bills_and_waits_for_approval(): void
    {
        $this->actAsSuperAdmin();

        $res = $this->postJson('/api/v1/expense-claims', [
            'claim_date' => '2026-12-30',
            'employee_name' => 'Rafiq Islam',
            'advance_adjustment' => 500,
            'items' => [
                ['expense_head' => 'Spares', 'amount' => 2500, 'vat_amount' => 375],
                ['expense_head' => 'Conveyance', 'amount' => 300],
            ],
        ])->assertCreated();

        $this->assertStringStartsWith('EXP-', $res->json('data.claim.claim_no'));
        $this->assertSame('pending', $res->json('data.claim.status'));
        $this->assertEquals(3175.0, (float) $res->json('data.claim.total_amount'));
        $this->assertEquals(2675.0, (float) $res->json('data.claim.payable_amount'));
        $this->assertCount(2, $res->json('data.items'));
    }

    public function test_the_advance_cannot_exceed_the_claimed_amount(): void
    {
        $this->actAsSuperAdmin();

        $this->postJson('/api/v1/expense-claims', [
            'claim_date' => '2026-12-30',
            'advance_adjustment' => 5000,
            'items' => [['expense_head' => 'Conveyance', 'amount' => 300]],
        ])->assertStatus(422);

        $this->assertSame(0, DB::table('expense_claims')->count());
    }

    public function test_an_approved_claim_is_paid_from_petty_cash_and_cuts_the_balance(): void
    {
        $this->actAsSuperAdmin();
        $fundId = $this->fund(20000);
        $id = $this->file();

        // It cannot be paid before accounts approves it.
        $this->postJson("/api/v1/expense-claims/{$id}/pay", ['fund_id' => $fundId, 'payment_date' => '2026-12-30'])
            ->assertStatus(422);

        $pending = $this->getJson('/api/v1/approvals/pending?module=expense_claim')->assertOk();
        $this->assertContains($id, array_column($pending->json('data.items') ?? [], 'id'));

        $this->postJson("/api/v1/approvals/expense_claim/{$id}/approve", ['note' => 'Bills verified'])->assertOk();

        $res = $this->postJson("/api/v1/expense-claims/{$id}/pay", [
            'fund_id' => $fundId,
            'payment_date' => '2026-12-30',
            'reference_no' => 'CASH-9',
        ])->assertOk();

        $this->assertSame('paid', $res->json('data.claim.status'));
        $this->assertEquals(2675.0, (float) $res->json('data.claim.paid_amount'));
        $this->assertEquals(17325.0, (float) DB::table('petty_cash_funds')->where('id', $fundId)->value('balance'));

        $txn = DB::table('petty_cash_transactions')->where('claim_id', $id)->first();
        $this->assertSame('payment', $txn->txn_type);
        $this->assertEquals(17325.0, (float) $txn->balance_after);
    }

    public function test_petty_cash_never_goes_below_zero(): void
    {
        $this->actAsSuperAdmin();
        $fundId = $this->fund(1000);

        $this->postJson('/api/v1/petty-cash/entries', [
            'fund_id' => $fundId, 'txn_date' => '2026-12-30', 'txn_type' => 'payment', 'amount' => 1500,
        ])->assertStatus(422);

        $this->postJson('/api/v1/petty-cash/entries', [
            'fund_id' => $fundId, 'txn_date' => '2026-12-30', 'txn_type' => 'replenish', 'amount' => 4000, 'description' => 'Top-up',
        ])->assertCreated();

        $res = $this->postJson('/api/v1/petty-cash/entries', [
            'fund_id' => $fundId, 'txn_date' => '2026-12-30', 'txn_type' => 'payment', 'amount' => 1500, 'expense_head' => 'Tea & snacks',
        ])->assertCreated();

        $this->assertEquals(3500.0, (float) $res->json('data.fund.balance'));

        $summary = $this->getJson('/api/v1/petty-cash/summary')->assertOk();
        $row = collect($summary->json('data'))->firstWhere('id', $fundId);
        $this->assertEquals(3500.0, (float) $row['balance']);
        $this->assertEquals(1500.0, (float) $row['spent']);
    }
}
