<?php

namespace App\Services;

use App\Models\Task;
use App\Models\FieldDefinition;
use App\Services\Ordering\RankOrder;
use App\Services\Ordering\TextFold;
use DateTimeInterface;
use Illuminate\Support\Collection;

/**
 * What order a board's cards and a list's rows are drawn in.
 *
 * A companion to {@see SpaceFilters}, and deliberately NOT part of it: a filter
 * decides WHICH tasks are on screen, a sort decides only where each one sits.
 * Folding the two together would mean every place that clears a filter also
 * silently reset the reader's chosen order.
 *
 * ⚠️ A SEQUENCE, NOT ONE CHOICE. This held a single key until 2026-08-21, drawn
 * as a strip of four pills, and "sorted by priority" then had to decide ties
 * with a rule of its own — the deadline, hard-coded as the second question,
 * which is the right answer often enough to hide that nobody could ask for a
 * different one. A team ordering a board by assignee and then by deadline had
 * no way to say so. It is an ordered list now, each entry a key and a
 * direction, and the picker builds it a row at a time.
 *
 * ⚠️ IN PHP, NOT IN SQL, and that is a decision rather than a shortcut. A board
 * is one team's work and is rendered whole — there is no pagination for an
 * `ORDER BY` to be correct against — while a SQL ordering would have to express
 * "urgent before high before medium" as a CASE expression and "unassigned last"
 * as a correlated subquery over `admins`, in two dialects, on a suite where the
 * MySQL half does not run in CI. The models are already in memory with their
 * assignee eager-loaded; a comparator over them is the same answer with none of
 * that.
 *
 * ⚠️ MANUAL IS THE DEFAULT AND MANUAL IS NOT AN ORDERING — it is the order the
 * team put the cards in, which is what `position` holds and what dragging
 * writes. Everything else is a VIEW of that order, so the caller must turn
 * dragging off while one is active: a card dropped in a list sorted by deadline
 * would be given a position nobody can see, and would jump somewhere else on
 * the next load. Manual is now simply the EMPTY sequence — there is no "manual"
 * entry to add or remove, and {@see isManual()} is what the views ask.
 *
 * ⚠️ NO ANSWER GOES LAST IN BOTH DIRECTIONS. Undated work is not "far away", a
 * null priority is not "medium", and an unassigned task is not somebody called
 * "" — so reversing an order must not float all three to the top. It is the
 * same rule the drawer's own sub-task sorting follows.
 *
 * Pure: a collection in, a collection out. No container, no request object, no
 * translator — this is unit-tested with plain objects.
 *
 * @package App\Services
 */
final class TaskSort
{
    /** The order the team arranged, which is what dragging writes. */
    public const MANUAL = 'manual';

    /**
     * By the task's own name, A→Z.
     *
     * ⚠️ NOTHING IS LAST HERE, and it is the only order in this class that can
     * say so. `title` is required on write and NOT NULL on the column, so there
     * is no "no answer" bucket to keep at the bottom — every other key in here
     * carries a null case precisely because undated work is not far away and an
     * unassigned task is not somebody called "".
     *
     * ⚠️ CASE-FOLDED, because a list is read alphabetically and nobody reading
     * one thinks "Zebra" comes before "apple". Folded through
     * {@see \App\Services\Ordering\TextFold::fold()} rather than `strcasecmp`:
     * the titles here are UTF-8 and a byte-wise fold gets "Élan" wrong — and
     * rather than `mb_strtolower()`, which gets "İstanbul" and "ΟΔΟΣ" wrong in
     * the one way that matters here, by folding them differently from the
     * `lower()` {@see MyTaskQuery::bounded()} orders a bounded page with. Read
     * that class: it is why every text key below folds through it.
     */
    public const TITLE = 'title';

    /** Soonest deadline first; undated work last, because it is not late. */
    public const DUE = 'due';

    /** Urgent first. A task with no priority set sorts after "low". */
    public const PRIORITY = 'priority';

    /** By the assignee's name, A→Z; unassigned last. */
    public const ASSIGNEE = 'assignee';

    /** Other people participating in the task. */
    public const COLLABORATORS = 'collaborators';

    /** By whoever raised it, A→Z; raised-by-nobody last. */
    public const CREATOR = 'creator';

    /**
     * By the label a task carries, A→Z; unlabelled last.
     *
     * ⚠️ A TASK CAN CARRY SEVERAL, and an order needs one answer per row. It
     * is the alphabetically first — the same one the reader sees leftmost on
     * the card, because the chips are drawn in that order too — so a board
     * sorted by label groups by the chip somebody is looking at.
     */
    public const LABEL = 'label';

    /** Newest first; `created_at` is written on every row, so nothing is last. */
    public const CREATED = 'created';

    /** By `updated_at`, most recently touched first. */
    public const MODIFIED = 'modified';

    /** By `completed_at`, most recently finished first; unfinished last. */
    public const COMPLETED = 'completed';

    /**
     * By the board a task sits on, A→Z.
     *
     * ⚠️ NOT OFFERED ON A BOARD, which is one space by construction — see
     * {@see MINE_OPTIONS}. A control with one answer reads as a broken control.
     */
    public const SPACE = 'space';

    /**
     * By the workspace a task belongs to, A→Z.
     *
     * ⚠️ OFFERED ONLY TO A READER IN MORE THAN ONE, and only on the pages that
     * spa workspaces — My tasks. A person has one list across every
     * workspace they are in (see MyTaskQuery); this is how they pull one
     * workspace's work together in it without filtering the rest away.
     */
    public const WORKSPACE = 'workspace';

    /**
     * What a sort key over a board's own custom field starts with.
     *
     * ⚠️ A DOT, NOT A COLON. `?sort=` already spends the colon on the
     * direction — `due:desc` — so `field:12` would parse as the key `field`
     * running in a direction called "12", which {@see readEntry()} would
     * quietly read as ascending. It is `field.12` and `field.12:desc`.
     *
     * ⚠️ AND THE ID IS NOT VALIDATED HERE. Fields belong to one board, so the
     * only thing that can say whether 12 is a field of THIS board is the page,
     * which states it in `$allowed` — see {@see withFields()}.
     */
    public const FIELD_PREFIX = 'field.';

    /**
     * The natural direction of an order, and the one its name describes.
     *
     * ⚠️ "ASCENDING" IS NOT A USEFUL WORD FOR EVERY KEY, which is why the
     * picker never prints it: ascending priority is urgent-first, because
     * urgent is what a priority order is FOR, while ascending deadline is
     * soonest-first, which is the opposite arithmetic on the same word. The
     * two are `sort_dir_<key>_asc` / `_desc` in the translations, and the URL
     * says only `asc` and `desc`.
     */
    public const ASC = 'asc';

    /** The reverse of it. */
    public const DESC = 'desc';

    /**
     * Every order a board or a list can be drawn in, in the order the picker
     * offers them.
     *
     * ⚠️ MANUAL IS STILL IN HERE, and it is not a sortable key — it is the
     * fallback {@see from()} lands on and the answer "Clear" gives. {@see KEYS}
     * is the list of things that can actually go in the sequence.
     */
    public const OPTIONS = [
        self::MANUAL,
        self::TITLE,
        self::DUE,
        self::PRIORITY,
        self::ASSIGNEE,
        self::CREATOR,
        self::LABEL,
        self::CREATED,
        self::MODIFIED,
        self::COMPLETED,
    ];

    /**
     * What a page spanning several boards offers: the above, plus the board.
     *
     * ⚠️ ITS OWN CONSTANT rather than a flag, because {@see stacks()} decides
     * what shape the picker takes by comparing the list it was given — and a
     * list assembled at the call site is a list that differs between the three
     * screens that draw the same control.
     *
     * ⚠️ NO ASSIGNEE. Every row here is assigned to the reader or sits on
     * their own board, so the order splits "me" from "nobody" and nothing
     * more — the same reason My tasks hides the assignee column.
     */
    public const MINE_OPTIONS = [
        self::MANUAL,
        self::TITLE,
        self::DUE,
        self::PRIORITY,
        self::CREATOR,
        self::LABEL,
        self::CREATED,
        self::MODIFIED,
        self::COMPLETED,
        self::SPACE,
        self::WORKSPACE,
    ];

    /** The orders that ARE orders, in the sequence the picker offers them. */
    public const KEYS = [
        self::TITLE,
        self::DUE,
        self::PRIORITY,
        self::ASSIGNEE,
        self::CREATOR,
        self::LABEL,
        self::CREATED,
        self::MODIFIED,
        self::COMPLETED,
        self::SPACE,
        self::WORKSPACE,
    ];

    /**
     * What Home offers.
     *
     * ⚠️ NEITHER MANUAL NOR ASSIGNEE, and both omissions are load-bearing.
     * Home lists rows from three modules that share no `position`, so there
     * is no arranged order to return to; and every row on it is assigned to the
     * reader by construction, so an assignee sort there is a control that can
     * only ever draw one name.
     *
     * ⚠️ AND IT TAKES ONE SORT, NOT A SEQUENCE. Home does not order rows —
     * it GROUPS them, under a heading per bucket — so a second sort there would
     * be a control with nothing to do. The picker asks {@see stacks()}.
     */
    public const OVERVIEW_OPTIONS = [self::DUE, self::PRIORITY];

    /**
     * The icon each order is recognised by, for the row that offers it.
     *
     * ⚠️ ONE MAP, READ BY THREE SCREENS. Home, the space board and My
     * tasks all draw the same control; an icon chosen per view is an icon that
     * drifts. Each is the picture the product already uses for that fact — the
     * grip is what dragging a card looks like, a due date is a calendar day
     * everywhere, priority is the ranked-bars arrow, and an assignee is a
     * person.
     */
    public const ICONS = [
        self::MANUAL => 'fa-grip-vertical',
        // The picture every tool draws an A→Z order with.
        self::TITLE => 'fa-arrow-down-a-z',
        self::DUE => 'fa-calendar-day',
        self::PRIORITY => 'fa-arrow-down-wide-short',
        self::ASSIGNEE => 'fa-user',
        self::COLLABORATORS => 'fa-user-group',
        self::CREATOR => 'fa-user-pen',
        self::LABEL => 'fa-tag',
        self::CREATED => 'fa-calendar-plus',
        self::MODIFIED => 'fa-clock-rotate-left',
        self::COMPLETED => 'fa-circle-check',
        self::SPACE => 'fa-layer-group',
        self::WORKSPACE => 'fa-building',
    ];

    /** What a board's own custom field is drawn as, since none of the above fits. */
    public const FIELD_ICON = 'fa-list-check';

    /**
     * The three facts whose `data-` attribute is not simply their sort key.
     *
     * ⚠️ ALL THREE ARE COLLISIONS WITH SOMETHING ALREADY ON THE ROW, and the
     * first two were found by rendering them and reading the markup back. Every <td> in the
     * list carries `data-label` holding its COLUMN'S HEADING — what the phone's
     * stacked layout prints beside each cell — and a list row carries
     * `data-space-id` holding the numeric id bulk-actions.js and task-create.js
     * read. One name meaning two things on one element is the worse of the two
     * hazards; a name a character away from another is the subtler one.
     *
     * ⚠️ resort.js STATES THE SAME THREE in its own ATTRIBUTE map, and a
     * disagreement between them is a fact the browser silently cannot read —
     * which is why tests/js/tasks-resort.test.mjs asserts the spelling rather
     * than only the behaviour.
     */
    public const ATTRIBUTE = [
        self::LABEL => 'label-key',
        self::SPACE => 'space-name',
        // The fourth: a name, like the board's, and spelled like it.
        self::WORKSPACE => 'workspace-name',
        // ⚠️ The third of them. `data-title` is free on the row today — but the
        // name cell carries `data-task-title`, and the inline <input> inside it
        // carries a `title=` holding the untruncated name, so a bare
        // `data-title` would be the third spelling of one word inside one cell.
        // It holds the FOLDED name, which is a key rather than the title.
        self::TITLE => 'title-key',
    ];

    /**
     * What `aria-sort` a column heading carries, per key and direction.
     *
     * ⚠️ IT DESCRIBES THE ROWS, NOT THE URL. `asc` on priority draws urgent
     * before low, which a screen reader announces as *descending* — the values
     * run high to low — and the same word would be a lie about the deadline
     * column, where soonest-first is ascending. Stated per key rather than
     * derived, because the derivation is exactly the thing that differs.
     */
    public const ARIA_SORT = [
        // ⚠️ AND THIS ONE IS THE PLAIN READING. A→Z is what "ascending" means
        // to everybody, which is exactly why the rest of this map has to be
        // stated rather than derived from it.
        self::TITLE => [self::ASC => 'ascending', self::DESC => 'descending'],
        self::DUE => [self::ASC => 'ascending', self::DESC => 'descending'],
        self::PRIORITY => [self::ASC => 'descending', self::DESC => 'ascending'],
        self::ASSIGNEE => [self::ASC => 'ascending', self::DESC => 'descending'],
        self::CREATOR => [self::ASC => 'ascending', self::DESC => 'descending'],
        self::LABEL => [self::ASC => 'ascending', self::DESC => 'descending'],
        // ⚠️ THE THREE TIMESTAMPS RUN NEWEST-FIRST under `asc`, because
        // "recently created" is what a creation order is FOR — the same
        // inversion priority carries, and the same reason this map is stated
        // per key rather than derived.
        self::CREATED => [self::ASC => 'descending', self::DESC => 'ascending'],
        self::MODIFIED => [self::ASC => 'descending', self::DESC => 'ascending'],
        self::COMPLETED => [self::ASC => 'descending', self::DESC => 'ascending'],
        self::SPACE => [self::ASC => 'ascending', self::DESC => 'descending'],
        self::WORKSPACE => [self::ASC => 'ascending', self::DESC => 'descending'],
    ];

    /**
     * How the priorities rank against each other.
     *
     * ⚠️ A MISSING PRIORITY IS NOT "MEDIUM". `priority` is nullable and old
     * rows carry null; ranking those with medium would quietly claim somebody
     * had decided. They go last, after "low", where an undecided thing belongs
     * — and they stay last when the order is reversed.
     */
    private const PRIORITY_RANK = [
        Task::PRIORITY_URGENT => 0,
        Task::PRIORITY_HIGH => 1,
        Task::PRIORITY_MEDIUM => 2,
        Task::PRIORITY_LOW => 3,
    ];

    /**
     * The first order asked for, or MANUAL.
     *
     * ⚠️ A PROPERTY, because it is what every screen that can only show one
     * thing reads: Home's bucket headings, the notice explaining why the
     * grips have gone, the browser's own re-sorting, and the hidden field the
     * filter form carries. It was the whole of this class until the sequence
     * arrived, and `$sort->key` is the same fact it always was.
     */
    public readonly string $key;

    /** Which way that first order runs. ASC when there is no order at all. */
    public readonly string $direction;

    /**
     * @param array<int, array{key: string, direction: string}> $sorts In the
     *        order they are asked. Empty is manual.
     */
    private function __construct(public readonly array $sorts)
    {
        $this->key = $sorts[0]['key'] ?? self::MANUAL;
        $this->direction = $sorts[0]['direction'] ?? self::ASC;
    }

    /**
     * Read a `?sort=` value, keeping only what this page can draw.
     *
     * The accepted shape is a comma-separated sequence — `due`, `due,priority`,
     * `assignee,due:desc` — where a bare key means its natural direction. One
     * key is therefore still the whole of the old vocabulary: every `?sort=due`
     * link and bookmark ever sent still means what it meant.
     *
     * ⚠️ NEVER THROWS AND NEVER NARROWS. `?sort=` arrives from URL bars, stale
     * bookmarks and links somebody sent months ago; an unrecognised value is no
     * sort at all, exactly as SpaceFilters treats an unrecognised filter — and
     * an unrecognised entry in a sequence is dropped rather than taking the
     * sequence with it.
     *
     * ⚠️ A STRING, AND ONLY A STRING. An array reaches here when somebody
     * writes `?sort[]=due`, and it is not this product's shape: the picker is
     * built from links, so nothing legitimate ever sends one.
     *
     * ⚠️ NO KEY TWICE. "Due date, then due date" is not an order, and a picker
     * that could produce one would be a picker with a broken row in it.
     *
     * @param mixed $raw The raw query-string value, if any.
     * @param array<int, string> $allowed Which orders this page offers.
     * @param string|null $fallback What an unrecognised value means here.
     *        Defaults to the first allowed order, which is MANUAL on a board
     *        and DUE on Home — the order each page had before it could be
     *        changed.
     * @return self
     */
    public static function from($raw, array $allowed = self::OPTIONS, ?string $fallback = null): self
    {
        $fallback = $fallback ?? ($allowed[0] ?? self::MANUAL);
        $sorts = [];

        foreach (is_string($raw) ? explode(',', $raw) : [] as $token) {
            $entry = self::readEntry($token, $allowed);

            if ($entry === null || isset($sorts[$entry['key']])) {
                continue;
            }

            $sorts[$entry['key']] = $entry;

            // Home groups rather than orders, so it takes the first entry
            // and ignores whatever follows it.
            if (!self::stacks($allowed)) {
                break;
            }
        }

        if ($sorts === [] && $fallback !== self::MANUAL) {
            $entry = self::readEntry($fallback, $allowed);
            $sorts = $entry === null ? [] : [$entry['key'] => $entry];
        }

        return new self(array_values($sorts));
    }

    /**
     * One `key` or `key:direction` token, or null when it is neither.
     *
     * @param mixed $token
     * @param array<int, string> $allowed
     * @return array{key: string, direction: string}|null
     */
    private static function readEntry($token, array $allowed): ?array
    {
        if (!is_string($token)) {
            return null;
        }

        $parts = explode(':', trim($token), 2);
        $key = $parts[0];

        // MANUAL is allowed as a word and contributes nothing: `?sort=manual`
        // and no parameter at all are the same board, and a link somebody sent
        // may well say it out loud.
        if ($key === self::MANUAL || !in_array($key, $allowed, true) || !self::isKey($key)) {
            return null;
        }

        return [
            'key' => $key,
            'direction' => ($parts[1] ?? self::ASC) === self::DESC ? self::DESC : self::ASC,
        ];
    }

    /**
     * Whether a page offering these orders may stack more than one of them.
     *
     * Home may not: its two orders are bucket HEADINGS there, and a second
     * one would have nothing to decide.
     *
     * @param array<int, string> $allowed
     * @return bool
     */
    public static function stacks(array $allowed): bool
    {
        return $allowed !== self::OVERVIEW_OPTIONS;
    }

    /**
     * The sort key for one of a board's own custom fields.
     *
     * @param int $fieldId
     * @return string
     */
    public static function fieldKey(int $fieldId): string
    {
        return self::FIELD_PREFIX . $fieldId;
    }

    /**
     * Which field a key names, or null when it names something else.
     *
     * ⚠️ ctype_digit, not is_numeric, and the same reason SpaceFilters gives:
     * "field.3.5" and "field.0x1f" are numeric-ish and are not field ids.
     *
     * @param string $key
     * @return int|null
     */
    public static function fieldIdOf(string $key): ?int
    {
        if (!str_starts_with($key, self::FIELD_PREFIX)) {
            return null;
        }

        $id = substr($key, strlen(self::FIELD_PREFIX));

        return ctype_digit($id) && (int) $id > 0 ? (int) $id : null;
    }

    /**
     * Whether a key is something this class can actually order by.
     *
     * @param string $key
     * @return bool
     */
    public static function isKey(string $key): bool
    {
        return in_array($key, self::KEYS, true) || self::fieldIdOf($key) !== null;
    }

    /**
     * A page's orders with its board's own fields appended.
     *
     * ⚠️ THIS IS WHAT VALIDATES A FIELD ID. Field ids are global and fields
     * belong to one board, so `?sort=field.12` on a board that has no field 12
     * has to be no sort rather than an order over a column of blanks — and the
     * only thing that knows which fields a board has is the page drawing it.
     *
     * @param array<int, string> $options
     * @param array<int, int> $fieldIds In the order the board lists its fields,
     *        which is the order the picker then offers them.
     * @return array<int, string>
     */
    public static function withFields(array $options, array $fieldIds): array
    {
        return [...$options, ...array_map(
            static fn ($id): string => self::fieldKey((int) $id),
            array_values($fieldIds)
        )];
    }

    /**
     * What each of a board's field orders is called.
     *
     * ⚠️ THREE PARTIALS ASK THIS, and one of them forgot: the picker names its
     * rows, the picker's "Add sort" list names its options, and the notice
     * above the table names every order in force — and that third one printed
     * the literal string "app.sort_field.2" on any board sorted by one of its
     * own fields, because a missing translation key returns the key. A field is
     * called what the team typed into their own board and no lang file will
     * ever have it.
     *
     * @param iterable<object> $fields FieldDefinition rows, or anything
     *        carrying an id and a name.
     * @return array<string, string> [sort key => the team's own word]
     */
    public static function fieldNames(iterable $fields): array
    {
        $names = [];

        foreach ($fields as $field) {
            $names[self::fieldKey((int) ($field->id ?? 0))] = (string) ($field->name ?? '');
        }

        return $names;
    }

    /**
     * Everything about one task that this class can order by, as strings a row
     * can carry and the browser can read back.
     *
     * ⚠️ THE BROWSER IS A SECOND COPY OF THIS COMPARATOR — see resort.js — and
     * it can only compare what the row STATES. Three facts were on the row
     * already (the deadline, the priority, the assignee) because the pickers
     * that edit them are on the row; these seven are the rest, and without them
     * an order like "by creator, then by deadline" could not re-place a row
     * after an edit at all. resort.js used to give up in that case, leaving the
     * row where it was until the next load.
     *
     * ⚠️ SAID BY THE SAME METHODS THE COMPARATOR USES, not by the views. The
     * assignee attribute is written by hand in five partials today and each one
     * had to reproduce "full name, else login handle" — which is exactly the
     * kind of rule that drifts. These go through {@see personKey()},
     * {@see labelKey()} and the rest, so the string on the row is by
     * construction the string the comparator would have computed.
     *
     * ⚠️ AND `fields` IS JSON rather than one attribute per field. A board may
     * define any number of them, and a row cannot carry an attribute per field
     * without the attribute NAMES becoming data. Blade escapes the quotes;
     * `JSON.parse` in the browser gets them back.
     *
     * ⚠️ ONLY WHAT THE PAGE CAN ACTUALLY ORDER BY. A space board is one space
     * by construction, so SPACE is not in its {@see OPTIONS} — and reading
     * `$task->space` for it anyway cost a query PER ROW on a page where every
     * row answers the same thing. Measured before this argument existed: ten
     * top-level tasks, ten `select * from task_spaces`, to render ten copies of
     * the board's own name for an order the picker there does not offer.
     *
     * ⚠️ THE PAGE'S OWN LIST, NOT A FLAG. Both controllers already build
     * `$sortOptions` — {@see withFields()} — because the picker is built from
     * it; handing the same list here is what keeps "what may be ordered" and
     * "what is stated on the row" from drifting into two answers. Passing null
     * states everything, which is what a caller with no opinion gets.
     *
     * @param object|null $task Anything the comparators can read — a Task, or a
     *        plain object in a unit test.
     * @param array<int, array<int, string>> $fieldValues [task id => [field id
     *        => answer]], as {@see TaskFieldService::valuesFor()} returns it.
     * @param array<int, string>|null $offered Which orders this page offers.
     *        Null states every fact.
     * @return array<string, string> Keyed by the `data-` suffix. Empty values
     *         are kept for the facts it does state, so the browser never has to
     *         tell "no answer" from "not rendered".
     */
    public static function facts(?object $task, array $fieldValues = [], ?array $offered = null): array
    {
        if ($task === null) {
            return [];
        }

        // ⚠️ THE ANSWERS ARE ONLY READ WHERE A FIELD ORDER EXISTS, which is the
        // other half of the saving: a page that offers none carries no
        // `data-fields` at all.
        $wantsFields = $offered === null || array_filter(
            $offered,
            static fn (string $key): bool => self::fieldIdOf($key) !== null
        ) !== [];

        $answers = $wantsFields ? ($fieldValues[(int) ($task->id ?? 0)] ?? []) : [];

        $stated = [
            // ⚠️ `title-key`, NOT `title`, and it is the third collision of the
            // kind ATTRIBUTE documents: `data-title` is not on the row today,
            // but the row's name cell carries `data-task-title` and its <input>
            // a `title=` — three spellings of the same word within one cell is
            // exactly the shape the other two exceptions were found in. It also
            // holds the FOLDED name, which is a key rather than the title.
            self::TITLE => static fn (): string => self::titleKey($task),
            self::CREATOR => static fn (): string => self::personKey($task, 'creator') ?? '',
            // ⚠️ `label-key`, NOT `label`, and for the same reason the board is
            // `space-name`: every <td> in the list already carries a
            // `data-label` holding its COLUMN'S HEADING, which is what the
            // phone's stacked layout prints beside each cell. Same name, two
            // meanings, one row — the worst of the three shapes this hazard
            // takes. It holds the sort KEY: the alphabetically first label,
            // folded, which is what {@see labelKey()} decides.
            self::LABEL => static fn (): string => self::labelKey($task) ?? '',
            self::CREATED => static fn (): string => self::stampKey($task, 'created_at') ?? '',
            self::MODIFIED => static fn (): string => self::stampKey($task, 'updated_at') ?? '',
            self::COMPLETED => static fn (): string => self::stampKey($task, 'completed_at') ?? '',
            // ⚠️ `space-name`, NOT `space`. A list row already carries
            // `data-space-id` — the numeric id bulk-actions.js and task-create.js
            // read — and two attributes a character apart, one holding an id and
            // one a name, is a pair somebody will read the wrong one of. This is
            // the only fact whose attribute is not simply its sort key; resort.js
            // maps it.
            self::SPACE => static fn (): string => self::spaceKey($task) ?? '',
            self::WORKSPACE => static fn (): string => self::workspaceKey($task) ?? '',
        ];

        $facts = [];

        foreach ($stated as $key => $read) {
            if ($offered !== null && !in_array($key, $offered, true)) {
                continue;
            }

            // ⚠️ THE READ HAPPENS HERE, INSIDE THE GATE. These are closures
            // precisely so a fact the page cannot order by is never evaluated:
            // two of them touch a relation, and touching one the query did not
            // eager-load is a query.
            $facts[self::ATTRIBUTE[$key] ?? $key] = $read();
        }

        return $facts + [
            // The row's kind (`tasks.type`), for the Kind filter.
            'kind' => (string) ($task->type ?? Task::TYPE_TASK),
            // ⚠️ '' RATHER THAN '{}' when there are none, so a board with no
            // fields does not carry two bytes of nothing on every row. The
            // browser reads a missing or empty attribute as no answers.
            'fields' => $answers === [] ? '' : (string) json_encode(
                (object) $answers,
                JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
            ),
        ];
    }

    /**
     * The icon one order is recognised by, custom fields included.
     *
     * @param string $key
     * @return string
     */
    public static function iconFor(string $key): string
    {
        return self::ICONS[$key] ?? self::FIELD_ICON;
    }

    /**
     * What `aria-sort` a column heading carries, custom fields included.
     *
     * @param string $key
     * @param string $direction
     * @return string
     */
    public static function ariaFor(string $key, string $direction): string
    {
        return self::ARIA_SORT[$key][$direction]
            ?? ($direction === self::DESC ? 'descending' : 'ascending');
    }

    /**
     * How many orders are stacked.
     *
     * @return int
     */
    public function count(): int
    {
        return count($this->sorts);
    }

    /**
     * Whether this is the order the team arranged by hand.
     *
     * ⚠️ THE VIEWS ASK THIS BEFORE THEY DRAW A DRAG GRIP, and the board and the
     * list ask it before they enable the drag engine at all. A drop under any
     * other order writes a `position` the reader cannot see and the card moves
     * somewhere else on the next load.
     *
     * @return bool
     */
    public function isManual(): bool
    {
        return $this->sorts === [];
    }

    /**
     * Whether this sort groups Home by priority rather than by deadline.
     *
     * @return bool
     */
    public function isPriority(): bool
    {
        return $this->key === self::PRIORITY;
    }

    /**
     * Which way one key runs, or null when it is not in the sequence.
     *
     * @param string $key
     * @return string|null
     */
    public function directionOf(string $key): ?string
    {
        foreach ($this->sorts as $entry) {
            if ($entry['key'] === $key) {
                return $entry['direction'];
            }
        }

        return null;
    }

    /**
     * Whether one key is in the sequence at all.
     *
     * @param string $key
     * @return bool
     */
    public function has(string $key): bool
    {
        return $this->directionOf($key) !== null;
    }

    /**
     * The keys not yet asked for, in the order the picker offers them.
     *
     * ⚠️ WALKS $allowed, NOT self::KEYS. A board's own custom fields are keys
     * that exist only in the list the page passes — walking the constant would
     * offer every board the same nine orders and none of its own fields.
     *
     * @param array<int, string> $allowed Which orders this page offers.
     * @return array<int, string>
     */
    public function unused(array $allowed = self::OPTIONS): array
    {
        return array_values(array_filter(
            $allowed,
            fn (string $key): bool => self::isKey($key) && !$this->has($key)
        ));
    }

    /**
     * This sequence with one more order at the end of it.
     *
     * @param string $key
     * @return self
     */
    public function with(string $key): self
    {
        if (!self::isKey($key) || $this->has($key)) {
            return $this;
        }

        return new self([...$this->sorts, ['key' => $key, 'direction' => self::ASC]]);
    }

    /**
     * This sequence without one of its orders.
     *
     * @param string $key
     * @return self
     */
    public function without(string $key): self
    {
        return new self(array_values(array_filter(
            $this->sorts,
            fn (array $entry): bool => $entry['key'] !== $key
        )));
    }

    /**
     * This sequence with one of its orders running the other way.
     *
     * @param string $key
     * @return self
     */
    public function flipped(string $key): self
    {
        return new self(array_map(
            fn (array $entry): array => $entry['key'] === $key
                ? ['key' => $key, 'direction' => $entry['direction'] === self::ASC ? self::DESC : self::ASC]
                : $entry,
            $this->sorts
        ));
    }

    /**
     * This sequence with one of its orders one place earlier or later.
     *
     * ⚠️ WHICH COMES FIRST IS THE WHOLE POINT of a sequence — "by assignee,
     * then by deadline" and "by deadline, then by assignee" are two different
     * screens — so it has to be changeable without deleting a row and adding it
     * back at the end.
     *
     * Out of range is a no-op rather than an error: the picker does not draw
     * the control at the ends, and a link somebody edited by hand must not 500.
     *
     * @param string $key
     * @param int $by -1 for earlier, 1 for later.
     * @return self
     */
    public function moved(string $key, int $by): self
    {
        $at = null;

        foreach ($this->sorts as $index => $entry) {
            if ($entry['key'] === $key) {
                $at = $index;
            }
        }

        $to = $at === null ? null : $at + ($by < 0 ? -1 : 1);

        if ($at === null || $to < 0 || $to >= count($this->sorts)) {
            return $this;
        }

        $sorts = $this->sorts;
        [$sorts[$at], $sorts[$to]] = [$sorts[$to], $sorts[$at]];

        return new self($sorts);
    }

    /**
     * This order and nothing else — what pressing a column heading means.
     *
     * ⚠️ IT REPLACES THE SEQUENCE. A heading is the one column the reader is
     * looking at, and "add this to the end of the three sorts I already have"
     * is not what pressing it looks like it will do. The picker is where a
     * sequence is built.
     *
     * @param string $key
     * @param string $direction
     * @return self
     */
    public function only(string $key, string $direction = self::ASC): self
    {
        if (!self::isKey($key)) {
            return new self([]);
        }

        return new self([[
            'key' => $key,
            'direction' => $direction === self::DESC ? self::DESC : self::ASC,
        ]]);
    }

    /**
     * What a column heading does when it is pressed.
     *
     * ⚠️ THREE STATES, AND THE THIRD IS THE ARRANGED ORDER. There is one
     * natural direction per key, so a second press has to mean something else
     * or mean nothing — it reverses — and a third press has to mean something
     * else again. "Put it back the way the team left it" is the only other
     * answer, and it is the one that gives the grips and the dragging back.
     *
     * @param string $key
     * @return self
     */
    public function pressed(string $key): self
    {
        return match ($this->key === $key ? $this->direction : null) {
            self::ASC => $this->only($key, self::DESC),
            self::DESC => new self([]),
            default => $this->only($key, self::ASC),
        };
    }

    /**
     * This sequence as a `?sort=` value.
     *
     * ⚠️ THE NATURAL DIRECTION IS WRITTEN AS NOTHING, so the commonest link in
     * the product is still `?sort=due` — the URL every existing bookmark, test
     * and shared link already carries.
     *
     * @return string Empty for manual.
     */
    public function toParam(): string
    {
        return implode(',', array_map(
            fn (array $entry): string => $entry['key']
                . ($entry['direction'] === self::DESC ? ':' . self::DESC : ''),
            $this->sorts
        ));
    }

    /**
     * This sort as query-string parameters, for merging into a link.
     *
     * Empty for the default, so an untouched page keeps the clean URL it has
     * always had — and so `array_filter()` in {@see SpaceFilters::toQuery()}
     * has nothing to drop.
     *
     * @param string|null $default The order this page starts in.
     * @return array<string, string>
     */
    public function queryExtra(?string $default = self::MANUAL): array
    {
        $here = $this->toParam();

        return $here === '' || $here === $default ? [] : ['sort' => $here];
    }

    /**
     * Put a collection of tasks in this order.
     *
     * ⚠️ TIE-BROKEN ON THE BOARD'S OWN ARRANGEMENT AND THEN `id`, always.
     * Without it two tasks with the same due date swap places between two loads
     * of the same page, which reads as the board rearranging itself. That
     * arrangement is `rank` since Phase 3 stage 4, with `position` underneath
     * it — {@see self::comparePlace()}, which is where the reason it may never
     * be a `<=>` is written down.
     *
     * ⚠️ THE CUSTOM-FIELD ANSWERS ARE AN ARGUMENT, NOT STATE. Every other
     * method here returns a NEW instance — `with()`, `flipped()`, `moved()` —
     * and a map held on the object would have to be threaded through all six
     * of them correctly, where forgetting one is a board that silently falls
     * back to position order. It is passed to the two methods that actually
     * compare rows and nowhere else.
     *
     * @param Collection<int, object> $tasks Anything carrying due_date,
     *        priority, id, an assignee relation, and — from whichever scope
     *        named the board — `link_rank`.
     * @param array<int, array<int, string>> $fieldValues [task id => [field id
     *        => answer]], as {@see TaskFieldService::valuesFor()} returns it.
     *        Only read when the sequence names a field.
     * @param array<int, string> $fieldTypes [field id => FieldDefinition::TYPE_*],
     *        which is what decides whether "10" sorts before "9".
     * @return Collection<int, object> Re-keyed from zero: the views iterate
     *         these and a sort that left holes in the keys would leave the
     *         board drawing in the original order.
     */
    public function sort(Collection $tasks, array $fieldValues = [], array $fieldTypes = []): Collection
    {
        if ($this->isManual()) {
            return $tasks->values();
        }

        return $tasks
            ->sort(fn ($a, $b): int => $this->compare($a, $b, $fieldValues, $fieldTypes))
            ->values();
    }

    /**
     * Put each branch of a `parent id => children` map in this order.
     *
     * The list draws sub-tasks from that map, and a list sorted by deadline
     * whose disclosures still opened in board order would be two orders on one
     * screen.
     *
     * @param array<int, array<int, object>> $byParent {@see TaskTree::byParent()}.
     * @param array<int, array<int, string>> $fieldValues {@see sort()}.
     * @param array<int, string> $fieldTypes {@see sort()}.
     * @return array<int, array<int, object>>
     */
    public function sortTree(array $byParent, array $fieldValues = [], array $fieldTypes = []): array
    {
        if ($this->isManual()) {
            return $byParent;
        }

        foreach ($byParent as $parentId => $children) {
            usort($children, fn ($a, $b): int => $this->compare($a, $b, $fieldValues, $fieldTypes));
            $byParent[$parentId] = $children;
        }

        return $byParent;
    }

    /**
     * Where one task sits relative to another under this sequence.
     *
     * @param object $a
     * @param object $b
     * @param array<int, array<int, string>> $fieldValues
     * @param array<int, string> $fieldTypes
     * @return int
     */
    private function compare(object $a, object $b, array $fieldValues = [], array $fieldTypes = []): int
    {
        foreach ($this->sorts as $entry) {
            $fieldId = self::fieldIdOf($entry['key']);

            $answer = $fieldId !== null
                ? self::compareField($a, $b, $entry['direction'], $fieldId, $fieldValues, $fieldTypes)
                : match ($entry['key']) {
                    self::TITLE => self::compareTitle($a, $b, $entry['direction']),
                    self::DUE => self::compareDue($a, $b, $entry['direction']),
                    self::PRIORITY => self::comparePriority($a, $b, $entry['direction']),
                    self::ASSIGNEE => self::compareAssignee($a, $b, $entry['direction']),
                    self::CREATOR => self::compareName($a, $b, $entry['direction'], 'creator'),
                    self::LABEL => self::compareLabel($a, $b, $entry['direction']),
                    self::CREATED => self::compareStamp($a, $b, $entry['direction'], 'created_at'),
                    self::MODIFIED => self::compareStamp($a, $b, $entry['direction'], 'updated_at'),
                    self::COMPLETED => self::compareStamp($a, $b, $entry['direction'], 'completed_at'),
                    self::SPACE => self::compareSpace($a, $b, $entry['direction']),
                    self::WORKSPACE => self::compareWorkspace($a, $b, $entry['direction']),
                    default => 0,
                };

            if ($answer !== 0) {
                return $answer;
            }
        }

        // ⚠️ DEADLINE IS THE LAST QUESTION WHEN NOBODY ASKED IT. Somebody who
        // sorted by priority still wants the urgent thing due tomorrow above
        // the urgent thing due next month — it was the hard-coded second
        // question before the sequence existed, and taking it away would change
        // every board that has only ever asked for one order. A reader who
        // wants it somewhere else in the sequence now says so, and then this
        // does nothing.
        if (!$this->has(self::DUE)) {
            $byDue = self::compareDue($a, $b, self::ASC);

            if ($byDue !== 0) {
                return $byDue;
            }
        }

        return self::comparePlace($a, $b);
    }

    /**
     * The last resort: where these two rows sit on the board that was asked
     * about.
     *
     * ⚠️ **THREE TERMS, AND THEY ARE THE THREE `MyTaskQuery` PUTS IN ITS
     * `ORDER BY`, IN THAT ORDER.** This method is the browser-side half of the
     * server-side ordering, and the two have to agree exactly or a board
     * re-sorted in memory disagrees with the page it was rendered from:
     *
     *  1. **An unplaced row goes LAST**, which means no `link_rank` — the
     *     LEFT JOIN matched nothing, so the row is not on the board that was
     *     asked about. It has to be asked FIRST, ahead of the rank itself,
     *     because a row with no place also has no rank and a null rank sorts
     *     FIRST. Asking the rank first would hand somebody else's work the top
     *     of My tasks, which is the regression this ordering exists to prevent.
     *  2. **Then the rank**, {@see \App\Services\Ordering\RankOrder}'s
     *     comparison and never PHP's.
     *  3. **Then the id**, so two loads of one page cannot differ.
     *
     * ⚠️ **THERE IS NO POSITION TERM, AND THIS DOCBLOCK CLAIMED ONE FOR
     * MONTHS.** It described four terms with `link_position` second and third,
     * and named `Task::NO_PLACE` and `Task::placeOnBoard()` — a column, a
     * constant and a method, none of which exist. `space_links` carries `rank`
     * and no `position` at all; rank replaced it, the column was dropped, and
     * these paragraphs were left describing the world before that. Nothing in
     * `app/` reads `link_position` any more except comments like the ones this
     * replaces.
     *
     * So the body is right and the prose was wrong, which is the dangerous way
     * round: a reader reconciling them adds the missing term, and gets a
     * comparator that reads a projection no row carries and silently orders by
     * nothing. Measured — the test that demanded it passed, and changed no
     * real ordering, because every `link_position` it compared was null.
     *
     * ⚠️ **NEVER `<=>` BETWEEN TWO RANKS, WHICH IS THE ONE MISTAKE THIS WHOLE
     * COMMIT TURNS ON.** PHP 8 compares two NUMERIC STRINGS NUMERICALLY, and
     * ranks are often numeric strings: `'9' <=> '11'` is **-1** in PHP and
     * **+1** in the database. `Rank::between('11', 'i')` legitimately returns
     * `'9'`, so a real group holds `['11', '9', 'i']` — sorted `9, 11, i` here
     * and `11, 9, i` by the query that fetched it, with nothing on the page
     * saying which half of the board is which. `RankOrder::compare()` is
     * `strcmp()`, and `tests/Unit/Tasks/TaskSortTest.php` pins that exact trio.
     *
     * @param object $a
     * @param object $b
     * @return int
     */
    private static function comparePlace(object $a, object $b): int
    {
        $unplaced = (self::placedOn($a) ? 0 : 1) <=> (self::placedOn($b) ? 0 : 1);

        if ($unplaced !== 0) {
            return $unplaced;
        }

        $byRank = RankOrder::compare(self::rankOf($a), self::rankOf($b));

        if ($byRank !== 0) {
            return $byRank;
        }

        return self::idOf($a) <=> self::idOf($b);
    }

    /**
     * Soonest first, undated last — and undated is still last reversed.
     *
     * @param object $a
     * @param object $b
     * @param string $direction
     * @return int
     */
    private static function compareDue(object $a, object $b, string $direction): int
    {
        $left = self::dueKey($a);
        $right = self::dueKey($b);

        // Undated is not "far away" — it is undecided, and it goes after
        // everything dated however distant that date is. Reversing the order
        // asks a different question about the DATES; it does not make "no date"
        // into the earliest one.
        if ($left === null || $right === null) {
            return ($left === null ? 1 : 0) <=> ($right === null ? 1 : 0);
        }

        return self::facing(strcmp($left, $right), $direction);
    }

    /**
     * Urgent first, unset last — and unset is still last reversed.
     *
     * @param object $a
     * @param object $b
     * @param string $direction
     * @return int
     */
    private static function comparePriority(object $a, object $b, string $direction): int
    {
        $unranked = count(self::PRIORITY_RANK);
        $left = self::priorityRank($a);
        $right = self::priorityRank($b);

        if ($left === $unranked || $right === $unranked) {
            return ($left === $unranked ? 1 : 0) <=> ($right === $unranked ? 1 : 0);
        }

        return self::facing($left <=> $right, $direction);
    }

    /**
     * By the assignee's name, unassigned last in both directions.
     *
     * @param object $a
     * @param object $b
     * @param string $direction
     * @return int
     */
    private static function compareAssignee(object $a, object $b, string $direction): int
    {
        return self::compareName($a, $b, $direction, 'assignee');
    }

    /**
     * By the name on one of a task's related people, nobody last both ways.
     *
     * ⚠️ ONE COMPARATOR FOR THE ASSIGNEE AND THE CREATOR. They are the same
     * question over two relations, and writing it twice is how one of them
     * comes to be case-folded and the other not.
     *
     * @param object $a
     * @param object $b
     * @param string $direction
     * @param string $relation 'assignee' or 'creator'.
     * @return int
     */
    private static function compareName(object $a, object $b, string $direction, string $relation): int
    {
        $left = self::personKey($a, $relation);
        $right = self::personKey($b, $relation);

        if ($left === null || $right === null) {
            return ($left === null ? 1 : 0) <=> ($right === null ? 1 : 0);
        }

        // Case-folded, or "alice" would sort after "Zoe" on every byte
        // comparison — and the picker that set both offers them alphabetically.
        return self::facing(strcmp(TextFold::fold($left), TextFold::fold($right)), $direction);
    }

    /**
     * By the board a task sits on, A→Z; a task whose space did not come back
     * with it last.
     *
     * @param object $a
     * @param object $b
     * @param string $direction
     * @return int
     */
    private static function compareTitle(object $a, object $b, string $direction): int
    {
        // ⚠️ NO NULL BRANCH, and it is the only comparator in here without one.
        // `title` is NOT NULL on the column and required on every write, so
        // there is no "no answer" to keep at the bottom — a row that somehow
        // had none would be an empty string, which sorts first and is the
        // truthful place for a task with no name.
        return self::facing(
            strcmp(self::titleKey($a), self::titleKey($b)),
            $direction
        );
    }

    /**
     * A task's name, folded for comparison.
     *
     * ⚠️ FOLDED, because a list is read alphabetically and nobody reading one
     * thinks "Zebra" belongs before "apple". Not `strcasecmp`: these are UTF-8
     * titles and a byte-wise fold gets "Élan" wrong.
     *
     * ⚠️ AND NOT `mb_strtolower()` EITHER, WHICH IS THE PART THAT WAS WRONG.
     * This key is also what {@see MyTaskQuery::bounded()} reproduces in SQL to
     * cut a bounded page, and there the fold is PostgreSQL's `lower()` — a
     * DIFFERENT function. Three own-board tasks named `Ionic draft`,
     * `izmir review` and `İstanbul trip` come out `Ionic, izmir, İstanbul`
     * under `mb_strtolower()` and `Ionic, İstanbul, izmir` under `lower()`, so
     * a two-row window shipped a different SET from the first two of the
     * PHP-sorted whole. {@see \App\Services\Ordering\TextFold} is the one fold
     * both halves now take, and its own docblock is where the measurement
     * lives. This value also travels to the browser as `data-title-key`
     * ({@see facts()}), so resort.js re-places a row under the same fold too.
     *
     * ⚠️ AND TRIMMED. A title somebody pasted with a leading space would
     * otherwise sort before every letter, which is a row nobody can find and a
     * cause nobody can see.
     *
     * @param object $task
     * @return string
     */
    private static function titleKey(object $task): string
    {
        return TextFold::fold(trim((string) ($task->title ?? '')));
    }

    /**
     * By the board a task sits on, A→Z; boardless last.
     *
     * @param object $a
     * @param object $b
     * @param string $direction
     * @return int
     */
    private static function compareSpace(object $a, object $b, string $direction): int
    {
        $left = self::spaceKey($a);
        $right = self::spaceKey($b);

        if ($left === null || $right === null) {
            return ($left === null ? 1 : 0) <=> ($right === null ? 1 : 0);
        }

        return self::facing(strcmp(TextFold::fold($left), TextFold::fold($right)), $direction);
    }

    /**
     * By the alphabetically first label a task carries; unlabelled last.
     *
     * @param object $a
     * @param object $b
     * @param string $direction
     * @return int
     */
    private static function compareLabel(object $a, object $b, string $direction): int
    {
        $left = self::labelKey($a);
        $right = self::labelKey($b);

        if ($left === null || $right === null) {
            return ($left === null ? 1 : 0) <=> ($right === null ? 1 : 0);
        }

        return self::facing(strcmp($left, $right), $direction);
    }

    /**
     * By one of the stamps something already did: newest first, never last.
     *
     * ⚠️ `asc` IS NEWEST FIRST, which is the opposite arithmetic to the
     * deadline and the same inversion priority carries. "Recently changed" is
     * what a modification order is FOR, and an order whose natural direction is
     * the useless one is an order everybody has to reverse before reading. The
     * word the picker prints says so — `sort_dir_modified_asc` is "Newest
     * first" — and {@see ARIA_SORT} announces it as descending, because the
     * values do run high to low.
     *
     * ⚠️ NO STAMP GOES LAST BOTH WAYS. `completed_at` is null on everything
     * unfinished, and unfinished is not "completed a very long time ago".
     *
     * @param object $a
     * @param object $b
     * @param string $direction
     * @param string $property created_at, updated_at or completed_at.
     * @return int
     */
    private static function compareStamp(object $a, object $b, string $direction, string $property): int
    {
        $left = self::stampKey($a, $property);
        $right = self::stampKey($b, $property);

        if ($left === null || $right === null) {
            return ($left === null ? 1 : 0) <=> ($right === null ? 1 : 0);
        }

        return self::facing(-strcmp($left, $right), $direction);
    }

    /**
     * By a board's own custom field; no answer last both ways.
     *
     * ⚠️ THE TYPE DECIDES, and getting it wrong is invisible until somebody has
     * ten of something: `task_field_values.value` is TEXT for every type, so a
     * number field compared as a string puts "10" before "9". Dates are stored
     * as 'Y-m-d' and compare correctly as strings; a checkbox is '1' or '0' and
     * sorts checked-first, which is what its name asks about.
     *
     * @param object $a
     * @param object $b
     * @param string $direction
     * @param int $fieldId
     * @param array<int, array<int, string>> $values
     * @param array<int, string> $types
     * @return int
     */
    private static function compareField(
        object $a,
        object $b,
        string $direction,
        int $fieldId,
        array $values,
        array $types
    ): int {
        $left = self::fieldValueOf($a, $fieldId, $values);
        $right = self::fieldValueOf($b, $fieldId, $values);

        if ($left === null || $right === null) {
            return ($left === null ? 1 : 0) <=> ($right === null ? 1 : 0);
        }

        $type = $types[$fieldId] ?? FieldDefinition::TYPE_TEXT;

        if ($type === FieldDefinition::TYPE_NUMBER) {
            return self::facing((float) $left <=> (float) $right, $direction);
        }

        if ($type === FieldDefinition::TYPE_CHECKBOX) {
            // Checked first: "is it done" is what a checkbox column is read for.
            return self::facing(((int) $right) <=> ((int) $left), $direction);
        }

        return self::facing(strcmp(TextFold::fold($left), TextFold::fold($right)), $direction);
    }

    /**
     * One comparison, the way round this entry asked for.
     *
     * @param int $answer
     * @param string $direction
     * @return int
     */
    private static function facing(int $answer, string $direction): int
    {
        return $direction === self::DESC ? -$answer : $answer;
    }

    /**
     * A task's due date as a comparable 'Y-m-d' string, or null.
     *
     * Accepts a Carbon, a DateTime or a raw string, because this is unit-tested
     * with plain objects and because a cast that has not been declared yet
     * hands back a string.
     *
     * @param object $task
     * @return string|null
     */
    private static function dueKey(object $task): ?string
    {
        $due = $task->due_date ?? null;

        if ($due instanceof DateTimeInterface) {
            return $due->format('Y-m-d');
        }

        if (is_string($due) && trim($due) !== '') {
            return substr(trim($due), 0, 10);
        }

        return null;
    }

    /**
     * @param object $task
     * @return int
     */
    private static function priorityRank(object $task): int
    {
        $priority = $task->priority ?? null;

        if (!is_string($priority)) {
            return count(self::PRIORITY_RANK);
        }

        return self::PRIORITY_RANK[$priority] ?? count(self::PRIORITY_RANK);
    }

    /**
     * The name a task's assignee is listed under, or null when there is none.
     *
     * `full_name` first and the login handle second, which is the same rule
     * SpaceController's assignee picker follows — a row whose full name was
     * never filled in must still sort somewhere rather than last.
     *
     * @param object $task
     * @return string|null
     */
    private static function personKey(object $task, string $relation): ?string
    {
        $person = $task->{$relation} ?? null;

        if ($person === null) {
            return null;
        }

        $name = trim((string) ($person->full_name ?? ''));

        if ($name === '') {
            $name = trim((string) ($person->username ?? ''));
        }

        return $name === '' ? null : $name;
    }

    /**
     * The name of the board a task sits on, or null when it did not come back
     * with one.
     *
     * ⚠️ NULL RATHER THAN AN EMPTY STRING when the relation was not loaded, so
     * a page that forgot to eager-load `space` draws its rows in position order
     * rather than claiming every board is called "".
     *
     * @param object $task
     * @return string|null
     */
    /**
     * By the workspace's name; a task that states none last.
     *
     * The name is `workspace_name` on the row, put there by the page that
     * spans workspaces — a task knows its `tenant_id` and nothing about
     * what that workspace is called.
     */
    private static function compareWorkspace(object $a, object $b, string $direction): int
    {
        $left = self::workspaceKey($a);
        $right = self::workspaceKey($b);

        if ($left === null || $right === null) {
            return ($left === null ? 1 : 0) <=> ($right === null ? 1 : 0);
        }

        return self::facing(strcmp(TextFold::fold($left), TextFold::fold($right)), $direction);
    }

    private static function workspaceKey(object $task): ?string
    {
        $name = trim((string) ($task->workspace_name ?? ''));

        return $name === '' ? null : $name;
    }

    private static function spaceKey(object $task): ?string
    {
        $name = trim((string) (($task->space ?? null)?->name ?? ''));

        return $name === '' ? null : $name;
    }

    /**
     * The alphabetically first label on a task, folded for comparison.
     *
     * @param object $task
     * @return string|null
     */
    private static function labelKey(object $task): ?string
    {
        $names = [];

        foreach ($task->labels ?? [] as $label) {
            $name = trim((string) ($label->name ?? ''));

            if ($name !== '') {
                $names[] = TextFold::fold($name);
            }
        }

        if ($names === []) {
            return null;
        }

        sort($names);

        return $names[0];
    }

    /**
     * One of a task's timestamps as a comparable string, or null.
     *
     * Accepts a Carbon, a DateTime or a raw string, for the same reason
     * {@see dueKey()} does: this is unit-tested with plain objects.
     *
     * @param object $task
     * @param string $property
     * @return string|null
     */
    private static function stampKey(object $task, string $property): ?string
    {
        $value = $task->{$property} ?? null;

        if ($value instanceof DateTimeInterface) {
            return $value->format('Y-m-d H:i:s');
        }

        return is_string($value) && trim($value) !== '' ? trim($value) : null;
    }

    /**
     * One task's answer to one custom field, or null when it has none.
     *
     * ⚠️ AN EMPTY STRING IS NOT AN ANSWER, the same rule SpaceFilters follows:
     * clearing a field leaves the row behind with '' in it, and a board sorted
     * by that field must put those with the unanswered rather than at the top
     * of the alphabet.
     *
     * @param object $task
     * @param int $fieldId
     * @param array<int, array<int, string>> $values
     * @return string|null
     */
    private static function fieldValueOf(object $task, int $fieldId, array $values): ?string
    {
        $value = $values[(int) ($task->id ?? 0)][$fieldId] ?? null;

        return is_string($value) && trim($value) !== '' ? $value : null;
    }

    /**
     * Where a row sits on the board that was asked about.
     *
     * ⚠️ `link_rank`, WHICH IS PER BOARD. The same task is third here and
     * eleventh there, so what decides is the arrangement of the board the
     * caller named — {@see \App\Models\Task::scopeInSpace()} projects it.
     *
     * ⚠️ AN UNPLACED ROW SORTS LAST, NOT FIRST — "no place on the board you
     * asked about" is worth the end of the list, which is what the queries do
     * with it too. Treating it as a zero would claim such a row held the FIRST
     * place on a board it is not on.
     *
     * @param object $task
     * @return int
     */
    private static function placedOn(object $task): bool
    {
        // ⚠️ THE RAW PROJECTION, NOT {@see rankOf()}, AND THE DIFFERENCE IS THE
        // WHOLE TEST. `space_links.rank` is NOT NULL, so a row that HAS a
        // membership always projects a string — `''` if nothing has ranked it
        // yet. Only a LEFT JOIN that matched nothing projects NULL. So null
        // means "not on the board you asked about" and nothing else, which is
        // what the dropped `link_position IS NULL` used to be asked to mean,
        // back when `space_links` still carried a position.
        //
        // rankOf() flattens `''` to null on purpose, because for COMPARISON an
        // unranked row and an absent one sort the same way. Reusing it here
        // would file every unranked row under "somebody else's board" — the
        // regression this distinction exists to prevent, arrived at from the
        // other side.
        return ($task->link_rank ?? null) !== null;
    }

    /**
     * That row's rank on the same board, or null when it has none.
     *
     * ⚠️ `??`, WHICH IS DOING TWO JOBS. These rows are plain objects as often
     * as they are models — the unit suite hands this class `stdClass` on
     * purpose — and reading a property that was never set is a warning on one
     * and a null on the other. `??` flattens both to the same answer, and that
     * answer is the honest one: a caller that did not name a board through
     * {@see \App\Models\Task::scopeInSpace()} or
     * {@see \App\Models\Task::scopeWithPlaceOn()} has no rank to be given,
     * exactly as it has no position, and the tie-break falls through to the
     * `position` underneath it.
     *
     * ⚠️ AND NEVER CAST TO A STRING. `(string) null` is `''`, which
     * {@see RankOrder::compare()} reads as "no rank" anyway — but a `''` handed
     * on to anything else in the product is a rank the allocator would accept as
     * a neighbour. Null stays null.
     *
     * @param object $task
     * @return string|null
     */
    private static function rankOf(object $task): ?string
    {
        $rank = $task->link_rank ?? null;

        return is_string($rank) && $rank !== '' ? $rank : null;
    }

    /**
     * @param object $task
     * @return int
     */
    private static function idOf(object $task): int
    {
        return (int) ($task->id ?? 0);
    }
}
