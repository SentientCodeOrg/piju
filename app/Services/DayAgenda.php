<?php

namespace App\Services;

use App\Support\Formatter;
use Carbon\CarbonInterface;

/**
 * One day's chips, laid out against a clock.
 *
 * ⚠️ ALL DAY IS NOT A MISSING TIME. Most work is filed under a date and nothing
 * finer, and dropping it onto 00:00 would say somebody had scheduled it for
 * midnight. The two are different kinds of commitment — "today" and "at 14:30"
 * — so the agenda draws them in two places and this is what decides which.
 *
 * ⚠️ THE WHOLE DAY IS THERE, AND MOST OF IT IS FOLDED. Twenty-four rows is a
 * screen a reader scrolls through six empty hours of night to reach their
 * morning; a grid that stretched to fit instead could not be dragged into at
 * 06:30, because the row was not drawn. So every hour exists and the two ends
 * — before 08:00 and after 20:00 — are folded behind a strip that says how much
 * is in them.
 *
 * ⚠️ A FOLDED BAND NEVER HIDES WORK. It unfolds itself when it holds any, and
 * on today when the clock is inside it: a task drawn nowhere is the one failure
 * this screen cannot have. The strip stays, so a reader who wants the morning
 * back can still fold it — knowing what is in there, because the strip counts
 * it.
 *
 * ⚠️ WHICH IS WHY THE FOLDS ARE AT THE ENDS AND NOWHERE ELSE. Two bands leave
 * the drawn hours CONTIGUOUS whichever are folded, and a block's offset is
 * arithmetic from one origin. A hole in the middle would make every position on
 * the grid a sum over the folds above it.
 *
 * ⚠️ AND TWO THINGS AT ONCE SIT SIDE BY SIDE. A day is not a list: 14:00–15:00
 * and 14:30–15:30 overlap, and drawing the second under the first would say
 * they follow each other. Lanes are assigned per CLUSTER of overlapping work,
 * not per day, so one busy hour does not make every other block on the screen a
 * third of the width.
 *
 * Pure: chips in, chips out, placed. No container, no database, no request —
 * every boundary here is an off-by-one worth a test. NO METHOD HERE READS A
 * CLOCK any more: {@see forDay()} is handed the reader's moment, because whose
 * evening it is is a question about a person and this class has never had one.
 * {@see \App\Contracts\HostClock} answers it, at the page seam.
 *
 * @package App\Services
 */
final class DayAgenda
{
    /**
     * The hours that are open without anybody asking: the working day.
     *
     * ⚠️ THE LAST ONE IS A ROW, NOT AN EDGE. `19` is the 19:00 row, so the open
     * band runs to 20:00 — which is what "hide the hours after eight in the
     * evening" means.
     *
     * ⚠️ AND SINCE WAVE 2 THEY ARE DEFAULTS RATHER THAN THE ANSWER. A reader
     * may set their own working window on Settings › New tasks; the controller
     * reads that row once and resolves the pair through
     * {@see \App\Services\TaskComposeDefaults::window()}, which falls
     * back to exactly these two — the retrofit the design doc
     * predicted ("the constants become the preference's default"). Every method
     * below still takes them as OPTIONAL arguments, so this class stays pure
     * and a caller with no opinion gets the product's own day.
     */
    public const DEFAULT_FIRST_HOUR = 8;
    public const DEFAULT_LAST_HOUR = 19;

    /** Every hour of the day, whatever is folded. */
    public const LAST_HOUR_OF_DAY = 23;

    /**
     * The minute the late band begins — 20:00.
     *
     * Stated because agenda.js needs the same number to decide which band a
     * time falls in before it draws a block there. `EARLY_MINUTES` and
     * `LATE_MINUTES` in that file are its two halves.
     */
    public const LATE_MINUTES = (self::DEFAULT_LAST_HOUR + 1) * 60;

    /** Which stretch of the day an hour belongs to. */
    public const BAND_EARLY = 'early';
    public const BAND_OPEN = 'open';
    public const BAND_LATE = 'late';

    /**
     * How long a task nobody has timed is drawn as.
     *
     * ⚠️ A DEFAULT, NOT A VALUE. `duration_minutes` stays null in the database
     * — the reader has not said — and this is only what the block is drawn as
     * until they do. Writing 60 into the column on first render would turn a
     * drawing decision into data, and the day somebody changes this constant
     * every old task would disagree with every new one.
     */
    public const DEFAULT_MINUTES = 60;

    /**
     * The shortest length there is.
     *
     * ⚠️ FIVE, and the drawer's field steps by five to match. A ten-minute call
     * is a real thing to put on a day, and a control that could not express it
     * would send the reader to the database. At 58px to the hour that block is
     * under 5px tall, which is why `.is-brief` exists: below three quarters of
     * an hour a block draws its title and nothing else.
     */
    public const MIN_MINUTES = 5;

    /** Minutes in the day, which nothing may run past. */
    private const DAY_MINUTES = 1440;

    /**
     * Split and place one day's chips.
     *
     * @param array<int, array<string, mixed>> $chips One day's chips, in the
     *        order the page already put them.
     * @param int|null $nowMinutes Where the clock is, when this day is today.
     *        Null on any other day — a band is not unfolded because it is
     *        eleven at night somewhere the reader is not looking.
     * @param int|null $firstHour The first row of the open band; null for
     *        {@see DEFAULT_FIRST_HOUR}. Clamped to a real hour.
     * @param int|null $lastHour The LAST ROW of the open band, not the edge
     *        after it; null for {@see DEFAULT_LAST_HOUR}. Clamped to at or
     *        after `$firstHour`, so a window nobody could draw becomes the
     *        smallest one that can be — a class that threw here would take a
     *        whole page down over a stored number.
     * @return array{
     *     allDay: array<int, array<string, mixed>>,
     *     timed: array<int, array<string, mixed>>,
     *     hours: array<int, array{hour: int, label: string, band: string}>,
     *     earlyOpen: bool,
     *     lateOpen: bool,
     *     earlyCount: int,
     *     lateCount: int,
     *     windowStart: int,
     *     earlyMinutes: int,
     *     lateMinutes: int,
     *     firstHour: int,
     *     lastHour: int,
     *     count: int
     * }
     */
    public static function from(
        array $chips,
        ?int $nowMinutes = null,
        ?int $firstHour = null,
        ?int $lastHour = null,
        // ⚠️ '24h' BY DEFAULT, SO EVERY EXISTING CALLER'S OUTPUT IS UNCHANGED
        // — the same rule `packages/core`'s mirrored defaults follow (plan
        // §5). This class stays container-free (no `auth()`, no `app()`):
        // the caller resolves the reader's clock and passes it in.
        string $clock = '24h'
    ): array {
        [$firstHour, $lastHour] = self::hoursOf($firstHour, $lastHour);

        $earlyMinutes = $firstHour * 60;
        $lateMinutes = ($lastHour + 1) * 60;

        $allDay = [];
        $timed = [];

        foreach ($chips as $chip) {
            $start = self::minutesOf($chip['time'] ?? null);

            if ($start === null) {
                $allDay[] = $chip;

                continue;
            }

            $minutes = self::lengthOf($chip['minutes'] ?? null, $start);

            // ⚠️ array_merge, NOT `+`. The union operator keeps the LEFT side's
            // key, and the chip arrives carrying `minutes` already — the length
            // the reader DECLARED, which is null when they have not. So `+`
            // silently kept the null and every block was drawn with no height.
            $timed[] = array_merge($chip, [
                'startMinutes' => $start,
                // Overwritten on purpose: what comes in is what the task says,
                // what goes out is what the grid draws. See lengthOf().
                'minutes' => $minutes,
                'endMinutes' => $start + $minutes,
                // Filled in by lanes(); stated here so every timed chip has the
                // same keys whether or not it overlaps anything.
                'lane' => 0,
                'lanes' => 1,
            ]);
        }

        $timed = self::lanes($timed);

        $earlyCount = self::inBand($timed, self::BAND_EARLY, $firstHour, $lastHour);
        $lateCount = self::inBand($timed, self::BAND_LATE, $firstHour, $lastHour);

        // ⚠️ UNFOLDED BY ITS CONTENTS, or by the clock on today. Either is work
        // the reader would otherwise be looking for on a screen that is not
        // drawing it.
        //
        // ⚠️ AND THIS IS THE RULE A CUSTOM WINDOW MUST NOT BREAK. A reader who
        // sets 09–17 and then plans an hour at 07:00 still SEES that hour: the
        // count is what unfolds the band, and it is counted against their own
        // window rather than against the product's. A fold never hides work,
        // whoever drew the fold.
        $earlyOpen = $earlyCount > 0
            || ($nowMinutes !== null && $nowMinutes < $earlyMinutes);
        $lateOpen = $lateCount > 0
            || ($nowMinutes !== null && $nowMinutes >= $lateMinutes);

        $hours = [];

        for ($hour = 0; $hour <= self::LAST_HOUR_OF_DAY; $hour++) {
            $hours[] = [
                'hour' => $hour,
                // This reader's own clock (plan D9): `09:00` at 24h, `9 AM`
                // at 12h — never a fixed `sprintf('%02d:00', ...)`.
                'label' => Formatter::hourWith($hour, $clock),
                'band' => self::bandOf($hour, $firstHour, $lastHour),
            ];
        }

        return [
            'allDay' => $allDay,
            'timed' => $timed,
            'hours' => $hours,
            'earlyOpen' => $earlyOpen,
            'lateOpen' => $lateOpen,
            // What each strip says it is holding. ⚠️ A FOLD THAT DID NOT COUNT
            // would be a fold somebody closes over three meetings.
            'earlyCount' => $earlyCount,
            'lateCount' => $lateCount,
            // Where the drawn grid begins, in minutes from midnight — the
            // origin every block's offset is measured from, and the one number
            // that changes when a band is unfolded.
            'windowStart' => $earlyOpen ? 0 : $earlyMinutes,
            // ⚠️ THE TWO FOLD BOUNDARIES, STATED FOR THE BROWSER. agenda.js
            // held both as literals (480 and 1200) because they could not
            // differ; with a per-admin window they can, so the partial writes
            // them onto the canvas and that file reads them back. Same fact,
            // two spellings — the bargain `data-window-start` already makes.
            'earlyMinutes' => $earlyMinutes,
            'lateMinutes' => $lateMinutes,
            // And the two rows themselves, for a caller that needs the window
            // it actually got rather than the one it asked for (the clamp
            // above can move both).
            'firstHour' => $firstHour,
            'lastHour' => $lastHour,
            // What the day holds altogether, so the view can tell an empty day
            // from one whose work is all in the band above the clock.
            'count' => count($chips),
        ];
    }

    /**
     * Recompute `count`/`earlyCount`/`lateCount` after chips have been
     * dropped from an already-built agenda's `allDay`/`timed` lists.
     *
     * ⚠️ FOR A CALLER THAT PRUNES AFTER {@see self::from()}, NOT A SECOND WAY
     * TO BUILD ONE. `App\Services\MineWire::calendarProps()` walks an agenda
     * this method already produced and can drop a chip past a response's own
     * row ceiling — a lane's placement, minute clamps and default lengths are
     * already baked into every SURVIVING `timed` chip's `startMinutes`/
     * `endMinutes`/`lane`, so re-deriving any of that here would risk
     * disagreeing with what `from()` already decided. Only the three counts,
     * which were taken over every chip BEFORE any of them could be dropped,
     * move.
     *
     * ⚠️ `earlyOpen`/`lateOpen` ARE DELIBERATELY LEFT AS `from()` COMPUTED
     * THEM. Both can read "open" off either a count or the reader's own
     * clock — recomputing one half without the other, with no `nowMinutes`/
     * `isToday` pair threaded through a call that never asked for them here,
     * would risk a WORSE mismatch than the stale count this method exists to
     * fix.
     *
     * @param array<string, mixed> $agenda {@see self::from()}'s own shape,
     *        with `allDay`/`timed` possibly narrowed by the caller.
     * @return array<string, mixed> The same array, with `count`/`earlyCount`/
     *         `lateCount` recomputed against what is actually still there.
     */
    public static function recount(array $agenda): array
    {
        $allDay = is_array($agenda['allDay'] ?? null) ? $agenda['allDay'] : [];
        $timed = is_array($agenda['timed'] ?? null) ? $agenda['timed'] : [];
        $firstHour = $agenda['firstHour'] ?? null;
        $lastHour = $agenda['lastHour'] ?? null;

        $agenda['count'] = count($allDay) + count($timed);
        $agenda['earlyCount'] = self::inBand($timed, self::BAND_EARLY, $firstHour, $lastHour);
        $agenda['lateCount'] = self::inBand($timed, self::BAND_LATE, $firstHour, $lastHour);

        return $agenda;
    }

    /**
     * A window that can actually be drawn, from whatever the caller offered.
     *
     * ⚠️ IT CLAMPS AND NEVER THROWS. Both numbers can arrive from a stored
     * preference, which a console or an old row can put anything in — and the
     * cost of refusing one here is a 500 on My Tasks, the product's front door,
     * for the one reader whose row is odd. The floor and the ceiling are the
     * real day; an end before its start becomes a single drawn hour, which is
     * strange to look at and is still a page.
     *
     * @param int|null $firstHour
     * @param int|null $lastHour
     * @return array{0: int, 1: int}
     */
    private static function hoursOf(?int $firstHour, ?int $lastHour): array
    {
        $first = max(0, min(self::LAST_HOUR_OF_DAY, $firstHour ?? self::DEFAULT_FIRST_HOUR));
        $last = max($first, min(self::LAST_HOUR_OF_DAY, $lastHour ?? self::DEFAULT_LAST_HOUR));

        return [$first, $last];
    }

    /**
     * One day's chips laid out for a given date, against a clock it is handed.
     *
     * ⚠️ THE ENTRY POINT THE CONTROLLERS USE. `from()` takes the clock as a
     * number so it can be tested without one; this is the wrapper that answers
     * "is this day today", which is the only reason a caller would ever pass
     * `$nowMinutes` at all. It lives here rather than in three controllers and
     * a Blade template, all of which had a copy of the same two lines.
     *
     * ⚠️ AND `$now` IS A PARAMETER RATHER THAN A `Carbon::now()`, which is the
     * second of the two gaps ReaderClockTest used to say it deliberately did
     * not cover. It was left while {@see \App\Support\Clock} answered with the
     * instance's zone for everybody; here it reads `users.timezone`, so the
     * hour this class folds a band at really does differ between two readers
     * of one board and reading the process clock answered the wrong one. The
     * moment is resolved at each page seam from {@see \App\Contracts\HostClock}
     * and threaded down — AGENTS.md's rule, and it also restores the purity
     * this class and {@see MultiDayAgenda} both claim in their docblocks.
     *
     * ⚠️ IT IS THE WHOLE MOMENT, NOT A DATE. `$day` says which day is drawn and
     * `$now` says where the reader is standing; the two are compared, and a
     * caller handing the same value for both would unfold a band on every day
     * of the year.
     *
     * @param array<int, array<string, mixed>> $chips
     * @param CarbonInterface $day The date on screen.
     * @param CarbonInterface $now The reader's own clock, from
     *        {@see \App\Contracts\HostClock::nowFor()}.
     * @param int|null $firstHour The reader's own window, or null for the
     *        product's. {@see from()}.
     * @param int|null $lastHour
     * @return array<string, mixed> {@see from()}, plus `isToday` and
     *         `nowMinutes` — the two facts the agenda partial used to read off
     *         a `Carbon::now()` of its own, which was a third answer to a
     *         question this product has one of.
     */
    public static function forDay(
        array $chips,
        CarbonInterface $day,
        CarbonInterface $now,
        ?int $firstHour = null,
        ?int $lastHour = null,
        string $clock = '24h'
    ): array {
        $isToday = $day->format('Y-m-d') === $now->format('Y-m-d');
        $nowMinutes = ($now->hour * 60) + $now->minute;

        return array_merge(
            self::from(
                $chips,
                $isToday ? $nowMinutes : null,
                $firstHour,
                $lastHour,
                $clock
            ),
            [
                'isToday' => $isToday,
                // ⚠️ THE CLOCK WHATEVER DAY IS ON SCREEN, unlike the argument
                // to from() above. The template draws the "now" line only
                // inside `isToday`, and a null here would make it decide the
                // same thing twice.
                'nowMinutes' => $nowMinutes,
            ]
        );
    }

    /**
     * The agenda for the window on screen, or null when it is not a day.
     *
     * ⚠️ ONE LINE PER CONTROLLER, and that is the point. The three screens that
     * draw a calendar each resolve a {@see CalendarWindow} and a `$byDate` map;
     * without this each would carry the same three-way decision — is it the day
     * mode, which key of the map, is that key today — and the template carried
     * it instead, where a controller test cannot reach it.
     *
     * ⚠️ AND THE BARS ARE THE THIRD ARGUMENT, merged HERE rather than by the
     * caller. Work that lasts more than a day is not a lane on this screen — a
     * day is a clock, not a grid — so it belongs in the all-day band, which is
     * what a fortnight of work IS on the Tuesday in the middle of it. Merging
     * every day of the window before this method was asked whether there is an
     * agenda at all was a map built and thrown away on every month and every
     * week. {@see CalendarSpans::plan()} for where the map comes from.
     *
     * ⚠️ AND `$now` IS THIRD, AHEAD OF THE TWO OPTIONAL ARGUMENTS, because PHP
     * deprecates a required parameter after an optional one — and it has to be
     * required. A clock with a default is a clock three controllers can forget,
     * and forgetting it is invisible: the page draws, the fold is simply in the
     * wrong place for anybody outside the server's zone.
     *
     * @param CalendarWindow $calendar
     * @param array<string, array<int, array<string, mixed>>> $byDate
     * @param CarbonInterface $now The reader's own clock. {@see forDay()}.
     * @param array<string, array<int, array<string, mixed>>> $covering The bars,
     *        by every day they cross.
     * @param array{firstHour?: int, lastHour?: int}|null $window The reader's
     *        own working window, as
     *        {@see \App\Services\TaskComposeDefaults::window()}
     *        resolves it, or null for the product's own day. An ARRAY rather
     *        than two more positional arguments because every caller already
     *        has it in one piece and three controllers spreading it back out
     *        would be three places to spread it wrongly.
     * @return array<string, mixed>|null
     */
    public static function forWindow(
        CalendarWindow $calendar,
        array $byDate,
        CarbonInterface $now,
        array $covering = [],
        ?array $window = null,
        string $clock = '24h'
    ): ?array {
        if (!$calendar->isDay()) {
            return null;
        }

        $day = $calendar->anchor->format('Y-m-d');

        return self::forDay(
            CalendarSpans::onDay($byDate[$day] ?? [], $covering[$day] ?? []),
            $calendar->anchor,
            $now,
            $window['firstHour'] ?? null,
            $window['lastHour'] ?? null,
            $clock
        );
    }

    /**
     * Which band an hour is in.
     *
     * @param int $hour
     * @param int|null $firstHour The first row of the open band; null for the
     *        product's own {@see DEFAULT_FIRST_HOUR}.
     * @param int|null $lastHour The last row of it; null for
     *        {@see DEFAULT_LAST_HOUR}.
     * @return string
     */
    public static function bandOf(int $hour, ?int $firstHour = null, ?int $lastHour = null): string
    {
        [$first, $last] = self::hoursOf($firstHour, $lastHour);

        if ($hour < $first) {
            return self::BAND_EARLY;
        }

        return $hour > $last ? self::BAND_LATE : self::BAND_OPEN;
    }

    /**
     * How many placed chips touch one band.
     *
     * ⚠️ TOUCH, NOT START IN. A 19:30 task lasting two hours starts in the open
     * band and finishes at 21:30 — folded, its last hour would be drawn off the
     * end of the grid where its resize handle cannot be reached.
     *
     * ⚠️ AND `endMinutes - 1`, because a block ending at exactly 20:00 fills
     * the 19:00 row and nothing of the 20:00 one.
     *
     * @param array<int, array<string, mixed>> $timed
     * @param string $band
     * @param int|null $firstHour The window this counting is against — the
     *        READER'S, not the product's, or a block outside a custom window
     *        would be counted into no band and the fold that hides it would
     *        never open. That is the one rule this class says it cannot break.
     * @param int|null $lastHour
     * @return int
     */
    private static function inBand(
        array $timed,
        string $band,
        ?int $firstHour = null,
        ?int $lastHour = null
    ): int {
        $found = 0;

        foreach ($timed as $chip) {
            $first = intdiv((int) $chip['startMinutes'], 60);
            $last = intdiv(max(0, (int) $chip['endMinutes'] - 1), 60);

            for ($hour = $first; $hour <= min($last, self::LAST_HOUR_OF_DAY); $hour++) {
                if (self::bandOf($hour, $firstHour, $lastHour) === $band) {
                    $found++;

                    break;
                }
            }
        }

        return $found;
    }

    /**
     * Where a chip's block starts, in minutes from midnight, or null for the
     * all-day band.
     *
     * ⚠️ `00:00` IS A TIME. A MySQL TIME column defaults to `00:00:00`, so
     * anything testing this with `empty()` files midnight under "all day" —
     * and {@see CalendarChip::clockTime()} has already answered null for
     * everything that is not a clock face, which is the only test that belongs
     * here.
     *
     * @param mixed $time An `H:i` string, or null.
     * @return int|null
     */
    public static function minutesOf($time): ?int
    {
        if (!is_string($time) || preg_match('/^([01]\d|2[0-3]):([0-5]\d)$/', $time, $found) !== 1) {
            return null;
        }

        return ((int) $found[1] * 60) + (int) $found[2];
    }

    /**
     * How long a block is drawn, given what the task says and where it starts.
     *
     * ⚠️ CLAMPED AT BOTH ENDS, and the top end is the one that matters: a task
     * at 23:00 saying it takes four hours would otherwise draw a block ending
     * at 03:00 tomorrow, on a grid whose last row is 23:00 — so the block would
     * run off the bottom and its resize handle would be unreachable. The day is
     * the limit; a task that really spans midnight is two tasks or a start date.
     *
     * ⚠️ THE FLOOR IS APPLIED LAST, and it used to be applied first. A task at
     * 23:59 has one minute of day left, so `min()` after the floor answered ONE
     * — a block 1.6px tall at 96px to the hour, too small to click and shorter
     * than the 8px handle that resizes it. Worse, agenda.js clamps in this
     * order and answered 5 for the same task, so the two halves of one screen
     * disagreed about how long it was. The last four minutes of the day are
     * allowed to overhang midnight rather than produce a block nobody can grab.
     *
     * @param mixed $raw `duration_minutes`, or null.
     * @param int $start Minutes from midnight.
     * @return int
     */
    public static function lengthOf($raw, int $start): int
    {
        $minutes = is_numeric($raw) ? (int) $raw : self::DEFAULT_MINUTES;

        return max(self::MIN_MINUTES, min($minutes, self::DAY_MINUTES - $start));
    }

    /**
     * Give every timed chip a column within its cluster of overlapping work.
     *
     * ⚠️ PER CLUSTER, NOT PER DAY. A day with three things at 09:00 and one at
     * 16:00 would otherwise draw the 16:00 block a third as wide as the screen
     * for no reason a reader could see. A cluster ends the moment a chip starts
     * at or after everything before it has finished.
     *
     * ⚠️ AND A ZERO-LENGTH GAP IS NOT AN OVERLAP: 09:00–10:00 and 10:00–11:00
     * are consecutive, which is the commonest shape a day has. `>=` is what
     * says so, and `>` would put every back-to-back meeting in its own column.
     *
     * @param array<int, array<string, mixed>> $timed
     * @return array<int, array<string, mixed>>
     */
    private static function lanes(array $timed): array
    {
        if ($timed === []) {
            return [];
        }

        usort($timed, static function (array $a, array $b): int {
            return [$a['startMinutes'], -$a['minutes'], (string) $a['title']]
                <=> [$b['startMinutes'], -$b['minutes'], (string) $b['title']];
        });

        $placed = [];
        /** @var array<int, array<string, mixed>> $cluster */
        $cluster = [];
        /** @var array<int, int> $laneEnds Lane index => when that lane is free. */
        $laneEnds = [];

        foreach ($timed as $chip) {
            if ($cluster !== [] && $chip['startMinutes'] >= max($laneEnds)) {
                $placed = array_merge($placed, self::widen($cluster, count($laneEnds)));
                $cluster = [];
                $laneEnds = [];
            }

            $lane = null;

            foreach ($laneEnds as $index => $freeAt) {
                if ($chip['startMinutes'] >= $freeAt) {
                    $lane = $index;

                    break;
                }
            }

            if ($lane === null) {
                $lane = count($laneEnds);
            }

            $laneEnds[$lane] = $chip['endMinutes'];
            $chip['lane'] = $lane;
            $cluster[] = $chip;
        }

        return array_merge($placed, self::widen($cluster, count($laneEnds)));
    }

    /**
     * Tell every chip in a cluster how many columns the cluster has.
     *
     * @param array<int, array<string, mixed>> $cluster
     * @param int $lanes
     * @return array<int, array<string, mixed>>
     */
    private static function widen(array $cluster, int $lanes): array
    {
        return array_map(static function (array $chip) use ($lanes): array {
            $chip['lanes'] = max(1, $lanes);

            return $chip;
        }, $cluster);
    }
}
