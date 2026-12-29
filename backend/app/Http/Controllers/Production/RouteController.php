<?php

namespace App\Http\Controllers\Production;

use App\Http\Controllers\BaseController;
use App\Models\ProdRoute;
use App\Models\ProdRouteStage;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class RouteController extends BaseController
{
    public function index(Request $request)
    {
        $q = ProdRoute::with(['product', 'stages.outputItem', 'stages.inputItem', 'stages.machines']);
        if ($request->search) {
            $q->where('name', 'like', "%{$request->search}%");
        }
        if ($request->filled('product_id')) {
            $q->where('product_id', $request->product_id);
        }

        return $this->success($q->orderBy('name')->get());
    }

    public function show($id)
    {
        return $this->success(
            ProdRoute::with(['product', 'stages.outputItem', 'stages.inputItem', 'stages.bom.items.material', 'stages.machines'])
                ->findOrFail($id)
        );
    }

    private function validated(Request $request, ?string $id = null): array
    {
        return $request->validate([
            'name' => ($id ? 'sometimes|' : 'required|').'string|max:150',
            'product_id' => ($id ? 'sometimes|' : 'required|').'uuid|exists:item_master,id',
            'is_active' => 'boolean',
            'notes' => 'nullable|string',
            'stages' => ($id ? 'sometimes|' : 'required|').'array|min:1',
            'stages.*.seq' => 'required|integer|min:1',
            'stages.*.stage_type' => 'required|in:moulding,printing',
            'stages.*.input_item_id' => 'nullable|uuid|exists:item_master,id',
            'stages.*.output_item_id' => 'required|uuid|exists:item_master,id',
            'stages.*.bom_id' => 'nullable|uuid|exists:bill_of_materials,id',
            'stages.*.is_final' => 'boolean',
            'stages.*.machine_ids' => 'nullable|array',
            'stages.*.machine_ids.*' => 'uuid|exists:prod_machines,id',
        ]);
    }

    public function store(Request $request)
    {
        $data = $this->validated($request);
        $err = $this->checkStages($data['stages']);
        if ($err) {
            return $this->error($err, 422);
        }

        $route = DB::transaction(function () use ($data) {
            $route = ProdRoute::create([
                'name' => $data['name'],
                'product_id' => $data['product_id'],
                'is_active' => $data['is_active'] ?? true,
                'notes' => $data['notes'] ?? null,
            ]);
            $this->saveStages($route, $data['stages']);

            return $route;
        });

        return $this->created($route->load('stages.machines'), 'Route created');
    }

    public function update(Request $request, $id)
    {
        $route = ProdRoute::findOrFail($id);
        $data = $this->validated($request, $id);
        if (isset($data['stages'])) {
            $err = $this->checkStages($data['stages']);
            if ($err) {
                return $this->error($err, 422);
            }
        }

        DB::transaction(function () use ($route, $data) {
            $route->update(array_intersect_key($data, array_flip(['name', 'product_id', 'is_active', 'notes'])));
            if (isset($data['stages'])) {
                foreach ($route->stages as $st) {
                    $st->machines()->detach();
                    $st->delete();
                }
                $this->saveStages($route, $data['stages']);
            }
        });

        return $this->success($route->fresh('stages.machines'), 'Route updated');
    }

    /** A route must end in exactly one final stage, and stages must be sequential. */
    private function checkStages(array $stages): ?string
    {
        $finals = array_filter($stages, fn ($s) => ! empty($s['is_final']));
        if (count($finals) !== 1) {
            return 'A route must have exactly one final stage — the stage after which the store receives the product.';
        }
        $seqs = array_column($stages, 'seq');
        if (count(array_unique($seqs)) !== count($seqs)) {
            return 'Stage numbers must be unique.';
        }
        $last = max($seqs);
        foreach ($finals as $f) {
            if ((int) $f['seq'] !== (int) $last) {
                return 'The final stage must be the last stage of the route.';
            }
        }

        return null;
    }

    private function saveStages(ProdRoute $route, array $stages): void
    {
        foreach ($stages as $s) {
            $stage = ProdRouteStage::create([
                'route_id' => $route->id,
                'seq' => $s['seq'],
                'stage_type' => $s['stage_type'],
                'input_item_id' => $s['input_item_id'] ?? null,
                'output_item_id' => $s['output_item_id'],
                'bom_id' => $s['bom_id'] ?? null,
                'is_final' => (bool) ($s['is_final'] ?? false),
            ]);
            $stage->machines()->sync($s['machine_ids'] ?? []);
        }
    }

    public function destroy($id)
    {
        $route = ProdRoute::with('stages')->findOrFail($id);
        if (\App\Models\ProdEntryLine::where('route_id', $id)->exists()) {
            return $this->error('This route is already used by production entries.', 422);
        }
        DB::transaction(function () use ($route) {
            foreach ($route->stages as $st) {
                $st->machines()->detach();
                $st->delete();
            }
            $route->delete();
        });

        return $this->success(null, 'Route deleted');
    }

    /** Which stage should a given machine+product entry post against? */
    public function resolve(Request $request)
    {
        $request->validate([
            'product_id' => 'required|uuid',
            'machine_id' => 'nullable|uuid',
        ]);

        $stage = ProdRouteStage::with('route')
            ->where('output_item_id', $request->product_id)
            ->when($request->machine_id, fn ($q, $m) => $q->whereHas('machines', fn ($x) => $x->where('prod_machines.id', $m)))
            ->first();

        return $this->success($stage);
    }
}
