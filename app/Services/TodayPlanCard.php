<?php

namespace App\Services;

use App\Support\Formatter;

/**
 * The Home "Today" card's shape: three sources of rows in, one sorted
 * timeline out.
 *
 * Phase 6 of dev-docs/proposals/2026-08-27-tasks-time-blocks-design.md,
 * "Surfaces → 2. Home". The counterpart to {@see PlannerWeek} for the
 * planner's week strip and free-minutes header — pure, no container, no
 * database, no clock of its own, so every boundary here is a test case that
 * needs neither.
 *
 * ⚠️ THREE SOURCES, NOT ONE MERGED LIST, because the caller's three sources
 * are three different SHAPES today: {@see TimeBlockChip::from()} and
 * {@see GoogleEventChip::from()}/{@see SubscribedEventChip::from()} are the
 * shared chip shape `ReadsCalendarFeeds` already hands back, and a due-timed
 * task is a handful of facts nobody has built a chip for on this screen (see
 * {@see MyTasksController} for why it does not reuse
 * {@see CalendarChip::fromTask()}: that shape carries an assignee, labels,
 * facts and six arguments this compact card draws none of). Reading three
 * known shapes here is what lets this class do the merging, rather than
 * asking every caller to normalise first and risk three different ideas of
 * what "normalised" means.
 *
 * ⚠️ MEETINGS AND TASKS ARE FILTERED TO TIMED HERE, BLOCKS ARE NOT. A block
 * cannot be all-day — the schema's own rule, `duration_minutes` is never
 * null — so every block chip already carries a clock; a Google or subscribed
 * chip can be all-day (`time` null) and an untimed due task never reaches
 * this class at all (the caller's query is `due_time IS NOT NULL`), but
 * filtering here too is what makes "timed-only" a fact about the SHAPE this
 * class draws rather than a promise every caller has to keep on its own.
 *
 * @package App\Services
 */
final class TodayPlanCard
{
    /**
     * How many rows the timeline draws before it defers to the planner.
     *
     * ⚠️ EIGHT, NOT {@see \App\Services\OverviewDigest::ROWS}. This
     * card is a compact vertical timeline sitting among three or four other
     * cards in a 23rem-wide stack — the same width every other card on this
     * page is capped to — and eight compact rows is about what that column
     * holds before it is taller than its neighbours and starts competing
     * with the planner it exists to point at. A reader with more than that
     * planned for one day is exactly who the overflow row sends onward.
     */
    public const ROW_CAP = 8;

    /**
     * Merge, sort, cap and flag one day's rows.
     *
     * @param array<int, array<string, mixed>> $blockChips {@see TimeBlockChip::from()}
     *        shape — this reader's own time blocks for today.
     * @param array<int, array<string, mixed>> $meetingChips
     *        {@see GoogleEventChip::from()}/{@see SubscribedEventChip::from()}
     *        shape — today's Google and subscribed events, all-day chips
     *        included (they are filtered out below).
     * @param array<int, array{id: int, title: string, time: mixed,
     *        minutes: mixed, url: string, can_edit: bool, type: string}> $taskRows
     *        This reader's due-timed tasks for today, already `due_time IS
     *        NOT NULL` — see {@see \App\Services\OverviewDigest::dueTodayTimed()}.
     *        ⚠️ `can_edit` IS THE CONTROLLER'S ANSWER, never this class's: who
     *        may change what spans boards this reader holds different roles on,
     *        and {@see \App\Http\Controllers\MyTasksController::editableAmong()}
     *        is the one place that asks. A row whose id is missing from that
     *        lookup is `false`, which is the same posture `stateOf()` takes in
     *        web/menu/row.ts towards an element that declares nothing.
     * @param int $nowMinutes Minutes from midnight. The caller's clock, never
     *        one read here — the same argument {@see PlannerWeek::freeMinutes()}
     *        takes and for the same reason: every boundary stays a test case
     *        that needs no clock of its own.
     * ⚠️ THREE STATES, NOT TWO — `nextUpIndex`/`nowLineIndex`/`overflowUpcoming`
     * read together:
     *
     *   1. `nextUpIndex` (and `nowLineIndex`, always the same value) is an
     *      index into `rows`: the next-up row is drawn, emphasised, with the
     *      now-line above it. `overflowUpcoming` is false.
     *   2. All three are null/false: every row has already passed, or there
     *      are no rows at all. Nothing is emphasised, no now-line.
     *   3. `nextUpIndex`/`nowLineIndex` are null but `overflowUpcoming` is
     *      true: the next-up row is real, but the cap sliced it into the
     *      overflow — it exists past `rows`, unindexable into an array that
     *      does not hold it. The partial reads this to emphasise the
     *      overflow link itself and draw the now-line immediately above it,
     *      rather than silently showing nothing ahead when something is.
     *
     * ⚠️ EVERY ROW CARRIES THE WHOLE IDENTITY SET, and most of it is null on
     * any given row. The partial reads `taskId` and `blockId` to decide
     * which attributes a row wears — and a row shape whose keys came and went
     * by source would make that Blade a chain of `isset()`s over three
     * different arrays. A meeting carries none of them, which is the
     * whole of why it gets no menu: there is nothing on this screen a Google or
     * subscribed event can be asked, exactly as its own calendar chip is asked
     * nothing.
     *
     * ⚠️ AND THE SET IS NOT COUNTED HERE, deliberately. This said "all nine"
     * and "none of the seven" in one breath — two numbers for one list, and by
     * then neither was right — which is the same way the `blockTask` note below
     * aged. The keys are enumerated once, in {@see rowFromChip()}'s return.
     *
     * ⚠️ AND `taskId` AND `blockTask` ARE NOT THE SAME KEY TWICE. `taskId` is
     * "this row IS a task" and the partial draws it as `data-task-id`, which
     * hands the row to the drag engines (the drawer and `resort.js` used to
     * be two of them; both deleted 2026-09-18, round 5 — see
     * `TimeBlockChip.php`'s own docblock for where `[data-task-id]` binds
     * now); `blockTask` is "this row is a BLOCK, and here is the task it
     * plans time for", drawn as `data-block-task` and only ever READ — never
     * written back, never dragged, never sorted. A block row carries the
     * second and never the first. Phase 9c.
     *
     * ⚠️ IT USED TO SAY "READ BY EXACTLY TWO FILES", AND THE COUNT WAS THE
     * PART THAT AGED. It was web/menu/row.ts's "Open task" row, task-drawer.js's
     * three peek gestures, and agenda.js — which read it for the ▶ cluster
     * and for the broadcast payload, neither of them a peek. The number moved
     * twice without the sentence moving; what has never moved, and is the
     * actual reason emitting the id is safe, is that every one of them is a
     * read.
     *
     * ⚠️ ROUND 5 (2026-09-18) MOVED IT A THIRD TIME: task-drawer.js and
     * agenda.js are both deleted. The peek is now `TodayRow.tsx`'s own
     * `onPress` (`row.blockTask !== null`); the ▶ cluster is `RunChip.tsx`'s
     * `runChipGate()`. web/menu/row.ts's "Open task" row is the one reader
     * that never moved. agenda.js's broadcast-payload read has no named
     * successor here — Home's live refresh (`web/app/home/useLive.ts`) does
     * not touch `blockTask` at all, so that use may simply be gone rather
     * than ported; not chased further by this comment. Still every one of
     * them a read.
     *
     * @return array{
     *     rows: array<int, array{type: string, title: string, time: string,
     *         label: string, minutes: int, startMinutes: int, endMinutes: int, done: bool,
     *         url: ?string, taskId: ?int, canEdit: bool, taskType: string,
     *         blockId: ?int, openUrl: ?string, focusUrl: ?string,
     *         blockTask: ?int, blockTaskDo: bool,
     *         blockRepeat: ?array<string, mixed>, repeats: bool,
     *         eventId: ?string, eventHidden: bool}>,
     *     spans: array<int, array{type: string, title: string, time: string, minutes: int, done: bool}>,
     *     total: int,
     *     overflow: int,
     *     nextUpIndex: int|null,
     *     nowLineIndex: int|null,
     *     overflowUpcoming: bool
     * }
     */
    public static function build(
        array $blockChips,
        array $meetingChips,
        array $taskRows,
        int $nowMinutes,
        // ⚠️ '24h' BY DEFAULT, so an existing caller's output is unchanged —
        // this class stays container-free (no `auth()`, no `app()`), the
        // same reason {@see DayAgenda}'s own `$clock` parameter exists. The
        // caller resolves the reader's clock and passes it in.
        string $clock = '24h'
    ): array {
        $rows = [];

        foreach ($blockChips as $chip) {
            $row = self::rowFromChip(
                (string) TimeBlockChip::TYPE,
                (string) ($chip['title'] ?? ''),
                $chip['time'] ?? null,
                $chip['minutes'] ?? null,
                (bool) ($chip['done'] ?? false),
                // ⚠️ `open_url`, NOT `url` — a block's `url` is always null
                // by construction (see TimeBlockChip's own class docblock:
                // an anchor would hand the browser the pointerdown the drag
                // engines need, on the agenda this chip shape was built for).
                // This card draws no drag of its own, so the task link a
                // block names is exactly what a row here should go to.
                isset($chip['open_url']) && is_string($chip['open_url']) ? $chip['open_url'] : null,
                // ⚠️ THE BLOCK'S OWN IDENTITY, AND NEVER ITS TASK'S. The chip
                // shape carries `block_id` precisely so the task engines walk
                // past it — the drawer, calendar-dnd.js, calendar-span.js and
                // resort.js used to be four of them, all deleted 2026-09-18,
                // round 5; see TimeBlockChip's own docblock for where that
                // binding lives now — and the two URLs come out of one
                // visibility answer in TimeBlockReader, so a block that has
                // lost the words has lost both ways in at once.
                [
                    'blockId' => isset($chip['block_id']) ? (int) $chip['block_id'] : null,
                    'openUrl' => isset($chip['open_url']) && is_string($chip['open_url'])
                        ? $chip['open_url']
                        : null,
                    'focusUrl' => isset($chip['focus_url']) && is_string($chip['focus_url'])
                        ? $chip['focus_url']
                        : null,
                    // ⚠️ `blockTask` AND NEVER `taskId`, which the partial
                    // turns into `data-task-id` — the one attribute a block
                    // must not wear on any screen. This is the task the block
                    // PLANS TIME FOR, carried so the row's own click can peek
                    // at it instead of navigating; the row stays a block for
                    // every other purpose, menu included.
                    'blockTask' => isset($chip['block_task']) ? (int) $chip['block_task'] : null,
                    // ⚠️ AND WHETHER THAT TASK CAN BE FINISHED FROM THIS ROW,
                    // which is NARROWER than `blockTask` being there rather
                    // than a second saying of it. TimeBlockReader resolves the
                    // id off visibility and this off visibility AND the task
                    // still being open AND this reader holding an editor role
                    // on some board it is on — so a row can carry the id, peek
                    // at the task, and still have nothing to finish. Read
                    // straight off the chip rather than re-derived: this card
                    // asks the database nothing.
                    'blockTaskDo' => (bool) ($chip['block_task_do'] ?? false),
                    // ⚠️ THE WEAKER RIGHT, for the timer's ▶. Starting a clock
                    // is a commenter's; ticking the task off is an editor's.
                    'blockTaskTime' => (bool) ($chip['block_task_time'] ?? false),
                    // ⚠️ THE SERIES, PHASE A2 — and it travels as the rule the
                    // chip resolved rather than as a boolean plus an id, so
                    // this card cannot draw a ↻ for a rule it has no shape for.
                    // `repeats` below is derived from it here rather than read
                    // off `$chip['repeats']`: two keys saying one fact are two
                    // keys free to disagree, and the one that disagrees draws a
                    // badge over a row whose menu offers nothing to press.
                    'blockRepeat' => isset($chip['recurrence']) && is_array($chip['recurrence'])
                        ? $chip['recurrence']
                        : null,
                ],
                $clock
            );

            if ($row !== null) {
                $rows[] = $row;
            }
        }

        foreach ($meetingChips as $chip) {
            $row = self::rowFromChip(
                (string) ($chip['type'] ?? GoogleEventChip::TYPE),
                (string) ($chip['title'] ?? ''),
                $chip['time'] ?? null,
                $chip['minutes'] ?? null,
                false,
                isset($chip['url']) && is_string($chip['url']) ? $chip['url'] : null,
                // ⚠️ A MEETING HAS AN IDENTITY NOW, AND IT USED TO PASS NONE.
                // This row was an anchor to calendar.google.com and nothing
                // else, so a reader on the front page who wanted to know who
                // else was coming lost the page to somebody else's website —
                // the same trade the calendar's chip made, undone there first.
                // `event_id` is GOOGLE'S own id (never `google_events.id`,
                // which the sync rebuilds every run), and it is what
                // event-detail.js opens the panel on and web/menu/row.ts routes
                // the ⋯ on.
                //
                // ⚠️ AND IT IS NEITHER `taskId` NOR `blockId`. A meeting is not
                // work and not an hour this reader set aside: it cannot be
                // completed, timed, planned, dragged or sorted, and every one
                // of those would compile if it wore either of the other two.
                // Sixth identity, own key, own attribute.
                //
                // ⚠️ A SUBSCRIBED `.ics` MEETING REACHES HERE TOO AND CARRIES
                // NOTHING. `SubscribedEventChip` publishes no `event_id`,
                // because an `.ics` feed has no per-event address and no id
                // this product could ask its own cache about — so those rows
                // stay exactly what they were, which is a line saying the
                // reader is busy.
                [
                    'eventId' => isset($chip['event_id']) && $chip['event_id'] !== ''
                        ? (string) $chip['event_id']
                        : null,
                    // ⚠️ FAINT, NOT ABSENT — the calendar's own rule, kept
                    // here so one meeting cannot be loud on Home and quiet on
                    // the grid. The hour is still spoken for either way.
                    'eventHidden' => (bool) ($chip['event_hidden'] ?? false),
                ],
                $clock
            );

            if ($row !== null) {
                $rows[] = $row;
            }
        }

        foreach ($taskRows as $task) {
            $row = self::rowFromChip(
                'task',
                (string) ($task['title'] ?? ''),
                $task['time'] ?? null,
                $task['minutes'] ?? null,
                false,
                isset($task['url']) && is_string($task['url']) ? $task['url'] : null,
                // ⚠️ `taskType` DEFAULTS TO THE ROW'S OWN KIND, not to the
                // literal 'task' above. That first argument is what this CARD
                // calls the row — it drives `tasks-kind--…` in the class list,
                // and a due-timed task deliberately gets no kind class at all;
                // this one is what the right-click menu forks on for
                // "Approve" against "Mark complete", which is a different
                // question with a different answer for a milestone.
                [
                    'taskId' => isset($task['id']) ? (int) $task['id'] : null,
                    'canEdit' => (bool) ($task['can_edit'] ?? false),
                    'taskType' => (string) ($task['type'] ?? 'task'),
                ],
                $clock
            );

            if ($row !== null) {
                $rows[] = $row;
            }
        }

        // ⚠️ MINUTE, THEN TITLE. Two things starting at the same minute are
        // not a coin flip — a bare `usort` over PHP arrays is stable since
        // 8.0, which would settle the tie on merge order (blocks, then
        // meetings, then tasks) by accident rather than by a rule this class
        // states. Title is the one fact every source here always carries.
        usort($rows, static function (array $a, array $b): int {
            return [$a['startMinutes'], $a['title']] <=> [$b['startMinutes'], $b['title']];
        });

        $total = count($rows);
        $overflow = max(0, $total - self::ROW_CAP);

        // ⚠️ OVER THE FULL SORTED SET, BEFORE THE SLICE BELOW — the bug an
        // adversarial review caught in the first draft. Searching only the
        // shown rows meant a day with eight already-finished rows and an
        // unfinished ninth (pushed into the overflow) reported no next-up
        // row at all: no emphasis, no now-line, and no hint that the row
        // still ahead was one press away in the planner — a reader who had
        // finished their morning would have read the card as saying their
        // whole day was over.
        //
        // ⚠️ "PASSED" IS end <= now, NOT start <= now. A meeting running
        // right now is not something that has already happened, and the
        // reader scanning down the timeline wants the line above the thing
        // they should look at next — which, mid-meeting, is still that
        // meeting.
        $fullNextUp = null;

        foreach ($rows as $index => $row) {
            if ($row['endMinutes'] > $nowMinutes) {
                $fullNextUp = $index;

                break;
            }
        }

        // ⚠️ NULL WHEN THE NEXT-UP ROW LANDED IN THE OVERFLOW, not the row's
        // own index — `rows` below is the SHOWN slice, and an index past its
        // end is not a row this array holds. See `overflowUpcoming`.
        $nextUpIndex = $fullNextUp !== null && $fullNextUp < self::ROW_CAP ? $fullNextUp : null;

        return [
            'rows' => array_slice($rows, 0, self::ROW_CAP),
            // ⚠️ THE WHOLE DAY, COMPACT, for the glance line: "next" and "free" are
            // sums over every row, and the eight drawn are not the day. Drawing
            // still reads `rows`.
            'spans' => array_map(static fn (array $row): array => [
                'type' => $row['type'],
                'title' => $row['title'],
                'time' => $row['time'],
                'minutes' => $row['minutes'],
                'done' => $row['done'],
            ], $rows),
            'total' => $total,
            'overflow' => $overflow,
            'nextUpIndex' => $nextUpIndex,
            // ⚠️ THE SAME INDEX AS nextUpIndex, ON PURPOSE — drawn immediately
            // above the row it emphasises. The alternative to "wherever now
            // falls inside the drawn window" was a line below the very last
            // row, which says nothing a reader does not already know from
            // the row itself being dim: a now-line only earns its place when
            // there is something ahead of it to introduce. Null — omitted —
            // covers both "every row has passed" and "there are no rows at
            // all", which is exactly when nextUpIndex is null too (but see
            // overflowUpcoming for the third case this omission must NOT be
            // read to cover).
            'nowLineIndex' => $nextUpIndex,
            // ⚠️ THE THIRD STATE — see the docblock. True only when the
            // next-up row is real but the cap sliced it past `rows`: the
            // partial's own now-line and emphasis move to the overflow link
            // instead of silently reading as "nothing ahead" when something
            // is, eight rows down.
            'overflowUpcoming' => $fullNextUp !== null && $fullNextUp >= self::ROW_CAP,
        ];
    }

    /**
     * One source's chip, read down to the five facts this card draws — or
     * null for an all-day chip, which this timeline has no row for.
     *
     * @param string $type
     * @param string $title
     * @param mixed $rawTime `H:i`, or anything {@see DayAgenda::minutesOf()}
     *        answers null to.
     * @param mixed $rawMinutes A declared length, or anything that means
     *        "nobody has said" — {@see DayAgenda::lengthOf()} is what turns
     *        that into a drawn length, the same default the full agenda
     *        draws an untimed length as.
     * @param bool $done
     * @param string|null $url
     * @param array<string, mixed> $identity What this row can be ASKED, as
     *        opposed to what it says — the keys the partial turns into
     *        `data-task-id`/`data-block-id`/`data-event-id` and the menu reads
     *        off them. Every key defaults below, so a source that has only some
     *        of an identity to give — a subscribed `.ics` meeting has none at
     *        all — carries the whole set as null/false rather than as absent
     *        keys the Blade would have to `isset()` around.
     * @return array{type: string, title: string, time: string, label: string, minutes: int,
     *         startMinutes: int, endMinutes: int, done: bool, url: ?string,
     *         taskId: ?int, canEdit: bool, taskType: string, blockId: ?int,
     *         openUrl: ?string, focusUrl: ?string, blockTask: ?int,
     *         blockTaskDo: bool, blockRepeat: ?array<string, mixed>,
     *         repeats: bool, eventId: ?string, eventHidden: bool}|null
     */
    private static function rowFromChip(
        string $type,
        string $title,
        $rawTime,
        $rawMinutes,
        bool $done,
        ?string $url,
        array $identity = [],
        string $clock = '24h'
    ): ?array {
        $start = DayAgenda::minutesOf($rawTime);

        if ($start === null) {
            // All-day: this card is a CLOCK, the same cut PlannerWeek's own
            // spansOf()/meetingMinutes() make for the identical reason.
            return null;
        }

        $minutes = DayAgenda::lengthOf($rawMinutes, $start);
        // ⚠️ KEPT RAW — Tier A parses `time` back into minutes (D10); only
        // `label` is this reader's own 12h/24h clock (plan §4).
        $time = sprintf('%02d:%02d', intdiv($start, 60), $start % 60);

        return [
            'type' => $type,
            'title' => $title,
            'time' => $time,
            'label' => Formatter::clockWith($time, $clock),
            'minutes' => $minutes,
            'startMinutes' => $start,
            'endMinutes' => $start + $minutes,
            'done' => $done,
            'url' => $url,
            'taskId' => $identity['taskId'] ?? null,
            'canEdit' => (bool) ($identity['canEdit'] ?? false),
            'taskType' => (string) ($identity['taskType'] ?? ''),
            'blockId' => $identity['blockId'] ?? null,
            'openUrl' => $identity['openUrl'] ?? null,
            'focusUrl' => $identity['focusUrl'] ?? null,
            'blockTask' => $identity['blockTask'] ?? null,
            'blockTaskDo' => (bool) ($identity['blockTaskDo'] ?? false),
            // ⚠️ AND THE WEAKER RIGHT BESIDE IT, WHICH THIS DROPPED. `build()`
            // resolves `blockTaskTime` off the chip and hands it in with the
            // rest of the identity; every other key was copied out here and
            // this one was not, so the view read null, `runCanPress` was false
            // and the run-chip partial — which draws nothing without it — drew
            // nothing on every block row on Home. The ▶ was unreachable there
            // for everybody, on a card whose test said it was drawn.
            'blockTaskTime' => (bool) ($identity['blockTaskTime'] ?? false),
            'blockRepeat' => $identity['blockRepeat'] ?? null,
            // ⚠️ GOOGLE'S EVENT ID, AND ONLY A MEETING EVER HAS ONE. Defaulted
            // like every other identity key rather than left absent, so the
            // Blade asks `!== null` the way it asks it of the other five and
            // never has to `isset()` around a source that gave nothing.
            'eventId' => $identity['eventId'] ?? null,
            'eventHidden' => (bool) ($identity['eventHidden'] ?? false),
            // ⚠️ DERIVED HERE, ONCE, FROM THE RULE. Every other row on this card
            // gets the key as null/false rather than as an absent one — see the
            // seven-identity-keys note on build() — and a meeting or a task row
            // can never repeat as far as this card is concerned: a task's own
            // recurrence is drawn by `data-repeats` on its board card and its
            // list row, which is a different fact about a different table.
            'repeats' => ($identity['blockRepeat'] ?? null) !== null,
        ];
    }
}
