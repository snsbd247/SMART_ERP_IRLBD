<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class ProdRoute extends Model
{
    use HasUuids;
    protected $table = 'prod_routes';
    protected $fillable = ['name', 'product_id', 'is_active', 'notes'];
    protected $casts = ['is_active' => 'boolean'];
    public function product() { return $this->belongsTo(ItemMaster::class, 'product_id'); }
    public function stages() { return $this->hasMany(ProdRouteStage::class, 'route_id')->orderBy('seq'); }
}
