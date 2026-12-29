<?php

namespace Tests\Feature;

use App\Models\AppleGrant;
use App\Models\Identity;
use App\Models\TwoFactorSetting;
use App\Models\User;
use App\Services\Auth\Social\AppleProvider;
use App\Services\Auth\Social\GoogleProvider;
use App\Services\Auth\TwoFactorService;
use App\Services\TenantProvisioner;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Inertia\Testing\AssertableInertia;
use PragmaRX\Google2FA\Google2FA;
use Tests\TestCase;

/**
 * Signing in with Google or Apple.
 *
 * ⚠️ MOST OF THIS IS REFUSALS, which is the shape of the feature. A sign-in
 * that works is two redirects; the ways it goes wrong are all quiet — a state
 * that came from another flow, a token minted for another application, a nonce
 * from a previous attempt, an address that already belongs to somebody.
 *
 * ⚠️ AND THE ONE THAT IS NOT A REFUSAL IS THE FIRST ARRIVAL. It writes a
 * `users` row, a personal workspace and an identity in one transaction on
 * the provisioning connection — the rule `RegisterController` learned, because
 * an account with no workspace signs in perfectly and finds an application
 * with nothing in it and no screen saying why.
 *
 * @package Tests\Feature
 */
class SocialSignInTest extends TestCase
{
    private const CLIENT = 'client.apps.googleusercontent.com';
    private const SUBJECT = '110248495921238986420';

    protected function setUp(): void
    {
        parent::setUp();

        Config::set('social.providers.google', [
            'label' => 'Google',
            'client_id' => self::CLIENT,
            'client_secret' => 'a-google-client-secret',
        ]);

        // A real EC key, so the client secret Apple is sent is really signed.
        $key = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
        openssl_pkey_export($key, $pem);

        Config::set('social.providers.apple', [
            'label' => 'Apple',
            'client_id' => 'app.piju.web',
            'team_id' => 'TEAMID1234',
            'key_id' => 'KEYID5678',
            'private_key' => $pem,
        ]);

        Config::set('social.lifetime', 900);

        // ⚠️ ONE FAKE, READING A PROPERTY, AND IT HAS TO BE. `Http::fake()`
        // MERGES stubs rather than replacing them, and the first match wins —
        // so a test that faked the token endpoint twice was answered both times
        // with the FIRST token, whose nonce belonged to a flow that had already
        // finished. That reads as "the second sign-in is refused", which is a
        // convincing bug in the product that is really a bug in the test.
        Http::fake(fn () => Http::response([
            'access_token' => 'an-access-token',
            'token_type' => 'Bearer',
            'id_token' => $this->idToken,
            // Apple's; Google's answer carries one too and nothing keeps it.
            'refresh_token' => 'r.apple-refresh',
        ]));
    }

    /** What the next token exchange will answer with. */
    private string $idToken = '';

    // ------------------------------------------------------------ the buttons

    /**
     * ⚠️ THE OFFER IS A PROP NOW, NOT AN `id` IN THE MARKUP. `/login` is an
     * Inertia screen since Phase 7's batch 1; the buttons are drawn by
     * `resources/js/web/guest/SocialWays.tsx`, which keeps the same
     * `id="social-{slug}"` on each anchor and is pinned by its own vitest file.
     * What is the server's — which providers are offered, with what label and
     * what destination — is what belongs here, and it has not changed.
     */
    public function test_the_sign_in_page_offers_the_providers_that_are_configured(): void
    {
        $this->get('/login')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Auth/Login')
                ->has('social.ways', 2)
                ->where('social.ways.0.slug', 'google')
                ->where('social.ways.0.label', 'Continue with Google')
                ->where('social.ways.0.href', route('social.redirect', ['provider' => 'google']))
                ->where('social.ways.1.slug', 'apple'));
    }

    /**
     * ⚠️ AND NOTHING AT ALL WHEN THERE IS NOTHING TO OFFER. A button that opens
     * a consent screen for an empty client id fails at Google's end, with
     * Google's error page, and reads as this product being broken.
     *
     * ⚠️ AN EMPTY LIST, NOT AN ABSENT STRING. The old form of this test looked
     * for `id="social-google"` in the HTML, which after the port is absent for
     * a second reason — the buttons are drawn by the browser — so it would have
     * passed whatever the server decided. `social.ways` being empty is the fact
     * that cannot pass by accident, and the view's own test proves an empty
     * list draws nothing.
     */
    public function test_a_deployment_with_no_credentials_draws_no_buttons(): void
    {
        Config::set('social.providers.google.client_id', '');
        Config::set('social.providers.google.client_secret', '');
        Config::set('social.providers.apple.private_key', '');

        $this->get('/login')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Auth/Login')
                ->has('social.ways', 0));
    }

    public function test_an_unconfigured_provider_starts_nothing(): void
    {
        Config::set('social.providers.apple.private_key', '');

        $this->get('/login/apple')
            ->assertRedirect('/login')
            ->assertSessionHasErrors('social');
    }

    // -------------------------------------------------------- the way through

    public function test_the_start_sends_the_browser_to_google_with_both_nonces(): void
    {
        $to = $this->get('/login/google')->assertRedirect()->headers->get('Location');

        $this->assertStringStartsWith(GoogleProvider::AUTH_URI, (string) $to);

        $query = $this->queryOf((string) $to);

        $this->assertSame(self::CLIENT, $query['client_id']);
        $this->assertSame('code', $query['response_type']);
        $this->assertSame('openid email profile', $query['scope']);
        $this->assertSame(route('social.callback', ['provider' => 'google']), $query['redirect_uri']);
        $this->assertNotSame('', $query['state']);
        $this->assertNotSame('', $query['nonce']);
        // Two different nonces, guarding two different things: one comes back
        // on the redirect, the other inside the token.
        $this->assertNotSame($query['state'], $query['nonce']);
    }

    /**
     * ⚠️ THE TWO PARAMETERS THAT MAKE APPLE'S CALLBACK A POST. Asking for any
     * scope forces `form_post`, and asking for none makes an account with no
     * address on it — so this pair is not a preference, it is the trade.
     */
    public function test_apple_is_asked_for_a_form_post_because_it_is_asked_for_scopes(): void
    {
        $to = $this->get('/login/apple')->assertRedirect()->headers->get('Location');

        $this->assertStringStartsWith(AppleProvider::AUTH_URI, (string) $to);

        $query = $this->queryOf((string) $to);

        $this->assertSame('name email', $query['scope']);
        $this->assertSame('form_post', $query['response_mode']);
        $this->assertSame('app.piju.web', $query['client_id']);
    }

    public function test_a_first_arrival_makes_an_account_and_a_personal_workspace(): void
    {
        $flow = $this->startGoogle();
        $this->answerWith($this->tokenFor(['nonce' => $flow['nonce'], 'name' => 'Ada Lovelace']));

        $this->get('/login/google/callback?code=an-auth-code&state=' . $flow['state'])
            ->assertRedirect();

        $this->assertTrue(Auth::check());

        $user = User::where('email', 'ada@example.test')->first();
        $this->assertNotNull($user);
        $this->assertSame((int) $user->id, Auth::id());
        $this->assertSame('Ada Lovelace', $user->full_name);
        // ⚠️ NO PASSWORD, AND NOT AN EMPTY HASH EITHER — a hash of the empty
        // string is a password somebody could type.
        $this->assertNull($user->password_hash);

        $identity = Identity::where('provider', 'google')->where('subject', self::SUBJECT)->first();
        $this->assertNotNull($identity);
        $this->assertSame((int) $user->id, (int) $identity->user_id);

        // ⚠️ THE WORKSPACE IS THE HALF THAT WOULD FAIL QUIETLY. Without it
        // this account signs in and finds an application with nothing in it.
        $this->assertSame(
            1,
            DB::connection('pgsql_provisioning')->table('tenants')
                ->where('personal_for_user_id', $user->id)->count()
        );
    }

    public function test_a_second_arrival_finds_the_same_account(): void
    {
        $first = $this->startGoogle();
        $this->answerWith($this->tokenFor(['nonce' => $first['nonce']]));
        $this->get('/login/google/callback?code=one&state=' . $first['state']);

        $user = User::where('email', 'ada@example.test')->firstOrFail();
        $this->post('/logout');

        $second = $this->startGoogle();
        $this->answerWith($this->tokenFor(['nonce' => $second['nonce']]));
        $this->get('/login/google/callback?code=two&state=' . $second['state'])->assertRedirect();

        $this->assertSame((int) $user->id, Auth::id());
        $this->assertSame(1, User::where('email', 'ada@example.test')->count());
        $this->assertSame(1, Identity::where('provider', 'google')->count());
    }

    /**
     * ⚠️ THE CASE PEOPLE ACTUALLY MEET, AND IT USED TO BE A DEAD END: registered
     * with a password, pressed "Continue with Google" a month later. A verified
     * address that already belongs to a live account ATTACHES to it — the same
     * thing they would get by signing in and linking by hand — because the
     * provider verified the address and whoever holds that mailbox could
     * already take the account with a password reset.
     */
    public function test_a_verified_address_already_here_links_instead_of_refusing(): void
    {
        $person = $this->personCalled('ada@example.test');

        $flow = $this->startGoogle();
        $this->answerWith($this->tokenFor(['nonce' => $flow['nonce']]));

        $this->get('/login/google/callback?code=an-auth-code&state=' . $flow['state'])
            ->assertRedirect();

        $this->assertSame((int) $person->id, Auth::id());

        $identity = Identity::where('provider', 'google')->where('subject', self::SUBJECT)->first();
        $this->assertNotNull($identity);
        $this->assertSame((int) $person->id, (int) $identity->user_id);

        // One account, not two, and the one that was already here.
        $this->assertSame(1, User::whereRaw('lower(email) = ?', ['ada@example.test'])->count());
        // And it is said out loud: a new way in that appeared silently is one
        // nobody would think to look for.
        $this->assertSame('success', session('flash')['type'] ?? null);
        $this->assertStringContainsString('Google', (string) (session('flash')['message'] ?? ''));
    }

    /**
     * ⚠️ AN UNCONFIRMED ACCOUNT MAY BE SOMEBODY ELSE'S AT THIS ADDRESS.
     * Registering asks for no proof, so whoever made it can have fitted it
     * with every way back in; the first person to prove the address gets an
     * account none of them still opens.
     */
    public function test_an_unconfirmed_account_is_reclaimed_before_it_is_linked(): void
    {
        $user = $this->personCalled('ada@example.test');
        $id = (int) $user->id;
        $this->plantWaysIn($id);
        $user->createToken('their phone');

        $flow = $this->startGoogle();
        $this->answerWith($this->tokenFor(['nonce' => $flow['nonce']]));
        $this->get('/login/google/callback?code=an-auth-code&state=' . $flow['state'])->assertRedirect();

        $this->assertSame($id, Auth::id());
        $user->refresh();
        $this->assertNotNull($user->email_verified_at);
        $this->assertNull($user->password_hash);
        foreach (['passkeys', 'two_factor_settings', 'personal_access_tokens', 'calendar_feeds', 'mail_tokens'] as $table) {
            $column = $table === 'personal_access_tokens' ? 'tokenable_id' : 'user_id';
            $this->assertSame(0, DB::table($table)->where($column, $id)->count(), $table);
        }
        // The browser and session they left; this sign-in records its own.
        $this->assertFalse(DB::table('known_devices')->where('token_hash', str_repeat('a', 64))->exists());
        $this->assertFalse(DB::table('sessions')->where('id', $this->plantedSession)->exists());
        // The identity they planted is gone; only the one just proven is left.
        $this->assertSame([self::SUBJECT], Identity::where('user_id', $id)->pluck('subject')->all());
        $this->assertStringContainsString('Google', (string) (session('flash')['message'] ?? ''));
        $this->assertSame(__('auth.social_reclaimed', ['name' => 'Google']), session('flash')['message'] ?? null);
        // The workspace stays: in the commonest case it is the owner's own.
        $this->assertSame(1, DB::connection('pgsql_reporting')->table('tenant_users')->where('user_id', $id)->count());
    }

    /** Through Apple: their grant is revoked and gone, the owner's own is kept. */
    public function test_reclaiming_through_apple_revokes_their_grant_and_keeps_the_owners(): void
    {
        $user = $this->personCalled('ada@example.test');
        Identity::create(['user_id' => $user->id, 'provider' => 'apple', 'subject' => 'their-apple', 'email' => 'x@privaterelay.appleid.com', 'last_seen_at' => now()]);
        AppleGrant::create(['user_id' => $user->id, 'client_id' => 'app.piju.web', 'refresh_token' => 'r.theirs']);

        $flow = $this->start('apple');
        $this->answerApple($flow, 'the-owners-apple', 'ada@example.test')->assertRedirect();

        $this->assertSame((int) $user->id, Auth::id());
        $this->assertSame(['the-owners-apple'], Identity::where('user_id', $user->id)->pluck('subject')->all());
        $this->assertSame(['r.apple-refresh'], AppleGrant::where('user_id', $user->id)->pluck('refresh_token')->all());
        Http::assertSent(fn ($request) => $request->url() === AppleProvider::REVOKE_URI && $request['token'] === 'r.theirs');
    }

    /** A confirmed account was its owner's all along: nothing is taken from it. */
    public function test_a_confirmed_account_keeps_every_way_in_when_linked(): void
    {
        $user = $this->personCalled('ada@example.test', confirmed: true);
        $id = (int) $user->id;
        $this->plantWaysIn($id);

        $flow = $this->startGoogle();
        $this->answerWith($this->tokenFor(['nonce' => $flow['nonce']]));
        $this->get('/login/google/callback?code=an-auth-code&state=' . $flow['state'])->assertRedirect('/two-factor-challenge');

        $this->assertNotNull($user->fresh()->password_hash);
        foreach (['passkeys', 'two_factor_settings', 'known_devices', 'calendar_feeds', 'mail_tokens'] as $table) {
            $this->assertSame(1, DB::table($table)->where('user_id', $id)->count(), $table);
        }
        $this->assertSame(2, Identity::where('user_id', $id)->count());
    }

    /**
     * A passkey, a confirmed second factor, a trusted browser, a session, an
     * Apple identity, a calendar feed and an email-to-task address.
     */
    private string $plantedSession = '';

    private function plantWaysIn(int $userId): void
    {
        DB::table('passkeys')->insert(['user_id' => $userId, 'credential_id' => 'planted', 'source' => '{}', 'name' => 'Theirs', 'created_at' => now(), 'updated_at' => now()]);
        $twoFactor = app(TwoFactorService::class);
        $twoFactor->stageSecret($userId, $twoFactor->newSecret());
        TwoFactorSetting::where('user_id', $userId)->update(['totp_confirmed_at' => now()]);
        DB::table('known_devices')->insert(['user_id' => $userId, 'token_hash' => str_repeat('a', 64), 'last_seen_at' => now()]);
        $this->plantedSession = Str::random(40);
        DB::table('sessions')->insert(['id' => $this->plantedSession, 'user_id' => $userId, 'payload' => '', 'last_activity' => time()]);
        Identity::create(['user_id' => $userId, 'provider' => 'apple', 'subject' => 'their-apple', 'email' => 'x@privaterelay.appleid.com', 'last_seen_at' => now()]);
        DB::table('calendar_feeds')->insert(['user_id' => $userId, 'token' => str_repeat('b', 64), 'kind' => 'mine', 'name' => 'Feed', 'created_at' => now()]);
        DB::table('mail_tokens')->insert(['user_id' => $userId, 'token' => str_repeat('c', 32), 'created_at' => now()]);
    }

    /** The address is matched with the case folded, which the index does not. */
    public function test_an_address_differing_only_in_case_links_to_the_same_account(): void
    {
        $person = $this->personCalled('Ada@Example.test');

        $flow = $this->startGoogle();
        $this->answerWith($this->tokenFor(['nonce' => $flow['nonce'], 'email' => 'ada@example.test']));

        $this->get('/login/google/callback?code=an-auth-code&state=' . $flow['state'])
            ->assertRedirect();

        $this->assertSame((int) $person->id, Auth::id());
        $this->assertSame(1, User::whereRaw('lower(email) = ?', ['ada@example.test'])->count());
    }

    /**
     * ⚠️ AND A SUSPENDED ACCOUNT IS NOT A MATCH. Attaching to one would sign
     * somebody into an account this application has shut, through a door that
     * never sees a password.
     */
    public function test_a_suspended_account_at_that_address_is_not_linked_to(): void
    {
        $person = $this->personCalled('ada@example.test');
        DB::table('users')->where('id', $person->id)->update(['is_active' => false]);

        $flow = $this->startGoogle();
        $this->answerWith($this->tokenFor(['nonce' => $flow['nonce']]));

        $this->get('/login/google/callback?code=an-auth-code&state=' . $flow['state'])
            ->assertRedirect('/login')
            ->assertSessionHasErrors('social');

        $this->assertGuest();
        $this->assertSame(0, Identity::where('provider', 'google')->count());
    }

    /**
     * ⚠️ THE GUARD AGAINST A SECOND ACCOUNT AT ONE ADDRESS, case folded —
     * what `SocialSignIn::createUserFor()` asks again to settle a race.
     */
    public function test_an_address_already_held_is_not_free_whatever_its_case(): void
    {
        $this->personCalled('ada@example.test');

        $refused = false;

        try {
            app(\App\Services\Identities\IdentityDirectory::class)
                ->assertAddressIsFree('ADA@example.test');
        } catch (\App\Services\Identities\IdentityRefused $e) {
            $refused = true;
        }

        $this->assertTrue($refused, 'An address already held, in another case, must not read as free.');
    }

    // --------------------------------------------------------- the refusals

    public function test_state_from_another_flow_is_refused(): void
    {
        $flow = $this->startGoogle();
        $this->answerWith($this->tokenFor(['nonce' => $flow['nonce']]));

        $this->get('/login/google/callback?code=an-auth-code&state=' . str_repeat('x', 40))
            ->assertRedirect('/login')
            ->assertSessionHasErrors('social');

        $this->assertGuest();
        Http::assertNothingSent();
    }

    public function test_a_callback_with_no_flow_at_all_is_refused(): void
    {
        $this->answerWith($this->tokenFor(['nonce' => 'anything']));

        $this->get('/login/google/callback?code=an-auth-code&state=' . str_repeat('x', 40))
            ->assertRedirect('/login')
            ->assertSessionHasErrors('social');

        $this->assertGuest();
    }

    /** The flow is spent at the callback, so a state cannot be tried twice. */
    public function test_the_flow_is_single_use(): void
    {
        $flow = $this->startGoogle();
        $this->answerWith($this->tokenFor(['nonce' => $flow['nonce']]));

        $this->get('/login/google/callback?code=one&state=' . $flow['state'])->assertRedirect();
        $this->post('/logout');

        $this->get('/login/google/callback?code=one&state=' . $flow['state'])
            ->assertRedirect('/login')
            ->assertSessionHasErrors('social');

        $this->assertGuest();
    }

    public function test_a_token_minted_for_another_application_is_refused(): void
    {
        $flow = $this->startGoogle();
        $this->answerWith($this->tokenFor(['nonce' => $flow['nonce'], 'aud' => 'somebody-elses-client']));

        $this->get('/login/google/callback?code=an-auth-code&state=' . $flow['state'])
            ->assertRedirect('/login')
            ->assertSessionHasErrors('social');

        $this->assertGuest();
        $this->assertSame(0, User::where('email', 'ada@example.test')->count());
    }

    public function test_a_token_carrying_another_flows_nonce_is_refused(): void
    {
        $flow = $this->startGoogle();
        $this->answerWith($this->tokenFor(['nonce' => str_repeat('y', 40)]));

        $this->get('/login/google/callback?code=an-auth-code&state=' . $flow['state'])
            ->assertRedirect('/login')
            ->assertSessionHasErrors('social');

        $this->assertGuest();
    }

    public function test_an_expired_token_is_refused(): void
    {
        $flow = $this->startGoogle();
        $this->answerWith($this->tokenFor(['nonce' => $flow['nonce'], 'exp' => time() - 3600]));

        $this->get('/login/google/callback?code=an-auth-code&state=' . $flow['state'])
            ->assertRedirect('/login')
            ->assertSessionHasErrors('social');

        $this->assertGuest();
    }

    public function test_a_token_from_the_wrong_issuer_is_refused(): void
    {
        $flow = $this->startGoogle();
        $this->answerWith($this->tokenFor(['nonce' => $flow['nonce'], 'iss' => 'https://accounts.google.example']));

        $this->get('/login/google/callback?code=an-auth-code&state=' . $flow['state'])
            ->assertRedirect('/login')
            ->assertSessionHasErrors('social');

        $this->assertGuest();
    }

    /**
     * ⚠️ ASSERTED ON THIS DOOR TOO. `is_active` is checked where a password is
     * checked, and this path never sees a password — so a person suspended here
     * would be let back in by a Google account nobody suspended.
     */
    public function test_a_deactivated_person_is_not_let_in(): void
    {
        $user = $this->personCalled('ada@example.test');
        DB::table('users')->where('id', $user->id)->update(['is_active' => false]);
        $this->identityFor((int) $user->id);

        $flow = $this->startGoogle();
        $this->answerWith($this->tokenFor(['nonce' => $flow['nonce']]));

        $this->get('/login/google/callback?code=an-auth-code&state=' . $flow['state'])
            ->assertRedirect('/login')
            ->assertSessionHasErrors('social');

        $this->assertGuest();
    }

    /**
     * ⚠️ THE SECOND FACTOR STILL APPLIES, which is where this differs from the
     * instance handoff. A factor turned on HERE is this application's policy
     * about this account; skipping it would mean whoever takes the Google
     * account takes this one, which is what it was turned on to stop.
     */
    public function test_the_second_factor_still_applies(): void
    {
        $user = $this->personCalled('ada@example.test');
        $this->identityFor((int) $user->id);

        $service = app(TwoFactorService::class);
        $service->stageSecret((int) $user->id, $service->newSecret());
        TwoFactorSetting::where('user_id', $user->id)->update(['totp_confirmed_at' => now()]);

        $flow = $this->startGoogle();
        $this->answerWith($this->tokenFor(['nonce' => $flow['nonce']]));

        $this->get('/login/google/callback?code=an-auth-code&state=' . $flow['state'])
            ->assertRedirect('/two-factor-challenge');

        $this->assertGuest();
    }

    /** Somebody who pressed Cancel is not somebody to show an error to. */
    public function test_cancelling_at_the_provider_says_nothing(): void
    {
        $flow = $this->startGoogle();

        $this->get('/login/google/callback?error=access_denied&state=' . $flow['state'])
            ->assertRedirect('/login')
            ->assertSessionHasNoErrors();

        $this->assertGuest();
    }

    // -------------------------------------------------------- remembering

    /**
     * ⚠️ THE RECALLER COOKIE, NOT THE SESSION COOKIE. The session survives a
     * sign-in either way, for the plain `SESSION_LIFETIME` — thirty days
     * (43200 minutes); the recaller is what stretches that to four hundred
     * (`CookieJar::forever()` is 576000 minutes, not five years), and this
     * door never armed it at all before `SocialController::begin()` learned
     * to read the button's href.
     *
     * @return void
     */
    public function test_remember_on_the_href_arms_the_recaller_cookie(): void
    {
        $flow = $this->startGoogle(['remember' => '1']);
        $this->answerWith($this->tokenFor(['nonce' => $flow['nonce']]));

        $response = $this->get('/login/google/callback?code=an-auth-code&state=' . $flow['state'])
            ->assertRedirect();

        $response->assertCookie(Auth::guard('web')->getRecallerName());

        $user = User::where('email', 'ada@example.test')->firstOrFail();
        $this->assertNotNull($user->remember_token);
    }

    /**
     * ⚠️ THIS PASSES IDENTICALLY AGAINST THE REVERTED CODE, and that is not a
     * gap. Before this batch `Auth::login($user)` armed no recaller for
     * anybody off this door, ticked or not — an unticked box leaving the
     * cookie absent was already true. This pins the OTHER rule
     * (`$remember` must not become unconditional), not evidence that the fix
     * above works; `test_remember_on_the_href_arms_the_recaller_cookie` is the
     * one that would fail against the reverted code.
     *
     * @return void
     */
    public function test_no_remember_on_the_href_leaves_the_recaller_cookie_absent(): void
    {
        $flow = $this->startGoogle();
        $this->answerWith($this->tokenFor(['nonce' => $flow['nonce']]));

        $response = $this->get('/login/google/callback?code=an-auth-code&state=' . $flow['state'])
            ->assertRedirect();

        $response->assertCookieMissing(Auth::guard('web')->getRecallerName());
    }

    /**
     * ⚠️ THE BUG THIS BATCH FIXES. `$challenge->begin($user, false)` was
     * hardcoded here, so a reader who ticked the box and happened to have a
     * second factor set up had the choice dropped without a word — the
     * sign-in looked identical either way, and only the missing recaller gave
     * it away: a session that lasted thirty days (`SESSION_LIFETIME`) instead
     * of four hundred (`CookieJar::forever()`, 576000 minutes).
     *
     * @return void
     */
    public function test_the_choice_survives_the_second_factor_challenge(): void
    {
        $user = $this->personCalled('ada@example.test');
        $this->identityFor((int) $user->id);

        $service = app(TwoFactorService::class);
        $secret = $service->newSecret();
        $service->stageSecret((int) $user->id, $secret);
        TwoFactorSetting::where('user_id', $user->id)->update(['totp_confirmed_at' => now()]);

        $flow = $this->startGoogle(['remember' => '1']);
        $this->answerWith($this->tokenFor(['nonce' => $flow['nonce']]));

        $this->get('/login/google/callback?code=an-auth-code&state=' . $flow['state'])
            ->assertRedirect('/two-factor-challenge');

        $this->assertGuest();

        $response = $this->post('/two-factor-challenge', ['code' => (new Google2FA())->getCurrentOtp($secret)])
            ->assertRedirect();

        $response->assertCookie(Auth::guard('web')->getRecallerName());
        $this->assertTrue(Auth::check());
        $this->assertSame((int) $user->id, Auth::id());
    }

    /**
     * ⚠️ THE NEGATIVE TWIN OF THE TEST ABOVE. An unticked box must stay
     * unticked all the way through a second-factor detour too — the recaller
     * is not something the challenge step ever adds on its own.
     *
     * @return void
     */
    public function test_no_remember_leaves_no_recaller_after_the_second_factor_challenge(): void
    {
        $user = $this->personCalled('ada@example.test');
        $this->identityFor((int) $user->id);

        $service = app(TwoFactorService::class);
        $secret = $service->newSecret();
        $service->stageSecret((int) $user->id, $secret);
        TwoFactorSetting::where('user_id', $user->id)->update(['totp_confirmed_at' => now()]);

        $flow = $this->startGoogle();
        $this->answerWith($this->tokenFor(['nonce' => $flow['nonce']]));

        $this->get('/login/google/callback?code=an-auth-code&state=' . $flow['state'])
            ->assertRedirect('/two-factor-challenge');

        $this->assertGuest();

        $response = $this->post('/two-factor-challenge', ['code' => (new Google2FA())->getCurrentOtp($secret)])
            ->assertRedirect();

        $response->assertCookieMissing(Auth::guard('web')->getRecallerName());
        $this->assertTrue(Auth::check());
        $this->assertSame((int) $user->id, Auth::id());
    }

    // ------------------------------------------------------------- linking

    /**
     * ⚠️ FINDING 1'S REGRESSION TEST. `SocialController::begin()` used to
     * park `'remember' => $request->boolean('remember')` for the LINK intent
     * too, even though `finishLink()` never reads it — dead state on a
     * security-relevant array. The fix gates the key to `intent === 'sign-in'`,
     * so a link request carrying `?remember=1` parks no `remember` entry at
     * all in the flow, and the callback that finishes it arms no recaller —
     * there is no new session here to arm; the person is signed in already.
     *
     * @return void
     */
    public function test_remember_on_the_link_intent_parks_nothing_and_arms_nothing(): void
    {
        $user = $this->personCalled('someone@piju.test');

        $to = $this->actingAs($user)->post('/login/google/link?remember=1')
            ->assertRedirect()
            ->headers->get('Location');

        $this->assertArrayNotHasKey('remember', (array) session('social.flow'));

        $flow = $this->queryOf((string) $to);
        $this->answerWith($this->tokenFor(['nonce' => $flow['nonce']]));

        $response = $this->actingAs($user)
            ->get('/login/google/callback?code=an-auth-code&state=' . $flow['state'])
            ->assertRedirect('/account/security#profile-identities');

        $response->assertCookieMissing(Auth::guard('web')->getRecallerName());
    }

    public function test_the_link_flow_attaches_to_the_account_that_started_it(): void
    {
        $user = $this->personCalled('someone@piju.test');

        $to = $this->actingAs($user)->post('/login/google/link')
            ->assertRedirect()
            ->headers->get('Location');

        $flow = $this->queryOf((string) $to);
        $this->answerWith($this->tokenFor(['nonce' => $flow['nonce']]));

        $this->actingAs($user)
            ->get('/login/google/callback?code=an-auth-code&state=' . $flow['state'])
            ->assertRedirect('/account/security#profile-identities');

        $identity = Identity::where('provider', 'google')->where('subject', self::SUBJECT)->first();
        $this->assertNotNull($identity);
        $this->assertSame((int) $user->id, (int) $identity->user_id);

        // Linking makes no second account, whatever address the provider named.
        $this->assertSame(0, User::where('email', 'ada@example.test')->count());
    }

    /**
     * ⚠️ REFUSED, NOT REASSIGNED. Moving an identity that belongs to somebody
     * else is the takeover this design exists to prevent, and it would read as
     * an ordinary link in every log.
     */
    public function test_an_identity_that_belongs_to_somebody_else_is_not_moved(): void
    {
        $owner = $this->personCalled('owner@piju.test');
        $this->identityFor((int) $owner->id);

        $other = $this->personCalled('other@piju.test');

        $to = $this->actingAs($other)->post('/login/google/link')->headers->get('Location');
        $flow = $this->queryOf((string) $to);
        $this->answerWith($this->tokenFor(['nonce' => $flow['nonce']]));

        $this->actingAs($other)
            ->get('/login/google/callback?code=an-auth-code&state=' . $flow['state'])
            ->assertRedirect('/account/security#profile-identities')
            ->assertSessionHasErrors('identity');

        $this->assertSame(
            (int) $owner->id,
            (int) Identity::where('provider', 'google')->where('subject', self::SUBJECT)->value('user_id')
        );
    }

    /**
     * ⚠️ THE OFFER IS A PROP NOW, NOT AN `id` IN THE MARKUP. The security tab
     * is an Inertia screen; `socialLinkable` is what
     * `SecurityController::socialRows()` builds, and the Tier B container is
     * what turns each row into the real `<form method="POST">` (with the same
     * `id="link-{slug}"` on its button, pinned by
     * `resources/js/web/settings/tabs/__tests__/Security.test.tsx`). The two
     * facts worth asserting here are the server's, and they have not changed:
     * a provider not yet held is offered, and one already held is not.
     *
     * @return void
     */
    public function test_the_security_tab_offers_a_link_button_for_a_provider_not_yet_held(): void
    {
        $user = $this->personCalled('someone@piju.test');

        $this->assertSame(['google', 'apple'], $this->socialOffered($user));

        $this->identityFor((int) $user->id);

        // Held is not offered — the identity row already says so, with an
        // Unlink beside it.
        $this->assertSame(['apple'], $this->socialOffered($user));

        $this->actingAs($user)->get('/account/security')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->has('identities', 1)
                ->where('identities.0.label', 'Google')
                ->where(
                    'identities.0.unlinkUrl',
                    url('/account/profile/identities/' . Identity::where('user_id', $user->id)->value('id') . '/unlink')
                ));
    }

    /**
     * ⚠️ UNLINK ANSWERS THE DIALOG NOW, WHERE IT USED TO REDIRECT AND NOTHING
     * ELSE. The form is on the security tab and the route is
     * `ProfileController`'s — paths are promises, so the block moved and the
     * route did not — but every exit there was a plain `redirect()`, which a
     * `fetch` follows silently and then fails to parse: a save that landed
     * came back as "the request was fine" with no message, and so did a
     * refusal. Both halves are asserted here because both were wrong.
     *
     * @return void
     */
    public function test_unlinking_answers_the_dialog_in_the_shape_it_reads(): void
    {
        $user = $this->personCalled('someone@piju.test');
        $identity = $this->identityFor((int) $user->id);
        $id = (int) Identity::where('user_id', $user->id)->value('id');

        $this->actingAs($user)
            ->post('/account/profile/identities/' . $id . '/unlink', [], ['X-Tasks-Panel' => '1'])
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('status', 'success')
            ->assertJsonPath('message', __('profile.identity_unlinked'));

        $this->assertSame(0, Identity::where('user_id', $user->id)->count());
    }

    public function test_a_refused_unlink_answers_the_dialog_with_the_field_it_belongs_to(): void
    {
        $user = $this->personCalled('someone@piju.test');

        $this->actingAs($user)
            ->post('/account/profile/identities/9999/unlink', [], ['X-Tasks-Panel' => '1'])
            ->assertOk()
            ->assertJsonPath('ok', false)
            ->assertJsonPath('status', 'danger')
            ->assertJsonPath('message', __('profile.identity_unknown'))
            ->assertJsonPath('errors.identity.0', __('profile.identity_unknown'));
    }

    /**
     * The consumer sign-ins this tab is offering, in the trait's own order.
     *
     * @param User $user
     * @return array<int, string>
     */
    private function socialOffered(User $user): array
    {
        $slugs = [];

        $this->actingAs($user)->get('/account/security')
            ->assertOk()
            ->assertInertia(function (AssertableInertia $page) use (&$slugs): void {
                foreach ((array) $page->toArray()['props']['socialLinkable'] as $row) {
                    $slugs[] = (string) $row['slug'];
                }
            });

        return $slugs;
    }

    // --------------------------------------------------------------- Apple

    /**
     * ⚠️ THE WHOLE REASON THE POST ENDPOINT EXISTS. Apple answers with a
     * cross-site form POST, which carries no `SameSite=Lax` cookie — so that
     * request has NO SESSION and cannot check anything. It parks what was
     * posted and bounces the browser to a GET, which does carry the session.
     */
    public function test_apple_posts_a_form_and_the_browser_is_bounced_to_a_get(): void
    {
        $flow = $this->start('apple');

        $this->answerWith($this->tokenFor([
            'iss' => 'https://appleid.apple.com',
            'aud' => 'app.piju.web',
            'nonce' => $flow['nonce'],
            'email' => 'relay@privaterelay.appleid.com',
            // Apple sends it as a string, which is why `=== true` would
            // silently drop every Apple address.
            'email_verified' => 'true',
        ]));

        $bounce = $this->post('/login/apple/callback', [
            'code' => 'an-auth-code',
            'state' => $flow['state'],
            'user' => '{"name":{"firstName":"Ada","lastName":"Lovelace"},"email":"relay@privaterelay.appleid.com"}',
        ]);

        // The browser sent no cookie, so any session set here would replace the
        // one holding the flow, and every real Apple sign-in would be refused.
        $this->assertSame([], $bounce->headers->getCookies());

        // 303, not 302: "go and GET this instead" is what makes the browser
        // send the cookie it withheld from the POST.
        $bounce->assertStatus(303);

        $this->get($this->pathOf((string) $bounce->headers->get('Location')))->assertRedirect();

        $this->assertTrue(Auth::check());

        $user = User::where('email', 'relay@privaterelay.appleid.com')->first();
        $this->assertNotNull($user);
        // The name comes once, in the posted blob, and never again.
        $this->assertSame('Ada Lovelace', $user->full_name);
        $this->assertSame(1, Identity::where('provider', 'apple')->count());

        // ⚠️ THE REFRESH TOKEN IS KEPT, ENCRYPTED, UNDER THE CLIENT THAT ISSUED
        // IT — deleting the account revokes it (App Store 5.1.1(v)).
        $grant = AppleGrant::where('user_id', $user->id)->sole();
        $this->assertSame('app.piju.web', $grant->client_id);
        $this->assertSame('r.apple-refresh', $grant->refresh_token);
        $this->assertNotSame('r.apple-refresh', DB::table('apple_grants')->value('refresh_token'));
    }

    /** Linking Apple from the security tab keeps the grant for the person who linked. */
    public function test_linking_apple_keeps_the_grant_for_the_person_who_linked(): void
    {
        $user = $this->personCalled('someone@piju.test');

        $to = $this->actingAs($user)->post('/login/apple/link')->assertRedirect()->headers->get('Location');
        $flow = $this->queryOf((string) $to);

        $this->answerApple($flow, 'apple-link-subject', 'relay@privaterelay.appleid.com', $user);

        $grant = AppleGrant::sole();
        $this->assertSame((int) $user->id, (int) $grant->user_id);
        $this->assertSame('r.apple-refresh', $grant->refresh_token);
        $this->assertSame((int) $user->id, (int) Identity::where('provider', 'apple')->value('user_id'));
    }

    /**
     * ⚠️ THE GRANT EXISTS AT APPLE WHETHER OR NOT THE SIGN-IN COMPLETES. A
     * second factor stops the login, not the token Apple has already issued.
     */
    public function test_a_second_factor_interrupted_apple_sign_in_still_keeps_the_grant(): void
    {
        // Confirmed: an unconfirmed account's factor would be reclaimed first.
        $user = $this->personCalled('ada@example.test', confirmed: true);

        $service = app(TwoFactorService::class);
        $service->stageSecret((int) $user->id, $service->newSecret());
        TwoFactorSetting::where('user_id', $user->id)->update(['totp_confirmed_at' => now()]);

        $flow = $this->start('apple');
        $this->answerApple($flow, 'apple-2fa-subject', 'ada@example.test')->assertRedirect('/two-factor-challenge');

        $this->assertGuest();
        $this->assertSame((int) $user->id, (int) AppleGrant::sole()->user_id);
    }

    /** Unlinking Apple revokes the token at Apple and forgets it. */
    public function test_unlinking_apple_revokes_and_forgets_the_grant(): void
    {
        $user = $this->personCalled('someone@piju.test');
        $identity = Identity::create([
            'user_id' => $user->id,
            'provider' => 'apple',
            'subject' => 'apple-unlink-subject',
            'email' => 'relay@privaterelay.appleid.com',
            'display_name' => 'Ada',
            'last_seen_at' => now(),
        ]);
        AppleGrant::create(['user_id' => $user->id, 'client_id' => 'app.piju.web', 'refresh_token' => 'r.apple-refresh']);
        $other = $this->personCalled('other@piju.test');
        AppleGrant::create(['user_id' => $other->id, 'client_id' => 'app.piju.web', 'refresh_token' => 'r.other']);

        $this->actingAs($user)
            ->post('/account/profile/identities/' . $identity->id . '/unlink', [], ['X-Tasks-Panel' => '1'])
            ->assertOk();

        $this->assertSame(0, AppleGrant::where('user_id', $user->id)->count());
        $this->assertSame(1, AppleGrant::where('user_id', $other->id)->count());
        Http::assertSent(fn ($request) => $request->url() === AppleProvider::REVOKE_URI
            && $request['token'] === 'r.apple-refresh');
    }

    /** The parked answer is single use, like the flow it belongs to. */
    public function test_a_parked_apple_answer_cannot_be_replayed(): void
    {
        $flow = $this->start('apple');

        $this->answerWith($this->tokenFor([
            'iss' => 'https://appleid.apple.com',
            'aud' => 'app.piju.web',
            'nonce' => $flow['nonce'],
            'email' => 'relay@privaterelay.appleid.com',
            'email_verified' => 'true',
        ]));

        $bounce = $this->post('/login/apple/callback', [
            'code' => 'an-auth-code',
            'state' => $flow['state'],
        ]);

        $path = $this->pathOf((string) $bounce->headers->get('Location'));

        $this->get($path)->assertRedirect();
        $this->post('/logout');

        $this->get($path)->assertRedirect('/login')->assertSessionHasErrors('social');
        $this->assertGuest();
    }

    // ------------------------------------------------------- what is pinned

    /**
     * ⚠️ THE CSRF EXEMPTION IS UNFALSIFIABLE THROUGH A REQUEST, which is why
     * this reaches for the middleware itself. Laravel skips CSRF verification
     * entirely while the suite runs, so the Apple POST above passes with or
     * without the exemption — delete it from bootstrap/app.php and every test
     * here stays green while Sign in with Apple answers 419 for every real
     * person. That is the shape AGENTS.md warns about: a guard inert in
     * production and invisible locally.
     */
    public function test_apples_callback_is_exempt_from_csrf_verification(): void
    {
        $excluded = app(PreventRequestForgery::class)->getExcludedPaths();

        $this->assertTrue(
            collect($excluded)->contains(fn (string $pattern): bool => Str::is($pattern, 'login/apple/callback')),
            'Nothing exempts Apple\'s form POST from CSRF, so it will answer 419 in production.'
        );

        // And the exemption reaches no further than the callbacks. `/login`
        // itself takes a password.
        $this->assertFalse(
            collect($excluded)->contains(fn (string $pattern): bool => Str::is($pattern, 'login')),
            'The CSRF exemption covers the sign-in form, which takes a password.'
        );
    }

    /**
     * ⚠️ THE STASH IS APPLE'S ALONE. Google never parks an answer, so honouring
     * `?handoff=` on its callback would be a second way into a store this flow
     * otherwise fills itself — and the state inside a parked answer belongs to
     * a flow this browser really did start, so without the guard it would
     * verify and sign somebody in.
     */
    public function test_googles_callback_ignores_a_parked_apple_answer(): void
    {
        $flow = $this->startGoogle();
        $this->answerWith($this->tokenFor(['nonce' => $flow['nonce']]));

        // Park an answer carrying the state of the Google flow above.
        $bounce = $this->post('/login/apple/callback', [
            'code' => 'an-auth-code',
            'state' => $flow['state'],
        ]);
        $handoff = $this->queryOf((string) $bounce->headers->get('Location'))['handoff'];

        $this->get('/login/google/callback?handoff=' . $handoff)
            ->assertRedirect('/login')
            ->assertSessionHasErrors('social');

        $this->assertGuest();
        // Untouched: Google did not even read it.
        $this->assertTrue(Cache::has('social-handoff:' . $handoff));
    }

    /** A handoff that is not the shape we mint never reaches the cache. */
    public function test_a_handoff_that_was_never_minted_is_ignored(): void
    {
        $flow = $this->start('apple');

        $this->get('/login/apple/callback?handoff=' . urlencode(str_repeat('a', 5000)))
            ->assertRedirect('/login')
            ->assertSessionHasErrors('social');

        $this->assertGuest();
    }

    /**
     * ⚠️ AN UNVERIFIED ADDRESS MAKES NO ACCOUNT. One with a null `users.email`
     * cannot be reset, invited or mailed, and its only way in is the identity
     * that made it — which unlink() then refuses to remove. A refusal the
     * person can read beats an unrecoverable account made in silence.
     */
    public function test_an_unverified_address_makes_no_account(): void
    {
        $flow = $this->startGoogle();
        $this->answerWith($this->tokenFor(['nonce' => $flow['nonce'], 'email_verified' => false]));

        $this->get('/login/google/callback?code=an-auth-code&state=' . $flow['state'])
            ->assertRedirect('/login')
            ->assertSessionHasErrors('social');

        $this->assertGuest();
        $this->assertSame(0, User::where('email', 'ada@example.test')->count());
        $this->assertSame(0, Identity::where('provider', 'google')->count());
    }

    /** A claim the provider left out is not a claim this application invents. */
    public function test_a_missing_verification_claim_is_treated_as_unverified(): void
    {
        $flow = $this->startGoogle();
        $token = $this->tokenFor(['nonce' => $flow['nonce']]);
        // Rebuild without the claim at all.
        $this->answerWith($this->tokenWithout($token, 'email_verified'));

        $this->get('/login/google/callback?code=an-auth-code&state=' . $flow['state'])
            ->assertRedirect('/login')
            ->assertSessionHasErrors('social');

        $this->assertGuest();
        $this->assertSame(0, User::where('email', 'ada@example.test')->count());
    }

    /**
     * ⚠️ THE COMPARISON IS STILL CASE INSENSITIVE — what changed is what it
     * does with a match, not whether it finds one. The unique index on
     * `users.email` folds no case, so an exact comparison would make a second
     * account at one mailbox; the linking test above is the other half of this.
     */
    public function test_an_address_differing_only_in_case_is_still_recognised(): void
    {
        $person = $this->personCalled('Ada@Example.test');

        $this->assertSame(
            (int) $person->id,
            (int) app(\App\Services\Identities\IdentityDirectory::class)
                ->personAt('ADA@EXAMPLE.TEST')?->id
        );
    }
    /**
     * And "case insensitive" has to mean ONE case table, which it did not.
     *
     * ⚠️ `mb_strtolower()` AND POSTGRESQL'S `lower()` DISAGREE ABOUT U+0130 `İ`
     * — the dotted capital I of Turkish and Azerbaijani. mbstring answers
     * `i` + U+0307; `lower()` answers a plain `i`. Laravel's `email` rule
     * accepts such an address, so registration really stores one, and both of
     * these methods folded a needle the PHP way and compared it against
     * `lower(email)`. Neither could ever match.
     *
     * ⚠️ AND A MISS HERE FAILS OPEN IN BOTH DIRECTIONS. `personAt()` not
     * finding the account is social sign-in creating a SECOND one for somebody
     * who already had one; `assertAddressIsFree()` not finding it is the guard
     * that exists to refuse exactly that, letting it through.
     *
     * ⚠️ AND THE FOLD HAS TO BE RIGHT WHERE THE STRING ENTERS. `SocialSignIn`
     * folded the provider's address before handing it here, and a fold cannot
     * be corrected afterwards — `TextFold::fold()` applied to what
     * `mb_strtolower()` already produced answers the combining pair again, not
     * the plain `i`. This asserts the raw address, as a provider sends it.
     */
    public function test_an_address_differing_only_by_a_dotted_capital_i_is_still_recognised(): void
    {
        $person = $this->personCalled('İnci@example.test');

        $this->assertSame(
            (int) $person->id,
            (int) app(\App\Services\Identities\IdentityDirectory::class)
                ->personAt('İNCİ@EXAMPLE.TEST')?->id,
            'social sign-in must attach to the account at this mailbox, not make a second one'
        );

        $refused = false;

        try {
            app(\App\Services\Identities\IdentityDirectory::class)
                ->assertAddressIsFree('İNCİ@EXAMPLE.TEST');
        } catch (\App\Services\Identities\IdentityRefused $e) {
            $refused = true;
        }

        $this->assertTrue($refused, 'an address already held must still be refused');
    }

    /**
     * ⚠️ A PROVIDER THAT WILL NOT ANSWER IS NOT A 500. `Http::post()` throws
     * ConnectionException on a timeout or a DNS failure, which is nothing to do
     * with the person pressing the button — and the flow is already spent by
     * then, so an error page leaves them with nothing to retry.
     */
    public function test_a_provider_that_cannot_be_reached_is_a_refusal_not_a_crash(): void
    {
        $flow = $this->startGoogle();

        Http::fake(fn () => throw new ConnectionException('cURL error 28: Operation timed out'));

        $this->get('/login/google/callback?code=an-auth-code&state=' . $flow['state'])
            ->assertRedirect('/login')
            ->assertSessionHasErrors('social');

        $this->assertGuest();
    }

    // -------------------------------------------------------------- helpers

    /**
     * Press a provider's button and read the two nonces back out of where the
     * browser was sent.
     *
     * ⚠️ `$query` IS THE HREF `Login.tsx` REWRITES, NOT A FORM FIELD. A
     * ticked "keep me signed in" box appends `?remember=1` to the anchor
     * itself before the browser ever leaves — this is a GET — so a test
     * arming remember has to do the same rather than posting anything.
     *
     * @param string $provider
     * @param array<string, string> $query
     * @return array<string, string>
     */
    private function start(string $provider, array $query = []): array
    {
        $suffix = $query === [] ? '' : ('?' . http_build_query($query));
        $to = $this->get('/login/' . $provider . $suffix)->assertRedirect()->headers->get('Location');

        return $this->queryOf((string) $to);
    }

    /**
     * @param array<string, string> $query
     * @return array<string, string>
     */
    private function startGoogle(array $query = []): array
    {
        return $this->start('google', $query);
    }

    /**
     * Apple's form POST for a started flow, then the GET it is bounced to.
     *
     * @param array<string, string> $flow
     * @param string $subject
     * @param string $email
     * @param User|null $as Signed in already, as the link flow is.
     * @return \Illuminate\Testing\TestResponse
     */
    private function answerApple(array $flow, string $subject, string $email, ?User $as = null)
    {
        $this->answerWith($this->tokenFor([
            'iss' => 'https://appleid.apple.com',
            'aud' => 'app.piju.web',
            'sub' => $subject,
            'nonce' => $flow['nonce'],
            'email' => $email,
            'email_verified' => 'true',
        ]));

        $caller = $as ? $this->actingAs($as) : $this;
        $bounce = $caller->post('/login/apple/callback', ['code' => 'an-auth-code', 'state' => $flow['state']]);

        return $caller->get($this->pathOf((string) $bounce->headers->get('Location')));
    }

    /**
     * @param string $idToken
     * @return void
     */
    private function answerWith(string $idToken): void
    {
        $this->idToken = $idToken;
    }

    /**
     * A token exactly as a token endpoint returns one.
     *
     * ⚠️ THE SIGNATURE IS THREE LETTERS AND THAT IS THE POINT. Nothing verifies
     * it, deliberately — the token is only ever fetched by this application
     * itself, over TLS, from the provider's own endpoint. What IS checked is
     * the four claims, which is what every refusal above exercises.
     *
     * @param array<string, mixed> $overrides
     * @return string
     */
    private function tokenFor(array $overrides = []): string
    {
        $claims = array_merge([
            'iss' => 'https://accounts.google.com',
            'aud' => self::CLIENT,
            'sub' => self::SUBJECT,
            'email' => 'ada@example.test',
            'email_verified' => true,
            'exp' => time() + 3600,
            'iat' => time(),
        ], $overrides);

        $encode = static fn (array $value): string => rtrim(strtr(
            base64_encode((string) json_encode($value)), '+/', '-_'
        ), '=');

        return $encode(['alg' => 'RS256', 'typ' => 'JWT']) . '.' . $encode($claims) . '.signature';
    }

    /**
     * The same token with one claim taken out of it.
     *
     * @param string $jwt
     * @param string $claim
     * @return string
     */
    private function tokenWithout(string $jwt, string $claim): string
    {
        [$header, $payload, $signature] = explode('.', $jwt);

        $decode = static fn (string $v): string => (string) base64_decode(
            strtr($v, '-_', '+/') . str_repeat('=', (4 - strlen($v) % 4) % 4),
            true
        );

        $claims = (array) json_decode($decode($payload), true);
        unset($claims[$claim]);

        $encoded = rtrim(strtr(base64_encode((string) json_encode($claims)), '+/', '-_'), '=');

        return $header . '.' . $encoded . '.' . $signature;
    }

    /**
     * @param string $url
     * @return array<string, string>
     */
    private function queryOf(string $url): array
    {
        parse_str((string) parse_url($url, PHP_URL_QUERY), $query);

        return array_map('strval', $query);
    }

    /**
     * @param string $url
     * @return string
     */
    private function pathOf(string $url): string
    {
        $query = parse_url($url, PHP_URL_QUERY);

        return (string) parse_url($url, PHP_URL_PATH) . ($query === null ? '' : '?' . $query);
    }

    /**
     * Somebody who is already here, with a password and a workspace.
     *
     * @param string $email
     * @return User
     */
    private function personCalled(string $email, bool $confirmed = false): User
    {
        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Already Here',
            'full_name' => 'Already Here',
            'email' => $email,
            'password_hash' => Hash::make('a-password-of-some-length'),
            'email_verified_at' => $confirmed ? now() : null,
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        (new TenantProvisioner())->personalTenantFor($id, 'Already Here');

        return User::findOrFail($id);
    }

    /**
     * @param int $userId
     * @return Identity
     */
    private function identityFor(int $userId): Identity
    {
        return Identity::create([
            'user_id' => $userId,
            'provider' => 'google',
            'subject' => self::SUBJECT,
            'email' => 'ada@example.test',
            'display_name' => 'Ada Lovelace',
            'last_seen_at' => now(),
        ]);
    }
}
