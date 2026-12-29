<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class ProdRouteStage extends Model
{
    use HasUuids;
    protected $table = 'prod_route_stages';
    protected $fillable = [
        'route_id', 'seq', 'stage_type', 'input_item_id',
        'output_item_id', 'bom_id', 'is_final',
    ];
    protected $casts = ['is_final' => 'boolean', 'seq' => 'integer'];
    public function route() { return $this->belongsTo(ProdRoute::class, 'route_id'); }
    public function inputItem() { return $this->belongsTo(ItemMaster::class, 'input_item_id'); }
    public function outputItem() { return $this->belongsTo(ItemMaster::class, 'output_item_id'); }
    public function bom() { return $this->belongsTo(BillOfMaterial::class, 'bom_id'); }
    public function machines()
    {
        return $this->belongsToMany(ProdMachine::class, 'prod_route_stage_machines', 'stage_id', 'machine_id')
            ->withTimestamps();
    }
}
