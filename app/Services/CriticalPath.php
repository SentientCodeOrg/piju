<?php

namespace App\Services;

/**
 * Which work cannot slip without moving the end of the project.
 *
 * The arrows say what is waiting on what. This says which of those chains is
 * the one that matters: the run of tasks with no slack in it, where a day lost
 * anywhere along the line is a day lost at the end.
 *
 * ⚠️ FLOAT, NOT "THE LONGEST CHAIN". The obvious reading of "critical path" is
 * the longest run of dependencies, and it is wrong here — a long chain that
 * finishes a fortnight early is not critical, and a two-task chain landing on
 * the last day is. What is computed is each task's FLOAT: how far its deadline
 * could move before it pushed something else, and through that the end of the
 * project. Zero float is critical; NEGATIVE float is critical and already
 * broken, which is the same task {@see GanttLinks::violates()} draws a red
 * arrow into.
 *
 * ⚠️ THE DATES ARE FIXED, WHICH IS NOT WHAT A TEXTBOOK CPM ASSUMES. Classical
 * critical-path method is given durations and a start, and SCHEDULES the work.
 * Nothing here schedules anything: a task has the dates somebody gave it, and
 * the question is what those dates already imply. So the walk is backwards
 * only — latest finish, then float — and there is no forward pass, because the
 * earliest start of everything is simply when it is.
 *
 * ⚠️ A FINISHED TASK IS STILL ON THE PATH. It cannot slip, so a live-project
 * reading would drop it — and the path would then appear to begin in the middle
 * of a chain, with nothing to say why the dates after it are what they are. The
 * same argument phase 3 made for keeping a finished blocker's arrow: the chart
 * shows the shape of the plan, and what has been done is part of that shape.
 *
 * ⚠️ AND ON A BOARD WITH NO LINKS AT ALL, whatever is due last is critical.
 * That is the definition doing its job rather than a hole in it — the last
 * thing to finish is by construction the thing whose slip moves the end — but
 * it is also why this is a control the reader turns ON. Drawn unasked it would
 * mark a handful of unrelated deadlines on every board in the product and teach
 * people that the marker means nothing.
 *
 * ⚠️ PURE, LIKE {@see TimelineWindow} AND {@see GanttLinks} BESIDE IT. No
 * query, no window, no browser: rows in, ids out.
 *
 * @see dev-docs/2026-09-02-pijuapp-gantt-and-per-board-views.md §5.4
 * @package App\Services
 */
final class CriticalPath
{
    /**
     * How many links the walk will follow before it gives up.
     *
     * ⚠️ NOT A GUARD AGAINST A RING. {@see TaskDependencyService::link()}
     * refuses a link that would make one, so the graph cannot cycle and this
     * walk cannot hang. It is a guard against a graph big enough that the
     * answer costs more than it is worth on a page render — and the honest
     * behaviour past it is to mark NOTHING rather than to mark half a path,
     * because half a critical path is a claim about work that is not true.
     */
    public const MAX_EDGES = 5000;

    /**
     * The tasks with no slack, and the links that carry it between them.
     *
     * ⚠️ ONE ANSWER, NOT TWO CALLS. Whether an EDGE is on the path is decided
     * by the same backward pass that decides whether a TASK is: it is the edge
     * that pinned the blocker's latest finish. Asked separately, the second
     * answer would have to re-derive the first and could disagree with it.
     *
     * @param array<int, array{start: ?string, due: ?string}> $bars The tasks on
     *        the chart, keyed by id. A task with no bar is not on screen and
     *        cannot be marked, so it is not in the graph either.
     * @param array<int, array{blocker: int, blocked: int}> $links
     * @return array{tasks: array<int, bool>, links: array<string, bool>} Both
     *         keyed for `isset()`; a link's key is "blocker:blocked".
     */
    public static function of(array $bars, array $links): array
    {
        $none = ['tasks' => [], 'links' => []];

        if ($bars === [] || count($links) > self::MAX_EDGES) {
            return $none;
        }

        $ends = [];
        $begins = [];
        $latest = null;

        foreach ($bars as $id => $bar) {
            // ⚠️ THE SAME FALLBACK EVERY OTHER READER OF THESE DATES MAKES:
            // "one date is a moment at that date", which is what
            // TimelineWindow::bar() draws and what GanttLinks::violates()
            // compares. A third reading here would put the path on a different
            // set of tasks from the arrows over it.
            $end = self::day($bar['due'] ?? $bar['start'] ?? null);
            $begin = self::day($bar['start'] ?? $bar['due'] ?? null);

            if ($end === null || $begin === null) {
                continue;
            }

            // A due date before its start — old rows exist, and the form no
            // longer allows it — is read as a moment at the due date rather
            // than as a negative duration, which would give the backward pass a
            // task that takes less than no time.
            $ends[(int) $id] = $end;
            $begins[(int) $id] = min($begin, $end);

            if ($latest === null || $end > $latest) {
                $latest = $end;
            }
        }

        if ($latest === null) {
            return $none;
        }

        // What each task blocks, among the tasks that are actually drawn.
        $blocks = [];

        foreach ($links as $link) {
            $from = (int) ($link['blocker'] ?? 0);
            $to = (int) ($link['blocked'] ?? 0);

            if ($from === $to || !isset($ends[$from], $ends[$to])) {
                continue;
            }

            $blocks[$from][$to] = true;
        }

        // ⚠️ THE ORDER OF THE WALK IS THE WHOLE ALGORITHM, and it is why this
        // sorts rather than recursing. A task's latest finish depends on its
        // successors' latest STARTS, so every successor has to be answered
        // first — and taking the tasks latest-ending first does that, because a
        // link points forward in time. Where one does not — a blocker that
        // finishes after its dependant starts, the violated case — the successor
        // may not have been answered yet, and it falls back to the dates it
        // actually has. That is the honest answer for a plan that contradicts
        // itself, and it is already drawn as a red arrow.
        $order = array_keys($ends);
        usort($order, static fn (int $a, int $b): int => $ends[$b] <=> $ends[$a]);

        $latestFinish = [];
        $tasks = [];
        $binding = [];

        foreach ($order as $id) {
            $limit = null;
            $pinnedBy = [];

            foreach (array_keys($blocks[$id] ?? []) as $next) {
                // The last day this may end is the day before its dependant
                // must begin — and where that dependant is ITSELF squeezed,
                // the day before the latest day IT could begin. That is its own
                // latest finish less however long it takes, which is the
                // backward pass: without it a chain finishing a fortnight early
                // would be marked critical all the way down, because each link
                // would look only at the next task's fixed start.
                $length = $ends[$next] - $begins[$next];
                $startsBy = ($latestFinish[$next] ?? $ends[$next]) - $length;
                $by = $startsBy - 1;

                if ($limit === null || $by < $limit) {
                    $limit = $by;
                    $pinnedBy = [$next];
                } elseif ($by === $limit) {
                    // Two successors equally tight: both edges are on the path.
                    $pinnedBy[] = $next;
                }
            }

            // Nothing waiting on it: the only thing it must not push is the end
            // of the project.
            $latestFinish[$id] = $limit ?? $latest;

            if ($latestFinish[$id] <= $ends[$id]) {
                $tasks[$id] = true;
                $binding[$id] = $pinnedBy;
            }
        }

        // ⚠️ AN EDGE IS ON THE PATH WHEN BOTH ENDS ARE, AND IT IS THE ONE THAT
        // PINNED THE BLOCKER. Both ends critical is not enough on its own: two
        // tasks can each be critical through different chains and be joined by a
        // link with a week of slack in it, and drawing that as part of the path
        // would say the slack is not there.
        $edges = [];

        foreach ($binding as $id => $pinnedBy) {
            foreach ($pinnedBy as $next) {
                if (isset($tasks[$next])) {
                    $edges[$id . ':' . $next] = true;
                }
            }
        }

        return ['tasks' => $tasks, 'links' => $edges];
    }

    /**
     * A `Y-m-d` as a count of days, or null when it is not a date.
     *
     * ⚠️ UTC, AND NOT `strtotime()` IN THE SERVER'S ZONE. This arithmetic
     * subtracts one date from another and the answer must be a whole number of
     * days on the day a clock changes — which it is not if midnight is an hour
     * closer on one side of the sum than the other.
     *
     * @param string|null $iso
     * @return int|null
     */
    private static function day(?string $iso): ?int
    {
        if ($iso === null || preg_match('/^\d{4}-\d{2}-\d{2}$/', $iso) !== 1) {
            return null;
        }

        $stamp = gmmktime(0, 0, 0, (int) substr($iso, 5, 2), (int) substr($iso, 8, 2), (int) substr($iso, 0, 4));

        return $stamp === false ? null : (int) round($stamp / 86400);
    }
}
