<?php

/**
 * Task Section Model
 *
 * An ordered group of tasks inside one space — a kanban column and a list
 * heading are the same row seen two ways.
 *
 * @package App\Models
 */

namespace App\Models;

use App\Services\Ordering\RankOrder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * @property int $id
 * @property int $space_id
 * @property string $name
 * @property string|null $description
 * @property string|null $color
 * @property int $position
 * @property bool $is_done_section
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property int|null $created_by
 * @property \Illuminate\Support\Carbon|null $updated_at
 * @property int|null $updated_by
 * @property \Illuminate\Support\Carbon|null $deleted_at
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static Section create(array $attributes)
 * @method static Section|null find(mixed $id)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 */
class Section extends Model
{
    use SoftDeletes;

    protected $table = 'sections';
    protected $guarded = ['id'];

    protected $casts = [
        'is_done_section' => 'boolean',
        // ⚠️ NULLABLE, AND THE CAST KEEPS IT SO. `'integer'` on a null leaves
        // it null rather than making it nought — which matters here more than
        // usual, because nought would be a column that is over its limit the
        // moment anything is put in it.
        'wip_limit' => 'integer',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
        'deleted_at' => 'datetime',
    ];

    /**
     * The space this section belongs to.
     *
     * @return BelongsTo
     */
    public function space(): BelongsTo
    {
        return $this->belongsTo(Space::class, 'space_id');
    }

    /**
     * The memberships filed under this section.
     *
     * ⚠️ MEMBERSHIPS, NOT TASKS, and the indirection is the point: a task has
     * no section of its own — it is filed into one ON A BOARD, and the same
     * task is filed differently on the next. `task_space_links` is where that
     * is written; a `hasMany(Task::class, 'section_id')` was reading a column
     * that no longer exists and could not have told which board it meant.
     *
     * ⚠️ Not access-scoped. Reaching memberships through a section you were
     * handed by TaskSpaceService is safe because the space was already checked;
     * reaching them from anywhere else is not. See Task::visibleTo().
     *
     * @return HasMany
     */
    public function links(): HasMany
    {
        return $this->hasMany(SpaceLink::class, 'section_id');
    }

    /**
     * Who created the section.
     *
     * @return BelongsTo
     */
    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /**
     * Who last updated the section.
     *
     * @return BelongsTo
     */
    public function updater(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }

    /**
     * Sections in the order the board draws them.
     *
     * ⚠️ BY `rank` SINCE PHASE 3 STAGE 4, with `position` kept underneath it as
     * the tie-break — see {@see \App\Services\Ordering\RankOrder} for why
     * the fallback is belt and braces rather than something a healthy deploy
     * ever reaches, and for why `rank` may not be a column at all on the
     * instance (or in the fixture) this is running against.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeOrdered($query)
    {
        return RankOrder::of()->by($query, 'sections', RankOrder::COLUMN, 'id');
    }
}
