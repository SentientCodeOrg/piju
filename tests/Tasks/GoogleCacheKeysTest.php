<?php

namespace SentientOS\Tests\Tasks;

use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The Google cache is fastened to the account it was fetched with.
 *
 * ⚠️ THIS FILE ASKS THE DATABASE, NOT A SERVICE, and that is the whole point of
 * it. Every rule below was true of the application code before the constraints
 * existed — `GoogleCalendarSync` never meant to write an orphan and nothing
 * ever meant to pair one reader's account with another reader's calendar — and
 * it was true by habit, so a backfill script, an account merge or a "move this
 * event to my other account" feature would have broken it without failing
 * anything. Rows go in through `DB::table()` rather than through the models
 * for the same reason: a test that could only reach the schema through the
 * code that already behaves is a test of the code, not of the schema.
 *
 * See 2026_09_07_140000_a_cached_meeting_cannot_outlive_the_account_it_came_from.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=googkeys php vendor/bin/phpunit tests/Tasks/GoogleCacheKeysTest.php
 */
final class GoogleCacheKeysTest extends TestCase
{
    /**
     * ⚠️ THE ORPHAN THE SYNC USED TO BE ABLE TO WRITE. `refreshCalendars()`
     * creates calendar rows after a round trip to Google, so a disconnect
     * landing inside that window used to leave a row keyed to an id nothing
     * points at — unreachable by `detach()` and by `TaskPurgeService`, both of
     * which find children through the parent's ids, and invisible to
     * `AccountDeletion::prove()`, which walks person-named columns only.
     */
    public function test_a_calendar_cannot_name_an_account_that_is_not_there(): void
    {
        $this->expectException(QueryException::class);

        $this->calendar(404_404, 'ghost@example.test');
    }

    /**
     * ⚠️ THE FORGERY OF FAULT TWO. `GoogleEvent::scopeInWindowFor()` and
     * `GoogleEventDetail::for()` scope `account_id` to the reader and leave
     * `calendar_id` unscoped across the whole instance — safe only while an
     * event's calendar belongs to its own account. One row pairing A's account
     * with B's calendar hands A the name and colour of B's calendar and lets B
     * decide whether A's meeting is drawn. It is the composite key that refuses
     * this; a plain `calendar_id` foreign key would have accepted it, because
     * the calendar it names does exist.
     */
    public function test_an_event_cannot_pair_one_readers_account_with_another_readers_calendar(): void
    {
        $mine = $this->account(801, 'mine@example.test');
        $theirs = $this->account(802, 'theirs@example.test');
        $theirCalendar = $this->calendar($theirs, 'theirs@example.test');

        $this->expectException(QueryException::class);

        $this->event($mine, $theirCalendar, 'evt-forged');
    }

    /** The same rule from the other side: the calendar has to exist at all. */
    public function test_an_event_cannot_name_a_calendar_that_is_not_there(): void
    {
        $account = $this->account(803, 'reader@example.test');

        $this->expectException(QueryException::class);

        $this->event($account, 404_404, 'evt-nowhere');
    }

    /**
     * ⚠️ AND THE CASCADE IS WHAT MAKES THE ERASURE TRUE RATHER THAN REPORTED.
     * `TaskPurgeService::OWNED_CHAINS` still deletes these children explicitly —
     * it is what puts them in the counts `piju:erase-account` prints — but it
     * is belt-and-braces now: the rows go with the account whether anything
     * remembered to name them or not.
     */
    public function test_deleting_an_account_takes_its_calendars_and_its_meetings_with_it(): void
    {
        $account = $this->account(804, 'leaver@example.test');
        $calendar = $this->calendar($account, 'leaver@example.test');
        $this->event($account, $calendar, 'evt-dentist');

        DB::table('google_accounts')->where('id', $account)->delete();

        $this->assertSame(0, DB::table('google_calendars')->where('account_id', $account)->count());
        $this->assertSame(0, DB::table('google_events')->where('account_id', $account)->count());
    }

    /**
     * A calendar the reader unsubscribed from in Google. `refreshCalendars()`
     * deletes its events by hand first; this is what happens when something
     * forgets to.
     */
    public function test_deleting_a_calendar_takes_its_meetings_with_it(): void
    {
        $account = $this->account(805, 'reader@example.test');
        $kept = $this->calendar($account, 'kept@example.test');
        $dropped = $this->calendar($account, 'dropped@example.test');

        $this->event($account, $kept, 'evt-kept');
        $this->event($account, $dropped, 'evt-dropped');

        DB::table('google_calendars')->where('id', $dropped)->delete();

        $this->assertSame(
            ['evt-kept'],
            DB::table('google_events')->where('account_id', $account)->pluck('google_event_id')->all()
        );
    }

    // -------------------------------------------------------------- helpers

    /**
     * @param int $userId `google_accounts.user_id` carries no foreign key of
     *        its own, so the person need not exist for these rules to hold.
     * @param string $email
     * @return int
     */
    private function account(int $userId, string $email): int
    {
        return (int) DB::table('google_accounts')->insertGetId([
            'user_id' => $userId,
            'account_email' => $email,
            'refresh_token' => 'refresh-' . $userId,
            'scope' => '',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /**
     * @param int $accountId
     * @param string $googleCalendarId
     * @return int
     */
    private function calendar(int $accountId, string $googleCalendarId): int
    {
        return (int) DB::table('google_calendars')->insertGetId([
            'account_id' => $accountId,
            'google_calendar_id' => $googleCalendarId,
            'summary' => 'Primary',
            'is_primary' => true,
            'is_shown' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /**
     * @param int $accountId
     * @param int $calendarId
     * @param string $googleEventId
     * @return void
     */
    private function event(int $accountId, int $calendarId, string $googleEventId): void
    {
        DB::table('google_events')->insert([
            'account_id' => $accountId,
            'calendar_id' => $calendarId,
            'google_event_id' => $googleEventId,
            'title' => 'Quarterly review',
            'start_date' => '2026-09-07',
            'end_date' => '2026-09-07',
            'all_day' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }
}
