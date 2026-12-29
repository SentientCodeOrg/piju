<?php

namespace App\Services\Google;

use App\Contracts\HostClock;
use App\Models\GoogleAccount;
use App\Models\GoogleCalendar;
use App\Models\GoogleEvent;
use DateTimeZone;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Refill the cache one account's calendar is drawn from.
 *
 * ⚠️ NOTHING ON A PAGE RENDER EVER CALLS THIS. A calendar that fetched from
 * Google while drawing would put a third-party HTTP call on the hot path of the
 * product's busiest screen, and one slow response would hang My Tasks for
 * everybody who has connected. The grid reads `task_google_events` and nothing
 * else; this runs from the scheduler, or from the reader pressing Refresh.
 *
 * ⚠️ A FAILURE LEAVES THE PREVIOUS EVENTS ON THE GRID. Stale is better than
 * empty: a reader whose Google is down should see this morning's meetings drawn
 * from ten minutes ago, not an empty week that looks like a free day.
 *
 * @package App\Services\Google
 */
final class GoogleCalendarSync
{
    /**
     * @param HostClock $clock Whose day it is. The columns hold wall clock, so
     *        this is what decides which hour a meeting is written down as.
     */
    public function __construct(private readonly HostClock $clock)
    {
    }

    /**
     * How far back the window reaches.
     *
     * ⚠️ THE GRID CAN BE SCROLLED BACKWARDS, which is the only reason this is
     * not zero. A reader looking at last month wants the meetings that were in
     * it; a reader looking at last year is reading history, and history is what
     * Google Calendar itself is for.
     */
    public const WINDOW_BACK_MONTHS = 1;

    /** How far ahead. Six months is further than anyone plans on this screen. */
    public const WINDOW_FORWARD_MONTHS = 6;

    /**
     * Sync every account that can be synced.
     *
     * ⚠️ ONE ACCOUNT'S FAILURE IS NOT THE RUN'S. This is called from a
     * scheduled command; a revoked grant on one reader must not stop the other
     * eleven from being refreshed.
     *
     * @return array{accounts: int, events: int, failed: int}
     */
    public function syncAll(): array
    {
        $summary = ['accounts' => 0, 'events' => 0, 'failed' => 0];

        GoogleAccount::query()->orderBy('id')->each(
            function (GoogleAccount $account) use (&$summary): void {
                $summary['accounts']++;

                try {
                    $summary['events'] += $this->syncAccount($account);
                } catch (Throwable $e) {
                    $summary['failed']++;
                    $this->recordError($account, $e->getMessage());
                }
            }
        );

        return $summary;
    }

    /**
     * Refill one account.
     *
     * @param GoogleAccount $account
     * @return int How many events are now cached for it.
     * @throws GoogleGrantRevoked Cleared and recorded before it is rethrown, so
     *         a caller that only wants to report it need not repeat the work.
     * @throws \RuntimeException On a transient failure worth retrying.
     */
    public function syncAccount(GoogleAccount $account): int
    {
        try {
            $accessToken = GoogleCalendarOAuth::accessToken($account);
            $this->refreshCalendars($account, $accessToken);
        } catch (GoogleTokenUnreadable $e) {
            // ⚠️ CAUGHT BEFORE ITS PARENT, AND IT DESTROYS NOTHING. Google was
            // never asked here — we simply could not open our own copy of the
            // grant, which after an APP_KEY rotation is true of every account
            // in the instance at once. Treating that as a revocation ran
            // revoke() over all of them within one cron tick: NULL written
            // across intact ciphertext, every cached meeting deleted, and
            // restoring the old key afterwards recovering nothing, because the
            // column it would have decrypted was already gone. So this arm
            // records the reason and leaves both the column and the events
            // exactly where they are; put the right key back and the next run
            // succeeds as though nothing happened.
            $this->recordError($account, $e->getMessage());

            throw $e;
        } catch (GoogleGrantRevoked $e) {
            // ⚠️ THE TOKEN IS CLEARED, NOT THE ACCOUNT. The reader still needs
            // to see WHICH account went quiet, and its calendars still hold the
            // choices they made about which of them to draw.
            $this->revoke($account, $e->getMessage());

            throw $e;
        } catch (Throwable $e) {
            // A 5xx, a 429, a timeout. Recorded here and not only by the sweep,
            // because `last_error_at` is what throttles the reader's Refresh
            // ({@see GoogleCalendarConnection::mayRefresh()}).
            $this->recordError($account, $e->getMessage());

            throw $e;
        }

        // ⚠️ THE READER'S ZONE, NOT THE INSTANCE'S, and that is the whole of
        // this bug. `google_events` holds a DATE and a TIME with no offset —
        // wall clock — so whatever zone the conversion lands in is silently the
        // one the grid then draws. `config('app.timezone')` is UTC here (it was
        // Europe/Rome in Sentient OS, where every reader was in one office), so
        // a 14:30 meeting in Rome was stored as 12:30 and drawn at 12:30, with
        // nothing on the screen or in the row to say which zone it meant.
        //
        // ⚠️ ONE ACCOUNT BELONGS TO EXACTLY ONE PERSON — `google_accounts.user_id`
        // — even though that person may now hold several accounts. There is
        // still exactly one right answer per account and no ambiguity to
        // resolve about whose clock this is. See App\Support\Clock.
        $timezone = $this->clock->timezoneFor((int) $account->user_id);
        [$from, $to] = self::window($timezone);

        $stored = 0;
        $failures = [];

        $calendars = $account->calendars()->where('is_shown', true)->orderBy('id')->get();

        foreach ($calendars as $calendar) {
            try {
                $stored += $this->syncCalendar($account, $calendar, $accessToken, $timezone, $from, $to);
            } catch (GoogleGrantRevoked $e) {
                $this->revoke($account, $e->getMessage());

                throw $e;
            } catch (Throwable $e) {
                // ⚠️ ONE CALENDAR'S FAILURE LEAVES ITS OWN CACHED ROWS ALONE
                // and does not touch the others. A team calendar Google is
                // rate-limiting must not empty the reader's own.
                $failures[] = $calendar->summary . ': ' . $e->getMessage();
            }
        }

        // Rows belonging to a calendar that has since been un-ticked, or that
        // Google no longer lists at all.
        $this->pruneUnshown($account);

        $account->forceFill([
            'sync_window_from' => $from->format('Y-m-d'),
            'sync_window_to' => $to->format('Y-m-d'),
            'last_synced_at' => Carbon::now(),
            'last_error' => $failures === [] ? null : mb_substr(implode('; ', $failures), 0, 255),
            'last_error_at' => $failures === [] ? null : Carbon::now(),
        ])->save();

        return $stored;
    }

    /**
     * The window every fetch is bounded by.
     *
     * @param DateTimeZone|null $timezone Whose midnights the edges are. Null is
     *        the instance's, which is only right when there is no reader to ask.
     * @return array{0: Carbon, 1: Carbon}
     */
    public static function window(?DateTimeZone $timezone = null): array
    {
        // The edges are the reader's midnights for the same reason the events
        // are: a window built on the server's day asks Google for a span that
        // starts and ends in the wrong hours. It is a month either side, so
        // this is tidiness rather than the bug above — but the two must not
        // disagree about whose day it is.
        $now = $timezone === null ? Carbon::now() : Carbon::now($timezone);

        return [
            $now->copy()->subMonths(self::WINDOW_BACK_MONTHS)->startOfDay(),
            $now->copy()->addMonths(self::WINDOW_FORWARD_MONTHS)->endOfDay(),
        ];
    }

    /**
     * Re-read which calendars this account holds.
     *
     * ⚠️ `is_shown` SURVIVES. It is the reader's answer, not Google's, and a
     * sync that reset it would un-hide the twelve holiday calendars every
     * fifteen minutes.
     *
     * ⚠️ A CALENDAR SEEN HERE FOR THE FIRST TIME IS SHOWN ONLY WHEN IT IS
     * `primary` — NEVER ON `selected` ALONE, and that is the opposite of
     * {@see GoogleCalendarConnection::seedCalendars()} on purpose. At connect
     * time Google's `selected` set is one the reader themselves just curated
     * on the consent screen, so seeding from it is right there. HERE, on a
     * later sync, `selected: true` can arrive on a calendar the reader never
     * asked for at all: Google marks a newly-SHARED calendar selected by
     * default, so anyone who knows this reader's Google address could push a
     * calendar onto their grid with an attacker-chosen title, description,
     * location, organiser and conference link, and up to thousands of events
     * — simply by sharing it with them. `primary` cannot be forged by a
     * stranger's share, so it is the only thing this method trusts to turn a
     * calendar on unasked. A reader who actually wants a newly-shared calendar
     * still gets it — by ticking it on the settings page, the same way any
     * other calendar is turned on.
     *
     * @param GoogleAccount $account
     * @param string $accessToken
     * @return void
     */
    private function refreshCalendars(GoogleAccount $account, string $accessToken): void
    {
        $items = GoogleCalendarClient::calendarList($accessToken);

        if ($items === []) {
            return;
        }

        $seen = [];

        foreach ($items as $item) {
            $id = (string) ($item['id'] ?? '');

            if ($id === '' || ($item['deleted'] ?? false) === true) {
                continue;
            }

            $seen[] = $id;

            $existing = GoogleCalendar::query()
                ->where('account_id', $account->id)
                ->where('google_calendar_id', $id)
                ->first();

            $shape = [
                'summary' => mb_substr((string) ($item['summary'] ?? $id), 0, 255),
                'color' => self::colour($item['backgroundColor'] ?? null),
                'is_primary' => ($item['primary'] ?? false) === true,
            ];

            if ($existing instanceof GoogleCalendar) {
                $existing->forceFill($shape)->save();

                continue;
            }

            GoogleCalendar::create($shape + [
                'account_id' => $account->id,
                'google_calendar_id' => $id,
                // ⚠️ `primary` ONLY — see the method docblock. `selected` is
                // Google's, not the reader's, and on a calendar appearing for
                // the first time on a LATER sync it can be true because
                // somebody else just shared it with them, not because they
                // chose it.
                'is_shown' => ($item['primary'] ?? false) === true,
            ]);
        }

        // A calendar the reader deleted or unsubscribed from in Google. Its
        // events go with it — they cannot be refreshed and nothing will ever
        // remove them otherwise.
        $gone = GoogleCalendar::query()
            ->where('account_id', $account->id)
            ->whereNotIn('google_calendar_id', $seen)
            ->pluck('id')
            ->all();

        if ($gone !== []) {
            GoogleEvent::query()->whereIn('calendar_id', $gone)->delete();
            GoogleCalendar::query()->whereIn('id', $gone)->delete();
        }
    }

    /**
     * Replace one calendar's cached window.
     *
     * @param GoogleAccount $account
     * @param GoogleCalendar $calendar
     * @param string $accessToken
     * @param DateTimeZone $timezone
     * @param Carbon $from
     * @param Carbon $to
     * @return int
     */
    private function syncCalendar(
        GoogleAccount $account,
        GoogleCalendar $calendar,
        string $accessToken,
        DateTimeZone $timezone,
        Carbon $from,
        Carbon $to
    ): int {
        $items = GoogleCalendarClient::events(
            $accessToken,
            (string) $calendar->google_calendar_id,
            $from->toRfc3339String(),
            $to->toRfc3339String()
        );

        $rows = [];
        $now = Carbon::now()->format('Y-m-d H:i:s');

        foreach ($items as $item) {
            $row = GoogleEventNormaliser::from($item, $timezone);

            if ($row === null) {
                continue;
            }

            $rows[] = $row + [
                'account_id' => $account->id,
                'calendar_id' => $calendar->id,
                'created_at' => $now,
                'updated_at' => $now,
            ];
        }

        // ⚠️ REPLACE, NOT MERGE, AND IN ONE TRANSACTION. A meeting that was
        // cancelled is simply absent from the answer — there is no tombstone to
        // match against — so anything that survives a fetch it was not in is a
        // meeting drawn on a day it is not happening. The transaction is what
        // stops a reader loading the page in the gap and seeing an empty week.
        DB::transaction(function () use ($calendar, $rows): void {
            GoogleEvent::query()->where('calendar_id', $calendar->id)->delete();

            foreach (array_chunk($rows, 200) as $chunk) {
                DB::table('google_events')->insert($chunk);
            }
        });

        return count($rows);
    }

    /**
     * Drop events whose calendar is no longer drawn.
     *
     * @param GoogleAccount $account
     * @return void
     */
    private function pruneUnshown(GoogleAccount $account): void
    {
        $hidden = $account->calendars()->where('is_shown', false)->pluck('id')->all();

        if ($hidden !== []) {
            GoogleEvent::query()->whereIn('calendar_id', $hidden)->delete();
        }
    }

    /**
     * Record a terminal failure, clear the token behind it, and drop the
     * meetings that token was the permission to hold.
     *
     * ⚠️ THE CACHED EVENTS GO. `invalid_grant` is what Google answers once the
     * reader has withdrawn this application in their own Google security
     * settings — the one place that permission can be taken back, as the
     * settings page and the privacy policy both say. Until this deleted them,
     * withdrawing it changed nothing here: every event stayed in
     * `google_events` for ever, and that is not a list of dates. It is meeting
     * titles, descriptions, locations, organisers, conference links and up to
     * sixty attendees per meeting WITH THEIR EMAIL ADDRESSES — other people's
     * personal data, held on a consent that had just ended, with no screen
     * anywhere offering to remove it.
     *
     * ⚠️ THE CALENDARS AND THE ACCOUNT ROW STAY, AND THAT IS NOT AN OVERSIGHT.
     * Google answers `invalid_grant` for an EXPIRED token as readily as for a
     * withdrawn one — a consent screen still in Testing expires every refresh
     * token after seven days — and this method cannot tell the two apart. A
     * reader whose grant lapsed on Friday must not come back on Monday to
     * re-tick twelve calendars, so their choices survive; what does not
     * survive is the content. The rows come back on the next successful sync.
     *
     * ⚠️ NOT `GoogleCalendarConnection::wipe()`, which takes the calendars too.
     * That is right for a DISCONNECT, where the reader is asking for the
     * account to be gone; it is wrong here, where they may only have been away
     * a week.
     *
     * @param GoogleAccount $account
     * @param string $message
     * @return void
     */
    private function revoke(GoogleAccount $account, string $message): void
    {
        DB::transaction(function () use ($account, $message): void {
            GoogleEvent::query()->where('account_id', $account->id)->delete();

            $account->forceFill([
                'refresh_token' => null,
                'last_error' => mb_substr($message, 0, 255),
                'last_error_at' => Carbon::now(),
            ])->save();
        });
    }

    /**
     * Record a failure worth retrying.
     *
     * @param GoogleAccount $account
     * @param string $message
     * @return void
     */
    private function recordError(GoogleAccount $account, string $message): void
    {
        $account->forceFill([
            'last_error' => mb_substr($message, 0, 255),
            'last_error_at' => Carbon::now(),
        ])->save();
    }

    /**
     * Google's calendar colour, if it is one.
     *
     * @param mixed $raw
     * @return string|null
     */
    private static function colour($raw): ?string
    {
        return is_string($raw) && preg_match('/^#[0-9a-fA-F]{6}$/', $raw) === 1 ? $raw : null;
    }
}
