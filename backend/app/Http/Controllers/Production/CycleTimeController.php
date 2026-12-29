<?php

namespace App\Http\Controllers\Production;

use App\Http\Controllers\BaseController;
use App\Models\ProdCycleTime;
use App\Services\ProductionService;
use Illuminate\Http\Request;

class CycleTimeController extends BaseController
{
    public function __construct(private ProductionService $service)
    {
    }

    public function index(Request $request)
    {
        $q = ProdCycleTime::with(['machine.section', 'mould', 'product']);
        foreach (['machine_id', 'mould_id', 'product_id'] as $f) {
            if ($request->filled($f)) {
                $q->where($f, $request->$f);
            }
        }

        $rows = $q->get()->map(function ($r) {
            $r->pieces_per_minute = round($r->piecesPerMinute(), 3);
            $r->pieces_per_hour = round($r->piecesPerMinute() * 60, 2);

            return $r;
        });

        return $this->success($rows);
    }

    /** Live capacity lookup for the production entry screen. */
    public function lookup(Request $request)
    {
        $request->validate([
            'machine_id' => 'required|uuid|exists:prod_machines,id',
            'mould_id' => 'nullable|uuid|exists:prod_moulds,id',
            'product_id' => 'nullable|uuid|exists:item_master,id',
        ]);

        [$cycle, $cavity, $ppm] = $this->service->capacity(
            $request->machine_id,
            $request->mould_id,
            $request->product_id
        );

        return $this->success([
            'cycle_seconds' => $cycle,
            'cavity_count' => $cavity,
            'pieces_per_minute' => $ppm ? round($ppm, 3) : null,
            'pieces_per_hour' => $ppm ? round($ppm * 60, 2) : null,
        ]);
    }

    private function rules(): array
    {
        return [
            'machine_id' => 'nullable|uuid|exists:prod_machines,id',
            'mould_id' => 'nullable|uuid|exists:prod_moulds,id',
            'product_id' => 'nullable|uuid|exists:item_master,id',
            'cycle_seconds' => 'required|numeric|min:0.001',
            'cavity_override' => 'nullable|integer|min:1|max:200',
            'is_active' => 'boolean',
        ];
    }

    public function store(Request $request)
    {
        $data = $request->validate($this->rules());
        if (empty($data['mould_id']) && empty($data['product_id'])) {
            return $this->error('Give a mould (moulding) or a product (printing).', 422);
        }

        return $this->created(
            ProdCycleTime::create($data)->load(['machine', 'mould', 'product']),
            'Cycle time saved'
        );
    }

    public function update(Request $request, $id)
    {
        $row = ProdCycleTime::findOrFail($id);
        $row->update($request->validate($this->rules()));

        return $this->success($row->fresh(['machine', 'mould', 'product']), 'Cycle time updated');
    }

    public function destroy($id)
    {
        ProdCycleTime::findOrFail($id)->delete();

        return $this->success(null, 'Cycle time deleted');
    }
}
