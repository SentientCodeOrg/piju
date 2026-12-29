<?php

namespace Tests\Feature;

use App\Http\Controllers\GoogleCalendarDeviceController;
use App\Models\GoogleAccount;
use App\Models\GoogleCalendar;
use App\Models\GoogleEvent;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\NewAccessToken;
use Tests\TestCase;

/**
 * D23 (c): Google Calendar connect from the phone. The API mints a nonce bound
 * to a person and a device token; the session-less device callback is
 * authenticated by that nonce alone and bounces to a constant `piju://` URL.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/GoogleCalendarDeviceConnectTest.php
 */
final class GoogleCalendarDeviceConnectTest extends TestCase
{
    private const BACK = GoogleCalendarDeviceController::RETURN_URL . '?status=';

    private User $reader;
    private User $colleague;

    protected function setUp(): void
    {
        parent::setUp();
        \App\Support\Settings::clearCache();

        $this->reader = $this->admin('reader');
        $this->colleague = $this->admin('colleague');

        config([
            'services.google.client_id' => 'client-id.apps.googleusercontent.com',
            'services.google.client_secret' => 'client-secret',
        ]);
    }

    public function test_connect_answers_googles_consent_url_for_the_device_callback(): void
    {
        $response = $this->connect($this->phone($this->reader))->assertOk();

        $this->assertTrue($response->json('success'));
        $this->assertSame(GoogleAccount::MAX_PER_USER, $response->json('max'));
        $url = (string) $response->json('url');
        $this->assertStringStartsWith('https://accounts.google.com/o/oauth2/v2/auth?', $url);

        parse_str((string) parse_url($url, PHP_URL_QUERY), $query);
        $this->assertSame(route('app.account.google-calendar.device-callback'), $query['redirect_uri'] ?? null);
        $this->assertSame('offline', $query['access_type'] ?? null);
        $this->assertSame('consent', $query['prompt'] ?? null);
        $this->assertSame(GoogleAccount::SCOPE, $query['scope'] ?? null);
        $this->assertMatchesRegularExpression('/^[a-f0-9]{64}$/', (string) ($query['state'] ?? ''));
    }

    public function test_connect_needs_a_write_token(): void
    {
        $read = $this->reader->createToken('read', [DeviceTokens::READ]);

        $this->connect($read)->assertForbidden();
        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/account/google-calendar/connect')->assertUnauthorized();
    }

    public function test_desktop_calendar_chips_read_only_the_token_owners_events(): void
    {
        foreach ([$this->reader, $this->colleague] as $person) {
            $account = new GoogleAccount();
            $account->forceFill(['user_id' => $person->id, 'account_email' => $person->email,
                'refresh_token' => 'test-token', 'scope' => GoogleAccount::SCOPE])->save();
            $calendar = GoogleCalendar::create(['account_id' => $account->id,
                'google_calendar_id' => 'primary-' . $person->id, 'summary' => $person->username,
                'is_primary' => true, 'is_shown' => true]);
            GoogleEvent::create(['account_id' => $account->id, 'calendar_id' => $calendar->id,
                'google_event_id' => 'event-' . $person->id, 'title' => $person->username . ' meeting',
                'start_date' => '2026-09-27', 'end_date' => '2026-09-27', 'all_day' => true]);
        }

        $path = '/api/v1/calendar/chips?from=2026-09-27&to=2026-09-28';
        $this->getJson($path)->assertUnauthorized();
        $headers = ['Authorization' => 'Bearer ' . $this->reader->createToken('desktop', [DeviceTokens::READ])->plainTextToken];
        $response = $this->getJson($path, $headers)->assertOk();
        $this->assertSame(['reader meeting'], array_column($response->json('google'), 'title'));
        $this->getJson('/api/v1/calendar/chips?from=2026-01-01&to=2026-12-31', $headers)->assertUnprocessable();
    }

    /**
     * D23 finding 1: the callback never attaches — it only hands the code off
     * to a handoff id, and it is `finish()`, called by the phone's own token,
     * that writes the account.
     */
    public function test_the_callback_hands_off_and_the_owning_token_finishes_the_connection(): void
    {
        $this->fakeGoogle();
        $phone = $this->phone($this->reader);
        $state = $this->startFlow($phone);

        $handoff = $this->landForHandoff($state, 'good-code');
        $this->assertSame(0, GoogleAccount::query()->count());
        Http::assertNothingSent();

        $this->finish($phone, $handoff)->assertOk()->assertExactJson(['success' => true, 'status' => 'ok']);

        $account = GoogleAccount::query()->sole();
        $this->assertSame((int) $this->reader->id, (int) $account->user_id);
        $this->assertSame('reader@example.test', $account->account_email);

        // The exchange named the same redirect URI the consent did.
        Http::assertSent(fn (HttpRequest $r): bool => str_contains($r->url(), 'oauth2.googleapis.com/token')
            && $r['redirect_uri'] === route('app.account.google-calendar.device-callback')
            && $r['code'] === 'good-code');
    }

    public function test_a_replayed_state_is_refused(): void
    {
        Http::fake();
        $state = $this->startFlow($this->phone($this->reader));

        $this->landForHandoff($state, 'good-code');
        $this->land($state, 'good-code')->assertRedirect(self::BACK . 'invalid');
        $this->assertSame(0, GoogleAccount::query()->count());
    }

    public function test_a_replayed_handoff_is_refused(): void
    {
        $this->fakeGoogle();
        $phone = $this->phone($this->reader);
        $state = $this->startFlow($phone);
        $handoff = $this->landForHandoff($state, 'good-code');

        $this->finish($phone, $handoff)->assertExactJson(['success' => true, 'status' => 'ok']);
        GoogleAccount::query()->delete();

        $this->finish($phone, $handoff)->assertExactJson(['success' => true, 'status' => 'invalid']);
        $this->assertSame(0, GoogleAccount::query()->count());
    }

    public function test_an_expired_handoff_is_refused(): void
    {
        Http::fake();
        $phone = $this->phone($this->reader);
        $state = $this->startFlow($phone);
        $handoff = $this->landForHandoff($state, 'good-code');

        $this->travel(6)->minutes();

        $this->finish($phone, $handoff)->assertExactJson(['success' => true, 'status' => 'invalid']);
        $this->assertSame(0, GoogleAccount::query()->count());
        Http::assertNothingSent();
    }

    public function test_finish_by_a_different_token_writes_nothing(): void
    {
        $this->fakeGoogle();
        $phone = $this->phone($this->reader);
        $anotherPhone = $this->phone($this->reader);
        $state = $this->startFlow($phone);
        $handoff = $this->landForHandoff($state, 'good-code');

        $this->finish($anotherPhone, $handoff)->assertExactJson(['success' => true, 'status' => 'invalid']);

        $this->assertSame(0, GoogleAccount::query()->count());
        Http::assertNothingSent();
    }

    public function test_finish_by_a_different_user_writes_nothing(): void
    {
        $this->fakeGoogle();
        $state = $this->startFlow($this->phone($this->reader));
        $handoff = $this->landForHandoff($state, 'good-code');

        $this->finish($this->phone($this->colleague), $handoff)->assertExactJson(['success' => true, 'status' => 'invalid']);

        $this->assertSame(0, GoogleAccount::query()->count());
        Http::assertNothingSent();
    }

    /**
     * Finding 3: a claim refused because the `:spent` key was already there —
     * not merely because the state or handoff itself was forgotten — proves
     * the atomic `Cache::add()` claim, not just its cleanup.
     */
    public function test_a_pre_spent_state_key_refuses_the_callback(): void
    {
        Http::fake();
        $state = $this->startFlow($this->phone($this->reader));

        Cache::put('google_calendar.device_state.' . hash('sha256', $state) . ':spent', true, 600);

        $this->land($state, 'good-code')->assertRedirect(self::BACK . 'invalid');
        $this->assertSame(0, GoogleAccount::query()->count());
        Http::assertNothingSent();
    }

    public function test_a_pre_spent_handoff_key_refuses_finish(): void
    {
        $this->fakeGoogle();
        $phone = $this->phone($this->reader);
        $state = $this->startFlow($phone);
        $handoff = $this->landForHandoff($state, 'good-code');

        Cache::put('google_calendar.device_handoff.' . hash('sha256', $handoff) . ':spent', true, 300);

        $this->finish($phone, $handoff)->assertExactJson(['success' => true, 'status' => 'invalid']);
        $this->assertSame(0, GoogleAccount::query()->count());
    }

    public function test_an_expired_state_is_refused_before_google_is_asked(): void
    {
        Http::fake();
        $state = $this->startFlow($this->phone($this->reader));

        $this->travel(11)->minutes();

        $this->land($state, 'good-code')->assertRedirect(self::BACK . 'invalid');
        $this->assertSame(0, GoogleAccount::query()->count());
        Http::assertNothingSent();
    }

    public function test_a_forged_or_missing_state_writes_nothing(): void
    {
        Http::fake();
        $this->startFlow($this->phone($this->reader));

        $this->land(str_repeat('f', 64), 'stolen-code')->assertRedirect(self::BACK . 'invalid');
        $this->get('/account/google-calendar/device-callback?code=stolen-code')->assertRedirect(self::BACK . 'invalid');

        $this->assertSame(0, GoogleAccount::query()->count());
        Http::assertNothingSent();
    }

    /**
     * The old vulnerability this handoff exists to close: a state-authenticated
     * GET the callback used to attach directly from, completed in ANYBODY's
     * browser — including a victim's, sent the consent link by an attacker.
     * `test_finish_by_a_different_user_writes_nothing` above is the fix's
     * proof: landing the callback in the colleague's own session writes
     * nothing for the colleague, because landing writes nothing at all any
     * more; only `finish()`, called by the reader's own device token, can
     * attach for the reader.
     */
    public function test_landing_the_callback_in_anyones_session_still_writes_only_a_handoff(): void
    {
        $this->fakeGoogle();
        $state = $this->startFlow($this->phone($this->reader));

        $this->actingAs($this->colleague)
            ->get('/account/google-calendar/device-callback?code=good-code&state=' . $state
                . '&user_id=' . $this->colleague->id)
            ->assertRedirectContains('?handoff=');

        $this->assertSame(0, GoogleAccount::query()->count());
        Http::assertNothingSent();
    }

    public function test_a_token_revoked_between_the_two_requests_refuses_the_callback(): void
    {
        Http::fake();
        $phone = $this->phone($this->reader);
        $state = $this->startFlow($phone);

        app(DeviceTokens::class)->revoke($this->reader, (int) $phone->accessToken->getKey());

        $this->land($state, 'good-code')->assertRedirect(self::BACK . 'invalid');
        $this->assertSame(0, GoogleAccount::query()->count());
        Http::assertNothingSent();
    }

    public function test_access_denied_burns_the_state_and_says_denied(): void
    {
        Http::fake();
        $state = $this->startFlow($this->phone($this->reader));

        $this->get('/account/google-calendar/device-callback?error=access_denied&state=' . $state)
            ->assertRedirect(self::BACK . 'denied');
        $this->land($state, 'good-code')->assertRedirect(self::BACK . 'invalid');

        $this->assertSame(0, GoogleAccount::query()->count());
        Http::assertNothingSent();
    }

    public function test_connect_refuses_at_the_cap_and_a_finish_racing_into_it_says_full(): void
    {
        $phone = $this->phone($this->reader);

        for ($i = 1; $i < GoogleAccount::MAX_PER_USER; $i++) {
            $this->attachFor($this->reader, "existing{$i}@example.test");
        }
        $state = $this->startFlow($phone);
        $this->attachFor($this->reader, 'existing' . GoogleAccount::MAX_PER_USER . '@example.test');

        $refused = $this->connect($phone)->assertStatus(422);
        $this->assertSame(__('app.google_accounts_full', ['count' => GoogleAccount::MAX_PER_USER]), $refused->json('error'));

        $this->fakeGoogle();
        $handoff = $this->landForHandoff($state, 'good-code');
        $this->finish($phone, $handoff)->assertExactJson(['success' => true, 'status' => 'full']);
        $this->assertSame(GoogleAccount::MAX_PER_USER, GoogleAccount::query()->where('user_id', $this->reader->id)->count());
    }

    public function test_a_refusal_from_google_says_failed_and_writes_nothing(): void
    {
        Http::fake(['oauth2.googleapis.com/token' => Http::response(['error' => 'invalid_grant'], 400)]);
        $phone = $this->phone($this->reader);
        $state = $this->startFlow($phone);
        $handoff = $this->landForHandoff($state, 'bad-code');

        $this->finish($phone, $handoff)->assertExactJson(['success' => true, 'status' => 'failed']);
        $this->assertSame(0, GoogleAccount::query()->count());
    }

    public function test_the_finish_route_is_write_gated_throttled_and_not_idempotent(): void
    {
        $route = app('router')->getRoutes()->getByName('api.v1.account.google-calendar.finish');

        $this->assertNotNull($route);
        $middleware = array_filter($route->gatherMiddleware(), 'is_string');
        $this->assertContains('auth:sanctum', $middleware);
        $this->assertContains('ability:' . DeviceTokens::WRITE, $middleware);
        $this->assertContains('throttle:10,1', $middleware);
        $this->assertNotContains('idempotent', $middleware);
    }

    public function test_the_connect_route_carries_no_idempotent_middleware(): void
    {
        $route = app('router')->getRoutes()->getByName('api.v1.account.google-calendar.connect');

        $this->assertNotNull($route);
        $middleware = array_filter($route->gatherMiddleware(), 'is_string');
        $this->assertContains('auth:sanctum', $middleware);
        $this->assertContains('ability:' . DeviceTokens::WRITE, $middleware);
        $this->assertNotContains('idempotent', $middleware);
    }

    public function test_the_callback_route_is_throttled_and_sessionless(): void
    {
        $route = app('router')->getRoutes()->getByName('app.account.google-calendar.device-callback');

        $this->assertNotNull($route);
        $this->assertSame(['GET', 'HEAD'], $route->methods());
        $middleware = array_filter($route->gatherMiddleware(), 'is_string');
        $this->assertContains('throttle:30,1', $middleware);
        $this->assertNotContains('auth', $middleware);
    }

    // ------------------------------------------------------------ helpers

    private function phone(User $user): NewAccessToken
    {
        return $user->createToken('phone', DeviceTokens::ABILITIES);
    }

    private function connect(NewAccessToken $token): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->postJson('/api/v1/account/google-calendar/connect', [], [
            'Authorization' => 'Bearer ' . $token->plainTextToken,
        ]);
    }

    private function startFlow(NewAccessToken $token): string
    {
        parse_str((string) parse_url((string) $this->connect($token)->json('url'), PHP_URL_QUERY), $query);
        $this->app['auth']->forgetGuards();

        return (string) ($query['state'] ?? '');
    }

    private function land(string $state, string $code): TestResponse
    {
        return $this->get('/account/google-calendar/device-callback?code=' . $code . '&state=' . $state);
    }

    /** Lands the callback and returns the handoff id its redirect carries. */
    private function landForHandoff(string $state, string $code): string
    {
        $response = $this->land($state, $code)->assertRedirectContains('?handoff=');

        parse_str((string) parse_url((string) $response->headers->get('Location'), PHP_URL_QUERY), $query);

        return (string) ($query['handoff'] ?? '');
    }

    private function finish(NewAccessToken $token, string $handoff): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->postJson('/api/v1/account/google-calendar/finish', ['handoff' => $handoff], [
            'Authorization' => 'Bearer ' . $token->plainTextToken,
        ]);
    }

    private function fakeGoogle(): void
    {
        Http::fake([
            'oauth2.googleapis.com/token' => Http::response([
                'access_token' => 'access-1',
                'refresh_token' => 'refresh-token-1',
                'scope' => GoogleAccount::SCOPE,
            ], 200),
            'www.googleapis.com/calendar/v3/users/me/calendarList*' => Http::response([
                'items' => [['id' => 'reader@example.test', 'summary' => 'Reader', 'primary' => true]],
            ], 200),
        ]);
    }

    private function attachFor(User $admin, string $email): void
    {
        (new GoogleAccount())->forceFill([
            'user_id' => (int) $admin->id,
            'account_email' => $email,
            'refresh_token' => 'refresh-' . $admin->id,
            'scope' => GoogleAccount::SCOPE,
        ])->save();
    }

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
