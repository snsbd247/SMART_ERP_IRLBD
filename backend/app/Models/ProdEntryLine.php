<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class ProdEntryLine extends Model
{
    use HasUuids;
    protected $table = 'prod_entry_lines';
    protected $fillable = [
        'entry_id', 'machine_id', 'mould_id', 'route_id', 'route_stage_id',
        'input_item_id', 'output_item_id', 'quantity_good', 'quantity_reject',
        'running_minutes', 'downtime_minutes', 'cycle_seconds', 'cavity_count',
        'target_qty', 'efficiency_pct', 'qty_handed_over', 'is_final_stage', 'remarks',
    ];
    protected $casts = ['is_final_stage' => 'boolean'];
    public function entry() { return $this->belongsTo(ProdEntry::class, 'entry_id'); }
    public function machine() { return $this->belongsTo(ProdMachine::class, 'machine_id'); }
    public function mould() { return $this->belongsTo(ProdMould::class, 'mould_id'); }
    public function route() { return $this->belongsTo(ProdRoute::class, 'route_id'); }
    public function stage() { return $this->belongsTo(ProdRouteStage::class, 'route_stage_id'); }
    public function outputItem() { return $this->belongsTo(ItemMaster::class, 'output_item_id'); }
    public function inputItem() { return $this->belongsTo(ItemMaster::class, 'input_item_id'); }

    /** Printing-floor stock this line drew down, FIFO. */
    public function allocations() { return $this->hasMany(ProdFloorAllocation::class, 'entry_line_id'); }

    /** Still available to hand over to the next stage or the store. */
    protected $appends = ["pending_qty"];
    public function getPendingQtyAttribute(): float
    {
        return (float) $this->quantity_good - (float) $this->qty_handed_over;
    }
}
