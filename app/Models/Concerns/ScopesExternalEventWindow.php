<?php

namespace App\Models\Concerns;

use Illuminate\Database\Eloquent\Builder;

/**
 * The date-window bounds every cached external-calendar event is read by.
 *
 * ⚠️ SHARED BECAUSE THE RULE IS SUBTLE AND WAS ALREADY WRITTEN TWICE.
 * `task_google_events` and `task_subscription_events` are separate tables with
 * separate scopes, and the bounds below had to be corrected by hand in both —
 * exactly the drift a second copy invites. The rest of those two models is
 * still duplicated; this is the part that has already been got wrong once.
 *
 * ⚠️ THE BOUNDS COVER THE WHOLE DAY, and that is the whole reason this exists.
 * MySQL stores a `date` column as `2026-08-26`; sqlite stores whatever
 * Eloquent's `date` cast wrote, which is `2026-08-26 00:00:00` — so a bare
 * `start_date <= '2026-08-26'` is a STRING comparison that answers false on
 * sqlite for an event starting that very day. On a day view, where the two
 * bounds are the same date, that is every event on screen disappearing, with
 * the test red and production green.
 *
 * ⚠️ AND NOT `whereDate()`, which is the other fix. That wraps the column in
 * `DATE()` and throws away the index on the one query a calendar screen makes.
 *
 * @package App\Models\Concerns
 */
trait ScopesExternalEventWindow
{
    /**
     * Narrow to the rows that overlap a window.
     *
     * ⚠️ THE OVERLAP TEST IS BOTH ENDS, not `start_date BETWEEN`. A three-day
     * conference that began before the window still crosses it, and a grid
     * asking only about start dates draws an empty Tuesday in the middle of one.
     *
     * @param Builder $query
     * @param string $from `Y-m-d`, inclusive.
     * @param string $to `Y-m-d`, inclusive.
     * @return Builder
     */
    public function scopeOverlappingDays(Builder $query, string $from, string $to): Builder
    {
        return $query
            ->where('start_date', '<=', substr($to, 0, 10) . ' 23:59:59')
            ->where('end_date', '>=', substr($from, 0, 10) . ' 00:00:00');
    }
}
