<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class ProdConsumption extends Model
{
    use HasUuids;
    protected $table = 'prod_consumptions';
    protected $fillable = [
        'receipt_line_id', 'bom_id', 'stage_type', 'material_id',
        'quantity', 'rate', 'amount',
    ];
    public function material() { return $this->belongsTo(ItemMaster::class, 'material_id'); }
    public function receiptLine() { return $this->belongsTo(ProdReceiptLine::class, 'receipt_line_id'); }
}
