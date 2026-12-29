<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class ProdCycleTime extends Model
{
    use HasUuids;
    protected $table = 'prod_cycle_times';
    protected $fillable = [
        'machine_id', 'mould_id', 'product_id',
        'cycle_seconds', 'cavity_override', 'is_active',
    ];
    protected $casts = ['is_active' => 'boolean'];
    public function machine() { return $this->belongsTo(ProdMachine::class, 'machine_id'); }
    public function mould() { return $this->belongsTo(ProdMould::class, 'mould_id'); }
    public function product() { return $this->belongsTo(ItemMaster::class, 'product_id'); }

    /** Pieces per minute = (60 / cycle_seconds) * cavity. */
    public function piecesPerMinute(?int $cavity = null): float
    {
        $c = $this->cavity_override ?: ($cavity ?: ($this->mould->cavity_count ?? 1));
        return $this->cycle_seconds > 0 ? (60 / (float) $this->cycle_seconds) * $c : 0;
    }
}
