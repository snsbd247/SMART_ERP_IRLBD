<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ApprovalLog extends Model
{
    use HasUuids;

    protected $table = 'approval_log';

    public $timestamps = false;

    protected $fillable = [
        'entity_type', 'entity_id', 'entity_no', 'branch_id',
        'actor_user_id', 'actor_name', 'action',
        'before_status', 'after_status', 'note',
        'evidence', 'signature_path', 'ip', 'user_agent', 'created_at',
    ];

    protected $casts = [
        'created_at' => 'datetime',
    ];

    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_user_id');
    }
}
