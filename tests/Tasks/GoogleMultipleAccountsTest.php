<?php

namespace SentientOS\Tests\Tasks;

use App\Casts\EncryptedCredential;
use App\Models\GoogleAccount;
use App\Models\GoogleCalendar;
use App\Models\GoogleEvent;
use App\Models\User;
use App\Services\Google\GoogleAccountLimitReached;
use App\Services\Google\GoogleCalendarConnection;
use App\Services\Google\GoogleCalendarReader;
use App\Services\Google\GoogleCalendarSync;
use App\Services\Google\GoogleEventDetail;
use App\Services\Google\GoogleGrantRevoked;
use App\Services\Google\GoogleTokenUnreadable;
use App\Services\TaskPurgeService;
use Illuminate\Encryption\Encrypter;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * A reader may link more than one Google account.
 *
 * ⚠️ IDENTITY IS THE EMAIL, NOT THE READER — see the migration's docblock and
 * {@see GoogleCalendarConnection::attach()}. Reconnecting the SAME email
 * updates that row in place; a DIFFERENT one adds a row; an empty one (a
 * service account, or a grant with no primary calendar) can never make a
 * SECOND email-less row for one reader. Every test below that exercises
 * `attach()` goes through the real HTTP calls it makes, faked per
 * authorisation code rather than per test, because Google is faked ONCE per
 * test method — see {@see fakeGoogleByCode()}.
 *
 * ⚠️ EVERYTHING ELSE IN THIS FILE ASSUMES `GoogleCalendarConnectTest` ALREADY
 * COVERS THE NONCE DANCE. This file is about which ROW a connect, a
 * disconnect, a refresh or a `setShown` reaches once a reader can hold more
 * than one — attaching by calling {@see GoogleCalendarConnection::attach()}
 * directly, rather than walking `/connect` and `/callback` again for every
 * case.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=multigoog php vendor/bin/phpunit tests/Tasks/GoogleMultipleAccountsTest.php
 */
final class GoogleMultipleAccountsTest extends TestCase
{
    private User $reader;
    private User $colleague;
    private GoogleCalendarConnection $connection;

    protected function setUp(): void
    {
        parent::setUp();

        $this->reader = $this->admin('reader');
        $this->colleague = $this->admin('colleague');
        $this->connection = app(GoogleCalendarConnection::class);

        // The client is the environment's, not a setting — see
        // GoogleCalendarSettings. Needed by the artisan command's own guard
        // and by `attach()`'s form post, which reads it whether or not
        // anything actually checks it is real.
        config([
            'services.google.client_id' => 'client-id.apps.googleusercontent.com',
            'services.google.client_secret' => 'client-secret',
        ]);
    }

    // -------------------------------------------------------------- attach()

    public function test_a_second_different_email_adds_a_row_and_leaves_the_first_accounts_calendars_alone(): void
    {
        $this->fakeGoogleByCode([
            'code-a' => ['email' => 'a@example.test'],
            'code-b' => ['email' => 'b@example.test'],
        ]);

        $accountA = $this->connection->attach((int) $this->reader->id, 'code-a', self::REDIRECT);

        // The reader chose something about A's calendars, so a wipe by the
        // second connect would be visible.
        $calendarA = GoogleCalendar::query()->where('account_id', $accountA->id)->firstOrFail();
        $calendarA->forceFill(['is_shown' => false])->save();

        $accountB = $this->connection->attach((int) $this->reader->id, 'code-b', self::REDIRECT);

        $this->assertNotSame($accountA->id, $accountB->id, 'a different email updated the first row instead of adding one');
        $this->assertSame(2, GoogleAccount::query()->where('user_id', $this->reader->id)->count());
        $this->assertSame('a@example.test', $accountA->fresh()->account_email);
        $this->assertSame('b@example.test', $accountB->account_email);

        $calendarA->refresh();
        $this->assertFalse((bool) $calendarA->is_shown, "connecting a second account wiped the first account's calendar choice");
        $this->assertSame(1, GoogleCalendar::query()->where('account_id', $accountA->id)->count());
    }

    public function test_reconnecting_the_same_email_updates_in_place_keeps_is_shown_and_does_not_duplicate(): void
    {
        $this->fakeGoogleByCode([
            'code-a' => ['email' => 'a@example.test', 'refresh' => 'refresh-a1'],
            'code-a-again' => ['email' => 'a@example.test', 'refresh' => 'refresh-a2'],
        ]);

        $account = $this->connection->attach((int) $this->reader->id, 'code-a', self::REDIRECT);
        $calendar = GoogleCalendar::query()->where('account_id', $account->id)->firstOrFail();
        $calendar->forceFill(['is_shown' => false])->save();

        // A reader whose refresh token merely expired, or who revoked and
        // re-granted, gets a NEW code from Google for the SAME account.
        $again = $this->connection->attach((int) $this->reader->id, 'code-a-again', self::REDIRECT);

        $this->assertSame($account->id, $again->id, 'reconnecting the same email created a new row');
        $this->assertSame(1, GoogleAccount::query()->where('user_id', $this->reader->id)->count());
        $this->assertSame('refresh-a2', $again->refresh_token, 'the reconnect did not replace the stored grant');
        $this->assertSame(
            1,
            GoogleCalendar::query()->where('account_id', $account->id)->count(),
            'the reconnect duplicated the calendar row instead of matching it'
        );

        $calendar->refresh();
        $this->assertFalse((bool) $calendar->is_shown, 'is_shown was reset by the reconnect');
    }

    /**
     * ⚠️ A `''` EMAIL CANNOT BE TOLD APART FROM ANOTHER `''`. A service
     * account, or a grant with no primary calendar, always resolves to the
     * same empty string — the partial unique index excludes these rows from
     * the database's own constraint entirely, so it is
     * {@see GoogleCalendarConnection::attach()}'s own lookup, not Postgres,
     * that must never let a second one through for one reader.
     */
    public function test_a_grant_resolving_to_an_empty_email_never_makes_a_second_email_less_row(): void
    {
        $sharedCalendar = [['id' => 'shared@resource.test', 'summary' => 'Shared room', 'primary' => false, 'selected' => true]];

        $this->fakeGoogleByCode([
            'code-1' => ['email' => '', 'refresh' => 'refresh-svc-1', 'calendars' => $sharedCalendar],
            'code-2' => ['email' => '', 'refresh' => 'refresh-svc-2', 'calendars' => $sharedCalendar],
        ]);

        $first = $this->connection->attach((int) $this->reader->id, 'code-1', self::REDIRECT);
        $this->assertSame('', $first->account_email);

        $second = $this->connection->attach((int) $this->reader->id, 'code-2', self::REDIRECT);

        $this->assertSame($first->id, $second->id, 'a second grant with no primary calendar made a second email-less row');
        $this->assertSame(
            1,
            GoogleAccount::query()->where('user_id', $this->reader->id)->where('account_email', '')->count()
        );
        $this->assertSame('refresh-svc-2', $second->refresh_token);
    }

    /**
     * ⚠️ NOTHING IS WRITTEN — NOT THE ACCOUNT, NOT A CALENDAR. The exchange
     * and the calendar listing cannot be skipped (that is how the email is
     * found), but the cap is checked before the first `save()`.
     */
    public function test_the_cap_refuses_the_next_connect_and_writes_nothing(): void
    {
        for ($i = 1; $i <= GoogleAccount::MAX_PER_USER; $i++) {
            $this->attachFor($this->reader, "existing{$i}@example.test");
        }

        $this->assertSame(GoogleAccount::MAX_PER_USER, $this->connection->countForAdmin((int) $this->reader->id));

        $this->fakeGoogleByCode(['code-6' => ['email' => 'sixth@example.test']]);

        $calendarsBefore = GoogleCalendar::query()->count();

        try {
            $this->connection->attach((int) $this->reader->id, 'code-6', self::REDIRECT);
            $this->fail('Expected GoogleAccountLimitReached to be thrown at the cap.');
        } catch (GoogleAccountLimitReached) {
            // expected
        }

        $this->assertSame(GoogleAccount::MAX_PER_USER, GoogleAccount::query()->where('user_id', $this->reader->id)->count());
        $this->assertSame(0, GoogleAccount::query()->where('account_email', 'sixth@example.test')->count());
        $this->assertSame($calendarsBefore, GoogleCalendar::query()->count(), 'a refused sixth account still wrote a calendar row');
    }

    /**
     * ⚠️ THE CAP MUST NEVER REFUSE A RECONNECT. `GoogleAccountLimitReached` is
     * thrown only when `upsertAccount()` would be inserting a NEW row — see
     * its docblock — and a reader sitting EXACTLY at
     * {@see GoogleAccount::MAX_PER_USER} still has to be able to answer a
     * fresh consent screen for one of the five accounts they already hold, a
     * refresh token that merely expired being the ordinary reason to.
     */
    public function test_a_reader_at_the_cap_can_still_reconnect_an_account_they_already_hold(): void
    {
        $accounts = [];

        for ($i = 1; $i <= GoogleAccount::MAX_PER_USER; $i++) {
            $accounts[] = $this->attachFor($this->reader, "existing{$i}@example.test");
        }

        $this->assertSame(GoogleAccount::MAX_PER_USER, $this->connection->countForAdmin((int) $this->reader->id));

        $target = $accounts[2];

        $this->fakeGoogleByCode([
            'code-reconnect' => ['email' => $target->account_email, 'refresh' => 'refresh-reconnected'],
        ]);

        $again = $this->connection->attach((int) $this->reader->id, 'code-reconnect', self::REDIRECT);

        $this->assertSame($target->id, $again->id, 'the cap refused a reconnect of an account the reader already holds');
        $this->assertSame(
            GoogleAccount::MAX_PER_USER,
            GoogleAccount::query()->where('user_id', $this->reader->id)->count(),
            'a reconnect at the cap somehow added a row'
        );
        $this->assertSame('refresh-reconnected', $again->refresh_token);
    }

    // ------------------------------------------------------------ detach()

    public function test_disconnecting_one_account_leaves_the_others_calendars_and_cached_events_untouched(): void
    {
        $kept = $this->attachFor($this->reader, 'kept@example.test');
        $removed = $this->attachFor($this->reader, 'removed@example.test');

        $keptCalendar = GoogleCalendar::query()->where('account_id', $kept->id)->firstOrFail();
        $removedCalendar = GoogleCalendar::query()->where('account_id', $removed->id)->firstOrFail();

        $this->event($kept->id, $keptCalendar->id, 'evt-kept', 'Kept meeting');
        $this->event($removed->id, $removedCalendar->id, 'evt-removed', 'Removed meeting');

        $this->actingAs($this->reader)
            ->post('/account/google-calendar/disconnect', ['account' => (int) $removed->id]);

        $this->assertSame(0, GoogleAccount::query()->where('id', $removed->id)->count());
        $this->assertSame(0, GoogleCalendar::query()->where('account_id', $removed->id)->count());
        $this->assertSame(0, GoogleEvent::query()->where('account_id', $removed->id)->count());

        $this->assertSame(1, GoogleAccount::query()->where('id', $kept->id)->count());
        $this->assertSame(1, GoogleCalendar::query()->where('id', $keptCalendar->id)->where('is_shown', true)->count());
        $this->assertSame(1, GoogleEvent::query()->where('calendar_id', $keptCalendar->id)->count());
    }

    /**
     * ⚠️ THE SECURITY CASE. `account` rides in the POST body and is re-scoped
     * to the signed-in reader inside {@see GoogleCalendarConnection::forAdminAccount()}
     * — a colleague's real account id, posted by the reader, must be the same
     * silent no-op as an id that does not exist at all.
     */
    public function test_a_disconnect_or_refresh_naming_a_colleagues_account_id_changes_nothing(): void
    {
        $theirs = $this->attachFor($this->colleague, 'colleague@example.test');
        $theirCalendar = GoogleCalendar::query()->where('account_id', $theirs->id)->firstOrFail();

        Http::fake(); // Nothing here should ever reach Google.

        $this->actingAs($this->reader)
            ->post('/account/google-calendar/disconnect', ['account' => (int) $theirs->id]);

        $this->assertSame(1, GoogleAccount::query()->where('id', $theirs->id)->count(), "a colleague's account id disconnected it");
        $this->assertSame(1, GoogleCalendar::query()->where('id', $theirCalendar->id)->count());

        $this->actingAs($this->reader)
            ->post('/account/google-calendar/refresh', ['account' => (int) $theirs->id]);

        $theirs->refresh();
        $this->assertNull($theirs->last_synced_at, "a colleague's account was refreshed by a posted id that was not the caller's");
        Http::assertNothingSent();
    }

    // ------------------------------------------------------------ setShown()

    /**
     * ⚠️ TWO THINGS AT ONCE, BOTH FROM THE CONTRACT. The posted ids are
     * re-scoped across EVERY account the reader holds (not just one), and
     * every calendar of theirs — on any of their accounts — that was not
     * named is switched off, its cached events gone with it at once.
     */
    public function test_setshown_rescopes_across_every_account_and_a_colleagues_calendar_cannot_be_switched_on(): void
    {
        $accountA = $this->attachFor($this->reader, 'a@example.test');
        $accountB = $this->attachFor($this->reader, 'b@example.test');
        $colleagueAccount = $this->attachFor($this->colleague, 'colleague@example.test');

        $calA = GoogleCalendar::query()->where('account_id', $accountA->id)->firstOrFail();
        $calB = GoogleCalendar::query()->where('account_id', $accountB->id)->firstOrFail();
        $calColleague = GoogleCalendar::query()->where('account_id', $colleagueAccount->id)->firstOrFail();

        $calA->forceFill(['is_shown' => false])->save();
        $calB->forceFill(['is_shown' => false])->save();
        $calColleague->forceFill(['is_shown' => false])->save();

        // A calendar of the reader's OWN, shown today, that the payload below
        // does not name — the "everything not named is switched off" half.
        $unnamed = GoogleCalendar::create([
            'account_id' => $accountA->id,
            'google_calendar_id' => 'unnamed@example.test',
            'summary' => 'Unnamed',
            'is_primary' => false,
            'is_shown' => true,
        ]);
        $this->event($accountA->id, $unnamed->id, 'evt-unnamed', 'Should disappear at once');

        $this->actingAs($this->reader)->post('/account/google-calendar/calendars', [
            'calendars' => [(int) $calA->id, (int) $calB->id, (int) $calColleague->id],
        ]);

        $this->assertTrue((bool) $calA->refresh()->is_shown);
        $this->assertTrue((bool) $calB->refresh()->is_shown);
        $this->assertFalse((bool) $calColleague->refresh()->is_shown, "a colleague's calendar id posted by the reader switched it on");

        $unnamed->refresh();
        $this->assertFalse((bool) $unnamed->is_shown, 'a calendar left off the payload stayed on');
        $this->assertSame(0, GoogleEvent::query()->where('calendar_id', $unnamed->id)->count(), 'its cached events survived being switched off');
    }

    // -------------------------------------------------------- reading chips

    public function test_chips_draws_from_both_accounts_one_reader_holds(): void
    {
        $accountA = $this->attachFor($this->reader, 'a@example.test');
        $accountB = $this->attachFor($this->reader, 'b@example.test');

        $calA = GoogleCalendar::query()->where('account_id', $accountA->id)->firstOrFail();
        $calB = GoogleCalendar::query()->where('account_id', $accountB->id)->firstOrFail();

        $this->event($accountA->id, $calA->id, 'evt-a', 'From A');
        $this->event($accountB->id, $calB->id, 'evt-b', 'From B');

        $chips = app(GoogleCalendarReader::class)->chips((int) $this->reader->id, '2026-09-01', '2026-09-30', '(Busy)');

        $this->assertSame(['From A', 'From B'], array_column($chips, 'title'));
    }

    /**
     * ⚠️ ONE MEETING, TWO CALENDAR_IDS, ONE CHIP. `uq_google_event` is
     * `(calendar_id, google_event_id)`, not `google_event_id` alone, so a
     * reader invited on BOTH of their linked addresses caches this same
     * meeting twice. {@see GoogleCalendarReader::chips()} has to fold that
     * back into one chip, and {@see GoogleEventDetail::for()} has to open the
     * SAME row the chip was drawn from — a panel that disagreed with the chip
     * it was opened from would show the wrong calendar and colour for the
     * meeting the reader just clicked.
     */
    public function test_chips_dedupes_one_meeting_shared_by_two_accounts_and_the_panel_agrees_with_the_chip(): void
    {
        $accountA = $this->attachFor($this->reader, 'a@example.test');
        $accountB = $this->attachFor($this->reader, 'b@example.test');

        $calA = GoogleCalendar::query()->where('account_id', $accountA->id)->firstOrFail();
        $calB = GoogleCalendar::query()->where('account_id', $accountB->id)->firstOrFail();

        // The SAME Google event id, once per calendar_id — exactly what an
        // invite to both of one reader's addresses caches.
        $this->event($accountA->id, $calA->id, 'evt-shared', 'From A');
        $this->event($accountB->id, $calB->id, 'evt-shared', 'From B');

        $lowest = GoogleEvent::query()->where('google_event_id', 'evt-shared')->orderBy('id')->firstOrFail();

        $chips = app(GoogleCalendarReader::class)->chips((int) $this->reader->id, '2026-09-01', '2026-09-30', '(Busy)');

        $this->assertCount(1, $chips, 'the same meeting cached under two accounts drew two chips');
        $this->assertSame($lowest->title, $chips[0]['title'], 'the surviving chip was not the lowest row id');

        $detail = app(GoogleEventDetail::class)->for((int) $this->reader->id, 'evt-shared', '(Busy)');

        $this->assertNotNull($detail);
        $this->assertSame($chips[0]['title'], $detail['title'], "the panel disagreed with the chip about which copy of 'evt-shared' this is");
    }

    // ------------------------------------------------------------- syncing

    /**
     * ⚠️ ONE ACCOUNT'S FAILURE IS NOT THE RUN'S, and that now includes two
     * accounts belonging to the SAME reader — a work inbox does not go stale
     * because a personal one's grant was revoked.
     */
    public function test_syncall_walks_every_account_and_one_failing_does_not_stop_the_other(): void
    {
        // ⚠️ THE BROKEN ACCOUNT GOES FIRST, DELIBERATELY. `syncAll()` walks
        // `GoogleAccount::query()->orderBy('id')`, so attaching the good
        // account first (as this test used to) put the failure LAST every
        // time — which would pass even if a thrown account aborted the whole
        // loop, because there was never anything left in it to skip. Attaching
        // the broken one first is what actually proves the loop carries on.
        $bad = $this->attachFor($this->reader, 'b@example.test', refreshToken: null);
        $good = $this->attachFor($this->reader, 'a@example.test');

        $this->fakeGoogleSync('a@example.test');

        $summary = app(GoogleCalendarSync::class)->syncAll();

        $this->assertSame(2, $summary['accounts']);
        $this->assertSame(1, $summary['failed']);
        $this->assertSame(1, $summary['events'], "the good account's event was not counted");

        $good->refresh();
        $bad->refresh();

        $this->assertNotNull($good->last_synced_at, 'the working account was not synced');
        $this->assertSame(1, GoogleEvent::query()->where('account_id', $good->id)->count());

        $this->assertNull($bad->last_synced_at, 'an account with no usable grant should never reach a sync');
        $this->assertNotNull($bad->last_error, "the broken account's failure was not recorded");
    }

    public function test_sync_google_calendars_admin_flag_refreshes_every_account_and_exits_nonzero_if_any_failed(): void
    {
        // ⚠️ THE BROKEN ACCOUNT GOES FIRST — see the same note on
        // test_syncall_walks_every_account_and_one_failing_does_not_stop_the_other().
        // `allForAdmin()` orders by id too, so the account that throws has to
        // be the LOWER id or a loop that quietly gave up after the failure
        // would still leave the good account refreshed by accident, and this
        // test would pass for the wrong reason.
        $bad = $this->attachFor($this->reader, 'b@example.test', refreshToken: null);
        $good = $this->attachFor($this->reader, 'a@example.test');

        // A colleague's own account must not be touched, or counted, by
        // somebody else's `--admin=`.
        $colleagueAccount = $this->attachFor($this->colleague, 'colleague@example.test');

        $this->fakeGoogleSync('a@example.test');

        $this->artisan('tasks:sync-google-calendars', ['--admin' => (int) $this->reader->id])
            ->assertExitCode(1);

        $good->refresh();
        $bad->refresh();
        $colleagueAccount->refresh();

        $this->assertNotNull($good->last_synced_at, 'the good account was not refreshed');
        $this->assertNotNull($bad->last_error, "the broken account's failure was not recorded");
        $this->assertNull($colleagueAccount->last_synced_at, "--admin= reached an account it was not asked about");
    }

    /**
     * ⚠️ ONE LINE PER ACCOUNT, AND A NAME FOR THE ONE WITH NONE. `syncOne()`
     * labels a row by its email when it has one and falls back to
     * `account <id>` when it does not — a reader may hold an email-less
     * account (a service grant, or one with no primary calendar) alongside a
     * named one, and `--admin=` has to report on both by name, not go silent
     * on the one it cannot address.
     */
    public function test_sync_google_calendars_admin_flag_prints_one_line_per_account(): void
    {
        $bad = $this->attachFor($this->reader, 'b@example.test', refreshToken: null);
        $good = $this->attachFor($this->reader, 'a@example.test');
        $unnamed = $this->attachFor($this->reader, '', refreshToken: null);

        $this->fakeGoogleSync('a@example.test');

        $this->artisan('tasks:sync-google-calendars', ['--admin' => (int) $this->reader->id])
            ->expectsOutputToContain('a@example.test: 1 event(s) cached.')
            ->expectsOutputToContain('b@example.test: ')
            ->expectsOutputToContain(sprintf('account %d: ', $unnamed->id))
            ->assertExitCode(1);
    }

    // -------------------------------------------------------------- revoke()

    /**
     * ⚠️ THE PRIVACY BUG ITSELF. Before `revoke()` deleted `google_events`, a
     * reader withdrawing this product's access in their own Google security
     * settings changed nothing here — every meeting, attendee email and
     * conference link stayed cached for ever. `invalid_grant` on the
     * REFRESH-TOKEN exchange is {@see GoogleCalendarOAuth::accessToken()}'s
     * own trigger, the first of `syncAccount()`'s two call sites.
     *
     * ⚠️ AND THE CALENDARS SURVIVE WITH `is_shown` UNCHANGED, on purpose — see
     * `revoke()`'s own docblock. A token that merely expired (Google answers
     * `invalid_grant` for that as readily as for a real withdrawal) must not
     * cost the reader their twelve calendar choices, only the cached content.
     * One shown and one hidden calendar prove BOTH survive as they were, not
     * just that the row count is unchanged.
     */
    public function test_an_invalid_grant_on_refresh_deletes_every_cached_event_and_leaves_the_account_and_calendars_alone(): void
    {
        $account = $this->attachFor($this->reader, 'a@example.test', refreshToken: 'refresh-a');
        $shown = GoogleCalendar::query()->where('account_id', $account->id)->firstOrFail();

        $hidden = GoogleCalendar::create([
            'account_id' => $account->id,
            'google_calendar_id' => 'hidden@example.test',
            'summary' => 'Hidden',
            'is_primary' => false,
            'is_shown' => false,
        ]);

        $this->event($account->id, $shown->id, 'evt-shown', 'On the shown calendar');
        $this->event($account->id, $hidden->id, 'evt-hidden', 'On the hidden calendar');

        $this->fakeGoogleRefresh(['refresh-a' => ['revoked' => true]]);

        try {
            app(GoogleCalendarSync::class)->syncAccount($account);
            $this->fail('Expected GoogleGrantRevoked to be thrown on an invalid_grant refresh.');
        } catch (GoogleGrantRevoked) {
            // expected — the caller (syncAll(), or the artisan command) is
            // what decides how to report it.
        }

        $this->assertSame(
            0,
            GoogleEvent::query()->where('account_id', $account->id)->count(),
            'invalid_grant on refresh left cached events behind'
        );

        $this->assertSame(1, GoogleAccount::query()->where('id', $account->id)->count(), 'the account row was removed, not just cleared');

        $account->refresh();
        $this->assertNull($account->refresh_token, 'the stale grant was not cleared');
        $this->assertNotNull($account->last_error, 'the failure was not recorded');
        $this->assertNotNull($account->last_error_at);

        $this->assertSame(2, GoogleCalendar::query()->whereIn('id', [$shown->id, $hidden->id])->count(), 'a calendar row was deleted');
        $this->assertTrue((bool) $shown->refresh()->is_shown, 'is_shown flipped on the shown calendar');
        $this->assertFalse((bool) $hidden->refresh()->is_shown, 'is_shown flipped on the hidden calendar');
    }

    /**
     * ⚠️ THE MULTI-ACCOUNT CASE, AND THE ONE MOST LIKELY TO REGRESS. `revoke()`
     * deletes `where('account_id', $account->id)` — a scope by the id of the
     * one account whose grant just failed, never by `user_id`. Two accounts
     * belonging to the SAME reader, walked in the SAME `syncAll()` run, is
     * exactly the shape that would expose a version scoped too broadly (a
     * stray `user_id` clause, or no account scope at all).
     */
    public function test_revoking_one_accounts_grant_does_not_touch_a_second_account_the_same_reader_holds(): void
    {
        // The broken account goes first — see the note on
        // test_syncall_walks_every_account_and_one_failing_does_not_stop_the_other()
        // for why: attaching it second would let a loop that quietly aborted
        // after the failure still pass, because there would be nothing left
        // to wrongly skip.
        $bad = $this->attachFor($this->reader, 'bad@example.test', refreshToken: 'refresh-bad');
        $good = $this->attachFor($this->reader, 'good@example.test', refreshToken: 'refresh-good');

        $badCalendar = GoogleCalendar::query()->where('account_id', $bad->id)->firstOrFail();
        $goodCalendar = GoogleCalendar::query()->where('account_id', $good->id)->firstOrFail();

        $this->event($bad->id, $badCalendar->id, 'evt-bad', 'Should be wiped by the revoke');
        $this->event($good->id, $goodCalendar->id, 'evt-good-stale', 'Replaced by a normal resync');

        $this->fakeGoogleRefresh([
            'refresh-bad' => ['revoked' => true],
            'refresh-good' => [
                'calendars' => self::primaryCalendarItem('good@example.test'),
                'events' => [[
                    'id' => 'evt-good',
                    'summary' => 'Still there',
                    'start' => ['date' => '2026-09-07'],
                    'end' => ['date' => '2026-09-07'],
                ]],
            ],
        ]);

        $summary = app(GoogleCalendarSync::class)->syncAll();

        $this->assertSame(2, $summary['accounts']);
        $this->assertSame(1, $summary['failed']);

        $bad->refresh();
        $good->refresh();

        $this->assertSame(0, GoogleEvent::query()->where('account_id', $bad->id)->count());
        $this->assertNull($bad->refresh_token);
        $this->assertNotNull($bad->last_error);

        $this->assertSame(
            1,
            GoogleEvent::query()->where('account_id', $good->id)->count(),
            "revoking the bad account's grant deleted a SECOND account's cached events"
        );
        $this->assertSame('evt-good', GoogleEvent::query()->where('account_id', $good->id)->value('google_event_id'));
        $this->assertNotNull($good->refresh_token, "the good account's grant was cleared by the bad account's revoke");
        $this->assertNotNull($good->last_synced_at, 'the good account was never actually synced');
        $this->assertTrue((bool) $goodCalendar->refresh()->is_shown);
    }

    /**
     * ⚠️ A COLLEAGUE IS A DIFFERENT `user_id` ENTIRELY, not merely a different
     * account row — the version of this bug that scoped the delete by
     * `user_id` instead of `account_id` would still pass the two-accounts test
     * above (both belong to the same reader) and only show up here.
     */
    public function test_revoking_the_readers_grant_does_not_touch_a_colleagues_account_or_events(): void
    {
        $account = $this->attachFor($this->reader, 'a@example.test', refreshToken: 'refresh-a');
        $colleagueAccount = $this->attachFor($this->colleague, 'colleague@example.test');

        $calendar = GoogleCalendar::query()->where('account_id', $account->id)->firstOrFail();
        $colleagueCalendar = GoogleCalendar::query()->where('account_id', $colleagueAccount->id)->firstOrFail();

        $this->event($account->id, $calendar->id, 'evt-a', 'Mine');
        $this->event($colleagueAccount->id, $colleagueCalendar->id, 'evt-colleague', "Colleague's");

        $this->fakeGoogleRefresh(['refresh-a' => ['revoked' => true]]);

        try {
            app(GoogleCalendarSync::class)->syncAccount($account);
            $this->fail('Expected GoogleGrantRevoked to be thrown on an invalid_grant refresh.');
        } catch (GoogleGrantRevoked) {
            // expected
        }

        $this->assertSame(0, GoogleEvent::query()->where('account_id', $account->id)->count());

        $this->assertSame(1, GoogleAccount::query()->where('id', $colleagueAccount->id)->count());
        $this->assertSame(1, GoogleCalendar::query()->where('id', $colleagueCalendar->id)->count());
        $this->assertSame(
            1,
            GoogleEvent::query()->where('account_id', $colleagueAccount->id)->count(),
            "revoking the reader's grant deleted a colleague's cached events"
        );

        $colleagueAccount->refresh();
        $this->assertNotNull($colleagueAccount->refresh_token, "revoking the reader's grant cleared a colleague's refresh token");
        $this->assertNull($colleagueAccount->last_error, "revoking the reader's grant recorded a failure on a colleague's account");
    }

    /**
     * ⚠️ A CACHE DROP, NOT A DESTRUCTION OF THE CONNECTION — the whole reason
     * `revoke()` keeps `google_accounts` and `google_calendars` instead of
     * calling {@see \App\Services\Google\GoogleCalendarConnection::wipe()}.
     * The reader reconnects the same email (simulated here the same way
     * `attachFor()` simulates the first connect: writing the row directly
     * rather than walking the OAuth dance again, which
     * {@see \SentientOS\Tests\Tasks\GoogleCalendarConnectTest} already
     * covers), and the very next sync must refill the grid rather than stay
     * empty for ever.
     */
    public function test_a_later_successful_sync_refills_the_events_the_revoke_deleted(): void
    {
        $account = $this->attachFor($this->reader, 'a@example.test', refreshToken: 'refresh-old');
        $calendar = GoogleCalendar::query()->where('account_id', $account->id)->firstOrFail();

        $this->event($account->id, $calendar->id, 'evt-stale', 'Should be wiped by the revoke');

        // Both refresh tokens are known up front, in ONE Http::fake() call —
        // see the class docblock and fakeGoogleRefresh()'s own: a second
        // Http::fake() call would not override the first for the SAME URL,
        // so the "old token fails, new token succeeds" switch has to live
        // inside a single closure that reads whichever token the request of
        // the moment actually carries.
        $this->fakeGoogleRefresh([
            'refresh-old' => ['revoked' => true],
            'refresh-new' => [
                'calendars' => self::primaryCalendarItem('a@example.test'),
                'events' => [[
                    'id' => 'evt-fresh',
                    'summary' => 'Refilled after reconnect',
                    'start' => ['date' => '2026-09-07'],
                    'end' => ['date' => '2026-09-07'],
                ]],
            ],
        ]);

        try {
            app(GoogleCalendarSync::class)->syncAccount($account);
            $this->fail('Expected GoogleGrantRevoked to be thrown on an invalid_grant refresh.');
        } catch (GoogleGrantRevoked) {
            // expected
        }

        $this->assertSame(0, GoogleEvent::query()->where('account_id', $account->id)->count());
        $this->assertNull($account->refresh_token, 'the revoke did not clear the stale grant on the in-memory instance either');

        // The reconnect: same account row, a new refresh token — exactly what
        // GoogleCalendarConnection::attach() would write for a reconnect of
        // the same email, minus the OAuth round trip this file's other tests
        // already cover.
        $account->forceFill(['refresh_token' => 'refresh-new'])->save();

        $stored = app(GoogleCalendarSync::class)->syncAccount($account);

        $this->assertSame(1, $stored, 'the resync did not report the refilled event');
        $this->assertSame(1, GoogleEvent::query()->where('account_id', $account->id)->count());
        $this->assertSame(
            'evt-fresh',
            GoogleEvent::query()->where('account_id', $account->id)->value('google_event_id'),
            'the resync did not actually refill from Google'
        );

        $account->refresh();
        $this->assertNotNull($account->last_synced_at);
        $this->assertNull($account->last_error, 'a successful resync should clear the earlier failure');
    }

    /**
     * ⚠️ THE SECOND CALL SITE. `syncAccount()` calls `revoke()` twice: once
     * when the token refresh itself fails (the tests above), and once when a
     * PER-CALENDAR fetch answers 401 after the refresh succeeded — see
     * {@see \App\Services\Google\GoogleCalendarClient::get()}'s own note on
     * why a 401 there is terminal. This account holds two shown calendars, the
     * first of which syncs cleanly before the second's 401 is seen, so this
     * also proves the delete is account-wide and reaches events written
     * moments earlier in the SAME run — not merely the ones the failing
     * calendar itself owned.
     */
    public function test_a_401_on_a_per_calendar_fetch_also_deletes_every_cached_event_for_the_account(): void
    {
        $account = $this->attachFor($this->reader, 'a@example.test', refreshToken: 'refresh-a');
        $first = GoogleCalendar::query()->where('account_id', $account->id)->firstOrFail();
        $second = GoogleCalendar::create([
            'account_id' => $account->id,
            'google_calendar_id' => 'second@example.test',
            'summary' => 'Second',
            'is_primary' => false,
            'is_shown' => true,
        ]);

        // A survivor from a previous, unrelated sync — proof that the wipe
        // below is not scoped to the calendar that happened to 401.
        $this->event($account->id, $first->id, 'evt-old', 'From an earlier sync');

        Http::fake([
            'oauth2.googleapis.com/token' => Http::response([
                'access_token' => 'access-a',
                'scope' => GoogleAccount::SCOPE,
            ]),
            'www.googleapis.com/calendar/v3/users/me/calendarList*' => Http::response([
                'items' => [
                    ['id' => 'a@example.test', 'summary' => 'Primary', 'primary' => true, 'selected' => true],
                    ['id' => 'second@example.test', 'summary' => 'Second', 'primary' => false, 'selected' => true],
                ],
            ]),
            'www.googleapis.com/calendar/v3/calendars/a%40example.test/events*' => Http::response([
                'items' => [[
                    'id' => 'evt-first',
                    'summary' => 'Synced fine',
                    'start' => ['date' => '2026-09-07'],
                    'end' => ['date' => '2026-09-07'],
                ]],
            ]),
            'www.googleapis.com/calendar/v3/calendars/second%40example.test/events*' => Http::response(
                ['error' => ['message' => 'Invalid Credentials']],
                401
            ),
        ]);

        try {
            app(GoogleCalendarSync::class)->syncAccount($account);
            $this->fail('Expected GoogleGrantRevoked to be thrown on a 401 from a per-calendar fetch.');
        } catch (GoogleGrantRevoked) {
            // expected
        }

        $this->assertSame(
            0,
            GoogleEvent::query()->where('account_id', $account->id)->count(),
            "a 401 on the second calendar left the first calendar's just-synced events behind"
        );

        $this->assertSame(1, GoogleAccount::query()->where('id', $account->id)->count());
        $this->assertSame(2, GoogleCalendar::query()->whereIn('id', [$first->id, $second->id])->count());

        $account->refresh();
        $this->assertNull($account->refresh_token);
        $this->assertNotNull($account->last_error);
    }

    // ------------------------------------------- unreadable token (APP_KEY)

    /**
     * ⚠️ THE INCIDENT ITSELF — see {@see GoogleTokenUnreadable}'s own docblock.
     * Before this fix, `isUsable()` reporting false read exactly like Google
     * having revoked the grant, and `syncAccount()` answered the only way it
     * knew how: `revoke()`, which writes NULL over the column and deletes
     * every cached meeting. An `APP_KEY` rotation makes EVERY stored token
     * fail `isUsable()` at once, so that one mistake became instance-wide
     * data loss inside a single fifteen-minute cron tick, and restoring the
     * old key afterwards recovered nothing because the ciphertext it would
     * have opened was already gone.
     *
     * ⚠️ THE FIXTURE READS THE RAW COLUMN, NEVER THE MODEL. `GoogleAccount::$refresh_token`
     * is exactly the thing {@see EncryptedCredential} cannot open here — a
     * `refresh_token` assertion made through the model would read null both
     * before and after this sync and prove nothing was ever preserved.
     *
     * ⚠️ NOTHING REACHES GOOGLE. {@see \App\Services\Google\GoogleCalendarOAuth::accessToken()}
     * throws `GoogleTokenUnreadable` on the `!$account->isUsable()` branch,
     * before the first HTTP request — the bare `Http::fake()` below exists
     * only so `assertNothingSent()` has something to ask.
     */
    public function test_a_sync_of_an_unreadable_token_leaves_the_stored_ciphertext_events_and_calendars_alone(): void
    {
        $account = $this->attachFor($this->reader, 'a@example.test', refreshToken: 'refresh-a');
        $shown = GoogleCalendar::query()->where('account_id', $account->id)->firstOrFail();

        $hidden = GoogleCalendar::create([
            'account_id' => $account->id,
            'google_calendar_id' => 'hidden@example.test',
            'summary' => 'Hidden',
            'is_primary' => false,
            'is_shown' => false,
        ]);

        $this->event($account->id, $shown->id, 'evt-shown', 'On the shown calendar');
        $this->event($account->id, $hidden->id, 'evt-hidden', 'On the hidden calendar');

        $ciphertext = $this->makeTokenUnreadable($account, 'refresh-a-orphaned-by-rotation');

        // ⚠️ VERIFY THE FIXTURE IS GENUINE BEFORE ASSERTING ANYTHING ELSE. A
        // value that does not even have the SHAPE of a Crypt payload would be
        // passed through as plaintext by EncryptedCredential::get() instead of
        // being reported unreadable — see isEncryptedPayload() — and a test
        // built on that would pass for a reason that has nothing to do with
        // an APP_KEY rotation.
        $this->assertTrue(EncryptedCredential::isEncryptedPayload($ciphertext), 'the fixture does not even have the shape of a Crypt payload');
        $this->assertFalse($account->isUsable(), 'the fixture did not actually make the token unreadable under this APP_KEY');

        Http::fake();

        try {
            app(GoogleCalendarSync::class)->syncAccount($account);
            $this->fail('Expected GoogleTokenUnreadable to be thrown for a token this instance cannot decrypt.');
        } catch (GoogleTokenUnreadable) {
            // expected
        }

        Http::assertNothingSent();

        $this->assertSame(
            $ciphertext,
            DB::table('google_accounts')->where('id', $account->id)->value('refresh_token'),
            'an unreadable column must survive byte-for-byte, not be cleared like a real revocation'
        );

        $this->assertSame(
            2,
            GoogleEvent::query()->where('account_id', $account->id)->count(),
            'a cached event was deleted for a token this instance simply could not read'
        );
        $this->assertSame(2, GoogleCalendar::query()->whereIn('id', [$shown->id, $hidden->id])->count());
        $this->assertTrue((bool) $shown->refresh()->is_shown, 'is_shown flipped on the shown calendar');
        $this->assertFalse((bool) $hidden->refresh()->is_shown, 'is_shown flipped on the hidden calendar');

        $account->refresh();
        $this->assertNotNull($account->last_error, 'the settings page has nothing to tell the reader something is wrong');
        $this->assertNotNull($account->last_error_at);
    }

    /**
     * ⚠️ STILL A FAILURE THE SWEEP MUST COUNT AND SURVIVE. An unreadable token
     * is exactly as terminal for THIS run as a revoked one — `syncAccount()`
     * rethrows it either way, see the `catch (GoogleTokenUnreadable $e)` arm
     * in {@see GoogleCalendarSync::syncAccount()} — so `syncAll()` has to land
     * in its own `catch (Throwable $e)`, tally it under `failed`, and carry on
     * to the reader's OTHER account in the SAME pass. The broken account goes
     * first — see the note on
     * test_syncall_walks_every_account_and_one_failing_does_not_stop_the_other()
     * for why attaching order is what makes this test able to prove that at
     * all.
     */
    public function test_syncall_counts_an_unreadable_token_as_a_failure_and_still_reaches_the_readers_other_account(): void
    {
        $bad = $this->attachFor($this->reader, 'b@example.test', refreshToken: 'refresh-b');
        $ciphertext = $this->makeTokenUnreadable($bad, 'refresh-b-orphaned-by-rotation');
        $this->assertFalse($bad->fresh()->isUsable(), 'the fixture did not actually make the token unreadable under this APP_KEY');

        $good = $this->attachFor($this->reader, 'a@example.test');

        $this->fakeGoogleSync('a@example.test');

        $summary = app(GoogleCalendarSync::class)->syncAll();

        $this->assertSame(2, $summary['accounts']);
        $this->assertSame(1, $summary['failed']);
        $this->assertSame(1, $summary['events'], "the good account's event was not counted");

        $good->refresh();
        $bad->refresh();

        $this->assertNotNull($good->last_synced_at, 'the working account was not synced');
        $this->assertSame(1, GoogleEvent::query()->where('account_id', $good->id)->count());

        $this->assertNull($bad->last_synced_at, 'an account whose token could not even be read should never reach a sync');
        $this->assertNotNull($bad->last_error, "the broken account's failure was not recorded");

        $this->assertSame(
            $ciphertext,
            DB::table('google_accounts')->where('id', $bad->id)->value('refresh_token'),
            "syncAll() overwrote the unreadable column instead of leaving it for a future key restore"
        );
    }

    /**
     * ⚠️ THE WHOLE POINT OF THE FIX, AND THE ASSERTION THE OLD BEHAVIOUR COULD
     * NEVER HAVE PASSED. The previous test proves the ciphertext survives a
     * failed sync byte-for-byte; this one proves that surviving ciphertext is
     * not inert. Swapping in the key that WROTE it is exactly what restoring
     * an old `APP_KEY` does from {@see EncryptedCredential}'s point of view —
     * no reconnect, no new grant, the SAME row — and the very next
     * `syncAccount()` has to succeed and refill the events an unreadable token
     * left untouched. Before this fix that ciphertext would already have been
     * overwritten with NULL, and no key, old or new, could have recovered it.
     */
    public function test_a_later_sync_after_the_key_is_readable_again_succeeds_and_refills_the_events(): void
    {
        $account = $this->attachFor($this->reader, 'a@example.test', refreshToken: 'refresh-before-rotation');
        $calendar = GoogleCalendar::query()->where('account_id', $account->id)->firstOrFail();

        $this->event($account->id, $calendar->id, 'evt-stale', 'Cached before the rotation');

        $fixture = $this->unreadableCiphertext('refresh-recovered');
        DB::table('google_accounts')->where('id', $account->id)->update(['refresh_token' => $fixture['ciphertext']]);
        // ⚠️ REFRESH THE OBJECT, NOT JUST THE ROW — see makeTokenUnreadable()'s
        // own docblock. Without this, $account still carries the OLD, readable
        // ciphertext in memory and would sail straight past isUsable() and out
        // onto the real network below.
        $account->refresh();

        $this->assertFalse($account->isUsable(), 'the fixture did not actually make the token unreadable under this APP_KEY');

        // ⚠️ NO Http::fake() NEEDED HERE. accessToken() throws on the
        // `!isUsable()` branch before any request is built — the previous
        // tests already prove nothing is sent — so nothing here can reach the
        // network whether or not a fake is registered.
        try {
            app(GoogleCalendarSync::class)->syncAccount($account);
            $this->fail('Expected GoogleTokenUnreadable to be thrown for a token this instance cannot decrypt.');
        } catch (GoogleTokenUnreadable) {
            // expected
        }

        $this->assertSame(
            1,
            GoogleEvent::query()->where('account_id', $account->id)->count(),
            'the unreadable-token failure deleted an event it should have left alone'
        );

        // The recovery: the key that WROTE this ciphertext becomes available
        // to the application again, exactly as restoring an old APP_KEY would
        // — the row itself has not been touched since it was written above.
        Crypt::swap($fixture['encrypter']);

        // ⚠️ NO `->refresh()` NEEDED HERE. The raw column has not changed
        // since the refresh() above — only the encrypter behind Crypt has —
        // and EncryptedCredential::get() recomputes from that raw value on
        // every read, so the SAME $account object now decrypts differently.
        $this->assertTrue($account->isUsable(), 'the same ciphertext should decrypt cleanly once its key is available again');
        $this->assertSame('refresh-recovered', $account->refresh_token);

        $this->fakeGoogleRefresh([
            'refresh-recovered' => [
                'calendars' => self::primaryCalendarItem('a@example.test'),
                'events' => [[
                    'id' => 'evt-fresh',
                    'summary' => 'Refilled once the key came back',
                    'start' => ['date' => '2026-09-07'],
                    'end' => ['date' => '2026-09-07'],
                ]],
            ],
        ]);

        $stored = app(GoogleCalendarSync::class)->syncAccount($account);

        $this->assertSame(1, $stored, 'the recovered sync did not report the refilled event');
        $this->assertSame(1, GoogleEvent::query()->where('account_id', $account->id)->count());
        $this->assertSame(
            'evt-fresh',
            GoogleEvent::query()->where('account_id', $account->id)->value('google_event_id'),
            'the recovered sync did not actually refill from Google'
        );

        $account->refresh();
        $this->assertNotNull($account->last_synced_at);
        $this->assertNull($account->last_error, 'a successful recovery sync should clear the earlier failure');
    }

    /**
     * ⚠️ THE CONTRAST, IN ONE RUN, SO THE TWO PATHS CANNOT SILENTLY CONVERGE.
     * A genuine `invalid_grant` FROM GOOGLE is still exactly as destructive as
     * it always was — the `revoke()` tests above cover that in full and are
     * not repeated here — while an account whose token this instance simply
     * cannot decrypt now survives untouched. Two accounts belonging to the
     * SAME reader, walked in the SAME `syncAll()` pass, is the shape that
     * would expose a version of the fix that quietly treated both failures
     * alike, which is the very bug this file exists to close.
     */
    public function test_syncall_treats_a_google_revocation_and_an_unreadable_token_differently_in_the_same_run(): void
    {
        $revoked = $this->attachFor($this->reader, 'revoked@example.test', refreshToken: 'refresh-revoked');
        $unreadable = $this->attachFor($this->reader, 'unreadable@example.test', refreshToken: 'refresh-unreadable');

        $revokedCalendar = GoogleCalendar::query()->where('account_id', $revoked->id)->firstOrFail();
        $unreadableCalendar = GoogleCalendar::query()->where('account_id', $unreadable->id)->firstOrFail();

        $this->event($revoked->id, $revokedCalendar->id, 'evt-revoked', 'Should be wiped, Google said so');
        $this->event($unreadable->id, $unreadableCalendar->id, 'evt-unreadable', 'Should survive, Google was never asked');

        $ciphertext = $this->makeTokenUnreadable($unreadable, 'refresh-unreadable-orphaned-by-rotation');
        $this->assertFalse($unreadable->fresh()->isUsable(), 'the fixture did not actually make the token unreadable under this APP_KEY');

        $this->fakeGoogleRefresh(['refresh-revoked' => ['revoked' => true]]);

        $summary = app(GoogleCalendarSync::class)->syncAll();

        $this->assertSame(2, $summary['accounts']);
        $this->assertSame(2, $summary['failed']);

        $revoked->refresh();
        $unreadable->refresh();

        // Google's own refusal: the grant is cleared and the cache is gone —
        // unchanged from the revoke() tests above.
        $this->assertNull($revoked->refresh_token, 'a genuine invalid_grant should still clear the stored grant');
        $this->assertSame(0, GoogleEvent::query()->where('account_id', $revoked->id)->count(), 'invalid_grant should still delete the cached events');

        // Our own inability to read the column: neither the grant nor the
        // cache is touched.
        $this->assertSame(
            $ciphertext,
            DB::table('google_accounts')->where('id', $unreadable->id)->value('refresh_token'),
            'an unreadable token must not be cleared the way a real revocation is'
        );
        $this->assertSame(
            1,
            GoogleEvent::query()->where('account_id', $unreadable->id)->count(),
            'an unreadable token must not delete cached events the way a real revocation does'
        );
    }

    // -------------------------------------------------------- settings props

    /**
     * ⚠️ SEARCHES THE RAW BODY FOR THE TOKENS THEMSELVES, not a missing key —
     * see {@see \SentientOS\Tests\Tasks\GoogleCalendarConnectTest} for why an
     * `assertJsonMissing` would not catch a hand-built payload leaking one.
     */
    public function test_the_settings_props_carry_every_account_and_no_refresh_token_anywhere(): void
    {
        $a = $this->attachFor($this->reader, 'a@example.test');
        $b = $this->attachFor($this->reader, 'b@example.test');

        $secretA = (string) $a->refresh_token;
        $secretB = (string) $b->refresh_token;

        $this->actingAs($this->reader)
            ->get('/account/calendar-feeds?section=google')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/CalendarFeeds')
                ->has('google.accounts', 2)
                ->where('google.accounts.0.id', (int) $a->id)
                ->where('google.accounts.0.email', 'a@example.test')
                ->where('google.accounts.1.id', (int) $b->id)
                ->where('google.accounts.1.email', 'b@example.test'))
            ->assertDontSee($secretA, false)
            ->assertDontSee($secretB, false)
            ->assertDontSee('refresh_token', false);

        $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/calendar-feeds?section=google')
            ->assertStatus(200)
            ->assertJsonCount(2, 'google.accounts')
            ->assertJsonPath('google.accounts.0.email', 'a@example.test')
            ->assertJsonPath('google.accounts.1.email', 'b@example.test')
            ->assertDontSee($secretA, false)
            ->assertDontSee($secretB, false)
            ->assertDontSee('refresh_token', false);

        $this->flushHeaders();
    }

    /**
     * ⚠️ THE CAP IS DRAWN, NOT JUST ENFORCED. `googleProps()` computes
     * `atLimit` from `count($accounts) >= GoogleAccount::MAX_PER_USER`, which
     * is what lets the settings screen hide the "link another" affordance
     * before a reader ever reaches {@see GoogleCalendarController::callback()}
     * only to be bounced back with a flash.
     */
    public function test_google_props_flags_the_cap_and_clears_when_below_it(): void
    {
        for ($i = 1; $i < GoogleAccount::MAX_PER_USER; $i++) {
            $this->attachFor($this->reader, "existing{$i}@example.test");
        }

        $this->actingAs($this->reader)
            ->get('/account/calendar-feeds?section=google')
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('google.atLimit', false)
                ->where('google.atLimitNote', null));

        $this->attachFor($this->reader, 'existing' . GoogleAccount::MAX_PER_USER . '@example.test');

        $this->actingAs($this->reader)
            ->get('/account/calendar-feeds?section=google')
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('google.atLimit', true)
                ->where('google.atLimitNote', __('app.google_accounts_full', ['count' => GoogleAccount::MAX_PER_USER])));
    }

    // ------------------------------------------------------------- erasure

    /**
     * ⚠️ `google_calendars` AND `google_events` NAME NO PERSON AT ALL — they
     * hang off `account_id`, and {@see TaskPurgeService::OWNED_CHAINS} finds
     * them through the `google_accounts` rows it is about to delete. Two
     * accounts is simply two parents to walk instead of one; nothing here
     * changed for this feature, and this is the test that says so.
     */
    public function test_erasure_leaves_no_calendar_or_event_row_when_a_reader_had_two_accounts(): void
    {
        $a = $this->attachFor($this->reader, 'a@example.test');
        $b = $this->attachFor($this->reader, 'b@example.test');

        $calA = GoogleCalendar::query()->where('account_id', $a->id)->firstOrFail();
        $calB = GoogleCalendar::query()->where('account_id', $b->id)->firstOrFail();

        $this->event($a->id, $calA->id, 'evt-a', 'From A');
        $this->event($b->id, $calB->id, 'evt-b', 'From B');

        app(TaskPurgeService::class)->purgeUser((int) $this->reader->id);

        $this->assertSame(0, GoogleAccount::query()->where('user_id', $this->reader->id)->count());
        $this->assertSame(0, GoogleCalendar::query()->whereIn('account_id', [$a->id, $b->id])->count());
        $this->assertSame(0, GoogleEvent::query()->whereIn('account_id', [$a->id, $b->id])->count());
    }

    // -------------------------------------------------------------- helpers

    private const REDIRECT = 'https://piju.test/account/google-calendar/callback';

    /**
     * A Google that resolves each authorisation code to its own email and
     * refresh token, so more than one account can be attached in ONE test
     * without one `Http::fake()` answering for both — see the class docblock.
     * Sequential `Http::fake()` calls do not override each other (Laravel
     * keeps the first matching stub, not the latest), so every code this test
     * will use has to be known up front.
     *
     * @param array<string, array{email: string, refresh?: string, calendars?: array<int, array<string, mixed>>}> $byCode
     * @return void
     */
    private function fakeGoogleByCode(array $byCode): void
    {
        Http::fake([
            'oauth2.googleapis.com/token' => function ($request) use ($byCode) {
                $code = (string) ($request['code'] ?? '');

                if (!isset($byCode[$code])) {
                    return Http::response(['error' => 'invalid_grant'], 400);
                }

                return Http::response([
                    'access_token' => 'access-' . $code,
                    'refresh_token' => $byCode[$code]['refresh'] ?? ('refresh-' . $code),
                    'scope' => GoogleAccount::SCOPE,
                ]);
            },
            'www.googleapis.com/calendar/v3/users/me/calendarList*' => function ($request) use ($byCode) {
                $auth = (string) ($request->header('Authorization')[0] ?? '');

                foreach ($byCode as $code => $shape) {
                    if ($auth === 'Bearer access-' . $code) {
                        return Http::response(['items' => $shape['calendars'] ?? self::primaryCalendarItem($shape['email'])]);
                    }
                }

                return Http::response(['items' => []]);
            },
        ]);
    }

    /**
     * @param string $email
     * @return array<int, array<string, mixed>>
     */
    private static function primaryCalendarItem(string $email): array
    {
        return [['id' => $email, 'summary' => 'Primary', 'primary' => true, 'selected' => true]];
    }

    /**
     * A Google that answers a sync for exactly one calendar id, cleanly.
     * Any account whose refresh token is not usable never reaches these
     * endpoints at all — {@see \App\Services\Google\GoogleCalendarOAuth::accessToken()}
     * throws before the first request — so one fake answering for "the"
     * working account is enough even with a broken one in the same run.
     *
     * @param string $calendarId
     * @return void
     */
    private function fakeGoogleSync(string $calendarId): void
    {
        Http::fake([
            'oauth2.googleapis.com/token' => Http::response([
                'access_token' => 'access-good',
                'scope' => GoogleAccount::SCOPE,
            ]),
            'www.googleapis.com/calendar/v3/users/me/calendarList*' => Http::response([
                'items' => self::primaryCalendarItem($calendarId),
            ]),
            'www.googleapis.com/calendar/v3/calendars/*' => Http::response([
                'items' => [[
                    'id' => 'evt-1',
                    'summary' => 'Standup',
                    'start' => ['date' => '2026-09-07'],
                    'end' => ['date' => '2026-09-07'],
                ]],
            ]),
        ]);
    }

    /**
     * A Google that answers the REFRESH-TOKEN grant differently per stored
     * refresh token, so one account's grant can look revoked while a second
     * account's — held by the same reader or a colleague, and possibly
     * reached in the SAME `syncAll()` run — is answered normally from the
     * SAME `Http::fake()` call. `attachFor()` writes the refresh token
     * directly rather than through `attach()`'s authorisation-code exchange,
     * so the discriminator here is the `refresh_token` form field, not the
     * `code` {@see fakeGoogleByCode()} keys on.
     *
     * ⚠️ ONE CALL, NOT ONE PER PHASE. Sequential `Http::fake()` calls do not
     * override each other — Laravel keeps the FIRST matching stub — so a test
     * that revokes a grant and then simulates a reconnect (a token going from
     * "revoked" to usable within the SAME test) has to declare both tokens'
     * shapes here up front, exactly as `fakeGoogleByCode()` declares every
     * code a test will use before the first `attach()`.
     *
     * @param array<string, array{revoked?: bool, calendars?: array<int, array<string, mixed>>, events?: array<int, array<string, mixed>>}> $byRefreshToken
     * @return void
     */
    private function fakeGoogleRefresh(array $byRefreshToken): void
    {
        Http::fake([
            'oauth2.googleapis.com/token' => function ($request) use ($byRefreshToken) {
                $refresh = (string) ($request['refresh_token'] ?? '');
                $shape = $byRefreshToken[$refresh] ?? null;

                if ($shape === null || ($shape['revoked'] ?? false) === true) {
                    return Http::response(['error' => 'invalid_grant'], 400);
                }

                return Http::response([
                    'access_token' => 'access-' . $refresh,
                    'scope' => GoogleAccount::SCOPE,
                ]);
            },
            'www.googleapis.com/calendar/v3/users/me/calendarList*' => function ($request) use ($byRefreshToken) {
                $auth = (string) ($request->header('Authorization')[0] ?? '');

                foreach ($byRefreshToken as $refresh => $shape) {
                    if (($shape['revoked'] ?? false) === true) {
                        continue;
                    }

                    if ($auth === 'Bearer access-' . $refresh) {
                        return Http::response(['items' => $shape['calendars'] ?? []]);
                    }
                }

                return Http::response(['items' => []]);
            },
            'www.googleapis.com/calendar/v3/calendars/*' => function ($request) use ($byRefreshToken) {
                $auth = (string) ($request->header('Authorization')[0] ?? '');

                foreach ($byRefreshToken as $refresh => $shape) {
                    if (($shape['revoked'] ?? false) === true) {
                        continue;
                    }

                    if ($auth === 'Bearer access-' . $refresh) {
                        return Http::response(['items' => $shape['events'] ?? []]);
                    }
                }

                return Http::response(['items' => []], 401);
            },
        ]);
    }

    /**
     * Ciphertext with the honest shape of an `APP_KEY` rotation: a real Crypt
     * payload — {@see EncryptedCredential::isEncryptedPayload()} says so —
     * written under a key this instance never configured and so can never
     * open, structurally indistinguishable from a row nobody has touched.
     *
     * The encrypter comes back too. Most callers only want the ciphertext;
     * {@see test_a_later_sync_after_the_key_is_readable_again_succeeds_and_refills_the_events()}
     * is the one that needs the encrypter itself, to simulate the operator
     * getting the matching key back via {@see \Illuminate\Support\Facades\Crypt::swap()}.
     *
     * @param string $secret The plaintext this ciphertext decrypts to once the
     *        right key is available — never the current app's key.
     * @return array{ciphertext: string, encrypter: Encrypter}
     */
    private function unreadableCiphertext(string $secret): array
    {
        $encrypter = new Encrypter(Encrypter::generateKey(config('app.cipher')), config('app.cipher'));

        return [
            'ciphertext' => $encrypter->encryptString($secret),
            'encrypter' => $encrypter,
        ];
    }

    /**
     * Overwrite an account's `refresh_token` with ciphertext this instance
     * cannot decrypt, via the RAW column — never `$account->refresh_token =`,
     * which would run it straight back through {@see EncryptedCredential::set()}
     * and encrypt it a second time under the key that is supposed to be
     * unable to read it.
     *
     * ⚠️ REFRESHES `$account` IN PLACE BEFORE RETURNING. `DB::table()->update()`
     * changes the row, not the PHP object — an Eloquent model's cast is
     * recomputed from its OWN in-memory attribute on every read, so an
     * `$account` left stale after this call would still report `isUsable()`
     * true from the value it was constructed with, and a caller handing that
     * stale object to `syncAccount()` would send it straight past the branch
     * this whole file is testing and out onto the real network.
     *
     * @param GoogleAccount $account
     * @param string $secret
     * @return string The ciphertext written, for asserting it survives untouched.
     */
    private function makeTokenUnreadable(GoogleAccount $account, string $secret): string
    {
        $ciphertext = $this->unreadableCiphertext($secret)['ciphertext'];

        DB::table('google_accounts')->where('id', $account->id)->update(['refresh_token' => $ciphertext]);
        $account->refresh();

        return $ciphertext;
    }

    /**
     * An attached account, without going through the OAuth flow — the same
     * shortcut {@see \SentientOS\Tests\Tasks\GoogleCalendarConnectTest} uses,
     * except the refresh token is keyed by EMAIL rather than by admin, since
     * this file's whole point is more than one account per admin.
     *
     * @param User $admin
     * @param string $email
     * @param string|null $refreshToken Pass null for an account whose grant
     *        is already gone — {@see GoogleAccount::isUsable()} is false and
     *        a sync fails at the first request rather than the network.
     * @return GoogleAccount
     */
    private function attachFor(User $admin, string $email, ?string $refreshToken = 'set'): GoogleAccount
    {
        $account = new GoogleAccount();
        $account->forceFill([
            'user_id' => (int) $admin->id,
            'account_email' => $email,
            'refresh_token' => $refreshToken === 'set' ? ('refresh-' . $admin->id . '-' . $email) : $refreshToken,
            'scope' => GoogleAccount::SCOPE,
        ])->save();

        GoogleCalendar::create([
            'account_id' => $account->id,
            'google_calendar_id' => $email !== '' ? $email : ('calendar-' . $account->id),
            'summary' => 'Primary',
            'is_primary' => true,
            'is_shown' => true,
        ]);

        return $account;
    }

    /**
     * A cached event, on a fixed day so ordering between two of them is by
     * insertion order alone.
     *
     * @param int $accountId
     * @param int $calendarId
     * @param string $googleEventId
     * @param string $title
     * @return void
     */
    private function event(int $accountId, int $calendarId, string $googleEventId, string $title): void
    {
        GoogleEvent::create([
            'account_id' => $accountId,
            'calendar_id' => $calendarId,
            'google_event_id' => $googleEventId,
            'title' => $title,
            'start_date' => '2026-09-07',
            'end_date' => '2026-09-07',
            'all_day' => true,
        ]);
    }

    /**
     * @param string $name
     * @return User
     */
    private function admin(string $name): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
            'is_superadmin' => false,
        ]);

        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }
}
