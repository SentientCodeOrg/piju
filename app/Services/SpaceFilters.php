<?php

namespace App\Services;

use App\Contracts\HostClock;
use App\Models\Task;
use App\Models\FieldDefinition;
use App\Support\LikeSearch;
use Illuminate\Database\Eloquent\Builder;

/**
 * What a space's three views are currently showing, read from the query string.
 *
 * A class of its own rather than a few `$request->query()` calls in the
 * controller, for the same reason {@see CalendarMonth} is one: this is a URL
 * somebody types, a link somebody sends and a bookmark that goes stale, so
 * every wrong shape has to land on a valid filter rather than a 500 or, worse,
 * a silently empty board.
 *
 * ⚠️ FILTERS ARE SERVER-SIDE ON PURPOSE. Hiding rows in JavaScript would leave
 * every column count stating a number the reader cannot see, and would make the
 * filtered board unshareable — the URL is the state.
 *
 * The label filter arrived with the write path that fills `task_label_task`,
 * and not before: a control that can only ever return zero rows is worse than
 * no control, because it reads as a board with nothing in it.
 *
 * ⚠️ THE FOUR "WHEN" FILTERS SHARE ONE VOCABULARY and it is not defined here —
 * see {@see TaskDateWindow}, which also knows which way each column faces. A
 * deadline looks forward and a timestamp the database wrote looks back, and
 * "this week" means the opposite seven days on the two.
 *
 * ⚠️ THE CUSTOM-FIELD FILTER IS SPACE-SHAPED, and that is why {@see from()}
 * has to be handed the definitions. A field belongs to one board — two boards
 * may both have a "Stage" and mean different things by it — so there is no
 * id this class could validate against on its own, and a page that spans
 * boards (My tasks) has no field vocabulary at all and passes none.
 *
 * ⚠️ AND SO IS THE SPACE FILTER, the other way round: a space board is already
 * one space, so `?space=` there is a control with one answer. It is drawn on
 * the pages that span boards and rides along harmlessly everywhere else.
 *
 * Pure: an array in, a query scope out. No container, no request object.
 *
 * @package App\Services
 */
final class SpaceFilters
{
    /**
     * Assigned to nobody. A distinct value rather than an empty one, because
     * "unassigned" is a thing to look for and "" is the absence of a filter.
     */
    public const UNASSIGNED = 'none';

    /**
     * The signed-in reader, whoever that turns out to be.
     */
    public const ME = 'me';

    /**
     * Assigned, and not to the reader — the ASSIGNEE filter's one value that
     * names a set of people. Board-only in practice: My tasks' plate is the
     * reader's own boards plus what is assigned to them.
     */
    public const OTHERS = 'others';

    /** The one value `pinned` and `held` take: only the reader's pins, only what they have held back. */
    public const ONLY = 'only';

    /**
     * Raised by nobody this instance still knows about — `created_by` is
     * nullable, and every task the legacy importer wrote carries null there.
     */
    public const UNKNOWN_CREATOR = 'none';

    /**
     * Carrying no label at all — the counterpart of UNASSIGNED, and the filter
     * that finds the work nobody has categorised yet.
     */
    public const UNLABELLED = 'none';

    /**
     * A custom field nobody has answered on this task.
     *
     * ⚠️ IT IS `?fvop=`, NOT `?fv=`, and it moved there the day the panel had
     * to OFFER it. These two are not values a field can hold — they are
     * questions about whether it holds one — and while they shared the value
     * parameter the panel had one control for three shapes: a text box whose
     * literal word "none" was quietly reserved, and two answers a reader could
     * only reach by typing them from documentation they had never read.
     */
    public const FIELD_EMPTY = 'none';

    /** A custom field somebody has answered, whatever they said. */
    public const FIELD_ANSWERED = 'set';

    /** Both of the above, which is the whole of `?fvop=`. */
    public const FIELD_OPS = [self::FIELD_ANSWERED, self::FIELD_EMPTY];

    /**
     * Longest search accepted. Past this it is not a search, it is a payload —
     * and a LIKE over a 2KB string scans the table for no benefit.
     */
    public const MAX_SEARCH = 120;

    /**
     * Longest custom-field answer accepted as a filter. Same reasoning as
     * MAX_SEARCH, and the same LIKE on the text type.
     */
    public const MAX_FIELD_VALUE = 190;

    /**
     * The stand-in for "one of this board's own fields", which is the only
     * translation below that is not a fact name but a family of them: the
     * answer lives in a map on the row, keyed by field id, so the fact is
     * `field.<id>` and which ids those are depends on the page.
     */
    public const FACT_FIELD = 'field';

    /**
     * Which fact a row STATES for each parameter this class carries.
     *
     * ⚠️ THE TRANSLATION, AND ONLY THE TRANSLATION. {@see toArray()} is where
     * the dimensions are enumerated — once — and {@see narrowedFacts()} walks
     * it through this map rather than restating them. The note at the head of
     * {@see set()} says why: parallel lists of one vocabulary are how a twelfth
     * filter comes to be added to one and forgotten in the other.
     *
     * ⚠️ THE NAMES ARE TaskSort's, not this class's. A row carries its facts in
     * `data-` attributes written from {@see TaskSort::facts()}, and that was
     * the vocabulary `resort.js` read and wrote (deleted with `/mine`'s Blade
     * fallback, `b2aced05` —
     * see {@see narrowedFacts()}'s own note on what, if anything, reads this
     * translation now) — so `q` is a question about the `title`, and `done`
     * and `completed` are two questions about one stamp.
     *
     * ⚠️ PINNED AGAINST toArray() BY SpaceFiltersTest, in both directions. A
     * parameter with no entry here is silently never watched, and the way that
     * fails is invisible: the count on the button is right, the rows are right
     * on load, and only editing a task leaves one on screen that the filter
     * excludes.
     *
     * @var array<string, string>
     */
    public const FACT_FOR = [
        'assignee' => 'assignee',
        'creator' => 'creator',
        'priority' => 'priority',
        // A row states its `type` as `kind` ({@see TaskSort::facts()}).
        'kind' => 'kind',
        'label' => 'label',
        'q' => 'title',
        'done' => 'completed',
        'due' => 'due',
        'created' => 'created',
        'modified' => 'modified',
        'completed' => 'completed',
        'space' => 'space',
        // ⚠️ THE SAME FACT AS `space`, DELIBERATELY. No row states an
        // workspace — nothing can move between them, so there is no such
        // fact to stamp — but a row's BOARD can change from the drawer, and a
        // board is what puts a task in a workspace. Naming the fact that
        // does move is the over-broad answer this list asks for; the narrow one
        // would be no entry at all, which is the shape that leaves rows on
        // screen the filter says are not there.
        'workspace' => 'space',
        'field' => self::FACT_FIELD,
        'fvop' => self::FACT_FIELD,
        'fv' => self::FACT_FIELD,
        // ⚠️ NO ROW STATES A FLAG (they are the reader's, not the task's), so
        // these name `title` only to keep the one-to-one pin with toArray().
        'pinned' => 'title',
        'held' => 'title',
    ];

    /**
     * @param string|null $assignee ME, OTHERS, UNASSIGNED, or a positive admin id as a string.
     * @param string|null $creator ME, UNKNOWN_CREATOR, or a positive admin id as a string.
     * @param string|null $priority One of Task::PRIORITY_*.
     * @param string|null $kind One of Task::TYPES.
     * @param string|null $label UNLABELLED, or a positive label id as a string.
     * @param string|null $search Free text, already trimmed and bounded.
     * @param bool $hideDone
     * @param string|null $due One of TaskDateWindow::FUTURE.
     * @param string|null $created One of TaskDateWindow::PAST.
     * @param string|null $modified One of TaskDateWindow::PAST.
     * @param string|null $completed One of TaskDateWindow::PAST_OPTIONAL.
     * @param int|null $space A positive space id.
     * @param int|null $workspace A positive tenant id. Never validated
     *        against the reader's memberships here: row-level security answers
     *        that absolutely — `tenant_id = ANY (app.tenant_ids)` — so an
     *        workspace they are not in narrows to nothing rather than
     *        showing anything, and this class stays pure.
     * @param int|null $field A positive field-definition id this page defines.
     * @param string|null $fieldOp One of FIELD_OPS, asking whether the field is
     *        answered at all. Never set at the same time as $fieldValue.
     * @param string|null $fieldValue The answer to look for. Never set at the
     *        same time as $fieldOp.
     * @param string|null $fieldType The type of $field, which decides whether
     *        $fieldValue is matched exactly or as a substring.
     * @param array<int, int> $fieldIds Every definition that answers the same
     *        question as $field — itself alone on a board, and one per board on
     *        My Tasks. {@see readField()}.
     */
    private function __construct(
        public readonly ?string $assignee,
        public readonly ?string $creator,
        public readonly ?string $priority,
        public readonly ?string $kind,
        public readonly ?string $label,
        public readonly ?string $search,
        public readonly bool $hideDone,
        public readonly ?string $due,
        public readonly ?string $created,
        public readonly ?string $modified,
        public readonly ?string $completed,
        public readonly ?int $space,
        public readonly ?int $workspace,
        public readonly ?int $field,
        public readonly ?string $fieldOp,
        public readonly ?string $fieldValue,
        public readonly ?string $fieldType,
        public readonly bool $pinned,
        public readonly bool $held,
        public readonly array $fieldIds = [],
        // Completed tasks are hidden unless `done=show` (the list's default). False
        // wherever `from()` was not asked for it, and while a `completed` window is
        // set, which asks for done tasks. Not a filter: it never counts as one.
        public readonly bool $hideDoneByDefault = false,
        // Tasks the reader completed on this list since opening it (`?kept=`, the list's
        // own redraw writes it): the default hide spares them, so a tick strikes a row
        // through instead of taking it away. Never under an explicit `done=hide`.
        public readonly array $keptDone = []
    ) {
    }

    /**
     * Read a query string, keeping only what is meaningful.
     *
     * ⚠️ NEVER throws and never narrows on junk: an unrecognised value is no
     * filter at all, not an empty result. A board that silently shows nothing
     * because of a typo in a URL is indistinguishable from a board somebody
     * emptied.
     *
     * @param array<string, mixed> $query Typically $request->query().
     * @param array<int, string> $fieldTypes [field id => FieldDefinition::TYPE_*]
     *        for the board being drawn. Empty on any page that spans boards
     *        with no field to fold them onto, which is what drops the
     *        custom-field filter there rather than letting a stale link narrow
     *        a page it does not belong to.
     * @param array<int, array<int, int>> $fieldSiblings [canonical field id =>
     *        every definition answering the same question]. Empty on a space
     *        board, where a field answers only for itself; on My Tasks it is
     *        one id per board, which is what lets `?field=` there mean "Status,
     *        wherever this row lives". {@see TaskFieldService::templateSiblingIds()}.
     * @param bool $hideDoneByDefault The list's default: `done` absent hides completed
     *        tasks, `done=show` brings them back, `done=hide` still says it outright.
     * @return self
     */
    public static function from(array $query, array $fieldTypes = [], array $fieldSiblings = [], bool $hideDoneByDefault = false): self
    {
        [$field, $fieldOp, $fieldValue, $fieldType] = self::readField(
            $query['field'] ?? null,
            $query['fvop'] ?? null,
            $query['fv'] ?? null,
            $fieldTypes
        );

        $completed = TaskDateWindow::read($query['completed'] ?? null, TaskDateWindow::PAST_OPTIONAL);
        $hideDoneByDefault = $hideDoneByDefault && $completed === null;
        $done = $query['done'] ?? null;

        return new self(
            self::readAdmin($query['assignee'] ?? null, self::UNASSIGNED, self::OTHERS),
            self::readAdmin($query['creator'] ?? null, self::UNKNOWN_CREATOR),
            self::readPriority($query['priority'] ?? null),
            is_string($query['kind'] ?? null) && in_array($query['kind'], Task::TYPES, true) ? $query['kind'] : null,
            self::readLabel($query['label'] ?? null),
            self::readSearch($query['q'] ?? null),
            $done === 'hide' || ($done !== 'show' && $hideDoneByDefault),
            TaskDateWindow::read($query['due'] ?? null, TaskDateWindow::FUTURE),
            TaskDateWindow::read($query['created'] ?? null, TaskDateWindow::PAST),
            TaskDateWindow::read($query['modified'] ?? null, TaskDateWindow::PAST),
            $completed,
            self::readId($query['space'] ?? null),
            // ⚠️ `workspace`, NOT `tenant`. This is a word a reader sees in a
            // URL they send to a colleague; `tenant` is the schema's word for
            // the same thing and means nothing to them.
            self::readId($query['workspace'] ?? null),
            $field,
            $fieldOp,
            $fieldValue,
            $fieldType,
            // Applied by MyTaskQuery, which knows the reader's day; a board
            // ignores them.
            ($query['pinned'] ?? null) === self::ONLY,
            ($query['held'] ?? null) === self::ONLY,
            // ⚠️ THE CANONICAL ID IS ALWAYS IN THE SET, and the set is only
            // ever it on a page that passed no siblings. `?field=` still names
            // ONE id — the one the control shows as selected and the one that
            // rides in the URL — and this is only what the SQL matches on.
            $field === null ? [] : ($fieldSiblings[$field] ?? [$field]),
            $hideDoneByDefault,
            $hideDoneByDefault && $done === null && is_string($query['kept'] ?? null)
                ? array_slice(array_values(array_filter(array_map('intval', explode(',', $query['kept'])), static fn (int $id): bool => $id > 0)), 0, 200)
                : []
        );
    }

    /**
     * One admin-shaped filter: ME, the "nobody" word this column uses, or an id.
     *
     * ⚠️ ONE READER FOR TWO FILTERS. The assignee and the creator are the same
     * three shapes over two columns, and writing it twice is how "07" comes to
     * be normalised on one of them and not the other.
     *
     * @param mixed $raw
     * @param string $nobody UNASSIGNED or UNKNOWN_CREATOR — the same string
     *        today, and two different questions.
     * @param string|null $also One more word this filter accepts (OTHERS).
     * @return string|null
     */
    private static function readAdmin($raw, string $nobody, ?string $also = null): ?string
    {
        if (!is_string($raw) && !is_int($raw)) {
            return null;
        }

        $value = (string) $raw;

        if ($value === self::ME || $value === $nobody || $value === $also) {
            return $value;
        }

        // ctype_digit, not is_numeric: "3.5" and "0x1f" are numeric and are not
        // admin ids.
        if (!ctype_digit($value) || (int) $value < 1) {
            return null;
        }

        // Normalised, not merely accepted: "07" and "7" are the same filter,
        // and the picker compares this against the option value as a string —
        // so an un-normalised "07" would filter the board while the select
        // still read "Anyone".
        return (string) (int) $value;
    }

    /**
     * @param mixed $raw
     * @return string|null
     */
    private static function readLabel($raw): ?string
    {
        if (!is_string($raw) && !is_int($raw)) {
            return null;
        }

        $value = (string) $raw;

        if ($value === self::UNLABELLED) {
            return $value;
        }

        // Normalised for the same reason the assignee is: the picker compares
        // against option values as strings.
        return ctype_digit($value) && (int) $value > 0 ? (string) (int) $value : null;
    }

    /**
     * A positive row id, or nothing.
     *
     * @param mixed $raw
     * @return int|null
     */
    private static function readId($raw): ?int
    {
        if (!is_string($raw) && !is_int($raw)) {
            return null;
        }

        $value = (string) $raw;

        return ctype_digit($value) && (int) $value > 0 ? (int) $value : null;
    }

    /**
     * The custom-field filter: which field, what is being asked of it, and of
     * what type.
     *
     * ⚠️ A FIELD AND SOMETHING TO ASK OF IT, OR NEITHER. A field on its own is
     * not a filter and a value on its own is a value about nothing — either
     * half alone would ride in the URL forever, showing on the button's count
     * as a filter the reader can neither see nor clear from the panel.
     *
     * ⚠️ THE CONDITION AND THE VALUE ARE TWO PARAMETERS AND THEY ARE EXCLUSIVE.
     * They shared `?fv=` until the panel had to offer all three shapes, and one
     * control cannot: "has an answer" and "no answer" are not values a field
     * can hold, they are questions about whether it holds one. Sharing the
     * parameter also silently reserved the literal words "set" and "none",
     * so a text field could never be searched for either of them.
     *
     * ⚠️ THE CONDITION WINS. Both arriving together is a URL nothing in the
     * panel can produce — the value control is ignored the moment a condition
     * is chosen — so it is a hand-edited link, and answering it with "the field
     * is answered AND says exactly 'Blocked'" would be inventing a third
     * question neither parameter asked.
     *
     * ⚠️ AND THE FIELD HAS TO BE ONE THIS BOARD DEFINES. Field ids are global
     * and fields are per-space, so an id from another board would otherwise
     * narrow this one to nothing at all — the exact "empty board, no reason
     * given" this class exists to prevent.
     *
     * @param mixed $rawField
     * @param mixed $rawOp
     * @param mixed $rawValue
     * @param array<int, string> $fieldTypes
     * @return array{0: int|null, 1: string|null, 2: string|null, 3: string|null}
     */
    private static function readField($rawField, $rawOp, $rawValue, array $fieldTypes): array
    {
        $nothing = [null, null, null, null];
        $id = self::readId($rawField);

        if ($id === null || !isset($fieldTypes[$id])) {
            return $nothing;
        }

        $type = (string) $fieldTypes[$id];

        if (is_string($rawOp) && in_array($rawOp, self::FIELD_OPS, true)) {
            return [$id, $rawOp, null, $type];
        }

        if (!is_string($rawValue) && !is_int($rawValue)) {
            return $nothing;
        }

        $value = trim((string) $rawValue);

        if ($value === '') {
            return $nothing;
        }

        // mb_substr for the same reason readSearch() uses it: half a multi-byte
        // character is a byte sequence MySQL will not match.
        return [$id, null, mb_substr($value, 0, self::MAX_FIELD_VALUE), $type];
    }

    /**
     * @param mixed $raw
     * @return string|null
     */
    private static function readSearch($raw): ?string
    {
        if (!is_string($raw)) {
            return null;
        }

        $value = trim($raw);

        // mb_substr, not substr: cutting a multi-byte character in half
        // produces a byte sequence MySQL will not match and PHP will not print.
        return $value === '' ? null : mb_substr($value, 0, self::MAX_SEARCH);
    }

    /**
     * Escape the wildcards LIKE would otherwise honour.
     *
     * ⚠️ Without this, `%` searches everything and `_` matches any character —
     * so a reader searching for "50%_discount" gets the whole board and no way
     * to tell why. The backslash goes first, or it escapes the escapes.
     *
     * @param string $value
     * @return string
     */
    private static function escapeLike(string $value): string
    {
        return \App\Support\LikeSearch::escape($value);
    }

    /**
     * @param mixed $raw
     * @return string|null
     */
    private static function readPriority($raw): ?string
    {
        $allowed = [Task::PRIORITY_LOW, Task::PRIORITY_MEDIUM, Task::PRIORITY_HIGH, Task::PRIORITY_URGENT];

        return is_string($raw) && in_array($raw, $allowed, true) ? $raw : null;
    }

    /**
     * Every filter the PANEL is holding, as a list — which is what both the "is
     * anything on?" question and the count on the button are asked of.
     *
     * ⚠️ ONE LIST, NOT TWO PARALLEL ONES. This was an `||` chain beside a `+`
     * chain of the same five terms, and a sixth filter added to one and not the
     * other is a board that is filtered without saying so.
     *
     * ⚠️ AND THE SEARCH IS NOT IN IT, though it narrows the board like any of
     * these. It was, while it was the panel's first field: a folded control has
     * to say what it is hiding, and the search was one of the things it was
     * hiding. It is not hiding it any more — the field stands open in the
     * toolbar with the words in it and a ✕ of its own — so counting it made the
     * button say "1 filter" beside a box that was already showing the reason,
     * and pressing the button's ✕ cleared a search the reader had not asked it
     * to touch. Two controls, two counts, and neither lies about the other.
     *
     * The search still travels in {@see toArray()}, is still applied by
     * {@see apply()}, and is still carried through the panel as a hidden field.
     * What changed is only who claims it.
     *
     * @return array<int, mixed>
     */
    private function set(): array
    {
        return array_values(array_filter(
            [
                $this->assignee,
                $this->creator,
                $this->priority,
                $this->kind,
                $this->label,
                $this->hideDone && ! $this->hideDoneByDefault ?: null,
                $this->due,
                $this->created,
                $this->modified,
                $this->completed,
                $this->space,
                $this->workspace,
                // The field and its value count ONCE between them: "Stage is
                // Blocked" is one filter, and listing both halves would make
                // the button overstate every board that uses fields.
                $this->field,
                $this->pinned ?: null,
                $this->held ?: null,
            ],
            static fn ($value): bool => $value !== null
        ));
    }

    /**
     * Which of the facts a row STATES are ones these filters narrow on.
     *
     * ⚠️ THIS IS WHAT USED TO MAKE A FILTER LIVE. Filters are server-side —
     * see the note at the head of this class, which still holds — so nothing
     * in the browser decides whether a task belongs on screen. But the
     * browser does have to notice when an edit it just made could have
     * changed the answer: tick a task off under "Hide completed" and the row
     * went on sitting there, greyed out, in a view whose whole claim is that
     * it is not showing that. Only a reload admitted it. `resort.js`
     * (deleted 2026-09-18, round 5) used to compare the fact before the save
     * with the fact after it, and where one of these was the fact that
     * moved, asked the server for the view again — which is the only thing
     * that can answer, and the same answer a regrouping already gets.
     *
     * ⚠️ AND THIS METHOD NOW HAS NO CALLER TO ASK IT. `narrowedFacts()` was
     * the list `resort.js` compared against; with `resort.js` gone, nothing
     * under `app/` or `resources/` calls it any more — `SpaceFiltersTest` is
     * its only reader left (verified 2026-09-18). `/mine`'s React port solved
     * the one case this docblock names, completion, a different way:
     * `ListHost.tsx`'s `tasks:task-completed` listener redraws
     * unconditionally, needing no fact comparison at all. Whether the other
     * filtered facts below (`assignee`, `priority`, `label`, `due`,
     * `space`…) still get a live redraw anywhere is NOT re-verified by this
     * comment — this method may be safe to delete, or a filtered fact other
     * than completion may now go stale silently on a board or on `/mine`
     * until the next load. Flagged, not fixed, here.
     *
     * ⚠️ THE FACTS, NOT THE PARAMETERS. {@see toArray()} names what travels in
     * the URL; this names what a row carries in a `data-` attribute, which
     * was `resort.js`'s own vocabulary, `TaskSort`'s in PHP. The
     * two differ in three places and every one of them matters: `q` is a
     * question about the `title`, `done` and `completed` are two questions
     * about the same one, and a custom field is `field.<id>`. {@see FACT_FOR}
     * holds that translation and nothing else — the dimensions themselves are
     * enumerated once, in toArray(), and this walks them.
     *
     * ⚠️ OVER-BROAD ON PURPOSE, NEVER NARROW. A fact listed here that turns out
     * still to match costs one redraw of a view the reader is looking at; a
     * fact left out leaves a row on screen that the filter says is not there.
     * So `creator` is named even though nothing on these screens can change it
     * without a page load of its own.
     *
     * ⚠️ AND `space` IS NAMED BUT NOT WATCHED THE SAME WAY, which is the one
     * place this list is not the whole mechanism. `resort.js` used to compare
     * a row's `data-` facts before and after a save, and `data-space-name`
     * was a fact it READ and never wrote — so a board added, removed or made
     * home from the drawer moved this fact with nothing left to notice it.
     * The drawer asked for the view itself instead: `askViewForBoards()` in
     * `task-drawer.js` (deleted 2026-09-18, round 5). Listing `space` here
     * still earns its place, since it is what a live reader would need to
     * know the page is narrowed at all — see the note above on whether
     * anything reads this any more.
     *
     * ⚠️ AND `q` REACHES ONLY HALF OF WHAT IT SEARCHES. {@see apply()} matches
     * the search against the title OR the description, and a description is not
     * a fact any row states — it is not sortable, so nothing stamps it. Editing
     * a description in the task panel under a search therefore does not refresh
     * the view — the same gap the drawer had, now under `TaskSurface.tsx`. That
     * is the one known gap, and it fails the safe way: a row stays
     * on screen until the next load rather than vanishing wrongly.
     *
     * @return array<int, string> TaskSort keys, `field.<id>` included. Empty
     *         when nothing narrows this page, which is most page loads.
     */
    public function narrowedFacts(): array
    {
        // The list's default hide rides no parameter ({@see toArray()}) but still reads the stamp.
        $facts = $this->hideDone ? [self::FACT_FOR['done']] : [];

        // ⚠️ WALKED, NOT RESTATED. {@see toArray()} is where the dimensions
        // this class HAS are listed, and it is listed once — see the note at
        // the head of {@see set()} about parallel lists. All this adds is the
        // translation, which is the only thing here the other lists do not
        // already know.
        foreach ($this->toArray() as $param => $value) {
            if ($value === null || $value === '') {
                continue;
            }

            // ⚠️ A PARAMETER WITH NO FACT IS SKIPPED HERE AND CAUGHT BY A TEST,
            // not guessed at. SpaceFiltersTest pins FACT_FOR's keys against
            // toArray()'s, so a twelfth filter added without a translation
            // fails there loudly rather than silently leaving rows on screen
            // that the filter says are not there.
            $fact = self::FACT_FOR[$param] ?? null;

            if ($fact === null) {
                continue;
            }

            if ($fact !== self::FACT_FIELD) {
                $facts[] = $fact;

                continue;
            }

            // ⚠️ EVERY DEFINITION THAT ANSWERS THE SAME QUESTION, which on a
            // page spanning boards is one id per board — the same set
            // applyField() matches against. A row drawn from another board
            // states ITS field's id, so listing only the one the URL names
            // would watch an attribute that row does not carry.
            foreach ($this->fieldIds ?: [$this->field] as $id) {
                $facts[] = 'field.' . (int) $id;
            }
        }

        // ⚠️ UNIQUE, because two of the translations collide on purpose.
        // "Hide completed" asks whether the stamp is there at all and the
        // window asks when it was written; a row states the stamp once, and
        // watching it twice would compare the same attribute twice. The three
        // halves of the custom-field filter collapse the same way.
        return array_values(array_unique($facts));
    }

    /**
     * Whether the panel is holding anything.
     *
     * Drives the "clear" affordance: without it a reader who arrives on a
     * filtered link has no way to tell that rows are missing. ⚠️ A SEARCH IS
     * NOT ONE OF THESE — see {@see set()} — so a board narrowed only by the
     * toolbar's search answers false here, and the search box's own ✕ is what
     * clears it.
     *
     * @return bool
     */
    public function isActive(): bool
    {
        return $this->set() !== [];
    }

    /**
     * Whether anything at all narrows the rows — the panel's filters or the
     * toolbar's search.
     *
     * ⚠️ NOT {@see isActive()}, and the difference is the search. isActive()
     * answers for the PANEL, because the panel's "clear" affordance must not
     * touch a search the reader typed into a box of its own; this answers "are
     * fewer rows on screen than there are", which is the question a caller has
     * to ask before it can skip the work of narrowing something.
     *
     * @return bool
     */
    public function narrows(): bool
    {
        // The list's default hide is no filter ({@see set()}) but it does drop rows.
        return $this->isActive() || $this->search !== null || $this->hideDone;
    }

    /**
     * Whether anything but these parameters narrows the rows.
     *
     * ⚠️ THE THIRD LINE, BESIDE {@see isActive()} AND {@see narrows()}, and it
     * is here rather than in a caller because {@see set()} is the one place the
     * dimensions are enumerated. Search asks "does anything but the BOARD narrow
     * this", because a note and a file both have a board and neither has an
     * assignee — and a copy of that enumeration in a controller is precisely
     * what the note on set() warns about: a fourteenth filter added here and
     * forgotten there, discovered only when notes survive a filter they should
     * not have.
     *
     * ⚠️ READ OFF {@see toArray()}, WHICH IS PINNED AGAINST FACT_FOR by
     * SpaceFiltersTest in both directions — so a parameter this class grows
     * cannot be silently invisible to this answer.
     *
     * ⚠️ `q` IS NEVER COUNTED, exactly as isActive() does not count it. The
     * search term is the reason a caller is asking at all.
     *
     * @param array<int, string> $except Parameter names to ignore, as they are
     *        spelled in {@see toArray()}.
     * @return bool
     */
    public function narrowsBeyond(array $except): bool
    {
        foreach ($this->toArray() as $name => $value) {
            if ($name === 'q' || in_array($name, $except, true)) {
                continue;
            }

            if ($value !== null && $value !== '') {
                return true;
            }
        }

        return false;
    }

    /**
     * How many filters are set.
     *
     * On a phone the filter bar is folded behind a button — five controls and
     * a checkbox were 242px of a 812px screen, which put the first task card
     * below the fold on every board. A folded control has to say what it is
     * hiding, so the button carries this number; `isActive()` alone would only
     * distinguish "something" from "nothing".
     *
     * @return int
     */
    public function activeCount(): int
    {
        return count($this->set());
    }

    /**
     * Narrow a task query.
     *
     * @param Builder $query
     * @param int $viewerId Resolves ME, so a filtered link a colleague opens
     *        shows THEIR work rather than the sender's.
     * @return Builder
     */
    public function apply(Builder $query, int $viewerId): Builder
    {
        $this->applyAdmin($query, 'assigned_to', $this->assignee, self::UNASSIGNED, $viewerId);
        // ⚠️ QUALIFIED. The board query JOINs `task_space_links`, which has a
        // `created_by`... it does not, by design — that column is `linked_by`
        // there precisely so this cannot become ambiguous. The prefix is here
        // anyway because this class is composed onto a joined builder and the
        // next column added to either table should not be able to break it.
        $this->applyAdmin($query, 'tasks.created_by', $this->creator, self::UNKNOWN_CREATOR, $viewerId);

        if ($this->priority !== null) {
            $query->where('priority', $this->priority);
        }

        if ($this->kind !== null) {
            $query->where('tasks.type', $this->kind);
        }

        // whereDoesntHave / whereHas rather than a join: a task can carry more
        // than one label, and a join would return it once per matching row —
        // which on a board means the same card drawn twice.
        if ($this->label === self::UNLABELLED) {
            $query->whereDoesntHave('labels');
        } elseif ($this->label !== null) {
            $query->whereHas(
                'labels',
                fn ($labels) => $labels->where('labels.id', (int) $this->label)
            );
        }

        if ($this->search !== null) {
            $term = '%' . self::escapeLike($this->search) . '%';

            // ⚠️ THE OPERATOR IS ASKED FOR, NOT WRITTEN OUT — and this is the
            // filter every search box in the product composes. A bare `LIKE` is
            // case-SENSITIVE on PostgreSQL and was not on MySQL, where this
            // was written: typing `ledger` found nothing titled `Ledger`, on
            // the search page, on My tasks and on every board's toolbar, which
            // reads as "search is broken" rather than as a collation.
            // {@see \App\Support\LikeSearch::operator()} carries the
            // argument; it answers a word from a fixed pair, which is what
            // makes it safe to interpolate into the raw fragment below.
            //
            // ⚠️ `ESCAPE` STATED EXPLICITLY, and therefore whereRaw. MySQL
            // treats a backslash as LIKE's escape character by default;
            // SQLite has NO default escape at all, so the same query means
            // two different things on prod and in the test suite — a literal
            // "50%" search silently found nothing under sqlite. Naming the
            // character makes both engines agree.
            //
            // Grouped, or a later orWhere would escape the space scope: with
            // `A AND (B OR C)` flattened to `A AND B OR C`, C alone matches
            // every task in the database.
            //
            // ⚠️ ACCENT-FOLDED (D6): "cafe" finds "Café". folded() states the
            // ESCAPE itself and matches the `piju_fold` trigram indexes.
            $query->where(function ($scoped) use ($term) {
                $scoped->whereRaw(LikeSearch::folded('title'), [$term])
                    ->orWhereRaw(LikeSearch::folded('description'), [$term]);
            });
        }

        // ⚠️ THE DEADLINE LOOKS FORWARD AND THE OTHER THREE LOOK BACK, which is
        // the boolean. See TaskDateWindow.
        //
        // ⚠️ AND "TODAY" IS THE VIEWER'S, NOT THE SERVER'S — AGENTS.md's rule,
        // and this is where the answer was missing rather than in TaskDateWindow,
        // whose `$today` parameter had been waiting for a caller who knew whose
        // day to name. This method has known since it was written: `$viewerId`
        // is the same person `?assignee=me` resolves against, so "due today"
        // and "assigned to me" are now two questions about one reader instead
        // of one about the reader and one about the machine.
        //
        // ⚠️ RESOLVED ONCE, AND ONLY WHEN A DATE FILTER IS SET. Three of the
        // four are usually null, and a page drawing an unfiltered board should
        // not pay a lookup to be told a day it will not use.
        if ($this->narrowsByDate()) {
            $today = app(HostClock::class)->nowFor($viewerId);

            if ($this->due !== null) {
                TaskDateWindow::apply($query, 'tasks.due_date', $this->due, true, $today, true);
            }

            if ($this->created !== null) {
                TaskDateWindow::apply($query, 'tasks.created_at', $this->created, false, $today, false);
            }

            if ($this->modified !== null) {
                TaskDateWindow::apply($query, 'tasks.updated_at', $this->modified, false, $today, false);
            }

            if ($this->completed !== null) {
                TaskDateWindow::apply($query, 'tasks.completed_at', $this->completed, false, $today, false);
            }
        }

        if ($this->space !== null) {
            // ⚠️ "ON THAT BOARD", NOT "HOMED THERE". This filter is offered on
            // the cross-board views — My tasks, search — where the reader is
            // narrowing to one board they are looking at; a task somebody put
            // on that board is on it, whichever board it happens to call home.
            //
            // ⚠️ AN `EXISTS`, NOT A JOIN, and not `inSpace()` either. Every one
            // of those views already carries its own ordering and its own
            // `with()` set, and a join here would multiply a task on three
            // boards into three rows the moment this filter was absent from the
            // same query — which is exactly when nobody is watching for it.
            $query->whereExists(function ($linked): void {
                $linked->from('space_links')
                    ->whereColumn('space_links.task_id', 'tasks.id')
                    ->where('space_links.space_id', $this->space)
                    ->where('space_links.is_listed', true);
            });
        }

        if ($this->workspace !== null) {
            // ⚠️ A PLAIN COLUMN TEST, and it is the one filter row-level
            // security would already have applied if there were only one
            // workspace to apply. Reads span every workspace the reader
            // belongs to; this narrows them to one of those, and an id outside
            // the membership list meets the policy and returns nothing.
            //
            // Qualified, like the creator above: this class is composed onto a
            // builder that joins `space_links`, which carries a `tenant_id` of
            // its own.
            $query->where('tasks.tenant_id', $this->workspace);
        }

        $this->applyField($query);

        if ($this->hideDone && $this->keptDone !== []) {
            $query->where(fn (Builder $done) => $done->whereNull('completed_at')->orWhereIn('tasks.id', $this->keptDone));
        } elseif ($this->hideDone) {
            $query->whereNull('completed_at');
        }

        return $query;
    }

    /**
     * Which of a set of tasks ALREADY IN MEMORY the filters keep.
     *
     * ⚠️ FOR THE ROWS THAT ARE FETCHED WHOLE AND DRAWN NARROWED — today that
     * is the list's sub-tasks, and the reason they are fetched whole is
     * `data-subtree-height`, which has to know the branch as it really is.
     * {@see \App\Http\Controllers\SpaceController::show()}.
     *
     * ⚠️ BOUNDED BY THE IDS IT WAS HANDED, so the database answers a question
     * about a few hundred known rows rather than re-deriving the set — and
     * returns ids only, because the models are the ones already loaded and
     * fetching them twice would pay for every eager-loaded relation again.
     *
     * ⚠️ AND IT SHORT-CIRCUITS. An unfiltered page is most page loads and must
     * not pay a query to be told it keeps everything. {@see narrows()} — which
     * counts the search, unlike {@see isActive()}.
     *
     * @param \Illuminate\Support\Collection<int, \App\Models\Task> $tasks
     * @param Builder $query A base query the filters may be composed onto —
     *        the access scope, and nothing that would narrow it further.
     * @param int $viewerId Resolves ME, exactly as {@see apply()} does.
     * @return \Illuminate\Support\Collection<int, \App\Models\Task> A subset,
     *         in the order it arrived.
     */
    public function keep(
        \Illuminate\Support\Collection $tasks,
        Builder $query,
        int $viewerId
    ): \Illuminate\Support\Collection {
        if (!$this->narrows() || $tasks->isEmpty()) {
            return $tasks;
        }

        $ids = $tasks->pluck('id')->map(fn ($id): int => (int) $id)->all();

        // ⚠️ `tasks.id`, QUALIFIED, and `flip()` so the membership test below
        // is a hash lookup rather than an in_array over the whole branch.
        $kept = array_flip(
            $this->apply($query->whereIn('tasks.id', $ids), $viewerId)
                ->pluck('tasks.id')
                ->map(fn ($id): int => (int) $id)
                ->all()
        );

        return $tasks->filter(static fn ($task): bool => isset($kept[(int) $task->id]))->values();
    }

    /**
     * Whether any of the four "when" filters is set.
     *
     * ⚠️ IT EXISTS TO KEEP A CLOCK LOOKUP OFF THE UNFILTERED PATH, which is
     * nearly every board draw. {@see isActive()} and {@see narrows()} answer
     * about the whole filter set and would both say yes to a lone `?q=`.
     *
     * @return bool
     */
    private function narrowsByDate(): bool
    {
        return $this->due !== null
            || $this->created !== null
            || $this->modified !== null
            || $this->completed !== null;
    }

    /**
     * One admin-shaped filter, over whichever column it asks about.
     *
     * @param Builder $query
     * @param string $column
     * @param string|null $value
     * @param string $nobody
     * @param int $viewerId
     * @return void
     */
    private function applyAdmin(Builder $query, string $column, ?string $value, string $nobody, int $viewerId): void
    {
        if ($value === $nobody) {
            $query->whereNull($column);
        } elseif ($value === self::ME) {
            $query->where($column, $viewerId);
        } elseif ($value === self::OTHERS) {
            $query->whereNotNull($column)->where($column, '!=', $viewerId);
        } elseif ($value !== null) {
            $query->where($column, (int) $value);
        }
    }

    /**
     * "Stage is Blocked", over a table of one row per answered field.
     *
     * ⚠️ AN EMPTY STRING IS NOT AN ANSWER. TaskFieldService writes '' where a
     * reader clears a field rather than deleting the row, and every reader of
     * that table — {@see TaskFieldService::valuesFor()} included — treats it as
     * absent. FIELD_EMPTY therefore has to say so out loud, or a cleared field
     * would answer "no" to both "is it empty" and "is it set".
     *
     * ⚠️ THE CONDITION IS READ FROM $fieldOp AND THE ANSWER FROM $fieldValue,
     * and {@see readField()} guarantees only one of them is ever set.
     *
     * ⚠️ TEXT MATCHES AS A SUBSTRING AND EVERYTHING ELSE EXACTLY. A select is
     * a fixed vocabulary and the panel offers its choices, so "Done" must not
     * also find "Done-ish"; free text is typed from memory, and an exact match
     * on it is a control that finds nothing almost every time.
     *
     * @param Builder $query
     * @return void
     */
    private function applyField(Builder $query): void
    {
        if ($this->field === null || ($this->fieldOp === null && $this->fieldValue === null)) {
            return;
        }

        // ⚠️ `whereIn`, AND THE FILTER IS THE ONLY PLACE THAT NEEDS IT. Every
        // other reader of a templated field folds the answers onto one id in
        // PHP — {@see TaskFieldService::valuesAcrossSpaces()} — but this runs in
        // SQL against the rows as they are stored, and on My Tasks those carry
        // each board's OWN Status id. One id there would have filtered the page
        // down to the reader's personal board and called it "Status is Blocked".
        $ids = $this->fieldIds === [] ? [$this->field] : $this->fieldIds;

        $answered = fn ($values) => $values->whereIn('field_values.field_id', $ids)
            ->whereNotNull('field_values.value')
            ->where('field_values.value', '!=', '');

        if ($this->fieldOp === self::FIELD_EMPTY) {
            $query->whereDoesntHave('fieldValues', $answered);

            return;
        }

        if ($this->fieldOp === self::FIELD_ANSWERED) {
            $query->whereHas('fieldValues', $answered);

            return;
        }

        $wanted = (string) $this->fieldValue;

        if ($this->fieldType === FieldDefinition::TYPE_TEXT) {
            $term = '%' . self::escapeLike($wanted) . '%';

            // The same operator the title search asks for, and for the same
            // reason: a text field answered "Blocked" is what `blocked` means.
            $like = LikeSearch::operator();

            $query->whereHas('fieldValues', fn ($values) => $answered($values)
                ->whereRaw("field_values.value {$like} ? ESCAPE ?", [$term, '\\']));

            return;
        }

        $query->whereHas('fieldValues', fn ($values) => $answered($values)
            ->where('field_values.value', $wanted));
    }

    /**
     * The current filters as a query string, plus whatever the caller adds.
     *
     * Every link that leaves a filtered view has to carry the filters or
     * switching from Board to List silently widens what is on screen. The
     * caller's own parameters win, so `['view' => 'list']` overrides nothing
     * here and `['assignee' => null]` deliberately drops one.
     *
     * ⚠️ NEVER '' ANY MORE, and that is the point. Every caller is a control
     * saying "here is the whole state, after my change" — a chip turning
     * itself off, the order menu going back to Arranged — and each of them can
     * land on nothing left to carry. A URL carrying nothing is the one
     * ViewState answers from storage, so those controls used to be undone by
     * their own page load. {@see ViewState::query()} spells the empty state
     * out instead.
     *
     * @param array<string, string|int|null> $extra
     * @return string Leading '?', always.
     */
    public function toQuery(array $extra = []): string
    {
        return ViewState::query(array_merge($this->toArray(), $extra));
    }

    /**
     * The filters as the parameters that carry them.
     *
     * ⚠️ THE PANEL AND THE LINKS READ THE SAME MAP. The filter form draws every
     * OTHER page parameter as a hidden input and every link out of the page
     * appends these; stating the list twice is how a filter comes to survive a
     * view switch and not a sort change.
     *
     * @return array<string, string|int|null>
     */
    public function toArray(): array
    {
        return [
            'assignee' => $this->assignee,
            'creator' => $this->creator,
            'priority' => $this->priority,
            'kind' => $this->kind,
            'label' => $this->label,
            'q' => $this->search,
            'done' => $this->hideDone === $this->hideDoneByDefault ? null : ($this->hideDone ? 'hide' : 'show'),
            'due' => $this->due,
            'created' => $this->created,
            'modified' => $this->modified,
            'completed' => $this->completed,
            'space' => $this->space,
            'workspace' => $this->workspace,
            'field' => $this->field,
            'fvop' => $this->fieldOp,
            'fv' => $this->fieldValue,
            'pinned' => $this->pinned ? self::ONLY : null,
            'held' => $this->held ? self::ONLY : null,
        ];
    }
}
