<?php

namespace App\Services;

/**
 * Work that lasts more than one day, laid across a calendar grid as a bar.
 *
 * ⚠️ A TASK HAS TWO DATES AND THE CALENDAR DREW ONE. `start_date` has always
 * been there — the timeline draws bars from it — but every calendar bucketed by
 * `due_date` alone, so a fortnight of work appeared as a single chip on the day
 * it ends and was invisible on the thirteen days somebody is doing it.
 *
 * ⚠️ LANES, NOT A PILE. Two bars crossing the same week have to keep the same
 * vertical position in every cell they pass through, or the bar breaks into
 * steps: a cell holding one bar would draw it at the top while its neighbour,
 * holding two, draws the same bar second. So each week row packs its bars into
 * lanes, and a cell whose lane is empty draws a SPACER of the same height. That
 * is what makes seven separate grid cells read as one continuous strip.
 *
 * ⚠️ THE ROWS ARE CHUNKS OF SEVEN, and that is the grid's own shape rather than
 * an assumption: {@see CalendarWindow} opens a month on a Monday and closes it
 * on a Sunday, a week is its seven days, and a day is one cell.
 *
 * Pure — string dates in, arrays out. No container, no database, no Carbon: the
 * days arrive already formatted and contiguous, so every question here is
 * answered with `strcmp` and an index. Every boundary is an off-by-one worth a
 * test.
 *
 * @package App\Services
 */
final class CalendarSpans
{
    /** How many cells a grid row holds. */
    private const ROW = 7;

    /**
     * Split one screen's chips into single days, bars, and the days those bars
     * cover.
     *
     * @param array<int, array<string, mixed>> $chips Every dated chip on the
     *        screen, in the order the page put them. {@see CalendarChip}.
     * @param array<int, string> $days The window's days as `Y-m-d`, in grid
     *        order and contiguous. {@see CalendarWindow::days()}.
     * @return array{
     *     byDate: array<string, array<int, array<string, mixed>>>,
     *     rows: array<string, array<int, array<string, mixed>|null>>,
     *     covering: array<string, array<int, array<string, mixed>>>
     * } `byDate` is what a cell lists under its bars — the chips that belong to
     *   ONE day. `rows` is the lane strip for each day: a SEGMENT where a bar
     *   begins, a `continues` entry naming the bar that merely crosses this day,
     *   or null for a lane nothing is in. `covering` is the bars themselves, by
     *   every day they cross, which is what the day agenda reads and what the
     *   month counts.
     */
    public static function plan(array $chips, array $days): array
    {
        $byDate = [];
        $bars = [];

        foreach ($chips as $chip) {
            if (self::isBar($chip)) {
                $bars[] = $chip;

                continue;
            }

            $due = self::date($chip['due'] ?? null);

            if ($due !== null) {
                $byDate[$due][] = $chip;
            }
        }

        ksort($byDate);

        if ($days === [] || $bars === []) {
            return ['byDate' => $byDate, 'rows' => [], 'covering' => []];
        }

        $windowStart = $days[0];
        $windowEnd = $days[count($days) - 1];
        $clipped = [];

        foreach ($bars as $bar) {
            $start = max((string) $bar['start'], $windowStart);
            $end = min((string) $bar['due'], $windowEnd);

            // Entirely before or after what is on screen.
            if ($start > $end) {
                continue;
            }

            $clipped[] = ['chip' => $bar, 'start' => $start, 'end' => $end];
        }

        return [
            'byDate' => $byDate,
            'rows' => self::lanes($clipped, $days),
            'covering' => self::covering($clipped, $days),
        ];
    }

    /**
     * One day's bars ahead of one day's chips.
     *
     * ⚠️ THE DAY MODE IS NOT A GRID, so it draws no lanes — a bar there is a
     * row in the all-day band like any other all-day task, which is what a
     * fortnight of work IS on the Tuesday in the middle of it.
     *
     * ⚠️ ONE DAY, NOT THE WHOLE MAP. Merging every day of the window was work
     * thrown away on every render that is not a day — which is most of them.
     * {@see DayAgenda::forWindow()} asks for the one day it is about, after it
     * has decided there is an agenda at all.
     *
     * @param array<int, array<string, mixed>> $chips The day's own chips.
     * @param array<int, array<string, mixed>> $bars The bars crossing it.
     * @return array<int, array<string, mixed>>
     */
    public static function onDay(array $chips, array $bars): array
    {
        return array_merge($bars, $chips);
    }

    /**
     * The Agenda list's days: each day's chips with the bars that BEGIN there,
     * and no day that has nothing.
     *
     * ⚠️ A BAR IS LISTED ONCE, on `max(start, first day)`. {@see onDay()} gives
     * a day every bar crossing it, which the day grid wants; a list that did the
     * same would print a fortnight of work as fourteen rows.
     *
     * @param array<string, array<int, array<string, mixed>>> $byDate {@see plan()}'s `byDate`.
     * @param array<string, array<int, array<string, mixed>>> $covering {@see plan()}'s `covering`.
     * @param array<int, string> $days The page's days as `Y-m-d`, contiguous.
     * @return array<string, array<int, array<string, mixed>>>
     */
    public static function listed(array $byDate, array $covering, array $days): array
    {
        $listed = [];

        foreach ($days as $day) {
            $bars = array_values(array_filter(
                $covering[$day] ?? [],
                static fn (array $bar): bool => max((string) self::date($bar['start'] ?? null), $days[0]) === $day
            ));
            $chips = self::onDay($byDate[$day] ?? [], $bars);

            if ($chips !== []) {
                $listed[$day] = $chips;
            }
        }

        return $listed;
    }

    /**
     * Whether this chip is drawn as a bar rather than as a chip on one day.
     *
     * ⚠️ A START ALONE IS NOT A BAR, and neither is a start on the due date.
     * One cell can say everything about a task that begins and ends the same
     * day, and a one-cell bar would only cost it its facts.
     *
     * @param array<string, mixed> $chip
     * @return bool
     */
    public static function isBar(array $chip): bool
    {
        $start = self::date($chip['start'] ?? null);
        $due = self::date($chip['due'] ?? null);

        return $start !== null && $due !== null && $start < $due;
    }

    /**
     * Pack the bars of each grid row into lanes, and answer per day.
     *
     * @param array<int, array{chip: array<string, mixed>, start: string, end: string}> $bars
     * @param array<int, string> $days
     * @return array<string, array<int, array<string, mixed>|null>>
     */
    private static function lanes(array $bars, array $days): array
    {
        $rows = [];

        foreach (array_chunk($days, self::ROW) as $week) {
            $rowStart = $week[0];
            $rowEnd = $week[count($week) - 1];

            $here = array_values(array_filter(
                $bars,
                static fn (array $bar): bool => $bar['start'] <= $rowEnd && $bar['end'] >= $rowStart
            ));

            // ⚠️ LONGEST FIRST WITHIN A DAY, so the bar that crosses the whole
            // week sits above the two-day one rather than under whichever
            // happened to be loaded first — and so the same pair lands in the
            // same order on every screen that draws them.
            usort($here, static function (array $a, array $b): int {
                return ($a['start'] <=> $b['start'])
                    ?: ($b['end'] <=> $a['end'])
                    ?: ((int) ($a['chip']['id'] ?? 0) <=> (int) ($b['chip']['id'] ?? 0));
            });

            /** @var array<int, string> $lastEnd Lane index → the last day it is busy. */
            $lastEnd = [];
            $placed = [];

            foreach ($here as $bar) {
                $from = max($bar['start'], $rowStart);
                $to = min($bar['end'], $rowEnd);
                $lane = 0;

                while (isset($lastEnd[$lane]) && $lastEnd[$lane] >= $from) {
                    $lane++;
                }

                $lastEnd[$lane] = $to;
                $placed[] = $bar + ['lane' => $lane, 'from' => $from, 'to' => $to];
            }

            foreach ($week as $day) {
                // ⚠️ EVERY LANE THAT CROSSES THIS DAY, not only the bars that
                // BEGIN on it. A bar is drawn once, by the cell it starts in,
                // and reaches across its neighbours — so those neighbours draw
                // a spacer in its lane, or everything below it steps up.
                $crossing = [];

                foreach ($placed as $bar) {
                    if ($day < $bar['from'] || $day > $bar['to']) {
                        continue;
                    }

                    // ⚠️ A SPACER KNOWS WHOSE IT IS. On a wide screen it is an
                    // empty box holding a lane open; stacked into one column on
                    // a phone there are no columns to reach across, and the
                    // opening cell's bar would be the only place this task
                    // appeared — a day it covers would show nothing at all. So
                    // the spacer carries the chip, which the stylesheet draws on
                    // a phone and hides everywhere else.
                    $crossing[$bar['lane']] = $day === $bar['from']
                        ? self::segment($bar)
                        : ['chip' => $bar['chip'], 'continues' => true];
                }

                if ($crossing === []) {
                    continue;
                }

                // ⚠️ A LANE BELOW AN OCCUPIED ONE IS STILL null — nothing
                // crosses this day in it, and it is drawn as an empty box for
                // the same reason: the lanes under it have to stay where they
                // are. Only trailing lanes are left out.
                $rows[$day] = array_map(
                    static fn (int $lane) => $crossing[$lane] ?? null,
                    range(0, max(array_keys($crossing)))
                );
            }
        }

        return $rows;
    }

    /**
     * A bar, as the cell it begins in draws it.
     *
     * ⚠️ ONE ELEMENT PER ROW, `cells` WIDE — not one box per day. Seven boxes
     * could not share a title: a name would be cut to the width of the first
     * cell, which for "Publish the June newsletter" on a week grid is "Publish
     * the J…" over six empty cells of its own bar. So the opening cell draws
     * the whole run and the cells it reaches across draw spacers, which is also
     * what makes the bar ONE thing to click, drag and grab an end of.
     *
     * @param array{chip: array<string, mixed>, start: string, end: string, from: string, to: string} $bar
     * @return array<string, mixed>
     */
    private static function segment(array $bar): array
    {
        return [
            'chip' => $bar['chip'],
            'cells' => self::nights($bar['from'], $bar['to']) + 1,
            // ⚠️ THE REAL EDGES, not the row's. A grip belongs on the day the
            // task actually starts or ends — a bar clipped by the window or cut
            // by the end of a week has no edge there to drag.
            //
            // ⚠️ AND THE SQUARED-OFF ENDS ARE THESE TWO NEGATED, which is why
            // they are not stated: a bar carries on past this row exactly where
            // it has no edge here, and two more fields saying so would be two
            // more things to keep in step.
            'starts' => $bar['from'] === self::date($bar['chip']['start'] ?? null),
            'ends' => $bar['to'] === self::date($bar['chip']['due'] ?? null),
        ];
    }

    /**
     * How many nights lie between two `Y-m-d` dates.
     *
     * ⚠️ NO TIMEZONE, NO DST. Both dates are plain days, and a bar's width is a
     * count of cells rather than a duration — `strtotime` on two midnights an
     * hour apart across a clock change would answer 0 for a bar that is drawn
     * two cells wide.
     *
     * @param string $from
     * @param string $to
     * @return int
     */
    private static function nights(string $from, string $to): int
    {
        $start = new \DateTimeImmutable($from . ' 00:00:00', new \DateTimeZone('UTC'));
        $end = new \DateTimeImmutable($to . ' 00:00:00', new \DateTimeZone('UTC'));

        return (int) $start->diff($end)->days;
    }

    /**
     * Each bar against every day of the window it crosses.
     *
     * ⚠️ AND ITS CLOCK GOES ON THE LAST DAY ONLY. `due_time` is when the work
     * is DUE; a bar carrying it into every day it crosses would draw a 14:30
     * block on each of them in the agenda, which is a fortnight of meetings
     * nobody has.
     *
     * @param array<int, array{chip: array<string, mixed>, start: string, end: string}> $bars
     * @param array<int, string> $days
     * @return array<string, array<int, array<string, mixed>>>
     */
    private static function covering(array $bars, array $days): array
    {
        $index = array_flip($days);
        $covering = [];

        foreach ($bars as $bar) {
            // ⚠️ ASKED, NOT ASSUMED. Both dates are clipped to the window, so
            // on a contiguous list they are always in it — but the contract is
            // a docblock, and a caller handing over a filtered list would make
            // this an undefined key: PHP answers null, the loop starts at null,
            // and $days[null] fills the map with garbage the agenda then draws.
            if (!isset($index[$bar['start']], $index[$bar['end']])) {
                continue;
            }

            for ($i = $index[$bar['start']]; $i <= $index[$bar['end']]; $i++) {
                $day = $days[$i];
                $covering[$day][] = $day === ($bar['chip']['due'] ?? null)
                    ? $bar['chip']
                    : array_merge($bar['chip'], ['time' => null, 'minutes' => null]);
            }
        }

        return $covering;
    }

    /**
     * A `Y-m-d` string, or null for anything else.
     *
     * @param mixed $raw
     * @return string|null
     */
    private static function date($raw): ?string
    {
        if (!is_string($raw) || preg_match('/^\d{4}-\d{2}-\d{2}$/', $raw) !== 1) {
            return null;
        }

        return $raw;
    }
}
