<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A personal claim on a stretch of one day — the plan, sitting beside the
 * deadline chip rather than inside it.
 *
 * ⚠️ ALWAYS THE OWNER'S OWN. Every read in
 * {@see \App\Services\TaskTimeBlockService} is `WHERE user_id = ?`;
 * there is no cross-admin read path for this table at all, so it carries
 * none of `Task`'s `visibleTo()` access rule.
 *
 * ⚠️ `task_id` XOR `title`, enforced by the service and not by the schema. A
 * block plans time against a task, or it is a bare block carrying its own
 * words — never both, never neither. A task block stores no title of its
 * own: it is read live through {@see task()}, so losing access to the task
 * loses the words with it.
 *
 * ⚠️ NO SOFT DELETES, unlike `TimeEntry`. A time block is a plan, not a
 * record a funder might audit — deleting one is withdrawing a scheduling
 * decision, not erasing a claim about what happened.
 *
 * @property int $id
 * @property int $user_id
 * @property int|null $task_id
 * @property int|null $recurrence_id The series this block is an occurrence of.
 *           NULL for a hand-made block, and NULL again the moment somebody
 *           MOVES or RESIZES one — see
 *           {@see \App\Services\TaskTimeBlockService::detachFromSeries()}.
 *           Ticking one does not detach it: done is done within a series.
 * @property string|null $title
 * @property string|null $client_token One create attempt's mint mark, so a
 *           retry of it is answered with the block it already made rather
 *           than a second one. Null for every server-side create.
 * @property \Illuminate\Support\Carbon $block_date
 * @property string $start_time `H:i:s`. Deliberately uncast — see
 *           {@see $casts}.
 * @property int $duration_minutes
 * @property \Illuminate\Support\Carbon|null $completed_at
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 *
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 * @method static TimeBlock|null find(mixed $id)
 *
 * @package App\Models
 */
class TimeBlock extends Model
{
    protected $table = 'time_blocks';
    protected $guarded = ['id'];

    /**
     * ⚠️ `start_time` HAS NO CAST HERE ON PURPOSE. Eloquent has no `time`
     * cast, and both `datetime` and a date-carrying cast would attach today's
     * date to a column that is a clock face with no day of its own —
     * {@see \App\Services\TaskTimeBlockService} normalises every write
     * to `H:i:s` and reads back the plain string MySQL and SQLite both hand
     * a TIME/TEXT column.
     *
     * ⚠️ `date:Y-m-d`, for the reason `Task` and `TimeEntry`'s own date
     * casts give: a bare `date` cast serialises to UTC and hands every JSON
     * consumer the day before under any timezone east of it, and a block
     * drawn on the wrong day is the one error a planner cannot afford.
     */
    protected $casts = [
        'user_id' => 'integer',
        'task_id' => 'integer',
        // Harmless on an instance whose migration has not landed: Eloquent
        // casts only attributes the row actually carries.
        'recurrence_id' => 'integer',
        // ⚠️ CAST, BECAUSE SQLITE AND MYSQL DISAGREE ABOUT WHAT A BOOLEAN IS.
        // MySQL hands back `0`/`1` as strings through PDO and sqlite as ints, so
        // an uncast read is falsy in one place and `'0'`-truthy nowhere but
        // reads inconsistently everywhere — and "is this occurrence still the
        // series' to redraw" is a question a rule edit answers with a DELETE.
        'detached' => 'boolean',
        'block_date' => 'date:Y-m-d',
        'duration_minutes' => 'integer',
        'completed_at' => 'datetime',
    ];

    /**
     * The task this block is planning time against, or null for a bare block.
     *
     * @return BelongsTo
     */
    public function task(): BelongsTo
    {
        return $this->belongsTo(Task::class, 'task_id');
    }
}
