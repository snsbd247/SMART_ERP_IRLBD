<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class ProdReceiptLine extends Model
{
    use HasUuids;
    protected $table = 'prod_receipt_lines';
    protected $fillable = [
        'receipt_id', 'entry_line_id', 'product_id', 'qty_sent', 'qty_received',
        'qty_shortage', 'material_cost', 'unit_cost', 'remarks',
    ];
    public function receipt() { return $this->belongsTo(ProdReceipt::class, 'receipt_id'); }
    public function entryLine() { return $this->belongsTo(ProdEntryLine::class, 'entry_line_id'); }
    public function product() { return $this->belongsTo(ItemMaster::class, 'product_id'); }
    public function allocations() { return $this->hasMany(ProdFloorAllocation::class, 'receipt_line_id'); }
    public function consumptions() { return $this->hasMany(ProdConsumption::class, 'receipt_line_id'); }
}
