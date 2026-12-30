<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * The count mode a paged list screen relies on: it must answer with the number
 * of rows the very same request would have returned, honouring the filters,
 * and it must never be a way around the table's read permission.
 */
class GenericTableCountTest extends TestCase
{
    use RefreshDatabase;

    private function actAsSuperAdmin(): User
    {
        $user = new User();
        $user->id = (string) Str::uuid();
        $user->username = 'cnt_' . Str::random(5);
        $user->name = 'Count Tester';
        $user->email = 'cnt' . Str::random(4) . '@test.local';
        $user->password = bcrypt('secret');
        $user->employee_id = null;
        $user->save();

        $this->actingAs($user, 'sanctum');

        return $user;
    }

    private function seedNotices(int $published, int $archived): void
    {
        $rows = [];
        for ($i = 0; $i < $published + $archived; $i++) {
            $rows[] = [
                'id' => (string) Str::uuid(),
                'notice_no' => 'NT-COUNT-' . str_pad((string) $i, 4, '0', STR_PAD_LEFT),
                'notice_date' => '2026-12-30',
                'title' => 'Notice ' . $i,
                'body' => 'Body',
                'status' => $i < $published ? 'published' : 'archived',
                'created_at' => now(),
                'updated_at' => now(),
            ];
        }
        DB::table('notices')->insert($rows);
    }

    public function test_count_returns_the_total_without_returning_rows(): void
    {
        $this->actAsSuperAdmin();
        $this->seedNotices(7, 0);

        $response = $this->getJson('/api/v1/db/notices?count=exact');

        $response->assertOk();
        $this->assertSame(7, $response->json('count'));
        $this->assertNull($response->json('0'), 'count mode must not return the rows as well');
    }

    public function test_count_honours_the_same_filters_as_the_row_query(): void
    {
        $this->actAsSuperAdmin();
        $this->seedNotices(5, 3);

        $filtered = '/api/v1/db/notices?f[status][eq]=published';

        $this->assertSame(5, $this->getJson($filtered . '&count=exact')->json('count'));
        $this->assertCount(5, $this->getJson($filtered)->json());
        $this->assertSame(3, $this->getJson('/api/v1/db/notices?f[status][eq]=archived&count=exact')->json('count'));
    }

    public function test_count_ignores_paging_so_a_page_can_show_a_page_count(): void
    {
        $this->actAsSuperAdmin();
        $this->seedNotices(12, 0);

        // The screen asks for rows 1-5 and the total side by side.
        $this->assertCount(5, $this->getJson('/api/v1/db/notices?limit=5&offset=0')->json());
        $this->assertSame(12, $this->getJson('/api/v1/db/notices?limit=5&offset=0&count=exact')->json('count'));
    }

    public function test_count_is_refused_without_authentication(): void
    {
        $this->seedNotices(4, 0);

        $this->getJson('/api/v1/db/notices?count=exact')->assertUnauthorized();
    }
}
