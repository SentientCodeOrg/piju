<?php

namespace App\Services;

use App\Services\SpaceGlyph;
use App\Support\Formatter;
use App\Support\TimeAmount;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * What one admin has finished, and how steadily.
 *
 * ⚠️ IT COUNTS COMPLETIONS, NOT COMPLETED TASKS, and the difference is the
 * whole reason it reads `task_events` rather than `tasks.completed_at`. That
 * column holds the LAST time a task was closed and nothing else: a task closed
 * on Monday, reopened on Tuesday and closed again on Friday has one row and one
 * timestamp, so a page built on it would quietly delete Monday from the
 * reader's week. Every closure writes a `completed` event —
 * {@see TaskService::markComplete()} is the single funnel, so the tick box, the
 * drawer, a card dropped into a done column and a bulk action all land there —
 * and an event is a moment that happened, which is what a history is.
 *
 * ⚠️ AND IT IS "FINISHED BY YOU", NOT "ASSIGNED TO YOU". The event carries the
 * ACTOR. Closing somebody else's task is work you did; a task assigned to you
 * and closed by a colleague is not. This deliberately disagrees with the front
 * page's "done this week" chip, which counts `assigned_to = me` — that chip
 * answers "how did my plate empty", this page answers "what have I done" — and
 * the two numbers can differ on the same day for the same reader.
 *
 * ⚠️ A TASK IN THE BIN DOES NOT COUNT. `deleted_at IS NULL` is joined on every
 * read here, which is the rule {@see TaskUsageReport} states at length: work
 * somebody has since decided against is not work. Restoring it counts it again.
 * A task on a DELETED SPACE does still count — deleting a space soft-deletes
 * the `task_spaces` row alone — and that is deliberate: somebody else tidying
 * up a board must not rewrite this reader's streak.
 *
 * ⚠️ AND SO PURGING CAN. `tasks:purge-deleted` hard-deletes a task binned more
 * than `tasks.purge_retention_days` ago, and `task_events.task_id` cascades —
 * so a completion whose task was binned and then purged leaves the history
 * entirely. It is a bounded, one-directional loss of things already excluded by
 * the paragraph above, but it means a "longest streak" can shrink, once, months
 * after the fact. Documented in dev-docs/modules/tasks/stats.md.
 *
 * ⚠️ WHAT IT RETURNS IS COUNTS, DATES AND THE READER'S OWN SPACES. The daily
 * series is not access-scoped and does not need to be — every row in it is
 * something this reader did. The one place a name is returned,
 * {@see spaceBreakdown()}, IS scoped: it draws a space's name, and a reader
 * removed from a private board last month must not be told what it is called
 * because they closed a task on it. Everything else there falls into one
 * unnamed "elsewhere" bucket.
 *
 * @package App\Services
 */
class TaskStatsReport
{
    /** How many days of bars the page draws. Two weeks, so a pattern shows. */
    public const CHART_DAYS = 14;

    /** How many weeks of bars beneath them. A quarter. */
    public const CHART_WEEKS = 12;

    /** How many spaces the breakdown names before the rest becomes "elsewhere". */
    public const SPACES = 6;

    /**
     * How many finished tasks before an estimate-versus-actual ratio is drawn.
     *
     * ⚠️ A RATIO FROM THREE TASKS IS NOISE PRESENTED AS SELF-KNOWLEDGE. One
     * afternoon that went badly moves it by half, and a reader who acted on
     * that number would be calibrating against an accident. Eight is enough
     * that a single outlier cannot dominate and few enough to reach in a couple
     * of weeks — and until it is reached the page says WHY there is nothing
     * there, rather than drawing an empty card.
     */
    public const CALIBRATION_FLOOR = 8;

    /**
     * And how many before one row of a breakdown is drawn.
     *
     * ⚠️ LOWER THAN THE OVERALL FLOOR, DELIBERATELY, because a row is read
     * against its neighbours rather than on its own — "meetings run long,
     * writing does not" is a comparison, and a comparison survives a looser
     * sample than a single number offered as a fact about the reader.
     */
    public const CALIBRATION_ROW_FLOOR = 4;

    /** How many rows each breakdown draws. Enough to compare, few enough to scan. */
    public const CALIBRATION_ROWS = 5;

    /**
     * Everything `/tasks/stats` draws, for one reader.
     *
     * ⚠️ ISO MONDAY THROUGHOUT — owner decision, revising plan §3's earlier
     * "bars only" carve-out: the week bars now agree with the weekly goal and
     * the streak below rather than following the reader's own week start
     * (D13).
     *
     * @param int $adminId
     * @return array<string, mixed>
     */
    public function forAdmin(int $adminId): array
    {
        $counted = $this->counted($adminId);

        $days = $counted['days'];
        $weeks = $counted['weeks'];
        $today = $counted['today'];
        $weekStart = $counted['week_start'];
        $measured = $counted['measured'];
        $reached = $counted['reached'];

        // ⚠️ THE FRONT PAGE'S KEYS ARE THE SAME KEYS, not a subset drawn twice.
        // `goals`, `today`, `week`, `total`, `earned` and `tally` are one
        // answer each and this page draws all six of them too.
        return $counted['front'] + [
            'month' => self::sumSince($days, $today->copy()->startOfMonth()),
            'active_days' => count(array_filter($days, static fn (int $n): bool => $n > 0)),
            'best_day' => self::bestDay($days),
            'first_day' => self::firstDay($days),
            'daily_streak' => $counted['daily_streak'],
            'weekly_streak' => $counted['weekly_streak'],
            // ⚠️ THE CURRENT RUN HERE, where the badge family took the longest
            // — {@see summary()} makes the same split for the daily streak and
            // for the same reason: "you are on day nine" is a reason to close a
            // tenth, which "your best was thirty" is not.
            //
            // ⚠️ ALWAYS PRESENT, `$measured` OR NOT, unlike `badges` and `next`
            // below. Those are computed only when the reader is being measured,
            // because a number this service returns is a number some view can
            // draw; this one is real either way — a run of days that were
            // closed holds no target and nothing to be short of. WHERE it is
            // drawn is the template's call, and it draws it inside the streaks
            // card, so goals-off takes it away with the other two runs. The key
            // still arrives, so nothing on the page can reach for one that is
            // missing.
            'close_run' => $counted['close_run'],
            // ⚠️ AND ITS WEEKLY TWIN, phase W3, on every one of those terms —
            // always present, current here and longest in the badge, drawn
            // beside the other inside the streaks card. The two are ONE
            // comparison and the template draws them as one row: the same act
            // at the product's two scales, which is what makes them a pair and
            // the day/week goal streaks above them another.
            'week_close_run' => $counted['week_close_run'],
            'day_bars' => self::bars($days, $today, self::CHART_DAYS, TaskStreak::STEP_DAY),
            'week_bars' => self::bars($weeks, $weekStart, self::CHART_WEEKS, TaskStreak::STEP_WEEK),
            'spaces' => $this->spaceBreakdown($adminId),
            'punctuality' => $this->punctuality($adminId),
            // ⚠️ IT GOES WITH THE GOALS, and that is a judgement rather than an
            // obvious one. A calibration ratio is not a target — it is the
            // reader's own estimate against their own hours, and it is drawn as
            // a constant to multiply by rather than as a score. But it is still
            // a number ABOUT THEM, and somebody who asked not to be measured
            // asked for that. Showing a performance ratio to a reader who
            // opted out of performance measurement is the failure #9 exists to
            // prevent; they can turn goals back on and it returns.
            'calibration' => $measured
                ? $this->calibration($adminId)
                : self::noCalibration(),
            // ⚠️ AND THE BADGES GO WITH THE GOALS, all four families. Three of
            // them are measured against the target directly; the fourth counts
            // tasks, which is still a threshold somebody is being held to. A
            // wall with one family lit and three blank would be a worse answer
            // to "leave me alone" than no wall at all.
            'badges' => $measured ? TaskBadges::all($reached) : [],
            'next' => $measured ? TaskBadges::next($reached) : [],
            // ⚠️ IT IS NOT GATED ON `$measured`, unlike calibration and the
            // badges. Those two are the reader measured against a TARGET they
            // set; this is a record of hours they set aside and hours they
            // ticked, with no goal anywhere in it and nothing to be short of.
            // Somebody who turned goals off asked not to be scored, not to stop
            // being able to see their own week.
            'plan' => $this->plannedAgainstDone($adminId, $today),
        ];
    }

    // -------------------------------------------------------- for the screen

    /**
     * `forAdmin()`, shaped into what `StatsController::show()` sends the
     * React screen — every sentence, date, duration and number already a
     * finished string, and every percentage already an integer 0–100.
     *
     * ⚠️ THE FOURTEEN LOCALE-FORMATTING CALL SITES `stats.blade.php` USED TO
     * MAKE LIVE HERE NOW, not in the controller. A view drawing a React
     * screen prints what it is given and formats nothing — AGENTS.md's rule
     * for a sentence a screen cannot change before the server speaks again —
     * and `TaskStatsReport` is where the counts already are, so the `@php`
     * maths that turned a count into a bar height or a share moves with them
     * rather than being retyped a second time in the controller.
     *
     * ⚠️ `forAdmin()` ITSELF DOES NOT CHANGE. Twenty-odd tests read it raw
     * through `stats()`, and this method calls it once and reshapes the
     * answer rather than duplicating a single one of its reads.
     *
     * ⚠️ THREE KEYS ARE DELIBERATELY ABSENT: `labels`, `goalsHref` and
     * `planHref`. The first is a flat map of every string the screen needs
     * that this report has no numbers behind — `StatsController::show()`
     * builds it, the same shape `/system`'s controllers already build their
     * own `labels` in. The other two are routes, and a report has no request
     * to build one from.
     *
     * ⚠️ `calibration` AND `badges` ANSWER `null`, NOT `forAdmin()`'s OWN
     * `noCalibration()`/EMPTY-ARRAY SHAPES, WHEN GOALS ARE OFF. Those two
     * shapes exist so a caller that indexes into them mid-measurement never
     * hits an undefined key; the screen does not index into them at all in
     * that state; it drops the whole card, `stats.blade.php`'s own
     * `$goals['off']` branch moved from the template into the prop.
     *
     * @param int $adminId
     * @return array<string, mixed> {@see \resources\js\ui\app\StatsView} for
     *         the shape, minus `labels`, `goalsHref` and `planHref`.
     */
    public function forScreen(int $adminId): array
    {
        $stats = $this->forAdmin($adminId);
        $goals = $stats['goals'];
        $goalsOff = (bool) $goals['off'];
        $dailyStreak = $stats['daily_streak'];

        return [
            'empty' => (int) $stats['total'] < 1,
            'goalsOff' => $goalsOff,
            'streakChip' => $dailyStreak['current'] > 0
                ? trans_choice('app.home_streak_days', $dailyStreak['current'], ['count' => $dailyStreak['current']])
                : null,
            'tiles' => self::screenTiles($stats, $goals),
            'streaks' => $goalsOff ? [] : self::screenStreaks($stats),
            'rhythm' => self::screenRhythm($stats),
            'dayBars' => self::screenBars($stats['day_bars'], $goals, 'day'),
            'weekBars' => self::screenBars($stats['week_bars'], $goals, 'week'),
            'spaces' => self::screenSpaces($stats['spaces']),
            'punctuality' => self::screenPunctuality($stats['punctuality']),
            'calibration' => $goalsOff ? null : self::screenCalibration($stats['calibration']),
            'badges' => $goalsOff ? null : self::screenBadges($stats['badges'], $stats['next'], $stats['tally']),
            'plan' => self::screenPlan($stats['plan']),
        ];
    }

    /**
     * The four tiles, in the template's own order — the two with a goal
     * carry one, "this month" and "all time" have nothing to be measured
     * against and never did.
     *
     * @param array<string, mixed> $stats {@see forAdmin()}.
     * @param array<string, mixed> $goals {@see forAdmin()}'s own `goals` key.
     * @return array<int, array<string, mixed>>
     */
    private static function screenTiles(array $stats, array $goals): array
    {
        $goalsOff = (bool) $goals['off'];

        $specs = [
            ['key' => 'today', 'label' => 'app.stats_today', 'value' => (int) $stats['today'], 'goal' => $goalsOff ? null : (int) $goals['daily']],
            ['key' => 'week', 'label' => 'app.stats_week', 'value' => (int) $stats['week'], 'goal' => $goalsOff ? null : (int) $goals['weekly']],
            ['key' => 'month', 'label' => 'app.stats_month', 'value' => (int) $stats['month'], 'goal' => null],
            ['key' => 'total', 'label' => 'app.stats_total', 'value' => (int) $stats['total'], 'goal' => null],
        ];

        return array_map(static function (array $spec): array {
            $goal = $spec['goal'];
            $value = $spec['value'];

            return [
                'key' => $spec['key'],
                'value' => Formatter::number($value, 0),
                'label' => __($spec['label']),
                'goal' => $goal === null ? null : [
                    'met' => $value >= $goal,
                    'share' => min(100, (int) round(($value / max(1, $goal)) * 100)),
                    'ofGoal' => __('app.stats_of_goal', ['goal' => $goal]),
                    // ⚠️ COMPUTED WHETHER MET OR NOT. The view draws this only
                    // when `!met`, exactly as the template's own `@if` did —
                    // computing it here unconditionally is cheaper than a
                    // second branch and never surfaces on a met tile.
                    'toGo' => __('app.stats_goal_to_go', ['count' => $goal - $value]),
                ],
            ];
        }, $specs);
    }

    /**
     * The two streak pairs — day-against-week-goal, then the two rituals'
     * own runs — exactly the two `tasks-stats-row--pair` rows the template
     * drew, and no more of them: "two abreast, never three" is a rule about
     * markup this array shape now carries for free, since a screen with two
     * pairs cannot draw a third.
     *
     * @param array<string, mixed> $stats {@see forAdmin()}.
     * @return array<int, array<int, array<string, mixed>>>
     */
    private static function screenStreaks(array $stats): array
    {
        return [
            [
                self::streakTile('days', 'app.stats_streak_days', $stats['daily_streak'], 'fas fa-fire'),
                self::streakTile('weeks', 'app.stats_streak_weeks', $stats['weekly_streak'], 'fas fa-calendar-check'),
            ],
            [
                self::streakTile('closes', 'app.stats_streak_closes', $stats['close_run'], 'fas fa-moon'),
                self::streakTile('week_closes', 'app.stats_streak_week_closes', $stats['week_close_run'], 'fas fa-flag-checkered'),
            ],
        ];
    }

    /**
     * One streak tile — the current run as the big number, the longest as
     * the foot, the template's own shape for every one of the four runs it
     * drew this way.
     *
     * @param string $key
     * @param string $labelKey
     * @param array{current: int, longest: int, met: int, current_met: bool} $run
     * @param string $glyph
     * @return array<string, mixed>
     */
    private static function streakTile(string $key, string $labelKey, array $run, string $glyph): array
    {
        return [
            'key' => $key,
            'glyph' => $glyph,
            'value' => (string) $run['current'],
            'label' => __($labelKey),
            'best' => __('app.stats_streak_best', ['count' => $run['longest']]),
            'running' => $run['current'] > 0,
        ];
    }

    /**
     * The rhythm card's own aside and its two chart titles.
     *
     * @param array<string, mixed> $stats {@see forAdmin()}.
     * @return array<string, mixed>
     */
    private static function screenRhythm(array $stats): array
    {
        $bestDay = $stats['best_day'];

        return [
            'activeDays' => (string) $stats['active_days'],
            'since' => $stats['first_day'] === null
                ? null
                : __('app.stats_since', ['date' => Carbon::parse($stats['first_day'])->translatedFormat('j M Y')]),
            'daysTitle' => __('app.stats_last_days', ['count' => count($stats['day_bars'])]),
            'weeksTitle' => __('app.stats_last_weeks', ['count' => count($stats['week_bars'])]),
            'bestDay' => $bestDay === null ? null : [
                'date' => Carbon::parse($bestDay['day'])->translatedFormat('j M Y'),
                'tally' => (string) $bestDay['tally'],
            ],
        ];
    }

    /**
     * One rhythm chart's bars — the day chart or the week chart, told apart
     * by `$step` — each carrying its own height against ITS OWN chart's
     * peak, its own "met" flag, and the tooltip text the template built with
     * `$reads`.
     *
     * ⚠️ THE 6% FLOOR IS `bars()`'S OWN OUTPUT ROUNDED AGAIN, not a second
     * source of truth: `$tally` here is already the zero-filled series
     * {@see bars()} returns, so a quiet day is a real zero rather than a
     * missing key, and the floor only ever lifts a NON-ZERO tally off the
     * axis.
     *
     * @param array<int, array{key: string, tally: int}> $bars
     * @param array<string, mixed> $goals {@see forAdmin()}'s own `goals` key.
     * @param string $step `'day'` or `'week'` — the template's own
     *        discriminator for which chart this is, unrelated to
     *        {@see TaskStreak::STEP_DAY}/`STEP_WEEK`, which are day-counts
     *        `bars()` steps a date by rather than chart names.
     * @return array<int, array<string, mixed>>
     */
    private static function screenBars(array $bars, array $goals, string $step): array
    {
        $peak = max(1, max(array_column($bars, 'tally')));
        $goal = $goals['off']
            ? null
            : ($step === 'day' ? (int) $goals['daily'] : (int) $goals['weekly']);

        return array_map(static function (array $bar) use ($peak, $goal, $step): array {
            $tally = (int) $bar['tally'];
            $at = Carbon::parse($bar['key']);

            // ⚠️ ISO SUNDAY, EXPLICITLY — the week bars stay ISO Monday
            // throughout (D13, owner decision), and `$bar['key']` is already
            // that Monday; a bare `endOfWeek()` would read Carbon's ambient
            // locale default instead of agreeing with it.
            $reads = $step === 'day'
                ? $at->translatedFormat('D j M')
                : $at->translatedFormat('j M') . ' – '
                    . $at->copy()->endOfWeek(Carbon::SUNDAY)->translatedFormat('j M');

            return [
                'key' => $bar['key'],
                'tally' => $tally > 0 ? (string) $tally : '',
                'height' => $tally < 1 ? 0 : max(6, (int) round(($tally / $peak) * 100)),
                'met' => $goal !== null && $tally >= $goal,
                'label' => $step === 'day' ? $at->translatedFormat('D') : $at->translatedFormat('j/n'),
                'title' => $reads . ' — ' . $tally,
            ];
        }, $bars);
    }

    /**
     * The "where the work was" card — named boards first, the one unnamed
     * "elsewhere" bucket last, both scaled against `$wherePeak`'s share of
     * the taller of the two.
     *
     * ⚠️ THE GLYPH FALLBACK IS THE TEMPLATE'S OWN, not `SpaceGlyph`'s. The
     * report already ran every named row through {@see SpaceGlyph::payload()},
     * which never actually answers an empty `icon` — but the template
     * double-guarded it with `?: 'fas fa-table-columns'` and this keeps that
     * belt-and-braces rather than deleting a guard on the strength of reading
     * the class that feeds it.
     *
     * @param array{named: array<int, array<string, mixed>>, elsewhere: int} $spaces
     * @return array<string, mixed>
     */
    private static function screenSpaces(array $spaces): array
    {
        $named = $spaces['named'];
        $elsewhere = (int) $spaces['elsewhere'];

        $wherePeak = max(1, $elsewhere, ...array_column($named, 'tally'));

        $rows = array_map(static function (array $space) use ($wherePeak): array {
            $tally = (int) $space['tally'];

            return [
                'id' => (int) $space['id'],
                'name' => (string) $space['name'],
                'href' => space_path($space),
                'color' => $space['color'],
                'glyph' => $space['icon'] ?: 'fas fa-table-columns',
                'tally' => (string) $tally,
                'share' => max(4, (int) round(($tally / $wherePeak) * 100)),
            ];
        }, $named);

        return [
            'named' => $rows,
            'elsewhere' => $elsewhere > 0 ? [
                'tally' => (string) $elsewhere,
                'share' => max(4, (int) round(($elsewhere / $wherePeak) * 100)),
            ] : null,
        ];
    }

    /**
     * The "on time" card — the split bar's two shares, and the three-item
     * legend beneath it, sent even where `!dated` so the view has a legend
     * shape to hide rather than one to build.
     *
     * @param array{on_time: int, late: int, undated: int} $punctuality
     * @return array<string, mixed>
     */
    private static function screenPunctuality(array $punctuality): array
    {
        $onTime = (int) $punctuality['on_time'];
        $late = (int) $punctuality['late'];
        $undated = (int) $punctuality['undated'];
        $dated = $onTime + $late;

        return [
            'dated' => $dated >= 1,
            'onTimeShare' => $dated >= 1 ? (int) round(($onTime / $dated) * 100) : 0,
            'lateShare' => $dated >= 1 ? (int) round(($late / $dated) * 100) : 0,
            'legend' => [
                ['key' => 'on_time', 'value' => (string) $onTime, 'label' => __('app.stats_on_time')],
                ['key' => 'late', 'value' => (string) $late, 'label' => __('app.stats_late')],
                ['key' => 'undated', 'value' => (string) $undated, 'label' => __('app.stats_undated')],
            ],
        ];
    }

    /**
     * The calibration card — the "not enough yet" sentence pair, or the
     * headline, the ratio sentence and every breakdown with a row to show.
     *
     * ⚠️ ONLY CALLED WHERE GOALS ARE ON. `forScreen()` sends `null` for the
     * whole card otherwise, the same branch the template took with
     * `$goals['off']` — this method never sees the off state at all.
     *
     * @param array<string, mixed> $calibration {@see calibration()} or
     *        {@see noCalibration()}.
     * @return array<string, mixed>
     */
    private static function screenCalibration(array $calibration): array
    {
        if (!$calibration['enough']) {
            return [
                'enough' => false,
                'waiting' => __('app.stats_calibration_waiting', [
                    'have' => $calibration['tasks'],
                    'floor' => $calibration['floor'],
                ]),
                'whatCounts' => __('app.stats_calibration_what_counts'),
                'headline' => null,
                'ratio' => null,
                'sample' => null,
                'breakdowns' => [],
            ];
        }

        $tasks = (int) $calibration['tasks'];
        $averageEstimate = (int) round($calibration['estimated'] / max(1, $tasks));
        $averageActual = (int) round($calibration['actual'] / max(1, $tasks));
        $ratio = (float) $calibration['ratio'];
        // ⚠️ A BAND, NOT A BOUNDARY — the template's own note: 1.04 and 0.97
        // read as the same "about right", and flipping the sentence between
        // two readings a week apart would report noise as a change in the
        // reader.
        $aboutRight = $ratio >= 0.9 && $ratio <= 1.1;
        $measuredTasks = (int) $calibration['measured_tasks'];

        return [
            'enough' => true,
            'waiting' => null,
            'whatCounts' => null,
            'headline' => __('app.stats_calibration_headline', [
                'estimate' => TimeAmount::format($averageEstimate),
                'actual' => TimeAmount::format($averageActual),
            ]),
            'ratio' => $aboutRight
                ? __('app.stats_calibration_about_right')
                : __('app.stats_calibration_ratio', ['ratio' => number_format($ratio, 2)]),
            // ⚠️ ONE STRING, SPACE-JOINED, exactly as the template printed the
            // two `trans_choice()` calls side by side — the sample is named
            // rather than split into two ratios, {@see calibration()}'s own
            // reason, and splitting it into two props here would let a view
            // draw them on two lines the product never asked for.
            'sample' => trans_choice('app.stats_calibration_sample', $tasks, ['count' => $tasks])
                . ' ' . trans_choice('app.stats_calibration_timed', $measuredTasks, ['count' => $measuredTasks]),
            'breakdowns' => self::screenCalibrationBreakdowns($calibration),
        ];
    }

    /**
     * The by-board and by-label breakdowns — only the ones with a row to
     * draw, the template's own `!empty($breakdown['rows'])` guard.
     *
     * @param array<string, mixed> $calibration {@see calibration()}.
     * @return array<int, array<string, mixed>>
     */
    private static function screenCalibrationBreakdowns(array $calibration): array
    {
        $breakdowns = [];

        foreach ([
            ['key' => 'spaces', 'rows' => $calibration['spaces'], 'title' => 'app.stats_calibration_by_space', 'note' => null],
            ['key' => 'labels', 'rows' => $calibration['labels'], 'title' => 'app.stats_calibration_by_label', 'note' => 'app.stats_calibration_label_note'],
        ] as $breakdown) {
            if ($breakdown['rows'] === []) {
                continue;
            }

            $breakdowns[] = [
                'key' => $breakdown['key'],
                'title' => __($breakdown['title']),
                'rows' => array_map(static fn (array $row): array => [
                    'name' => (string) $row['name'],
                    'figure' => '×' . number_format($row['ratio'], 2),
                    'from' => trans_choice('app.stats_calibration_from', $row['tasks'], ['count' => $row['tasks']]),
                ], $breakdown['rows']),
                'note' => $breakdown['note'] === null ? null : __($breakdown['note']),
            ];
        }

        return $breakdowns;
    }

    /**
     * The badges card — the tally beside the heading, the "next up" strip,
     * and the whole wall in {@see TaskBadges::all()}'s own order.
     *
     * ⚠️ ONLY CALLED WHERE GOALS ARE ON, the same rule {@see screenCalibration()}
     * states.
     *
     * @param array<int, array<string, mixed>> $badges {@see TaskBadges::all()}.
     * @param array<int, array<string, mixed>> $next {@see TaskBadges::next()}.
     * @param array{earned: int, total: int} $tally {@see TaskBadges::tally()}.
     * @return array<string, mixed>
     */
    private static function screenBadges(array $badges, array $next, array $tally): array
    {
        return [
            'tally' => __('app.stats_badges_tally', ['earned' => $tally['earned'], 'total' => $tally['total']]),
            'next' => array_map(static fn (array $badge): array => [
                'key' => $badge['key'],
                'family' => $badge['family'],
                'glyph' => $badge['glyph'],
                'name' => self::badgeName($badge),
                'share' => min(100, (int) round(($badge['value'] / max(1, $badge['threshold'])) * 100)),
                'foot' => __('app.badge_locked', ['count' => $badge['remaining']]),
            ], $next),
            'all' => array_map(static fn (array $badge): array => [
                'key' => $badge['key'],
                'family' => $badge['family'],
                'glyph' => $badge['glyph'],
                'name' => self::badgeName($badge),
                'earned' => (bool) $badge['earned'],
            ], $badges),
        ];
    }

    /**
     * One badge's name, in the reader's language — the template's own
     * `$badgeName` closure.
     *
     * ⚠️ `:count` IS THE THRESHOLD, NOT THE READER'S OWN NUMBER. "100 tasks
     * finished" is the badge's NAME and does not change with who is looking
     * at it — interpolating the reader's tally would rename the badge on
     * every load and make two people's screens disagree about what the same
     * award is called.
     *
     * @param array<string, mixed> $badge
     * @return string
     */
    private static function badgeName(array $badge): string
    {
        return __('app.badge_' . $badge['family'], ['count' => $badge['threshold']]);
    }

    /**
     * The "hours you set aside" card — the one section on the page not gated
     * on goals, and the one whose own `ok`/`peak` decide a THIRD shape below
     * `forAdmin()`'s two: unreadable, readable-but-empty, or a chart.
     *
     * @param array{ok: bool, days: array<int, array{key: string, planned: int, done: int, logged: int}>, peak: int, planned: int, done: int, logged: int, has_logged: bool} $plan
     *        {@see plannedAgainstDone()}.
     * @return array<string, mixed>
     */
    private static function screenPlan(array $plan): array
    {
        if (!$plan['ok']) {
            return [
                'ok' => false,
                'empty' => false,
                'aside' => null,
                'title' => null,
                'series' => [],
                'days' => [],
                'legend' => [],
            ];
        }

        $planned = (int) $plan['planned'];
        $done = (int) $plan['done'];
        $peak = (int) $plan['peak'];

        // ⚠️ DRAWN WHETHER THE CHART IS OR NOT — the template's own `<h2>`
        // condition (`$plan['ok'] && $plan['planned'] > 0`) sits above the
        // three-way branch on `peak`, not inside it.
        $aside = $planned > 0 ? [
            'planned' => TimeAmount::format($planned),
            'done' => TimeAmount::format($done),
        ] : null;

        if ($peak < 1) {
            return [
                'ok' => true,
                'empty' => true,
                'aside' => $aside,
                'title' => null,
                'series' => [],
                'days' => [],
                'legend' => [],
            ];
        }

        $planPeak = max(1, $peak);
        // A third bar nobody has earned is not drawn at all — the template's
        // own rule: a reader who has never logged from a block would
        // otherwise get a flat line on the floor of every column.
        $series = $plan['has_logged'] ? ['planned', 'done', 'logged'] : ['planned', 'done'];

        $days = array_map(static function (array $bar) use ($series, $planPeak): array {
            $at = Carbon::parse($bar['key']);
            $reads = $at->translatedFormat('D j M');

            $title = $reads . ' — ' . implode(' · ', array_map(
                static fn (string $key): string => __('app.stats_plan_' . $key) . ' ' . TimeAmount::format((int) $bar[$key]),
                $series
            ));

            return [
                'key' => $bar['key'],
                'tally' => $bar['planned'] > 0 ? TimeAmount::format((int) $bar['planned']) : '',
                'title' => $title,
                'label' => $at->translatedFormat('D'),
                'fills' => array_map(
                    static fn (string $key): int => $bar[$key] < 1 ? 0 : max(6, (int) round(($bar[$key] / $planPeak) * 100)),
                    $series
                ),
            ];
        }, $plan['days']);

        $legend = array_map(static fn (string $key): array => [
            'key' => $key,
            'value' => TimeAmount::format((int) $plan[$key]),
            'label' => __('app.stats_plan_' . $key),
        ], $series);

        return [
            'ok' => true,
            'empty' => false,
            'aside' => $aside,
            'title' => __('app.stats_last_days', ['count' => count($plan['days'])]),
            'series' => $series,
            'days' => $days,
            'legend' => $legend,
        ];
    }

    /**
     * Hours planned, hours ticked, and hours logged from a plan — a fortnight
     * of them.
     *
     * Wave 2 of dev-docs/proposals/2026-08-27-tasks-time-blocks-design.md: the
     * "planned-vs-done bars beside the completion charts" its Later waves
     * section names. The rest of this class counts TASKS; this counts MINUTES,
     * which is why it is its own panel rather than a third series in the rhythm
     * chart — a bar of four completions next to a bar of 240 minutes shares
     * nothing but an axis.
     *
     * ⚠️ IT IS THE ONE READ IN THIS CLASS THAT NEVER THROWS — twice over, and
     * the two guards are separate on purpose (see the body). The split is
     * deliberate rather than a softening of {@see forAdmin()}'s posture. That
     * posture — "a stats page silently drawing noughts would be worse than one
     * that fails" — is about the page's SUBJECT: completions, out of tables
     * that have existed since the product shipped. `task_time_blocks` and
     * `task_time_entries.block_id` arrive in this very wave, and a deploy
     * checks out code before it migrates — so unguarded, this one section would
     * take the whole page down for everybody during that window, over an
     * addition none of the twelve other answers depend on. It reports
     * `ok => false` and the template says so in a sentence; it does not draw
     * noughts, which is the thing the posture actually forbids.
     *
     * ⚠️ THE THIRD FIGURE IS BUCKETED BY THE ENTRY'S OWN `entry_date`, NOT BY
     * THE BLOCK'S DATE, and that is a judgement rather than a shortcut. The
     * offer that files these entries already sets `entry_date` to the block's
     * day (a morning ticked off in the evening is still that morning's work),
     * so the two normally agree — but the reader may afterwards CORRECT the
     * entry's date, and when they do, the day they corrected it to is the day
     * they are telling the product the work happened. A join back to the block
     * would quietly overrule them, and would disagree with every other reader
     * of `task_time_entries`, all of which bucket by `entry_date`.
     *
     * ⚠️ AND IT COUNTS ENTRIES THAT NAME A BLOCK, NOT ALL LOGGED TIME. It is a
     * third bar about the same subject — how much of the plan actually turned
     * into a record — and folding in minutes typed against no plan would make
     * it a fourth question drawn as though it were this one. Where the column
     * has never been used it is absent from the answer entirely rather than
     * drawn as a row of noughts.
     *
     * @param int $adminId
     * @param Carbon $today The caller's clock, already read once.
     * @return array{ok: bool, days: array<int, array{key: string, planned: int, done: int, logged: int}>, peak: int, planned: int, done: int, logged: int, has_logged: bool}
     */
    public function plannedAgainstDone(int $adminId, Carbon $today): array
    {
        $from = $today->copy()->subDays(self::CHART_DAYS - 1)->format('Y-m-d');
        $to = $today->format('Y-m-d');

        // ⚠️ TWO GUARDS, NOT ONE, BECAUSE THEY FAIL AT DIFFERENT MOMENTS. A
        // shared `try` made the likelier half-migrated window — the table there
        // and the COLUMN not, which is how `artisan migrate` aborting part-way
        // leaves an instance — cost the whole panel, including the two bars that
        // read nothing but `task_time_blocks` and would have drawn perfectly.
        // Without the blocks there is no panel to draw; without the column there
        // is a panel with two bars, which is the truth about that instance.
        try {
            $blocks = app(TaskTimeBlockService::class)->plannedByDay($adminId, $from, $to);
        } catch (Throwable $e) {
            return self::noPlan();
        }

        try {
            $logged = $this->loggedFromBlocks($adminId, $from, $to);
        } catch (Throwable $e) {
            // No column, no third bar — and `has_logged` below is false, so the
            // series is not drawn flat on the floor of every column either.
            $logged = [];
        }

        $days = [];
        $peak = 0;
        $totals = ['planned' => 0, 'done' => 0, 'logged' => 0];

        // ⚠️ THE ZEROES ARE THE CHART, {@see bars()}'s own rule: a fortnight
        // drawn only from the days that have something in them would put
        // Monday next to Friday and call it a week.
        for ($back = self::CHART_DAYS - 1; $back >= 0; $back--) {
            $key = $today->copy()->subDays($back)->format('Y-m-d');

            $row = [
                'key' => $key,
                'planned' => (int) ($blocks[$key]['planned'] ?? 0),
                'done' => (int) ($blocks[$key]['done'] ?? 0),
                'logged' => (int) ($logged[$key] ?? 0),
            ];

            // ⚠️ THE PEAK IS OVER ALL THREE SERIES, so the bars in one column
            // are read against each other. Scaling "done" to its own peak would
            // draw a day where half the plan was ticked as a full bar beside a
            // full bar, which is the opposite of what the panel is for.
            $peak = max($peak, $row['planned'], $row['done'], $row['logged']);

            foreach (['planned', 'done', 'logged'] as $series) {
                $totals[$series] += $row[$series];
            }

            $days[] = $row;
        }

        return [
            'ok' => true,
            'days' => $days,
            'peak' => $peak,
            'planned' => $totals['planned'],
            'done' => $totals['done'],
            'logged' => $totals['logged'],
            // Whether the third bar has anything to say at all. A reader who
            // has never logged from a block gets two bars rather than a third
            // one flat on the floor of every column.
            'has_logged' => $totals['logged'] > 0,
        ];
    }

    /**
     * The shape {@see plannedAgainstDone()} answers with when it cannot read.
     *
     * ⚠️ EVERY KEY, EXACTLY, for the reason {@see noRun()} and
     * {@see noCalibration()} give: the view indexes into this, and a narrower
     * array would turn a quiet sentence into an undefined-index on the page it
     * was written to protect. `ok` is the one the template branches on.
     *
     * @return array{ok: bool, days: array<int, array{key: string, planned: int, done: int, logged: int}>, peak: int, planned: int, done: int, logged: int, has_logged: bool}
     */
    private static function noPlan(): array
    {
        return [
            'ok' => false,
            'days' => [],
            'peak' => 0,
            'planned' => 0,
            'done' => 0,
            'logged' => 0,
            'has_logged' => false,
        ];
    }

    /**
     * Minutes this reader logged AGAINST A BLOCK, per day.
     *
     * ⚠️ THE WINDOW IS COMPARED FORGIVINGLY AT BOTH ENDS, and that is not
     * defensive habit. `entry_date` carries a `date:Y-m-d` cast, so a row
     * written through the model holds a bare `Y-m-d` — but MySQL's DATE column
     * and SQLite's text column do not have to hand back the same shape, and a
     * row written by anything that did not go through the model (a fixture, an
     * import, a console) can hold `Y-m-d H:i:s`. `>= from` and
     * `<= to 23:59:59` are true of both spellings on both engines, where a bare
     * `<= to` silently drops the last day of the window on one of them. The
     * bucketing then takes ten characters, {@see dailyCounts()}'s own substr.
     *
     * ⚠️ AND NO `whereDate()`, the rule TaskTimeBlockService states at length:
     * a cast function wrapped around the column diverges between the two
     * engines, and the suite runs SQLite while production runs MySQL.
     *
     * @param int $adminId
     * @param string $fromYmd
     * @param string $toYmd
     * @return array<string, int> Minutes, keyed `Y-m-d`.
     */
    private function loggedFromBlocks(int $adminId, string $fromYmd, string $toYmd): array
    {
        // access-checked: `user_id = $adminId` IS the scope — every row is a
        // claim about this very admin's day, so there is no other reader to
        // narrow it to. Dates and minutes come back and nothing else.
        $rows = DB::table('time_entries')
            ->where('user_id', $adminId)
            ->whereNotNull('block_id')
            ->whereNull('deleted_at')
            ->where('entry_date', '>=', $fromYmd)
            ->where('entry_date', '<=', $toYmd . ' 23:59:59')
            ->groupBy('entry_date')
            ->selectRaw('entry_date, SUM(minutes) AS logged')
            ->get();

        $byDay = [];

        foreach ($rows as $row) {
            $day = substr((string) $row->entry_date, 0, 10);

            if ($day !== '') {
                // ⚠️ SUMMED RATHER THAN ASSIGNED. Two spellings of the same day
                // — `2026-08-28` and `2026-08-28 00:00:00` — group as two rows
                // in SQL and are one day here; assigning would silently keep
                // whichever the engine returned last.
                $byDay[$day] = ($byDay[$day] ?? 0) + (int) $row->logged;
            }
        }

        return $byDay;
    }

    /**
     * What both pages count: the reader's own closures, and what they mean.
     *
     * ⚠️ IT READS `task_events` AND THE GOALS ROW AND NOTHING ELSE. That is the
     * whole point of it being its own method: {@see summary()} draws a card
     * from these numbers on EVERY front-page load, and before this existed it
     * got them by calling {@see forAdmin()} — so each Home render also ran the
     * per-space breakdown, the punctuality counts and the calibration join over
     * `task_time_entries`, threw all three away, and handed the card a nought
     * for any of them that failed. An instance without the calibration column
     * yet drew an empty streak card and no error anywhere.
     *
     * @param int $adminId
     * @return array<string, mixed>
     */
    private function counted(int $adminId): array
    {
        $goals = app(TaskGoals::class)->forAdmin($adminId);
        $days = $this->dailyCounts($adminId);
        // ⚠️ ISO MONDAY, ALWAYS, FOR THE WHOLE REPORT — owner decision:
        // the week bars, the weekly goal and the streak all key into this by
        // `$weekStart`'s own Monday format, and `TaskWeekCloseService`'s
        // ledger, which the streak shares a table with, refuses anything
        // that is not one (D13). Plan §3's earlier "bars only" carve-out is
        // reverted; `$weeks`/`$weekStart` feed every one of the three now.
        $weeks = self::weekly($days);

        $today = Carbon::now()->startOfDay();
        $weekStart = $today->copy()->startOfWeek(Carbon::MONDAY);

        // ⚠️ NOT COMPUTED AT ALL FOR A READER WHO HAS TURNED GOALS OFF, rather
        // than computed and left undrawn. A number this service returns is a
        // number some view can draw, and "the template happens not to print it"
        // is not the same promise as "it is not there". The history below is
        // untouched: what comes off is the TARGET and every comparison against
        // it, never the record of what somebody actually did.
        $measured = !$goals['off'];

        $dailyStreak = $measured
            ? TaskStreak::measure(
                $days,
                $goals['daily'],
                $today->format('Y-m-d'),
                TaskStreak::STEP_DAY,
                // ⚠️ THE ALLOWANCE IS THE DAILY STREAK'S ALONE. It is set in
                // days a week, and a "grace week" on the weekly run below is
                // not a thing anybody asked for — the caller answering nought
                // is what keeps TaskStreak from having to invent a rule for it.
                $goals['grace']
            )
            : self::noRun();

        $weeklyStreak = $measured
            ? TaskStreak::measure(
                $weeks,
                $goals['weekly'],
                $weekStart->format('Y-m-d'),
                TaskStreak::STEP_WEEK
            )
            : self::noRun();

        // ⚠️ THE SHUTDOWN RITUAL'S OWN RUN — phase S3 of
        // dev-docs/proposals/2026-08-28-tasks-shutdown-ritual-design.md.
        //
        // ⚠️ IT IS COUNTED HERE RATHER THAN IN forAdmin(), WHICH COSTS THE
        // FRONT PAGE ONE QUERY, and that is a deliberate trade rather than an
        // oversight of this method's own docblock. `$reached` is what the badge
        // wall AND the front page's badge card are both built from, so a
        // `closes` number added after `counted()` would leave the card saying
        // the family is unearned while the Stats page said it was earned — one
        // fact, two answers, which is the failure this class keeps arguing
        // against. What the docblock above objects to is the per-space
        // breakdown, the punctuality counts and the calibration join, three
        // heavy reads whose answers Home throws away; this is one indexed
        // single-table pluck over `UNIQUE(user_id, day)` whose answer Home
        // draws.
        //
        // ⚠️ AND IT IS GUARDED INSIDE THE SERVICE, so an instance whose S1
        // migration has not landed draws the family locked rather than taking
        // the page down. {@see TaskDayCloseService::runsOf()}.
        $closeRun = app(TaskDayCloseService::class)->runsOf($adminId, $today->format('Y-m-d'));

        // ⚠️ THE WEEKLY BOOKEND'S OWN RUN — phase W3 of
        // dev-docs/proposals/2026-08-28-tasks-weekly-bookend-design.md. Every
        // word of the three notes above applies here unchanged: counted in this
        // method so the front page's badge card and the Stats wall are built
        // from ONE `$reached`, guarded inside the service so an unmigrated
        // instance draws the family locked, and one indexed single-table pluck
        // over `UNIQUE(user_id, monday)` — one row per CLOSED WEEK, so it is
        // the cheaper of the two by a factor of seven.
        //
        // ⚠️ `PlannerWeek::mondayOf()` AND NOT `$weekStart`, though the two agree
        // today. `$weekStart` is `Carbon::startOfWeek()`, whose first day is a
        // setting; `runsOf()` refuses anything that is not a Monday and answers
        // nought when refused, so a locale or a `setWeekStartsAt()` anywhere in
        // the application would take this family away silently rather than
        // loudly. `mondayOf()` steps back by ISO-8601 `N` and cannot be
        // configured out from under it — the family canon W1 and W2 both keep.
        // Both arguments are today because there is no other day in play here:
        // `mondayOf()` takes a fallback for the planner's `?day=`, and this
        // caller's date is already real.
        $todayYmd = $today->format('Y-m-d');

        $weekCloseRun = app(TaskWeekCloseService::class)
            ->runsOf($adminId, PlannerWeek::mondayOf($todayYmd, $todayYmd));

        $reached = [
            'total' => array_sum($days),
            // ⚠️ THE LONGEST RUN, NOT THE CURRENT ONE. A badge that a single
            // quiet week could take back is a punishment, not an award — see
            // the note on TaskBadges::all().
            'streak' => $dailyStreak['longest'],
            'weeks' => $weeklyStreak['longest'],
            'goal_days' => $dailyStreak['met'],
            // Same rule, same reason: the ritual's badge is the best run there
            // has ever been, and the TILE beside it draws the current one.
            'closes' => $closeRun['longest'],
            'week_closes' => $weekCloseRun['longest'],
        ];

        return [
            'goals' => $goals,
            'days' => $days,
            'weeks' => $weeks,
            'today' => $today,
            'week_start' => $weekStart,
            'measured' => $measured,
            'daily_streak' => $dailyStreak,
            'weekly_streak' => $weeklyStreak,
            'close_run' => $closeRun,
            'week_close_run' => $weekCloseRun,
            'reached' => $reached,
            // The keys the front page's card draws, already in the shape both
            // callers hand on.
            'front' => [
                'goals' => $goals,
                'today' => $days[$today->format('Y-m-d')] ?? 0,
                'week' => $weeks[$weekStart->format('Y-m-d')] ?? 0,
                'total' => $reached['total'],
                'earned' => $measured ? TaskBadges::earned($reached) : [],
                'tally' => $measured ? TaskBadges::tally($reached) : ['earned' => 0, 'total' => 0],
            ],
        ];
    }

    /**
     * A streak that is not being measured.
     *
     * ⚠️ THE SHAPE {@see TaskStreak::measure()} RETURNS, exactly, because every
     * reader of it indexes into it. Answering with something shorter would move
     * the failure from this class to whichever view reached for a key next.
     *
     * @return array{current: int, longest: int, met: int, current_met: bool}
     */
    private static function noRun(): array
    {
        return ['current' => 0, 'longest' => 0, 'met' => 0, 'current_met' => false];
    }

    /**
     * A calibration that is not being drawn.
     *
     * ⚠️ THE SHAPE {@see calibration()} RETURNS, exactly, for the reason
     * {@see noRun()} gives: every reader of it indexes into it, and answering
     * with something narrower moves the failure to whichever view reached for a
     * key next.
     *
     * @return array<string, mixed>
     */
    private static function noCalibration(): array
    {
        return [
            'enough' => false,
            'floor' => self::CALIBRATION_FLOOR,
            'tasks' => 0,
            'estimated' => 0,
            'actual' => 0,
            'ratio' => null,
            'measured_tasks' => 0,
            'spaces' => [],
            'labels' => [],
        ];
    }

    /**
     * The short version the front page's badge card draws.
     *
     * ⚠️ IT NEVER THROWS, and the front page is why. A card whose table is not
     * there yet must be an empty card, not a 500 that costs the reader every
     * other answer on the page — the rule {@see OverviewDigest} states for its
     * own two young tables. `forAdmin()` above is NOT guarded: it backs a page
     * whose entire subject is these numbers, and a stats page silently drawing
     * noughts would be worse than one that fails.
     *
     * ⚠️ AND IT COUNTS THROUGH {@see counted()}, NOT THROUGH `forAdmin()`. The
     * catch below cannot tell which query failed, so every table the stats page
     * touches used to be a table that could empty this card — a card whose own
     * two answers were sitting there computed. The narrower call is what keeps
     * the guard honest: what it swallows now is a failure to count THESE
     * numbers.
     *
     * @param int $adminId
     * @return array{goals: array{daily: int, weekly: int, chosen: bool}, today: int, week: int, total: int, streak: int, earned: array<int, array<string, mixed>>, tally: array{earned: int, total: int}, ok: bool}
     */
    public function summary(int $adminId): array
    {
        try {
            $counted = $this->counted($adminId);
        } catch (Throwable $e) {
            $defaults = TaskGoals::defaults();

            return [
                // ⚠️ THE WHOLE SHAPE forAdmin() ANSWERS WITH, including `off`
                // and `grace`. The card indexes into this, and a failure that
                // returned a narrower array would turn a quiet empty card into
                // an undefined-index on the page it was written to protect.
                'goals' => [
                    'daily' => $defaults['daily'],
                    'weekly' => $defaults['weekly'],
                    'off' => false,
                    'grace' => 0,
                    'chosen' => false,
                ],
                'today' => 0,
                'week' => 0,
                'total' => 0,
                'streak' => 0,
                'earned' => [],
                'tally' => ['earned' => 0, 'total' => 0],
                'ok' => false,
            ];
        }

        return $counted['front'] + [
            // ⚠️ THE CURRENT RUN HERE, where the badges use the longest. The
            // card is about today — "you are on day nine" is a reason to close
            // a tenth task, which "your best was thirty" is not.
            'streak' => $counted['daily_streak']['current'],
            'ok' => true,
        ];
    }

    /**
     * How many tasks this admin closed on each day they closed any.
     *
     * ⚠️ GROUPED IN SQL, NOT IN PHP, and the row count is what makes that
     * right: one row per DAY the reader was active, so a decade of daily work
     * is under four thousand rows where the events themselves could be tens of
     * thousands. `DATE()` is spelled the same in MySQL and in SQLite, which is
     * the only pair this application runs on.
     *
     * ⚠️ NO WINDOW. The whole history is read because "longest streak" is a
     * question about all of it — a bounded read would answer "longest streak in
     * the last year" while the page said otherwise.
     *
     * ⚠️ AND THE APP'S CLOCK IS THE DAY BOUNDARY. Laravel writes timestamps in
     * `config('app.timezone')` (Europe/Rome here), so `DATE()` on the stored
     * value is already the local day and needs no conversion. An instance
     * storing UTC would need one; nothing in this repository does.
     *
     * @param int $adminId
     * @return array<string, int> `Y-m-d` => tasks closed, ascending by date.
     */
    public function dailyCounts(int $adminId): array
    {
        // access-checked: every row is a completion by this very admin, and
        // nothing selected here is a title, a name or an id — only a date and
        // how many. See the class comment.
        $rows = DB::table('activity')
            ->join('tasks', 'tasks.id', '=', 'activity.task_id')
            ->where('activity.event_type', 'completed')
            ->where('activity.user_id', $adminId)
            ->whereNull('tasks.deleted_at')
            ->groupBy('day')
            ->orderBy('day')
            ->selectRaw('DATE(activity.created_at) AS day, COUNT(*) AS tally')
            ->get();

        $counts = [];

        foreach ($rows as $row) {
            // ⚠️ SUBSTR, NOT THE RAW VALUE. MySQL's DATE() answers `2026-08-25`
            // and SQLite's answers the same — but a driver configured to return
            // dates as objects, or a legacy row whose timestamp is stored as a
            // datetime string, would hand back something longer. Ten characters
            // is the key either way.
            $day = substr((string) $row->day, 0, 10);

            if ($day !== '') {
                $counts[$day] = (int) $row->tally;
            }
        }

        return $counts;
    }

    /**
     * The same series, bucketed into weeks.
     *
     * ⚠️ ISO MONDAY, EXPLICITLY — never Carbon's ambient locale default
     * (`en` reads Sunday, which is not this product's default anywhere
     * else). {@see TaskStreak} is handed the buckets already made precisely
     * so it never has to decide a first day itself, and every one of this
     * report's three week-shaped answers (bars, weekly goal, streak) reads
     * this same dict now — D13, owner decision reverting plan §3's earlier
     * "bars only" carve-out.
     *
     * @param array<string, int> $days
     * @return array<string, int> The `Y-m-d` a week starts on => tasks closed.
     */
    public static function weekly(array $days): array
    {
        $weeks = [];

        foreach ($days as $day => $tally) {
            $start = Carbon::parse($day)->startOfWeek(Carbon::MONDAY)->format('Y-m-d');
            $weeks[$start] = ($weeks[$start] ?? 0) + (int) $tally;
        }

        ksort($weeks);

        return $weeks;
    }

    /**
     * Which of this reader's spaces the work was on.
     *
     * ⚠️ SCOPED, UNLIKE EVERYTHING ELSE IN THIS CLASS, because it is the one
     * method that returns a NAME. A reader taken off a private board keeps the
     * completions they made on it — those are theirs — but must not be told
     * what the board is called any more. So the counts are grouped by space,
     * the ones this reader can still open are named, and everything else is
     * summed into one unnamed bucket the view calls "elsewhere".
     *
     * ⚠️ `tasks.space_id`, THE HOME BOARD, and not `task_space_links`. A task
     * listed on three boards would otherwise be counted three times and the
     * shares would not add up to the total beside them.
     *
     * @param int $adminId
     * @return array{named: array<int, array{id: int, name: string, color: string|null, icon: string|null, tally: int}>, elsewhere: int}
     */
    public function spaceBreakdown(int $adminId): array
    {
        $visible = app(TaskAccessService::class)->visibleSpaceIds($adminId);
        $allowed = array_flip(array_map('intval', $visible));

        // access-checked: the read is deliberately unscoped and the ACCESS RULE
        // IS APPLIED TO WHAT IS RETURNED, which is the posture TaskUsageReport
        // takes and the only one that answers this question honestly. Every row
        // is a completion by this very admin, so the COUNTS are theirs whatever
        // has happened to the board since; `$allowed` above is what decides
        // which of them may still be NAMED, and everything else is summed into
        // one unnamed bucket. Scoping the query instead would silently drop the
        // work rather than anonymise it, and the shares would stop adding up to
        // the total the page states beside them.
        $rows = DB::table('activity')
            ->join('tasks', 'tasks.id', '=', 'activity.task_id')
            ->leftJoin('spaces', 'spaces.id', '=', 'tasks.space_id')
            ->where('activity.event_type', 'completed')
            ->where('activity.user_id', $adminId)
            ->whereNull('tasks.deleted_at')
            ->groupBy('tasks.space_id', 'spaces.name', 'spaces.color', 'spaces.icon')
            ->orderByDesc('tally')
            ->selectRaw(
                'tasks.space_id AS space_id, spaces.name AS name,'
                . ' spaces.color AS color, spaces.icon AS icon, COUNT(*) AS tally'
            )
            ->get();

        $named = [];
        $elsewhere = 0;

        foreach ($rows as $row) {
            $spaceId = (int) $row->space_id;
            $tally = (int) $row->tally;

            if (!isset($allowed[$spaceId]) || $row->name === null || count($named) >= self::SPACES) {
                $elsewhere += $tally;
                continue;
            }

            $named[] = [
                'id' => $spaceId,
                'name' => (string) $row->name,
                // Re-checked here rather than trusted, exactly as the front
                // page re-checks it: a colour reaches a `style` attribute, and
                // a semicolon in one opens a second declaration that escaping
                // does not stop.
                'color' => preg_match('/^#[0-9a-fA-F]{6}$/', (string) $row->color) === 1
                    ? (string) $row->color
                    : null,
                // ⚠️ THE WHOLE FACE, from the one place that decides it —
                // otherwise a board with a logo is a logo on the boards page
                // and a grey glyph in its own statistics.
                // {@see \App\Services\SpaceGlyph}.
                ...SpaceGlyph::payload($row),
                'tally' => $tally,
            ];
        }

        return ['named' => $named, 'elsewhere' => $elsewhere];
    }

    // ------------------------------------------------------------ calibration

    /**
     * What this reader estimates, against what the work actually took.
     *
     * ⚠️ CALIBRATION, NEVER A VERDICT. "You estimate 30m and average 55m" is
     * usable: it is a constant somebody can multiply by. "You overran 24 of 31
     * tasks" is the same data as an accusation, and this is already the
     * product's most personal page. Nothing here counts overruns, ranks them, or
     * says late.
     *
     * ⚠️ ONLY TASKS THIS READER TIMED ALONE. An estimate belongs to the TASK,
     * not to a person — so a task two people logged against compares one
     * person's hours to a whole team's budget, which is not a ratio about
     * anybody. `HAVING COUNT(DISTINCT user_id) = 1` is what keeps the
     * comparison sound, and it is why the sample is smaller than the reader's
     * completions.
     *
     * ⚠️ AND ONLY FINISHED WORK. A task still open has an actual that is not
     * finished being spent, so including it would drag every ratio down by
     * however much of the estimate has not been used yet.
     *
     * ⚠️ THE SAMPLE IS NAMED RATHER THAN PURIFIED. Some of these minutes were
     * measured by a clock ({@see TaskTimeService}) and some were typed from
     * memory. Splitting them into two ratios would double the floor and halve
     * each sample; instead there is ONE ratio and a sentence saying how much of
     * it was timed, so a reader can weigh it themselves.
     *
     * ⚠️ NAMES ARE ACCESS-SCOPED, the rule {@see spaceBreakdown()} states: a
     * board or a label the reader has since been removed from is dropped from
     * the breakdown rather than named. The overall figures still include that
     * work, because it is work this reader did.
     *
     * @param int $adminId
     * @return array{enough: bool, floor: int, tasks: int, estimated: int, actual: int, ratio: ?float, measured_tasks: int, spaces: array<int, array<string, mixed>>, labels: array<int, array<string, mixed>>}
     */
    public function calibration(int $adminId): array
    {
        $rows = $this->calibrationTasks($adminId);
        $tasks = count($rows);

        $estimated = 0;
        $actual = 0;
        $measuredTasks = 0;

        foreach ($rows as $row) {
            $estimated += (int) $row->estimated;
            $actual += (int) $row->actual;

            if ((int) $row->measured > 0) {
                $measuredTasks++;
            }
        }

        $enough = $tasks >= self::CALIBRATION_FLOOR && $estimated > 0;

        return [
            'enough' => $enough,
            'floor' => self::CALIBRATION_FLOOR,
            'tasks' => $tasks,
            'estimated' => $estimated,
            'actual' => $actual,
            // ⚠️ NULL RATHER THAN 1.0 BELOW THE FLOOR. A ratio nobody may act
            // on must not be a NUMBER at all in this payload — a view that
            // forgot to check `enough` would otherwise print a confident
            // figure, which is the exact failure the floor exists to prevent.
            'ratio' => $enough ? round($actual / $estimated, 2) : null,
            'measured_tasks' => $measuredTasks,
            'spaces' => $enough ? $this->calibrationBySpace($adminId, $rows) : [],
            'labels' => $enough ? $this->calibrationByLabel($adminId, $rows) : [],
        ];
    }

    /**
     * The finished tasks this reader estimated and then timed on their own.
     *
     * ⚠️ THE `whereExists` NARROWS BEFORE THE GROUPING, and it is not
     * decoration: without it this groups every time entry on the instance in
     * order to throw almost all of them away. With it, the scan starts from the
     * tasks this reader has touched at all.
     *
     * @param int $adminId
     * @return array<int, object>
     */
    private function calibrationTasks(int $adminId): array
    {
        // access-checked: every row is a task this reader logged all the time
        // on, so the FIGURES are theirs whatever has happened to the board
        // since. Only the NAMES in the breakdowns are scoped — see the note on
        // spaceBreakdown() for why anonymising beats dropping here.
        return DB::table('time_entries as e')
            ->join('tasks as t', 't.id', '=', 'e.task_id')
            ->whereNull('e.deleted_at')
            ->whereNull('t.deleted_at')
            ->whereNotNull('t.completed_at')
            ->whereNotNull('t.duration_minutes')
            ->where('t.duration_minutes', '>', 0)
            ->whereExists(function ($query) use ($adminId): void {
                $query->selectRaw('1')
                    ->from('time_entries as mine')
                    ->whereColumn('mine.task_id', 'e.task_id')
                    ->where('mine.user_id', $adminId)
                    ->whereNull('mine.deleted_at');
            })
            ->groupBy('t.id', 't.duration_minutes', 't.space_id')
            // ⚠️ COUNT(*) TOO: `COUNT(DISTINCT)` skips an erased colleague's
            // NULL, which would hand this reader that colleague's minutes.
            ->havingRaw('COUNT(DISTINCT e.user_id) = 1 AND COUNT(e.user_id) = COUNT(*)')
            ->havingRaw('MIN(e.user_id) = ?', [$adminId])
            ->selectRaw(
                't.id AS task_id, t.space_id AS space_id, t.duration_minutes AS estimated,'
                . ' SUM(e.minutes) AS actual,'
                // ⚠️ COUNTED, NOT FLAGGED. A task with one timed entry and two
                // typed ones is partly measured, and the page says how many
                // tasks had a clock on them rather than pretending the split is
                // cleaner than it is.
                . ' SUM(CASE WHEN e.started_at IS NULL THEN 0 ELSE 1 END) AS measured'
            )
            ->get()
            ->all();
    }

    /**
     * The same ratio, per board.
     *
     * @param int $adminId
     * @param array<int, object> $rows
     * @return array<int, array<string, mixed>>
     */
    private function calibrationBySpace(int $adminId, array $rows): array
    {
        $totals = [];

        foreach ($rows as $row) {
            $spaceId = (int) $row->space_id;
            $totals[$spaceId] ??= ['tasks' => 0, 'estimated' => 0, 'actual' => 0];
            $totals[$spaceId]['tasks']++;
            $totals[$spaceId]['estimated'] += (int) $row->estimated;
            $totals[$spaceId]['actual'] += (int) $row->actual;
        }

        $allowed = array_flip(array_map('intval', app(TaskAccessService::class)->visibleSpaceIds($adminId)));

        // access-checked: the ids are intersected with what TaskAccessService
        // says this reader may open BEFORE the read, so a name they cannot see
        // never leaves the database — which is the same posture spaceBreakdown()
        // takes and the reason the loop below can still drop a row on its own.
        $names = DB::table('spaces')
            ->whereIn('id', array_intersect(array_keys($totals), array_keys($allowed)))
            ->pluck('name', 'id');

        $named = [];

        foreach ($totals as $spaceId => $totalsFor) {
            if (!isset($allowed[$spaceId]) || !isset($names[$spaceId])) {
                continue;
            }

            $named[] = $totalsFor + ['name' => (string) $names[$spaceId]];
        }

        return self::rankedRows($named);
    }

    /**
     * And per label.
     *
     * ⚠️ A TASK COUNTS TOWARDS EVERY LABEL IT CARRIES, so these rows do not add
     * up to the total above them and are not meant to. The page says so: the
     * question a label row answers is "what is this KIND of work like", and a
     * task that is both a meeting and a report is both.
     *
     * @param int $adminId
     * @param array<int, object> $rows
     * @return array<int, array<string, mixed>>
     */
    private function calibrationByLabel(int $adminId, array $rows): array
    {
        $byTask = [];

        foreach ($rows as $row) {
            $byTask[(int) $row->task_id] = $row;
        }

        if ($byTask === []) {
            return [];
        }

        $allowed = array_flip(array_map('intval', app(TaskAccessService::class)->visibleSpaceIds($adminId)));

        // ⚠️ THE LABEL'S OWN SPACE DECIDES WHETHER IT MAY BE NAMED, not the
        // task's. A label is a board's vocabulary, and one from a private board
        // is as much a fact about that board as its name is.
        $pairs = DB::table('label_task as tl')
            ->join('labels as l', 'l.id', '=', 'tl.label_id')
            ->whereIn('tl.task_id', array_keys($byTask))
            ->select('tl.task_id', 'l.id AS label_id', 'l.name', 'l.space_id')
            ->get();

        $totals = [];

        foreach ($pairs as $pair) {
            $spaceId = $pair->space_id === null ? null : (int) $pair->space_id;

            if ($spaceId !== null && !isset($allowed[$spaceId])) {
                continue;
            }

            $row = $byTask[(int) $pair->task_id] ?? null;

            if ($row === null) {
                continue;
            }

            $key = (int) $pair->label_id;
            $totals[$key] ??= ['tasks' => 0, 'estimated' => 0, 'actual' => 0, 'name' => (string) $pair->name];
            $totals[$key]['tasks']++;
            $totals[$key]['estimated'] += (int) $row->estimated;
            $totals[$key]['actual'] += (int) $row->actual;
        }

        return self::rankedRows(array_values($totals));
    }

    /**
     * The rows worth drawing, biggest sample first.
     *
     * ⚠️ ROWS UNDER THE FLOOR ARE DROPPED, NOT BUCKETED. An "everything else"
     * row would be a ratio over a bag of unrelated boards — a number nobody can
     * do anything with, and one that reads as though it meant something.
     *
     * @param array<int, array<string, mixed>> $rows
     * @return array<int, array<string, mixed>>
     */
    private static function rankedRows(array $rows): array
    {
        $rows = array_values(array_filter(
            $rows,
            static fn (array $row): bool => $row['tasks'] >= self::CALIBRATION_ROW_FLOOR && $row['estimated'] > 0
        ));

        usort($rows, static function (array $a, array $b): int {
            // Biggest sample first, and the NAME as the tie-break rather than
            // the ratio: ordering by how badly a row ran would be the ranking
            // this feature exists not to draw.
            return $b['tasks'] <=> $a['tasks'] ?: strcasecmp((string) $a['name'], (string) $b['name']);
        });

        return array_map(
            static fn (array $row): array => $row + ['ratio' => round($row['actual'] / $row['estimated'], 2)],
            array_slice($rows, 0, self::CALIBRATION_ROWS)
        );
    }

    /**
     * How much of it was finished by the day it was due.
     *
     * ⚠️ THIS ONE READS `tasks`, NOT THE EVENTS, and it is the only thing here
     * that does. The question is about a task's CURRENT state — is this piece
     * of work, as it stands, one that landed on time — and re-asking it of a
     * task that was closed, reopened and closed again would count the same task
     * twice with two different answers.
     *
     * ⚠️ A TASK WITH NO DEADLINE IS NEITHER, and is counted apart. Folding it
     * into "on time" would make a reader who sets no deadlines look perfect;
     * folding it into "late" would make them look hopeless. It is simply not
     * the question.
     *
     * @param int $adminId
     * @return array{on_time: int, late: int, undated: int}
     */
    public function punctuality(int $adminId): array
    {
        // access-checked: `completed_by = $adminId` IS the scope — every row is
        // a task this very admin closed, so there is no other reader to narrow
        // it to. Three counts come back and nothing else: no title, no board,
        // no id.
        $rows = DB::table('tasks')
            ->where('completed_by', $adminId)
            ->whereNotNull('completed_at')
            ->whereNull('deleted_at')
            ->selectRaw(
                'SUM(CASE WHEN due_date IS NULL THEN 1 ELSE 0 END) AS undated,'
                . ' SUM(CASE WHEN due_date IS NOT NULL AND DATE(completed_at) <= due_date THEN 1 ELSE 0 END) AS on_time,'
                . ' SUM(CASE WHEN due_date IS NOT NULL AND DATE(completed_at) > due_date THEN 1 ELSE 0 END) AS late'
            )
            ->first();

        return [
            'on_time' => (int) ($rows->on_time ?? 0),
            'late' => (int) ($rows->late ?? 0),
            'undated' => (int) ($rows->undated ?? 0),
        ];
    }

    /**
     * The last N buckets, ending at this one, zeroes included.
     *
     * ⚠️ THE ZEROES ARE THE CHART. A bar chart drawn from the stored series
     * alone would put Monday next to Friday with nothing between them and call
     * it a week — the quiet days are the shape.
     *
     * @param array<string, int> $counts
     * @param Carbon $latest
     * @param int $howMany
     * @param int $stepDays
     * @return array<int, array{key: string, tally: int}> Oldest first.
     */
    public static function bars(array $counts, Carbon $latest, int $howMany, int $stepDays): array
    {
        $bars = [];

        for ($back = $howMany - 1; $back >= 0; $back--) {
            $key = $latest->copy()->subDays($back * $stepDays)->format('Y-m-d');
            $bars[] = ['key' => $key, 'tally' => $counts[$key] ?? 0];
        }

        return $bars;
    }

    /**
     * The busiest single day, or null where there has never been one.
     *
     * @param array<string, int> $days
     * @return array{day: string, tally: int}|null
     */
    private static function bestDay(array $days): ?array
    {
        $best = null;

        foreach ($days as $day => $tally) {
            if ($best === null || $tally > $best['tally']) {
                $best = ['day' => (string) $day, 'tally' => (int) $tally];
            }
        }

        return $best;
    }

    /**
     * The first day anything was finished, or null.
     *
     * @param array<string, int> $days
     * @return string|null
     */
    private static function firstDay(array $days): ?string
    {
        $first = array_key_first($days);

        return $first === null ? null : (string) $first;
    }

    /**
     * Everything in the series from this date on.
     *
     * @param array<string, int> $days
     * @param Carbon $from
     * @return int
     */
    private static function sumSince(array $days, Carbon $from): int
    {
        $edge = $from->format('Y-m-d');
        $total = 0;

        foreach ($days as $day => $tally) {
            if ((string) $day >= $edge) {
                $total += (int) $tally;
            }
        }

        return $total;
    }
}
