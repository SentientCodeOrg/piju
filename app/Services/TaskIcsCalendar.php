<?php

namespace App\Services;

use App\Support\Ics\IcsText;
use DateTimeImmutable;
use DateTimeZone;

/**
 * A list of tasks, as an RFC 5545 calendar a third-party client can subscribe
 * to.
 *
 * ⚠️ EVERY TIMED INSTANT IS WRITTEN IN UTC, which is why this file emits no
 * VTIMEZONE. A `DTSTART` in a named zone obliges the calendar to CARRY that
 * zone's rules — a full VTIMEZONE block with its DST transitions — and a
 * client reading a zone it does not have falls back to its own, silently moving
 * the deadline. `Z` needs nothing and cannot be misread. All-day entries stay
 * floating `VALUE=DATE`, which is what a date with no hour means.
 *
 * ⚠️ `TRANSP:TRANSPARENT` ON EVERY TASK. A task is not an appointment: work
 * due on Thursday must not make Thursday show as busy to everybody who checks
 * this reader's availability. Left opaque, a healthy backlog books out the week.
 * The ONE exception is a time block, which is opaque on purpose — an hour
 * somebody set aside is the hour a colleague's find-a-time must not book over.
 * The event shape carries the answer (`transparent`), absent means transparent,
 * and {@see TaskIcsEvent::fromTimeBlock()} is the only thing that says false.
 *
 * ⚠️ PURE. It takes shapes {@see TaskIcsEvent} produced and returns a string;
 * the fetching, the access decision and the token all live in
 * {@see TaskCalendarFeedService}.
 *
 * @package App\Services
 */
final class TaskIcsCalendar
{
    /**
     * How often a client is asked to come back.
     *
     * ⚠️ TWO PROPERTIES FOR ONE FACT, and both are needed. `REFRESH-INTERVAL`
     * is the standard one (RFC 7986) and `X-PUBLISHED-TTL` is what Outlook and
     * older Apple clients read. Stated, because the default in several clients
     * is a day — long enough that a task rescheduled this morning is still in
     * the wrong place at the meeting it was rescheduled for.
     */
    public const REFRESH = 'PT1H';

    /**
     * Render a calendar.
     *
     * @param array<int, array<string, mixed>> $events Shapes from
     *        {@see TaskIcsEvent::from()}; nulls are the caller's to filter.
     * @param string $name What the calendar is called in the client's sidebar.
     * @param string $host The UID domain — a UID must be globally unique, and
     *        the instance's hostname is what makes one task's event here
     *        different from the same id on another instance.
     * @param string $timezone The zone the reader's days are drawn in.
     * @param DateTimeImmutable $now Falls back into DTSTAMP for any event whose
     *        row carried no timestamps.
     * @return string CRLF-terminated, escaped and folded.
     */
    public static function render(
        array $events,
        string $name,
        string $host,
        string $timezone,
        DateTimeImmutable $now
    ): string {
        $lines = [
            'BEGIN:VCALENDAR',
            'VERSION:2.0',
            'PRODID:-//Sentient OS//Tasks//EN',
            'CALSCALE:GREGORIAN',
            'METHOD:PUBLISH',
            // X-WR-CALNAME is not in any RFC and every client reads it; NAME is
            // RFC 7986 and the newer ones prefer it. Both, for the same reason
            // the refresh interval is stated twice.
            //
            // ⚠️ AND THEY ARE ESCAPED DIFFERENTLY, which is not an oversight.
            // NAME is TEXT and takes the RFC's escaping. X-WR-CALNAME is outside
            // the spec, and the clients that read it mostly do NOT unescape it —
            // so a feed called "Ops, everything" would sit in the sidebar as
            // `Ops\, everything`, backslash and all, for as long as the
            // subscription lives. It gets the name with its line breaks flattened
            // and nothing else done to it.
            'NAME:' . IcsText::escape($name),
            'X-WR-CALNAME:' . self::plain($name),
            'X-WR-TIMEZONE:' . self::plain($timezone),
            'REFRESH-INTERVAL;VALUE=DURATION:' . self::REFRESH,
            'X-PUBLISHED-TTL:' . self::REFRESH,
        ];

        foreach ($events as $event) {
            if (!is_array($event)) {
                continue;
            }

            foreach (self::event($event, $host, $now) as $line) {
                $lines[] = $line;
            }
        }

        $lines[] = 'END:VCALENDAR';

        return implode("\r\n", array_map([IcsText::class, 'fold'], $lines)) . "\r\n";
    }

    /**
     * A value for a non-standard `X-` property: line breaks flattened, nothing
     * escaped.
     *
     * ⚠️ THE FLATTENING IS NOT COSMETIC. A raw CR or LF inside a content line
     * ends that line early, and everything after it is read as a property of
     * its own — one newline in a feed's name would corrupt the rest of the
     * calendar's header.
     *
     * @param string $value
     * @return string
     */
    private static function plain(string $value): string
    {
        return trim(str_replace(["\r\n", "\r", "\n"], ' ', $value));
    }

    /**
     * One VEVENT, as its content lines before folding.
     *
     * @param array<string, mixed> $event
     * @param string $host
     * @param DateTimeImmutable $now
     * @return string[]
     */
    private static function event(array $event, string $host, DateTimeImmutable $now): array
    {
        $start = $event['start'] ?? null;
        $end = $event['end'] ?? null;

        // ⚠️ BEFORE A SINGLE LINE IS BUILT. This used to sit three lines lower,
        // which worked and invited the bug that would not: anything written
        // above the guard LOOKS like it reaches the output, and a later edit
        // returning the half-built array instead of `[]` would emit a VEVENT
        // with no DTSTART and no END:VEVENT — which makes clients reject the
        // whole calendar, not the one event.
        if (!$start instanceof DateTimeImmutable || !$end instanceof DateTimeImmutable) {
            return [];
        }

        $utc = new DateTimeZone('UTC');
        $stamp = $event['stamp'] instanceof DateTimeImmutable ? $event['stamp'] : $now;

        $lines = [
            'BEGIN:VEVENT',
            'UID:' . IcsText::escape((string) $event['uid']) . '@' . $host,
            'DTSTAMP:' . $stamp->setTimezone($utc)->format('Ymd\THis\Z'),
        ];

        if (!empty($event['allDay'])) {
            $lines[] = 'DTSTART;VALUE=DATE:' . $start->format('Ymd');
            $lines[] = 'DTEND;VALUE=DATE:' . $end->format('Ymd');
        } else {
            $lines[] = 'DTSTART:' . $start->setTimezone($utc)->format('Ymd\THis\Z');
            $lines[] = 'DTEND:' . $end->setTimezone($utc)->format('Ymd\THis\Z');
        }

        $lines[] = 'SUMMARY:' . IcsText::escape((string) ($event['summary'] ?? ''));

        $description = (string) ($event['description'] ?? '');
        if ($description !== '') {
            $lines[] = 'DESCRIPTION:' . IcsText::escape($description);
        }

        $url = (string) ($event['url'] ?? '');
        if ($url !== '') {
            // ⚠️ URI, NOT TEXT: a URL property is not TEXT-escaped, so its
            // commas and semicolons stay as they are. Escaping one turns
            // ?a=1,2 into ?a=1\,2 and the link 404s where it is clicked.
            $lines[] = 'URL;VALUE=URI:' . $url;
        }

        $categories = array_filter(array_map('strval', (array) ($event['categories'] ?? [])));
        if ($categories !== []) {
            // One property, comma-separated, each value escaped on its own —
            // the separators between them are structure, not text.
            $lines[] = 'CATEGORIES:' . implode(',', array_map([IcsText::class, 'escape'], $categories));
        }

        if (is_int($event['priority'] ?? null)) {
            $lines[] = 'PRIORITY:' . $event['priority'];
        }

        if (($event['created'] ?? null) instanceof DateTimeImmutable) {
            $lines[] = 'CREATED:' . $event['created']->setTimezone($utc)->format('Ymd\THis\Z');
        }

        $lines[] = 'LAST-MODIFIED:' . $stamp->setTimezone($utc)->format('Ymd\THis\Z');
        // ⚠️ THE PROPERTY THAT MAKES A RESCHEDULE ARRIVE. A client deciding
        // whether a UID it already holds is a newer revision reads this, not
        // LAST-MODIFIED; absent, it reads as 0 on every fetch and the event
        // never moves again. {@see TaskIcsEvent::sequenceOf()}.
        $lines[] = 'SEQUENCE:' . (is_int($event['sequence'] ?? null) ? max(0, $event['sequence']) : 0);
        // ⚠️ TRANSPARENT UNLESS THE EVENT SAYS OTHERWISE, and the default is
        // the one the class docblock argues for: a task is not an appointment,
        // and a healthy backlog must not book out the reader's week for
        // everybody checking their availability. A TIME BLOCK is the one shape
        // that says otherwise — an hour somebody set aside is exactly the hour
        // a colleague's find-a-time must not book over — so
        // {@see TaskIcsEvent::fromTimeBlock()} states `transparent => false`
        // and nothing else in this product does. Absent means transparent, so
        // every shape written before this key existed is unchanged.
        $lines[] = 'TRANSP:' . (($event['transparent'] ?? true) ? 'TRANSPARENT' : 'OPAQUE');
        $lines[] = 'STATUS:CONFIRMED';

        // ⚠️ ONE VALARM PER OFFSET, since R1 of
        // dev-docs/2026-09-25-multiple-task-reminders.md: a subscriber can
        // have several reminders on one task now, and each gets its own
        // block. `alarmMinutes` stays a bare int for a caller that never
        // moved past the single-reminder column — TaskIcsEvent::alarmMinutesList().
        $alarm = $event['alarmMinutes'] ?? null;
        $alarms = is_array($alarm) ? $alarm : (is_int($alarm) ? [$alarm] : []);

        foreach ($alarms as $minutes) {
            if (!is_int($minutes) || $minutes < 0) {
                continue;
            }

            $lines[] = 'BEGIN:VALARM';
            $lines[] = 'ACTION:DISPLAY';
            $lines[] = 'DESCRIPTION:' . IcsText::escape((string) ($event['summary'] ?? ''));
            // A zero offset is "at the start", and `-PT0M` is not what a
            // client expects to read for it.
            $lines[] = 'TRIGGER:' . ($minutes === 0 ? 'PT0S' : '-PT' . $minutes . 'M');
            $lines[] = 'END:VALARM';
        }

        foreach ((array) ($event['alarmAt'] ?? []) as $at) {
            if (!$at instanceof DateTimeImmutable) {
                continue;
            }

            $lines[] = 'BEGIN:VALARM';
            $lines[] = 'ACTION:DISPLAY';
            $lines[] = 'DESCRIPTION:' . IcsText::escape((string) ($event['summary'] ?? ''));
            $lines[] = 'TRIGGER;VALUE=DATE-TIME:' . $at->setTimezone($utc)->format('Ymd\THis\Z');
            $lines[] = 'END:VALARM';
        }

        $lines[] = 'END:VEVENT';

        return $lines;
    }
}
