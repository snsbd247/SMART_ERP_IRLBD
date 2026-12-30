<?php

namespace Tests\Feature;

use App\Models\Attachment;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * The attachment endpoints: what may be uploaded, who may read it back, and
 * that the stored file really leaves the disk when the row is deleted.
 */
class AttachmentTest extends TestCase
{
    use RefreshDatabase;

    private function actAsSuperAdmin(): User
    {
        $user = new User();
        $user->id          = (string) Str::uuid();
        $user->username    = 'super_' . Str::random(5);
        $user->name        = 'Test Super Admin';
        $user->email       = 'attach@test.local';
        $user->password    = bcrypt('secret');
        $user->employee_id = null;
        $user->save();
        $this->actingAs($user);

        return $user;
    }

    /** A supplier bill to hang the files on; only its id is ever read back. */
    private function makeBill(): string
    {
        $id = (string) Str::uuid();
        $columns = ['id' => $id];

        // Fill every NOT NULL column that has no default, whatever the table holds.
        foreach (DB::select('PRAGMA table_info(supplier_bills_v2)') as $col) {
            $name = $col->name;
            if ($name === 'id' || $col->notnull != 1 || $col->dflt_value !== null) {
                continue;
            }
            $columns[$name] = match (true) {
                str_contains($col->type, 'int') || str_contains($col->type, 'decimal') || str_contains($col->type, 'float') => 0,
                str_contains($name, 'date') => '2026-01-01',
                default => (string) Str::uuid(),
            };
        }
        DB::table('supplier_bills_v2')->insert($columns);

        return $id;
    }

    public function test_a_pdf_is_accepted_and_listed(): void
    {
        Storage::fake(Attachment::DISK);
        $this->actAsSuperAdmin();
        $billId = $this->makeBill();

        $res = $this->post('/api/v1/attachments', [
            'entity_type' => 'supplier_bill',
            'entity_id'   => $billId,
            'file'        => UploadedFile::fake()->create('bill.pdf', 12, 'application/pdf'),
            'note'        => 'scanned copy',
        ]);

        $res->assertOk();
        $row = Attachment::first();
        $this->assertNotNull($row);
        $this->assertSame('bill.pdf', $row->original_name);
        $this->assertSame('supplier_bill', $row->entity_type);
        Storage::disk(Attachment::DISK)->assertExists($row->path);

        $list = $this->getJson('/api/v1/attachments?entity_type=supplier_bill&entity_id=' . $billId);
        $list->assertOk()->assertJsonPath('data.0.original_name', 'bill.pdf');

        $counts = $this->getJson('/api/v1/attachments/counts?entity_type=supplier_bill&ids=' . $billId);
        $counts->assertOk()->assertJsonPath('data.' . $billId, 1);
    }

    public function test_an_executable_is_rejected(): void
    {
        Storage::fake(Attachment::DISK);
        $this->actAsSuperAdmin();
        $billId = $this->makeBill();

        $this->post('/api/v1/attachments', [
            'entity_type' => 'supplier_bill',
            'entity_id'   => $billId,
            'file'        => UploadedFile::fake()->create('payload.exe', 8, 'application/x-msdownload'),
        ])->assertStatus(422);

        $this->assertSame(0, Attachment::count());
    }

    public function test_an_unknown_entity_type_is_refused(): void
    {
        Storage::fake(Attachment::DISK);
        $this->actAsSuperAdmin();

        $this->post('/api/v1/attachments', [
            'entity_type' => 'payroll_secrets',
            'entity_id'   => (string) Str::uuid(),
            'file'        => UploadedFile::fake()->create('bill.pdf', 4, 'application/pdf'),
        ])->assertStatus(403);
    }

    public function test_a_missing_parent_record_is_refused(): void
    {
        Storage::fake(Attachment::DISK);
        $this->actAsSuperAdmin();

        $this->post('/api/v1/attachments', [
            'entity_type' => 'supplier_bill',
            'entity_id'   => (string) Str::uuid(),
            'file'        => UploadedFile::fake()->create('bill.pdf', 4, 'application/pdf'),
        ])->assertStatus(422);
    }

    public function test_download_needs_authentication(): void
    {
        Storage::fake(Attachment::DISK);
        $this->actAsSuperAdmin();
        $billId = $this->makeBill();

        $this->post('/api/v1/attachments', [
            'entity_type' => 'supplier_bill',
            'entity_id'   => $billId,
            'file'        => UploadedFile::fake()->create('bill.pdf', 4, 'application/pdf'),
        ])->assertOk();

        $id = Attachment::first()->id;

        // A guest must not reach the file even with the row's id in hand.
        app('auth')->forgetGuards();
        $this->getJson('/api/v1/attachments/' . $id . '/download')->assertStatus(401);
    }

    public function test_delete_removes_the_row_and_the_file(): void
    {
        Storage::fake(Attachment::DISK);
        $this->actAsSuperAdmin();
        $billId = $this->makeBill();

        $this->post('/api/v1/attachments', [
            'entity_type' => 'supplier_bill',
            'entity_id'   => $billId,
            'file'        => UploadedFile::fake()->create('bill.pdf', 4, 'application/pdf'),
        ])->assertOk();

        $row  = Attachment::first();
        $path = $row->path;

        $this->deleteJson('/api/v1/attachments/' . $row->id)->assertOk();

        Storage::disk(Attachment::DISK)->assertMissing($path);
        $this->assertSame(0, Attachment::count());
    }
}
