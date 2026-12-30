<?php

namespace Tests\Feature;

use App\Models\ApprovalLog;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * The generic approval inbox: who may decide, what counts as pending, that the
 * module's own approve() still does the work, and that every decision is logged.
 */
class ApprovalTest extends TestCase
{
    use RefreshDatabase;

    private function actAsSuperAdmin(): User
    {
        $user = new User();
        $user->id          = (string) Str::uuid();
        $user->username    = 'super_' . Str::random(5);
        $user->name        = 'Test Super Admin';
        $user->email       = 'approve@test.local';
        $user->password    = bcrypt('secret');
        $user->employee_id = null;
        $user->save();
        $this->actingAs($user);

        return $user;
    }

    /** Fill every NOT NULL column that has no default, whatever the table holds. */
    private function makeRow(string $table, array $values): string
    {
        $id = $values['id'] ?? (string) Str::uuid();
        $columns = array_merge(['id' => $id], $values);

        foreach (DB::select("PRAGMA table_info($table)") as $col) {
            $name = $col->name;
            if (array_key_exists($name, $columns) || $col->notnull != 1 || $col->dflt_value !== null) {
                continue;
            }
            $columns[$name] = match (true) {
                str_contains($col->type, 'int') || str_contains($col->type, 'decimal') || str_contains($col->type, 'float') => 0,
                str_contains($name, 'date') => '2026-01-01',
                default => (string) Str::uuid(),
            };
        }
        DB::table($table)->insert($columns);

        return $id;
    }

    private function makeLeaveRequest(string $status = 'pending'): string
    {
        $employeeId = $this->makeRow('employees', [
            'first_name' => 'Test',
            'last_name' => 'Worker',
            'mobile' => null,
        ]);
        $leaveTypeId = $this->makeRow('leave_types', ['name' => 'Casual']);

        return $this->makeRow('leave_requests', [
            'employee_id' => $employeeId,
            'leave_type_id' => $leaveTypeId,
            'start_date' => '2026-02-01',
            'end_date' => '2026-02-02',
            'status' => $status,
        ]);
    }

    public function test_a_pending_document_appears_in_the_inbox(): void
    {
        $this->actAsSuperAdmin();
        $id = $this->makeLeaveRequest();

        $res = $this->getJson('/api/v1/approvals/pending')->assertOk();
        $ids = array_column($res->json('data.items'), 'id');

        $this->assertContains($id, $ids);
        $this->assertGreaterThanOrEqual(1, $res->json('data.counts.leave_request'));
    }

    public function test_approving_forwards_to_the_module_and_writes_the_audit_trail(): void
    {
        $user = $this->actAsSuperAdmin();
        $id = $this->makeLeaveRequest();

        $this->postJson("/api/v1/approvals/leave_request/$id/approve", ['note' => 'Fine by me'])
            ->assertOk()
            ->assertJsonPath('data.status', 'approved');

        // The module's own approve() ran: it stamps approved_by, which the
        // generic layer never touches.
        $row = DB::table('leave_requests')->where('id', $id)->first();
        $this->assertSame('approved', $row->status);
        $this->assertSame($user->id, $row->approved_by);

        $log = ApprovalLog::where('entity_id', $id)->firstOrFail();
        $this->assertSame('approve', $log->action);
        $this->assertSame('pending', $log->before_status);
        $this->assertSame('approved', $log->after_status);
        $this->assertSame('Fine by me', $log->note);
        $this->assertSame($user->id, $log->actor_user_id);
    }

    public function test_rejecting_without_a_module_endpoint_only_moves_the_status(): void
    {
        $this->actAsSuperAdmin();
        $warehouseFrom = $this->makeRow('warehouses', ['name' => 'From']);
        $warehouseTo = $this->makeRow('warehouses', ['name' => 'To']);
        $itemId = $this->makeRow('item_master', []);
        $id = $this->makeRow('stock_transfers', [
            'from_warehouse_id' => $warehouseFrom,
            'to_warehouse_id' => $warehouseTo,
            'item_id' => $itemId,
            'transfer_number' => 'ST-TEST-1',
            'transfer_date' => '2026-02-01',
            'quantity' => 5,
            'status' => 'pending',
        ]);

        $this->postJson("/api/v1/approvals/stock_transfer/$id/reject", ['note' => 'Not needed'])
            ->assertOk()
            ->assertJsonPath('data.status', 'rejected');

        $this->assertSame('rejected', DB::table('stock_transfers')->where('id', $id)->value('status'));
        $this->assertDatabaseHas('approval_log', ['entity_id' => $id, 'action' => 'reject']);
    }

    public function test_an_unknown_approval_type_is_refused(): void
    {
        $this->actAsSuperAdmin();

        $this->postJson('/api/v1/approvals/secret_table/' . Str::uuid() . '/approve')
            ->assertStatus(403);
    }

    public function test_a_document_that_is_not_pending_cannot_be_approved_again(): void
    {
        $this->actAsSuperAdmin();
        $id = $this->makeLeaveRequest('approved');

        $this->postJson("/api/v1/approvals/leave_request/$id/approve")->assertStatus(422);
        $this->assertDatabaseCount('approval_log', 0);
    }

    public function test_a_missing_document_is_reported_as_not_found(): void
    {
        $this->actAsSuperAdmin();

        $this->postJson('/api/v1/approvals/leave_request/' . Str::uuid() . '/approve')
            ->assertStatus(404);
    }

    public function test_a_wrong_pin_blocks_the_decision(): void
    {
        $user = $this->actAsSuperAdmin();
        $user->forceFill(['approval_pin' => Hash::make('1234')])->save();
        $id = $this->makeLeaveRequest();

        $this->postJson("/api/v1/approvals/leave_request/$id/approve", ['pin' => '9999'])
            ->assertStatus(422);

        $this->assertSame('pending', DB::table('leave_requests')->where('id', $id)->value('status'));
        $this->assertDatabaseCount('approval_log', 0);

        $this->postJson("/api/v1/approvals/leave_request/$id/approve", ['pin' => '1234'])
            ->assertOk();
        $this->assertSame('pin', ApprovalLog::where('entity_id', $id)->value('evidence'));
    }

    public function test_the_pin_can_only_be_set_with_the_account_password(): void
    {
        $this->actAsSuperAdmin();

        $this->postJson('/api/v1/approvals/pin', ['pin' => '4321', 'password' => 'wrong'])
            ->assertStatus(422);

        $this->postJson('/api/v1/approvals/pin', ['pin' => '4321', 'password' => 'secret'])
            ->assertOk();

        $this->getJson('/api/v1/approvals/me')->assertOk()->assertJsonPath('data.has_pin', true);
    }

    public function test_a_guest_cannot_reach_the_approval_inbox(): void
    {
        app('auth')->forgetGuards();

        $this->getJson('/api/v1/approvals/pending')->assertStatus(401);
    }
}
