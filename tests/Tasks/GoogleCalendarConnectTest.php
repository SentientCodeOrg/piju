<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\GoogleAccount;
use App\Models\GoogleCalendar;
use App\Models\GoogleEvent;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * Attaching a Google account, over HTTP.
 *
 * ⚠️ THE ONE FAILURE THAT MATTERS HERE IS SILENT AND IS NOT AN EXCEPTION.
 * Google decides the callback is a GET, and the CSRF check exempts a GET
 * (`isReading()`) while `SameSite=Lax` lets a top-level navigation carry the
 * session — so the `state` nonce is the whole defence: without it, a link
 * carrying the SENDER'S authorisation code would attach the sender's Google
 * account to whichever signed-in admin followed it, and the victim would plan
 * their week around somebody else's meetings with nothing on screen to say so.
 * Every refusal below has to store NOTHING.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/GoogleCalendarConnectTest.php
 */
final class GoogleCalendarConnectTest extends TestCase
{
    private User $reader;
    private User $colleague;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->reader = $this->admin('reader');
        $this->colleague = $this->admin('colleague');

        // The client is the environment's, not a setting — see GoogleCalendarSettings.
        config([
            'services.google.client_id' => 'client-id.apps.googleusercontent.com',
            'services.google.client_secret' => 'client-secret',
        ]);
    }

    // ------------------------------------------------------------- the nonce

    public function test_connect_mints_a_nonce_and_sends_the_reader_to_google(): void
    {
        $response = $this->actingAs($this->reader)
            ->get('/account/google-calendar/connect');

        $response->assertStatus(302);
        $target = (string) $response->headers->get('Location');

        $this->assertStringStartsWith('https://accounts.google.com/o/oauth2/v2/auth', $target);

        parse_str((string) parse_url($target, PHP_URL_QUERY), $query);

        // ⚠️ BOTH, AND BOTH ARE LOAD-BEARING. Without offline there is no
        // refresh token at all; without consent, a reader who has connected
        // before gets a grant Google considers already given and NO refresh
        // token with it — an hour of working calendar, then silence for ever.
        $this->assertSame('offline', $query['access_type'] ?? null);
        $this->assertSame('consent', $query['prompt'] ?? null);
        $this->assertSame(GoogleAccount::SCOPE, $query['scope'] ?? null);
        $this->assertNotEmpty($query['state'] ?? '');
    }

    /**
     * ⚠️ CHECKED BEFORE THE NONCE IS MINTED, NOT LEFT FOR callback() TO
     * DISCOVER — see {@see \App\Http\Controllers\GoogleCalendarController::connect()}.
     * A reader already at the cap who reaches this route from a stale tab
     * must not complete a REAL consent with Google only to be refused a
     * moment later: Google would have minted a refresh token this product
     * throws straight away, and the grant would stay live in the reader's own
     * account with nothing here able to revoke it or even show it exists.
     */
    public function test_connect_refuses_at_the_cap_before_minting_a_nonce(): void
    {
        for ($i = 1; $i <= GoogleAccount::MAX_PER_USER; $i++) {
            $this->attachFor($this->reader, "existing{$i}@example.test");
        }

        $response = $this->actingAs($this->reader)
            ->get('/account/google-calendar/connect');

        $response->assertRedirect(route('app.account.calendar-feeds') . '?section=google');
        $response->assertSessionHas('flash.type', 'error');
        $response->assertSessionHas('flash.message', __('app.google_accounts_full', ['count' => GoogleAccount::MAX_PER_USER]));

        $this->assertNull(session('app.google_calendar.oauth_state'), 'a nonce was minted for a reader already at the cap');
    }

    public function test_a_callback_with_no_state_attaches_nothing(): void
    {
        Http::fake();

        $this->actingAs($this->reader)
            ->get('/account/google-calendar/callback?code=stolen-code')
            ->assertRedirect(route('app.account.calendar-feeds') . '?section=google');

        $this->assertSame(0, GoogleAccount::query()->count());
        // Nothing was even asked of Google: the refusal is before the exchange.
        Http::assertNothingSent();
    }

    public function test_a_callback_with_somebody_elses_state_attaches_nothing(): void
    {
        Http::fake();

        // The reader really did start a flow, so a nonce IS in the session.
        $this->actingAs($this->reader)->get('/account/google-calendar/connect');

        $this->actingAs($this->reader)
            ->get('/account/google-calendar/callback?code=stolen-code&state=' . str_repeat('f', 64))
            ->assertRedirect(route('app.account.calendar-feeds') . '?section=google');

        $this->assertSame(0, GoogleAccount::query()->count());
        Http::assertNothingSent();
    }

    public function test_a_nonce_is_burned_on_first_use_so_a_callback_cannot_be_replayed(): void
    {
        $this->fakeGoogle();

        $state = $this->startFlow();

        $this->actingAs($this->reader)
            ->withSession(['app.google_calendar.oauth_state' => $state])
            ->get('/account/google-calendar/callback?code=good-code&state=' . $state);

        $this->assertSame(1, GoogleAccount::query()->count());

        // The same URL again, in a session that has already spent its nonce.
        $this->actingAs($this->reader)
            ->get('/account/google-calendar/callback?code=good-code&state=' . $state);

        $this->assertSame(1, GoogleAccount::query()->count(), 'The replay attached a second account.');
    }

    // ---------------------------------------------------------- attaching

    public function test_a_good_callback_attaches_the_account_and_seeds_its_calendars(): void
    {
        $this->fakeGoogle();
        $state = $this->startFlow();

        $this->actingAs($this->reader)
            ->withSession(['app.google_calendar.oauth_state' => $state])
            ->get('/account/google-calendar/callback?code=good-code&state=' . $state);

        $account = GoogleAccount::query()->firstOrFail();

        $this->assertSame((int) $this->reader->id, (int) $account->user_id);
        $this->assertSame('reader@example.test', $account->account_email);
        $this->assertSame('refresh-token-1', $account->refresh_token);

        // ⚠️ AND IT IS NOT IN THE ROW IN CLEAR. The cast is what stands between
        // a database dump and twelve live Google grants.
        $stored = (string) DB::table('google_accounts')->value('refresh_token');
        $this->assertNotSame('refresh-token-1', $stored);

        // ⚠️ THE PRIMARY IS ON, whatever Google says about `selected`. A reader
        // who connects an account and sees nothing has been given a feature
        // that looks broken.
        $primary = GoogleCalendar::query()->where('is_primary', true)->firstOrFail();
        $this->assertTrue((bool) $primary->is_shown);

        $holidays = GoogleCalendar::query()->where('summary', 'Holidays')->firstOrFail();
        $this->assertFalse((bool) $holidays->is_shown, 'A calendar hidden in Google arrived switched on.');
    }

    public function test_a_refusal_from_google_attaches_nothing(): void
    {
        Http::fake([
            'oauth2.googleapis.com/token' => Http::response(['error' => 'invalid_grant'], 400),
        ]);

        $state = $this->startFlow();

        $this->actingAs($this->reader)
            ->withSession(['app.google_calendar.oauth_state' => $state])
            ->get('/account/google-calendar/callback?code=bad-code&state=' . $state);

        $this->assertSame(0, GoogleAccount::query()->count());
    }

    /**
     * ⚠️ A RESPONSE WITH NO REFRESH TOKEN LOOKS SUCCESSFUL AND IS NOT. It
     * carries an access token, so an account attached from it works for exactly
     * one hour and then goes silent for ever — the hardest version of this bug
     * to recognise from a bug report.
     */
    public function test_a_grant_with_no_refresh_token_attaches_nothing(): void
    {
        Http::fake([
            'oauth2.googleapis.com/token' => Http::response([
                'access_token' => 'access-1',
                'scope' => GoogleAccount::SCOPE,
            ], 200),
        ]);

        $state = $this->startFlow();

        $this->actingAs($this->reader)
            ->withSession(['app.google_calendar.oauth_state' => $state])
            ->get('/account/google-calendar/callback?code=good-code&state=' . $state);

        $this->assertSame(0, GoogleAccount::query()->count());
    }

    /**
     * ⚠️ CAUGHT BEFORE Throwable, DELIBERATELY — the branch the existing cap
     * test in `GoogleMultipleAccountsTest` never reaches, because it throws
     * from `GoogleCalendarConnection::attach()` directly and never goes
     * through `callback()` at all. This is the race `connect()`'s own guard
     * cannot close: the reader starts the flow one below the cap, mints a
     * real nonce, and something else — another tab, another session — lands
     * the fifth account before this callback does. `attach()`'s cap check is
     * what has to catch it here, and the reader has to be told exactly that
     * rather than the generic "something went wrong".
     */
    public function test_callback_at_the_cap_flashes_full_and_writes_no_row(): void
    {
        // One below the cap when the flow starts...
        for ($i = 1; $i < GoogleAccount::MAX_PER_USER; $i++) {
            $this->attachFor($this->reader, "existing{$i}@example.test");
        }

        $state = $this->startFlow();

        // ...and AT the cap by the time the callback lands.
        $this->attachFor($this->reader, 'existing' . GoogleAccount::MAX_PER_USER . '@example.test');

        $this->fakeGoogle();

        $this->actingAs($this->reader)
            ->withSession(['app.google_calendar.oauth_state' => $state])
            ->get('/account/google-calendar/callback?code=good-code&state=' . $state)
            ->assertRedirect(route('app.account.calendar-feeds') . '?section=google')
            ->assertSessionHas('flash.type', 'error')
            ->assertSessionHas('flash.message', __('app.google_accounts_full', ['count' => GoogleAccount::MAX_PER_USER]));

        $this->assertSame(GoogleAccount::MAX_PER_USER, GoogleAccount::query()->where('user_id', $this->reader->id)->count());
        $this->assertSame(0, GoogleAccount::query()->where('account_email', 'reader@example.test')->count());
    }

    // ------------------------------------------------- the `_named` flashes

    /**
     * ⚠️ FIVE CARDS ON SCREEN AND ONE FLASH READING "GOOGLE CALENDAR
     * CONNECTED." LEAVES THE READER GUESSING WHICH ONE JUST CHANGED — the
     * whole reason the `_named` variants exist. An email-less grant (a
     * service account, or one with no primary calendar) has no name to give,
     * so it keeps the plain sentence instead.
     */
    public function test_connecting_names_the_account_when_it_has_an_email_and_falls_back_when_it_does_not(): void
    {
        // ⚠️ ONE `Http::fake()`, KEYED BY THE AUTHORISATION CODE — see the
        // class docblock on GoogleMultipleAccountsTest for why: sequential
        // `Http::fake()` calls do not override each other (Laravel keeps the
        // FIRST matching stub, not the latest), so a second call here would
        // have silently answered with the FIRST code's fixture and this test
        // would have "passed" by exercising the named branch twice.
        Http::fake([
            'oauth2.googleapis.com/token' => function ($request) {
                $code = (string) ($request['code'] ?? '');

                return Http::response([
                    'access_token' => 'access-' . $code,
                    'refresh_token' => 'refresh-' . $code,
                    'scope' => GoogleAccount::SCOPE,
                ]);
            },
            'www.googleapis.com/calendar/v3/users/me/calendarList*' => function ($request) {
                $auth = (string) ($request->header('Authorization')[0] ?? '');

                if ($auth === 'Bearer access-good-code') {
                    return Http::response(['items' => [
                        ['id' => 'reader@example.test', 'summary' => 'Reader', 'primary' => true, 'selected' => true],
                    ]]);
                }

                // The second code's grant: no primary calendar at all.
                return Http::response(['items' => [
                    ['id' => 'shared@resource.test', 'summary' => 'Shared room', 'primary' => false, 'selected' => true],
                ]]);
            },
        ]);

        $state = $this->startFlow();

        $this->actingAs($this->reader)
            ->withSession(['app.google_calendar.oauth_state' => $state])
            ->get('/account/google-calendar/callback?code=good-code&state=' . $state)
            ->assertSessionHas('flash.message', __('app.google_connected_named', ['email' => 'reader@example.test']));

        $state2 = $this->startFlow();

        $this->actingAs($this->reader)
            ->withSession(['app.google_calendar.oauth_state' => $state2])
            ->get('/account/google-calendar/callback?code=good-code-2&state=' . $state2)
            ->assertSessionHas('flash.message', __('app.google_connected'));
    }

    public function test_refreshing_names_the_account_when_it_has_an_email_and_falls_back_when_it_does_not(): void
    {
        $named = $this->attachFor($this->reader, 'reader@example.test');

        // No calendar of its own — a service grant, or one with no primary
        // calendar — so the sync below never has to fetch a single event to
        // succeed; only whether it names the account is under test here.
        $unnamed = new GoogleAccount();
        $unnamed->forceFill([
            'user_id' => (int) $this->reader->id,
            'account_email' => '',
            'refresh_token' => 'refresh-unnamed',
            'scope' => GoogleAccount::SCOPE,
        ])->save();

        Http::fake([
            'oauth2.googleapis.com/token' => Http::response(['access_token' => 'access-good', 'scope' => GoogleAccount::SCOPE]),
            'www.googleapis.com/calendar/v3/users/me/calendarList*' => Http::response(['items' => []]),
            'www.googleapis.com/calendar/v3/calendars/*' => Http::response(['items' => []]),
        ]);

        $this->actingAs($this->reader)
            ->post('/account/google-calendar/refresh', ['account' => (int) $named->id])
            ->assertSessionHas(
                'flash.message',
                __('app.google_refreshed_named', ['email' => 'reader@example.test', 'count' => 0])
            );

        $this->actingAs($this->reader)
            ->post('/account/google-calendar/refresh', ['account' => (int) $unnamed->id])
            ->assertSessionHas('flash.message', __('app.google_refreshed', ['count' => 0]));
    }

    public function test_disconnecting_names_the_account_when_it_has_an_email_and_falls_back_when_it_does_not(): void
    {
        $named = $this->attachFor($this->reader, 'reader@example.test');

        $unnamed = new GoogleAccount();
        $unnamed->forceFill([
            'user_id' => (int) $this->reader->id,
            'account_email' => '',
            'refresh_token' => 'refresh-unnamed',
            'scope' => GoogleAccount::SCOPE,
        ])->save();

        $this->actingAs($this->reader)
            ->post('/account/google-calendar/disconnect', ['account' => (int) $named->id])
            ->assertSessionHas('flash.message', __('app.google_disconnected_named', ['email' => 'reader@example.test']));

        $this->actingAs($this->reader)
            ->post('/account/google-calendar/disconnect', ['account' => (int) $unnamed->id])
            ->assertSessionHas('flash.message', __('app.google_disconnected'));
    }

    // ------------------------------------------------------------ ownership

    public function test_the_calendars_a_reader_may_switch_on_are_their_own(): void
    {
        $mine = $this->attachFor($this->reader, 'reader@example.test');
        $theirs = $this->attachFor($this->colleague, 'colleague@example.test');

        $hers = GoogleCalendar::query()->where('account_id', $theirs->id)->firstOrFail();
        $hers->forceFill(['is_shown' => false])->save();

        // Posting a colleague's calendar row id.
        $this->actingAs($this->reader)
            ->post('/account/google-calendar/calendars', ['calendars' => [(int) $hers->id]]);

        $hers->refresh();

        $this->assertFalse((bool) $hers->is_shown, 'One reader switched on another reader\'s calendar.');
        $this->assertSame(
            0,
            GoogleCalendar::query()->where('account_id', $mine->id)->where('is_shown', true)->count(),
            'Their own calendars should all be off: the payload named none of them.'
        );
    }

    public function test_disconnecting_takes_the_cached_events_with_it(): void
    {
        $account = $this->attachFor($this->reader, 'reader@example.test');
        $calendar = GoogleCalendar::query()->where('account_id', $account->id)->firstOrFail();

        GoogleEvent::create([
            'account_id' => $account->id,
            'calendar_id' => $calendar->id,
            'google_event_id' => 'evt-1',
            'title' => 'Board meeting',
            'start_date' => '2026-08-26',
            'end_date' => '2026-08-26',
            'all_day' => true,
        ]);

        // ⚠️ `account` TRAVELS IN THE BODY NOW — see GoogleCalendarController.
        // A reader may hold more than one, so there is no longer a "the"
        // account for a bodiless disconnect to mean.
        $this->actingAs($this->reader)
            ->post('/account/google-calendar/disconnect', ['account' => (int) $account->id]);

        $this->assertSame(0, GoogleAccount::query()->count());
        $this->assertSame(0, GoogleCalendar::query()->count());
        // ⚠️ THE CASCADE IS IN THE SERVICE. There is no hard FK on these tables
        // — see the migration — so nothing else would have removed these.
        $this->assertSame(0, GoogleEvent::query()->count());
    }

    /**
     * ⚠️ THE COLLEAGUE'S REAL ACCOUNT ID, POSTED — not an empty body. `(int)
     * null` is `0`, and `forAdminAccount()` already answers null for
     * `$accountId <= 0` before it ever touches the database, so an empty POST
     * never reaches the ownership check this test is named for. Posting the
     * colleague's genuine id is what actually exercises "another reader's
     * account id is refused", rather than "no id at all is refused".
     */
    public function test_one_reader_cannot_disconnect_another(): void
    {
        $theirs = $this->attachFor($this->colleague, 'colleague@example.test');

        $this->actingAs($this->reader)
            ->post('/account/google-calendar/disconnect', ['account' => (int) $theirs->id]);

        $this->assertSame(1, GoogleAccount::query()->where('id', $theirs->id)->count());
    }

    /**
     * ⚠️ `(int)` ON AN ARRAY IS `1`, SILENTLY — see
     * {@see \App\Http\Controllers\GoogleCalendarController::accountId()}.
     * `account[]=1` in a POST body used to resolve to id 1, whatever that
     * happened to be, which on a fresh reader is their own FIRST Google
     * account. A cross-site POST cannot reach it — `SameSite=Lax` withholds the
     * session cookie and `PreventRequestForgery` wants same-origin Fetch
     * Metadata or a matching token — but a caller of our own serialising the
     * field wrong can, and so can anything an XSS could post. Anything that is
     * not a scalar must answer 0 — the same safe no-op as an id naming nobody.
     */
    public function test_a_non_scalar_account_id_disconnects_nothing(): void
    {
        $mine = $this->attachFor($this->reader, 'reader@example.test');
        $this->assertSame(1, (int) $mine->id, 'this test relies on being the very first account attached');

        $this->actingAs($this->reader)
            ->post('/account/google-calendar/disconnect', ['account' => [1]]);

        $this->assertSame(
            1,
            GoogleAccount::query()->where('id', $mine->id)->count(),
            'account[]=1 disconnected the caller\'s own first account'
        );
    }

    // ------------------------------------------------- the two React shapes

    /**
     * ⚠️ THE REFRESH TOKEN IS NEVER A PROP, ON EITHER BRANCH. `GoogleAccount::
     * $hidden` keeps it out of a serialised model, and the Google section is
     * hand-built precisely so no model is serialised at all — this searches the
     * RAW body of both answers for the token itself, which an
     * `assertJsonMissing` on a key would not.
     */
    public function test_the_google_section_answers_both_react_shapes_and_carries_no_refresh_token(): void
    {
        $this->attachFor($this->reader, 'reader@example.test');

        $secret = 'refresh-' . (int) $this->reader->id;

        // The page first: `withHeaders()` persists for the rest of the test.
        $this->actingAs($this->reader)
            ->get('/account/calendar-feeds?section=google')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/CalendarFeeds')
                ->where('section', 'google')
                ->where('feeds', null)
                ->where('subscribe', null)
                ->where('google.anchor', 'calendar-google')
                // ⚠️ `accounts`, PLURAL, REPLACES THE OLD SINGLE `account` /
                // `calendars` PAIR — see GoogleCalendarConnection::allForAdmin().
                ->where('google.accounts.0.usable', true)
                ->has('google.accounts.0.summary')
                ->has('google.accounts.0.calendars.0.name'))
            ->assertDontSee($secret, false)
            ->assertDontSee('refresh_token', false);

        $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/calendar-feeds?section=google')
            ->assertStatus(200)
            ->assertJsonPath('google.accounts.0.usable', true)
            ->assertDontSee($secret, false)
            ->assertDontSee('refresh_token', false);

        $this->flushHeaders();
    }

    /**
     * ⚠️ CONNECT STAYS A WHOLE-WINDOW NAVIGATION, WHICH IS WHY IT IS THE ONE
     * CONTROL ON THIS TAB THAT IS NOT A `fetch`. A consent screen is a
     * CROSS-ORIGIN redirect and `fetch` follows a 302 silently, so the React
     * container renders this as a real link. The `{ok, navigate}` panel branch
     * that used to sit below it had had no client since the modal only ever
     * intercepted POSTs, and Phase 8 deleted it: a panel header on THIS route
     * now gets the same redirect as a plain navigation, which is the only
     * answer that can show a consent screen.
     */
    public function test_connect_is_still_a_redirect_for_a_plain_navigation(): void
    {
        $this->actingAs($this->reader)
            ->get('/account/google-calendar/connect')
            ->assertStatus(302)
            ->assertRedirectContains('accounts.google.com');
    }

    /**
     * ⚠️ EVERY OTHER ACT ON THIS SECTION ANSWERS THE DIALOG IN JSON AND NAMES
     * ITS PANEL. `back()` here always says `google`, so a save made from the
     * Google section redraws the Google section rather than the tab's default.
     */
    public function test_the_writes_answer_the_dialog_naming_the_google_section(): void
    {
        $account = $this->attachFor($this->reader, 'reader@example.test');
        $calendar = GoogleCalendar::query()->where('account_id', $account->id)->firstOrFail();

        $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1', 'X-Requested-With' => 'XMLHttpRequest'])
            ->post('/account/google-calendar/calendars', ['calendars' => [(int) $calendar->id]])
            ->assertStatus(200)
            ->assertJsonPath('section', 'google')
            ->assertJsonPath('ok', true)
            ->assertJsonStructure(['ok', 'message', 'status', 'section']);

        // ⚠️ `account` TRAVELS IN THE BODY NOW — see GoogleCalendarController.
        $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1', 'X-Requested-With' => 'XMLHttpRequest'])
            ->post('/account/google-calendar/disconnect', ['account' => (int) $account->id])
            ->assertStatus(200)
            ->assertJsonPath('section', 'google')
            ->assertJsonStructure(['ok', 'message', 'status', 'section']);

        $this->flushHeaders();

        $this->assertSame(0, GoogleAccount::query()->count());
    }

    // -------------------------------------------------------------- helpers

    /**
     * Start a flow and return the nonce it minted.
     *
     * @return string
     */
    private function startFlow(): string
    {
        $response = $this->actingAs($this->reader)->get('/account/google-calendar/connect');

        parse_str((string) parse_url((string) $response->headers->get('Location'), PHP_URL_QUERY), $query);

        return (string) ($query['state'] ?? '');
    }

    /**
     * A Google that answers the two calls attaching makes.
     *
     * @return void
     */
    private function fakeGoogle(): void
    {
        Http::fake([
            'oauth2.googleapis.com/token' => Http::response([
                'access_token' => 'access-1',
                'refresh_token' => 'refresh-token-1',
                'scope' => GoogleAccount::SCOPE,
            ], 200),
            'www.googleapis.com/calendar/v3/users/me/calendarList*' => Http::response([
                'items' => [
                    [
                        'id' => 'reader@example.test',
                        'summary' => 'Reader',
                        'primary' => true,
                        'selected' => false,
                        'backgroundColor' => '#4285f4',
                    ],
                    [
                        'id' => 'holidays@group.v.calendar.google.com',
                        'summary' => 'Holidays',
                        'selected' => false,
                    ],
                    [
                        'id' => 'team@example.test',
                        'summary' => 'Team',
                        'selected' => true,
                    ],
                ],
            ], 200),
        ]);
    }

    /**
     * An attached account, without going through the flow.
     *
     * @param User $admin
     * @param string $email
     * @return GoogleAccount
     */
    private function attachFor(User $admin, string $email): GoogleAccount
    {
        $account = new GoogleAccount();
        $account->forceFill([
            'user_id' => (int) $admin->id,
            'account_email' => $email,
            'refresh_token' => 'refresh-' . $admin->id,
            'scope' => GoogleAccount::SCOPE,
        ])->save();

        GoogleCalendar::create([
            'account_id' => $account->id,
            'google_calendar_id' => $email,
            'summary' => 'Primary',
            'is_primary' => true,
            'is_shown' => true,
        ]);

        return $account;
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

    /**
     * @return void
     */
    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }
}
