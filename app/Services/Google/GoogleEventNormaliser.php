<?php

namespace App\Services\Google;

use DateTimeZone;
use Illuminate\Support\Carbon;
use Throwable;

/**
 * One event from Google's API, in the shape `task_google_events` stores.
 *
 * Pure: an array and a timezone in, an array or null out. No container, no
 * database, no HTTP — every boundary here is an off-by-one worth a test, and
 * the unit harness boots nothing.
 *
 * ⚠️ NULL IS "DO NOT STORE THIS ONE", and it is a normal answer rather than a
 * failure: a cancelled instance of a repeating event, a meeting this reader
 * declined, or a row with no usable start.
 *
 * @package App\Services\Google
 */
final class GoogleEventNormaliser
{
    /** The longest title the column takes — `title` is varchar(255). */
    public const TITLE_MAX = 255;

    /** The longest link the column takes — `html_link` is varchar(500). */
    public const LINK_MAX = 500;

    /**
     * The longest description kept.
     *
     * ⚠️ A RENDERING BUDGET, NOT A COLUMN WIDTH — `description` is `text` and
     * would take anything. What this bounds is the panel: an agenda somebody
     * pasted a forty-page contract into is not something a reader wants dropped
     * into a dialog, and the whole of it would travel on every sync and sit in
     * every JSON answer. Cut rather than refused: the first eight thousand
     * characters of a meeting agenda are the meeting agenda.
     */
    public const DESCRIPTION_MAX = 8000;

    /** The longest place the column takes — `location` is varchar(500). */
    public const LOCATION_MAX = 500;

    /** The longest organiser the column takes — `organizer` is varchar(255). */
    public const ORGANIZER_MAX = 255;

    /**
     * How many attendees are kept.
     *
     * ⚠️ A CEILING ON A COMPANY-WIDE INVITE, not on a meeting. Six people round
     * a table is what this panel is for; the all-hands with nine hundred
     * addresses on it is a list nobody reads and a payload everybody pays for.
     * The panel says how many there are from `attendee_count`, which is
     * counted BEFORE the cut, so a truncated list still tells the truth about
     * the size of the meeting.
     */
    public const ATTENDEES_MAX = 60;

    /** How many Drive files are kept. Google's own limit is 25. */
    public const ATTACHMENTS_MAX = 25;

    /**
     * Turn one API event into a row, or decide it is not one.
     *
     * @param array<string, mixed> $event One element of the API's `items`.
     * @param DateTimeZone $timezone THE READER'S zone — what the grid buckets
     *        by, and what the wall-clock columns are then written in. Not the
     *        instance's: `google_events` records no offset, so the zone chosen
     *        here is the only thing that says what `14:30` means.
     *        {@see \App\Services\Google\GoogleCalendarSync}.
     * @return array<string, mixed>|null
     */
    public static function from(array $event, DateTimeZone $timezone): ?array
    {
        $id = (string) ($event['id'] ?? '');

        if ($id === '') {
            return null;
        }

        // ⚠️ DEFENSIVE, AND DELIBERATELY KEPT. The fetch asks for
        // `showDeleted=false` with `singleEvents=true`, which is the pair that
        // makes Google drop cancelled instances — so nothing should reach here.
        // It costs one comparison, and the failure it guards against is a
        // meeting that was CALLED OFF drawn on the day it was called off from,
        // which nobody reading the calendar could tell from a real one.
        if ((string) ($event['status'] ?? '') === 'cancelled') {
            return null;
        }

        // ⚠️ A MEETING THIS READER DECLINED IS NOT ON THEIR CALENDAR. It stays
        // in the API's answer for ever — Google keeps the invitation — and
        // drawing it would fill a week with the things somebody said no to.
        // Only `self`: another attendee's refusal is not this reader's.
        if (self::declinedBySelf($event)) {
            return null;
        }

        $when = self::when($event, $timezone);

        if ($when === null) {
            return null;
        }

        return $when + [
            'google_event_id' => $id,
            // ⚠️ EMPTY IS A REAL ANSWER. An event on a calendar shared with
            // "free/busy only" has no summary at all, and the chip resolves the
            // words for it — this class is pure and cannot call `__()`.
            'title' => mb_substr(trim((string) ($event['summary'] ?? '')), 0, self::TITLE_MAX),
            'html_link' => self::link($event['htmlLink'] ?? null),
            // ⚠️ PLAIN TEXT BY THE TIME IT IS STORED. Google's web editor
            // writes HTML into this field — `<br>`, `<a href>`, `<ul>` — and
            // the panel that draws it escapes what it is given, so a row kept
            // verbatim would show `&lt;br&gt;` to the reader. Flattened here
            // rather than in the view because this class is the one place a
            // third party's bytes are turned into ours, and because it is the
            // half of the pair with unit tests. {@see prose()}.
            'description' => self::prose($event['description'] ?? null),
            'location' => self::text($event['location'] ?? null, self::LOCATION_MAX),
            'organizer' => self::person($event['organizer'] ?? null),
            'conference_url' => self::conference($event),
            // ⚠️ ENCODED HERE, DECODED BY THE MODEL'S CAST. The sync inserts
            // through the query builder in chunks rather than through Eloquent
            // — see GoogleCalendarSync::syncCalendar() — so nothing between
            // here and Postgres would encode an array, and `jsonb` will not
            // take a PHP one. The read side is `GoogleEvent::$casts`.
            'attendees' => self::json(self::attendees($event['attendees'] ?? null)),
            'attachments' => self::json(self::attachments($event['attachments'] ?? null)),
            'google_updated_at' => self::timestamp($event['updated'] ?? null),
        ];
    }

    /**
     * When the event is, in the shape the columns take.
     *
     * @param array<string, mixed> $event
     * @param DateTimeZone $timezone
     * @return array<string, mixed>|null
     */
    private static function when(array $event, DateTimeZone $timezone): ?array
    {
        $start = is_array($event['start'] ?? null) ? $event['start'] : [];
        $end = is_array($event['end'] ?? null) ? $event['end'] : [];

        // All-day first: the two shapes are exclusive, and `date` is the one
        // that must not be put through a timezone.
        if (isset($start['date'])) {
            return self::allDay((string) $start['date'], (string) ($end['date'] ?? ''));
        }

        if (!isset($start['dateTime'])) {
            return null;
        }

        try {
            // ⚠️ CONVERTED, NOT REINTERPRETED. Google sends an offset —
            // `2026-08-26T14:30:00+02:00` — and the columns hold local wall
            // time, so a reader in another zone sees the hour they will
            // actually be in the meeting rather than the hour the organiser was.
            $from = Carbon::parse((string) $start['dateTime'])->setTimezone($timezone);
            $to = isset($end['dateTime'])
                ? Carbon::parse((string) $end['dateTime'])->setTimezone($timezone)
                : $from->copy();
        } catch (Throwable) {
            return null;
        }

        if ($to->lessThan($from)) {
            $to = $from->copy();
        }

        // ⚠️ OWNER DECISION 2026-09-25: A TIMED EVENT CROSSING MIDNIGHT IS A
        // TIMED BLOCK ON ITS START DAY, CLIPPED AT 24:00 — never a bar in the
        // all-day band. `end_date` is always `start_date` now, so
        // {@see \App\Services\CalendarSpans::isBar()} (`start < due`) never
        // fires for a timed row. The drawn length stops at midnight because
        // the agenda draws a block against ONE day's hours; `end_time` keeps
        // the TRUE clock for the details panel, uncapped, so the full span is
        // never lost — only the drawn height is shortened. The identical rule
        // the ics normaliser follows.
        $secondsIntoDay = ($from->hour * 3_600) + ($from->minute * 60) + $from->second;
        $secondsToMidnight = 86_400 - $secondsIntoDay;
        $trueSeconds = $from->diffInSeconds($to);

        return [
            'start_date' => $from->format('Y-m-d'),
            'end_date' => $from->format('Y-m-d'),
            'start_time' => $from->format('H:i:s'),
            'end_time' => $to->format('H:i:s'),
            'all_day' => false,
            // ⚠️ CAST, because Carbon 3's diff answers a FLOAT. The column is
            // an int and the agenda's block arithmetic is integer minutes;
            // letting a float through means `60.0` reaching a query builder
            // and an `is_int()` that quietly disagrees with the column.
            'duration_minutes' => max(0, (int) round(min($trueSeconds, $secondsToMidnight) / 60)),
        ];
    }

    /**
     * An all-day event's two dates.
     *
     * ⚠️ GOOGLE'S `end.date` IS EXCLUSIVE AND OURS IS NOT. A one-day all-day
     * event on the 26th arrives as `start=2026-08-26, end=2026-08-27`, and
     * storing that verbatim would draw every single-day event as a two-day bar
     * — every birthday, every holiday, every day off, all of them a day longer
     * than they are. One day comes off, and the floor is the start date so a
     * malformed pair cannot invert.
     *
     * @param string $startDate
     * @param string $endDate
     * @return array<string, mixed>|null
     */
    private static function allDay(string $startDate, string $endDate): ?array
    {
        try {
            $from = Carbon::createFromFormat('!Y-m-d', $startDate);
        } catch (Throwable) {
            return null;
        }

        if ($from === false) {
            return null;
        }

        $to = $from->copy();

        if ($endDate !== '') {
            try {
                $parsed = Carbon::createFromFormat('!Y-m-d', $endDate);

                if ($parsed !== false) {
                    $to = $parsed->subDay();
                }
            } catch (Throwable) {
                // A malformed end is one day, which is what most of them are.
            }
        }

        if ($to->lessThan($from)) {
            $to = $from->copy();
        }

        return [
            'start_date' => $from->format('Y-m-d'),
            'end_date' => $to->format('Y-m-d'),
            'start_time' => null,
            'end_time' => null,
            'all_day' => true,
            'duration_minutes' => null,
        ];
    }

    /**
     * Whether this reader said no.
     *
     * @param array<string, mixed> $event
     * @return bool
     */
    private static function declinedBySelf(array $event): bool
    {
        $attendees = $event['attendees'] ?? null;

        if (!is_array($attendees)) {
            return false;
        }

        foreach ($attendees as $attendee) {
            if (!is_array($attendee)) {
                continue;
            }

            if (($attendee['self'] ?? false) === true
                && (string) ($attendee['responseStatus'] ?? '') === 'declined') {
                return true;
            }
        }

        return false;
    }

    /**
     * A link that may go in an `href`, or null.
     *
     * ⚠️ SCHEME AND HOST, BOTH CHECKED. This is a third party's string on its
     * way into an attribute: `javascript:` is the obvious one, and a bare
     * `//evil.example` is the one that gets forgotten. Only https, and only
     * Google's own hosts — anything else is drawn as a chip with no link at
     * all, which loses nothing but a click.
     *
     * @param mixed $raw
     * @return string|null
     */
    private static function link($raw): ?string
    {
        if (!is_string($raw) || $raw === '') {
            return null;
        }

        $raw = mb_substr(trim($raw), 0, self::LINK_MAX);
        $parts = parse_url($raw);

        if ($parts === false || ($parts['scheme'] ?? '') !== 'https') {
            return null;
        }

        $host = strtolower((string) ($parts['host'] ?? ''));

        // `google.com` itself and any subdomain of it. The dot is what stops
        // `notgoogle.com` and `google.com.evil.example` from passing.
        if ($host !== 'google.com' && !str_ends_with($host, '.google.com')) {
            return null;
        }

        return $raw;
    }

    /**
     * A third party's prose, as text this product may draw.
     *
     * ⚠️ HTML IN, TEXT OUT, AND THE ORDER OF THE THREE STEPS MATTERS. Line
     * breaks are turned into newlines FIRST — otherwise `strip_tags` welds the
     * last word of one paragraph to the first of the next — then the tags go,
     * then the entities are decoded, because `&amp;lt;script&amp;gt;` decoded before
     * the strip would become a tag the strip has already run past.
     *
     * ⚠️ AND WHAT COMES OUT IS STILL NOT TRUSTED. It is drawn with
     * `textContent` in the panel and escaped by Blade anywhere else; this
     * function makes the text READABLE, it does not make it safe. Safety is the
     * renderer's, always.
     *
     * @param mixed $raw
     * @return string|null
     */
    private static function prose($raw): ?string
    {
        if (!is_string($raw) || trim($raw) === '') {
            return null;
        }

        $text = preg_replace('~<br\s*/?>~i', "\n", $raw) ?? $raw;
        $text = preg_replace('~</(p|div|li|tr|h[1-6])\s*>~i', "\n", $text) ?? $text;
        $text = preg_replace('~<li[^>]*>~i', '• ', $text) ?? $text;
        $text = strip_tags($text);
        $text = html_entity_decode($text, ENT_QUOTES | ENT_HTML5, 'UTF-8');

        // Three blank lines in a row is a paragraph break somebody typed twice.
        $text = preg_replace("~\n{3,}~", "\n\n", $text) ?? $text;
        $text = trim($text);

        return $text === '' ? null : mb_substr($text, 0, self::DESCRIPTION_MAX);
    }

    /**
     * One of the short strings, trimmed and cut to its column.
     *
     * @param mixed $raw
     * @param int $max
     * @return string|null
     */
    private static function text($raw, int $max): ?string
    {
        if (!is_string($raw)) {
            return null;
        }

        $trimmed = trim($raw);

        return $trimmed === '' ? null : mb_substr($trimmed, 0, $max);
    }

    /**
     * Who called the meeting, in one line.
     *
     * ⚠️ THE NAME WHERE THERE IS ONE, THE ADDRESS OTHERWISE, and never both.
     * The panel draws one line for this and a calendar shared by a company puts
     * a display name on every organiser it has — a "Name &lt;address&gt;" string
     * would be a second shape the view has to take apart, for a fact the reader
     * gets from the attendee list anyway.
     *
     * @param mixed $raw Google's `organizer` object.
     * @return string|null
     */
    private static function person($raw): ?string
    {
        if (!is_array($raw)) {
            return null;
        }

        return self::text($raw['displayName'] ?? null, self::ORGANIZER_MAX)
            ?? self::text($raw['email'] ?? null, self::ORGANIZER_MAX);
    }

    /**
     * Where the call is, if it is anywhere.
     *
     * ⚠️ TWO PLACES GOOGLE PUTS IT, AND `hangoutLink` IS THE OLDER ONE. An
     * event made in the web UI carries both; one made by Zoom's or Teams'
     * add-on carries only `conferenceData`, whose `entryPoints` list holds a
     * phone number and a URL and a "more info" page, and only the `video` one
     * is the meeting.
     *
     * ⚠️ AND IT IS NOT CHECKED AGAINST GOOGLE'S HOSTS, unlike
     * {@see link()}. That check exists because `htmlLink` is a link back into
     * Google and anything else in it would be a lie; a conference link is by
     * definition somebody else's — zoom.us, teams.microsoft.com, whatever the
     * organiser booked. What is enforced is https and a real host, which is
     * what stops `javascript:` and a bare `//evil.example`.
     *
     * @param array<string, mixed> $event
     * @return string|null
     */
    private static function conference(array $event): ?string
    {
        $direct = self::https($event['hangoutLink'] ?? null);

        if ($direct !== null) {
            return $direct;
        }

        $data = $event['conferenceData'] ?? null;
        $points = is_array($data) ? ($data['entryPoints'] ?? null) : null;

        if (!is_array($points)) {
            return null;
        }

        foreach ($points as $point) {
            if (!is_array($point) || (string) ($point['entryPointType'] ?? '') !== 'video') {
                continue;
            }

            $uri = self::https($point['uri'] ?? null);

            if ($uri !== null) {
                return $uri;
            }
        }

        return null;
    }

    /**
     * Who is coming, in the shape the panel draws.
     *
     * ⚠️ THE COUNT IS TAKEN BEFORE THE CUT — see {@see ATTENDEES_MAX}. A list
     * of sixty out of nine hundred that said "60" would be the panel lying
     * about the size of the meeting, which is the one thing a reader looks at
     * an attendee list to find out.
     *
     * ⚠️ AND A ROOM IS NOT A PERSON. Google puts meeting rooms in this list as
     * `resource` attendees; they belong in `location`, and drawing "Room 3" as
     * somebody who has not replied yet is the list at its least useful.
     *
     * @param mixed $raw
     * @return array{count: int, people: array<int, array<string, mixed>>}|null
     */
    private static function attendees($raw): ?array
    {
        if (!is_array($raw) || $raw === []) {
            return null;
        }

        $people = [];
        $count = 0;

        foreach ($raw as $attendee) {
            if (!is_array($attendee) || ($attendee['resource'] ?? false) === true) {
                continue;
            }

            $name = self::text($attendee['displayName'] ?? null, self::ORGANIZER_MAX);
            $email = self::text($attendee['email'] ?? null, self::ORGANIZER_MAX);

            if ($name === null && $email === null) {
                continue;
            }

            $count++;

            if (count($people) >= self::ATTENDEES_MAX) {
                continue;
            }

            $people[] = [
                'name' => $name ?? $email,
                'email' => $email,
                // ⚠️ GOOGLE'S OWN VOCABULARY, PASSED THROUGH — `accepted`,
                // `declined`, `tentative`, `needsAction`. The words the reader
                // sees are `__()`d from these four in the panel, because this
                // class is pure and cannot call the translator.
                'status' => (string) ($attendee['responseStatus'] ?? 'needsAction'),
                'self' => ($attendee['self'] ?? false) === true,
                'optional' => ($attendee['optional'] ?? false) === true,
            ];
        }

        return $count === 0 ? null : ['count' => $count, 'people' => $people];
    }

    /**
     * The Drive files hung off the event.
     *
     * ⚠️ THE SAME HOST CHECK `htmlLink` GETS, and here it is doing real work:
     * an attachment's `fileUrl` is a `drive.google.com` address and anything
     * else in that field is not the thing the icon beside it claims to be.
     * {@see link()}.
     *
     * @param mixed $raw
     * @return array<int, array<string, string>>|null
     */
    private static function attachments($raw): ?array
    {
        if (!is_array($raw) || $raw === []) {
            return null;
        }

        $files = [];

        foreach ($raw as $attachment) {
            if (!is_array($attachment) || count($files) >= self::ATTACHMENTS_MAX) {
                continue;
            }

            $url = self::link($attachment['fileUrl'] ?? null);

            if ($url === null) {
                continue;
            }

            $files[] = [
                'url' => $url,
                'title' => self::text($attachment['title'] ?? null, self::ORGANIZER_MAX) ?? $url,
                'mime' => self::text($attachment['mimeType'] ?? null, 128) ?? '',
            ];
        }

        return $files === [] ? null : $files;
    }

    /**
     * A link that may go in an `href`, whoever it belongs to.
     *
     * ⚠️ NO HOST ALLOWLIST — that is {@see link()}'s job and only for links
     * that CLAIM to be Google's. What is refused here is everything that is not
     * a fetchable https address: `javascript:`, `data:`, a protocol-relative
     * `//evil.example`, and a URL with credentials in it, which is how a link
     * gets to say one host and go to another.
     *
     * @param mixed $raw
     * @return string|null
     */
    private static function https($raw): ?string
    {
        if (!is_string($raw) || $raw === '') {
            return null;
        }

        $raw = mb_substr(trim($raw), 0, self::LINK_MAX);
        $parts = parse_url($raw);

        if ($parts === false || ($parts['scheme'] ?? '') !== 'https') {
            return null;
        }

        if (($parts['host'] ?? '') === '' || isset($parts['user']) || isset($parts['pass'])) {
            return null;
        }

        return $raw;
    }

    /**
     * A payload on its way into a `jsonb` column, or null.
     *
     * ⚠️ THE SYNC WRITES THROUGH THE QUERY BUILDER, so nothing between this
     * class and Postgres encodes anything. The read side is the model's cast.
     *
     * @param array<string, mixed>|null $value
     * @return string|null
     */
    private static function json(?array $value): ?string
    {
        if ($value === null) {
            return null;
        }

        $encoded = json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        return $encoded === false ? null : $encoded;
    }

    /**
     * Google's `updated` stamp, or null.
     *
     * @param mixed $raw
     * @return string|null `Y-m-d H:i:s` in UTC — a stamp, not a wall clock.
     */
    private static function timestamp($raw): ?string
    {
        if (!is_string($raw) || $raw === '') {
            return null;
        }

        try {
            return Carbon::parse($raw)->utc()->format('Y-m-d H:i:s');
        } catch (Throwable) {
            return null;
        }
    }
}
