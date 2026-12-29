<?php

namespace App\Services;

use App\Models\Task;
use App\Models\TaskReminder as TaskReminderRow;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Task Reminder Service
 *
 * Deliver the reminders whose moment has come, once each — rewritten for R1
 * of dev-docs/2026-09-25-multiple-task-reminders.md (D3): the send job now
 * reads `task_reminders`, one row per person per reminder, rather than the
 * single `tasks.remind_at` column.
 *
 * ⚠️ CLAIMED AND NOTIFIED AS A GROUP OF (person, task, instant). Two rows can
 * share one instant — an "on time" offset and an exact time equal to the due
 * time both resolve to the same `remind_at` — and that person must be told
 * ONCE, not twice, which is also what a phone or desktop scheduling from the
 * same tag would produce. {@see armed()} orders by the group key so every row
 * of a group arrives together; {@see claimGroup()} claims every row of a
 * group in ONE statement and only sends when it won every row uncontested —
 * see that method's own docblock for why a partial claim sends nothing rather
 * than risk telling the group's person twice.
 *
 * ⚠️ THE TAG IS STILL `identifier(token, id, remind_at epoch)`, computed from
 * the CLAIMED group's own `remind_at` and the task's `client_token` — never
 * re-read at run time. Each device is one person's, so two people sharing an
 * instant on the same task never collide on it.
 *
 * ⚠️ THE BOARD IS PART OF THE QUESTION, not a detail of the task — the same
 * two exclusions {@see TaskDeadlineService::due()} applies: a soft-deleted
 * board's tasks stop mailing, and a demo board's do not mail a new admin about
 * practice work.
 *
 * @package App\Services
 */
class TaskReminderService
{
    /** Largest number of `task_reminders` rows one run will read. */
    public const MAX_PER_RUN = 400;

    private TaskNotifier $notifier;

    public function __construct(?TaskNotifier $notifier = null)
    {
        $this->notifier = $notifier ?? app(TaskNotifier::class);
    }

    /** The literal {@see \App\Services\TaskReminderService}'s old docblock gave; unchanged. */
    public const DEFAULT_CATCH_UP_MINUTES = 120;

    /**
     * Send every reminder that has fallen due, grouped by (person, task,
     * instant), and burn the groups too late to be worth sending.
     *
     * @param Carbon|null $now
     * @param int|null $catchUpMinutes
     * @return array{sent: int, stale: int, skipped: int, log: string[]}
     */
    public function dispatchDue(?Carbon $now = null, ?int $catchUpMinutes = null): array
    {
        $moment = ($now ?? Carbon::now())->copy();
        $result = ['sent' => 0, 'stale' => 0, 'skipped' => 0, 'log' => []];

        $window = $catchUpMinutes ?? $this->catchUpMinutes();
        $oldest = $moment->copy()->subMinutes(max(0, $window));

        try {
            $rows = $this->armed($moment);
        } catch (Throwable $e) {
            // ⚠️ THE TABLE MAY NOT BE THERE YET — the same reason
            // TaskDeadlineService::collect() and the old armedQuery() allowed
            // for: a deploy checks out code before it migrates.
            $result['log'][] = 'Task reminders are not available yet: ' . $e->getMessage();

            return $result;
        }

        foreach ($this->groups($rows) as $group) {
            /** @var TaskReminderRow $first */
            $first = $group['rows'][0];
            $taskId = (int) $first->task_id;
            $userId = (int) $first->user_id;
            $remindAt = $first->remind_at;

            $claimed = $this->claimGroup($group['ids'], $moment);

            if ($claimed === 0) {
                $result['skipped']++;
                $result['log'][] = sprintf(
                    'Task %d, person %d: already claimed by another run.',
                    $taskId,
                    $userId
                );
                continue;
            }

            if ($claimed !== count($group['ids'])) {
                // ⚠️ A PARTIAL CLAIM. Another run took some of this group's
                // rows between our SELECT and this UPDATE — the rows we DID
                // just claim above stay claimed (the claim is never
                // released), and this run tells nobody, so the person is
                // never rung twice about one instant even though we cannot
                // see what the other run did. Losing one is the cheaper
                // failure — the class's own long-standing rule.
                $result['skipped']++;
                $result['log'][] = sprintf(
                    'Task %d, person %d: claim raced with another run; not sent.',
                    $taskId,
                    $userId
                );
                continue;
            }

            if ($remindAt !== null && $remindAt->lt($oldest)) {
                $result['stale']++;
                $result['log'][] = sprintf(
                    'Task %d, person %d: %s is past the catch-up window; burned.',
                    $taskId,
                    $userId,
                    $remindAt->format('Y-m-d H:i:s')
                );
                continue;
            }

            try {
                $task = Task::query()->find($taskId);
                $tag = $task === null || $remindAt === null
                    ? null
                    : TaskReminder::identifier($task->client_token, $taskId, $remindAt->getTimestamp());

                $told = $task !== null && $this->notifier->remindOne($task, $userId, $tag);

                if (!$told) {
                    $result['skipped']++;
                    $result['log'][] = sprintf(
                        'Task %d, person %d: came due with nobody to tell; claimed and not sent.',
                        $taskId,
                        $userId
                    );
                    continue;
                }

                $result['sent']++;
                $result['log'][] = sprintf('Task %d, person %d: reminded.', $taskId, $userId);
            } catch (Throwable $e) {
                $result['skipped']++;
                $result['log'][] = sprintf(
                    'Task %d, person %d: reminder failed — %s',
                    $taskId,
                    $userId,
                    $e->getMessage()
                );
                Log::error('Task reminder failed', ['task_id' => $taskId, 'user_id' => $userId, 'error' => $e->getMessage()]);
            }
        }

        return $result;
    }

    private function catchUpMinutes(): int
    {
        return TaskSettings::catchUpMinutes();
    }

    /**
     * The armed `task_reminders` rows whose moment has arrived, on boards
     * that still exist and are not somebody's practice — ordered so every row
     * of one (user_id, task_id, remind_at) group arrives together, oldest
     * instant first.
     *
     * @param Carbon $moment
     * @return \Illuminate\Support\Collection<int, TaskReminderRow>
     */
    private function armed(Carbon $moment): \Illuminate\Support\Collection
    {
        try {
            return $this->armedQuery($moment, true);
        } catch (Throwable $e) {
            return $this->armedQuery($moment, false);
        }
    }

    /**
     * @param Carbon $moment
     * @param bool $excludeDemo
     * @return \Illuminate\Support\Collection<int, TaskReminderRow>
     */
    private function armedQuery(Carbon $moment, bool $excludeDemo): \Illuminate\Support\Collection
    {
        // access-checked: no reader here — the scheduler caused this. Every
        // row is one person's own armed reminder; the audience check happens
        // per group, through TaskNotifier::remindOne(), before anybody is
        // told. See TaskReminderService's old armed() for the same note.
        $rows = TaskReminderRow::query()
            ->whereNull('sent_at')
            ->whereNotNull('remind_at')
            ->where('remind_at', '<=', $moment->copy()->setTimezone('UTC')->format('Y-m-d H:i:s'))
            ->whereExists(function ($query) use ($excludeDemo): void {
                $query->from('tasks')
                    ->whereColumn('tasks.id', 'task_reminders.task_id')
                    ->whereNull('tasks.deleted_at')
                    ->whereNull('tasks.completed_at')
                    ->whereExists(function ($spaceQuery) use ($excludeDemo): void {
                        $spaceQuery->from('spaces')
                            ->whereColumn('spaces.id', 'tasks.space_id')
                            ->whereNull('spaces.deleted_at');

                        if ($excludeDemo) {
                            $spaceQuery->whereNull('spaces.demo_user_id');
                        }
                    });
            })
            ->orderBy('remind_at')
            ->orderBy('user_id')
            ->orderBy('task_id')
            ->limit(self::MAX_PER_RUN + 1)
            ->get();

        // ⚠️ THE CUT NEVER SPLITS A GROUP. One row past the bound is read so
        // a group straddling it can be seen: it is dropped whole and the next
        // run reads it whole, rather than ringing its remainder a second time.
        if ($rows->count() <= self::MAX_PER_RUN) {
            return $rows;
        }

        $cut = $this->groupKey($rows[self::MAX_PER_RUN]);

        return $rows->take(self::MAX_PER_RUN)->reject(fn (TaskReminderRow $row): bool => $this->groupKey($row) === $cut)->values();
    }

    private function groupKey(TaskReminderRow $row): string
    {
        return $row->user_id . ':' . $row->task_id . ':' . ($row->remind_at?->format('Y-m-d H:i:s') ?? '');
    }

    /**
     * Fold armed rows into (user_id, task_id, remind_at) groups, each with
     * its row ids and the rows themselves.
     *
     * @param \Illuminate\Support\Collection<int, TaskReminderRow> $rows
     * @return array<int, array{ids: array<int, int>, rows: array<int, TaskReminderRow>}>
     */
    private function groups(\Illuminate\Support\Collection $rows): array
    {
        $groups = [];

        foreach ($rows as $row) {
            $key = $this->groupKey($row);

            $groups[$key]['ids'][] = (int) $row->id;
            $groups[$key]['rows'][] = $row;
        }

        return array_values($groups);
    }

    /**
     * Claim every row of a group in ONE statement — the pattern
     * {@see TaskService::markComplete()} and the old `claim()` use, applied
     * to several rows at once so the group's claim is atomic.
     *
     * ⚠️ THE CALLER DECIDES WHAT A PARTIAL CLAIM MEANS. Matching fewer rows
     * than were asked for means another run took some of them between the
     * SELECT and this UPDATE — this statement still claims whichever of the
     * asked-for rows are still unclaimed (so nothing here is left armed
     * forever), and the count returned is how the caller tells a clean win
     * from a race.
     *
     * @param array<int, int> $ids
     * @param Carbon $moment
     * @return int Rows this call actually claimed.
     */
    private function claimGroup(array $ids, Carbon $moment): int
    {
        // ⚠️ AND ONLY WHILE THE TASK IS STILL OPEN: one completed or deleted
        // between the scan's read and this claim is refused here, the old
        // `claim()`'s guard — nobody is reminded of work already done.
        return DB::table('task_reminders')
            ->whereIn('id', $ids)
            ->whereNull('sent_at')
            ->whereExists(function ($query): void {
                $query->from('tasks')
                    ->whereColumn('tasks.id', 'task_reminders.task_id')
                    ->whereNull('tasks.deleted_at')
                    ->whereNull('tasks.completed_at');
            })
            ->update(['sent_at' => $moment, 'updated_at' => $moment]);
    }
}
