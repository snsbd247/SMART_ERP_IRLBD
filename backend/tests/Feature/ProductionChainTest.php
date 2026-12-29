<?php

namespace Tests\Feature;

use App\Models\BillOfMaterial;
use App\Models\ItemMaster;
use App\Models\ProdConsumption;
use App\Models\ProdCycleTime;
use App\Models\ProdMachine;
use App\Models\ProdMould;
use App\Models\ProdRoute;
use App\Models\ProdRouteStage;
use App\Models\ProdSection;
use App\Models\ProdShift;
use App\Models\ProdShiftIncharge;
use App\Models\User;
use App\Services\ProductionService;
use App\Services\StockService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * The whole production chain: moulding entry -> printing receive -> printing
 * entry -> store receive, with the printing floor balance and the reject uplift
 * on raw-material consumption.
 */
class ProductionChainTest extends TestCase
{
    use RefreshDatabase;

    private ProductionService $svc;
    private StockService $stock;
    private array $fx = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->svc = app(ProductionService::class);
        $this->stock = app(StockService::class);
        $this->fx = $this->makeFactory();
    }

    private function item(string $code, string $name, string $unit, float $cost): ItemMaster
    {
        return ItemMaster::create([
            'item_code' => $code, 'item_name' => $name, 'item_type' => 'product',
            'unit_id' => $unit, 'cost_price' => $cost, 'selling_price' => $cost * 2,
            'is_stock_item' => 1, 'status' => 'active', 'is_active' => 1,
        ]);
    }

    /** A two-stage factory: EBM moulds a blank, a printer prints it. */
    private function makeFactory(): array
    {
        $unit = (string) Str::uuid();
        DB::table('units')->insert(['id' => $unit, 'name' => 'Piece', 'abbreviation' => 'pc']);

        $wh = (string) Str::uuid();
        DB::table('warehouses')->insert([
            'id' => $wh, 'name' => 'Store', 'code' => 'WH1', 'is_active' => 1, 'status' => 'active',
        ]);

        $user = User::create([
            'username' => 'incharge1', 'name' => 'In-charge One',
            'email' => 'incharge1@example.test', 'password' => bcrypt('secret'), 'status' => 'active',
        ]);

        $resin = $this->item('RESIN', 'Resin', $unit, 100);
        $ink = $this->item('INK', 'Ink', $unit, 50);
        $blank = $this->item('BLANK', 'Bottle (unprinted)', $unit, 0);
        $fg = $this->item('FG', 'Bottle (printed)', $unit, 0);

        foreach ([[$resin, 1000], [$ink, 500]] as [$m, $q]) {
            $this->stock->createLedgerEntry([
                'transaction_type' => 'opening', 'transaction_id' => null, 'item_id' => $m->id,
                'branch_id' => null, 'warehouse_id' => null, 'quantity_in' => $q,
                'unit_cost' => $m->cost_price, 'reference_number' => 'OPEN',
                'transaction_date' => now()->toDateString(),
            ]);
        }

        $secM = ProdSection::create(['code' => 'BLOW', 'name' => 'Blow Moulding', 'is_active' => 1]);
        $secP = ProdSection::create(['code' => 'PRINT', 'name' => 'Printing', 'is_active' => 1]);
        $shift = ProdShift::create(['code' => 'DAY', 'name' => 'Day', 'is_active' => 1]);

        $macM = ProdMachine::create([
            'code' => 'EBM1', 'name' => 'EBM 1', 'machine_class' => 'moulding',
            'machine_type' => 'ebm', 'section_id' => $secM->id, 'status' => 'running',
        ]);
        $macP = ProdMachine::create([
            'code' => 'PRN1', 'name' => 'Printer 1', 'machine_class' => 'printing',
            'machine_type' => 'printing', 'section_id' => $secP->id, 'status' => 'running',
        ]);

        $mould = ProdMould::create([
            'code' => 'MLD1', 'name' => 'Mould 1', 'ownership' => 'own',
            'cavity_count' => 4, 'product_id' => $blank->id, 'status' => 'running',
        ]);

        ProdCycleTime::create(['machine_id' => $macM->id, 'mould_id' => $mould->id, 'cycle_seconds' => 20, 'is_active' => 1]);
        ProdCycleTime::create(['machine_id' => $macP->id, 'product_id' => $fg->id, 'cycle_seconds' => 3, 'is_active' => 1]);

        $bomM = BillOfMaterial::create(['name' => 'BOM moulding', 'product_id' => $blank->id, 'base_quantity' => 1, 'stage_type' => 'moulding']);
        DB::table('bom_items')->insert(['id' => (string) Str::uuid(), 'bom_id' => $bomM->id, 'material_id' => $resin->id, 'quantity' => 0.5]);

        $bomP = BillOfMaterial::create(['name' => 'BOM printing', 'product_id' => $fg->id, 'base_quantity' => 1, 'stage_type' => 'printing']);
        DB::table('bom_items')->insert(['id' => (string) Str::uuid(), 'bom_id' => $bomP->id, 'material_id' => $ink->id, 'quantity' => 0.1]);

        $route = ProdRoute::create(['name' => 'Printed bottle', 'product_id' => $fg->id, 'is_active' => 1]);
        $st1 = ProdRouteStage::create([
            'route_id' => $route->id, 'seq' => 1, 'stage_type' => 'moulding', 'section_id' => $secM->id,
            'output_item_id' => $blank->id, 'bom_id' => $bomM->id, 'is_final' => false,
        ]);
        $st2 = ProdRouteStage::create([
            'route_id' => $route->id, 'seq' => 2, 'stage_type' => 'printing', 'section_id' => $secP->id,
            'input_item_id' => $blank->id, 'output_item_id' => $fg->id, 'bom_id' => $bomP->id, 'is_final' => true,
        ]);

        return compact('unit', 'wh', 'user', 'resin', 'ink', 'blank', 'fg',
            'secM', 'secP', 'shift', 'macM', 'macP', 'mould', 'route', 'st1', 'st2');
    }

    /** Moulding entry of 100 good + 10 reject, approved. */
    private function mouldingLine(float $good = 100, float $reject = 10)
    {
        $f = $this->fx;
        $entry = $this->svc->createEntry([
            'entry_date' => now()->toDateString(), 'shift_id' => $f['shift']->id,
            'section_id' => $f['secM']->id, 'stage_type' => 'moulding',
            'lines' => [[
                'machine_id' => $f['macM']->id, 'mould_id' => $f['mould']->id,
                'route_id' => $f['route']->id, 'route_stage_id' => $f['st1']->id,
                'quantity_good' => $good, 'quantity_reject' => $reject, 'running_minutes' => 60,
            ]],
        ], $f['user']->id);
        $this->svc->approveEntry($entry, $f['user']->id);

        return $entry->fresh('lines')->lines->first();
    }

    private function printingReceive($line, float $qty)
    {
        $f = $this->fx;
        $r = $this->svc->createReceipt([
            'receipt_type' => 'printing', 'receipt_date' => now()->toDateString(),
            'shift_id' => $f['shift']->id, 'from_section_id' => $f['secM']->id,
            'to_section_id' => $f['secP']->id,
            'lines' => [['entry_line_id' => $line->id, 'qty_received' => $qty]],
        ], $f['user']->id);

        return $this->svc->approveReceipt($r, $f['user']->id);
    }

    private function printingLine(float $good, float $reject)
    {
        $f = $this->fx;
        $entry = $this->svc->createEntry([
            'entry_date' => now()->toDateString(), 'shift_id' => $f['shift']->id,
            'section_id' => $f['secP']->id, 'stage_type' => 'printing',
            'lines' => [[
                'machine_id' => $f['macP']->id, 'route_id' => $f['route']->id,
                'route_stage_id' => $f['st2']->id, 'input_item_id' => $f['blank']->id,
                'quantity_good' => $good, 'quantity_reject' => $reject, 'running_minutes' => 10,
            ]],
        ], $f['user']->id);
        $this->svc->approveEntry($entry, $f['user']->id);

        return $entry->fresh('lines')->lines->first();
    }

    public function test_printing_floor_balance_follows_the_handover(): void
    {
        $line = $this->mouldingLine();
        $this->assertSame(0.0, $this->svc->floorBalance($this->fx['blank']->id));

        $this->printingReceive($line, 100);
        $this->assertSame(100.0, $this->svc->floorBalance($this->fx['blank']->id));

        $this->printingLine(95, 5);
        $this->assertSame(0.0, $this->svc->floorBalance($this->fx['blank']->id));
    }

    public function test_printing_cannot_enter_more_than_it_received(): void
    {
        $line = $this->mouldingLine();
        $this->printingReceive($line, 100);

        $this->expectException(\RuntimeException::class);
        $this->expectExceptionMessageMatches('/Only 100 pieces were handed over/');
        $this->printingLine(150, 0);
    }

    public function test_store_cannot_receive_a_line_that_still_has_a_stage_left(): void
    {
        $line = $this->mouldingLine();
        $f = $this->fx;

        $this->expectException(\RuntimeException::class);
        $this->svc->createReceipt([
            'receipt_type' => 'store', 'receipt_date' => now()->toDateString(),
            'shift_id' => $f['shift']->id, 'warehouse_id' => $f['wh'],
            'lines' => [['entry_line_id' => $line->id, 'qty_received' => 100]],
        ], $f['user']->id);
    }

    public function test_store_receive_consumes_rejects_and_books_finished_goods(): void
    {
        $f = $this->fx;

        $m = $this->mouldingLine(100, 10);
        $this->printingReceive($m, 100);
        $p = $this->printingLine(95, 5);

        $receipt = $this->svc->createReceipt([
            'receipt_type' => 'store', 'receipt_date' => now()->toDateString(),
            'shift_id' => $f['shift']->id, 'from_section_id' => $f['secP']->id,
            'warehouse_id' => $f['wh'],
            'lines' => [['entry_line_id' => $p->id, 'qty_received' => 95]],
        ], $f['user']->id);
        $this->svc->approveReceipt($receipt, $f['user']->id);

        $byStage = ProdConsumption::whereIn('receipt_line_id', $receipt->fresh('lines')->lines->pluck('id'))
            ->get()->keyBy('stage_type');

        // Printing processed 95 good + 5 reject = 100 pieces -> 0.1 * 100 ink.
        $this->assertEqualsWithDelta(10.0, (float) $byStage['printing']->quantity, 0.001);
        // Those 100 pieces came off a moulding line of 100 good + 10 reject,
        // so 110 pieces were moulded -> 0.5 * 110 resin.
        $this->assertEqualsWithDelta(55.0, (float) $byStage['moulding']->quantity, 0.001);

        // Raw material is booked out through the stock ledger, which is what
        // StockService::assertSufficient() reads. Consumption is deliberately
        // plant-wide (warehouse_id null), so warehouse_stock is not touched for
        // raw material; do not assert on it here.
        //
        // getBalance() is no good either: it reads only the newest stock_ledger
        // row ordered by created_at, so when the opening and the consumption row
        // land in the same second its tie-break is arbitrary. Sum the movements.
        $this->assertEqualsWithDelta(55.0, (float) DB::table('stock_ledger')
            ->where('item_id', $f['resin']->id)->sum('quantity_out'), 0.001);
        $this->assertEqualsWithDelta(10.0, (float) DB::table('stock_ledger')
            ->where('item_id', $f['ink']->id)->sum('quantity_out'), 0.001);

        // The finished goods are in stock and deliverable.
        $this->assertEqualsWithDelta(95.0, (float) DB::table('warehouse_stock')
            ->where('item_id', $f['fg']->id)->where('warehouse_id', $f['wh'])->value('quantity'), 0.001);
        $this->stock->assertSufficient($f['fg']->id, $f['wh'], 95, 'FG');
    }

    public function test_a_mapped_incharge_cannot_file_for_another_section(): void
    {
        $f = $this->fx;
        ProdShiftIncharge::create([
            'section_id' => $f['secM']->id, 'shift_id' => $f['shift']->id,
            'user_id' => $f['user']->id, 'is_active' => true,
        ]);

        $this->expectException(\RuntimeException::class);
        $this->expectExceptionMessageMatches('/not the in-charge/');
        $this->svc->createEntry([
            'entry_date' => now()->toDateString(), 'shift_id' => $f['shift']->id,
            'section_id' => $f['secP']->id, 'stage_type' => 'printing',
            'lines' => [[
                'machine_id' => $f['macP']->id, 'route_id' => $f['route']->id,
                'route_stage_id' => $f['st2']->id, 'input_item_id' => $f['blank']->id,
                'quantity_good' => 1, 'quantity_reject' => 0, 'running_minutes' => 1,
            ]],
        ], $f['user']->id);
    }
}
