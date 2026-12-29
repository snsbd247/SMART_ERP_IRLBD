<?php

namespace App\Http\Controllers\Production;

use App\Http\Controllers\BaseController;
use App\Models\ProdMachine;
use Illuminate\Http\Request;

class MachineController extends BaseController
{
    public function index(Request $request)
    {
        $q = ProdMachine::with(['section', 'branch']);
        if ($request->search) {
            $q->where(fn ($w) => $w->where('name', 'like', "%{$request->search}%")
                ->orWhere('code', 'like', "%{$request->search}%"));
        }
        foreach (['machine_class', 'machine_type', 'section_id', 'status'] as $f) {
            if ($request->filled($f)) {
                $q->where($f, $request->$f);
            }
        }

        return $this->success($q->orderBy('code')->get());
    }

    public function show($id)
    {
        return $this->success(ProdMachine::with(['section', 'moulds'])->findOrFail($id));
    }

    private function rules($id = null): array
    {
        $unique = $id ? "unique:prod_machines,code,{$id}" : 'unique:prod_machines,code';

        return [
            'code' => ($id ? 'sometimes|' : 'required|')."string|max:30|{$unique}",
            'name' => ($id ? 'sometimes|' : 'required|').'string|max:150',
            'machine_class' => ($id ? 'sometimes|' : 'required|').'in:moulding,printing',
            'machine_type' => ($id ? 'sometimes|' : 'required|').'in:ebm,ibm,injection,printing',
            'section_id' => 'nullable|uuid|exists:prod_sections,id',
            'branch_id' => 'nullable|uuid|exists:branches,id',
            'status' => 'nullable|in:running,stopped,maintenance',
            'notes' => 'nullable|string',
        ];
    }

    public function store(Request $request)
    {
        $data = $request->validate($this->rules());
        if ($data['machine_class'] === 'printing' && $data['machine_type'] !== 'printing') {
            return $this->error('A printing machine must have machine_type "printing".', 422);
        }
        if ($data['machine_class'] === 'moulding' && $data['machine_type'] === 'printing') {
            return $this->error('A moulding machine must be EBM, IBM or Injection.', 422);
        }

        return $this->created(ProdMachine::create($data), 'Machine created');
    }

    public function update(Request $request, $id)
    {
        $machine = ProdMachine::findOrFail($id);
        $machine->update($request->validate($this->rules($id)));

        return $this->success($machine->fresh('section'), 'Machine updated');
    }

    public function destroy($id)
    {
        $machine = ProdMachine::findOrFail($id);
        if (\App\Models\ProdEntryLine::where('machine_id', $id)->exists()) {
            return $this->error('This machine already has production entries; deactivate it instead.', 422);
        }
        $machine->delete();

        return $this->success(null, 'Machine deleted');
    }
}
