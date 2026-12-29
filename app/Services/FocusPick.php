<?php

namespace App\Services;

use Illuminate\Support\Carbon;

/**
 * Which one task the focus screen shows.
 *
 * ⚠️ THE WHOLE PRODUCT IS BUILT TO SHOW EVERYTHING AT ONCE, and that is the
 * problem this answers. Home draws four stacks of cards, My tasks draws a
 * whole workload, a space draws a board — and for a reader who cannot cheaply
 * choose between them, being shown eleven things they owe means paying the
 * choosing cost eleven times and starting none of them. There is nowhere in the
 * product that shows one task, so this decides which one it would be.
 *
 * ⚠️ IT PICKS, IT NEVER ASSIGNS. Nothing here writes; the reader keeps every
 * control they had. This is an opinion about reading order and no more, which
 * is why it is pure and why {@see chooseFrom()} can be handed any list at all.
 *
 * ⚠️ THE ORDER IS THE TWO THE PRODUCT ALREADY HAS, composed. {@see DueBucket}
 * says which "when" a task falls into and {@see PriorityBucket} says which rank
 * — both already carry a reading order, both already have their boundaries
 * pinned by tests, and inventing a third ordering here would be a screen that
 * disagreed with the two pages beside it about what is urgent.
 *
 * ⚠️ AND IT CAN NEVER RETURN NOTHING WHILE ANY WORK EXISTS. A reader arrives at
 * this screen because they could not choose; handing them an empty state that
 * means "you have skipped everything" would be a dead end at exactly the wrong
 * moment. Skipping past the last candidate WRAPS — see {@see chooseFrom()} —
 * and the only empty answer is the true one, that there is no open work at all.
 *
 * Pure: tasks in, one task out. No container, no database, no request. Every
 * rule above is pinned in tests/Unit/Tasks/FocusPickTest.php.
 *
 * @package App\Services
 */
final class FocusPick
{
    /**
     * How many skipped ids a URL will carry before it starts forgetting the
     * oldest.
     *
     * ⚠️ A BOUND ON A QUERY STRING, not on the reader. Skipping is stateless —
     * the ids ride in `?skip=` rather than in a session — so the list has to
     * stop growing somewhere, and a reader who has pressed past twenty tasks
     * has told us enough about this sitting. Dropping the OLDEST is what makes
     * the wrap in {@see chooseFrom()} arrive gradually rather than all at once.
     */
    public const MAX_SKIPPED = 20;

    /**
     * Rank one task: lower sorts first.
     *
     * ⚠️ DEADLINE OUTRANKS PRIORITY, and not the other way round. A low task
     * that is three days late is work somebody is already waiting on; an urgent
     * one due next month is not yet work at all. Home draws the same two
     * facts and lets the reader choose which heads the page — this screen
     * cannot, because it shows one task and has to have an opinion.
     *
     * ⚠️ AND THE THIRD KEY IS THE DATE ITSELF, WHICH IS NOT REDUNDANT. There
     * is one `overdue` bucket, so a task five days late and one five YEARS late
     * are indistinguishable by the first two keys — and falling from there
     * straight to the id would rank a backlog by the order somebody happened to
     * type it in. Oldest first is the same reading order the bin, the digest
     * and OverdueShift's anchor already use, and it is information the row is
     * carrying anyway.
     *
     * ⚠️ IT DOES NOT PROMOTE ANYTHING PAST A PRIORITY. It breaks ties INSIDE a
     * bucket and rank, so "deadline bucket outranks priority" — the rule the
     * whole order rests on — is untouched: an urgent task overdue by a day
     * still leads a low one overdue by a decade.
     *
     * ⚠️ `$today` IS REQUIRED — {@see DueBucket::for()}'s own parameter is,
     * and this is a straight pass-through to it. "Overdue" is a question about
     * whoever is reading the ranking, never the process clock; see
     * dev-docs/2026-09-02-pijuapp-time-zones.md.
     *
     * @param string|null $dueDate A 'Y-m-d' date, or null.
     * @param string|null $priority A raw `priority` value, or null.
     * @param Carbon $today The reader's own today.
     * @return array{0: int, 1: int, 2: string} Due bucket, priority, then the
     *         date as a sortable string — undated last, inside its own bucket.
     */
    public static function rank(?string $dueDate, ?string $priority, Carbon $today): array
    {
        $due = array_search(DueBucket::for($dueDate, $today), DueBucket::ORDER, true);
        $rank = array_search(PriorityBucket::for($priority), PriorityBucket::ORDER, true);

        // ⚠️ SORTED AS A STRING, which `Y-m-d` allows and no other format here
        // would. The high sentinel keeps an undated row last among its own
        // kind rather than first — every row in the `undated` bucket has one,
        // so it never decides anything across buckets.
        $day = $dueDate === null || trim($dueDate) === '' ? '9999-12-31' : substr(trim($dueDate), 0, 10);

        // Neither search can miss — both classifiers return a member of the
        // array being searched — but a false would sort ahead of everything as
        // 0, which is the loudest possible way for a bug elsewhere to arrive.
        return [
            $due === false ? count(DueBucket::ORDER) : $due,
            $rank === false ? count(PriorityBucket::ORDER) : $rank,
            $day,
        ];
    }

    /**
     * The one task to show, and whether the skip list had to be forgotten.
     *
     * ⚠️ WRAPPING IS A REAL ANSWER, AND THE SCREEN SAYS SO. When every
     * candidate has been skipped, this returns the first-ranked task again and
     * reports it — so the page can say "that is everything, starting over"
     * rather than either dead-ending or silently pretending the skips never
     * happened. A reader who has been round the whole list has learnt something
     * true about their day; being told is part of the answer.
     *
     * ⚠️ THE SORT IS STABLE ON ID. Two tasks due the same day at the same rank
     * would otherwise swap places between requests, and a focus screen that
     * shows a different task on reload is one nobody can trust.
     *
     * ⚠️ `$today` IS REQUIRED, AND MOVED AHEAD OF `$skipped` — the same reason
     * {@see TaskGrouping::group()} moved its own `$now`: a required parameter
     * cannot simply replace an optional one in the last slot without PHP
     * treating every parameter before it as required too (a deprecation that
     * would have made a bare `chooseFrom($candidates, $skipped)` — this
     * method's own OLD shape at every caller — an ArgumentCountError instead
     * of quietly defaulting). Every caller now threads the day it already
     * holds; there is no leaf here that could reach for `readerToday()`
     * instead, because this is pure and takes no container.
     *
     * @param iterable<int, object> $candidates Anything with `id`, `due_date`
     *        and `priority`. Already filtered: this method knows nothing about
     *        completion, access or blockers.
     * @param Carbon $today The reader's own today.
     * @param array<int, int> $skipped Ids the reader has pressed past.
     * @return array{task: object|null, wrapped: bool}
     */
    public static function chooseFrom(iterable $candidates, Carbon $today, array $skipped = []): array
    {
        $ranked = [];

        foreach ($candidates as $task) {
            $due = $task->due_date ?? null;

            $ranked[] = [
                'task' => $task,
                'sort' => array_merge(
                    self::rank(
                        // A Carbon column and a plain string both reach here —
                        // the query returns models, the tests hand plain
                        // objects — and DueBucket takes the first ten
                        // characters of either.
                        $due === null ? null : (string) ($due instanceof \DateTimeInterface ? $due->format('Y-m-d') : $due),
                        $task->priority ?? null,
                        $today
                    ),
                    [(int) $task->id]
                ),
            ];
        }

        if ($ranked === []) {
            return ['task' => null, 'wrapped' => false];
        }

        usort($ranked, fn (array $a, array $b): int => $a['sort'] <=> $b['sort']);

        $skip = array_flip(array_map('intval', $skipped));

        foreach ($ranked as $row) {
            if (!isset($skip[(int) $row['task']->id])) {
                return ['task' => $row['task'], 'wrapped' => false];
            }
        }

        // Everything has been skipped. Start again rather than dead-end, and
        // say that is what happened.
        return ['task' => $ranked[0]['task'], 'wrapped' => true];
    }

    /**
     * The skip list a request carried, cleaned.
     *
     * ⚠️ IT ARRIVES FROM A URL BAR, so every rule here is about a hostile or
     * stale string rather than about the button that normally writes it: ints
     * only, no duplicates, nothing falsy, and capped. A page that 500s on its
     * own query string is worse than one that ignores it — the same rule
     * {@see MyTaskQuery::scopeFrom()} follows.
     *
     * @param mixed $raw The raw `skip` parameter: a comma-separated list.
     * @return array<int, int>
     */
    public static function skippedFrom($raw): array
    {
        if (!is_string($raw) || trim($raw) === '') {
            return [];
        }

        $ids = [];

        foreach (explode(',', $raw) as $part) {
            $id = (int) trim($part);

            if ($id > 0) {
                $ids[$id] = true;
            }
        }

        // ⚠️ THE OLDEST GO, NOT THE NEWEST. The reader's most recent skips are
        // the ones they would notice coming back.
        return array_slice(array_keys($ids), -self::MAX_SKIPPED);
    }

    /**
     * The skip list with one more id on it, as a URL writes it.
     *
     * @param array<int, int> $skipped
     * @param int $add
     * @return string
     */
    public static function skipParam(array $skipped, int $add): string
    {
        $ids = $skipped;
        $ids[] = $add;

        return implode(',', array_slice(array_values(array_unique(array_map('intval', $ids))), -self::MAX_SKIPPED));
    }
}
