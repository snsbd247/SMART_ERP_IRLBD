<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class FixedAssetTest extends TestCase
{
    use RefreshDatabase;

    private function actAsSuperAdmin(): User
    {
        $user = new User();
        $user->id = (string) Str::uuid();
        $user->username = 'asset_' . Str::random(5);
        $user->name = 'Asset Admin';
        $user->email = 'asset' . Str::random(4) . '@test.local';
        $user->password = bcrypt('secret');
        $user->employee_id = null;
        $user->save();

        $this->actingAs($user, 'sanctum');

        return $user;
    }

    private function makeCategory(float $rate = 10, string $method = 'straight_line'): string
    {
        $id = (string) Str::uuid();
        DB::table('asset_categories')->insert([
            'id' => $id,
            'name' => 'Plant & Machinery',
            'depreciation_rate' => $rate,
            'depreciation_method' => $method,
            'useful_life_years' => 10,
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return $id;
    }

    private function makeAsset(array $override = []): string
    {
        $id = (string) Str::uuid();
        DB::table('fixed_assets')->insert(array_merge([
            'id' => $id,
            'asset_code' => 'FA-' . Str::random(5),
            'asset_name' => 'Injection Moulding Machine 180T',
            'category_id' => null,
            'purchase_date' => '2024-01-01',
            'purchase_cost' => 1200000,
            'salvage_value' => 200000,
            'accumulated_depreciation' => 0,
            'location' => 'Plant 1',
            'custodian_name' => 'Shift In-charge A',
            'condition' => 'good',
            'status' => 'active',
            'created_at' => now(),
            'updated_at' => now(),
        ], $override));

        return $id;
    }

    public function test_an_asset_transfer_is_recorded_and_moves_the_asset(): void
    {
        $this->actAsSuperAdmin();
        $id = $this->makeAsset();

        $res = $this->postJson('/api/v1/fixed-assets/' . $id . '/transfer', [
            'movement_date' => '2026-12-30',
            'to_location' => 'Plant 2',
            'to_custodian' => 'Shift In-charge B',
            'reason' => 'Line re-layout',
        ])->assertOk();

        $this->assertSame('Plant 2', $res->json('data.asset.location'));
        $this->assertSame('Shift In-charge B', $res->json('data.asset.custodian_name'));

        $move = DB::table('asset_movements')->where('asset_id', $id)->first();
        $this->assertSame('transfer', $move->movement_type);
        $this->assertSame('Plant 1', $move->from_location);
        $this->assertSame('Plant 2', $move->to_location);
    }

    public function test_a_disposed_asset_cannot_be_transferred_again(): void
    {
        $this->actAsSuperAdmin();
        $id = $this->makeAsset();

        $this->postJson('/api/v1/fixed-assets/' . $id . '/dispose', [
            'disposal_date' => '2026-12-30',
            'disposal_value' => 150000,
            'disposal_reason' => 'Sold as scrap',
            'status' => 'disposed',
        ])->assertOk();

        $this->assertSame('disposed', DB::table('fixed_assets')->where('id', $id)->value('status'));

        $this->postJson('/api/v1/fixed-assets/' . $id . '/transfer', [
            'movement_date' => '2026-12-31',
            'to_location' => 'Plant 3',
        ])->assertStatus(422);
    }

    public function test_depreciation_charges_a_year_once_and_never_below_the_salvage_value(): void
    {
        $this->actAsSuperAdmin();
        $cat = $this->makeCategory(10, 'straight_line');
        $id = $this->makeAsset(['category_id' => $cat]);

        // 10% a year of (1,200,000 - 200,000) = 100,000 for twelve months.
        $first = $this->postJson('/api/v1/asset-depreciation/run', [
            'period_start' => '2026-01-01',
            'period_end' => '2026-12-31',
        ])->assertOk();

        $this->assertSame(12, $first->json('data.months'));
        $this->assertSame(1, $first->json('data.assets_charged'));
        $this->assertEquals(100000, $first->json('data.total_depreciation'));
        $this->assertEquals(100000, DB::table('fixed_assets')->where('id', $id)->value('accumulated_depreciation'));

        // The same period again charges nothing.
        $again = $this->postJson('/api/v1/asset-depreciation/run', [
            'period_start' => '2026-01-01',
            'period_end' => '2026-12-31',
        ])->assertOk();

        $this->assertSame(0, $again->json('data.assets_charged'));
        $this->assertSame(1, $again->json('data.assets_skipped'));
        $this->assertEquals(100000, DB::table('fixed_assets')->where('id', $id)->value('accumulated_depreciation'));

        // Nearly written down: the next run stops at the salvage value.
        DB::table('fixed_assets')->where('id', $id)->update(['accumulated_depreciation' => 960000]);
        $last = $this->postJson('/api/v1/asset-depreciation/run', [
            'period_start' => '2027-01-01',
            'period_end' => '2027-12-31',
        ])->assertOk();

        $this->assertEquals(40000, $last->json('data.total_depreciation'));
        $this->assertEquals(1000000, DB::table('fixed_assets')->where('id', $id)->value('accumulated_depreciation'));
    }

    public function test_the_register_summary_groups_by_category(): void
    {
        $this->actAsSuperAdmin();
        $cat = $this->makeCategory();
        $this->makeAsset(['category_id' => $cat, 'accumulated_depreciation' => 200000]);
        $this->makeAsset(['category_id' => null, 'purchase_cost' => 50000]);

        $res = $this->getJson('/api/v1/fixed-assets/summary')->assertOk();
        $byCategory = collect($res->json('data'))->keyBy('category');

        $this->assertEquals(1, $byCategory['Plant & Machinery']['asset_count']);
        $this->assertEquals(1000000, $byCategory['Plant & Machinery']['written_down_value']);
        $this->assertEquals(50000, $byCategory['Uncategorised']['written_down_value']);
    }
}
