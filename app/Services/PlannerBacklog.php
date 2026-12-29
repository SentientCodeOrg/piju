<?php

namespace App\Services;

use App\Models\Task;
use Illuminate\Support\Collection;

/**
 * The planner's left-hand column: what is waiting, in the four piles somebody
 * planning a morning sorts it into.
 *
 * The rows themselves are {@see MyTaskQuery}'s — the very set My Tasks lists,
 * scoped by `Task::visibleTo()` before it ever reaches here — so this class
 * neither queries nor authorises. It only says which pile each row lands in.
 *
 * ⚠️ FOUR PILES, AND WORK BEYOND THE HORIZON IS IN NONE OF THEM. Overdue, due
 * today, due in the next seven days, and undated is the slice the design doc
 * names, and a task due in three weeks is deliberately absent: the planner
 * answers "what shall I do with the hours in front of me", and a backlog that
 * listed the whole quarter would bury the four rows that are actually late.
 * The tab set is where that would be widened if it ever needs to be — the
 * drag works on any row it is given.
 *
 * ⚠️ FINISHED WORK IS NOT WORK, the same cut {@see \App\Http\Controllers\FocusController}
 * makes for the same reason: a list is a record, but a planner is an
 * instruction, and "set aside an hour for this, it is already done" is not
 * one.
 *
 * Pure: rows in, rows bucketed. No container, no database, no clock — today
 * is an argument.
 *
 * @package App\Services
 */
final class PlannerBacklog
{
    /** The piles, in the order the tabs draw them. */
    public const GROUP_OVERDUE = 'overdue';
    public const GROUP_TODAY = 'today';
    public const GROUP_WEEK = 'week';
    public const GROUP_UNDATED = 'undated';

    /** @var string[] */
    public const GROUPS = [self::GROUP_OVERDUE, self::GROUP_TODAY, self::GROUP_WEEK, self::GROUP_UNDATED];

    /**
     * How far past today the "this week" pile reaches, in days.
     *
     * ⚠️ SEVEN DAYS FROM TODAY, NOT "THE REST OF THIS WEEK". A Friday reader
     * whose pile emptied at the weekend would be told there is nothing coming
     * on the one day of the week they are most likely to be planning ahead
     * from. The week STRIP above is a calendar week; this is a rolling
     * horizon, and the two are different questions wearing the same word.
     */
    public const HORIZON_DAYS = 7;

    /**
     * The reader's plate, in four piles.
     *
     * @param Collection<int, Task> $tasks {@see MyTaskQuery::tasks()}'s answer,
     *        already scoped and already ordered.
     * @param string $todayYmd `Y-m-d`.
     * @param string $horizonYmd `Y-m-d`, the last day the "this week" pile
     *        reaches — passed in rather than derived, so this class keeps no
     *        clock and the boundary is a test case rather than a coincidence.
     * @return array<string, array<int, Task>> Keyed by the constants above;
     *         every key present, empty where the pile is.
     */
    public static function group(Collection $tasks, string $todayYmd, string $horizonYmd): array
    {
        $piles = array_fill_keys(self::GROUPS, []);

        foreach ($tasks as $task) {
            if ($task->completed_at !== null) {
                continue;
            }

            $due = $task->due_date?->format('Y-m-d');

            if ($due === null) {
                $piles[self::GROUP_UNDATED][] = $task;

                continue;
            }

            if ($due < $todayYmd) {
                $piles[self::GROUP_OVERDUE][] = $task;

                continue;
            }

            if ($due === $todayYmd) {
                $piles[self::GROUP_TODAY][] = $task;

                continue;
            }

            // ⚠️ STRING COMPARISON, AND IT IS SOUND FOR `Y-m-d` ALONE. Fixed
            // width, most significant part first — the same comparison
            // TaskTimeBlockService::forRange() hands the database for the same
            // shape. Anything else here would need a parse per row.
            if ($due <= $horizonYmd) {
                $piles[self::GROUP_WEEK][] = $task;
            }
        }

        return $piles;
    }
}
