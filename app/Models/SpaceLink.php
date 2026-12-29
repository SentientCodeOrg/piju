<?php

/**
 * SpaceLink Model
 *
 * One task's membership of one board. The row that makes a task able to be on
 * several boards at once, and the only place where "which section, in which
 * order, on which board" is written.
 *
 * ⚠️ NOTHING WRITES THIS MODEL EXCEPT {@see \App\Services\TaskSpaceLinkService}.
 * Membership is an access decision — linking a task to a space GRANTS everyone
 * there its description, comments, attachments and whole timeline — so it has
 * one gate, in one class, the way `TaskAccessService` is the one gate for
 * reading. A `SpaceLink::create()` anywhere else is that gate skipped.
 *
 * ⚠️ `is_listed` IS NOT A PERMISSION. See the migration's header: 0 means "a
 * sub-task reachable through this board because its parent is on it, drawn
 * nowhere". `Task::visibleTo()` must never mention it and `Task::inSpace()`
 * must always require it.
 *
 * @package App\Models
 */

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * @property int $id
 * @property int $task_id
 * @property int $space_id
 * @property int|null $section_id
 * @property int $position
 * @property bool $is_home
 * @property bool $is_listed
 * @property \Illuminate\Support\Carbon|null $linked_at
 * @property int|null $linked_by
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static SpaceLink create(array $attributes)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 */
class SpaceLink extends Model
{
    protected $table = 'space_links';
    protected $guarded = ['id'];

    /**
     * Append-only in the sense that matters: a membership is created, its
     * section and position are rewritten, and it is deleted. Nothing records
     * when it last moved, and a column that did would be written on every drag.
     */
    public const UPDATED_AT = null;

    /**
     * ⚠️ `linked_at`, NOT `created_at` — every board read JOINs this table to
     * `tasks`, and a column of the same name on both sides makes any
     * unqualified reference to it ambiguous. See the migration's header.
     */
    public const CREATED_AT = 'linked_at';

    protected $casts = [
        'task_id' => 'integer',
        'space_id' => 'integer',
        'section_id' => 'integer',
        'is_home' => 'boolean',
        'is_listed' => 'boolean',
        'linked_at' => 'datetime',
    ];

    /**
     * @return BelongsTo
     */
    public function task(): BelongsTo
    {
        return $this->belongsTo(Task::class, 'task_id');
    }

    /**
     * @return BelongsTo
     */
    public function space(): BelongsTo
    {
        return $this->belongsTo(Space::class, 'space_id');
    }

    /**
     * @return BelongsTo
     */
    public function section(): BelongsTo
    {
        return $this->belongsTo(Section::class, 'section_id');
    }
}
