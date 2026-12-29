<?php

namespace App\Services;

use App\Contracts\HostClock;
use App\Models\Task;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Home's "Still relevant?" review: the reader's oldest overdue work, ranked by
 * how late it is plus how often it has already been pushed.
 */
final class HomeStale
{
    /** A task is stale once it is MORE than this many days late. */
    public const DAYS = 14;

    public const LIMIT = 20;

    /** Each time the due date moved later counts for this many days late. */
    private const MOVE_WEIGHT = 7;

    /**
     * @param array<int, string> $dates Task id => Y-m-d, {@see OverviewDigest::overdueDates()}.
     * @return array<int, int> Task id => days late, for the stale ones only.
     */
    public static function daysLate(array $dates, Carbon $now): array
    {
        $late = [];

        foreach ($dates as $id => $ymd) {
            $days = DueLabel::lateBy($ymd, $now);

            if ($days !== null && $days > self::DAYS) {
                $late[(int) $id] = $days;
            }
        }

        return $late;
    }

    /**
     * @return array<int, array{id: int, title: string, where: ?string, meta: string, due: string, time: ?string}>
     */
    public function items(int $adminId): array
    {
        $now = Carbon::instance(app(HostClock::class)->nowFor($adminId));
        $late = self::daysLate(app(OverviewDigest::class)->overdueDates($adminId), $now);

        if ($late === []) {
            return [];
        }

        // ⚠️ "MOVED LATER" IS `to > from`, both Y-m-d strings in the payload
        // ({@see \App\Models\Activity::TYPE_DUE_DATE}); a date set or removed
        // has a null side and compares to null, so it is never counted.
        $moves = DB::table('activity')
            ->whereIn('task_id', array_keys($late))
            ->where('event_type', 'due_date')
            ->whereRaw("(payload->>'to') > (payload->>'from')")
            ->selectRaw('task_id, count(*) as n')
            ->groupBy('task_id')
            ->pluck('n', 'task_id');

        $score = [];

        foreach ($late as $id => $days) {
            $score[$id] = $days + self::MOVE_WEIGHT * (int) ($moves[$id] ?? 0);
        }

        uksort($score, static fn (int $a, int $b): int => [$score[$b], $a] <=> [$score[$a], $b]);

        $tasks = Task::visibleTo($adminId)
            ->with('space')
            ->whereIn('id', array_slice(array_keys($score), 0, self::LIMIT))
            ->get()
            ->keyBy('id');

        $items = [];
        // ⚠️ A BOARD THIS READER CAN SEE, NEVER A PRIVATE HOME — see
        // {@see Task::shownSpace()}.
        $visible = app(TaskAccessService::class)->visibleSpaceIds($adminId);

        foreach (array_keys($score) as $id) {
            $task = $tasks[$id] ?? null;

            if ($task === null) {
                continue;
            }

            $moved = (int) ($moves[$id] ?? 0);
            $meta = trans_choice('app.days_late', $late[$id], ['count' => $late[$id]]);

            if ($moved > 0) {
                $meta .= ' · ' . trans_choice('app.home_review_moved', $moved, ['count' => $moved]);
            }

            $items[] = [
                'id' => $id,
                'title' => (string) $task->title,
                'where' => $task->shownSpace($visible)?->name,
                'meta' => $meta,
                'due' => $task->due_date->format('Y-m-d'),
                'time' => CalendarChip::clockTime($task->due_time),
            ];
        }

        return $items;
    }
}
