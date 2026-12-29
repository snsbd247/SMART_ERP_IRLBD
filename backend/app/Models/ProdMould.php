<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class ProdMould extends Model
{
    use HasUuids;
    protected $table = 'prod_moulds';
    protected $fillable = [
        'code', 'name', 'ownership', 'customer_id', 'cavity_count',
        'product_id', 'status', 'notes',
    ];
    protected $casts = ['cavity_count' => 'integer'];
    public function customer() { return $this->belongsTo(Customer::class, 'customer_id'); }
    public function product() { return $this->belongsTo(ItemMaster::class, 'product_id'); }
    public function machines()
    {
        return $this->belongsToMany(ProdMachine::class, 'prod_mould_machine', 'mould_id', 'machine_id')
            ->withTimestamps();
    }
}
