<?php

namespace Tests\Feature;

use App\Models\CalendarFeed;
use App\Models\CalendarSubscription;
use App\Models\GoogleAccount;
use App\Models\GoogleCalendar;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\Links\OutboundUrlGuard;
use App\Services\Subscriptions\IcsFeedFetcher;
use App\Services\Subscriptions\SubscriptionService;
use App\Services\Subscriptions\SubscriptionSync;
use App\Services\TaskCalendarFeedService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * A3 of dev-docs/2026-09-24-desktop-settings-and-language.md: the Calendars
 * tab on `/api/v1` — the web's own actions, READ on the GET, WRITE on the
 * POSTs, and NO feed address, subscription address or key on any read.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=a3 php vendor/bin/phpunit tests/Feature/ApiCalendarSettingsTest.php
 */
final class ApiCalendarSettingsTest extends TestCase
{
    use BuildsTaskSchema, CallsTheApi;

    private const SUB_URL = 'https://p01-caldav.example.com/published/2/SUBSECRETKEY0123456789';

    private User $owner;
    private User $other;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->owner = $this->admin('owner');
        $this->other = $this->admin('other');

        $resolve = static fn (string $host): array => ['93.184.216.34'];
        $this->app->instance(SubscriptionService::class, new SubscriptionService(new OutboundUrlGuard($resolve)));
        $this->app->instance(SubscriptionSync::class, new SubscriptionSync(new IcsFeedFetcher(new OutboundUrlGuard($resolve))));
        // Only the subscription hosts: a later Google fake must not lose to it.
        Http::fake(['*example.com*' => fn () => Http::response(
            "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//t//EN\r\nEND:VCALENDAR\r\n",
            200,
            ['Content-Type' => 'text/calendar']
        )]);
    }

    private function read(): array
    {
        return ['Authorization' => 'Bearer ' . $this->owner->createToken('r', [DeviceTokens::READ])->plainTextToken];
    }

    private function write(): array
    {
        return ['Authorization' => 'Bearer ' . $this->owner->createToken('w', [DeviceTokens::READ, DeviceTokens::WRITE])->plainTextToken];
    }

    private function useDatabaseSessions(): void
    {
        config(['session.driver' => 'database']);
        $this->app['session']->forgetDrivers();
    }

    private function feedFor(User $user): CalendarFeed
    {
        return app(TaskCalendarFeedService::class)->create((int) $user->id, CalendarFeed::KIND_MINE, 'Mine', 'all');
    }

    private function subscriptionFor(User $user): CalendarSubscription
    {
        return app(SubscriptionService::class)->create((int) $user->id, self::SUB_URL, 'Team');
    }

    private function googleFor(User $user): array
    {
        $account = new GoogleAccount();
        $account->forceFill([
            'user_id' => (int) $user->id,
            'account_email' => $user->username . '@example.test',
            'refresh_token' => 'GOOGLEREFRESHSECRET-' . $user->id,
            'scope' => GoogleAccount::SCOPE,
        ])->save();

        $calendar = GoogleCalendar::create([
            'account_id' => $account->id,
            'google_calendar_id' => $user->username . '@example.test',
            'summary' => 'Primary',
            'is_primary' => true,
            'is_shown' => true,
        ]);

        return [$account, $calendar];
    }

    private function again(): void
    {
        $this->app['auth']->forgetGuards();
    }

    // ------------------------------------------------------------- reads

    public function test_no_read_carries_a_feed_address_subscription_address_or_key(): void
    {
        $feed = $this->feedFor($this->owner);
        $token = (string) DB::table('calendar_feeds')->where('id', $feed->id)->value('token');
        $this->subscriptionFor($this->owner);
        $this->googleFor($this->owner);
        config(['services.google.client_id' => 'id', 'services.google.client_secret' => 'GOOGLECLIENTSECRET']);

        $headers = $this->read();

        $feeds = $this->getJson('/api/v1/account/calendar-feeds?section=feeds', $headers)
            ->assertOk()
            ->assertJsonPath('feeds.rows.0.id', (int) $feed->id)
            ->assertJsonPath('feeds.rows.0.includeCompleted', false);
        foreach (['url', 'webcal', 'googleUrl'] as $key) {
            $feeds->assertJsonMissingPath('feeds.rows.0.' . $key);
        }

        $this->again();
        $subscribe = $this->getJson('/api/v1/account/calendar-feeds?section=subscribe', $headers)
            ->assertOk()
            ->assertJsonPath('subscribe.rows.0.host', 'p01-caldav.example.com/…');

        $this->again();
        $google = $this->getJson('/api/v1/account/calendar-feeds?section=google', $headers)
            ->assertOk()
            ->assertJsonPath('google.accounts.0.calendars.0.isShown', true);

        // The subscribe copy names the `webcal://` scheme in a hint; the feeds
        // section has no reason to say it at all.
        $this->assertStringNotContainsString('webcal', $feeds->getContent());

        foreach ([$feeds, $subscribe, $google] as $response) {
            $body = $response->getContent();
            $this->assertStringNotContainsString($token, $body);
            $this->assertStringNotContainsString('cid=', $body);
            $this->assertStringNotContainsString('SUBSECRETKEY', $body);
            $this->assertStringNotContainsString('GOOGLEREFRESHSECRET', $body);
            $this->assertStringNotContainsString('GOOGLECLIENTSECRET', $body);
        }

        // The web page still hands its reader the address — the fork is api-only.
        $this->again();
        $this->actingAs($this->owner)
            ->getJson('/account/calendar-feeds?section=feeds', ['X-Tasks-Panel' => '1'])
            ->assertOk()
            ->assertJsonPath('feeds.rows.0.webcal', fn ($v) => is_string($v) && str_contains($v, $token));
    }

    public function test_a_read_token_reads_and_cannot_write(): void
    {
        $feed = $this->feedFor($this->owner);
        $sub = $this->subscriptionFor($this->owner);
        [$account, $calendar] = $this->googleFor($this->owner);
        $headers = $this->read();

        $this->getJson('/api/v1/account/calendar-feeds', $headers)->assertOk();

        foreach ([
            ['/api/v1/account/calendar-feeds/' . $feed->id, ['name' => 'X']],
            ['/api/v1/account/calendar-feeds/' . $feed->id . '/delete', []],
            ['/api/v1/account/google-calendar/refresh', ['account' => $account->id]],
            ['/api/v1/account/google-calendar/calendars', ['calendars' => []]],
            ['/api/v1/account/google-calendar/disconnect', ['account' => $account->id]],
            ['/api/v1/account/calendar-subscriptions', ['url' => self::SUB_URL . 'x', 'name' => 'Y']],
            ['/api/v1/account/calendar-subscriptions/' . $sub->id, ['name' => 'Z']],
            ['/api/v1/account/calendar-subscriptions/' . $sub->id . '/refresh', []],
            ['/api/v1/account/calendar-subscriptions/' . $sub->id . '/delete', []],
        ] as [$path, $body]) {
            $this->again();
            $this->postJson($path, $body, $headers)->assertForbidden();
        }

        $this->assertSame(1, CalendarFeed::query()->count());
        $this->assertSame(1, CalendarSubscription::query()->count());
        $this->assertSame(1, GoogleAccount::query()->count());
        $this->assertTrue((bool) $calendar->fresh()->is_shown);
    }

    public function test_unauthenticated_is_refused(): void
    {
        $this->getJson('/api/v1/account/calendar-feeds')->assertUnauthorized();
        foreach ([
            '/api/v1/account/calendar-feeds/1',
            '/api/v1/account/calendar-feeds/1/delete',
            '/api/v1/account/google-calendar/refresh',
            '/api/v1/account/google-calendar/calendars',
            '/api/v1/account/google-calendar/disconnect',
            '/api/v1/account/calendar-subscriptions',
            '/api/v1/account/calendar-subscriptions/1',
            '/api/v1/account/calendar-subscriptions/1/refresh',
            '/api/v1/account/calendar-subscriptions/1/delete',
        ] as $path) {
            $this->postJson($path, [])->assertUnauthorized();
        }
    }

    public function test_the_browser_only_acts_are_not_mounted(): void
    {
        $feed = $this->feedFor($this->owner);
        $headers = $this->write();

        // The GET is mounted, so a POST to its path is a 405, not a create.
        $this->postJson('/api/v1/account/calendar-feeds', ['kind' => 'mine'], $headers)->assertStatus(405);
        $this->assertSame(1, CalendarFeed::query()->count());
        $this->again();
        $this->postJson('/api/v1/account/calendar-feeds/' . $feed->id . '/regenerate', [], $headers)->assertNotFound();
        $this->again();
        $this->getJson('/api/v1/account/google-calendar/connect', $headers)->assertStatus(405);
        $this->again();
        $this->getJson('/api/v1/account/google-calendar/callback', $headers)->assertNotFound();
        $this->again();
        $this->postJson('/api/v1/account/email/regenerate', [], $headers)->assertNotFound();
    }

    // ------------------------------------------------------------- writes

    public function test_writes_answer_json_write_no_session_and_persist(): void
    {
        $this->useDatabaseSessions();
        $feed = $this->feedFor($this->owner);
        $sub = $this->subscriptionFor($this->owner);
        [$account, $calendar] = $this->googleFor($this->owner);
        $headers = $this->write();
        $before = DB::table('sessions')->count();

        $this->postJson('/api/v1/account/calendar-feeds/' . $feed->id, ['name' => 'Renamed', 'include_completed' => '1'], $headers)
            ->assertOk()->assertJson(['ok' => true, 'status' => 'success', 'section' => 'feeds']);
        $this->assertSame('Renamed', $feed->fresh()->name);
        $this->assertTrue((bool) $feed->fresh()->include_completed);

        $this->again();
        $this->postJson('/api/v1/account/google-calendar/calendars', ['calendars' => []], $headers)
            ->assertOk()->assertJson(['ok' => true, 'section' => 'google']);
        $this->assertFalse((bool) $calendar->fresh()->is_shown);

        $this->again();
        $this->postJson('/api/v1/account/calendar-subscriptions/' . $sub->id, ['name' => 'Renamed', 'is_shown' => '1'], $headers)
            ->assertOk()->assertJson(['ok' => true, 'section' => 'subscribe']);
        $this->assertSame('Renamed', $sub->fresh()->name);

        $this->again();
        $added = $this->postJson('/api/v1/account/calendar-subscriptions', ['url' => 'https://other.example.com/cal/NEWSECRET.ics', 'name' => 'New'], $headers)
            ->assertOk()->assertJson(['ok' => true, 'section' => 'subscribe']);
        $this->assertStringNotContainsString('NEWSECRET', $added->getContent());
        $this->assertSame(2, CalendarSubscription::query()->count());

        $this->again();
        $this->postJson('/api/v1/account/calendar-subscriptions/' . $sub->id . '/refresh', [], $headers)
            ->assertOk()->assertJson(['section' => 'subscribe']);

        $this->again();
        $this->postJson('/api/v1/account/calendar-subscriptions/' . $sub->id . '/delete', [], $headers)
            ->assertOk()->assertJson(['ok' => true, 'section' => 'subscribe']);
        $this->assertNull($sub->fresh());

        $this->again();
        $this->postJson('/api/v1/account/calendar-feeds/' . $feed->id . '/delete', [], $headers)
            ->assertOk()->assertJson(['ok' => true, 'section' => 'feeds']);
        $this->assertNull($feed->fresh());

        $this->again();
        $this->postJson('/api/v1/account/google-calendar/disconnect', ['account' => $account->id], $headers)
            ->assertOk()->assertJson(['ok' => true, 'section' => 'google']);
        $this->assertNull($account->fresh());

        $this->assertSame($before, DB::table('sessions')->count());
        $this->assertFalse(session()->has('flash'));
    }

    public function test_google_refresh_answers_json_and_writes_no_session(): void
    {
        $this->useDatabaseSessions();
        [$account] = $this->googleFor($this->owner);
        config(['services.google.client_id' => 'id', 'services.google.client_secret' => 'secret']);
        Http::fake([
            'oauth2.googleapis.com/token' => Http::response(['access_token' => 'a', 'scope' => GoogleAccount::SCOPE]),
            'www.googleapis.com/calendar/v3/users/me/calendarList*' => Http::response(['items' => []]),
            'www.googleapis.com/calendar/v3/calendars/*' => Http::response(['items' => []]),
        ]);
        $before = DB::table('sessions')->count();

        $this->postJson('/api/v1/account/google-calendar/refresh', ['account' => $account->id], $this->write())
            ->assertOk()
            ->assertJson(['ok' => true, 'status' => 'success', 'section' => 'google']);

        $this->assertNotNull($account->fresh()->last_synced_at);
        $this->assertSame($before, DB::table('sessions')->count());
    }

    /**
     * ⚠️ ACCOUNT-LEVEL, SO THE CROSS CHECK IS PER READER, NOT PER TENANT: a
     * WRITE token naming another reader's row changes nothing.
     */
    public function test_a_write_token_cannot_reach_another_readers_rows(): void
    {
        $feed = $this->feedFor($this->other);
        $sub = $this->subscriptionFor($this->other);
        [$account, $calendar] = $this->googleFor($this->other);
        $headers = $this->write();

        $this->postJson('/api/v1/account/calendar-feeds/' . $feed->id, ['name' => 'Hijack'], $headers)
            ->assertJson(['ok' => false]);
        foreach ([
            ['/api/v1/account/calendar-feeds/' . $feed->id . '/delete', []],
            ['/api/v1/account/google-calendar/calendars', ['calendars' => []]],
            ['/api/v1/account/google-calendar/disconnect', ['account' => $account->id]],
            ['/api/v1/account/calendar-subscriptions/' . $sub->id, ['name' => 'Hijack']],
            ['/api/v1/account/calendar-subscriptions/' . $sub->id . '/delete', []],
            ['/api/v1/account/calendar-subscriptions/' . $sub->id . '/refresh', []],
            ['/api/v1/account/google-calendar/refresh', ['account' => $account->id]],
        ] as [$path, $body]) {
            $this->again();
            $this->postJson($path, $body, $headers)->assertOk();
        }

        // Neither refresh fetched anything on the other reader's behalf.
        Http::assertNothingSent();
        $this->assertNull($sub->fresh()->last_synced_at);
        $this->assertNull($sub->fresh()->last_error_at);
        $this->assertNull($account->fresh()->last_synced_at);
        $this->assertNull($account->fresh()->last_error_at);

        $this->assertSame('Mine', $feed->fresh()->name);
        $this->assertSame('Team', $sub->fresh()->name);
        $this->assertNotNull($account->fresh());
        $this->assertTrue((bool) $calendar->fresh()->is_shown);

        // And the owner's own GET lists none of them.
        $this->again();
        $this->getJson('/api/v1/account/calendar-feeds?section=subscribe', $headers)
            ->assertOk()->assertJsonCount(0, 'subscribe.rows');
    }

    // ------------------------------------------------------------- limits

    /**
     * ⚠️ THE THROTTLE READS THE LAST ATTEMPT. A failing address writes
     * `last_error_at` and never `last_synced_at`, so a throttle on the latter
     * let it be fetched on every press. And the stored error, shown back on
     * the GET, carries no address.
     */
    public function test_a_failing_subscription_is_not_refetched_within_a_minute_and_its_error_names_no_address(): void
    {
        $sub = app(SubscriptionService::class)->create((int) $this->owner->id, 'https://calendar.acmecorp.com/FAILSECRET.ics', 'Down');
        Http::fake(['calendar.acmecorp.com/*' => Http::response('', 503)]);
        $headers = $this->write();

        $this->postJson('/api/v1/account/calendar-subscriptions/' . $sub->id . '/refresh', [], $headers)
            ->assertOk()->assertJson(['status' => 'danger']);
        $this->assertNotNull($sub->fresh()->last_error_at);
        $this->assertNull($sub->fresh()->last_synced_at);

        $this->again();
        $this->postJson('/api/v1/account/calendar-subscriptions/' . $sub->id . '/refresh', [], $headers)
            ->assertOk()->assertJson(['status' => 'warning']);
        Http::assertSentCount(1);

        $this->again();
        $body = $this->getJson('/api/v1/account/calendar-feeds?section=subscribe', $headers)
            ->assertOk()
            ->assertJsonPath('subscribe.rows.0.error', fn ($v) => is_string($v) && $v !== '')
            ->getContent();
        $this->assertStringNotContainsString('FAILSECRET', $body);
        $this->assertStringNotContainsString('acmecorp.com/F', $body);
    }

    /**
     * ⚠️ HIDE → SHOW IS A REFRESH TOO, so it is throttled like one: it used to
     * clear `last_synced_at` and fetch, once per toggle, without limit.
     */
    public function test_a_hide_show_loop_fetches_once_a_minute(): void
    {
        $sub = $this->subscriptionFor($this->owner);
        $headers = $this->write();
        $path = '/api/v1/account/calendar-subscriptions/' . $sub->id;

        $this->postJson($path . '/refresh', [], $headers)->assertOk();
        Http::assertSentCount(1);

        foreach (range(1, 3) as $i) {
            $this->again();
            $this->postJson($path, ['name' => 'Team'], $headers)->assertOk();
            $this->again();
            $this->postJson($path, ['name' => 'Team', 'is_shown' => '1'], $headers)->assertOk();
        }
        Http::assertSentCount(1);

        $this->travel(61)->seconds();
        $this->again();
        $this->postJson($path, ['name' => 'Team'], $headers)->assertOk();
        $this->again();
        $this->postJson($path, ['name' => 'Team', 'is_shown' => '1'], $headers)->assertOk();
        Http::assertSentCount(2);
    }

    /**
     * ⚠️ A 5xx FROM GOOGLE IS AN ATTEMPT. It used to record nothing at all on
     * a hand refresh, so the throttle — which read only `last_synced_at` —
     * never engaged on exactly the failure pressing again makes worse.
     */
    public function test_a_failing_google_refresh_is_recorded_and_not_retried_within_a_minute(): void
    {
        [$account] = $this->googleFor($this->owner);
        config(['services.google.client_id' => 'id', 'services.google.client_secret' => 'secret']);
        Http::fake(['oauth2.googleapis.com/token' => Http::response(['error' => 'backend'], 503)]);
        $headers = $this->write();

        $this->postJson('/api/v1/account/google-calendar/refresh', ['account' => $account->id], $headers)
            ->assertOk()->assertJson(['status' => 'danger']);
        $this->assertNotNull($account->fresh()->last_error_at);
        $this->assertNotNull($account->fresh()->last_error);
        $this->assertNotNull($account->fresh()->refresh_token, 'A 5xx is not a revocation.');

        $this->again();
        $this->postJson('/api/v1/account/google-calendar/refresh', ['account' => $account->id], $headers)
            ->assertOk()->assertJson(['status' => 'warning']);
        Http::assertSentCount(1);
    }

    /**
     * ⚠️ `ability:` RUNS BEFORE `idempotent`. The key is the user's, so the
     * other way round a READ token replayed a WRITE token's stored answer.
     */
    public function test_a_read_token_cannot_replay_a_write_key(): void
    {
        $sub = $this->subscriptionFor($this->owner);
        $key = ['X-Idempotency-Key' => 'a3f-replay-key-0123456789'];

        $this->postJson('/api/v1/account/calendar-subscriptions/' . $sub->id, ['name' => 'Written', 'is_shown' => '1'], $this->write() + $key)
            ->assertOk()->assertJson(['ok' => true]);

        $this->again();
        $this->postJson('/api/v1/account/calendar-subscriptions/' . $sub->id, ['name' => 'Written', 'is_shown' => '1'], $this->read() + $key)
            ->assertForbidden();
    }

    /**
     * ⚠️ ONE BUDGET, WEB AND API: ten subscription writes a minute per reader,
     * and the eleventh is refused whichever door it comes through.
     */
    public function test_subscription_writes_share_one_throttle_across_web_and_api(): void
    {
        $headers = $this->write();

        foreach (range(1, 10) as $i) {
            $this->again();
            $this->postJson('/api/v1/account/calendar-subscriptions/999999/delete', [], $headers)->assertOk();
        }

        $this->again();
        $this->actingAs($this->owner)
            ->postJson('/account/calendar-subscriptions/999999/delete')
            ->assertStatus(429);
    }

    /**
     * A refused add and an invalid one answer without quoting the address.
     */
    public function test_a_refused_or_invalid_add_echoes_nothing(): void
    {
        $headers = $this->write();

        foreach (['http://127.0.0.1/PRIVSECRET.ics', 'ftp://calendar.acmecorp.com/FTPSECRET.ics', 'not a url INVALIDSECRET'] as $url) {
            $this->again();
            $body = $this->postJson('/api/v1/account/calendar-subscriptions', ['url' => $url, 'name' => 'X'], $headers)->getContent();
            foreach (['PRIVSECRET', 'FTPSECRET', 'INVALIDSECRET', '127.0.0.1', 'acmecorp'] as $needle) {
                $this->assertStringNotContainsString($needle, $body);
            }
        }

        $this->assertSame(0, CalendarSubscription::query()->count());
        Http::assertNothingSent();
    }
}
