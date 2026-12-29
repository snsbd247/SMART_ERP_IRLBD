<?php

namespace App\Services;

use App\Models\ProductionEntry;
use App\Models\ProductionMaterial;
use Illuminate\Support\Facades\DB;

class ManufacturingService
{
    protected NumberSequenceService $sequenceService;
    protected StockService $stockService;

    public function __construct(NumberSequenceService $sequenceService, StockService $stockService)
    {
        $this->sequenceService = $sequenceService;
        $this->stockService = $stockService;
    }

    public function createProduction(array $data): ProductionEntry
    {
        return DB::transaction(function () use ($data) {
            $rawCost = collect($data['materials'])->sum('cost');

            $entry = ProductionEntry::create([
                'production_number' => $this->sequenceService->next('production'),
                'production_date' => $data['production_date'],
                'product_id' => $data['product_id'],
                'bom_id' => $data['bom_id'] ?? null,
                'branch_id' => $data['branch_id'] ?? null,
                'quantity' => $data['quantity'],
                'raw_material_cost' => $rawCost,
                'labor_cost' => $data['labor_cost'] ?? 0,
                'electricity_cost' => $data['electricity_cost'] ?? 0,
                'total_cost' => $rawCost + ($data['labor_cost'] ?? 0) + ($data['electricity_cost'] ?? 0),
                'notes' => $data['notes'] ?? null,
                'status' => 'draft',
                'created_by' => auth()->id(),
            ]);

            foreach ($data['materials'] as $mat) {
                ProductionMaterial::create([
                    'production_id' => $entry->id,
                    'material_id' => $mat['material_id'],
                    'quantity' => $mat['quantity'],
                    'cost' => $mat['cost'],
                ]);
            }

            return $entry;
        });
    }

    /**
     * Closed. This flow called StockService::adjustStock(), which does not exist,
     * so it always failed with a 500; raw material and finished goods are now
     * booked by the production module (shift entry -> printing/store receive).
     */
    public function completeProduction(string $id): ProductionEntry
    {
        throw new \RuntimeException(
            'This production flow is closed. Please use Manufacturing > Production (shift entry, '
            .'printing receive and store receive) instead.'
        );
    }
}
