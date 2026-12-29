<?php

namespace App\Http\Controllers\Production;

use App\Http\Controllers\BaseController;
use App\Models\ProdShiftIncharge;
use Illuminate\Http\Request;

class InchargeController extends BaseController
{
    public function index(Request $request)
    {
        $q = ProdShiftIncharge::with(['section', 'shift', 'user']);
        foreach (['section_id', 'shift_id', 'user_id'] as $f) {
            if ($request->filled($f)) {
                $q->where($f, $request->$f);
            }
        }
        if ($request->filled('is_active')) {
            $q->where('is_active', filter_var($request->is_active, FILTER_VALIDATE_BOOLEAN));
        }

        return $this->success($q->orderByDesc('created_at')->get());
    }

    /** Sections the signed-in user is in charge of, for a given shift. */
    public function mine(Request $request)
    {
        $q = ProdShiftIncharge::with(['section', 'shift'])
            ->where('user_id', $request->user()->id)
            ->where('is_active', true);
        if ($request->filled('shift_id')) {
            $q->where('shift_id', $request->shift_id);
        }

        return $this->success($q->get());
    }

    /** Minimal user list for the in-charge picker (the generic /db bridge denies `users`). */
    public function users()
    {
        return $this->success(
            \App\Models\User::query()
                ->where('status', 'active')
                ->orderBy('name')
                ->get(['id', 'name', 'username'])
        );
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'section_id' => 'required|uuid|exists:prod_sections,id',
            'shift_id' => 'required|uuid|exists:prod_shifts,id',
            'user_id' => 'required|uuid|exists:users,id',
            'effective_from' => 'nullable|date',
            'effective_to' => 'nullable|date|after_or_equal:effective_from',
            'is_active' => 'boolean',
        ]);

        return $this->created(
            ProdShiftIncharge::create($data)->load(['section', 'shift', 'user']),
            'In-charge assigned'
        );
    }

    public function update(Request $request, $id)
    {
        $row = ProdShiftIncharge::findOrFail($id);
        $row->update($request->validate([
            'section_id' => 'sometimes|uuid|exists:prod_sections,id',
            'shift_id' => 'sometimes|uuid|exists:prod_shifts,id',
            'user_id' => 'sometimes|uuid|exists:users,id',
            'effective_from' => 'nullable|date',
            'effective_to' => 'nullable|date|after_or_equal:effective_from',
            'is_active' => 'boolean',
        ]));

        return $this->success($row->fresh(['section', 'shift', 'user']), 'In-charge updated');
    }

    public function destroy($id)
    {
        ProdShiftIncharge::findOrFail($id)->delete();

        return $this->success(null, 'In-charge removed');
    }
}
