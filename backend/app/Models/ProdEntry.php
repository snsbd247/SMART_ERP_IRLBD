<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

class ProdEntry extends Model
{
    use HasUuids, SoftDeletes;
    protected $table = 'prod_entries';
    protected $fillable = [
        'entry_no', 'entry_date', 'shift_id', 'section_id', 'stage_type',
        'status', 'branch_id', 'created_by', 'approved_by', 'approved_at', 'notes',
    ];
    protected $casts = ['entry_date' => 'date', 'approved_at' => 'datetime'];
    public function shift() { return $this->belongsTo(ProdShift::class, 'shift_id'); }
    public function section() { return $this->belongsTo(ProdSection::class, 'section_id'); }
    public function lines() { return $this->hasMany(ProdEntryLine::class, 'entry_id'); }
    public function creator() { return $this->belongsTo(User::class, 'created_by'); }
    public function approver() { return $this->belongsTo(User::class, 'approved_by'); }
}
