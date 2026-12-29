<?php

/**
 * Task Attachment Model
 *
 * A file on a task. `storage_path` holds a path relative to the `local` disk —
 * tasks/{task_id}/{filename} — which lands under storage/app/private/, since
 * that is where the framework roots that disk and this project ships no
 * config/filesystems.php to move it. Always resolve it through the disk, never
 * by concatenating onto storage_path('app/').
 *
 * Column names mirror `TicketAttachment` so the two share handling habits.
 *
 * ⚠️ The download route must check the task's SPACE, not the Tasks module
 * permission. Module-level access to a private space's attachment is leak
 * surface #5 in the design doc, and a signed URL does not close it.
 *
 * @package App\Models
 */

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Facades\Storage;

/**
 * @property int $id
 * @property int|null $task_id
 * @property int|null $note_id
 * @property int|null $comment_id
 * @property string $filename
 * @property string $original_name
 * @property string|null $mime_type
 * @property int $size_bytes
 * @property string $storage_path
 * @property string|null $sha256
 * @property int|null $uploaded_by
 * @property \Illuminate\Support\Carbon|null $created_at
 *
 * @method static \Illuminate\Database\Eloquent\Builder visibleTo(int $adminId)
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static Attachment create(array $attributes)
 * @method static Attachment|null find(mixed $id)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 */
class Attachment extends Model
{
    protected $table = 'attachments';
    protected $guarded = ['id'];

    /**
     * Written once, never updated — a replaced file is a new row.
     */
    public const UPDATED_AT = null;

    protected $casts = [
        'size_bytes' => 'integer',
        'created_at' => 'datetime',
    ];

    /**
     * The task the file is attached to.
     *
     * @return BelongsTo
     */
    public function task(): BelongsTo
    {
        return $this->belongsTo(Task::class, 'task_id');
    }

    /**
     * The note the file belongs to, when a note owns it rather than a task —
     * exactly one of `task_id` / `note_id` is set (`attachments_one_owner`).
     *
     * @return BelongsTo
     */
    public function note(): BelongsTo
    {
        return $this->belongsTo(Note::class, 'note_id');
    }

    /**
     * The comment that carried it in, if one did.
     *
     * ⚠️ NOT THE OWNER. The file belongs to the TASK — `task_id` is required
     * and the Attachments block lists every row regardless — so this says only
     * which comment shows it. Deleting the comment leaves the file.
     *
     * @return BelongsTo
     */
    public function comment(): BelongsTo
    {
        return $this->belongsTo(Comment::class, 'comment_id');
    }

    /**
     * Who uploaded it.
     *
     * @return BelongsTo
     */
    public function uploader(): BelongsTo
    {
        return $this->belongsTo(User::class, 'uploaded_by');
    }

    /**
     * Only attachments on tasks or notes this admin may read — the owner's
     * visibility, live owners only (both models soft-delete) — plus a note's
     * files to readers of the live task it was converted from.
     *
     * ⚠️ The download route must apply this — or `TaskAccessService` directly —
     * rather than settling for the module permission. Leak surface #5.
     *
     * ⚠️ ONE GROUPED WHERE. Callers chain it (`visibleTo()->whereIn('id', …)`);
     * a bare `orWhereIn` would let every visible note's files past their filter.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @param int $adminId
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeVisibleTo($query, int $adminId)
    {
        return $query->where(fn ($owned) => $owned
            ->whereIn($this->qualifyColumn('task_id'), Task::visibleTo($adminId)->select('id'))
            ->orWhereIn($this->qualifyColumn('note_id'), Note::visibleTo($adminId)->select('id'))
            // ⚠️ AND A CONVERTED TASK'S FILES TO WHOEVER CAN SEE THAT TASK LIVE
            // — the readers who saw them before the conversion, once it is
            // restored. Ownership stays with the note (moving it back on
            // restore loses them again on the task's next delete); a binned
            // note's files stay readable through the live task.
            // Only the task's own files: those still in its folder, never one
            // re-homed into the note or uploaded to it later.
            ->orWhereExists(fn ($converted) => $converted
                ->from('notes')
                ->whereColumn('notes.id', $this->qualifyColumn('note_id'))
                ->whereRaw($this->qualifyColumn('storage_path') . " LIKE 'tasks/' || notes.converted_from_task_id || '/%'")
                ->whereIn('notes.converted_from_task_id', Task::visibleTo($adminId)->select('id'))));
    }

    /**
     * The attachment ids a Markdown body names (`/attachments/N/…`).
     *
     * @return array<int, int>
     */
    public static function namedIn(string $body): array
    {
        preg_match_all('~/attachments/(\d+)(?!\d)~', $body, $m);

        return array_values(array_unique(array_map('intval', $m[1])));
    }

    /**
     * The files of a task that go with the note it becomes: every task-level
     * file, and every file of the task the note's body names (a comment's
     * included — its `comment_id` is cleared by the caller's update).
     * Shared by `TaskNoteService::fromTask()` and the A0 backfill.
     *
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public static function goingWithNote(int $taskId, string $body)
    {
        $named = self::namedIn($body);

        return static::query()
            ->where('task_id', $taskId)
            ->where(fn ($q) => $q->whereNull('comment_id')->when($named !== [], fn ($q) => $q->orWhereIn('id', $named)));
    }

    /**
     * Absolute filesystem path for reading the file.
     *
     * Resolved through the disk: `storage_path` is relative to it, and
     * `storage_path('app/')` is the wrong base — the disk roots at
     * storage/app/private.
     *
     * @return string
     */
    public function absolutePath(): string
    {
        return Storage::disk('local')->path($this->storage_path);
    }

    /**
     * Whether the stored file is still there.
     *
     * @return bool
     */
    public function exists(): bool
    {
        return Storage::disk('local')->exists($this->storage_path);
    }
}
