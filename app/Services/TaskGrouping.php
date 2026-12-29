<?php

namespace App\Services;

use App\Models\FieldDefinition;
use DateTimeInterface;
use DateTimeZone;
use Illuminate\Support\Carbon;

/**
 * What the list's headings are, read from the query string.
 *
 * The third of the trio {@see SpaceFilters} and {@see TaskSort} belong to, and
 * deliberately a third object rather than a flag on either: a filter decides
 * WHICH tasks are on screen, an order decides where each one sits, and this
 * decides which HEADING each one sits under. All three are asked at the same
 * moment about the same screen and none of them is the other — folding the
 * grouping into the sort would mean every "clear the order" also threw away the
 * headings the reader had chosen, and folding it into the filters would mean
 * clearing a filter did.
 *
 * ⚠️ SECTIONS ARE THE DEFAULT AND SECTIONS ARE NOT A GROUPING. They are the
 * board's own arrangement — rows in `task_sections`, with a `position` the team
 * dragged into place, a name they can rename in place and an "Add task" row of
 * their own. Every other key here is a bucket DERIVED from the rows on screen,
 * so it can be renamed by nobody, reordered by nobody and dropped into by
 * nobody. {@see isSection()} is what the list asks before it draws any of those
 * affordances, and {@see group()} refuses to answer for SECTION at all rather
 * than returning a shape that looks arrangeable and is not.
 *
 * ⚠️ AND IT TURNS DRAGGING OFF, for the same reason a sort does. Dropping a row
 * into "Overdue" would have to either write a `position` nobody can see — the
 * exact bug {@see TaskSort} documents — or silently change the task's deadline
 * to make the drop true. Neither is a thing a drag looks like it will do.
 *
 * ⚠️ NEVER THROWS AND NEVER NARROWS. `?group=` arrives from URL bars, stale
 * bookmarks and links somebody sent months ago; an unrecognised value is the
 * sections the board has always had, not an empty page.
 *
 * ⚠️ A BOARD'S OWN FIELDS ARE GROUPINGS TOO, and they carry the same warning
 * TaskSort's do: field ids are global and fields belong to one board, so
 * `?group=field.12` can only be validated by the page, which states its own
 * fields in `$allowed`. {@see withFields()}. The key shape — `field.12`, a dot
 * and not a colon — is TaskSort's, and this class delegates to it rather than
 * parsing the same string twice: `?sort=field.12` and `?group=field.12` name
 * the same column and must never come to disagree about which one that is.
 *
 * Pure: tasks in, buckets out. No container, no request object, no translator —
 * which is why a bucket carries either a `name` it read off the data or a
 * `nameKey` for the view to translate, and never a translated string.
 *
 * @package App\Services
 */
final class TaskGrouping
{
    /**
     * The board's own arrangement, and what every list drew before this class
     * existed.
     */
    public const SECTION = 'section';

    /** Late, today, this week, later, undated — {@see DueBucket}. */
    public const DUE = 'due';

    /** By who the task is on; unassigned last. */
    public const ASSIGNEE = 'assignee';

    /** By priority: urgent, high, medium, low, and no priority last. */
    public const PRIORITY = 'priority';

    /** By whoever raised the task; raised-by-nobody last. */
    public const CREATOR = 'creator';

    /** By `created_at`, newest bucket first. */
    public const CREATED = 'created';

    /** By `updated_at`, newest bucket first. */
    public const MODIFIED = 'modified';

    /** By `completed_at`, newest bucket first; unfinished last. */
    public const COMPLETED = 'completed';

    /**
     * By the label a task carries; unlabelled last.
     *
     * ⚠️ A TASK CAN CARRY SEVERAL AND A HEADING IS ONE PLACE. It is filed under
     * the alphabetically first — exactly the rule {@see TaskSort::LABEL}
     * follows, and the same one the card's leftmost chip shows — so a list
     * grouped by label groups by the chip the reader is looking at.
     */
    public const LABEL = 'label';

    /**
     * By the board a task sits on.
     *
     * ⚠️ NOT OFFERED ON A BOARD, which is one space by construction. A control
     * with one answer reads as a broken control. {@see MINE_OPTIONS}.
     */
    public const SPACE = 'space';

    /**
     * Where a task with no answer goes, whatever the question was.
     *
     * ⚠️ ITS OWN BUCKET AND ALWAYS LAST. "No deadline" is not the far future,
     * "unlabelled" is not a label called "", and "raised by nobody" is not a
     * person whose name sorts first — which is what a naive `sort()` over the
     * names would make all three.
     *
     * ⚠️ AND IT IS NOT A KEY IN THE ANSWERS' KEYSPACE. It reads like one, and
     * for a while it was: {@see byField()} and {@see byName()} bucketed answers
     * and the nameless into ONE array with this word as the sentinel, so a text
     * field somebody answered "none", a dropdown with a choice spelled "none"
     * and a label called "None" all collided with it — merged into the "No
     * answer" heading, sorted last, and indistinguishable from work nobody had
     * touched. That is the exact trap {@see SpaceFilters} documents escaping
     * when it moved the two field CONDITIONS out of `?fv=` and into `?fvop=`,
     * for the same reason: a sentinel sharing a keyspace with free text
     * quietly reserves a word. Both methods now keep two arrays, and this is
     * only ever a LABEL on the way out.
     */
    public const NONE = 'none';

    /** Everything a list can be grouped by on one board. */
    public const OPTIONS = [
        self::SECTION,
        self::DUE,
        self::ASSIGNEE,
        self::PRIORITY,
        self::CREATOR,
        self::CREATED,
        self::MODIFIED,
        self::COMPLETED,
        self::LABEL,
    ];

    /**
     * What a page spanning several boards offers: the above, plus the board.
     *
     * ⚠️ ITS OWN CONSTANT rather than a flag, mirroring
     * {@see TaskSort::MINE_OPTIONS} — a list assembled at the call site is a
     * list that differs between the two screens drawing the same control.
     */
    public const MINE_OPTIONS = [...self::OPTIONS, self::SPACE];

    /** Every key this class can actually group by. */
    public const KEYS = [
        self::SECTION,
        self::DUE,
        self::ASSIGNEE,
        self::PRIORITY,
        self::CREATOR,
        self::CREATED,
        self::MODIFIED,
        self::COMPLETED,
        self::LABEL,
        self::SPACE,
    ];

    /**
     * The icon each grouping is recognised by.
     *
     * ⚠️ THE SAME PICTURES {@see TaskSort::ICONS} USES for the same facts. The
     * two pickers sit next to each other in one toolbar; a deadline drawn as a
     * calendar day in one and as something else in the other is two controls
     * that look like they are talking about different columns.
     */
    public const ICONS = [
        self::SECTION => 'fa-table-columns',
        self::DUE => 'fa-calendar-day',
        self::ASSIGNEE => 'fa-user',
        self::PRIORITY => 'fa-arrow-down-wide-short',
        self::CREATOR => 'fa-user-pen',
        self::CREATED => 'fa-calendar-plus',
        self::MODIFIED => 'fa-clock-rotate-left',
        self::COMPLETED => 'fa-circle-check',
        self::LABEL => 'fa-tag',
        self::SPACE => 'fa-layer-group',
    ];

    /** What a board's own custom field is drawn as, since none of the above fits. */
    public const FIELD_ICON = 'fa-list-check';

    /** Today's own bucket, for the three stamps that look backwards. */
    public const TODAY = 'today';

    /** The day before it, which is the one people ask about by name. */
    public const YESTERDAY = 'yesterday';

    /** The rest of the last seven days. */
    public const WEEK = 'week';

    /** The rest of the last thirty. */
    public const MONTH = 'month';

    /** Everything before that. */
    public const OLDER = 'older';

    /**
     * Reading order for a stamp the database wrote: newest first, because
     * "what happened lately" is what these three groupings are for.
     */
    public const PAST_ORDER = [
        self::TODAY,
        self::YESTERDAY,
        self::WEEK,
        self::MONTH,
        self::OLDER,
        self::NONE,
    ];

    /**
     * What each of those buckets is called.
     *
     * ⚠️ THE FILTER PANEL'S OWN VOCABULARY, reused rather than restated. "Last
     * 7 days" is the phrase `?created=week` already means, and a heading that
     * said something else about the same seven days would be the product
     * disagreeing with itself two controls apart.
     *
     * ⚠️ NONE ONLY EVER FILLS ON `completed_at`. `created_at` and `updated_at`
     * are written on every row, so "Not finished" is a heading only the
     * completion grouping can produce.
     */
    public const PAST_NAMES = [
        self::TODAY => 'app.window_today',
        self::YESTERDAY => 'app.group_yesterday',
        self::WEEK => 'app.window_last_week',
        self::MONTH => 'app.window_last_month',
        self::OLDER => 'app.group_older',
        self::NONE => 'app.window_unfinished',
    ];

    /**
     * Reading order for priority buckets: strongest first, with no priority last.
     */
    public const PRIORITY_ORDER = [
        'urgent',
        'high',
        'medium',
        'low',
        self::NONE,
    ];

    /**
     * What each priority bucket is called.
     */
    public const PRIORITY_NAMES = [
        'urgent' => 'app.priority_urgent',
        'high' => 'app.priority_high',
        'medium' => 'app.priority_medium',
        'low' => 'app.priority_low',
        self::NONE => 'app.priority_none',
    ];

    /**
     * What each deadline bucket is called.
     *
     * The buckets themselves are {@see DueBucket}'s — the boundaries are an
     * off-by-one apiece and they are tested once, there.
     */
    public const DUE_NAMES = [
        DueBucket::OVERDUE => 'app.window_overdue',
        DueBucket::TODAY => 'app.window_today',
        DueBucket::SOON => 'app.window_next_week',
        DueBucket::LATER => 'app.group_later',
        DueBucket::UNDATED => 'app.window_undated',
    ];

    /** What the "no answer" bucket is called, per grouping. */
    private const NONE_NAMES = [
        self::ASSIGNEE => 'app.unassigned',
        self::CREATOR => 'app.creator_unknown',
        self::LABEL => 'app.unlabelled',
        self::SPACE => 'app.group_no_space',
    ];

    /**
     * @param string $key One of KEYS, or a `field.<id>` this page defines.
     */
    private function __construct(public readonly string $key)
    {
    }

    /**
     * Read a `?group=` value, keeping only what this page can draw.
     *
     * @param mixed $raw The raw query-string value, if any.
     * @param array<int, string> $allowed Which groupings this page offers.
     *        ⚠️ NOT self::OPTIONS by habit: a board's own field keys exist only
     *        in the list the page assembles — see {@see withFields()}.
     * @return self
     */
    public static function from($raw, array $allowed = self::OPTIONS): self
    {
        if (!is_string($raw)) {
            return new self(self::SECTION);
        }

        $key = trim($raw);

        if (!in_array($key, $allowed, true) || !self::isKey($key)) {
            return new self(self::SECTION);
        }

        return new self($key);
    }

    /**
     * Whether a key is something this class can actually group by.
     *
     * @param string $key
     * @return bool
     */
    public static function isKey(string $key): bool
    {
        return in_array($key, self::KEYS, true) || self::fieldIdOf($key) !== null;
    }

    /**
     * The grouping key for one of a board's own custom fields.
     *
     * ⚠️ TaskSort's, delegated rather than restated. `?sort=field.12` and
     * `?group=field.12` name the same column, and two parsers for one string
     * is how they come to disagree about which one.
     *
     * @param int $fieldId
     * @return string
     */
    public static function fieldKey(int $fieldId): string
    {
        return TaskSort::fieldKey($fieldId);
    }

    /**
     * Which field a key names, or null when it names something else.
     *
     * @param string $key
     * @return int|null
     */
    public static function fieldIdOf(string $key): ?int
    {
        return TaskSort::fieldIdOf($key);
    }

    /**
     * A page's groupings with its board's own fields appended.
     *
     * ⚠️ THIS IS WHAT VALIDATES A FIELD ID, exactly as it is for the order:
     * `?group=field.12` on a board that has no field 12 has to be no grouping
     * at all rather than one heading called "No answer" with every row under
     * it.
     *
     * @param array<int, string> $options
     * @param array<int, int> $fieldIds
     * @return array<int, string>
     */
    public static function withFields(array $options, array $fieldIds): array
    {
        return TaskSort::withFields($options, $fieldIds);
    }

    /**
     * What each of a board's field groupings is called.
     *
     * A field is called what the team typed into their own board;
     * `tasks.group_field.12` is a key no lang file will ever have, and a
     * missing key comes back as the key itself.
     *
     * @param iterable<object> $fields
     * @return array<string, string> [grouping key => the team's own word]
     */
    public static function fieldNames(iterable $fields): array
    {
        return TaskSort::fieldNames($fields);
    }

    /**
     * The icon one grouping is recognised by, custom fields included.
     *
     * @param string $key
     * @return string
     */
    public static function iconFor(string $key): string
    {
        return self::ICONS[$key] ?? self::FIELD_ICON;
    }

    /**
     * Whether the headings are the board's own sections.
     *
     * ⚠️ THE VIEWS ASK THIS BEFORE THEY DRAW ANYTHING ARRANGEABLE — the rename
     * box, the section grip, the per-section "Add task" row, "Add section", and
     * the drag engine itself. Every other grouping is a bucket derived from the
     * rows, and a control that promises to rename or reorder one is a control
     * with nothing behind it.
     *
     * @return bool
     */
    public function isSection(): bool
    {
        return $this->key === self::SECTION;
    }

    /**
     * This grouping as a `?group=` value.
     *
     * The sections carry nothing: `?group=section` and no parameter at all are
     * the same list, and only one of them should be the link people copy.
     *
     * @return string
     */
    public function toParam(): string
    {
        return $this->isSection() ? '' : $this->key;
    }

    /**
     * This grouping as the query parameters that carry it, or nothing.
     *
     * ⚠️ MERGED INTO EVERY SELF-LINK ON THE PAGE — the view switcher, the scope
     * switcher, the filter form's hidden fields, the order picker's own hrefs.
     * A link that dropped it would put the sections back the moment somebody
     * changed view, which reads as the page forgetting what they asked for.
     * Empty for the sections, so an untouched list keeps the clean URL it has
     * always had. The same shape {@see TaskSort::queryExtra()} answers with.
     *
     * @return array<string, string>
     */
    public function queryExtra(): array
    {
        $here = $this->toParam();

        return $here === '' ? [] : ['group' => $here];
    }

    /**
     * The rows by the section they sit in, unsectioned under key 0.
     *
     * ⚠️ ONE RULE, AND IT WAS WRITTEN THREE TIMES — in the space page's own
     * @php block, in MyTasksController, and again in the list partial the day
     * this class arrived. The `?? 0` that maps "no section" onto a key the
     * views then read back as the unsectioned bucket is the part that must not
     * drift: a copy that used `?? null` would key it under '' instead, and the
     * board and the list would disagree about where a task with no section is.
     *
     * ⚠️ NOT A GROUPING, which is why it is a static helper rather than a
     * branch of {@see group()}. The sections are the board's own arrangement
     * and the caller draws them from `task_sections` in their own order,
     * EMPTIES INCLUDED — this only says which tasks fall in each.
     *
     * ⚠️ `link_section_id`, WHICH IS THE BOARD'S ANSWER AND NOT THE TASK'S.
     * A task has no section of its own — it is filed into one ON A BOARD, and
     * the same task is filed differently on the next — so the section arrives
     * as the projection {@see \App\Models\Task::scopeInSpace()} and
     * {@see \App\Models\Task::scopeWithPlaceOn()} add. A row fetched without
     * naming a board has none, and lands in the unsectioned bucket, which is
     * the honest answer: nobody asked which board.
     *
     * ⚠️ A ROW THAT WAS NEVER GIVEN ONE IS AN ERROR, NOT AN ANSWER. `null`
     * means "in no section", which is bucket 0 and a real place a card sits.
     * A row whose query never named a board carries no `link_section_id` at
     * ALL, and treating that as bucket 0 too drew every card on the board under
     * "No section" — no exception, no log line, and a suite that stays green,
     * because the failure is a mis-render rather than a fault. That state was
     * unreachable while this read a column `tasks.*` always selected; it became
     * reachable the day the column moved to the membership, so it is checked.
     *
     * @param iterable<object> $tasks
     * @return array<int, array<int, object>> [section id => tasks], 0 for none.
     * @throws \LogicException When a row carries no place at all.
     */
    public static function bySection(iterable $tasks): array
    {
        $grouped = [];

        foreach ($tasks as $task) {
            if (!self::carriesPlace($task)) {
                throw new \LogicException(
                    'Task ' . ($task->id ?? '?') . ' was fetched without a space: '
                    . 'compose Task::inSpace() or Task::withPlaceOn() before grouping by section.'
                );
            }

            $grouped[(int) ($task->link_section_id ?? 0)][] = $task;
        }

        return $grouped;
    }

    /**
     * Whether a row was fetched with a board named.
     *
     * ⚠️ `array_key_exists`, NOT `isset` OR `??`. Both of those are false for a
     * projection that IS present and null — which is the commonest honest
     * answer here, "on this board, in no section" — so either would turn every
     * unsectioned card into the error this is written to catch.
     *
     * @param object $task
     * @return bool
     */
    private static function carriesPlace(object $task): bool
    {
        if ($task instanceof \Illuminate\Database\Eloquent\Model) {
            return array_key_exists('link_section_id', $task->getAttributes());
        }

        return property_exists($task, 'link_section_id');
    }

    /**
     * The rows, in buckets, in reading order.
     *
     * ⚠️ AN EMPTY BUCKET IS NOT DRAWN. A section is rendered empty because it
     * is a drop target — emptying one would otherwise be a one-way trip — and
     * none of these is: a heading with nothing under it would state only that
     * the concept exists.
     *
     * ⚠️ AND SECTION ANSWERS WITH NOTHING. The caller draws its own sections,
     * from `task_sections` and in their own order, empties included; a shape
     * returned from here would be the same list built twice and the two would
     * drift.
     *
     * @param iterable<object> $tasks Already filtered and already sorted — the
     *        order within a bucket is the order they arrive in.
     * @param Carbon $now The reader's own now. ⚠️ REQUIRED, AND MOVED AHEAD OF
     *        THE TWO OPTIONAL ARRAYS — it used to sit last, behind two
     *        parameters that default to `[]`, and used to default itself to
     *        `Carbon::now()`, the PROCESS clock: "Overdue", "Today" and "Last 7
     *        days" are all questions about whoever is reading the page, and a
     *        caller that forgot this argument still got headings back, cut
     *        against the server's midnight — the shape of bug
     *        dev-docs/2026-09-02-pijuapp-time-zones.md catalogues. A required
     *        parameter cannot simply be appended after two optional ones
     *        either: PHP treats that as every parameter before it being
     *        required too, positionally, which would have broken every caller
     *        that groups by something other than a date. Moving it here keeps
     *        `$fieldValues`/`$fieldTypes` genuinely optional while making the
     *        day impossible to forget. Every caller now either threads the day
     *        it already holds or, for a leaf with no reader in scope, asks
     *        {@see \readerToday()}.
     * @param array<int, array<int, string>> $fieldValues [task id => [field id
     *        => answer]], as {@see TaskFieldService::valuesFor()} returns it.
     *        Only read when the key names a field.
     * @param array<int, string> $fieldTypes [field id => FieldDefinition::TYPE_*],
     *        which is what decides whether "10" is filed before "9".
     * @return array<int, array{key: string, name: string|null, nameKey: string|null, tasks: array<int, object>}>
     *         Exactly one of `name` (read off the data) and `nameKey` (for the
     *         view to translate) is set on every bucket.
     */
    public function group(iterable $tasks, Carbon $now, array $fieldValues = [], array $fieldTypes = []): array
    {
        $fieldId = self::fieldIdOf($this->key);

        if ($fieldId !== null) {
            return self::byField($tasks, $fieldId, $fieldValues, $fieldTypes[$fieldId] ?? FieldDefinition::TYPE_TEXT);
        }

        return match ($this->key) {
            self::DUE => self::byDue($tasks, $now),
            // ⚠️ TWO COLUMNS, ONE METHOD. "Who is it on" and "who raised it" are
            // the same three shapes over two relations, and writing it twice is
            // how a name comes to be folded on one of them and not the other.
            self::ASSIGNEE => self::byPerson($tasks, 'assignee', self::NONE_NAMES[self::ASSIGNEE]),
            self::PRIORITY => self::byPriority($tasks),
            self::CREATOR => self::byPerson($tasks, 'creator', self::NONE_NAMES[self::CREATOR]),
            self::CREATED => self::byStamp($tasks, 'created_at', $now),
            self::MODIFIED => self::byStamp($tasks, 'updated_at', $now),
            self::COMPLETED => self::byStamp($tasks, 'completed_at', $now),
            self::LABEL => self::byLabel($tasks),
            self::SPACE => self::bySpace($tasks),
            default => [],
        };
    }

    /**
     * Priority buckets, strongest first; tasks with no priority last.
     *
     * @param iterable<object> $tasks
     * @return array<int, array{key: string, name: string|null, nameKey: string|null, tasks: array<int, object>}>
     */
    private static function byPriority(iterable $tasks): array
    {
        $buckets = [];

        foreach ($tasks as $task) {
            $raw = $task->priority ?? null;
            $key = is_string($raw) && in_array(strtolower(trim($raw)), self::PRIORITY_ORDER, true)
                ? strtolower(trim($raw))
                : self::NONE;

            $buckets[$key][] = $task;
        }

        return self::inOrder($buckets, self::PRIORITY_ORDER, self::PRIORITY_NAMES);
    }

    /**
     * Deadline buckets, in DueBucket's own reading order.
     *
     * @param iterable<object> $tasks
     * @param Carbon $now The reader's own now — {@see group()}'s own note.
     * @return array<int, array{key: string, name: string|null, nameKey: string|null, tasks: array<int, object>}>
     */
    private static function byDue(iterable $tasks, Carbon $now): array
    {
        $today = self::readerDay($now);
        $buckets = [];

        foreach ($tasks as $task) {
            // ⚠️ `dayOf()`, NOT `stampDayOf()`, and the asymmetry with
            // {@see byStamp()} directly below is the whole point: `due_date` is
            // a `date` column and a calendar date has no zone. {@see dayOf()}
            // says why at length.
            $buckets[DueBucket::for(self::dayOf($task->due_date ?? null), $today)][] = $task;
        }

        return self::inOrder($buckets, DueBucket::ORDER, self::DUE_NAMES);
    }

    /**
     * Today / Yesterday / Last 7 days / Last 30 days / Older, over one of the
     * stamps something already did.
     *
     * ⚠️ NEWEST FIRST, which is the same inversion {@see TaskSort} applies to
     * these three columns: "what changed lately" is what a modification
     * grouping is FOR, and headings running oldest-first would put the answer
     * at the bottom of every page.
     *
     * @param iterable<object> $tasks
     * @param string $property
     * @param Carbon $now The reader's own now — {@see group()}'s own note.
     * @return array<int, array{key: string, name: string|null, nameKey: string|null, tasks: array<int, object>}>
     */
    private static function byStamp(iterable $tasks, string $property, Carbon $now): array
    {
        // ⚠️ THE READER'S ZONE, NOT ONLY THEIR DAY, and this is the one method
        // here that needs it. `created_at`, `updated_at` and `completed_at` are
        // `timestamptz` — an instant, which every reader is entitled to see as
        // whichever of THEIR days it fell on. {@see dayOf()} answered in UTC and
        // nowhere else, so a Rome reader at 01:00 filed a task they created
        // thirty minutes ago (22:30 UTC, the day before) under "Last 7 days".
        $zone = $now->getTimezone();
        $today = self::readerDay($now);
        $buckets = [];

        foreach ($tasks as $task) {
            $buckets[self::pastBucket(self::stampDayOf($task->{$property} ?? null, $zone), $today)][] = $task;
        }

        return self::inOrder($buckets, self::PAST_ORDER, self::PAST_NAMES);
    }

    /**
     * Which backward-looking bucket one day falls in.
     *
     * ⚠️ TODAY AND YESTERDAY COME OUT OF THE SEVEN, not on top of them: "Last 7
     * days" is the rest of the week once those two have their own headings,
     * which is how every inbox anybody comes here from reads.
     *
     * ⚠️ A STAMP IN THE FUTURE IS "TODAY". Clock skew across the app and the
     * database writes one now and then, and a heading called "Older" over a row
     * saved a minute ago would read as the list being broken.
     *
     * @param string|null $day A 'Y-m-d' date, or null — already the READER'S
     *        day, because {@see stampDayOf()} converted the instant first.
     * @param Carbon $today The reader's calendar day as a zone-naive midnight,
     *        from {@see readerDay()}. ⚠️ NOT a `startOfDay()` of a zone-carrying
     *        moment: every comparison below is against a `'!Y-m-d'` parse, and
     *        a reader midnight that is an instant in some other zone made the
     *        YESTERDAY arm unreachable for every non-zero offset.
     * @return string
     */
    private static function pastBucket(?string $day, Carbon $today): string
    {
        if ($day === null) {
            return self::NONE;
        }

        try {
            // '!Y-m-d' zeroes the time: these are days, and comparing a day
            // against a timestamp makes "today" mean "earlier today" for half
            // of them. The same rule DueBucket states.
            $at = Carbon::createFromFormat('!Y-m-d', $day);
        } catch (\Throwable $e) {
            return self::NONE;
        }

        // Round-tripped, because Carbon ROLLS OVER rather than refusing:
        // '2026-13-45' parses happily into February 2027.
        if ($at === false || $at->format('Y-m-d') !== $day) {
            return self::NONE;
        }

        if ($at->gte($today)) {
            return self::TODAY;
        }

        if ($at->equalTo($today->copy()->subDay())) {
            return self::YESTERDAY;
        }

        if ($at->gte($today->copy()->subDays(6))) {
            return self::WEEK;
        }

        return $at->gte($today->copy()->subDays(29)) ? self::MONTH : self::OLDER;
    }

    /**
     * By a person on one of the task's columns, A→Z; nobody last.
     *
     * `full_name` first and the login handle second — the same rule
     * {@see TaskSort} follows, so a row whose full name was never filled in is
     * filed under its handle rather than under "nobody".
     *
     * @param iterable<object> $tasks
     * @param string $relation
     * @param string $noneKey The translation key the nameless bucket carries.
     * @return array<int, array{key: string, name: string|null, nameKey: string|null, tasks: array<int, object>}>
     */
    private static function byPerson(iterable $tasks, string $relation, string $noneKey): array
    {
        $named = [];

        foreach ($tasks as $task) {
            $person = $task->{$relation} ?? null;
            $name = trim((string) ($person->full_name ?? ''));

            if ($name === '') {
                $name = trim((string) ($person->username ?? ''));
            }

            $named[] = [$task, $name === '' ? null : $name];
        }

        return self::byName($named, $noneKey);
    }

    /**
     * By the board a task sits on, A→Z.
     *
     * ⚠️ NULL WHEN THE RELATION WAS NOT LOADED, not "". A page that forgot to
     * eager-load `space` then draws one honest "No board" heading rather than
     * claiming every board is called the empty string — the same distinction
     * {@see TaskSort} makes for the order.
     *
     * @param iterable<object> $tasks
     * @return array<int, array{key: string, name: string|null, nameKey: string|null, tasks: array<int, object>}>
     */
    private static function bySpace(iterable $tasks): array
    {
        $named = [];

        foreach ($tasks as $task) {
            $name = trim((string) (($task->space ?? null)?->name ?? ''));
            $named[] = [$task, $name === '' ? null : $name];
        }

        return self::byName($named, self::NONE_NAMES[self::SPACE]);
    }

    /**
     * By the alphabetically first label a task carries; unlabelled last.
     *
     * @param iterable<object> $tasks
     * @return array<int, array{key: string, name: string|null, nameKey: string|null, tasks: array<int, object>}>
     */
    private static function byLabel(iterable $tasks): array
    {
        $named = [];

        foreach ($tasks as $task) {
            $names = [];

            foreach ($task->labels ?? [] as $label) {
                $name = trim((string) ($label->name ?? ''));

                if ($name !== '') {
                    $names[] = $name;
                }
            }

            // Folded for the comparison and kept as typed for the heading: a
            // label called "Urgent" and one called "urgent" are two labels, and
            // the heading has to say which one this is.
            usort($names, static fn (string $a, string $b): int
                => strcmp(mb_strtolower($a), mb_strtolower($b)));

            $named[] = [$task, $names[0] ?? null];
        }

        return self::byName($named, self::NONE_NAMES[self::LABEL]);
    }

    /**
     * By one of a board's own fields; no answer last.
     *
     * ⚠️ THE TYPE DECIDES THE ORDER, and getting it wrong is invisible until
     * somebody has ten of something: `task_field_values.value` is TEXT for
     * every type, so a number field grouped as a string files "10" before "9".
     * The same trap {@see TaskSort} documents against itself.
     *
     * ⚠️ AND A CHECKBOX IS NAMED, NOT PRINTED. Its stored form is '1' or '0',
     * and two headings called "1" and "0" say nothing to anybody — so it is the
     * one type whose buckets carry a translation key instead of the answer.
     *
     * @param iterable<object> $tasks
     * @param int $fieldId
     * @param array<int, array<int, string>> $values
     * @param string $type
     * @return array<int, array{key: string, name: string|null, nameKey: string|null, tasks: array<int, object>}>
     */
    private static function byField(iterable $tasks, int $fieldId, array $values, string $type): array
    {
        // ⚠️ TWO ARRAYS, NOT ONE WITH A SENTINEL IN IT. While the unanswered
        // shared this keyspace under the word "none", a field answered "none"
        // landed in their bucket and was drawn as "No answer" — see the note on
        // {@see NONE}. Nothing here can collide now: an answer is a non-empty
        // string and the unanswered have no key at all.
        $buckets = [];
        $answers = [];
        $unanswered = [];

        foreach ($tasks as $task) {
            $answer = $values[(int) ($task->id ?? 0)][$fieldId] ?? null;

            // ⚠️ AN EMPTY STRING IS NOT AN ANSWER. TaskFieldService writes ''
            // where a reader clears a field rather than deleting the row, and
            // every other reader of that table treats it as absent.
            if ($answer === null || $answer === '') {
                $unanswered[] = $task;

                continue;
            }

            $key = (string) $answer;

            $buckets[$key][] = $task;
            $answers[$key] = $key;
        }

        // ⚠️ strval, because array_keys() HANDS BACK INTEGERS. PHP stores
        // '10' as the int key 10, so a number field's keys came out of here as
        // ints against comparators and a return shape that both say string —
        // silent today only because this file is not under strict_types.
        $keys = array_map('strval', array_keys($buckets));

        usort($keys, static function (string $a, string $b) use ($type): int {
            if ($type === FieldDefinition::TYPE_NUMBER) {
                return (float) $a <=> (float) $b;
            }

            if ($type === FieldDefinition::TYPE_CHECKBOX) {
                // Checked first: "is it done" is what a checkbox column is read
                // for, and it is the direction the order picker gives it too.
                return ((int) $b) <=> ((int) $a);
            }

            return strcmp(mb_strtolower($a), mb_strtolower($b));
        });

        $checkbox = [
            '1' => 'app.field_yes',
            '0' => 'app.field_no',
        ];

        $isCheckbox = $type === FieldDefinition::TYPE_CHECKBOX;
        $ordered = [];

        foreach ($keys as $key) {
            $ordered[] = [
                'key' => $key,
                'name' => $isCheckbox ? null : $answers[$key],
                'nameKey' => $isCheckbox ? ($checkbox[$key] ?? 'app.field_no') : null,
                'tasks' => $buckets[$key],
            ];
        }

        // ⚠️ APPENDED, which is what puts it last — the sort above never sees
        // it, so no comparator has to remember to special-case it.
        if ($unanswered !== []) {
            $ordered[] = [
                'key' => self::NONE,
                'name' => null,
                'nameKey' => 'app.field_no_answer',
                'tasks' => $unanswered,
            ];
        }

        return $ordered;
    }

    /**
     * Buckets named off the data, A→Z, with the nameless one last.
     *
     * ⚠️ CASE-INSENSITIVE ON THE COMPARISON AND CASE-PRESERVING ON THE HEADING.
     * `sort()` over raw names files every capital before every lower-case
     * letter, which puts "Zebra" above "apple" and reads as no order at all.
     *
     * @param array<int, array{0: object, 1: string|null}> $named
     * @param string $noneKey The translation key the nameless bucket carries.
     * @return array<int, array{key: string, name: string|null, nameKey: string|null, tasks: array<int, object>}>
     */
    private static function byName(array $named, string $noneKey): array
    {
        // ⚠️ TWO ARRAYS, for the reason {@see NONE} gives: a label called
        // "None" folds to exactly the sentinel this used to share a keyspace
        // with, and was drawn under "No label" among the tasks carrying no
        // label at all. The nameless have no key here.
        $buckets = [];
        $labels = [];
        $nameless = [];

        foreach ($named as [$task, $name]) {
            if ($name === null) {
                $nameless[] = $task;

                continue;
            }

            // Keyed by the FOLDED name so two spellings of one word are one
            // heading, and labelled with the first spelling seen.
            $key = mb_strtolower($name);

            $buckets[$key][] = $task;
            $labels[$key] = $labels[$key] ?? $name;
        }

        // strval for the reason {@see byField()} gives: a label or a board
        // called "2026" is an INTEGER key by the time array_keys() answers.
        $keys = array_map('strval', array_keys($buckets));

        usort($keys, static fn (string $a, string $b): int => strcmp($a, $b));

        $ordered = [];

        foreach ($keys as $key) {
            $ordered[] = [
                'key' => $key,
                'name' => $labels[$key],
                'nameKey' => null,
                'tasks' => $buckets[$key],
            ];
        }

        // Appended, which is what puts it last without a comparator having to
        // remember it.
        if ($nameless !== []) {
            $ordered[] = [
                'key' => self::NONE,
                'name' => null,
                'nameKey' => $noneKey,
                'tasks' => $nameless,
            ];
        }

        return $ordered;
    }

    /**
     * A fixed vocabulary of buckets, in its own reading order, empties dropped.
     *
     * @param array<string, array<int, object>> $buckets
     * @param array<int, string> $order
     * @param array<string, string> $names
     * @return array<int, array{key: string, name: string|null, nameKey: string|null, tasks: array<int, object>}>
     */
    private static function inOrder(array $buckets, array $order, array $names): array
    {
        $ordered = [];

        foreach ($order as $key) {
            if (empty($buckets[$key])) {
                continue;
            }

            // ⚠️ THE KEY ITSELF WHERE THERE IS NO WORD FOR IT, not a plausible
            // one. These two vocabularies are hand-maintained in pairs — the
            // ORDER beside the NAMES — and falling back to 'app.group_older'
            // meant a bucket added to one and not the other rendered as
            // "Older", which is a heading a deadline grouping does not even
            // have. A raw key on screen is ugly and gets fixed; a wrong word
            // that reads correctly does not.
            $ordered[] = isset($names[$key])
                ? ['key' => $key, 'name' => null, 'nameKey' => $names[$key], 'tasks' => $buckets[$key]]
                : ['key' => $key, 'name' => $key, 'nameKey' => null, 'tasks' => $buckets[$key]];
        }

        return $ordered;
    }

    /**
     * The reader's own day, as the same kind of thing a `'!Y-m-d'` parse makes.
     *
     * ⚠️ THE BOUNDARY OF THE PURE HALF. {@see pastBucket()} and
     * {@see DueBucket::for()} both compare against a date built by
     * `createFromFormat('!Y-m-d', …)` — a zone-NAIVE midnight in the process
     * zone. That was only correct while `$now` was UTC-naive too; once callers
     * began threading a real `HostClock` midnight, `$now->startOfDay()` was an
     * instant in the reader's zone and the comparison was an OFFSET rather than
     * a day. So the reader's moment is reduced to a bare calendar date and put
     * back through the same parse: both ends in one zone, pure day arithmetic,
     * and still the READER's day, because which day they are on is the only
     * thing taken from it.
     *
     * {@see DueLabel::readerDay()} holds the same three lines: these classes are
     * pure by contract and none may depend on the others to share them.
     *
     * @param Carbon $now Any zone, any hour.
     * @return Carbon Midnight on the reader's calendar day, in the process zone.
     */
    private static function readerDay(Carbon $now): Carbon
    {
        return Carbon::createFromFormat('!Y-m-d', $now->format('Y-m-d'));
    }

    /**
     * One of a task's CALENDAR DATES as a 'Y-m-d' string, or null.
     *
     * Accepts a Carbon, a DateTime or a raw string, for the same reason
     * {@see TaskSort} does: this class is unit-tested with plain objects, and a
     * cast that has not been declared yet hands back a string.
     *
     * ⚠️ NO ZONE IS APPLIED, AND THAT IS THE POINT — this is for `due_date` and
     * `start_date`, which are `date` columns. A calendar date has no zone: a
     * task due on the 3rd is due on the 3rd everywhere, and converting it into
     * the reader's zone would move it to the 2nd for everybody west of them.
     * The rule is the COLUMN, never the call site — `timestamptz` yes, `date`
     * NEVER (dev-docs/2026-09-02-pijuapp-time-zones.md).
     *
     * ⚠️ SO IT IS HALF A PAIR, and the halves are not interchangeable.
     * {@see stampDayOf()} is the other, for the three `timestamptz` stamps, and
     * it converts because for those the reader's zone is the whole question.
     * Using this one on a stamp is what filed a Rome reader's thirty-minute-old
     * task under "Last 7 days"; using the other on `due_date` would be worse.
     *
     * @param mixed $value
     * @return string|null
     */
    private static function dayOf($value): ?string
    {
        if ($value instanceof DateTimeInterface) {
            return $value->format('Y-m-d');
        }

        return is_string($value) && trim($value) !== '' ? substr(trim($value), 0, 10) : null;
    }

    /**
     * One of a task's STAMPS as the 'Y-m-d' the reader would call it, or null.
     *
     * ⚠️ THE ZONE IS APPLIED, AND THAT IS THE POINT — {@see dayOf()}'s other
     * half. `created_at`, `updated_at` and `completed_at` are `timestamptz`:
     * one instant, and which of a person's days it fell on is a question about
     * that person. Reading `format('Y-m-d')` off the stored value answers in
     * UTC for everybody, which is nobody's day but a UTC reader's.
     *
     * A naive string is read in the process zone, which is where Eloquent and
     * the `pgsql` connection both put a `timestamptz` (`app.timezone` is UTC and
     * must stay UTC). An offset in the string is honoured, so the driver
     * handing back `…+00` rather than a cast Carbon changes nothing.
     *
     * @param mixed $value
     * @param DateTimeZone $zone The reader's own zone.
     * @return string|null
     */
    private static function stampDayOf($value, DateTimeZone $zone): ?string
    {
        if ($value instanceof DateTimeInterface) {
            return Carbon::instance($value)->setTimezone($zone)->format('Y-m-d');
        }

        if (!is_string($value) || trim($value) === '') {
            return null;
        }

        $text = trim($value);

        // ⚠️ A VALUE WITH NO TIME ON IT IS NOT AN INSTANT, so there is nothing
        // to convert and converting it anyway would be the forbidden direction
        // in miniature: `Carbon::parse('2026-08-16')` is midnight in the
        // process zone, and pushing that into a western reader's would report
        // the 15th. A `timestamptz` never arrives in this shape — this is the
        // plain-object shape the unit tests use — and answering it as the
        // calendar day it plainly is keeps them saying the same thing wherever
        // the suite runs.
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $text) === 1) {
            return $text;
        }

        try {
            return Carbon::parse($text)->setTimezone($zone)->format('Y-m-d');
        } catch (\Throwable $e) {
            // ⚠️ A STAMP NOBODY CAN READ IS NO STAMP, and it lands in the same
            // bucket it always did. `dayOf()` let '2026-13-45 00:00:00' through
            // as a string and {@see pastBucket()}'s round-trip caught it there;
            // `Carbon::parse()` throws on it instead, so the answer has to be
            // made here — null, which pastBucket() files under NONE exactly as
            // the round-trip did.
            return null;
        }
    }
}
