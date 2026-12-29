<?php

namespace App\Services;

/**
 * Which dependency links a Gantt can draw, and which it can only count.
 *
 * The `dependencies` table has been there since the drawer learned to say "this
 * is waiting on that". The chart has never read it: a Gantt whose bars carry no
 * arrows answers "when does this happen" and not "what happens if this slips",
 * which is the question the view is for.
 *
 * ⚠️ PURE, LIKE {@see TimelineWindow} BESIDE IT, AND FOR THE SAME REASON. What
 * is decided here — which edges are drawable, which are violated, what a bar's
 * badge counts — is arithmetic over rows the caller already has, and a service
 * that queried would be one the geometry tests could not run without a
 * database. The one query lives in {@see TaskDependencyService::linksAmong()}.
 *
 * ⚠️ AN EDGE WITH ONE END OFF THE CHART IS A NUMBER, NEVER AN ARROW. A link to
 * a task on another board, or to one whose dates put it outside the window, has
 * nowhere to point — and an arrow to nowhere is worse than a count, because it
 * claims a position. The bar says "2 more" instead, which is true and is the
 * cue to open the drawer, where both ends are named.
 *
 * @see dev-docs/2026-09-02-pijuapp-gantt-and-per-board-views.md §5.2
 * @package App\Services
 */
final class GanttLinks
{
    /**
     * How many arrows one chart will draw before it stops.
     *
     * ⚠️ NOT TIMIDITY, AND NOT A LIMIT ON THE DATA. Every edge is still
     * counted — an edge past this ceiling becomes a badge like any other
     * off-chart one — so nothing disappears. What it bounds is the SVG: arrows
     * are laid out in the browser by measuring both bars, per arrow, on every
     * zoom step, and a board where four hundred tasks each block three others
     * is twelve hundred forced layouts per press. A chart that dense is
     * unreadable as a web of lines anyway; past this the honest drawing is
     * numbers.
     */
    public const MAX_ARROWS = 300;

    /**
     * Split a page's links into what can be drawn and what can only be counted.
     *
     * @param array<int, array{start: ?string, due: ?string}> $bars The tasks
     *        that got a bar, keyed by id. A task with no bar is not on the
     *        chart, whatever the reason — no dates, outside the window, or on a
     *        board this reader cannot open.
     * @param array<int, array{blocker: int, blocked: int}> $links What
     *        {@see TaskDependencyService::linksAmong()} answered.
     * @return array{arrows: array<int, array{from: int, to: int, violated: bool}>,
     *         more: array<int, int>} `more` is keyed by the id of the end that
     *         IS on the chart.
     */
    public static function plan(array $bars, array $links): array
    {
        $arrows = [];
        $more = [];
        $seen = [];

        foreach ($links as $link) {
            $from = (int) ($link['blocker'] ?? 0);
            $to = (int) ($link['blocked'] ?? 0);

            // ⚠️ A ROW POINTING AT ITSELF IS NOT DRAWN AND NOT COUNTED. The
            // service refuses to write one, and an old row or a direct write
            // that got past it would be an arrow leaving a bar and arriving
            // back at it — which reads as a rendering fault rather than as bad
            // data, and would be reported as one.
            if ($from < 1 || $to < 1 || $from === $to) {
                continue;
            }

            // The same edge twice is one arrow. `uq_dependencies` makes this
            // impossible today; a chart is not the place to find out it stopped
            // being.
            $key = $from . ':' . $to;

            if (isset($seen[$key])) {
                continue;
            }

            $seen[$key] = true;

            $fromBar = $bars[$from] ?? null;
            $toBar = $bars[$to] ?? null;

            if ($fromBar === null || $toBar === null) {
                // One end is off the chart. Count it against whichever end IS
                // on it; an edge with NEITHER end drawn is nothing to say here
                // — it belongs to two tasks the reader is not looking at.
                if ($fromBar !== null) {
                    $more[$from] = ($more[$from] ?? 0) + 1;
                }

                if ($toBar !== null) {
                    $more[$to] = ($more[$to] ?? 0) + 1;
                }

                continue;
            }

            if (count($arrows) >= self::MAX_ARROWS) {
                // Past the ceiling the edge is still the reader's business, so
                // it is counted at both ends rather than dropped. See the
                // constant.
                $more[$from] = ($more[$from] ?? 0) + 1;
                $more[$to] = ($more[$to] ?? 0) + 1;

                continue;
            }

            $arrows[] = [
                'from' => $from,
                'to' => $to,
                'violated' => self::violates($fromBar, $toBar),
            ];
        }

        ksort($more);

        return ['arrows' => $arrows, 'more' => $more];
    }

    /**
     * Whether the plan contradicts itself across one link.
     *
     * A blocker must FINISH before the thing it blocks may START. So the link
     * is violated when the blocker's last day falls on or after the blocked
     * task's first day — same day included, because a task cannot begin on the
     * morning its blocker is still being finished.
     *
     * ⚠️ THIS IS A STATEMENT ABOUT THE DATES, NOT ABOUT THE WORK. Nothing here
     * refuses anything and nothing is corrected: a plan where a dependant
     * starts before its blocker ends is a real and common state — somebody
     * moved a date and has not moved the other one yet — and the chart's job is
     * to make it visible rather than to argue with it. {@see TaskDependencyService}
     * refuses only the ring, which is the one that cannot be true at all.
     *
     * ⚠️ A ONE-DATE TASK IS A MOMENT AT THAT DATE, the same reading
     * {@see TimelineWindow::bar()} makes: a task with only a deadline has a
     * moment rather than a duration, so both ends of the comparison fall back
     * to whichever date it has. Both bars are on the chart, so at least one
     * date is there by definition.
     *
     * @param array{start: ?string, due: ?string} $blocker
     * @param array{start: ?string, due: ?string} $blocked
     * @return bool
     */
    public static function violates(array $blocker, array $blocked): bool
    {
        $ends = $blocker['due'] ?? $blocker['start'] ?? null;
        $begins = $blocked['start'] ?? $blocked['due'] ?? null;

        if ($ends === null || $begins === null) {
            return false;
        }

        // ⚠️ STRING COMPARISON, AND IT IS EXACT. These are `Y-m-d`, which sorts
        // lexicographically exactly as it sorts chronologically — parsing them
        // into Carbon to answer a `>=` would be two objects per link per page.
        return $ends >= $begins;
    }
}
