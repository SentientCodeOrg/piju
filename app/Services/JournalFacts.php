<?php

namespace App\Services;

use App\Contracts\HostClock;
use App\Models\HabitCheckin;
use App\Models\Task;
use App\Services\Google\GoogleCalendarReader;
use App\Services\Subscriptions\SubscriptionReader;
use App\Support\Formatter;
use Carbon\CarbonImmutable;
use Throwable;

/**
 * The facts above a day note (D1 of dev-docs/2026-10-29-daily-note.md): what the
 * reader's day held, drawn from the live tables, never stored on the note.
 *
 * ⚠️ THE KEY SET IS A TYPESCRIPT CONTRACT: `packages/core` `view/journal.ts`'s
 * `JournalFacts` is the type, this is its mirror, and `JournalTest` asserts the
 * keys. Camel-case on purpose; the facts never cross the API.
 *
 *     {
 *       day:      'Y-m-d',
 *       priority: { title, taskId: int|null, done: bool|null } | null,
 *       due:      [{ id, title, done: bool, url }],
 *       done:     [{ id, title, url }],
 *       habits:   [{ id, name, state: 'kept'|'missed'|'skipped' }],
 *       blocks:   [{ title, start: 'HH:MM', end: 'HH:MM', taskId: int|null }],
 *       meetings: [{ title, start: 'HH:MM'|null, end: 'HH:MM'|null }],
 *     }
 *
 * Every list holds at most {@see CAP} rows and every title is cut at {@see TITLE}.
 *
 * ⚠️ `priority.taskId`/`done` ARE NULL TOGETHER when the linked task is not one
 * the reader may see: the sentence stays, the tick is never drawn.
 *
 * ⚠️ `due` AND `done` ARE THE PLATE (`MyTaskQuery` scope `all`), not "assigned to
 * me": a task the reader wrote on their own board and assigned to nobody is theirs.
 * A snoozed or parked task stays: a day's record lists every task due that day.
 * An approval is in neither list, as in core.
 * `done` is `completed_at` inside the reader's LOCAL day, converted to UTC, never
 * `ReadsDayCloseFacts::finishedOn()`, which compares the UTC date.
 *
 * ⚠️ `habits` ARE THE ONES EXPECTED THAT DAY (a skipped one too), and a day after
 * the reader's today has none: nothing there has been kept or missed yet.
 */
final class JournalFacts
{
    public const CAP = 50;

    public const TITLE = 160;

    /**
     * @return array{
     *   day: string,
     *   priority: array{title: string, taskId: int|null, done: bool|null}|null,
     *   due: list<array{id: int, title: string, done: bool, url: string}>,
     *   done: list<array{id: int, title: string, url: string}>,
     *   habits: list<array{id: int, name: string, state: string}>,
     *   blocks: list<array{title: string, start: string, end: string, taskId: int|null}>,
     *   meetings: list<array{title: string, start: string|null, end: string|null}>,
     * }
     */
    public static function forDay(int $adminId, string $day, bool $meetings = true): array
    {
        [$due, $done] = self::tasks($adminId, $day);

        return [
            'day' => $day,
            'priority' => self::priority($adminId, $day),
            'due' => $due,
            'done' => $done,
            'habits' => self::habits($adminId, $day),
            'blocks' => self::blocks($adminId, $day),
            // ⚠️ A caller that will not show meetings (`get_journal`) skips the Google and ICS
            // readers altogether: two network-backed reads for a key it would drop.
            ...($meetings ? ['meetings' => self::meetings($adminId, $day)] : []),
        ];
    }

    /**
     * What `NotesScreen` hands the pane: the facts and the finished words around them.
     *
     * @return array<string, mixed>
     */
    public static function header(int $adminId, string $day): array
    {
        $date = CarbonImmutable::createFromFormat('!Y-m-d', $day, app(HostClock::class)->timezoneFor($adminId));
        $link = static fn (CarbonImmutable $to): string => route('app.notes.day', ['day' => $to->format('Y-m-d')], false);

        return [
            'day' => $day,
            // The account's own day, so the client's past/future split is not the browser's.
            'today' => app(HostClock::class)->nowFor($adminId)->format('Y-m-d'),
            'longDate' => Formatter::longDay($date),
            'prev' => $link($date->subDay()),
            'next' => $link($date->addDay()),
            // ⚠️ BOTH EMPTY SENTENCES: the past/future split is the client's, which knows its own today.
            'labels' => [
                'prevDay' => __('app.journal_prev_day'),
                'nextDay' => __('app.journal_next_day'),
                'priority' => __('app.journal_priority'),
                'due' => __('app.journal_due'),
                'done' => __('app.journal_done'),
                'habits' => __('app.journal_habits'),
                'dayPlan' => __('app.journal_day_plan'),
                'kept' => __('app.journal_state_kept'),
                'missed' => __('app.journal_state_missed'),
                'skipped' => __('app.journal_state_skipped'),
                'emptyPast' => __('app.journal_empty_past'),
                'emptyFuture' => __('app.journal_empty_future'),
            ],
            'facts' => self::forDay($adminId, $day),
        ];
    }

    private static function cut(string $title): string
    {
        // Code points, not display width: core cuts the same way.
        return mb_strlen($title) <= self::TITLE ? $title : rtrim(mb_substr($title, 0, self::TITLE));
    }

    /** @return array{title: string, taskId: int|null, done: bool|null}|null */
    private static function priority(int $adminId, string $day): ?array
    {
        $priority = app(TaskDayCloseService::class)->priorityOf($adminId, $day);

        if ($priority === null) {
            return null;
        }

        // ⚠️ `priorityOf()` returns a RAW task id; the tick is drawn only for a task the reader may read.
        $task = $priority['task_id'] === null
            ? null
            : Task::visibleTo($adminId)->where('tasks.id', $priority['task_id'])->first(['tasks.id', 'tasks.completed_at']);

        return [
            'title' => self::cut($priority['title']),
            'taskId' => $task === null ? null : (int) $task->id,
            'done' => $task === null ? null : $task->completed_at !== null,
        ];
    }

    /**
     * The plate's tasks due on the day, and those finished in the reader's local day.
     *
     * @return array{0: list<array<string, mixed>>, 1: list<array<string, mixed>>}
     */
    private static function tasks(int $adminId, string $day): array
    {
        $clock = app(HostClock::class);
        $start = CarbonImmutable::createFromFormat('!Y-m-d', $day, $clock->timezoneFor($adminId));
        $personal = app(TaskSpaceService::class)->personalSpaceIds($adminId);

        // The plate itself, not `MyTaskQuery::tasks()`: that loads every row with its relations.
        $plate = static fn () => Task::visibleTo($adminId)
            ->where(fn ($outer) => app(MyTaskQuery::class)->onPlate($outer, $adminId, $personal, MyTaskQuery::SCOPE_ALL))
            ->where(fn ($type) => $type->whereNull('tasks.type')->orWhere('tasks.type', '!=', Task::TYPE_APPROVAL));
        $columns = ['tasks.id', 'tasks.title', 'tasks.completed_at'];
        $url = static fn (Task $task): string => route('app.task.page', ['task' => $task->id], false);

        $due = $plate()->where('tasks.due_date', $day)
            ->orderByRaw('tasks.due_time asc nulls last')->orderBy('tasks.id')->limit(self::CAP)->get($columns)
            ->map(fn (Task $task): array => [
                'id' => (int) $task->id,
                'title' => self::cut((string) $task->title),
                'done' => $task->completed_at !== null,
                'url' => $url($task),
            ])->values()->all();

        $done = $plate()
            ->where('tasks.completed_at', '>=', $start->utc())
            ->where('tasks.completed_at', '<', $start->addDay()->utc())
            // ⚠️ NOT `whereNot(due)`: a task with no due date makes that predicate NULL, and NOT NULL is not true.
            ->where(fn ($other) => $other->whereNull('tasks.due_date')->orWhere('tasks.due_date', '<>', $day))
            ->orderBy('tasks.completed_at')->orderBy('tasks.id')->limit(self::CAP)->get($columns)
            ->map(fn (Task $task): array => [
                'id' => (int) $task->id,
                'title' => self::cut((string) $task->title),
                'url' => $url($task),
            ])->values()->all();

        return [$due, $done];
    }

    /** @return list<array{id: int, name: string, state: string}> */
    private static function habits(int $adminId, string $day): array
    {
        if ($day > app(HostClock::class)->nowFor($adminId)->format('Y-m-d')) {
            return [];
        }

        // ⚠️ `settle: false`: a read that writes nothing (the MCP `list_habits` precedent).
        $screen = app(HabitService::class)->forScreen($adminId, false);

        if (!$screen['preferences']['enabled'] || $screen['habits'] === []) {
            return [];
        }

        $checkins = HabitCheckin::query()->where('user_id', $adminId)->where('day', $day)->get()->keyBy('habit_id');
        $out = [];

        foreach ($screen['habits'] as $habit) {
            $row = $checkins->get($habit['id']);
            $expected = ($habit['pausedUntil'] === null || $day > $habit['pausedUntil'])
                && HabitSchedule::expects($habit['frequency'], $habit['schedule'], $day, $habit['startsOn'], $habit['endsOn']);

            // A skipped day shows as skipped whatever the schedule says now: core's `codeOn()` does.
            $state = $row?->skipped
                ? 'skipped'
                : (!$expected ? null : ($row !== null && (int) $row->amount >= ($habit['goalTarget'] ?? 1) ? 'kept' : 'missed'));

            if ($state !== null) {
                $out[] = ['id' => (int) $habit['id'], 'name' => self::cut((string) $habit['title']), 'state' => $state];
            }
        }

        return array_slice($out, 0, self::CAP);
    }

    /** @return list<array{title: string, start: string, end: string, taskId: int|null}> */
    private static function blocks(int $adminId, string $day): array
    {
        $out = [];

        foreach (app(TimeBlockReader::class)->chips($adminId, $day) as $chip) {
            $start = DayAgenda::minutesOf($chip['time'] ?? null);

            if ($start === null) {
                continue;
            }

            $out[] = [
                'title' => self::cut((string) $chip['title']),
                'start' => $chip['time'],
                'end' => self::clock(min($start + DayAgenda::lengthOf($chip['minutes'] ?? null, $start), 1439)),
                'taskId' => $chip['block_task'] === null ? null : (int) $chip['block_task'],
            ];
        }

        return array_slice($out, 0, self::CAP);
    }

    /** @return list<array{title: string, start: string|null, end: string|null}> */
    private static function meetings(int $adminId, string $day): array
    {
        // ⚠️ THE READERS DIRECTLY, `ReadsCalendarFeeds`' two calls (a service cannot use the concern),
        // each swallowed to nothing: a calendar that fails must not take the note's header with it.
        $chips = [];

        try {
            $chips = array_merge($chips, app(GoogleCalendarReader::class)->chips($adminId, $day, $day, __('app.google_event_untitled')));
        } catch (Throwable) {
        }

        try {
            $chips = array_merge($chips, app(SubscriptionReader::class)->chips($adminId, $day, $day, __('app.sub_event_untitled')));
        } catch (Throwable) {
        }

        // ⚠️ ONE MEETING, ONE ROW: the same event arrives through Google AND an .ics feed. The key is
        // `HomeScreen::meetingChips()`'s (and core's `dedupeEvents()`).
        $seen = [];
        $out = [];

        foreach ($chips as $chip) {
            $key = mb_strtolower(trim(preg_replace('/\s+/u', ' ', (string) ($chip['title'] ?? '')))) . '|' . ($chip['time'] ?? '') . '|' . ((int) ($chip['minutes'] ?? 0) ?: 60);

            if (isset($seen[$key])) {
                continue;
            }

            $seen[$key] = true;

            // A muted event is not a meeting of the day: `HomeScreen::meetingsLeft()` drops it after the same dedupe.
            if ($chip['event_hidden'] ?? false) {
                continue;
            }

            // A multi-day event that began earlier is all-day on this day, whatever time it started at.
            $start = ($chip['start'] ?? $day) === $day ? DayAgenda::minutesOf($chip['time'] ?? null) : null;
            $length = CalendarChip::minutes($chip['minutes'] ?? null);

            $out[] = [
                'title' => self::cut((string) $chip['title']),
                'start' => $start === null ? null : self::clock($start),
                'end' => $start === null || $length === null ? null : self::clock(min($start + $length, 1439)),
            ];
        }

        usort($out, static fn (array $a, array $b): int => [$a['start'] ?? '', $a['title']] <=> [$b['start'] ?? '', $b['title']]);

        return array_slice($out, 0, self::CAP);
    }

    private static function clock(int $minutes): string
    {
        return sprintf('%02d:%02d', intdiv($minutes, 60), $minutes % 60);
    }
}
