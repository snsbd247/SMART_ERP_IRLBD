<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\StockService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class StoreRequisitionTest extends TestCase
{
    use RefreshDatabase;

    private string $warehouseId;
    private string $itemId;

    private function actAsSuperAdmin(): User
    {
        $user = new User();
        $user->id = (string) Str::uuid();
        $user->username = 'store_' . Str::random(5);
        $user->name = 'Store Admin';
        $user->email = 'store' . Str::random(4) . '@test.local';
        $user->password = bcrypt('secret');
        $user->employee_id = null;
        $user->save();

        $this->actingAs($user, 'sanctum');

        return $user;
    }

    /** Fills every NOT NULL column that has no default, so SQLite accepts the row. */
    private function makeRow(string $table, array $values): string
    {
        $id = $values['id'] ?? (string) Str::uuid();
        $values['id'] = $id;

        foreach (DB::select("PRAGMA table_info($table)") as $col) {
            if (array_key_exists($col->name, $values)) continue;
            if ((int) $col->notnull === 0 || $col->dflt_value !== null || $col->name === 'id') continue;

            $type = strtolower($col->type);
            $values[$col->name] = str_contains($type, 'int') || str_contains($type, 'dec') || str_contains($type, 'float')
                ? 0
                : (str_contains($type, 'date') || str_contains($type, 'time') ? now()->toDateTimeString() : 'T' . Str::random(6));
        }

        DB::table($table)->insert($values);

        return $id;
    }

    /** A store warehouse holding 100 units of one item. */
    private function seedStock(float $qty = 100): void
    {
        $this->warehouseId = $this->makeRow('warehouses', ['name' => 'Main Store']);
        $this->itemId = $this->makeRow('item_master', []);

        app(StockService::class)->createLedgerEntry([
            'transaction_type' => 'opening',
            'item_id' => $this->itemId,
            'warehouse_id' => $this->warehouseId,
            'quantity_in' => $qty,
            'quantity_out' => 0,
            'transaction_date' => '2026-12-01',
        ]);
        app(StockService::class)->updateWarehouseStock($this->itemId, $this->warehouseId, $qty);
    }

    private function createRequisition(float $qty = 10): string
    {
        $res = $this->postJson('/api/v1/store-requisitions', [
            'req_date' => '2026-12-30',
            'department' => 'Injection Moulding',
            'warehouse_id' => $this->warehouseId,
            'purpose' => 'Shift A production',
            'items' => [
                ['item_id' => $this->itemId, 'description' => 'PP granule', 'uom' => 'kg', 'requested_qty' => $qty],
            ],
        ]);
        $res->assertCreated();

        return $res->json('data.requisition.id');
    }

    public function test_a_requisition_is_created_pending_and_appears_in_the_approval_inbox(): void
    {
        $this->actAsSuperAdmin();
        $this->seedStock();
        $id = $this->createRequisition();

        $this->assertSame('pending', DB::table('store_requisitions')->where('id', $id)->value('status'));
        $this->assertStringStartsWith('SR-', DB::table('store_requisitions')->where('id', $id)->value('req_no'));

        $this->getJson('/api/v1/approvals/pending?module=store_requisition')
            ->assertOk()
            ->assertJsonPath('data.items.0.id', $id);
    }

    public function test_approval_fills_the_approved_quantity_and_issuing_moves_the_stock(): void
    {
        $this->actAsSuperAdmin();
        $this->seedStock(100);
        $id = $this->createRequisition(10);

        $this->postJson("/api/v1/approvals/store_requisition/$id/approve")
            ->assertOk()
            ->assertJsonPath('data.status', 'approved');

        $line = DB::table('store_requisition_items')->where('requisition_id', $id)->first();
        $this->assertEquals(10, (float) $line->approved_qty);

        $this->postJson("/api/v1/store-requisitions/$id/issue", [
            'issue_date' => '2026-12-30',
            'warehouse_id' => $this->warehouseId,
            'issued_to' => 'Shift A in-charge',
            'lines' => [['requisition_item_id' => $line->id, 'qty' => 4]],
        ])->assertCreated();

        // Partly issued: 4 of 10 handed over.
        $this->assertSame('partially_issued', DB::table('store_requisitions')->where('id', $id)->value('status'));
        $this->assertEquals(4, (float) DB::table('store_requisition_items')->where('id', $line->id)->value('issued_qty'));
        $this->assertEquals(96, app(StockService::class)->getBalance($this->itemId, $this->warehouseId));

        // The rest closes the requisition.
        $this->postJson("/api/v1/store-requisitions/$id/issue", [
            'issue_date' => '2026-12-30',
            'warehouse_id' => $this->warehouseId,
            'lines' => [['requisition_item_id' => $line->id, 'qty' => 6]],
        ])->assertCreated();

        $this->assertSame('issued', DB::table('store_requisitions')->where('id', $id)->value('status'));
        $this->assertEquals(90, app(StockService::class)->getBalance($this->itemId, $this->warehouseId));
        $this->assertSame(2, DB::table('store_issues')->where('requisition_id', $id)->count());
    }

    public function test_an_approver_may_cut_the_quantity_down(): void
    {
        $this->actAsSuperAdmin();
        $this->seedStock();
        $id = $this->createRequisition(10);
        $line = DB::table('store_requisition_items')->where('requisition_id', $id)->first();

        $this->postJson("/api/v1/approvals/store_requisition/$id/approve", [
            'approved_qty' => [$line->id => 3],
        ])->assertOk();

        $this->assertEquals(3, (float) DB::table('store_requisition_items')->where('id', $line->id)->value('approved_qty'));

        // More than the approved quantity is refused.
        $this->postJson("/api/v1/store-requisitions/$id/issue", [
            'issue_date' => '2026-12-30',
            'warehouse_id' => $this->warehouseId,
            'lines' => [['requisition_item_id' => $line->id, 'qty' => 5]],
        ])->assertStatus(422);
    }

    public function test_nothing_can_be_issued_before_approval(): void
    {
        $this->actAsSuperAdmin();
        $this->seedStock();
        $id = $this->createRequisition();
        $line = DB::table('store_requisition_items')->where('requisition_id', $id)->first();

        $this->postJson("/api/v1/store-requisitions/$id/issue", [
            'issue_date' => '2026-12-30',
            'warehouse_id' => $this->warehouseId,
            'lines' => [['requisition_item_id' => $line->id, 'qty' => 1]],
        ])->assertStatus(422);

        $this->assertSame(0, DB::table('store_issues')->count());
    }

    public function test_a_rejected_requisition_cannot_be_issued(): void
    {
        $this->actAsSuperAdmin();
        $this->seedStock();
        $id = $this->createRequisition();

        $this->postJson("/api/v1/approvals/store_requisition/$id/reject", ['note' => 'Not needed this shift'])
            ->assertOk()
            ->assertJsonPath('data.status', 'rejected');

        $line = DB::table('store_requisition_items')->where('requisition_id', $id)->first();
        $this->postJson("/api/v1/store-requisitions/$id/issue", [
            'issue_date' => '2026-12-30',
            'warehouse_id' => $this->warehouseId,
            'lines' => [['requisition_item_id' => $line->id, 'qty' => 1]],
        ])->assertStatus(422);
    }
}
