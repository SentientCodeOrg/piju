<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A block series — one row per RULE, cut from a block that becomes its
 * template.
 *
 * See dev-docs/proposals/2026-08-28-tasks-recurring-blocks-design.md. The
 * occurrences this rule produces are ordinary {@see TimeBlock} rows
 * carrying its id in `recurrence_id`; there are no virtual occurrences and no
 * reader in this product has to merge phantoms.
 *
 * ⚠️ ALWAYS THE OWNER'S OWN, like every block. Every read and write in
 * {@see \App\Services\TaskTimeBlockRecurrenceService} is
 * `WHERE user_id = ?`, so this table carries none of `Task`'s `visibleTo()`
 * access rule and adds nothing to the product's cross-admin leak surface.
 *
 * ⚠️ `task_id` XOR `title`, inherited from the block the rule was cut from and
 * enforced by the service rather than by the schema — `TimeBlock`'s own
 * invariant, said once more here because every occurrence is built from these
 * two columns.
 *
 * ⚠️ NO SOFT DELETES, like the blocks themselves. Stopping a series is
 * withdrawing a scheduling decision, not erasing a claim about what happened —
 * and the occurrences that already went past deliberately outlive the rule.
 *
 * @property int $id
 * @property int $user_id
 * @property int|null $task_id
 * @property string|null $title
 * @property string $start_time `H:i:s`. Deliberately uncast — see {@see $casts}.
 * @property int $duration_minutes
 * @property string $frequency One of `RecurrenceRule::FREQUENCIES`.
 * @property int $interval
 * @property string|null $weekdays Weekly only; ISO days as CSV, e.g. `"1,4"`.
 * @property \Illuminate\Support\Carbon $anchor_date
 * @property \Illuminate\Support\Carbon|null $spawned_until The watermark.
 * @property \Illuminate\Support\Carbon|null $ends_on
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 *
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 * @method static TimeBlockRecurrence|null find(mixed $id)
 *
 * @package App\Models
 */
class TimeBlockRecurrence extends Model
{
    protected $table = 'time_block_recurrences';
    protected $guarded = ['id'];

    /**
     * ⚠️ THE SAME CAST CHOICES `TimeBlock` MAKES, and for its reasons.
     * `start_time` carries none — Eloquent has no `time` cast, and both
     * `datetime` and a date-carrying cast would attach today's date to a column
     * that is a clock face with no day of its own. Every date column is
     * `date:Y-m-d`, because a bare `date` cast serialises to UTC and hands
     * every JSON consumer the day before under any timezone east of it.
     *
     * ⚠️ `interval` IS CAST BUT IS ALSO A RESERVED WORD in MySQL, which is why
     * every query that names it goes through Eloquent's own quoting rather than
     * a `selectRaw` naming it bare.
     */
    protected $casts = [
        'user_id' => 'integer',
        'task_id' => 'integer',
        'duration_minutes' => 'integer',
        'interval' => 'integer',
        'anchor_date' => 'date:Y-m-d',
        'spawned_until' => 'date:Y-m-d',
        'ends_on' => 'date:Y-m-d',
    ];

    /**
     * The task every occurrence of this series plans time against, or null for
     * a bare series.
     *
     * @return BelongsTo
     */
    public function task(): BelongsTo
    {
        return $this->belongsTo(Task::class, 'task_id');
    }
}
