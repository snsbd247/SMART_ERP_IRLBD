<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class ProdFloorAllocation extends Model
{
    use HasUuids;

    protected $table = 'prod_floor_allocations';
    protected $fillable = ['entry_line_id', 'receipt_line_id', 'quantity'];
    protected $casts = ['quantity' => 'decimal:3'];

    public function entryLine() { return $this->belongsTo(ProdEntryLine::class, 'entry_line_id'); }
    public function receiptLine() { return $this->belongsTo(ProdReceiptLine::class, 'receipt_line_id'); }
}
