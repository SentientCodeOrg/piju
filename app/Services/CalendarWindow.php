<?php

namespace App\Services;

use Illuminate\Support\Carbon;

/**
 * The stretch of days a calendar screen is showing: a year, a month, one week,
 * a short run of days, or one day.
 *
 * A month is the right unit for planning and the wrong one for working: eight
 * chips in a cell 108px tall is a cell that says "eight things" and nothing
 * else. The week grid draws the same days with room to read them, which is what
 * makes the extra details on a chip worth having at all.
 *
 * ⚠️ AND THE YEAR IS NOT A GRID OF CHIPS AT ALL. Three hundred and sixty-five
 * cells cannot each carry a task's title — a year answers "when is this going
 * to be heavy", which is a question about HOW MUCH rather than about what, and
 * {@see CalendarYear} draws it as twelve small month grids tinted by the count.
 * This class still only says WHICH days; what is drawn on them is that one's.
 *
 * ⚠️ AND THE DAY IS THE UNIT SOMEBODY WORKS IN. A week of seven columns still
 * rations the width seven ways, so the day a reader is actually living in gets
 * a seventh of the screen — the agenda gives the whole of it to one date and
 * lists what is due on it, which is the question "what am I doing today" asked
 * without a grid in the way.
 *
 * ⚠️ AND `days` IS THE ONE WINDOW WHOSE WIDTH THE READER SETS. Every other mode
 * is a calendar unit and knows its own length; this one is "the next few days",
 * three by default, and the `+ −` beside the stepper is what moves it. It is
 * therefore the only mode with a second number in its query string, and the
 * only one whose stepper walks by something other than a named unit.
 *
 * Pure — Carbon and nothing else. No container, no database, no request. Every
 * shape of query string somebody can type has to land on a window rather than a
 * 500, so the parsing lives here where it can be tested without booting HTTP.
 *
 * @package App\Services
 */
final class CalendarWindow
{
    public const MODE_YEAR = 'year';
    public const MODE_MONTH = 'month';
    public const MODE_WEEK = 'week';
    public const MODE_DAYS = 'days';
    public const MODE_DAY = 'day';
    public const MODE_SCHEDULE = 'schedule';

    /**
     * ⚠️ WIDEST FIRST, and it is read as an order in two places: the tabs in
     * the bar are drawn in it, and {@see \App\Services\CalendarPreference}
     * validates every stored and requested mode against it.
     *
     * ⚠️ `days` SITS BETWEEN THE WEEK AND THE DAY because at its default it is
     * narrower than one and wider than the other. It can be widened past seven,
     * which would put it out of order — and the order is a reading order for a
     * list of five entries, not an invariant anything computes with.
     *
     * @var string[]
     */
    public const MODES = [
        self::MODE_YEAR,
        self::MODE_MONTH,
        self::MODE_WEEK,
        self::MODE_DAYS,
        self::MODE_DAY,
        // ⚠️ LAST, and not by width: it is a list, not a scale. Appending keeps every
        // index-sensitive reader of this array where it was.
        self::MODE_SCHEDULE,
    ];

    /**
     * Each mode's Font Awesome glyph — the calendar's own mode menu and the
     * Calendar tab's dropdown on every other view both draw from it.
     *
     * @var array<string, string>
     */
    public const GLYPHS = [
        self::MODE_YEAR => 'fa-calendar',
        self::MODE_MONTH => 'fa-calendar-days',
        self::MODE_WEEK => 'fa-calendar-week',
        self::MODE_DAYS => 'fa-table-columns',
        self::MODE_DAY => 'fa-calendar-day',
        self::MODE_SCHEDULE => 'fa-bars-staggered',
    ];

    /**
     * How many days {@see MODE_DAYS} covers when nobody has said.
     *
     * ⚠️ THREE, NOT SEVEN, and that is what the mode is for. A week of seven
     * columns rations the width seven ways — the argument this class already
     * makes for the day agenda — and three days is the stretch somebody is
     * actually working in: what is left of today, and the two that follow.
     */
    public const DEFAULT_SPAN = 3;

    /**
     * The narrowest and widest multi-day window.
     *
     * ⚠️ TWO AT THE BOTTOM, because one day is the agenda — a mode that already
     * exists, with a composer, a `+` and a wall clock this one does not draw as
     * well. A `−` that walked into a worse copy of another view is a control
     * that punishes being pressed.
     *
     * ⚠️ AND FOURTEEN AT THE TOP because the columns have to stay readable:
     * fourteen of them on a 1440px screen are 98px each, which is about what a
     * month cell gets and is the point at which a chip's title stops saying
     * anything. Past that the month is the honest answer.
     */
    public const MIN_SPAN = 2;
    public const MAX_SPAN = 14;

    /**
     * @param string $mode One of self::MODES.
     * @param Carbon $anchor The 1st of January, the first of the month, the
     *        Monday of the week, the first day of a multi-day run, or the day
     *        itself.
     * @param Carbon $gridStart First cell drawn.
     * @param Carbon $gridEnd Last cell drawn.
     * @param int $span How many days {@see MODE_DAYS} covers.
     *        ⚠️ CARRIED IN EVERY MODE, not only that one. It is the READER'S
     *        choice, resolved from their preference row before this class is
     *        asked anything — so `switchTo(MODE_DAYS)` from a month can say how
     *        wide the window it is offering will be, which it could not do if
     *        the number only existed once the reader was already there.
     */
    private function __construct(
        public readonly string $mode,
        public readonly Carbon $anchor,
        public readonly Carbon $gridStart,
        public readonly Carbon $gridEnd,
        public readonly int $span = self::DEFAULT_SPAN,
        public readonly ?Carbon $now = null,
        // ⚠️ CARBON'S OWN DAY-OF-WEEK CONSTANT (0 Sunday .. 6 Saturday), NOT
        // THE ISO NUMBERING {@see \App\Services\RegionPreference} ANSWERS
        // WITH — the caller converts (`RegionPreference::firstDay()`'s `7`
        // becomes `Carbon::SUNDAY` = `0`; every other day is the same
        // number in both). Defaults to Monday, so every existing caller's
        // grid is unchanged (week-start-and-time-format plan, P3/D6).
        public readonly int $firstDay = Carbon::MONDAY
    ) {
    }

    /**
     * The last day of a week that starts on `$firstDay` — the complement
     * {@see startOfWeek()}/{@see endOfWeek()} need, since Carbon has no
     * single call for "whichever day is six after this one, wrapping".
     */
    private static function lastDayOf(int $firstDay): int
    {
        return ($firstDay + 6) % 7;
    }

    /**
     * What "now" is for whoever is reading this window.
     *
     * ⚠️ THE WHOLE POINT OF CARRYING IT. A page resolves the reader's instant
     * from {@see \App\Contracts\HostClock} and then asked THIS class what day
     * it was defaulting to — and this class answered from the process clock, so
     * `$shown === $today` compared two different clocks. For a reader in Rome at
     * 00:30 the window opened on yesterday and the page called it not-today: no
     * now-line on the agenda, the planner's suggested slots floored at midnight
     * rather than at the current minute, and the day classified as past. Every
     * page seam passes its reader's instant in; the fallback is for the callers
     * that have no reader, and it is the behaviour they already had.
     *
     * @return Carbon
     */
    private function nowHere(): Carbon
    {
        return ($this->now ?? Carbon::now())->copy();
    }

    /**
     * Read a window out of a query string.
     *
     * ⚠️ NEVER throws. `?week=yesterday`, `?month=2026-13`, `?cal[]=a` — all of
     * them are the current window, because a calendar that 500s on its own URL
     * is worse than one that ignores it. A stale bookmark lands the reader on
     * today rather than on an error.
     *
     * @param mixed $rawMode The `?cal=` value, if any.
     * @param mixed $rawMonth The `?month=YYYY-MM` value, if any.
     * @param mixed $rawWeek The `?week=YYYY-MM-DD` value, if any.
     * @param mixed $rawDay The `?day=YYYY-MM-DD` value, if any.
     * @param mixed $rawYear The `?year=YYYY` value, if any.
     * @param mixed $rawSpan How many days {@see MODE_DAYS} covers — the `?span=`
     *        value, or the reader's stored preference where there is none.
     *        Clamped to {@see MIN_SPAN}..{@see MAX_SPAN}; anything unreadable is
     *        {@see DEFAULT_SPAN}, the posture every other argument here takes.
     * @param CarbonInterface|null $now The reader's own instant, from
     *        {@see \App\Contracts\HostClock}. Null falls back to the process
     *        clock — right for the callers with nobody in scope, and wrong for
     *        every page, which is why the page seams all pass it.
     * @param int $firstDay Carbon's own day-of-week constant. Defaults to
     *        Monday, today's behaviour — see the constructor's own note.
     * @return self
     */
    public static function from(
        $rawMode,
        $rawMonth,
        $rawWeek,
        $rawDay = null,
        $rawYear = null,
        $rawSpan = null,
        $now = null,
        int $firstDay = Carbon::MONDAY
    ): self {
        $span = self::span($rawSpan);
        $here = $now instanceof CarbonInterface ? Carbon::instance($now) : Carbon::now();

        if (is_string($rawMode) && $rawMode === self::MODE_DAYS) {
            $first = self::day($rawDay, $here);

            // ⚠️ THE LAST DAY IS `span - 1` PAST THE FIRST, not `span`. Three
            // days beginning on Monday end on Wednesday; `gridEnd` is the last
            // cell DRAWN, and `days()` walks up to and including it.
            return new self(
                self::MODE_DAYS,
                $first,
                $first->copy(),
                $first->copy()->addDays($span - 1),
                $span,
                $here,
                $firstDay
            );
        }

        if (is_string($rawMode) && $rawMode === self::MODE_YEAR) {
            $january = self::january($rawYear, $here);

            // ⚠️ JANUARY TO DECEMBER, WITH NO PADDING EITHER END, unlike the
            // month below. A month pads to whole weeks because it is drawn as
            // one continuous grid; a year is twelve separate grids that each
            // pad themselves, so padding here would put the last days of the
            // year before into `days()` and count them twice.
            return new self(
                self::MODE_YEAR,
                $january,
                $january->copy(),
                $january->copy()->endOfYear()->startOfDay(),
                $span,
                $here,
                $firstDay
            );
        }

        if (is_string($rawMode) && $rawMode === self::MODE_DAY) {
            $day = self::day($rawDay, $here);

            // ⚠️ THE THREE DATES ARE THE SAME OBJECT'S THREE COPIES, not the
            // same object: `days()` walks a cursor from gridStart, and a shared
            // instance would be advanced out from under the anchor.
            return new self(self::MODE_DAY, $day, $day->copy(), $day->copy(), $span, $here, $firstDay);
        }

        if (is_string($rawMode) && $rawMode === self::MODE_WEEK) {
            $monday = self::monday($rawWeek, $here, $firstDay);

            return new self(
                self::MODE_WEEK,
                $monday,
                $monday->copy(),
                $monday->copy()->endOfWeek(self::lastDayOf($firstDay))->startOfDay(),
                $span,
                $here,
                $firstDay
            );
        }

        $month = CalendarMonth::from($rawMonth, $here);

        // ⚠️ ONE CALENDAR MONTH AND NO PADDING, like the year's grids: the list
        // draws only days of its own month, and a padded day would be listed by
        // the page before it as well.
        if (is_string($rawMode) && $rawMode === self::MODE_SCHEDULE) {
            return new self(
                self::MODE_SCHEDULE,
                $month,
                $month->copy(),
                $month->copy()->endOfMonth()->startOfDay(),
                $span,
                $here,
                $firstDay
            );
        }

        return new self(
            self::MODE_MONTH,
            $month,
            // This reader's own first day (plan D6/D10; Monday by default).
            $month->copy()->startOfWeek($firstDay),
            $month->copy()->endOfMonth()->endOfWeek(self::lastDayOf($firstDay))->startOfDay(),
            $span,
            $here,
            $firstDay
        );
    }

    /**
     * How many days a multi-day window covers, from whatever arrived.
     *
     * ⚠️ IT CLAMPS AND NEVER THROWS, the posture {@see day()} and
     * {@see january()} take about their own inputs and for the same reason: the
     * number reaches this class from a query string AND from a stored
     * preference row, either of which a console can put anything in, and a
     * calendar that 500s on its own URL is worse than one that ignores it.
     *
     * ⚠️ AND A NON-NUMERIC VALUE IS THE DEFAULT, not the floor. `?span=abc` is
     * somebody who said nothing readable, which is the same as saying nothing;
     * `?span=1` is somebody who said a number this mode does not draw, and that
     * one is clamped.
     *
     * @param mixed $raw
     * @return int
     */
    private static function span($raw): int
    {
        if (is_int($raw) || (is_string($raw) && preg_match('/^\d+$/', $raw) === 1)) {
            return max(self::MIN_SPAN, min(self::MAX_SPAN, (int) $raw));
        }

        return self::DEFAULT_SPAN;
    }

    /**
     * The year a `?year=` names, as its 1st of January, or this year.
     *
     * Same posture as {@see monday()} and {@see day()}: anything that is not
     * exactly four digits is this year rather than an error.
     *
     * ⚠️ FIVE DIGITS IS NOT A YEAR HERE. Stepping forward from 9999 emits
     * `year=10000`, which fails this pattern and lands the reader on this
     * year — a silly place to be, arrived at from a sillier one, and better
     * than a 500 at the far end of a stepper nobody will reach.
     *
     * @param mixed $raw
     * @return Carbon
     */
    private static function january($raw, ?Carbon $here = null): Carbon
    {
        if (is_string($raw) && preg_match('/^\d{4}$/', $raw) === 1) {
            $parsed = Carbon::createFromFormat('!Y-m-d', $raw . '-01-01');

            if ($parsed !== false && $parsed->format('Y') === $raw) {
                return $parsed;
            }
        }

        return ($here ?? Carbon::now())->copy()->startOfYear();
    }

    /**
     * The Monday of the week a date falls in, or of this week.
     *
     * Any day of the week is accepted and normalised: a link built from
     * "today" is a Thursday six days out of seven, and refusing it would mean
     * the caller has to know which day a week starts on.
     *
     * @param mixed $raw
     * @param int $firstDay Carbon's own day-of-week constant.
     * @return Carbon
     */
    private static function monday($raw, ?Carbon $here = null, int $firstDay = Carbon::MONDAY): Carbon
    {
        if (is_string($raw) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $raw) === 1) {
            $parsed = Carbon::createFromFormat('!Y-m-d', $raw);

            if ($parsed !== false && $parsed->format('Y-m-d') === $raw) {
                return $parsed->startOfWeek($firstDay);
            }
        }

        return ($here ?? Carbon::now())->copy()->startOfWeek($firstDay);
    }

    /**
     * The day a `?day=` names, or today.
     *
     * Same rule as {@see monday()}: anything that is not exactly `YYYY-MM-DD`
     * and a real date is today rather than an error. `2026-02-30` parses in
     * PHP and comes back as 2 March, which is why the round-trip check is
     * there and not merely the pattern.
     *
     * @param mixed $raw
     * @return Carbon
     */
    private static function day($raw, ?Carbon $here = null): Carbon
    {
        if (is_string($raw) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $raw) === 1) {
            $parsed = Carbon::createFromFormat('!Y-m-d', $raw);

            if ($parsed !== false && $parsed->format('Y-m-d') === $raw) {
                return $parsed;
            }
        }

        return ($here ?? Carbon::now())->copy()->startOfDay();
    }

    /**
     * The reader's own `Y-m-d`, for the templates that draw "today".
     *
     * ⚠️ IT COMES OFF THE WINDOW SO A PARTIAL CANNOT ASK A SECOND CLOCK. The
     * month and week grids marked their today cell from `Carbon::now()` in the
     * template while the window around them was built on the reader's instant,
     * so one board answered the question two ways depending on which view was
     * open.
     *
     * @return string
     */
    public function today(): string
    {
        return $this->nowHere()->format('Y-m-d');
    }

    /**
     * @return bool
     */
    public function isYear(): bool
    {
        return $this->mode === self::MODE_YEAR;
    }

    /**
     * Whether a 'Y-m-d' date sits inside this window's own
     * `[gridStart, gridEnd]` — every cell month/week/day(s) actually draws,
     * padding days included.
     *
     * ⚠️ NOT MEANINGFUL ON A YEAR — {@see \App\Services\CalendarSpans::plan()}'s
     * own `!isYear()` gate means a year's grid holds no per-task chip to begin
     * with, so nothing there could duplicate one; a caller comparing this
     * against "already drawn as a chip" checks {@see self::isYear()} itself
     * first rather than asking a year window to answer that.
     *
     * @param string $date
     * @return bool
     */
    public function drawsDate(string $date): bool
    {
        return $date >= $this->gridStart->format('Y-m-d') && $date <= $this->gridEnd->format('Y-m-d');
    }

    /**
     * @return bool
     */
    public function isWeek(): bool
    {
        return $this->mode === self::MODE_WEEK;
    }

    /**
     * @return bool
     */
    public function isDay(): bool
    {
        return $this->mode === self::MODE_DAY;
    }

    /**
     * A run of days against one clock — three of them unless the reader has
     * said otherwise.
     *
     * ⚠️ NOT "IS IT A CLOCK". Both this and {@see isDay()} draw one, and the
     * two callers that mean "a clock of some kind" ask for both — see
     * `$onAClock` in MyTasksController. Folding them into one predicate here
     * would lose the distinction the rest of the class needs: a day steps by a
     * day and labels itself with a weekday; this steps by its span and labels
     * itself with a range.
     *
     * @return bool
     */
    public function isDays(): bool
    {
        return $this->mode === self::MODE_DAYS;
    }

    /**
     * ⚠️ ASKED FOR POSITIVELY, and the views ask it that way on purpose. The
     * month used to be "not the week" everywhere — in Blade and in the
     * stylesheet — and the day would have inherited every one of those rules
     * silently: the phone breakpoint that hides a month's chips behind a count
     * would have emptied the agenda.
     *
     * @return bool
     */
    public function isMonth(): bool
    {
        return $this->mode === self::MODE_MONTH;
    }

    /**
     * Whether this is the Agenda list: one month of days, drawn as rows.
     *
     * @return bool
     */
    public function isSchedule(): bool
    {
        return $this->mode === self::MODE_SCHEDULE;
    }

    /**
     * Every day the grid draws, in order.
     *
     * @return array<int, Carbon>
     */
    public function days(): array
    {
        $days = [];
        $cursor = $this->gridStart->copy();

        while ($cursor <= $this->gridEnd) {
            $days[] = $cursor->copy();
            $cursor->addDay();
        }

        return $days;
    }

    /**
     * Whether a day is drawn but not part of what was asked for.
     *
     * Only a month has such days — the first row starts on a Monday, which is
     * usually in the month before. A week is exactly its seven days, a day is
     * exactly itself, and a year runs 1 January to 31 December: its twelve
     * small grids pad themselves, and the padding is never in `days()`.
     *
     * @param Carbon $day
     * @return bool
     */
    public function isOutside(Carbon $day): bool
    {
        return $this->isMonth()
            && ($day->month !== $this->anchor->month || $day->year !== $this->anchor->year);
    }

    /**
     * Whether today is inside the window on screen.
     *
     * What "this month" is for: a button that takes the reader where they
     * already are is one they learn to distrust, so the bar leaves it out here
     * rather than drawing it dead.
     *
     * ⚠️ The MODE decides the unit. A week window is current only for its own
     * seven days — a reader on the last week of this month is in this month and
     * NOT in this week, and offering them "this month" would be offering a
     * button that changes nothing about what they are reading.
     *
     * @return bool
     */
    public function isCurrent(): bool
    {
        $now = $this->nowHere();

        if ($this->isDay()) {
            return $this->anchor->isSameDay($now);
        }

        if ($this->isWeek()) {
            return $this->anchor->isSameDay($now->copy()->startOfWeek($this->firstDay));
        }

        // ⚠️ IS TODAY IN IT, rather than "does it start today". A multi-day
        // window has no calendar unit to compare anchors on — it is wherever
        // the reader stepped it to — so the only sense in which it is current
        // is that today is one of the columns. Which is also what the button
        // means: "take me back to the window I am living in".
        if ($this->isDays()) {
            return $now->betweenIncluded($this->gridStart, $this->gridEnd->copy()->endOfDay());
        }

        if ($this->isYear()) {
            return $this->anchor->year === $now->year;
        }

        return $this->anchor->month === $now->month && $this->anchor->year === $now->year;
    }

    /**
     * What the stepper says between its arrows.
     *
     * @return string
     */
    public function label(): string
    {
        // ⚠️ THE WEEKDAY IS THE POINT of this one. A date alone is a date; an
        // agenda is opened to work through a particular Tuesday, and the bar is
        // the only place on the screen that says which.
        if ($this->isDay()) {
            return $this->anchor->translatedFormat('l j F Y');
        }

        // ⚠️ NOT translatedFormat(). A year is four digits in every language
        // this application speaks, and asking Carbon to localise it invites a
        // calendar system where it is not.
        if ($this->isYear()) {
            return $this->anchor->format('Y');
        }

        if (!$this->isWeek() && !$this->isDays()) {
            return $this->anchor->translatedFormat('F Y');
        }

        // The year once, at the end, unless the week straddles two of them.
        $end = $this->gridEnd;

        if ($this->gridStart->year !== $end->year) {
            return $this->gridStart->translatedFormat('j M Y') . ' – ' . $end->translatedFormat('j M Y');
        }

        return $this->gridStart->translatedFormat('j M') . ' – ' . $end->translatedFormat('j M Y');
    }

    /**
     * The query that steps one window back.
     *
     * Returned WITHOUT a leading `?` or `&`: these screens are reachable at
     * more than one URL, some of which already carry a query, so the caller
     * joins with whichever separator its own URL needs.
     *
     * @return string
     */
    public function previous(): string
    {
        return match ($this->mode) {
            self::MODE_YEAR => self::yearQuery($this->anchor->copy()->subYear()),
            self::MODE_DAY => self::dayQuery($this->anchor->copy()->subDay()),
            self::MODE_WEEK => $this->weekQuery($this->anchor->copy()->subWeek()),
            // ⚠️ A WHOLE WINDOW BACK, which is the span and not a week. Three
            // days step three days; the stepper's unit is whatever is on
            // screen, which is the rule every other arm of this match keeps.
            self::MODE_DAYS => self::daysQuery($this->anchor->copy()->subDays($this->span), $this->span),
            self::MODE_SCHEDULE => self::scheduleQuery($this->anchor->copy()->subMonthNoOverflow()),
            default => self::monthQuery($this->anchor->copy()->subMonthNoOverflow()),
        };
    }

    /**
     * The query that steps one window forward.
     *
     * @return string
     */
    public function next(): string
    {
        return match ($this->mode) {
            self::MODE_YEAR => self::yearQuery($this->anchor->copy()->addYear()),
            self::MODE_DAY => self::dayQuery($this->anchor->copy()->addDay()),
            self::MODE_WEEK => $this->weekQuery($this->anchor->copy()->addWeek()),
            self::MODE_DAYS => self::daysQuery($this->anchor->copy()->addDays($this->span), $this->span),
            self::MODE_SCHEDULE => self::scheduleQuery($this->anchor->copy()->addMonthNoOverflow()),
            default => self::monthQuery($this->anchor->copy()->addMonthNoOverflow()),
        };
    }

    /**
     * The query that returns to the window containing today.
     *
     * ⚠️ Names the mode even though it names no date. A bare URL would resolve
     * against the SAVED preference, so "this month" clicked by somebody whose
     * saved mode is the week would answer with a week.
     *
     * @return string
     */
    public function current(): string
    {
        // ⚠️ AND THE SPAN RIDES WITH IT ON THE MULTI-DAY WINDOW. `cal=days`
        // alone names no width, so "these days" pressed by somebody reading
        // five would answer with three — a button that quietly changes a second
        // thing about the screen while claiming to change one.
        if ($this->isDays()) {
            return 'cal=' . self::MODE_DAYS . '&span=' . $this->span;
        }

        return 'cal=' . $this->mode;
    }

    /**
     * The query that draws this same window one day wider, or one narrower.
     *
     * ⚠️ THE ANCHOR DOES NOT MOVE. Widening is a change to how much is on
     * screen, not to where the reader is — a `+` that also stepped the window
     * would be two acts under one button.
     *
     * ⚠️ AND IT CLAMPS RATHER THAN REFUSING, so the caller can ask for one past
     * either end and get a link back to where it already is. Whether the button
     * is DRAWN at that end is the view's decision (it disables it), and this
     * being total is what keeps a stale bookmark harmless.
     *
     * @param int $by `+1` or `-1`, or any step.
     * @return string
     */
    public function widened(int $by): string
    {
        return self::daysQuery($this->anchor, self::span($this->span + $by));
    }

    /**
     * The query that switches mode, staying as close to here as the other
     * mode can.
     *
     * ⚠️ ALREADY IN THAT MODE IS A NO-OP, and this used to be wrong for the
     * week: the active tab is still a link, and it answered with the week
     * containing TODAY — so a reader three weeks ahead who clicked the tab
     * already lit lost their place. A tab that is already active must point
     * where the reader already is.
     *
     * ⚠️ Otherwise switching to the week keeps TODAY when the month on screen
     * is this month, and takes the first week of that month otherwise —
     * landing on the 1st of a month the reader is already living in would be a
     * step backwards they did not ask for.
     *
     * ⚠️ AND THE DAY NARROWS ONTO TODAY WHEN TODAY IS IN THE WINDOW, on the
     * same argument one step further in: somebody reading this week who asks
     * for the agenda means today's, not Monday's. A window today is not in has
     * no such answer, so it opens on the day the window starts.
     *
     * ⚠️ THE YEAR NARROWS THE SAME WAY, in all three of the narrower modes: a
     * reader on 2026 who asks for the month, the week or the agenda is offered
     * this month, this week and today when 2026 is this year, and January, its
     * first week and its 1st when it is not.
     *
     * @param string $mode
     * @return string
     */
    public function switchTo(string $mode): string
    {
        if ($mode === self::MODE_DAY) {
            if ($this->isDay()) {
                return self::dayQuery($this->anchor);
            }

            $now = $this->nowHere();

            // `isCurrent()` is the same question in the unit this window is
            // drawn in — "is today on screen" — which is exactly what decides
            // whether today is an answer here.
            return self::dayQuery($this->isCurrent() ? $now : $this->gridStartInside());
        }

        if ($mode === self::MODE_WEEK) {
            if ($this->isWeek()) {
                return $this->weekQuery($this->anchor);
            }

            $now = $this->nowHere();

            // A day leaves for the week it is in, whichever week that is;
            // only a month has to choose between today and where it opens.
            if ($this->isDay()) {
                return $this->weekQuery($this->anchor);
            }

            // ⚠️ `isCurrent()` RATHER THAN A MONTH COMPARISON, which is what
            // this said. The two agree exactly on a month window; on a YEAR
            // they do not — the anchor is 1 January, so a month test answers
            // "no" for eleven months of the year the reader is living in and
            // would drop them on the first week of January.
            return $this->weekQuery($this->isCurrent() ? $now : $this->anchor);
        }

        // ⚠️ THE MULTI-DAY WINDOW OPENS ON TODAY WHEN TODAY IS ON SCREEN, and on
        // the day the window starts otherwise — the day agenda's own rule one
        // unit wider, and for the same reason: somebody reading this month who
        // asks for their next three days means the three starting now, not the
        // three starting on the 1st.
        //
        // ⚠️ AND THE WIDTH IS THE READER'S OWN, carried in `$this->span` on
        // every window because it comes from their preference row rather than
        // from the mode. Switching from a month therefore lands on the width
        // they last chose rather than on the product's three.
        if ($mode === self::MODE_DAYS) {
            if ($this->isDays()) {
                return self::daysQuery($this->anchor, $this->span);
            }

            return self::daysQuery(
                $this->isCurrent() ? $this->nowHere()->startOfDay() : $this->gridStartInside(),
                $this->span
            );
        }

        // The list opens on this month when today is on screen, and on the
        // month the reader is looking at otherwise — the month's own rule.
        if ($mode === self::MODE_SCHEDULE) {
            return self::scheduleQuery($this->isCurrent() ? $this->nowHere() : $this->gridStartInside());
        }

        if ($mode === self::MODE_MONTH) {
            // ⚠️ A YEAR NARROWS ONTO THIS MONTH, on the same argument the day
            // makes above: somebody reading 2026 who asks for a month means the
            // one they are in, not January. A year they are not in has no such
            // answer and opens on its January, which is its anchor.
            return self::monthQuery($this->isYear() && $this->isCurrent() ? $this->nowHere() : $this->anchor);
        }

        // ⚠️ THE YEAR IS THE ANCHOR'S, in every mode including its own. A
        // reader three years out who presses the entry already lit stays three
        // years out — same rule as the week's and the day's above.
        return self::yearQuery($this->anchor);
    }

    /**
     * The first day of this window that the window is actually about.
     *
     * A month's grid opens on a Monday in the month before, and handing that
     * to the agenda would answer "the 27th of July" to somebody who asked for
     * a day in August.
     *
     * @return Carbon
     */
    private function gridStartInside(): Carbon
    {
        return $this->isMonth() ? $this->anchor->copy() : $this->gridStart->copy();
    }

    /**
     * The query that opens the week a given day falls in.
     *
     * Public because the month grid links every one of its cells at it: seven
     * columns on a 375px screen are 46px each, where a chip's own title is one
     * character and an ellipsis, so on a phone a month cell shows how much is
     * due and hands the reader to the week to see what. Any day is accepted —
     * `weekQuery()` normalises to the Monday — so a cell can pass its own date.
     *
     * @param Carbon $day
     * @return string
     */
    public function weekQueryFor(Carbon $day): string
    {
        return $this->weekQuery($day);
    }

    /**
     * The query that opens one day's agenda.
     *
     * Public for the same reason the week's is: the week grid hangs it off
     * every day number, so a reader who can see that Thursday is the full one
     * can open Thursday rather than switching mode and stepping back to it.
     *
     * @param Carbon $day
     * @return string
     */
    public static function dayQueryFor(Carbon|string $day): string
    {
        // A `Y-m-d` string goes straight through — see monthQueryFor().
        return 'cal=day&day=' . ($day instanceof Carbon ? $day->format('Y-m-d') : $day);
    }

    /**
     * The query that opens the month a given date falls in.
     *
     * Public because the year draws twelve month headings and every one of
     * them is a link: a reader who can see that March is the heavy one has to
     * be able to open March without stepping the year's own stepper into it.
     *
     * @param Carbon $month Any day in the month wanted.
     * @return string
     */
    public static function monthQueryFor(Carbon|string $month): string
    {
        // ⚠️ A STRING GOES STRAIGHT THROUGH, and that is not a convenience.
        // The year already knows each of its twelve months as `Y-m` and each
        // of its 365 days as `Y-m-d`; round-tripping every one of those
        // through Carbon would be an object built to hand back the string it
        // was built from. Nothing is validated here — `from()` reads whatever
        // arrives and answers today's window for anything it cannot parse,
        // which is the same posture one bad link deserves.
        return 'cal=month&month=' . ($month instanceof Carbon ? $month->format('Y-m') : $month);
    }

    /**
     * @param Carbon $day
     * @return string
     */
    private function weekQuery(Carbon $day): string
    {
        return 'cal=week&week=' . $day->copy()->startOfWeek($this->firstDay)->format('Y-m-d');
    }

    /**
     * ⚠️ IT REUSES `?day=`, which is the agenda's parameter. One date field for
     * the two modes that are about a date rather than a calendar unit, so
     * stepping from a three-day window into the agenda and back keeps the URL
     * legible — and `from()` reads the field it needs for the mode it was
     * given, which is what it already did for `?week=` and `?month=`.
     *
     * @param Carbon $first The first day drawn.
     * @param int $span How many days, already clamped.
     * @return string
     */
    private static function daysQuery(Carbon $first, int $span): string
    {
        return 'cal=' . self::MODE_DAYS
            . '&day=' . $first->format('Y-m-d')
            . '&span=' . $span;
    }

    /**
     * @param Carbon $day
     * @return string
     */
    private static function dayQuery(Carbon $day): string
    {
        return self::dayQueryFor($day);
    }

    /**
     * @param Carbon $month
     * @return string
     */
    private static function monthQuery(Carbon $month): string
    {
        return self::monthQueryFor($month);
    }

    /**
     * @param Carbon $month Any day in the month wanted.
     * @return string
     */
    private static function scheduleQuery(Carbon $month): string
    {
        return 'cal=' . self::MODE_SCHEDULE . '&month=' . $month->format('Y-m');
    }

    /**
     * @param Carbon $year Any day in the year wanted.
     * @return string
     */
    private static function yearQuery(Carbon $year): string
    {
        return 'cal=year&year=' . $year->format('Y');
    }
}
