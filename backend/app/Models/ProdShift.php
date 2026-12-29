<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class ProdShift extends Model
{
    use HasUuids;
    protected $table = 'prod_shifts';
    protected $fillable = ['code', 'name', 'start_time', 'end_time', 'is_active'];
    protected $casts = ['is_active' => 'boolean'];
}
