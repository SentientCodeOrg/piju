<?php

namespace App\Services\Google;

use App\Models\GoogleCalendar;
use App\Models\GoogleEvent;
use Illuminate\Support\Carbon;
use Throwable;

/**
 * One meeting, in full, for the panel that opens over the calendar.
 *
 * ⚠️ THIS IS WHY THE CHIP STOPPED BEING A LINK. A Google event's only answer to
 * "what is this?" used to be `htmlLink` — so a reader who wanted to know who
 * else was coming lost the month they were reading and landed on
 * calendar.google.com. Everything below already sat in the cache the grid is
 * drawn from; nothing here talks to Google, and this runs while a fetch from
 * the browser is waiting.
 *
 * ⚠️ SCOPED BY THE ACCOUNT, NOT BY THE EVENT. The lookup matches the id AND an
 * account belonging to the signed-in admin in one query, so an event that
 * belongs to somebody else and one that was never cached are the same answer:
 * null, which the controller reports as a 404. There is no second check to
 * forget.
 *
 * ⚠️ AND THE WORDS ARE THE CALLER'S. This class formats a date and a clock —
 * both in the reader's own language, because the columns hold their wall time —
 * but the four attendee statuses stay in GOOGLE'S vocabulary (`accepted`,
 * `declined`, `tentative`, `needsAction`) and the panel translates them. Two
 * places would be two spellings.
 *
 * @package App\Services\Google
 */
final class GoogleEventDetail
{
    /**
     * @param GoogleEventHides $hides Whether this reader has told the calendar
     *        to draw this one faintly — the panel's toggle needs the state it
     *        is toggling.
     */
    public function __construct(private readonly GoogleEventHides $hides)
    {
    }

    /**
     * One event as the panel draws it, or null if this reader has no such one.
     *
     * @param int $adminId
     * @param string $googleEventId Google's own id, off the chip.
     * @param string $untitled What to call an event with no summary — a
     *        calendar shared as free/busy has none. Passed in for the reason
     *        {@see GoogleEventChip::from()} takes it: the words belong to the
     *        request's locale and this is asked for by one.
     * @return array<string, mixed>|null
     */
    public function for(int $adminId, string $googleEventId, string $untitled): ?array
    {
        if ($adminId <= 0 || $googleEventId === '') {
            return null;
        }

        // access-checked: the account subquery is the whole of it — an event
        // is reachable only through an account whose `user_id` is this admin.
        //
        // ⚠️ AND THE CALENDAR MUST STILL BE SHOWN. Un-ticking a calendar takes
        // its events off the grid at once, before any sync; a panel that
        // answered for one of them would be the one place in the product where
        // a hidden calendar is still readable.
        //
        // ⚠️ `orderBy('id')` IS NOT DECORATION NOW THAT A READER MAY HOLD
        // SEVERAL ACCOUNTS. `uq_google_event` is `(calendar_id,
        // google_event_id)`, not `google_event_id` alone, so a reader invited
        // on BOTH of their linked addresses caches the same meeting twice,
        // once per calendar_id — and without an explicit order, `first()`
        // answers with whichever row Postgres happens to hand back, which can
        // disagree from one request to the next. The lowest id wins here for
        // the same reason it must in {@see \App\Services\Google\
        // GoogleCalendarReader::chips()}'s dedupe: the panel a chip opens has
        // to agree with the chip that opened it, or the calendar name and
        // colour shown here disagree with the one the reader clicked.
        $event = GoogleEvent::query()
            ->where('google_event_id', $googleEventId)
            ->whereIn('account_id', function ($sub) use ($adminId): void {
                $sub->select('id')
                    ->from('google_accounts')
                    ->where('user_id', $adminId);
            })
            ->whereIn('calendar_id', function ($sub): void {
                $sub->select('id')
                    ->from('google_calendars')
                    ->where('is_shown', true);
            })
            ->orderBy('id')
            ->first();

        if (!$event instanceof GoogleEvent) {
            return null;
        }

        $calendar = GoogleCalendar::query()->find($event->calendar_id);
        $title = trim((string) $event->title);
        $attendees = is_array($event->attendees) ? $event->attendees : [];

        return [
            'id' => (string) $event->google_event_id,
            'title' => $title === '' ? $untitled : $title,
            'calendar' => (string) ($calendar?->summary ?? ''),
            'colour' => $calendar?->chipColour() ?? GoogleCalendar::FALLBACK_COLOUR,
            'when' => $this->when($event),
            'all_day' => (bool) $event->all_day,
            'location' => $event->location,
            'organizer' => $event->organizer,
            'description' => $event->description,
            'conference_url' => $event->conference_url,
            // ⚠️ THE COUNT IS THE MEETING'S, THE LIST MAY BE SHORTER. The
            // normaliser keeps sixty of a nine-hundred-person invite and counts
            // them all — see GoogleEventNormaliser::ATTENDEES_MAX — so the panel
            // can say "60 of 900 shown" instead of quietly claiming sixty.
            'attendee_count' => (int) ($attendees['count'] ?? 0),
            'attendees' => is_array($attendees['people'] ?? null) ? $attendees['people'] : [],
            'attachments' => is_array($event->attachments) ? $event->attachments : [],
            // The way out to Google, which the panel still offers — this
            // replaces the chip being a link, it does not replace Google.
            'url' => $event->html_link,
            'hidden' => $this->hides->among($adminId, [(string) $event->google_event_id]) !== [],
        ];
    }

    /**
     * When it is, in one line, in the reader's language.
     *
     * ⚠️ THE COLUMNS ARE ALREADY WALL CLOCK IN THE READER'S ZONE — the sync
     * converts on the way in, which is the whole of {@see GoogleCalendarSync}'s
     * timezone note. So nothing here converts anything, and nothing here may:
     * putting these through a zone a second time is exactly the bug that class
     * was written to stop.
     *
     * ⚠️ AND A BAR SAYS BOTH DAYS. A three-day conference whose line said only
     * its first day would be the panel disagreeing with the grid the reader
     * opened it from.
     *
     * @param GoogleEvent $event
     * @return string
     */
    private function when(GoogleEvent $event): string
    {
        try {
            $start = Carbon::parse((string) $event->start_date?->format('Y-m-d'));
            $end = Carbon::parse((string) $event->end_date?->format('Y-m-d'));
        } catch (Throwable) {
            return '';
        }

        $sameDay = $start->format('Y-m-d') === $end->format('Y-m-d');
        $line = $start->translatedFormat('l j F Y');

        if (!$sameDay) {
            return $line . ' – ' . $end->translatedFormat('l j F Y');
        }

        if ((bool) $event->all_day) {
            return $line;
        }

        $from = self::clock($event->start_time);
        $to = self::clock($event->end_time);

        if ($from === null) {
            return $line;
        }

        return $line . ' · ' . $from . ($to === null || $to === $from ? '' : ' – ' . $to);
    }

    /**
     * `14:30:00` as `14:30`, or null.
     *
     * @param mixed $raw
     * @return string|null
     */
    private static function clock($raw): ?string
    {
        $value = is_string($raw) ? trim($raw) : '';

        return preg_match('/^(\d{2}:\d{2})/', $value, $matches) === 1 ? $matches[1] : null;
    }
}
