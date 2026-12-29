<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

class ProdReceipt extends Model
{
    use HasUuids, SoftDeletes;
    protected $table = 'prod_receipts';
    protected $fillable = [
        'receipt_no', 'receipt_type', 'receipt_date', 'shift_id',
        'from_section_id', 'to_section_id', 'warehouse_id', 'status',
        'branch_id', 'created_by', 'approved_by', 'approved_at', 'notes',
    ];
    protected $casts = ['receipt_date' => 'date', 'approved_at' => 'datetime'];
    public function lines() { return $this->hasMany(ProdReceiptLine::class, 'receipt_id'); }
    public function shift() { return $this->belongsTo(ProdShift::class, 'shift_id'); }
    public function fromSection() { return $this->belongsTo(ProdSection::class, 'from_section_id'); }
    public function toSection() { return $this->belongsTo(ProdSection::class, 'to_section_id'); }
    public function warehouse() { return $this->belongsTo(Warehouse::class, 'warehouse_id'); }
    public function creator() { return $this->belongsTo(User::class, 'created_by'); }
    public function approver() { return $this->belongsTo(User::class, 'approved_by'); }
}
