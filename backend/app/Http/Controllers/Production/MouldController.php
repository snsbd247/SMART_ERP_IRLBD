<?php

namespace App\Http\Controllers\Production;

use App\Http\Controllers\BaseController;
use App\Models\ProdMould;
use Illuminate\Http\Request;

class MouldController extends BaseController
{
    public function index(Request $request)
    {
        $q = ProdMould::with(['customer', 'product', 'machines']);
        if ($request->search) {
            $q->where(fn ($w) => $w->where('name', 'like', "%{$request->search}%")
                ->orWhere('code', 'like', "%{$request->search}%"));
        }
        foreach (['ownership', 'customer_id', 'status'] as $f) {
            if ($request->filled($f)) {
                $q->where($f, $request->$f);
            }
        }
        if ($request->filled('machine_id')) {
            $q->whereHas('machines', fn ($m) => $m->where('prod_machines.id', $request->machine_id));
        }

        return $this->success($q->orderBy('code')->get());
    }

    public function show($id)
    {
        return $this->success(ProdMould::with(['customer', 'product', 'machines'])->findOrFail($id));
    }

    private function rules($id = null): array
    {
        $unique = $id ? "unique:prod_moulds,code,{$id}" : 'unique:prod_moulds,code';

        return [
            'code' => ($id ? 'sometimes|' : 'required|')."string|max:30|{$unique}",
            'name' => ($id ? 'sometimes|' : 'required|').'string|max:150',
            'ownership' => ($id ? 'sometimes|' : 'required|').'in:own,customer',
            'customer_id' => 'nullable|uuid|exists:customers,id',
            'cavity_count' => ($id ? 'sometimes|' : 'required|').'integer|min:1|max:200',
            'product_id' => 'nullable|uuid|exists:item_master,id',
            'status' => 'nullable|in:running,stopped,maintenance',
            'notes' => 'nullable|string',
            'machine_ids' => 'nullable|array',
            'machine_ids.*' => 'uuid|exists:prod_machines,id',
        ];
    }

    public function store(Request $request)
    {
        $data = $request->validate($this->rules());
        if ($data['ownership'] === 'customer' && empty($data['customer_id'])) {
            return $this->error('A customer-owned mould must name the customer.', 422);
        }
        if ($data['ownership'] === 'own') {
            $data['customer_id'] = null;
        }

        $mould = ProdMould::create($data);
        $mould->machines()->sync($request->machine_ids ?? []);

        return $this->created($mould->load(['customer', 'machines']), 'Mould created');
    }

    public function update(Request $request, $id)
    {
        $mould = ProdMould::findOrFail($id);
        $data = $request->validate($this->rules($id));
        if (($data['ownership'] ?? $mould->ownership) === 'customer'
            && empty($data['customer_id'] ?? $mould->customer_id)) {
            return $this->error('A customer-owned mould must name the customer.', 422);
        }
        if (($data['ownership'] ?? $mould->ownership) === 'own') {
            $data['customer_id'] = null;
        }
        $mould->update($data);
        if ($request->has('machine_ids')) {
            $mould->machines()->sync($request->machine_ids ?? []);
        }

        return $this->success($mould->fresh(['customer', 'machines']), 'Mould updated');
    }

    public function destroy($id)
    {
        if (\App\Models\ProdEntryLine::where('mould_id', $id)->exists()) {
            return $this->error('This mould already has production entries; deactivate it instead.', 422);
        }
        $mould = ProdMould::findOrFail($id);
        $mould->machines()->detach();
        $mould->delete();

        return $this->success(null, 'Mould deleted');
    }
}
