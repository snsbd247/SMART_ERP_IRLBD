<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class ProdSection extends Model
{
    use HasUuids;
    protected $table = 'prod_sections';
    protected $fillable = ['code', 'name', 'branch_id', 'is_active', 'notes'];
    protected $casts = ['is_active' => 'boolean'];
    public function machines() { return $this->hasMany(ProdMachine::class, 'section_id'); }
    public function branch() { return $this->belongsTo(Branch::class, 'branch_id'); }
    public function incharges() { return $this->hasMany(ProdShiftIncharge::class, 'section_id'); }
}
