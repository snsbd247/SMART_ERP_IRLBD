<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class ProdMachine extends Model
{
    use HasUuids;
    protected $table = 'prod_machines';
    protected $fillable = [
        'code', 'name', 'machine_class', 'machine_type',
        'section_id', 'branch_id', 'status', 'notes',
    ];
    public function section() { return $this->belongsTo(ProdSection::class, 'section_id'); }
    public function branch() { return $this->belongsTo(Branch::class, 'branch_id'); }
    public function moulds()
    {
        return $this->belongsToMany(ProdMould::class, 'prod_mould_machine', 'machine_id', 'mould_id')
            ->withTimestamps();
    }
}
