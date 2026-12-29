<?php

namespace App\Http\Controllers\Concerns;

use App\Models\Task;
use App\Services\DueLabel;
use App\Services\DurationLabel;
use App\Services\HomeStale;
use App\Services\OverviewDigest;
use App\Services\PlannerWeek;
use App\Support\Formatter;
use App\Services\TaskAccessService;
use App\Services\TaskDayCloseService;
use App\Services\TaskStatsReport;
use App\Services\TaskTimeBlockService;
use App\Services\TaskTimeService;
use App\Services\TaskWeekCloseService;
use Closure;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * The week's reckoning: what it was for, and what became of it.
 *
 * Phase W2 of dev-docs/proposals/2026-08-28-tasks-weekly-bookend-design.md.
 * {@see ReadsDayCloseFacts} is the EVENING's sibling — the same shape one level
 * up — and this file is deliberately built the same way: one method assembles
 * one week, every sentence in the answer is already in the reader's language,
 * and the browser lays out prose it is handed.
 *
 * ⚠️ IT DOES NOT USE THAT TRAIT, WHICH IS THE ONE PLACE THE TWO PART COMPANY.
 * The day's reckoning is about TASKS — the plate, the four piles, three verbs
 * per unfinished piece — and it uses {@see ReadsPlannerFacts} precisely so the
 * drawer and the page under it cannot disagree about whose work is on screen. A
 * week's reckoning names no task at all: five sentences somebody wrote, seven
 * days of minutes, two totals and a numeric goal. Pulling the plate in here
 * would be four queries spent on rows nothing in this window draws.
 *
 * ⚠️ NO CLIENT ARITHMETIC AND NO CLIENT PROSE, the proposal's rule restated.
 * Every figure below is summed here and every row arrives with the sentence it
 * states about itself. What the browser owns in words is the streak line and
 * the closed-at line, which are per-answer and cannot be pre-rendered.
 *
 * ⚠️ FOUR KINDS OF FACT FOR SEVEN DAYS, ASKED FOR THE WHOLE WEEK AT ONCE — never
 * seven reads for seven days, which is the claim worth making and the one this
 * used to spoil by counting them as "four reads". The blocks are one grouped
 * query ({@see TaskTimeBlockService::plannedByDay()}), the logged minutes are
 * one ({@see TaskTimeService::loggedMinutesByDay()}), the closed days are one
 * ({@see TaskDayCloseService::closedDaysBetween()}), and the meetings are TWO —
 * the Google feed and the subscribed one, which are separate tables and cannot
 * be one query — so five, and never thirty-five. That is what
 * {@see \App\Http\Controllers\PlannerController::headFigures()} already
 * does for the strip above the clock, off the same pair of readers.
 *
 * ⚠️ AND THE WEEK'S OWN FOUR ARE ON TOP OF THOSE, deliberately uncounted above
 * because they are per-WEEK rather than per-day: the close row, the intentions,
 * the streak walk and — on the current week alone — {@see TaskStatsReport}'s
 * summary for the goal sentence.
 *
 * ⚠️ `TaskGoals` IS READ THROUGH ITS OWN SERVICE AND NEVER RE-DERIVED. The
 * proposal is explicit: the week's reckoning SHOWS the numeric goal's state
 * rather than computing a second opinion about it, so the sentence is built
 * from {@see TaskStatsReport::summary()} — the very answer the front page's
 * badge card draws — and there is no completion count anywhere in this file.
 * A reader who has turned goals off gets no sentence at all: they asked not to
 * be measured, and a week's drawer is not the place to make an exception.
 *
 * ⚠️ PERSONAL BY CONSTRUCTION, like both traits it sits beside. Nothing here
 * takes an admin id from a request — the caller hands over the session's own —
 * and every table it reaches is `WHERE user_id = ?` inside its own service.
 * There is no cross-owner surface in the weekly bookend at all.
 *
 * ⚠️ AND EVERY YOUNG TABLE IS GUARDED. `task_week_closes` and
 * `task_week_intentions` are guarded inside {@see TaskWeekCloseService} (which
 * imports `Throwable` for it — a bare `catch (Throwable)` inside a namespace
 * catches nothing and has shipped in this product before); `task_time_entries`
 * is guarded inside {@see TaskTimeService::loggedMinutesByDay()};
 * `task_day_closes` inside {@see TaskDayCloseService::closedDaysBetween()};
 * both calendar feeds inside {@see ReadsCalendarFeeds}. The ONE read with no
 * guard of its own is `task_time_blocks`, which is why this trait carries
 * {@see whileBlocksAreYoung()} and nothing else.
 *
 * @package App\Http\Controllers\Concerns
 */
trait ReadsWeekCloseFacts
{
    use ReadsCalendarFeeds;

    /**
     * One week, reckoned.
     *
     * ⚠️ ONE ANSWER FOR BOTH DRAWERS. "This week" needs the intentions and
     * nothing else; "Close the week" needs all of it. A second, narrower
     * endpoint for the opening drawer would be a second place the intentions'
     * shape lives, for a saving of three queries on a window somebody opens
     * once a week — and the two would then be free to disagree about the list
     * the reader is about to overwrite.
     *
     * ⚠️ ASKED WHEN A DRAWER OPENS, NEVER RENDERED WITH THE PAGE, which is
     * {@see ReadsDayCloseFacts}' reason verbatim: the planner is a screen
     * somebody keeps open, and a week read on Monday morning says nothing true
     * on Friday evening. The one thing the PAGE draws from these facts is the
     * quiet line above the plate, and the controller builds that from the
     * intentions alone.
     *
     * @param int $adminId The session's own admin, handed over by the caller.
     * @param string $monday `Y-m-d`, and a Monday — {@see PlannerWeek::mondayOf()}'s
     *        discipline. Not asserted here: every read below goes through a
     *        service that either asserts it or cannot be hurt by it, and the
     *        three WRITES are where a bad key is refused in words.
     * @param string $todayYmd `Y-m-d`.
     * @param Carbon $now The clock, read once by the caller.
     * @return array{monday: string, is_current: bool,
     *         intentions: array<int, array{position: int, title: string, held: bool}>,
     *         days: array<int, array{day: string, name: string, planned: int,
     *         logged: int, meetings: int, said: string, closed: bool,
     *         is_today: bool}>,
     *         totals: array{planned: int, meetings: int, logged: int,
     *         planned_said: string, meetings_said: string, logged_said: string},
     *         goal: array{said: string}|null,
     *         closed: array{id: int, user_id: int, monday: string,
     *         note: string|null, closed_at: string}|null,
     *         closed_said: string, streak: int,
     *         review: array<string, mixed>}
     */
    protected function weekCloseFacts(int $adminId, string $monday, string $todayYmd, Carbon $now): array
    {
        $days = PlannerWeek::daysOf($monday);
        $sunday = $days[count($days) - 1];

        $closes = app(TaskWeekCloseService::class);

        // ⚠️ ONE GROUPED READ FOR THE WEEK'S PLANNED MINUTES. `plannedByDay()`
        // also answers how many of those minutes were TICKED, which this
        // deliberately drops: a ticked block is the day-level ritual's fact and
        // the week's row already carries whether the DAY was closed, which is
        // the stronger statement of the same thing.
        $planned = $this->whileBlocksAreYoung(
            fn (): array => app(TaskTimeBlockService::class)->plannedByDay($adminId, $monday, $sunday)
        );

        $logged = app(TaskTimeService::class)->loggedMinutesByDay($adminId, $monday, $sunday);

        // ⚠️ THE STRIP'S OWN COUNTER, not a second loop over the same chips.
        // `meetingMinutes()` skips all-day rows, which is the rule the pills and
        // the capacity line are drawn to — a hand-rolled sum here would count a
        // week-long "Annual leave" as seven working days of meetings.
        $meetings = PlannerWeek::meetingMinutes(array_merge(
            $this->googleChips($adminId, $days),
            $this->subscribedChips($adminId, $days)
        ));

        $closedDays = app(TaskDayCloseService::class)->closedDaysBetween($adminId, $monday, $sunday);
        $close = $closes->closeOf($adminId, $monday);

        $rows = [];
        $weekPlanned = 0;
        $weekLogged = 0;
        $weekMeetings = 0;

        foreach ($days as $day) {
            $dayPlanned = (int) ($planned[$day]['planned'] ?? 0);
            $dayLogged = (int) ($logged[$day] ?? 0);
            $dayMeetings = (int) ($meetings[$day] ?? 0);

            $weekPlanned += $dayPlanned;
            $weekLogged += $dayLogged;
            $weekMeetings += $dayMeetings;

            $rows[] = [
                'day' => $day,
                'name' => $this->dayName($day),
                'planned' => $dayPlanned,
                'logged' => $dayLogged,
                'meetings' => $dayMeetings,
                'said' => $this->dayLine($dayPlanned, $dayLogged, $dayMeetings),
                // ⚠️ WHETHER THE DAY WAS CLOSED, AND CLOSING THE WEEK DOES NOT
                // CLOSE IT. The proposal is explicit: the week's drawer SHOWS
                // the days that went unclosed and {@see TaskDayCloseService}
                // stays the only thing that can say a day was closed.
                'closed' => isset($closedDays[$day]),
                'is_today' => $day === $todayYmd,
            ];
        }

        return [
            'monday' => $monday,
            // ⚠️ WHETHER THIS IS THE WEEK THE READER IS STANDING IN. The two
            // buttons on the planner are drawn from the same question asked on
            // the server; this key is what lets the drawer state the goal
            // sentence honestly (see goalLine()) and nothing else.
            'is_current' => $monday === PlannerWeek::mondayOf($todayYmd, $todayYmd),
            'intentions' => $this->intentionRows($closes->intentionsOf($adminId, $monday)),
            'days' => $rows,
            'totals' => [
                'planned' => $weekPlanned,
                'meetings' => $weekMeetings,
                'logged' => $weekLogged,
                // ⚠️ THE HEAD'S OWN TWO SENTENCES AND THE EVENING'S THIRD, the
                // identical keys {@see ReadsDayCloseFacts} builds its totals
                // from. `day_close_total_logged` is named for the day and is
                // reused here on purpose: it is the product's ONE sentence for
                // hours behind, and a `week_close_total_logged` saying the same
                // words would be a second name for one fact.
                'planned_said' => __('app.plan_capacity_planned', ['amount' => $this->said($weekPlanned)]),
                'meetings_said' => __('app.plan_capacity_meetings', ['amount' => $this->said($weekMeetings)]),
                'logged_said' => __('app.day_close_total_logged', ['amount' => $this->said($weekLogged)]),
            ],
            'goal' => $this->goalLine($adminId, $monday, $todayYmd),
            'closed' => $close,
            // ⚠️ THE SENTENCE, BUILT HERE, where the day's drawer builds its
            // own in the browser. See {@see closedLine()}: `HH:MM` can be cut
            // out of a timestamp with a regex in any language, and a DATE
            // cannot be formatted anywhere but on the server without guessing a
            // locale.
            'closed_said' => $this->closedLine($close),
            // ⚠️ ANCHORED AT TODAY'S OWN WEEK, NEVER AT THE WEEK ON SCREEN.
            // The first cut asked about `$monday` — invisible while the drawer
            // only opened on the current week, and wrong the day the last-week
            // path landed: closing 08-17 with 08-24 already closed answered
            // "One week closed in a row" to a reader whose run had just become
            // two. The streak line is about the READER's ritual, not the
            // historical frame — the day drawer's own anchor, one level up.
            'streak' => $closes->streakOf(
                $adminId,
                PlannerWeek::mondayOf($todayYmd, $todayYmd)
            ),
            'review' => $this->weekReview($adminId, $todayYmd, $now),
        ];
    }

    /** Rows per review list, the plan's cap (dev-docs/2026-10-12-simpler-surface-features.md D12). */
    private const REVIEW_ROWS = 10;

    /**
     * The week close's review step: what slipped, what comes back, what went quiet.
     *
     * ⚠️ THE READER'S OWN LISTS, so a task they snoozed or parked is in none of
     * them but "coming back" ({@see Task::scopeNotHeldBy()}), whatever the
     * source reads filter. Overdue is 1 to {@see HomeStale::DAYS} days late and
     * "gone quiet" is later than that, so a task is never in both. The sentences
     * are built here for the rule at the top of this file; `snooze_until` is the
     * reader's today + 7, so no client does date arithmetic.
     *
     * @return array<string, mixed>
     */
    private function weekReview(int $adminId, string $todayYmd, Carbon $now): array
    {
        $late = static fn (int $days): string => trans_choice('app.js.days_late_left', $days, ['count' => $days]);
        $until = static fn (string $ymd): string => __('app.js.snoozed_until', [
            'date' => Formatter::date($ymd),
        ]);

        $overdue = [];

        foreach (app(OverviewDigest::class)->overdueDates($adminId) as $id => $ymd) {
            $days = DueLabel::lateBy($ymd, $now);

            if ($days !== null && $days <= HomeStale::DAYS) {
                $overdue[(int) $id] = $days;
            }
        }

        $stale = [];

        foreach (app(HomeStale::class)->items($adminId) as $item) {
            $stale[(int) $item['id']] = (string) $item['meta'];
        }

        $coming = DB::table('mine_flags')
            ->where('user_id', $adminId)
            ->where('snoozed_until', '>', $todayYmd)
            ->where('snoozed_until', '<=', Carbon::createFromFormat('!Y-m-d', $todayYmd)->addDays(7)->format('Y-m-d'))
            ->orderBy('snoozed_until')
            ->pluck('snoozed_until', 'task_id')
            ->map(static fn ($ymd): string => substr((string) $ymd, 0, 10))
            ->all();

        $tasks = Task::visibleTo($adminId)
            ->whereNull('tasks.completed_at')
            ->notHeldBy($adminId, $todayYmd)
            ->whereIn('tasks.id', array_merge(array_keys($overdue), array_keys($stale)))
            ->get()
            ->keyBy('id');

        // A snoozed task is held until its day, so "coming back" reads it without the filter.
        $returning = Task::visibleTo($adminId)
            ->whereNull('tasks.completed_at')
            ->whereIn('tasks.id', array_keys($coming))
            ->get()
            ->keyBy('id');

        $rows = function (array $said, $found): array {
            $out = [];

            foreach ($said as $id => $line) {
                $task = $found[$id] ?? null;

                if ($task === null) {
                    continue;
                }

                $out[] = [
                    'task_id' => (int) $task->id,
                    'tenant_id' => (int) $task->tenant_id,
                    'title' => (string) $task->title,
                    'url' => route('app.items.open', ['task' => (int) $task->id]),
                    'said' => $line,
                ];

                if (count($out) === self::REVIEW_ROWS) {
                    break;
                }
            }

            return $out;
        };

        $parked = Task::visibleTo($adminId)
            ->whereNull('tasks.completed_at')
            ->whereExists(fn ($flag) => $flag->from('mine_flags')
                ->whereColumn('mine_flags.task_id', 'tasks.id')
                ->where('mine_flags.user_id', $adminId)
                ->whereNotNull('mine_flags.parked_at'))
            ->count();

        $snoozeUntil = Carbon::createFromFormat('!Y-m-d', $todayYmd)->addDays(7)->format('Y-m-d');

        return [
            'can_complete' => app(TaskAccessService::class)->canEditApp($adminId),
            'overdue' => $rows(array_map($late, $overdue), $tasks),
            'returning' => $rows(array_map($until, $coming), $returning),
            'stale' => $rows($stale, $tasks),
            'snooze_until' => $snoozeUntil,
            'snooze_said' => $until($snoozeUntil),
            'someday_label' => __('app.js.someday_chip'),
            'someday_said' => trans_choice('app.js.week_review_someday_count', $parked, ['count' => $parked]),
            'someday_count' => $parked,
        ];
    }

    /**
     * When the week was closed, in one sentence — or nothing.
     *
     * ⚠️ THE SERVER WRITES IT, WHICH IS WHERE THIS PARTS COMPANY WITH THE DAY'S
     * DRAWER. plan-close.js cuts `HH:MM` out of `closed_at` with a regex — a
     * clock face is the same four digits in every language, and parsing the
     * stamp with `new Date()` would have a reader east of the server told they
     * closed an hour before they did. A WEEK is closed on a DAY, and a date
     * cannot be spelled without a locale: "Fri 28 Aug, 18:20" is a sentence
     * only `translatedFormat()` can write, and it is written where the language
     * is known.
     *
     * ⚠️ NO ZONE CONVERSION HERE — AND NOT BECAUSE NONE HAPPENED. This was
     * once true because `closed_at` arrived as the application's own wall
     * clock (`config('app.timezone')`); it no longer is. Reversed by
     * dev-docs/2026-09-02-pijuapp-time-zones.md: `app.timezone` is the
     * STORAGE zone, and reading a stamp back for a human is a separate
     * question, answered once, upstream — {@see
     * \App\Services\TaskWeekCloseService::closeFacts()} runs `closed_at`
     * through `inReaderZone()` before this trait ever sees it, so the digits
     * in `$close['closed_at']` already ARE the reader's own wall clock.
     * `createFromFormat()` below parses them verbatim and must not resolve
     * them against `config('app.timezone')` (or ask `HostClock` a second
     * time) — doing either would convert an already-converted stamp again
     * and shift it a second time, which is the exact bug this file's
     * `plan-close.js` twin (`clockOf()`) was written not to have.
     *
     * ⚠️ AND A STAMP IT CANNOT READ ANSWERS '' RATHER THAN THROWING over a line
     * of chrome. Carbon's `createFromFormat()` throws on a string that does not
     * match — it does not answer `false` — so the guard is a `catch`, and
     * `use Throwable` at the top of this file is what makes it fire. The row is
     * still a real close either way, and the label on the drawer's own button
     * already says the week is closed.
     *
     * @param array{closed_at: string}|null $close {@see TaskWeekCloseService::closeOf()}.
     * @return string Empty on an open week, and on a stamp that will not parse.
     */
    protected function closedLine(?array $close): string
    {
        if ($close === null) {
            return '';
        }

        try {
            $at = Carbon::createFromFormat('Y-m-d H:i:s', (string) $close['closed_at']);
        } catch (Throwable $e) {
            return '';
        }

        // ⚠️ `Formatter::clock()`, NOT A SECOND `translatedFormat()` — this
        // reader's own 12h/24h clock (plan §4), fed the raw 'H:i' `$at`
        // already carries; `Formatter::clock()` does no zone conversion of
        // its own, so the "no zone conversion here" rule above still holds.
        return __('app.week_close_closed_at', [
            'when' => $at->translatedFormat('D j M') . ', ' . Formatter::clock($at->format('H:i')),
        ]);
    }

    /**
     * The numeric goal's own state, in one sentence — or nothing.
     *
     * ⚠️ THE GOAL SERVICE ANSWERS, THIS FILE ONLY PHRASES.
     * {@see TaskStatsReport::summary()} is the read the front page's badge card
     * already makes: it holds the reader's weekly target and how many tasks they
     * have closed THIS week, computed once, guarded so it never throws. Counting
     * completions here would be a second answer to a question the product has
     * settled, and the proposal names that as the thing not to do.
     *
     * ⚠️ NOTHING AT ALL WHEN GOALS ARE OFF. Somebody who turned them off asked
     * not to be measured — the rule {@see TaskStatsReport::forAdmin()} keeps for
     * the badges and the calibration ratio — and a week's reckoning is the last
     * place to make an exception, because it is the screen where being short of
     * a number would sting most.
     *
     * ⚠️ AND NOTHING ON A WEEK THAT IS NOT THIS ONE. `summary()` counts the week
     * the CLOCK is in (its own `Carbon::now()->startOfWeek()`), so drawing its
     * figure over last Monday's drawer would put this week's tally under last
     * week's heading. The closing drawer is only offered on the current week
     * anyway; this is what makes the endpoint honest if anything ever asks it
     * about another one.
     *
     * ⚠️ `ok` IS CHECKED, so an instance whose stats tables are mid-deploy draws
     * no sentence instead of "0 finished of the 10 you aim for" — a nought that
     * is not a measurement is the one number this drawer must never state.
     *
     * @param int $adminId
     * @param string $monday `Y-m-d`, the week being reckoned.
     * @param string $todayYmd `Y-m-d`.
     * @return array{said: string}|null
     */
    private function goalLine(int $adminId, string $monday, string $todayYmd): ?array
    {
        if ($monday !== PlannerWeek::mondayOf($todayYmd, $todayYmd)) {
            return null;
        }

        $summary = app(TaskStatsReport::class)->summary($adminId);

        if (($summary['ok'] ?? false) !== true || ($summary['goals']['off'] ?? false) === true) {
            return null;
        }

        return [
            'said' => __('app.week_close_goal', [
                'done' => (int) ($summary['week'] ?? 0),
                'goal' => (int) ($summary['goals']['weekly'] ?? 0),
            ]),
        ];
    }

    /**
     * The week's sentences, as the drawers draw them.
     *
     * ⚠️ THE SERVICE'S SHAPE, MINUS THE TWO IDs. {@see TaskWeekCloseService}
     * answers `id`, `user_id`, `monday`, `position`, `title` and `held`; the
     * first three are facts about a row nothing on screen names — the check
     * posts a WEEK and a POSITION, never a row id — and a payload that carried
     * them would be handing a browser an identity it has no use for and every
     * opportunity to start binding to.
     *
     * @param array<int, array<string, mixed>> $rows {@see TaskWeekCloseService::intentionsOf()}.
     * @return array<int, array{position: int, title: string, held: bool}>
     */
    private function intentionRows(array $rows): array
    {
        $kept = [];

        foreach ($rows as $row) {
            $kept[] = [
                'position' => (int) ($row['position'] ?? 0),
                'title' => (string) ($row['title'] ?? ''),
                'held' => (bool) ($row['held'] ?? false),
            ];
        }

        return $kept;
    }

    /**
     * One day of the week, in the words its row states.
     *
     * ⚠️ AN EMPTY DAY SAYS NOTHING — {@see ReadsDayCloseFacts::loggedRow()}'s
     * rule, one level up. Seven rows reading "Planned 0h · Logged 0h" would be
     * the drawer scolding somebody over a fortnight they spent on holiday, and
     * the row still draws its NAME: the reader can see the week has a Saturday
     * in it without being told what they did not do on it.
     *
     * ⚠️ AND THE THREE SENTENCES ARE THE PRODUCT'S OWN, not three phrasings
     * invented here. ' · ' is the separator the totals line and every row in the
     * evening's drawer already join on.
     *
     * @param int $planned
     * @param int $logged
     * @param int $meetings
     * @return string
     */
    private function dayLine(int $planned, int $logged, int $meetings): string
    {
        $parts = [];

        if ($planned > 0) {
            $parts[] = __('app.plan_capacity_planned', ['amount' => $this->said($planned)]);
        }

        if ($logged > 0) {
            $parts[] = __('app.day_close_total_logged', ['amount' => $this->said($logged)]);
        }

        if ($meetings > 0) {
            $parts[] = __('app.plan_capacity_meetings', ['amount' => $this->said($meetings)]);
        }

        return implode(' · ', $parts);
    }

    /**
     * A day, named the way the week strip names it.
     *
     * ⚠️ `translatedFormat`, SO THE NAME IS IN THE READER'S LANGUAGE — the same
     * call `tasks/plan.blade.php` makes for the strip's pills, so "mer" in the
     * drawer and "mer" on the pill above it are one word rather than two
     * spellings of one Wednesday.
     *
     * @param string $day `Y-m-d`.
     * @return string
     */
    private function dayName(string $day): string
    {
        $parsed = Carbon::createFromFormat('!Y-m-d', $day);

        return $parsed->translatedFormat('D') . ' ' . $parsed->format('j');
    }

    /**
     * A length in the words a person would use, and "0h" where there is none.
     *
     * ⚠️ THE SAME ONE-LINE RULE {@see ReadsDayCloseFacts::said()} STATES, and
     * the same copy for the same reason: {@see DurationLabel::short()} answers
     * '' for nothing, and a total that is not a number reads as broken. The two
     * traits are never used together — an evening and a week are two windows —
     * so a private helper cannot be shared between them without a third trait
     * holding one line.
     *
     * @param int $minutes
     * @return string
     */
    private function said(int $minutes): string
    {
        $short = DurationLabel::short($minutes);

        return $short !== '' ? $short : ('0' . __('app.duration_unit_hour'));
    }

    /**
     * A read of `task_time_blocks` that answers with nothing rather than
     * throwing on an instance where the table is not there yet.
     *
     * ⚠️ {@see ReadsPlannerFacts::whileTableIsYoung()}'S POSTURE, WITH A WIDER
     * ELEMENT TYPE, and that is the whole reason it is not that method. The
     * planner's guard is declared over `array<array-key, int>` because every
     * read it wraps is a minutes-by-id map; {@see TaskTimeBlockService::plannedByDay()}
     * hands back a PAIR per day, so wrapping it there would be a lie in the
     * signature that phpstan would have to be told to ignore.
     *
     * ⚠️ IT DEGRADES TO A TRUE ANSWER: with no table nothing was planned, and
     * the figures appear on their own the moment the migration lands.
     *
     * ⚠️ `use Throwable` AT THE TOP OF THIS FILE IS WHAT MAKES IT FIRE. A bare
     * `catch (Throwable)` inside a namespace catches
     * `App\Http\Controllers\Concerns\Throwable`, which is nothing, and has
     * shipped in this product before.
     *
     * @param Closure(): array<string, array{planned: int, done: int}> $read
     * @return array<string, array{planned: int, done: int}>
     */
    private function whileBlocksAreYoung(Closure $read): array
    {
        try {
            return $read();
        } catch (Throwable $e) {
            return [];
        }
    }
}
