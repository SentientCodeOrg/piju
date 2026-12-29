<?php

namespace App\Services\Google;

use App\Models\GoogleAccount;
use App\Models\GoogleCalendar;
use App\Models\GoogleEvent;
use App\Services\GoogleEventChip;

/**
 * What the calendar screen asks for: this reader's Google events, as chips.
 *
 * ⚠️ ONE QUERY, AND IT NEVER TALKS TO GOOGLE. This runs while a page is being
 * drawn. The events come from `task_google_events`, which
 * {@see GoogleCalendarSync} refills from the scheduler.
 *
 * ⚠️ THE CALENDARS ARE EAGER-LOADED, because a chip needs its calendar's name
 * and colour and a month draws a hundred chips — asked per row that is a
 * hundred queries, the trap {@see \App\Services\CalendarChip} is written
 * against.
 *
 * @package App\Services\Google
 */
final class GoogleCalendarReader
{
    /**
     * @param GoogleEventHides $hides Which of this reader's meetings the
     *        calendar draws faintly — asked ONCE for the whole window, beside
     *        the one query above rather than per chip.
     */
    public function __construct(private readonly GoogleEventHides $hides)
    {
    }

    /**
     * A ceiling on one window's events, PER ACCOUNT the reader holds.
     *
     * ⚠️ THIS USED TO BE THE CEILING FOR THE WHOLE WINDOW, WHICH WAS TRUE ONLY
     * WHILE A READER COULD HOLD ONE ACCOUNT. Five accounts sharing one flat
     * 1500-event ceiling meant a reader who linked several inboxes for exactly
     * the reason that is now allowed — a work calendar busy enough to need a
     * personal one alongside it — could hit the SAME cap a single-account
     * reader hit, and {@see self::ceiling()} below is what scales it back out
     * by how many accounts are actually sharing it.
     *
     * ⚠️ A CEILING ON A MISTAKE, not on a use. An account that holds four
     * thousand events in six months has subscribed to something industrial,
     * and a month cell with two hundred chips in it is not a calendar anybody
     * can read — but it IS a page that takes seconds to render for everybody
     * sharing the container.
     */
    public const MAX_EVENTS = 1500;

    /**
     * This admin's events in a window, as chips.
     *
     * @param int $adminId
     * @param string $from `Y-m-d`, inclusive.
     * @param string $to `Y-m-d`, inclusive.
     * @param string $untitled What to call an event with no summary.
     * @return array<int, array<string, mixed>>
     */
    public function chips(int $adminId, string $from, string $to, string $untitled): array
    {
        if ($adminId <= 0) {
            return [];
        }

        $ceiling = $this->ceiling($adminId);

        // access-checked: scopeInWindowFor() bounds the read to accounts owned
        // by THIS admin. There is no other reader of this table.
        //
        // ⚠️ THE COLUMN LIST IS EXPLICIT AND DELIBERATELY NARROW. Five linked
        // accounts can put ~7,500 rows through this query, and `google_events`
        // carries a `description` up to `GoogleEventNormaliser::DESCRIPTION_MAX`
        // (8,000 characters) and an `attendees` jsonb of up to sixty people per
        // row — neither of which {@see \App\Services\GoogleEventChip::from()}
        // or the dedupe below ever reads. Loaded anyway, that is 60–75 MB
        // fetched to draw a month on the busiest screen in the product, most of
        // it discarded before a single chip is built. Adding a field to the
        // chip means adding it here first, or it will read as null.
        $events = GoogleEvent::query()
            ->inWindowFor($adminId, $from, $to)
            ->select([
                'id',
                'calendar_id',
                'google_event_id',
                'title',
                'start_date',
                'start_time',
                'end_date',
                'duration_minutes',
                'html_link',
            ])
            ->orderBy('start_date')
            ->orderByRaw('start_time IS NULL DESC')
            ->orderBy('start_time')
            ->orderBy('id')
            ->limit($ceiling)
            ->get();

        if ($events->isEmpty()) {
            return [];
        }

        // ⚠️ A CAP THAT IS REACHED SAYS SO. Dropping the tail of an ordered
        // window silently draws the last days of the month as FREE, which is
        // the one thing a calendar must never do quietly. There is nowhere on
        // the grid to put a notice, so it goes where an operator will find it
        // when somebody reports missing events.
        if ($events->count() >= $ceiling) {
            error_log(sprintf(
                'tasks %s calendar: admin %d hit the %d-event window cap (%d per account) between %s and %s; '
                . 'later events are not drawn',
                'google',
                $adminId,
                $ceiling,
                self::MAX_EVENTS,
                $from,
                $to
            ));
        }

        // ⚠️ DEDUPE ON THE TRIPLE (google_event_id, start_date, start_time),
        // NOT ON google_event_id ALONE. Google's ids are unique PER CALENDAR,
        // not globally, and an event imported from an `.ics` feed carries
        // whatever UID the file gave it — so two unrelated meetings on two
        // different calendars (two subscriptions fed from the same external
        // .ics, or two accounts holding the same imported series) can share an
        // id without being the same meeting. Deduping on the id alone collapsed
        // them into one, and the grid answered "am I free on Tuesday?" with a
        // lie. `uq_google_event` is `(calendar_id, google_event_id)`, so a
        // reader invited on BOTH of their linked addresses still caches the
        // SAME meeting twice — once per calendar_id, same id, same start — and
        // the triple still collapses that pair the way the old key did.
        //
        // ⚠️ LOWEST ROW ID WINS, and it must keep agreeing with
        // {@see \App\Services\Google\GoogleEventDetail::for()}'s `orderBy('id')`:
        // the panel a chip opens has to agree with the chip drawn for it, or
        // the two disagree about which copy of a collision the reader is
        // looking at.
        //
        // ⚠️ THE KEY HANDLES A NULL `start_time` — an all-day event has none —
        // by folding it to `''` rather than to a string that could collide with
        // a real clock reading; see dedupeKey() below.
        //
        // ⚠️ THE ROW ID IS CAST TO `int` BEFORE IT IS COMPARED. PDO's pgsql
        // driver hands a `bigint` back as a PHP STRING on some builds and as an
        // int on others, and a `===` that met one of each would match nothing
        // at all — every event filtered out, an empty calendar, and no error
        // anywhere to say why.
        $lowestIdByEvent = $events->groupBy(static fn (GoogleEvent $event): string => self::dedupeKey($event))
            ->map(static fn ($group): int => (int) $group->min('id'));

        $events = $events->filter(
            static fn (GoogleEvent $event): bool
                => (int) $event->id === $lowestIdByEvent[self::dedupeKey($event)]
        )->values();

        $calendars = GoogleCalendar::query()
            ->whereIn('id', $events->pluck('calendar_id')->unique()->all())
            ->get()
            ->keyBy('id');

        // ⚠️ ONE QUERY FOR THE WINDOW, asked with the ids about to be drawn.
        // A month is a hundred chips, and the alternatives are a hundred
        // queries or reading every hide this person has ever made.
        //
        // Hiding is a property of the MEETING, not of the copy:
        // `google_event_hides` is keyed `(user_id, google_event_id)`, so the
        // dedupe above and this lookup already agree on what "this event" is
        // without either one having to know about the other.
        $hidden = $this->hides->among(
            $adminId,
            $events->pluck('google_event_id')->map(fn ($id) => (string) $id)->all()
        );

        $chips = [];

        foreach ($events as $event) {
            /** @var GoogleCalendar|null $calendar */
            $calendar = $calendars->get($event->calendar_id);

            $chips[] = GoogleEventChip::from(
                $event,
                (string) ($calendar?->summary ?? ''),
                $calendar?->chipColour() ?? GoogleCalendar::FALLBACK_COLOUR,
                $untitled,
                isset($hidden[(string) $event->google_event_id])
            );
        }

        return $chips;
    }

    /**
     * The key two rows must share to be treated as the same meeting.
     *
     * ⚠️ THE GOOGLE ID ALONE IS NOT ENOUGH — see the dedupe comment in
     * {@see self::chips()}. Folding in `start_date` and `start_time` is what
     * tells two unrelated meetings that happen to share an id apart, while
     * still collapsing the one legitimate collision: the SAME meeting cached
     * twice because the reader is invited on two of their own linked
     * addresses.
     *
     * @param GoogleEvent $event
     * @return string
     */
    private static function dedupeKey(GoogleEvent $event): string
    {
        return $event->google_event_id . '|' . $event->start_date->format('Y-m-d') . '|' . ($event->start_time ?? '');
    }

    /**
     * The event ceiling for one admin's window: {@see self::MAX_EVENTS} for
     * every account they hold, so five linked inboxes are not squeezed
     * through the same budget as one.
     *
     * ⚠️ ONE CHEAP, INDEXED COUNT — `idx_google_account_user` exists for
     * exactly this lookup, see the migration.
     *
     * ⚠️ CLAMPED TO {@see GoogleAccount::MAX_PER_USER}, DEFENSIVELY. Nothing
     * today can leave a reader holding more accounts than that, but a ceiling
     * that trusted `COUNT(*)` without a clamp would multiply without limit
     * the day that stopped being true. At least one account's worth is always
     * allowed.
     *
     * @param int $adminId
     * @return int
     */
    private function ceiling(int $adminId): int
    {
        $accounts = GoogleAccount::query()->where('user_id', $adminId)->count();

        return max(1, min($accounts, GoogleAccount::MAX_PER_USER)) * self::MAX_EVENTS;
    }

    /**
     * Whether this admin has anything at all to draw.
     *
     * ⚠️ ASKED BEFORE THE DETAILS MENU OFFERS THE SWITCH. A control that can
     * only ever change nothing is a control that looks broken, so a reader who
     * has connected no account is not offered one.
     *
     * @param int $adminId
     * @return bool
     */
    public function isConnected(int $adminId): bool
    {
        if ($adminId <= 0) {
            return false;
        }

        return GoogleAccount::query()->where('user_id', $adminId)->exists();
    }
}
