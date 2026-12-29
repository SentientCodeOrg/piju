<?php

namespace App\Http\Controllers\Concerns;

use App\Services\Google\GoogleCalendarReader;
use App\Services\Subscriptions\SubscriptionReader;
use App\Services\TimeBlockReader;
use Throwable;

/**
 * The three things on a My Tasks clock that are not tasks: somebody else's
 * meetings, somebody else's calendar, and this reader's own plan.
 *
 * ⚠️ ONE COPY, TWO SCREENS. These three lived as privates on
 * {@see \App\Http\Controllers\MyTasksController} while it was the only
 * page that drew them; `/tasks/plan` draws exactly the same clock, and a
 * second copy of "which window, which untitled word, which reader" is two
 * places for the window to drift and two chances to forget that a block is
 * asked for by DAY and an event by RANGE.
 *
 * ⚠️ AND THE WORDS ARE RESOLVED HERE, NOT IN THE CHIP BUILDERS. A calendar
 * shared as free/busy gives no summary at all, and the builders
 * ({@see \App\Services\GoogleEventChip}, {@see \App\Services\TimeBlockChip})
 * are pure — a `__()` call in something the unit harness runs with no
 * container would throw. The same cut `CalendarChip::fromTask()` makes for
 * the name of a board.
 *
 * ⚠️ PERSONAL BY CONSTRUCTION, STILL. Nothing here takes an admin id from a
 * request: each method is handed the session's own admin by its caller, and
 * every reader below is `WHERE user_id = ?` inside. A space's own calendar
 * does not use this trait, which is what keeps one reader's meetings and plan
 * off a shared screen — the `GoogleEventChip` precedent the time-blocks
 * design doc names.
 *
 * @package App\Http\Controllers\Concerns
 */
trait ReadsCalendarFeeds
{
    /**
     * This reader's Google Calendar events over the window on screen, as chips.
     *
     * ⚠️ THE WINDOW, NOT THE MONTH. `$dayKeys` is what the grid actually
     * draws — a month view reaches into the weeks either side of it — and
     * asking for anything wider would fetch rows no cell can show.
     *
     * ⚠️ EMPTY WHEN NOTHING IS CONNECTED, and that is the common case: this
     * costs one indexed query on a table most readers have no rows in.
     *
     * ⚠️ THE YOUNG-TABLE POSTURE {@see TimeBlockReader::chips()} ALREADY
     * TAKES, and this needed it for the same reason: `task_google_calendar_tables`
     * (2026-08-26) is not an old table relative to `task_time_blocks`
     * (2026-08-27) — they are siblings of one rollout window, a day apart —
     * so a deploy's code-before-migrate gap throws here exactly as it does
     * there. Before the Home "Today" card this was reached only from
     * `/tasks/mine` and `/tasks/plan`, where the gap is real but narrower;
     * Home renders for every admin on every load, so the same gap became a
     * page-wide 500 rather than a quiet one. The guard is here, not in
     * {@see GoogleCalendarReader}, because the write side of that class (the
     * sync job) must still fail loudly into a table that is not there yet —
     * the same read/write split {@see TimeBlockReader} draws.
     *
     * @param int $adminId
     * @param array<int, string> $dayKeys The window's days, `Y-m-d`, in order.
     * @return array<int, array<string, mixed>>
     */
    protected function googleChips(int $adminId, array $dayKeys): array
    {
        if ($dayKeys === []) {
            return [];
        }

        try {
            return app(GoogleCalendarReader::class)->chips(
                $adminId,
                $dayKeys[0],
                $dayKeys[count($dayKeys) - 1],
                // ⚠️ THE WORDS, not a flag. A calendar shared as free/busy gives
                // no summary at all, and the chip builder is pure — resolving
                // this there would mean a `__()` call in something the unit
                // harness runs with no container.
                __('app.google_event_untitled')
            );
        } catch (Throwable $e) {
            return [];
        }
    }

    /**
     * This reader's subscribed-calendar events over the window, as chips.
     *
     * ⚠️ THE SIBLING OF googleChips(), AND THE TWO STAY SEPARATE ON PURPOSE.
     * They read different tables filled by different fetchers with different
     * failure modes; folding them into one method would mean one query that
     * cannot use either index. What they share is the chip SHAPE, which is
     * what the grid actually depends on.
     *
     * ⚠️ EMPTY WHEN NOTHING IS SUBSCRIBED, which is the common case: one
     * indexed query against a table most readers have no rows in.
     *
     * ⚠️ THE SAME YOUNG-TABLE GUARD AS googleChips() ABOVE, for the same
     * reason: `task_calendar_subscription_tables` (2026-08-27 morning) is a
     * sibling of `task_time_blocks` (2026-08-27 night), not an old table —
     * see that method's docblock.
     *
     * @param int $adminId
     * @param array<int, string> $dayKeys The window's days, `Y-m-d`, in order.
     * @return array<int, array<string, mixed>>
     */
    protected function subscribedChips(int $adminId, array $dayKeys): array
    {
        if ($dayKeys === []) {
            return [];
        }

        try {
            return app(SubscriptionReader::class)->chips(
                $adminId,
                $dayKeys[0],
                $dayKeys[count($dayKeys) - 1],
                // The words for an event with no summary — a busy-only
                // calendar publishes plenty. Passed in because the chip
                // builder is pure.
                __('app.sub_event_untitled')
            );
        } catch (Throwable $e) {
            return [];
        }
    }

    /**
     * This reader's own time blocks on the day on screen, as chips.
     *
     * ⚠️ THE DAY, NOT THE WINDOW — unlike googleChips()/subscribedChips()
     * above, which fetch the whole window because a month or a week draws
     * their rows too. A block draws on a clock alone, so there is only ever
     * one day to ask for.
     *
     * @param int $adminId
     * @param string $ymd `Y-m-d`, the day on screen.
     * @return array<int, array<string, mixed>>
     */
    protected function timeBlockChips(int $adminId, string $ymd): array
    {
        return app(TimeBlockReader::class)->chips($adminId, $ymd);
    }

    /**
     * This reader's own time blocks across a window, as chips keyed by day.
     *
     * ⚠️ THE WEEK CLOCK'S HALF OF THE PAIR ABOVE. A block draws on a clock
     * alone, and since the week mode became one there are two clocks — so the
     * "the day, not the window" rule the method above states is now "the days
     * this clock draws", which is one on a day and seven on a week. It is ONE
     * round of queries either way; see TimeBlockReader::chipsForRange().
     *
     * @param int $adminId
     * @param array<int, string> $dayKeys The window's days, `Y-m-d`, in order.
     * @return array<string, array<int, array<string, mixed>>> Keyed `Y-m-d`.
     */
    protected function timeBlockChipsForDays(int $adminId, array $dayKeys): array
    {
        if ($dayKeys === []) {
            return [];
        }

        return app(TimeBlockReader::class)->chipsForRange(
            $adminId,
            $dayKeys[0],
            $dayKeys[count($dayKeys) - 1]
        );
    }
}
