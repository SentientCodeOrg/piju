<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * A week somebody closed — one row per (admin, monday).
 *
 * See dev-docs/proposals/2026-08-28-tasks-weekly-bookend-design.md. The row
 * records a FACT, not a state: it says the week was closed and when, and every
 * verb on the planner goes on working after it exists. There is no re-open
 * because there is nothing to re-open, and closing a week closes none of the
 * days inside it — {@see DayClose} stays the only thing that says a day was
 * closed.
 *
 * ⚠️ ALWAYS THE OWNER'S OWN, like every row in the blocks family. Every read and
 * write in {@see \App\Services\TaskWeekCloseService} is
 * `WHERE user_id = ?`, so this table carries none of `Task`'s `visibleTo()`
 * access rule and adds nothing to the product's cross-admin leak surface. The
 * proposal is explicit: no manager visibility, the week is the reader's own.
 *
 * ⚠️ NO TIMESTAMPS, {@see DayClose}'s decision verbatim — the table has no
 * `created_at` / `updated_at` to write. `closed_at` is the row's own clock and
 * the only one anybody asks about; a second one that moved when the note was
 * edited would disagree with it about when the week was closed. Eloquent would
 * try to write both columns without this line and fail on every insert. Its
 * sibling {@see WeekIntention} DOES keep them, and the proposal argues the
 * difference: those rows are edited all week.
 *
 * ⚠️ `monday` IS `date:Y-m-d` AND THE RAW COLUMN STAYS A PLAIN STRING. A cast
 * carrying a format is a `custom_datetime` to Eloquent, which means it is NOT
 * applied on the way IN — so what reaches the database is exactly the `Y-m-d`
 * the service handed over, which is what its string comparisons need. A bare
 * `date` cast would both rewrite the stored value through the connection's
 * `Y-m-d H:i:s` format and serialise to UTC for JSON, handing every consumer
 * east of it the week before. Exactly {@see DayClose}'s reasoning about
 * `day`.
 *
 * @property int $id
 * @property int $user_id
 * @property \Illuminate\Support\Carbon $monday
 * @property string|null $note
 * @property \Illuminate\Support\Carbon $closed_at
 *
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 * @method static WeekClose|null find(mixed $id)
 *
 * @package App\Models
 */
class WeekClose extends Model
{
    protected $table = 'week_closes';
    protected $guarded = ['id'];
    public $timestamps = false;

    protected $casts = [
        'user_id' => 'integer',
        'monday' => 'date:Y-m-d',
        'closed_at' => 'datetime',
    ];
}
