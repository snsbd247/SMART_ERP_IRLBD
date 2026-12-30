<?php

namespace App\Http\Controllers\Maintenance;

use App\Http\Controllers\BaseController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Maintenance and breakdown log. A breakdown is reported, the technician
 * starts and finishes the job with its downtime, root cause and the spares
 * used, and the engineering head closes it from the approvals inbox.
 */
class MaintenanceLogController extends BaseController
{
    public function store(Request $request)
    {
        $data = $request->validate([
            'log_date' => ['required', 'date'],
            'log_type' => ['required', 'string', 'in:breakdown,preventive,repair,calibration'],
            'asset_id' => ['nullable', 'string', 'max:36'],
            'machine_id' => ['nullable', 'string', 'max:36'],
            'schedule_id' => ['nullable', 'string', 'max:36'],
            'machine_name' => ['nullable', 'string', 'max:200'],
            'department' => ['nullable', 'string', 'max:150'],
            'reported_by_name' => ['nullable', 'string', 'max:150'],
            'problem' => ['required', 'string', 'max:500'],
            'technician_name' => ['nullable', 'string', 'max:150'],
            'branch_id' => ['nullable', 'string', 'max:36'],
            'remarks' => ['nullable', 'string', 'max:500'],
        ]);

        $user = $request->user();
        $id = (string) Str::uuid();

        DB::table('maintenance_logs')->insert([
            'id' => $id,
            'log_no' => $this->nextNumber('maintenance_logs', 'log_no', 'MT'),
            'log_date' => $data['log_date'],
            'log_type' => $data['log_type'],
            'asset_id' => $data['asset_id'] ?? null,
            'machine_id' => $data['machine_id'] ?? null,
            'schedule_id' => $data['schedule_id'] ?? null,
            'machine_name' => $data['machine_name'] ?? null,
            'department' => $data['department'] ?? null,
            'reported_by_name' => ($data['reported_by_name'] ?? null) ?: ($user?->name ?? null),
            'reported_at' => now(),
            'problem' => $data['problem'],
            'technician_name' => $data['technician_name'] ?? null,
            'status' => 'open',
            'branch_id' => $data['branch_id'] ?? null,
            'created_by' => $user?->id,
            'remarks' => $data['remarks'] ?? null,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return $this->created($this->log($id), 'Breakdown reported.');
    }

    public function show(string $id)
    {
        $data = $this->log($id);

        return $data['log'] ? $this->success($data) : $this->error('Maintenance log not found.', 404);
    }

    /** The technician picks the job up. */
    public function start(Request $request, string $id)
    {
        $row = DB::table('maintenance_logs')->where('id', $id)->first();
        if (!$row) {
            return $this->error('Maintenance log not found.', 404);
        }
        if ($row->status !== 'open') {
            return $this->error('Only an open job can be started.', 422);
        }

        DB::table('maintenance_logs')->where('id', $id)->update([
            'status' => 'in_progress',
            'started_at' => $request->input('started_at') ?: now(),
            'technician_name' => $request->input('technician_name') ?: ($row->technician_name ?: $request->user()?->name),
            'updated_at' => now(),
        ]);

        return $this->success($this->log($id), 'Job started.');
    }

    /**
     * The job is finished: downtime, root cause, the action taken and the
     * spares consumed are recorded and the log waits for sign-off.
     */
    public function complete(Request $request, string $id)
    {
        $data = $request->validate([
            'completed_at' => ['nullable', 'date'],
            'root_cause' => ['nullable', 'string', 'max:500'],
            'action_taken' => ['required', 'string', 'max:1000'],
            'preventive_measure' => ['nullable', 'string', 'max:500'],
            'downtime_minutes' => ['nullable', 'integer', 'min:0'],
            'labour_cost' => ['nullable', 'numeric', 'min:0'],
            'technician_name' => ['nullable', 'string', 'max:150'],
            'parts' => ['array'],
            'parts.*.item_id' => ['nullable', 'string', 'max:36'],
            'parts.*.description' => ['nullable', 'string', 'max:300'],
            'parts.*.uom' => ['nullable', 'string', 'max:30'],
            'parts.*.qty' => ['required_with:parts', 'numeric', 'min:0'],
            'parts.*.unit_cost' => ['nullable', 'numeric', 'min:0'],
            'parts.*.requisition_no' => ['nullable', 'string', 'max:50'],
        ]);

        $row = DB::table('maintenance_logs')->where('id', $id)->first();
        if (!$row) {
            return $this->error('Maintenance log not found.', 404);
        }
        if (!in_array($row->status, ['open', 'in_progress'], true)) {
            return $this->error('This job is already ' . $row->status . '.', 422);
        }

        $completedAt = $data['completed_at'] ?? now();
        $startedAt = $row->started_at;
        $downtime = $data['downtime_minutes'] ?? null;
        if ($downtime === null && $startedAt) {
            $downtime = max(0, (int) round((strtotime((string) $completedAt) - strtotime((string) $startedAt)) / 60));
        }

        DB::transaction(function () use ($id, $data, $completedAt, $downtime, $row, $request) {
            $partsCost = 0.0;
            DB::table('maintenance_parts')->where('log_id', $id)->delete();

            foreach ($data['parts'] ?? [] as $part) {
                $qty = (float) $part['qty'];
                $cost = (float) ($part['unit_cost'] ?? 0);
                $partsCost += $qty * $cost;

                DB::table('maintenance_parts')->insert([
                    'id' => (string) Str::uuid(),
                    'log_id' => $id,
                    'item_id' => $part['item_id'] ?? null,
                    'description' => $part['description'] ?? null,
                    'uom' => $part['uom'] ?? null,
                    'qty' => $qty,
                    'unit_cost' => $cost,
                    'requisition_no' => $part['requisition_no'] ?? null,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }

            DB::table('maintenance_logs')->where('id', $id)->update([
                'status' => 'completed',
                'started_at' => $row->started_at ?: $completedAt,
                'completed_at' => $completedAt,
                'downtime_minutes' => $downtime,
                'root_cause' => $data['root_cause'] ?? null,
                'action_taken' => $data['action_taken'],
                'preventive_measure' => $data['preventive_measure'] ?? null,
                'parts_cost' => round($partsCost, 2),
                'labour_cost' => $data['labour_cost'] ?? 0,
                'technician_name' => ($data['technician_name'] ?? null) ?: ($row->technician_name ?: $request->user()?->name),
                'updated_at' => now(),
            ]);

            // A preventive job moves its schedule on to the next due date.
            if ($row->schedule_id) {
                $schedule = DB::table('maintenance_schedules')->where('id', $row->schedule_id)->first();
                if ($schedule && $schedule->frequency_type === 'days') {
                    $done = date('Y-m-d', strtotime((string) $completedAt));
                    DB::table('maintenance_schedules')->where('id', $schedule->id)->update([
                        'last_done_date' => $done,
                        'next_due_date' => date('Y-m-d', strtotime($done . ' +' . max(1, (int) $schedule->frequency_value) . ' days')),
                        'updated_at' => now(),
                    ]);
                }
            }
        });

        return $this->success($this->log($id), 'Job completed and sent for sign-off.');
    }

    public function approve(Request $request, string $id)
    {
        return $this->decide($request, $id, 'closed');
    }

    public function reject(Request $request, string $id)
    {
        return $this->decide($request, $id, 'in_progress');
    }

    private function decide(Request $request, string $id, string $status)
    {
        $row = DB::table('maintenance_logs')->where('id', $id)->first();
        if (!$row) {
            return $this->error('Maintenance log not found.', 404);
        }
        if ($row->status !== 'completed') {
            return $this->error('Only a completed job can be signed off; this one is ' . $row->status . '.', 422);
        }

        $user = $request->user();
        DB::table('maintenance_logs')->where('id', $id)->update([
            'status' => $status,
            'approved_by' => $status === 'closed' ? $user?->id : null,
            'approved_at' => $status === 'closed' ? now() : null,
            'remarks' => $request->input('note') ?: $row->remarks,
            'updated_at' => now(),
        ]);

        return $this->success($this->log($id), $status === 'closed' ? 'Job signed off and closed.' : 'Sent back to the technician.');
    }

    /** The preventive jobs that are due, so nothing is missed. */
    public function dueSchedules(Request $request)
    {
        $on = $request->query('as_of') ?: now()->toDateString();

        $rows = DB::table('maintenance_schedules')
            ->where('is_active', true)
            ->whereNull('deleted_at')
            ->whereNotNull('next_due_date')
            ->whereDate('next_due_date', '<=', $on)
            ->orderBy('next_due_date')
            ->get();

        return $this->success($rows);
    }

    private function log(string $id): array
    {
        return [
            'log' => DB::table('maintenance_logs')->where('id', $id)->first(),
            'parts' => DB::table('maintenance_parts')->where('log_id', $id)->orderBy('created_at')->get(),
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
