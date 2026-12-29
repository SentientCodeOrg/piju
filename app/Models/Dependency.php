<?php

/**
 * Task Dependency Model
 *
 * One directed link: `blocker_task_id` must finish before `blocked_task_id`
 * may start.
 *
 * ⚠️ BOTH DIRECTIONS COME OFF THIS ONE ROW. "What is holding this up" is a
 * lookup by `blocked_task_id`; "what does finishing this release" is one by
 * `blocker_task_id`. Writing the reverse edge as well would be the same fact
 * stored twice, and the two would disagree the first time one write failed.
 *
 * ⚠️ NO `updated_at`. A link has no state to change: it is added, or it is
 * removed. Re-pointing one at a different task is a delete and an insert, which
 * is what the reader did.
 *
 * @package App\Models
 */

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * @property int $id
 * @property int $blocker_task_id
 * @property int $blocked_task_id
 * @property int|null $created_by
 * @property \Illuminate\Support\Carbon|null $created_at
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static Dependency create(array $attributes)
 * @method static Dependency|null find(mixed $id)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder whereIn(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 */
class Dependency extends Model
{
    protected $table = 'dependencies';
    protected $guarded = ['id'];

    /**
     * Written once, never rewritten — see the class comment.
     */
    public const UPDATED_AT = null;

    protected $casts = [
        'blocker_task_id' => 'integer',
        'blocked_task_id' => 'integer',
        'created_at' => 'datetime',
    ];

    /**
     * The task that must finish first.
     *
     * @return BelongsTo
     */
    public function blocker(): BelongsTo
    {
        return $this->belongsTo(Task::class, 'blocker_task_id');
    }

    /**
     * The task that is waiting.
     *
     * @return BelongsTo
     */
    public function blocked(): BelongsTo
    {
        return $this->belongsTo(Task::class, 'blocked_task_id');
    }

    /**
     * Who drew the link.
     *
     * @return BelongsTo
     */
    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
