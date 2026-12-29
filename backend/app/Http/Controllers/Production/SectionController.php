<?php

namespace App\Http\Controllers\Production;

use App\Http\Controllers\BaseController;
use App\Models\ProdSection;
use Illuminate\Http\Request;

class SectionController extends BaseController
{
    public function index(Request $request)
    {
        $q = ProdSection::with('branch')->withCount('machines');
        if ($request->search) {
            $q->where(fn ($w) => $w->where('name', 'like', "%{$request->search}%")
                ->orWhere('code', 'like', "%{$request->search}%"));
        }
        if ($request->filled('is_active')) {
            $q->where('is_active', filter_var($request->is_active, FILTER_VALIDATE_BOOLEAN));
        }

        return $this->success($q->orderBy('name')->get());
    }

    public function show($id)
    {
        return $this->success(ProdSection::with(['machines', 'incharges.shift', 'incharges.user'])->findOrFail($id));
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'code' => 'required|string|max:30|unique:prod_sections,code',
            'name' => 'required|string|max:150',
            'branch_id' => 'nullable|uuid|exists:branches,id',
            'is_active' => 'boolean',
            'notes' => 'nullable|string',
        ]);

        return $this->created(ProdSection::create($data), 'Section created');
    }

    public function update(Request $request, $id)
    {
        $section = ProdSection::findOrFail($id);
        $data = $request->validate([
            'code' => "sometimes|string|max:30|unique:prod_sections,code,{$id}",
            'name' => 'sometimes|string|max:150',
            'branch_id' => 'nullable|uuid|exists:branches,id',
            'is_active' => 'boolean',
            'notes' => 'nullable|string',
        ]);
        $section->update($data);

        return $this->success($section->fresh(), 'Section updated');
    }

    public function destroy($id)
    {
        $section = ProdSection::withCount('machines')->findOrFail($id);
        if ($section->machines_count > 0) {
            return $this->error('This section still has machines; move them first.', 422);
        }
        $section->delete();

        return $this->success(null, 'Section deleted');
    }
}
