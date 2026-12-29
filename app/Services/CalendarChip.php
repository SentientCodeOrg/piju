<?php

namespace App\Services;

use App\Models\Task;

/**
 * One item on a calendar, in the one shape the chip partial reads.
 *
 * Two screens draw this grid over two different things: a space's calendar
 * draws {@see Task} models, and the cross-space one draws rows from three
 * modules that have no model in common. They had a chip's markup each, which is
 * how the two drifted — and adding a second fact to a chip would have meant
 * adding it twice.
 *
 * Pure. No container, no database, no queries: everything read here is either
 * on the row or eager-loaded by the caller, because a calendar draws a hundred
 * of these and a relation touched lazily is a hundred queries.
 *
 * @package App\Services
 */
final class CalendarChip
{
    /**
     * The spine colour of a task's chip, by priority.
     *
     * The same colour language the board's cards use, so a task does not change
     * meaning when the reader switches view.
     */
    public const PRIORITY_COLOUR = [
        'urgent' => 'var(--brick)',
        'high' => 'var(--gold)',
        'medium' => 'var(--accent)',
        'low' => 'var(--line-strong)',
    ];

    /**
     * A task from this module.
     *
     * ⚠️ `labels` and `assignee` must be eager-loaded by the caller.
     *
     * @param Task $task
     * @param string|null $context What to call the board this came off, or null
     *        where the page names it already. ⚠️ THE WORDS, not a flag: the
     *        reader's own board is called "Personal task" rather than by its
     *        name, and this class is pure — resolving that here would mean a
     *        `__()` call in something the unit harness runs with no container.
     *        {@see \App\Models\Space::contextLabel()} is where it is
     *        decided.
     * @param bool $repeats Whether another one is coming regardless. Asked of
     *        {@see TaskRecurrenceService} once for the whole screen, never per
     *        chip.
     * @param array<int, string>|null $offered Which orders the page drawing this
     *        chip offers. ⚠️ A SPACE CALENDAR MUST PASS ITS OWN LIST: that board
     *        is one space, so stating the space fact there reads `$task->space`
     *        once per chip for an order the page cannot offer.
     *        {@see TaskSort::facts()}.
     * @param array<int, array{name: string, value: string, color: string}> $fields
     *        The task's answers to its board's custom fields that carry a
     *        COLOUR, already resolved. ⚠️ RESOLVED BY THE CALLER, because this
     *        class is pure and a calendar draws a hundred chips: reading a
     *        definition's choices here would decode the same JSON once per chip
     *        per field. Coloured only, the same rule the board's cards follow —
     *        a chip printing every field is a spreadsheet in a calendar cell.
     * @param array<int, string> $answers This task's raw answers, keyed by
     *        field id — what the browser re-sorts on, and NOT the same thing as
     *        $fields above, which is the coloured subset the chip DRAWS.
     *        ⚠️ A CHIP THAT CANNOT ANSWER A KEY IT IS BEING SORTED BY IS A CHIP
     *        THAT STOPS MOVING: `facts()` was handed an empty map here while
     *        the pages offering field orders passed their own key list, so
     *        `data-fields` came out empty on every chip. {@see TaskSort::facts()}.
     * @param bool|null $canEdit Whether THIS reader may edit THIS task, on a
     *        screen that spans boards they may hold different roles on. Null on
     *        a screen that has one page-wide answer, which is what the chip's
     *        absent `data-can-edit` then means to calendar-dnd.js.
     * @return array<string, mixed>
     */
    public static function fromTask(
        Task $task,
        ?string $context = null,
        bool $repeats = false,
        ?bool $canEdit = null,
        ?array $offered = null,
        array $fields = [],
        array $answers = []
    ): array {
        // ⚠️ TRIMMED, AND EMPTY IS NOBODY — TaskSort::assigneeKey's rule, and it
        // has to be: this is the name the chip sorts under as well as the one
        // the disc is built from, and a full name that is three spaces would
        // sort between two real ones on the server and above both in the
        // browser.
        $name = trim((string) ($task->assignee?->full_name ?? ''))
            ?: trim((string) ($task->assignee?->username ?? ''));
        $name = $name === '' ? null : $name;

        return [
            'id' => (int) $task->id,
            // ⚠️ THE TIE-BREAK, and the one fact a chip draws nowhere. TaskSort
            // settles two tasks it cannot separate on `rank` and then `id`;
            // without this the browser would settle them on where the chips
            // happen to be sitting in the cell, which is the order it is trying
            // to correct. See resort.js.
            // ⚠️ AND THE RANK BESIDE IT, WHICH THE SAME COMPARATOR PREFERS.
            // Null until the rank migration has run, or on a chip built from a
            // query that projected no place at all — resort.js takes the pair
            // only when it holds both, so absent stays absent.
            'rank' => $task->rankOnBoard(),
            'title' => (string) $task->title,
            'type' => $task->kind(),
            'done' => $task->completed_at !== null,
            'color' => self::PRIORITY_COLOUR[$task->priority] ?? 'var(--accent)',
            // ⚠️ NULL ONLY WHERE THERE IS A PAGE-WIDE ANSWER. A space's
            // calendar has one, so the chip carries no opinion and
            // calendar-dnd.js reads window.TASKS_CAN_EDIT.
            //
            // My tasks has NONE — it spans every board the reader's work sits
            // on and deliberately declares no page-wide edit right — so a chip
            // there that said nothing fell back to `undefined`, which is "no",
            // and NOTHING on that calendar could be dragged to another day.
            // That screen passes the answer per chip.
            'can_edit' => $canEdit,
            'url' => null,
            // ⚠️ THE OTHER HALF OF "WHEN", and the calendar drew neither of it
            // until now: a task with a start date is work that LASTS, and a
            // grid bucketing by the due date alone showed a fortnight of it as
            // one chip on the day it ends. {@see CalendarSpans} turns the pair
            // into a bar. Null is "one day", which is most tasks.
            'start' => $task->start_date?->format('Y-m-d'),
            'due' => $task->due_date?->format('Y-m-d'),
            // ⚠️ THE CLOCK, AND IT IS WHAT SPLITS AN AGENDA IN TWO. Null is
            // "all day" and is not a missing value: most work is filed under a
            // date and nothing finer, and the agenda's top band is where that
            // belongs. See {@see \App\Services\DayAgenda}.
            'time' => self::clockTime($task->due_time),
            // ⚠️ HOW LONG THE READER SAID, and null when they have not — the
            // agenda's default block is a DRAWING decision and lives in
            // {@see DayAgenda::DEFAULT_MINUTES}, not in the column. Overwritten
            // by DayAgenda with the length actually drawn, which is clamped.
            'minutes' => self::minutes($task->duration_minutes),
            'assignee' => $name === null ? null : ['name' => $name, 'initials' => self::initials($name)],
            'labels' => $task->relationLoaded('labels')
                ? $task->labels->map(static fn ($label): array => [
                    'name' => (string) $label->name,
                    'color' => (string) $label->color,
                ])->all()
                : [],
            'priority' => (string) $task->priority,
            // ⚠️ COLOURED ANSWERS ONLY — see the parameter. A colour is the
            // board saying out loud that a field is worth seeing without
            // reading, which is the only kind that earns room on a chip.
            'fields' => $fields,
            // ⚠️ THE SEVEN THE CHIP DID NOT CARRY, so the browser can re-place
            // it under any order the picker offers rather than only the three
            // the chip already stated. A chip, a card and a row are three
            // drawings of one task and re-sort through one comparator — see
            // resort.js — and a shape that cannot answer a key it is being
            // sorted by is a shape that stops moving. {@see TaskSort::facts()}.
            //
            // ⚠️ AND THE FIELD ANSWERS, which this used to state it had none
            // of. Both screens that draw chips DO offer field orders now — a
            // board its own, My tasks the templated ones folded onto the
            // reader's own ids — so a chip carrying no `data-fields` was a chip
            // resort.js could not re-place under the order the picker had just
            // been set to.
            'facts' => TaskSort::facts(
                $task,
                $answers === [] ? [] : [(int) $task->id => $answers],
                $offered
            ),
            // Within one board there is nothing to say: the board's name is the
            // page's title. My tasks spans boards, and there it is the first
            // thing a reader needs from any row at all.
            'context' => $context,
            // ⚠️ The same fact the board's cards and the list's rows carry.
            // Without it, rescheduling a repeating task from the calendar looks
            // like the only chance to get it right, when another is coming
            // regardless — and the calendar is where rescheduling happens.
            'repeats' => $repeats,
        ];
    }

    /**
     * Layers the Arrange panel's own extra fact onto an ordinary chip —
     * `parentId`, omitted on a top-level task — for the two call sites that
     * build a PANEL chip (`undated`/`overdue`) rather than a grid one (E, plan
     * §4). A separate method rather than a `fromTask()` parameter: the grid
     * must never carry this key at all, and a caller that simply does not call
     * this one pays nothing for it, which a boolean flag threaded through
     * `fromTask()`'s seven other parameters would not make as obvious.
     *
     * @param array<string, mixed> $chip A chip {@see self::fromTask()} built,
     *        for the SAME task.
     * @param Task $task
     * @return array<string, mixed>
     */
    public static function forPanel(array $chip, Task $task): array
    {
        if ($task->parent_task_id !== null) {
            $chip['parentId'] = (int) $task->parent_task_id;
        }

        return $chip;
    }

    /**
     * A declared length in minutes, or null for "nobody has said".
     *
     * ⚠️ ZERO AND NEGATIVES ARE NOBODY-HAS-SAID, not a zero-height block. The
     * column is nullable and nothing writes 0, but a payload can carry one and
     * a block of no height is a block that cannot be grabbed to fix itself.
     *
     * @param mixed $raw
     * @return int|null
     */
    public static function minutes($raw): ?int
    {
        if (!is_numeric($raw)) {
            return null;
        }

        $minutes = (int) $raw;

        return $minutes > 0 ? $minutes : null;
    }

    /**
     * A MySQL TIME read as a clock face, or null.
     *
     * ⚠️ `00:00` IS A TIME, not an absent one, and this is the trap the column
     * sets: a TIME defaults to `00:00:00`, so `?:` and `empty()` both throw
     * away midnight. Only null and the empty string are "nobody said".
     *
     * ⚠️ AND THE SECONDS GO. The column stores `14:30:00`, an agenda draws
     * `14:30`, and a chip that carried the seconds would sort and read as a
     * different string from the one the drawer's `<input type="time">` sends
     * back.
     *
     * @param mixed $raw Anything the column or a lane row might hold.
     * @return string|null `H:i`, or null.
     */
    public static function clockTime($raw): ?string
    {
        if (!is_string($raw)) {
            return null;
        }

        $value = trim($raw);

        if (preg_match('/^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/', $value, $found) !== 1) {
            return null;
        }

        return $found[1] . ':' . $found[2];
    }

    /**
     * The first letter of the first two words.
     *
     * An avatar that fits a calendar cell where a full name would take the
     * width of the chip. The name itself is the chip's tooltip.
     *
     * @param string $name
     * @return string
     */
    public static function initials(string $name): string
    {
        $parts = preg_split('/\s+/', trim($name)) ?: [];

        $initials = '';

        foreach (array_slice(array_filter($parts), 0, 2) as $part) {
            $initials .= mb_strtoupper(mb_substr($part, 0, 1));
        }

        return $initials;
    }
}
