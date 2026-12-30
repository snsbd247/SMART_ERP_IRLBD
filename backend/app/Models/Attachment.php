<?php
namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Facades\Storage;

/**
 * A file attached to any record. See the attachments migration for why the
 * link is (entity_type, entity_id) and why the file is kept off the public disk.
 */
class Attachment extends Model
{
    use HasUuids, SoftDeletes;

    protected $table = 'attachments';

    protected $fillable = [
        'branch_id', 'entity_type', 'entity_id',
        'path', 'original_name', 'mime', 'size_bytes', 'sha256',
        'note', 'uploaded_by',
    ];

    protected $casts = ['size_bytes' => 'integer'];

    /** The private disk these files live on. Never 'public'. */
    public const DISK = 'local';

    public function uploader()
    {
        return $this->belongsTo(User::class, 'uploaded_by');
    }

    /** True when the stored file is an image, so the panel can show a preview. */
    public function getIsImageAttribute(): bool
    {
        return str_starts_with($this->mime, 'image/');
    }

    /** Remove the file from disk as well as the row. */
    public function deleteFile(): void
    {
        if ($this->path && Storage::disk(self::DISK)->exists($this->path)) {
            Storage::disk(self::DISK)->delete($this->path);
        }
    }
}
