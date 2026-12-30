<?php

namespace App\Http\Controllers;

use App\Models\Attachment;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * Attach a scanned or uploaded document to any record the whitelist below
 * allows — a supplier bill's original invoice, a bank advice, a customer PO.
 *
 * Routes:
 *   GET    /api/v1/attachments?entity_type=&entity_id=   list one record's files
 *   GET    /api/v1/attachments/counts?entity_type=&ids=  how many files per record
 *   POST   /api/v1/attachments                           multipart: file, entity_type, entity_id, note
 *   GET    /api/v1/attachments/{id}/download             stream the file
 *   DELETE /api/v1/attachments/{id}                      remove file and row
 *
 * Security
 * --------
 * These documents carry supplier prices, bank details and customer terms, so
 * unlike the logo and photo buckets they are NOT written under
 * storage/app/public and are never reachable by URL. They live on the private
 * disk and are only served by the download route, which re-checks the
 * permission of the module the record belongs to.
 *
 * The stored extension comes from the detected file content, never from the
 * client's file name, and the stored name is a UUID — so nothing a user types
 * reaches the filesystem.
 */
class AttachmentController extends BaseController
{
    /** 20 MB — a scanned multi-page bill at 300dpi fits comfortably. */
    private const MAX_KB = 20480;

    /**
     * Which records may carry attachments.
     *
     *   table → where the entity_id must exist
     *   view  → permission needed to list and download
     *   write → permission needed to upload and delete
     */
    private const ENTITIES = [
        // Purchase
        'purchase_requisition' => ['table' => 'purchase_requisitions', 'view' => 'purchase.view', 'write' => 'purchase.edit', 'label' => 'Purchase Requisition'],
        'purchase_order'       => ['table' => 'purchase_orders_v2',    'view' => 'purchase.view', 'write' => 'purchase.edit', 'label' => 'Purchase Order'],
        'grn'                  => ['table' => 'grns_v2',               'view' => 'purchase.view', 'write' => 'purchase.edit', 'label' => 'Goods Receipt'],
        'supplier_bill'        => ['table' => 'supplier_bills_v2',     'view' => 'purchase.view', 'write' => 'purchase.edit', 'label' => 'Supplier Bill'],
        'supplier_payment'     => ['table' => 'supplier_payments_v2',  'view' => 'purchase.view', 'write' => 'purchase.edit', 'label' => 'Supplier Payment'],
        'purchase_return'      => ['table' => 'purchase_returns_v2',   'view' => 'purchase.view', 'write' => 'purchase.edit', 'label' => 'Purchase Return'],
        'supplier'             => ['table' => 'suppliers',             'view' => 'suppliers.view', 'write' => 'suppliers.edit', 'label' => 'Supplier'],

        // Accounts and bank
        'voucher'              => ['table' => 'acc_vouchers',          'view' => 'accounts.view', 'write' => 'accounts.edit', 'label' => 'Voucher'],
        'money_receipt'        => ['table' => 'money_receipts',        'view' => 'receipt.view', 'write' => 'receipt.edit', 'label' => 'Money Receipt'],

        // Sales and VAT
        'sales_invoice'        => ['table' => 'sales_invoices',        'view' => 'sales.view', 'write' => 'sales.edit', 'label' => 'Sales Invoice'],
        'sales_invoice_v2'     => ['table' => 'sales_invoices_v2',     'view' => 'sales.view', 'write' => 'sales.edit', 'label' => 'Invoice'],
        'vat_challan'          => ['table' => 'vat_challans',          'view' => 'sales.view', 'write' => 'sales.edit', 'label' => 'VAT Challan'],
        'delivery_challan'     => ['table' => 'delivery_challans',     'view' => 'sales.view', 'write' => 'sales.edit', 'label' => 'Delivery Challan'],
        'customer'             => ['table' => 'customers',             'view' => 'customers.view', 'write' => 'customers.edit', 'label' => 'Customer'],

        // Inventory and production
        'item'                 => ['table' => 'item_master',           'view' => 'inventory.view', 'write' => 'inventory.edit', 'label' => 'Item'],
        'prod_entry'           => ['table' => 'prod_entries',          'view' => 'manufacturing.view', 'write' => 'manufacturing.edit', 'label' => 'Production Entry'],
        'prod_receipt'         => ['table' => 'prod_receipts',         'view' => 'manufacturing.view', 'write' => 'manufacturing.edit', 'label' => 'Production Receipt'],

        // HR
        'employee'             => ['table' => 'employees',             'view' => 'employees.view', 'write' => 'employees.edit', 'label' => 'Employee'],
    ];

    /** Detected MIME type => the extension the file is stored with. */
    private const ALLOWED_TYPES = [
        'application/pdf' => 'pdf',
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/webp' => 'webp',
        'image/gif' => 'gif',
        'image/tiff' => 'tif',
        'text/plain' => 'txt',
        'text/csv' => 'csv',
        'application/csv' => 'csv',
        'application/msword' => 'doc',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document' => 'docx',
        'application/vnd.ms-excel' => 'xls',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' => 'xlsx',
    ];

    /** What the frontend may offer in the file picker. */
    public function entityTypes()
    {
        $out = [];
        foreach (self::ENTITIES as $key => $cfg) {
            $out[] = ['key' => $key, 'label' => $cfg['label']];
        }
        return $this->success($out);
    }

    public function index(Request $request)
    {
        $request->validate([
            'entity_type' => 'required|string|max:64',
            'entity_id' => 'required|uuid',
        ]);
        $cfg = $this->assertEntity($request, (string) $request->query('entity_type'), 'view');

        $rows = Attachment::with('uploader:id,name')
            ->where('entity_type', $request->query('entity_type'))
            ->where('entity_id', $request->query('entity_id'))
            ->orderByDesc('created_at')
            ->get()
            ->map(fn (Attachment $a) => $this->present($a));

        return $this->success($rows, $cfg['label'] . ' attachments');
    }

    /**
     * How many attachments each of the given records has, so a list page can
     * show a paperclip without asking once per row.
     */
    public function counts(Request $request)
    {
        $request->validate([
            'entity_type' => 'required|string|max:64',
            'ids' => 'required|string|max:8000',
        ]);
        $this->assertEntity($request, (string) $request->query('entity_type'), 'view');

        $ids = array_values(array_filter(
            array_map('trim', explode(',', (string) $request->query('ids'))),
            fn ($id) => Str::isUuid($id)
        ));
        if (!$ids) {
            return $this->success([]);
        }

        $counts = Attachment::where('entity_type', $request->query('entity_type'))
            ->whereIn('entity_id', array_slice($ids, 0, 500))
            ->groupBy('entity_id')
            ->selectRaw('entity_id, COUNT(*) as total')
            ->pluck('total', 'entity_id');

        return $this->success($counts);
    }

    public function store(Request $request)
    {
        $request->validate([
            'file' => 'required|file|max:' . self::MAX_KB,
            'entity_type' => 'required|string|max:64',
            'entity_id' => 'required|uuid',
            'note' => 'nullable|string|max:500',
        ]);

        $type = (string) $request->input('entity_type');
        $cfg = $this->assertEntity($request, $type, 'write');
        $entityId = (string) $request->input('entity_id');
        $this->assertEntityExists($cfg['table'], $entityId);

        $file = $request->file('file');
        $mime = strtolower((string) $file->getMimeType());
        $ext = self::ALLOWED_TYPES[$mime] ?? null;
        if ($ext === null) {
            return $this->error(
                'This file type cannot be attached. Allowed: PDF, image, Word, Excel, CSV or text.',
                422,
                ['file' => ["Unsupported file type: {$mime}"]]
            );
        }

        // UUID name under a dated folder: nothing the user typed reaches the disk,
        // and one folder never grows without bound.
        $name = (string) Str::uuid() . '.' . $ext;
        $folder = 'attachments/' . $type . '/' . now()->format('Y/m');
        $stored = $file->storeAs($folder, $name, Attachment::DISK);

        $attachment = Attachment::create([
            'branch_id' => $this->entityBranch($cfg['table'], $entityId) ?? $request->user()?->branch_id,
            'entity_type' => $type,
            'entity_id' => $entityId,
            'path' => $stored,
            'original_name' => mb_substr($file->getClientOriginalName(), 0, 255),
            'mime' => $mime,
            'size_bytes' => $file->getSize(),
            'sha256' => hash_file('sha256', $file->getRealPath()) ?: null,
            'note' => $request->input('note'),
            'uploaded_by' => $request->user()?->id,
        ]);

        return $this->success($this->present($attachment->load('uploader:id,name')), 'File attached');
    }

    public function download(Request $request, string $id)
    {
        $attachment = Attachment::findOrFail($id);
        $this->assertEntity($request, $attachment->entity_type, 'view');

        if (!Storage::disk(Attachment::DISK)->exists($attachment->path)) {
            return $this->error('The file is no longer on the server.', 404);
        }

        // A PDF or image opens in the browser; anything else downloads.
        $inline = $attachment->mime === 'application/pdf' || str_starts_with($attachment->mime, 'image/');

        return Storage::disk(Attachment::DISK)->response(
            $attachment->path,
            $attachment->original_name,
            ['Content-Type' => $attachment->mime],
            $inline ? 'inline' : 'attachment'
        );
    }

    public function destroy(Request $request, string $id)
    {
        $attachment = Attachment::findOrFail($id);
        $this->assertEntity($request, $attachment->entity_type, 'write');

        $attachment->deleteFile();
        $attachment->delete();

        return $this->success(['deleted' => true], 'Attachment removed');
    }

    /* ── helpers ─────────────────────────────────────────────────────── */

    /** @return array{table:string,view:string,write:string,label:string} */
    private function assertEntity(Request $request, string $type, string $action): array
    {
        $cfg = self::ENTITIES[$type] ?? null;
        if ($cfg === null) {
            abort(403, "Files cannot be attached to '{$type}'.");
        }

        $user = $request->user();
        if ($user && !$user->isSuperAdmin() && !$user->hasPermission($cfg[$action])) {
            abort(403, 'You do not have permission for this record.');
        }

        return $cfg;
    }

    private function assertEntityExists(string $table, string $id): void
    {
        if (!DB::table($table)->where('id', $id)->exists()) {
            abort(422, 'The record this file belongs to was not found.');
        }
    }

    /** Keep the attachment in the same branch as the record it hangs on. */
    private function entityBranch(string $table, string $id): ?string
    {
        if (!Schema::hasColumn($table, 'branch_id')) {
            return null;
        }
        $value = DB::table($table)->where('id', $id)->value('branch_id');
        return $value ? (string) $value : null;
    }

    private function present(Attachment $a): array
    {
        return [
            'id' => $a->id,
            'entity_type' => $a->entity_type,
            'entity_id' => $a->entity_id,
            'original_name' => $a->original_name,
            'mime' => $a->mime,
            'size_bytes' => $a->size_bytes,
            'is_image' => $a->is_image,
            'note' => $a->note,
            'uploaded_by' => $a->uploaded_by,
            'uploaded_by_name' => $a->uploader?->name,
            'created_at' => $a->created_at?->toIso8601String(),
        ];
    }
}
