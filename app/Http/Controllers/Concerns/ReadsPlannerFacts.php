<?php

namespace App\Http\Controllers\Concerns;

use App\Models\Task;
use App\Services\MyTaskQuery;
use App\Services\PlannerBacklog;
use App\Services\PlannerWeek;
use App\Services\TaskComposeDefaults;
use App\Services\TaskSpaceService;
use App\Services\TaskTimeBlockService;
use Closure;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Throwable;

/**
 * The two halves of the planner: what is waiting, and what the day looks like.
 *
 * ⚠️ ONE COPY, TWO CALLERS — the {@see ReadsCalendarFeeds} argument one level
 * up. These began as privates on {@see \App\Http\Controllers\PlannerController}
 * while `/tasks/plan` was the only thing that assembled them; the auto-plan
 * surface ({@see \App\Http\Controllers\TaskAiController::planDay()})
 * describes the SAME day to a model, from the SAME plate, and a second copy of
 * "which tasks, which horizon, which window" would be two places for the
 * planner's own rules to drift — with the failure showing up as a model
 * planning against a backlog the page beside it does not draw.
 *
 * ⚠️ IT LIVES ON THE CONTROLLER SIDE RATHER THAN IN A SERVICE because that is
 * where {@see ReadsCalendarFeeds} is, and every method here is a composition of
 * services rather than logic of its own: the piles are
 * {@see PlannerBacklog}'s, the rows are {@see MyTaskQuery}'s (scoped by
 * `Task::visibleTo()` inside, which is what keeps this trait out of the access
 * question), the window is {@see TaskComposeDefaults}'s.
 *
 * ⚠️ PERSONAL BY CONSTRUCTION. Nothing here takes an admin id from a request:
 * each method is handed the session's own admin by its caller.
 *
 * @package App\Http\Controllers\Concerns
 */
trait ReadsPlannerFacts
{
    use ReadsCalendarFeeds;

    /**
     * The reader's plate, and the four piles the planner sorts it into.
     *
     * ⚠️ THE VERY SET My Tasks LISTS, and that is the point rather than a
     * convenience: the planner must not be a second answer to "what is on my
     * plate". Scoped by `Task::visibleTo()` inside {@see MyTaskQuery::tasks()},
     * which is what `tests/Tasks/TaskQueryScopeTest` exists to keep true.
     *
     * ⚠️ THE PILE STRETCHES TO COVER THE DAY ON SCREEN. The horizon is seven
     * days from TODAY, which is right while the reader is planning this week —
     * but `?day=` reaches any day at all, and on one beyond that horizon the
     * clock drew a task's deadline chip while the backlog beside it offered no
     * row to plan against. Widening the LAST pile rather than relabelling it:
     * a reader forty days out is asking about that day, not about the words on
     * a tab.
     *
     * ⚠️ THE PERSONAL BOARD IS LOOKED UP, NEVER MINTED. `personalIdFor()`
     * answers 0 for a reader who has never had one, which is what lets both
     * callers stay reads — the product's documented GET-that-creates exemption
     * belongs to `/tasks/mine` and neither of these is claiming it.
     *
     * @param int $adminId
     * @param string $shownYmd `Y-m-d`, the day being planned.
     * @param string $todayYmd `Y-m-d`.
     * @param Carbon $now The clock, read once by the caller.
     * @return array{personalSpaceId: int, plate: Collection<int, Task>,
     *         backlog: array<string, array<int, Task>>}
     */
    protected function plannerPlate(int $adminId, string $shownYmd, string $todayYmd, Carbon $now): array
    {
        $personalId = app(TaskSpaceService::class)->personalIdFor($adminId);

        // One list across every workspace — every personal board, not
        // the active one's alone. See MyTaskQuery.
        $plate = app(MyTaskQuery::class)->tasks(
            $adminId,
            app(TaskSpaceService::class)->personalSpaceIds($adminId) ?: [$personalId],
            MyTaskQuery::SCOPE_ALL
        );

        return [
            'personalSpaceId' => $personalId,
            'plate' => $plate,
            'backlog' => PlannerBacklog::group(
                $plate,
                $todayYmd,
                max($now->copy()->addDays(PlannerBacklog::HORIZON_DAYS)->format('Y-m-d'), $shownYmd)
            ),
        ];
    }

    /**
     * One day's shape: this reader's window, their own blocks, and the
     * meetings somebody else has already taken of it.
     *
     * ⚠️ ONE READ OF `task_compose_preferences` FOR BOTH ANSWERS. It holds the
     * composer's default length and this reader's working window, and every
     * caller spends both.
     *
     * @param int $adminId
     * @param string $ymd `Y-m-d`, the day on screen.
     * @return array{compose: array<string, mixed>, window: array{start: int,
     *         end: int, firstHour: int, lastHour: int, chosen: bool},
     *         blocks: array<int, array<string, mixed>>,
     *         meetings: array<int, array<string, mixed>>}
     */
    protected function plannerDay(int $adminId, string $ymd): array
    {
        $compose = app(TaskComposeDefaults::class)->forAdmin($adminId);

        return [
            'compose' => $compose,
            // ⚠️ THE ONE SETTING BEHIND BOTH HALVES OF THE PLANNER SCREEN: the
            // clock below folds at these hours and the header above measures
            // its free figure against the same pair. Two answers would let the
            // sentence and the grid disagree about which day they mean.
            'window' => TaskComposeDefaults::window($compose['work_start'], $compose['work_end']),
            'blocks' => $this->timeBlockChips($adminId, $ymd),
            'meetings' => $this->dayMeetings($adminId, $ymd),
        ];
    }

    /**
     * The booked timed tasks on these days — {@see PlannerWeek::bookedTasks()}
     * over a narrow read of the plate ({@see MyTaskQuery::timedBetween()}).
     *
     * @param int $adminId
     * @param string $fromYmd
     * @param string $untilYmd
     * @param array<string, true> $planned `Y-m-d|taskId` of every task with a
     *        block of its own that day — booked by the block alone.
     * @return array<int, array{day: string, span: array{0: int, 1: int}}>
     */
    protected function bookedTaskSpans(int $adminId, string $fromYmd, string $untilYmd, array $planned): array
    {
        $spaces = app(TaskSpaceService::class);

        return PlannerWeek::bookedTasks(
            app(MyTaskQuery::class)->timedBetween(
                $adminId,
                $spaces->personalSpaceIds($adminId) ?: [$spaces->personalIdFor($adminId)],
                $fromYmd,
                $untilYmd
            ),
            $planned
        );
    }

    /**
     * One day's taken stretches: blocks, timed meetings and booked timed tasks.
     *
     * ⚠️ WHAT NEXT-FREE-SLOT AND THE AI DAY PLACE WORK AROUND, so neither
     * suggests an hour on top of a timed task the head already counts as
     * booked (owner, 2026-09-29).
     *
     * @param int $adminId
     * @param string $ymd `Y-m-d`.
     * @param array{blocks: array<int, array<string, mixed>>, meetings: array<int, array<string, mixed>>} $facts
     *        {@see plannerDay()}.
     * @return array<int, array{0: int, 1: int}>
     */
    protected function busySpans(int $adminId, string $ymd, array $facts): array
    {
        $planned = [];

        foreach ($facts['blocks'] as $chip) {
            if (($chip['block_task'] ?? null) !== null) {
                $planned[$ymd . '|' . $chip['block_task']] = true;
            }
        }

        return array_merge(
            PlannerWeek::spansOf(array_merge($facts['blocks'], $facts['meetings'])),
            array_column($this->bookedTaskSpans($adminId, $ymd, $ymd, $planned), 'span')
        );
    }

    /**
     * One day's meetings, from both the calendars this product reads.
     *
     * ⚠️ ONE SPELLING FOR A PAIR THAT MUST NEVER COME APART. A Google account
     * and a subscribed `.ics` are two sources and one answer to "what has
     * somebody else already taken of this day"; a caller that merged only one
     * of them would draw a clock the capacity line disagrees with.
     *
     * @param int $adminId
     * @param string $ymd `Y-m-d`.
     * @return array<int, array<string, mixed>>
     */
    protected function dayMeetings(int $adminId, string $ymd): array
    {
        return array_merge(
            $this->googleChips($adminId, [$ymd]),
            $this->subscribedChips($adminId, [$ymd])
        );
    }

    /**
     * The plan that still stands for every backlog row, read from the day on
     * screen forward.
     *
     * ⚠️ THIS IS WHAT THE PLANNER ASKS, AND
     * {@see TaskTimeBlockService::plannedMinutesFor()} IS NOT. That one sums
     * every day there is — the right answer for the evening ledger, which is
     * why it is still the day-close facts' reader, and the wrong one for a
     * screen whose whole subject is the hours in front of the reader.
     * {@see TaskTimeBlockService::planFromDayFor()} carries the measurement that
     * made the difference matter, and this trait no longer offers the whole-life
     * sum at all: both planner surfaces want the standing one, and a second
     * helper here would be the next caller's chance to pick the wrong number.
     *
     * ⚠️ ONE GROUPED QUERY FOR EVERY ROW. Asked per row it would be a query per
     * row, on the one screen whose left-hand column is nothing but rows.
     *
     * ⚠️ SAME GUARD AS ITS NEIGHBOUR. A deploy checks out code before it
     * migrates, and inside that window every read of this table throws; the
     * planner degrades to "nothing planned", which is exactly true where there
     * is no table.
     *
     * @param int $adminId
     * @param array<string, array<int, Task>> $backlog
     * @param string $fromYmd `Y-m-d`, the day on screen.
     * @return array<int, array{minutes: int, onDay: int, next: ?string}>
     */
    protected function standingPlanFacts(int $adminId, array $backlog, string $fromYmd): array
    {
        /** @var array<int, array{minutes: int, onDay: int, next: ?string}> $facts */
        $facts = $this->whileTableIsYoung(
            fn (): array => app(TaskTimeBlockService::class)->planFromDayFor(
                $adminId,
                $this->backlogIds($backlog),
                $fromYmd
            )
        );

        return $facts;
    }

    /**
     * Just the minutes out of {@see standingPlanFacts()}, in the shape the
     * sliver and the browser already speak.
     *
     * ⚠️ A PROJECTION AND NOT A SECOND QUERY. The auto-plan surface wants the
     * number alone; the page wants the number AND where the hours went. One
     * read, two readings.
     *
     * @param array<int, array{minutes: int, onDay: int, next: ?string}> $facts
     * @return array<int, int>
     */
    protected function standingPlanMinutes(array $facts): array
    {
        return array_map(static fn (array $fact): int => $fact['minutes'], $facts);
    }

    /**
     * Every task id in the backlog, flattened.
     *
     * @param array<string, array<int, Task>> $backlog
     * @return array<int, int>
     */
    protected function backlogIds(array $backlog): array
    {
        $ids = [];

        foreach ($backlog as $group) {
            foreach ($group as $task) {
                $ids[] = (int) $task->id;
            }
        }

        return $ids;
    }

    /**
     * A read of `task_time_blocks` that answers with nothing rather than
     * throwing on an instance where the table is not there yet.
     *
     * ⚠️ THE POSTURE {@see \App\Services\TimeBlockReader} ALREADY TAKES,
     * and it belongs here for the same reason: a deploy checks out code before
     * it migrates, and inside that window every read of this table throws. The
     * chips path is guarded, so My Tasks degrades to an agenda with no blocks
     * on it; the reads behind the planner's sliver and its week strip were not,
     * so the planner would have been a 500 reached from a button that had just
     * appeared on My Tasks' toolbar.
     *
     * ⚠️ AND IT DEGRADES TO A TRUE ANSWER, not to a quiet lie. With no table
     * there are no blocks — "nothing planned" is exactly right — and the
     * numbers appear on their own the moment the migration lands, with no cache
     * to clear.
     *
     * ⚠️ THE WRITE PATH KEEPS NO SUCH GUARD. `/tasks/blocks` should fail loudly
     * rather than pretend it saved; this is a read, and the difference is the
     * whole rule.
     *
     * @param Closure(): array<array-key, int> $read
     * @return array<array-key, int>
     */
    protected function whileTableIsYoung(Closure $read): array
    {
        try {
            return $read();
        } catch (Throwable $e) {
            return [];
        }
    }
}
