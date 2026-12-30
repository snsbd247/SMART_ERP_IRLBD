<?php

namespace App\Http\Controllers\Office;

use App\Http\Controllers\BaseController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Notice board and office notes. A circular is published once and every reader
 * leaves a read receipt against it, so the wall-pinned paper notice and the
 * signature sheet beside it are no longer needed. Office notes are the internal
 * memos that used to travel desk to desk for a signature; they are signed off
 * from the approvals inbox.
 */
class NoticeController extends BaseController
{
    /** The notices a signed-in person should currently see on the board. */
    public function board(Request $request)
    {
        $user = $request->user();
        $today = now()->format('Y-m-d');

        $rows = DB::table('notices')
            ->whereNull('deleted_at')
            ->where('status', 'published')
            ->where(fn ($q) => $q->whereNull('publish_from')->orWhere('publish_from', '<=', $today))
            ->where(fn ($q) => $q->whereNull('publish_until')->orWhere('publish_until', '>=', $today))
            ->orderByDesc('is_pinned')
            ->orderByDesc('notice_date')
            ->limit((int) ($request->query('limit') ?: 100))
            ->get();

        $acked = $user
            ? DB::table('notice_acknowledgements')->where('user_id', $user->id)->pluck('notice_id')->all()
            : [];

        $items = $rows->map(function ($row) use ($acked) {
            $row->acknowledged = in_array($row->id, $acked, true);

            return $row;
        });

        return $this->success([
            'items' => $items,
            'pending_ack' => $items->filter(fn ($r) => $r->ack_required && !$r->acknowledged)->count(),
        ]);
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'notice_date' => ['nullable', 'date'],
            'title' => ['required', 'string', 'max:250'],
            'body' => ['nullable', 'string'],
            'category' => ['nullable', 'string', 'max:50'],
            'priority' => ['nullable', 'in:normal,high,urgent'],
            'audience' => ['nullable', 'in:all,department,branch'],
            'department' => ['nullable', 'string', 'max:150'],
            'publish_from' => ['nullable', 'date'],
            'publish_until' => ['nullable', 'date', 'after_or_equal:publish_from'],
            'is_pinned' => ['nullable', 'boolean'],
            'ack_required' => ['nullable', 'boolean'],
            'attachment_url' => ['nullable', 'string', 'max:512'],
            'status' => ['nullable', 'in:draft,published,archived'],
            'branch_id' => ['nullable', 'string', 'max:36'],
        ]);

        $user = $request->user();
        $id = (string) Str::uuid();

        DB::table('notices')->insert([
            'id' => $id,
            'notice_no' => $this->nextNumber('notices', 'notice_no', 'NT'),
            'notice_date' => $data['notice_date'] ?? now()->format('Y-m-d'),
            'title' => $data['title'],
            'body' => $data['body'] ?? null,
            'category' => $data['category'] ?? 'general',
            'priority' => $data['priority'] ?? 'normal',
            'audience' => $data['audience'] ?? 'all',
            'department' => $data['department'] ?? null,
            'publish_from' => $data['publish_from'] ?? now()->format('Y-m-d'),
            'publish_until' => $data['publish_until'] ?? null,
            'is_pinned' => (bool) ($data['is_pinned'] ?? false),
            'ack_required' => (bool) ($data['ack_required'] ?? false),
            'attachment_url' => $data['attachment_url'] ?? null,
            'status' => $data['status'] ?? 'published',
            'branch_id' => $data['branch_id'] ?? null,
            'created_by' => $user?->id,
            'published_by_name' => $user?->name,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return $this->created($this->notice($id), 'Notice published.');
    }

    public function show(string $id)
    {
        $data = $this->notice($id);

        return $data['notice'] ? $this->success($data) : $this->error('Notice not found.', 404);
    }

    /** Change a notice's state: publish a draft, or take an old one off the board. */
    public function setStatus(Request $request, string $id)
    {
        $data = $request->validate(['status' => ['required', 'in:draft,published,archived']]);

        $row = DB::table('notices')->where('id', $id)->whereNull('deleted_at')->first();
        if (!$row) {
            return $this->error('Notice not found.', 404);
        }

        DB::table('notices')->where('id', $id)->update([
            'status' => $data['status'],
            'updated_at' => now(),
        ]);

        return $this->success($this->notice($id), 'Notice updated.');
    }

    /** A reader's read receipt. Signing twice does not add a second row. */
    public function acknowledge(Request $request, string $id)
    {
        $data = $request->validate(['remarks' => ['nullable', 'string', 'max:300']]);

        $row = DB::table('notices')->where('id', $id)->whereNull('deleted_at')->first();
        if (!$row) {
            return $this->error('Notice not found.', 404);
        }
        if ($row->status !== 'published') {
            return $this->error('This notice is not on the board.', 422);
        }

        $user = $request->user();
        $existing = DB::table('notice_acknowledgements')
            ->where('notice_id', $id)
            ->where('user_id', $user?->id)
            ->first();

        if ($existing) {
            return $this->success($this->notice($id), 'Already acknowledged.');
        }

        DB::table('notice_acknowledgements')->insert([
            'id' => (string) Str::uuid(),
            'notice_id' => $id,
            'user_id' => $user?->id,
            'employee_id' => $user?->employee_id,
            'person_name' => $user?->name,
            'acknowledged_at' => now(),
            'remarks' => $data['remarks'] ?? null,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return $this->success($this->notice($id), 'Thank you, your read receipt is recorded.');
    }

    // ---------------------------------------------------------------- notes

    public function storeNote(Request $request)
    {
        $data = $request->validate([
            'note_date' => ['nullable', 'date'],
            'subject' => ['required', 'string', 'max:250'],
            'body' => ['nullable', 'string'],
            'note_type' => ['nullable', 'in:note,memo,instruction,explanation'],
            'from_name' => ['nullable', 'string', 'max:150'],
            'to_name' => ['nullable', 'string', 'max:150'],
            'department' => ['nullable', 'string', 'max:150'],
            'reference_no' => ['nullable', 'string', 'max:100'],
            'attachment_url' => ['nullable', 'string', 'max:512'],
            'branch_id' => ['nullable', 'string', 'max:36'],
        ]);

        $user = $request->user();
        $id = (string) Str::uuid();

        DB::table('office_notes')->insert([
            'id' => $id,
            'note_no' => $this->nextNumber('office_notes', 'note_no', 'ON'),
            'note_date' => $data['note_date'] ?? now()->format('Y-m-d'),
            'subject' => $data['subject'],
            'body' => $data['body'] ?? null,
            'note_type' => $data['note_type'] ?? 'note',
            'from_name' => ($data['from_name'] ?? null) ?: $user?->name,
            'to_name' => $data['to_name'] ?? null,
            'department' => $data['department'] ?? null,
            'reference_no' => $data['reference_no'] ?? null,
            'attachment_url' => $data['attachment_url'] ?? null,
            'status' => 'pending',
            'branch_id' => $data['branch_id'] ?? null,
            'created_by' => $user?->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return $this->created(DB::table('office_notes')->where('id', $id)->first(), 'Office note sent for sign-off.');
    }

    public function showNote(string $id)
    {
        $row = DB::table('office_notes')->where('id', $id)->first();

        return $row ? $this->success($row) : $this->error('Office note not found.', 404);
    }

    public function approve(Request $request, string $id)
    {
        return $this->decideNote($request, $id, 'approved');
    }

    public function reject(Request $request, string $id)
    {
        return $this->decideNote($request, $id, 'rejected');
    }

    private function decideNote(Request $request, string $id, string $status)
    {
        $row = DB::table('office_notes')->where('id', $id)->whereNull('deleted_at')->first();
        if (!$row) {
            return $this->error('Office note not found.', 404);
        }
        if ($row->status !== 'pending') {
            return $this->error('This note is already ' . $row->status . '.', 422);
        }

        $user = $request->user();
        DB::table('office_notes')->where('id', $id)->update([
            'status' => $status,
            'decision_note' => $request->input('note') ?: null,
            'approved_by' => $status === 'approved' ? $user?->id : null,
            'approved_at' => $status === 'approved' ? now() : null,
            'updated_at' => now(),
        ]);

        return $this->success(
            DB::table('office_notes')->where('id', $id)->first(),
            $status === 'approved' ? 'Note approved.' : 'Note rejected.'
        );
    }

    private function notice(string $id): array
    {
        return [
            'notice' => DB::table('notices')->where('id', $id)->first(),
            'acknowledgements' => DB::table('notice_acknowledgements')
                ->where('notice_id', $id)
                ->orderBy('acknowledged_at')
                ->get(),
        ];
    }

    private function nextNumber(string $table, string $column, string $prefix): string
    {
        $like = $prefix . '-' . now()->format('Ymd') . '-';
        $last = DB::table($table)->where($column, 'like', $like . '%')->max($column);
        $next = $last ? ((int) substr($last, strlen($like))) + 1 : 1;

        return $like . str_pad((string) $next, 4, '0', STR_PAD_LEFT);
    }
}
