<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * A day somebody closed — one row per (admin, day).
 *
 * See dev-docs/proposals/2026-08-28-tasks-shutdown-ritual-design.md. The row
 * records a FACT, not a state: it says the day was closed and when, and every
 * verb in the shutdown drawer goes on working after it exists. There is no
 * re-open because there is nothing to re-open.
 *
 * ⚠️ ALWAYS THE OWNER'S OWN, like every row in the blocks family. Every read and
 * write in {@see \App\Services\TaskDayCloseService} is
 * `WHERE user_id = ?`, so this table carries none of `Task`'s `visibleTo()`
 * access rule and adds nothing to the product's cross-admin leak surface. The
 * proposal is explicit that the row is the reader's own: no manager visibility,
 * no sharing.
 *
 * ⚠️ NO TIMESTAMPS, unlike its siblings — the table has no `created_at` /
 * `updated_at` to write. `closed_at` is the row's own clock and the only one
 * anybody asks about; a second one that moved when the note was edited would
 * disagree with it about when the day was closed. Eloquent would try to write
 * both columns without this line and fail on every insert.
 *
 * ⚠️ `day` IS `date:Y-m-d` AND THE RAW COLUMN STAYS A PLAIN STRING. A cast
 * carrying a format is a `custom_datetime` to Eloquent, which means it is NOT
 * applied on the way IN — so what reaches the database is exactly the `Y-m-d`
 * the service handed over, which is what its string comparisons need. A bare
 * `date` cast would both rewrite the stored value through the connection's
 * `Y-m-d H:i:s` format and serialise to UTC for JSON, handing every consumer
 * east of it the day before. Exactly {@see TimeBlock}'s reasoning about
 * `block_date`.
 *
 * @property int $id
 * @property int $user_id
 * @property \Illuminate\Support\Carbon $day
 * @property string|null $note
 * @property \Illuminate\Support\Carbon $closed_at
 *
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 * @method static DayClose|null find(mixed $id)
 *
 * @package App\Models
 */
class DayClose extends Model
{
    protected $table = 'day_closes';
    protected $guarded = ['id'];
    public $timestamps = false;

    protected $casts = [
        'user_id' => 'integer',
        'day' => 'date:Y-m-d',
        'closed_at' => 'datetime',
    ];
}
