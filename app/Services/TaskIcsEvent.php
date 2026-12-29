<?php

namespace App\Services;

use App\Models\Task;
use DateTimeImmutable;
use DateTimeZone;
use Throwable;

/**
 * One task, as the thing a calendar draws.
 *
 * ⚠️ A VEVENT, NOT A VTODO, and that is the whole reason this feature works.
 * RFC 5545 has a component for exactly this — VTODO carries DUE, PERCENT-COMPLETE
 * and COMPLETED, and says what a task is far better than an appointment can.
 * Google Calendar ignores it completely; Outlook ignores it in a subscribed
 * calendar. A feed of VTODOs subscribes cleanly and then draws an empty
 * calendar, which reads as the feature being broken. So the work is placed on
 * the day it is due, as an event, in the one component every client renders.
 *
 * ⚠️ PURE, AND OVER SCALARS RATHER THAN MODELS. The date arithmetic here is the
 * part that goes wrong — a wall clock read in the wrong zone moves a deadline by
 * two hours, an inclusive end draws a one-day event as two — and it is tested
 * without booting a container or touching a row.
 *
 * The three shapes a task can take, and why:
 *
 *   | Task | Drawn as |
 *   |---|---|
 *   | `start_date` < `due_date` | an all-day event across every day it runs |
 *   | `due_time` set | a timed event at that hour, `duration_minutes` long |
 *   | neither | a single all-day event on the due date |
 *
 * The first case wins over the second on purpose: it is what the product's own
 * calendar does ({@see CalendarSpans} draws a bar only when `start < due`), and
 * a fortnight of work shown as one hour on the last day is the failure that
 * class exists to prevent. The hour is not lost — it is said in the description.
 *
 * @package App\Services
 */
final class TaskIcsEvent
{
    /**
     * The instant SEQUENCE counts from.
     *
     * ⚠️ A FIXED EPOCH, NOT `time()`. The number has to mean the same thing on
     * every fetch — a sequence derived from "how long ago" would fall as the
     * revision aged, and a FALLING sequence is exactly what tells a client to
     * ignore the revision.
     */
    private const SEQUENCE_EPOCH = '2020-01-01 00:00:00';

    /**
     * RFC 5545 §3.8.1.9 priority, per task priority.
     *
     * 1 is the most urgent there is and 9 the least; 5 is normal, and a normal
     * task emits no PRIORITY at all — see {@see priorityOf()}.
     *
     * @var array<string, int>
     */
    private const PRIORITY = [
        Task::PRIORITY_URGENT => 1,
        Task::PRIORITY_HIGH => 3,
        Task::PRIORITY_MEDIUM => 5,
        Task::PRIORITY_LOW => 7,
    ];

    /**
     * What a finished task's name starts with.
     *
     * ⚠️ NOT `STATUS:CANCELLED`, which is the obvious move and the wrong one:
     * clients draw a cancelled event struck through, and several hide it
     * outright — so "show me what I finished last week", the only reason to
     * turn completed tasks on at all, would produce a calendar that looks empty.
     */
    public const DONE_PREFIX = '✓ ';

    /**
     * Turn one task row into the event shape {@see TaskIcsCalendar} renders.
     *
     * @param array<string, mixed> $task Keys: id, title, description, start_date,
     *        due_date, due_time, duration_minutes, reminder_offsets_minutes,
     *        reminder_ats, priority, completed_at, space_name, labels (string[]), updated_at,
     *        created_at. Everything but `id` is optional.
     * @param string $timezone The zone the stored wall clocks are read in.
     * @param string|null $url Absolute link to the task, or null.
     * @param DateTimeImmutable|null $fallbackStamp Used for DTSTAMP when the row
     *        carries no timestamps. Defaults to now.
     * @return array<string, mixed>|null Null when the task has no date at all —
     *         there is nowhere on a calendar to put it.
     */
    public static function from(
        array $task,
        string $timezone,
        ?string $url = null,
        ?DateTimeImmutable $fallbackStamp = null
    ): ?array {
        $zone = self::zone($timezone);
        $id = (int) ($task['id'] ?? 0);

        if ($id <= 0) {
            return null;
        }

        $due = self::date($task['due_date'] ?? null, $zone);
        $start = self::date($task['start_date'] ?? null, $zone);

        // ⚠️ A START WITH NO DUE IS STILL A DATE. The product lets one be set
        // without the other, and "I begin this on Monday" belongs on a calendar
        // just as much as "this is due on Friday".
        $anchor = $due ?? $start;

        if ($anchor === null) {
            return null;
        }

        $time = CalendarChip::clockTime($task['due_time'] ?? null);
        // A start AFTER the due date is not a span, it is bad data; drawing it
        // would produce an event that ends before it begins, which some clients
        // refuse to import at all — and refuse the whole calendar with it.
        $span = $due !== null && $start !== null && $start < $due;

        $done = !empty($task['completed_at']);
        $title = trim((string) ($task['title'] ?? ''));
        $summary = ($done ? self::DONE_PREFIX : '') . ($title !== '' ? $title : '#' . $id);

        $stamp = self::instant($task['updated_at'] ?? null, $zone)
            ?? self::instant($task['created_at'] ?? null, $zone)
            ?? $fallbackStamp
            ?? new DateTimeImmutable('now', new DateTimeZone('UTC'));

        $event = [
            // ⚠️ THE TASK ID AND NOTHING ELSE. A UID is a client's identity for
            // an event across refreshes: derive it from the dates and every
            // reschedule becomes a delete plus an insert, which is how a
            // calendar loses the alarm somebody set on it by hand.
            'uid' => 'task-' . $id,
            'summary' => $summary,
            'description' => self::description($task, $time, $span, $url),
            'url' => $url,
            'categories' => self::categories($task),
            'priority' => self::priorityOf($task['priority'] ?? null),
            'stamp' => $stamp,
            // ⚠️ WITHOUT THIS, A RESCHEDULE NEVER MOVES IN SOME CLIENTS. A UID
            // that already exists is a REVISION, and Outlook and several CalDAV
            // bridges decide whether to take one by SEQUENCE alone — an absent
            // property reads as 0, so every fetch after the first looks like the
            // same revision and the event stays on the day it was first drawn.
            // LAST-MODIFIED is not consulted for that decision.
            'sequence' => self::sequenceOf($stamp),
            // Exact-time reminders: an instant needs no hour on the event, so
            // unlike `alarmMinutes` it rides on an all-day event too.
            'alarmAt' => self::alarmAtList($task),
            'created' => self::instant($task['created_at'] ?? null, $zone),
            'done' => $done,
        ];

        if ($span || $time === null) {
            $from = $span ? $start : $anchor;

            return $event + [
                'allDay' => true,
                'start' => $from,
                // DTEND is EXCLUSIVE for a DATE value (RFC 5545 §3.8.2.2): a
                // one-day event ends the NEXT day. An inclusive end here draws
                // every task one day short, and a single-day task not at all.
                'end' => ($span ? $due : $anchor)->modify('+1 day'),
                'alarmMinutes' => null,
            ];
        }

        [$hours, $minutes] = array_map('intval', explode(':', $time));
        $from = $anchor->setTime($hours, $minutes);

        return $event + [
            'allDay' => false,
            'start' => $from,
            // ⚠️ THE AGENDA'S OWN CLAMP, called rather than restated: a floor so the
            // block is real, a ceiling at midnight so it does not spill into a day
            // the task was never on. A task drawn as an hour in the day view and as
            // fifteen minutes in somebody's phone calendar is one task with two
            // lengths, and nothing on either screen would explain it.
            'end' => $from->modify(
                '+' . DayAgenda::lengthOf($task['duration_minutes'] ?? null, $hours * 60 + $minutes) . ' minutes'
            ),
            // ⚠️ TIMED EVENTS ONLY. An alarm on an all-day event fires at
            // midnight in most clients — "30 minutes before" a day that has no
            // hour is a question with no answer — and a phone buzzing at
            // 23:30 for tomorrow's paperwork is how somebody unsubscribes.
            'alarmMinutes' => self::alarmMinutesList($task),
        ];
    }

    /**
     * One time block, as the thing a calendar draws.
     *
     * ⚠️ THE MOST VEVENT-SHAPED THING THIS PRODUCT HOLDS, which is why the
     * design doc named the ICS toggle first among its later waves. Everything
     * above has to TALK a task into an event — a due date becomes an all-day
     * entry, a due time plus an estimate becomes a timed one, a span wins over
     * the hour. A block already IS a date, a start and a length, and none of
     * that arithmetic applies: there is no all-day branch here at all, because
     * `task_time_blocks.duration_minutes` is NOT NULL by the schema's own
     * decision ("a block with no length is not a block").
     *
     * ⚠️ AND IT GOES OUT OPAQUE, where every task goes out TRANSPARENT. That
     * is the one place this method deliberately disagrees with the file it
     * lives in, and the reason is the whole feature: a task due on Thursday is
     * not an appointment and must not book out Thursday for everybody checking
     * this reader's availability — while an hour somebody has SET ASIDE is
     * exactly the hour a colleague's find-a-time must not book over. Two
     * different sentences about the same day, and free/busy is where the
     * difference shows. The escape is the feed's own switch.
     *
     * ⚠️ NO VALARM. A block carries no reminder column and inventing one would
     * be this product putting a buzz on somebody's phone for a decision they
     * made about their own morning. The task's own deadline alarm, in the same
     * feed, is untouched.
     *
     * ⚠️ THE TITLE ARRIVES RESOLVED. This class is pure and reads no rows, so
     * "the task's live title", "a bare block's own words" and the redacted line
     * for a task the owner has lost sight of are one string by the time they
     * get here — {@see TimeBlockReader::chips()} makes the same three-way
     * decision for the screen, through the same `visibleTo()` batch.
     *
     * @param array<string, mixed> $block Keys: id, title, block_date
     *        (`Y-m-d`), start_time (`H:i` or `H:i:s`), duration_minutes,
     *        completed_at, url (absolute link to the task, or null), category
     *        (one word for CATEGORIES, or null), updated_at, created_at.
     *        Everything but `id` is optional.
     * @param string $timezone The zone the stored wall clocks are read in.
     * @param DateTimeImmutable|null $fallbackStamp DTSTAMP when the row carries
     *        no timestamps. Defaults to now.
     * @return array<string, mixed>|null Null when the row is not a block that
     *         can be placed: no id, no date, no clock face, no length.
     */
    public static function fromTimeBlock(
        array $block,
        string $timezone,
        ?DateTimeImmutable $fallbackStamp = null
    ): ?array {
        $zone = self::zone($timezone);
        $id = (int) ($block['id'] ?? 0);

        if ($id <= 0) {
            return null;
        }

        $day = self::date($block['block_date'] ?? null, $zone);

        // ⚠️ `H:i` OFF WHATEVER ARRIVED, through the agenda's own reader. The
        // column stores `H:i:s`, a raw `DB::table()` read hands back the text
        // and MySQL's TIME normalisation can differ from SQLite's — and
        // `clockTime()` is already the product's one answer to "is this a clock
        // face", the same one DayAgenda::minutesOf() is built on.
        $time = CalendarChip::clockTime($block['start_time'] ?? null);

        if ($day === null || $time === null) {
            return null;
        }

        [$hours, $minutes] = array_map('intval', explode(':', $time));
        $start = $hours * 60 + $minutes;

        // ⚠️ THE AGENDA'S CLAMP, CALLED RATHER THAN RESTATED, exactly as the
        // timed-task branch above calls it: a block drawn as one length on the
        // clock and another in somebody's phone is one block with two lengths
        // and nothing on either screen to explain it. The service refuses a
        // block that would cross midnight, so this only ever bites on a row
        // written before that rule or edited around it.
        $length = DayAgenda::lengthOf($block['duration_minutes'] ?? null, $start);

        $done = !empty($block['completed_at']);
        $title = trim((string) ($block['title'] ?? ''));
        $summary = ($done ? self::DONE_PREFIX : '') . ($title !== '' ? $title : '#' . $id);

        $stamp = self::instant($block['updated_at'] ?? null, $zone)
            ?? self::instant($block['created_at'] ?? null, $zone)
            ?? $fallbackStamp
            ?? new DateTimeImmutable('now', new DateTimeZone('UTC'));

        $url = $block['url'] ?? null;
        $url = is_string($url) && $url !== '' ? $url : null;

        $category = trim((string) ($block['category'] ?? ''));

        $from = $day->setTime($hours, $minutes);

        return [
            // ⚠️ `block-<id>`, IN THE FEED'S EXISTING UID IDIOM AND IN ITS OWN
            // NAMESPACE. `task-7` and `block-7` are two different events in one
            // calendar; deriving a block's identity from its task's would make
            // the two collide the moment a reader plans an hour for task 7.
            // And it is the id alone, for the reason `task-<id>` is: a UID
            // built from the dates turns every move into a delete plus an
            // insert, which is how a client loses an alarm somebody set by hand.
            'uid' => 'block-' . $id,
            'summary' => $summary,
            // ⚠️ THE LINK AND NOTHING ELSE. A block stores no words of its own
            // beyond its title (which is already the SUMMARY), so a description
            // assembled from anything here would be this product repeating
            // itself into a field several clients show in full.
            'description' => $url ?? '',
            'url' => $url,
            'categories' => $category === '' ? [] : [$category],
            // A plan has no rank. `PRIORITY` on every block would flag the
            // reader's whole week as special in the clients that badge it.
            'priority' => null,
            'stamp' => $stamp,
            'sequence' => self::sequenceOf($stamp),
            'created' => self::instant($block['created_at'] ?? null, $zone),
            'done' => $done,
            'allDay' => false,
            'start' => $from,
            'end' => $from->modify('+' . $length . ' minutes'),
            'alarmMinutes' => null,
            // See the docblock: the one property where a block and a task
            // deliberately part company.
            'transparent' => false,
        ];
    }

    /**
     * A revision number for a task, from when it was last written.
     *
     * ⚠️ MINUTES, NOT SECONDS. `SEQUENCE` is an INTEGER, and clients that store
     * it in a signed 32-bit column overflow on a seconds-since-1970 value in
     * 2038; minutes since 2020 stays under three million for the next century.
     * It only has to RISE, never to mean anything.
     *
     * ⚠️ AND IT NEVER GOES BELOW NOUGHT. A row stamped before the epoch below —
     * a clock skew, an imported task — would otherwise produce a negative
     * sequence, which is not a valid INTEGER value for the property.
     *
     * @param DateTimeImmutable $stamp When the task was last written.
     * @return int
     */
    public static function sequenceOf(DateTimeImmutable $stamp): int
    {
        $epoch = new DateTimeImmutable(self::SEQUENCE_EPOCH, new DateTimeZone('UTC'));

        return max(0, intdiv($stamp->getTimestamp() - $epoch->getTimestamp(), 60));
    }

    /**
     * The RFC priority for a task priority, or null for the normal one.
     *
     * ⚠️ MEDIUM EMITS NOTHING. `PRIORITY:5` is the default an absent property
     * already means, and some clients draw a badge for any explicit priority —
     * so stating it would flag every ordinary task as special.
     *
     * @param mixed $priority
     * @return int|null
     */
    public static function priorityOf($priority): ?int
    {
        if (!is_string($priority) || $priority === Task::PRIORITY_MEDIUM) {
            return null;
        }

        return self::PRIORITY[$priority] ?? null;
    }

    /**
     * Minutes before the start an alarm fires, or null for no alarm.
     *
     * ⚠️ NEGATIVE OFFSETS ARE DROPPED, not flipped. The column means "before",
     * and a row that somehow holds a negative would produce an alarm AFTER the
     * deadline — a reminder that cannot remind.
     *
     * @param mixed $raw
     * @return int|null
     */
    public static function alarmMinutes($raw): ?int
    {
        if (!is_numeric($raw)) {
            return null;
        }

        $minutes = (int) $raw;

        return $minutes >= 0 ? $minutes : null;
    }

    /**
     * Every offset-based reminder VALARM should fire for this feed's
     * subscriber, on this task — R1 of
     * dev-docs/2026-09-25-multiple-task-reminders.md: the feed is per user,
     * so it emits one VALARM per row of THAT user's `task_reminders`, not the
     * legacy single column.
     *
     * ⚠️ `AT` REMINDERS ARE NOT IN THIS LIST: an exact instant is not
     * "minutes before the start" — see {@see alarmAtList()}.
     *
     * @param array<string, mixed> $task Carries `reminder_offsets_minutes`
     *        (int[], the subscriber's own offset rows); absent means none.
     * @return array<int, int>
     */
    public static function alarmMinutesList(array $task): array
    {
        return array_values(array_filter(
            array_map(static fn ($m) => self::alarmMinutes($m), (array) ($task['reminder_offsets_minutes'] ?? [])),
            static fn (?int $m): bool => $m !== null
        ));
    }

    /**
     * The subscriber's exact-time reminders on this task, as UTC instants —
     * written as an absolute `TRIGGER;VALUE=DATE-TIME`.
     *
     * @param array<string, mixed> $task Carries `reminder_ats` (ISO-8601
     *        strings, the subscriber's own `at` rows) when resolved.
     * @return array<int, DateTimeImmutable>
     */
    public static function alarmAtList(array $task): array
    {
        $utc = new DateTimeZone('UTC');
        $out = [];

        foreach ((array) ($task['reminder_ats'] ?? []) as $raw) {
            $at = self::instant($raw, $utc);

            if ($at !== null) {
                $out[] = $at->setTimezone($utc);
            }
        }

        return $out;
    }

    /**
     * What the event body says: the task's own text, then the facts the shape
     * could not carry.
     *
     * @param array<string, mixed> $task
     * @param string|null $time Normalised HH:MM, or null.
     * @param bool $span Whether this task is drawn as a multi-day bar.
     * @param string|null $url
     * @return string
     */
    private static function description(array $task, ?string $time, bool $span, ?string $url): string
    {
        $parts = [];

        $body = trim((string) ($task['description'] ?? ''));
        if ($body !== '') {
            $parts[] = $body;
        }

        // ⚠️ THE HOUR A SPAN COULD NOT SHOW. An all-day bar has no clock, so a
        // fortnight of work due at 15:00 on the last day would lose the only
        // detail that says when to stop — and the reader has no way to know it
        // was ever set.
        if ($span && $time !== null) {
            $parts[] = self::line('app.ics_due_at', ['time' => $time], 'Due at :time');
        }

        $space = trim((string) ($task['space_name'] ?? ''));
        if ($space !== '') {
            $parts[] = self::line('app.ics_space', ['name' => $space], 'Space: :name');
        }

        if ($url !== null && $url !== '') {
            $parts[] = $url;
        }

        return implode("\n\n", $parts);
    }

    /**
     * One translated line, and the same line when there is no translator.
     *
     * ⚠️ THE FALLBACK IS NOT DEFENSIVE PADDING. This class is deliberately pure
     * so its date arithmetic can be tested under the plain PHPUnit harness,
     * which boots no container — `__()` resolves out of the container and
     * throws there. A description that cannot be built would take the whole
     * event down with it, over a line of prose.
     *
     * @param string $key
     * @param array<string, string> $params
     * @param string $fallback English, with the same `:name` placeholders.
     * @return string
     */
    private static function line(string $key, array $params, string $fallback): string
    {
        try {
            $translated = __($key, $params);

            // A missing key returns the key itself, which is truthy — the trap
            // dev-docs/translations.md names. Compare, do not coalesce.
            if (is_string($translated) && $translated !== $key) {
                return $translated;
            }
        } catch (Throwable) {
            // No container: fall through to the English below.
        }

        $replace = [];
        foreach ($params as $name => $value) {
            $replace[':' . $name] = $value;
        }

        return strtr($fallback, $replace);
    }

    /**
     * CATEGORIES: the task's labels, and the space it came out of.
     *
     * ⚠️ THE SPACE IS ONE OF THEM. Several clients colour by category, and
     * "which board is this from" is the first question a merged feed raises.
     *
     * @param array<string, mixed> $task
     * @return string[]
     */
    private static function categories(array $task): array
    {
        $out = [];

        $space = trim((string) ($task['space_name'] ?? ''));
        if ($space !== '') {
            $out[] = $space;
        }

        foreach ((array) ($task['labels'] ?? []) as $label) {
            $name = trim((string) $label);
            if ($name !== '') {
                $out[] = $name;
            }
        }

        return array_values(array_unique($out));
    }

    /**
     * A stored date at midnight in the reader's zone, or null.
     *
     * ⚠️ ROUND-TRIPPED, NOT PATTERN-MATCHED. PHP accepts 2026-02-30 and hands
     * back 2 March; the product's calendar parses every date this way for the
     * same reason.
     *
     * @param mixed $raw
     * @param DateTimeZone $zone
     * @return DateTimeImmutable|null
     */
    private static function date($raw, DateTimeZone $zone): ?DateTimeImmutable
    {
        $value = self::stringify($raw);

        if ($value === null) {
            return null;
        }

        // A datetime cast reaches here as 'Y-m-d H:i:s'; only the date half is
        // a date.
        $value = substr($value, 0, 10);

        try {
            $parsed = new DateTimeImmutable($value, $zone);
        } catch (Throwable) {
            return null;
        }

        return $parsed->format('Y-m-d') === $value ? $parsed->setTime(0, 0) : null;
    }

    /**
     * A stored timestamp as an instant, or null.
     *
     * @param mixed $raw
     * @param DateTimeZone $zone
     * @return DateTimeImmutable|null
     */
    private static function instant($raw, DateTimeZone $zone): ?DateTimeImmutable
    {
        $value = self::stringify($raw);

        if ($value === null) {
            return null;
        }

        try {
            return new DateTimeImmutable($value, $zone);
        } catch (Throwable) {
            return null;
        }
    }

    /**
     * A value as a non-empty string, whatever shape it arrived in.
     *
     * Carbon casts, raw strings from a `DB::table()` read and DateTimeInterface
     * all reach this service; each is one `__toString()` or `format()` away from
     * the same text, and the alternative is three parsers.
     *
     * @param mixed $raw
     * @return string|null
     */
    private static function stringify($raw): ?string
    {
        if ($raw instanceof \DateTimeInterface) {
            return $raw->format('Y-m-d H:i:s');
        }

        if (is_object($raw) && method_exists($raw, '__toString')) {
            $raw = (string) $raw;
        }

        if (!is_string($raw)) {
            return null;
        }

        $value = trim($raw);

        return $value === '' ? null : $value;
    }

    /**
     * The reader's zone, falling back to the application's when it is not one.
     *
     * @param string $timezone
     * @return DateTimeZone
     */
    private static function zone(string $timezone): DateTimeZone
    {
        try {
            return new DateTimeZone($timezone);
        } catch (Throwable) {
            return new DateTimeZone('UTC');
        }
    }
}
