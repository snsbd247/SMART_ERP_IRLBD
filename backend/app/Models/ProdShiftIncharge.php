<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class ProdShiftIncharge extends Model
{
    use HasUuids;
    protected $table = 'prod_shift_incharges';
    protected $fillable = [
        'section_id', 'shift_id', 'user_id',
        'effective_from', 'effective_to', 'is_active',
    ];
    protected $casts = [
        'effective_from' => 'date', 'effective_to' => 'date', 'is_active' => 'boolean',
    ];
    public function section() { return $this->belongsTo(ProdSection::class, 'section_id'); }
    public function shift() { return $this->belongsTo(ProdShift::class, 'shift_id'); }
    public function user() { return $this->belongsTo(User::class, 'user_id'); }
}
