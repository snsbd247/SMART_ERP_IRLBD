<?php

namespace App\Http\Controllers\Production;

use App\Http\Controllers\BaseController;
use App\Models\ProdEntry;
use App\Models\ProdShiftIncharge;
use App\Services\ProductionService;
use Illuminate\Http\Request;

class EntryController extends BaseController
{
    public function __construct(private ProductionService $service)
    {
    }

    public function index(Request $request)
    {
        $q = ProdEntry::with(['shift', 'section', 'creator', 'lines.machine', 'lines.mould', 'lines.outputItem']);
        foreach (['section_id', 'shift_id', 'status', 'stage_type'] as $f) {
            if ($request->filled($f)) {
                $q->where($f, $request->$f);
            }
        }
        if ($request->filled('date_from')) {
            $q->whereDate('entry_date', '>=', $request->date_from);
        }
        if ($request->filled('date_to')) {
            $q->whereDate('entry_date', '<=', $request->date_to);
        }
        if ($request->filled('entry_no')) {
            $q->where('entry_no', 'like', "%{$request->entry_no}%");
        }

        return $this->success($q->orderByDesc('entry_date')->orderByDesc('created_at')
            ->paginate($request->per_page ?? 50));
    }

    public function show($id)
    {
        return $this->success(
            ProdEntry::with([
                'shift', 'section', 'creator', 'approver',
                'lines.machine', 'lines.mould.customer', 'lines.outputItem', 'lines.inputItem', 'lines.stage',
            ])->findOrFail($id)
        );
    }

    private function rules(bool $creating): array
    {
        $r = $creating ? 'required|' : 'sometimes|';

        return [
            'entry_date' => $r.'date',
            'shift_id' => $r.'uuid|exists:prod_shifts,id',
            'section_id' => $r.'uuid|exists:prod_sections,id',
            'stage_type' => $r.'in:moulding,printing',
            'branch_id' => 'nullable|uuid|exists:branches,id',
            'notes' => 'nullable|string',
            'lines' => $r.'array|min:1',
            'lines.*.machine_id' => 'required|uuid|exists:prod_machines,id',
            'lines.*.mould_id' => 'nullable|uuid|exists:prod_moulds,id',
            'lines.*.route_id' => 'nullable|uuid|exists:prod_routes,id',
            'lines.*.route_stage_id' => 'nullable|uuid|exists:prod_route_stages,id',
            'lines.*.input_item_id' => 'nullable|uuid|exists:item_master,id',
            'lines.*.output_item_id' => 'nullable|uuid|exists:item_master,id',
            'lines.*.quantity_good' => 'required|numeric|min:0',
            'lines.*.quantity_reject' => 'nullable|numeric|min:0',
            'lines.*.running_minutes' => 'nullable|numeric|min:0',
            'lines.*.downtime_minutes' => 'nullable|numeric|min:0',
            'lines.*.remarks' => 'nullable|string',
        ];
    }

    public function store(Request $request)
    {
        $data = $request->validate($this->rules(true));

        if ($err = $this->sectionGuard($request, $data['section_id'], $data['shift_id'])) {
            return $this->error($err, 403);
        }

        try {
            return $this->created(
                $this->service->createEntry($data, $request->user()?->id),
                'Production entry saved'
            );
        } catch (\RuntimeException $e) {
            return $this->error($e->getMessage(), 422);
        }
    }

    public function update(Request $request, $id)
    {
        $entry = ProdEntry::findOrFail($id);
        $data = $request->validate($this->rules(false));

        try {
            return $this->success($this->service->updateEntry($entry, $data), 'Production entry updated');
        } catch (\RuntimeException $e) {
            return $this->error($e->getMessage(), 422);
        }
    }

    public function approve(Request $request, $id)
    {
        try {
            return $this->success(
                $this->service->approveEntry(ProdEntry::findOrFail($id), $request->user()?->id),
                'Production entry approved'
            );
        } catch (\RuntimeException $e) {
            return $this->error($e->getMessage(), 422);
        }
    }

    public function cancel($id)
    {
        try {
            return $this->success($this->service->cancelEntry(ProdEntry::findOrFail($id)), 'Production entry cancelled');
        } catch (\RuntimeException $e) {
            return $this->error($e->getMessage(), 422);
        }
    }

    public function destroy($id)
    {
        $entry = ProdEntry::findOrFail($id);
        if ($entry->status === 'approved') {
            return $this->error('An approved entry cannot be deleted; cancel it instead.', 422);
        }
        $entry->lines()->delete();
        $entry->delete();

        return $this->success(null, 'Production entry deleted');
    }

    /**
     * An in-charge may only file for a section/shift they are assigned to.
     * Users holding manufacturing.approve (supervisors) are not restricted.
     */
    private function sectionGuard(Request $request, string $sectionId, string $shiftId): ?string
    {
        $user = $request->user();
        if (! $user || $user->isSuperAdmin() || $user->hasPermission('manufacturing.approve')) {
            return null;
        }

        $assigned = ProdShiftIncharge::where('user_id', $user->id)
            ->where('is_active', true)
            ->where('section_id', $sectionId)
            ->where('shift_id', $shiftId)
            ->exists();

        // No assignment anywhere at all: treat the user as unrestricted (setup not done yet).
        if (! $assigned && ProdShiftIncharge::where('user_id', $user->id)->where('is_active', true)->exists()) {
            return 'You are not the in-charge of this section for this shift.';
        }

        return null;
    }
}
