<?php

/**
 * Task Comment Model
 *
 * Discussion on a task. Readable exactly when its task is, with one exception: a
 * PERSONAL note (`private_user_id`) is readable by its author alone. Any query
 * that reaches comments must already have passed the task's space through
 * `App\Services\TaskAccessService`.
 *
 * ⚠️ HIDDEN BY DEFAULT, SHOWN BY OPT-IN. A global scope drops every personal row;
 * `forReader($actor)` is the one way to see the reader's own. A read nobody
 * updated shows none, which is the safe failure. `DB::table('comments')`
 * ignores the scope: every raw site decides for itself (see the plan's D2).
 *
 * @package App\Models
 */

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * @property int $id
 * @property int $task_id
 * @property int|null $user_id
 * @property int|null $private_user_id
 * @property string $body
 * @property string|null $client_token
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $edited_at
 * @property \Illuminate\Support\Carbon|null $pinned_at
 * @property int|null $pinned_by
 * @property \Illuminate\Support\Carbon|null $deleted_at
 * @property \Illuminate\Support\Carbon $updated_at
 *
 * @method static \Illuminate\Database\Eloquent\Builder visibleTo(int $adminId)
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static Comment create(array $attributes)
 * @method static Comment|null find(mixed $id)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 */
class Comment extends Model
{
    use SoftDeletes;

    /** The global scope that hides personal notes. */
    public const PERSONAL_SCOPE = 'hide-personal-notes';

    protected $table = 'comments';
    protected $guarded = ['id'];

    /** Never serialised raw: the clients read `personal`. */
    protected $hidden = ['private_user_id'];

    /**
     * Eloquent does not maintain `updated_at` here, and the column exists.
     *
     * ⚠️ BOTH HALVES ARE DELIBERATE. `edited_at` is what an editor sets, so an
     * unedited comment stays visibly unedited and Eloquent must not stamp
     * anything on an ordinary save; `updated_at` is what the OFFLINE FEED walks
     * — every change, including a pin, a soft delete and a raw `task_id` move
     * that no service remembers to record — and a database trigger writes it.
     * See the migration
     * `2026_09_05_090000_a_comment_learns_to_say_when_it_changed`.
     */
    public const UPDATED_AT = null;

    protected $casts = [
        'created_at' => 'datetime',
        'edited_at' => 'datetime',
        'pinned_at' => 'datetime',
        'deleted_at' => 'datetime',
        // Cast although nothing here writes it: {@see \App\Services\Api\TaskSyncFeed}
        // reads it off the model and calls `toIso8601String()` on it.
        'updated_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        static::addGlobalScope(self::PERSONAL_SCOPE, static function ($query): void {
            $query->whereNull($query->qualifyColumn('private_user_id'));
        });
    }

    /**
     * The task being discussed.
     *
     * @return BelongsTo
     */
    public function task(): BelongsTo
    {
        return $this->belongsTo(Task::class, 'task_id');
    }

    /**
     * Who wrote it. Null once the account is closed — what was said stays, the
     * name goes.
     *
     * @return BelongsTo
     */
    public function author(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    /**
     * Only comments on tasks this admin may read.
     *
     * Resolved through Task's own scope rather than by repeating the space
     * rule, so a comment is readable exactly when its task is.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @param int $adminId
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeVisibleTo($query, int $adminId)
    {
        return $query->forReader($adminId)
            ->whereIn('task_id', Task::visibleTo($adminId)->select('id'));
    }

    /**
     * Ordinary comments plus this reader's OWN personal notes — never anybody
     * else's, a board owner's included.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @param int $actor
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeForReader($query, int $actor)
    {
        return $query->withoutGlobalScope(self::PERSONAL_SCOPE)->where(
            fn ($q) => $q->whereNull($q->qualifyColumn('private_user_id'))
                ->orWhere($q->qualifyColumn('private_user_id'), $actor)
        );
    }

    /**
     * The files this comment carried in.
     *
     * ⚠️ THEY ARE THE TASK'S FILES. Every one of these is also in the task's
     * own `attachments` and listed in the Attachments block — this relation
     * says which of them to draw under the comment, not where they live.
     *
     * @return HasMany
     */
    public function attachments(): HasMany
    {
        return $this->hasMany(Attachment::class, 'comment_id');
    }

    /**
     * The nods on it, one row per person per emoji.
     *
     * ⚠️ EAGER-LOADED WITH THE THREAD OR NOT AT ALL. A task with forty comments
     * would otherwise ask forty-one queries to draw a row of chips; every
     * caller that renders comments loads `comments.reactions` alongside them.
     *
     * @return HasMany
     */
    public function reactions(): HasMany
    {
        return $this->hasMany(CommentReaction::class, 'comment_id');
    }

    /**
     * Who put it at the top of the thread. Null once the account is closed —
     * the decision stands, the name goes.
     *
     * @return BelongsTo
     */
    public function pinner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'pinned_by');
    }

    /**
     * Whether the comment has been edited since it was posted.
     *
     * @return bool
     */
    public function wasEdited(): bool
    {
        return $this->edited_at !== null;
    }

    /**
     * Whether it is somebody's personal note rather than part of the thread.
     *
     * @return bool
     */
    public function isPersonal(): bool
    {
        return $this->private_user_id !== null;
    }

    /**
     * Whether it is being held at the top of its thread.
     *
     * @return bool
     */
    public function isPinned(): bool
    {
        return $this->pinned_at !== null;
    }
}
