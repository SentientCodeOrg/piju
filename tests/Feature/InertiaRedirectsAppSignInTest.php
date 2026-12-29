<?php

namespace Tests\Feature;

use App\Http\Middleware\HandleInertiaRequests;
use App\Models\User;
use App\Support\AppHandoff;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

/**
 * Where `AppSignInController`'s two `away()`-shaped doors send an INERTIA
 * visit, and what shape the answer has — `InertiaRedirectsTest`'s own twin,
 * in its own file per batch 3's brief (that file is batch 1's; this one is
 * this batch's, and neither edits the other).
 *
 * ⚠️ TWO DOORS, AND ONLY ONE OF THEM IS ACTUALLY IN `decide()`. Plan §3.6's
 * table (and `InertiaRedirectsTest`'s own trailing comment) name both as
 * `AppSignInController::decide():97` / `:166` — but in the code as it stands,
 * the `:97` redirect (`route('social.redirect', …)`) is inside `start()`;
 * `decide()` holds only the `away()` at `:166`. The two lines are real and the
 * fix is real; the method name on the first one is where the plan and the
 * code disagree. Both are covered here regardless of which method they live
 * in, because the substance — a GET that ends in an external `away()`, and a
 * POST that does the same — is what plan §3.6 is actually asking for.
 *
 * ⚠️ `start()`'S OWN 409 IS INERT IN PRODUCTION TODAY. `/login/app` is the
 * app's first hit — a system browser opened cold, never a request an Inertia
 * SPA is already running to make with XHR — so no real caller sends
 * `X-Inertia` on it yet. This file pins the mechanism anyway: the day
 * something DOES link to `/login/app?...&provider=…` from inside a mounted
 * Inertia screen, the door already answers correctly rather than silently
 * reintroducing the failure `SessionController`'s own docblock describes.
 *
 * ⚠️ AND ALL OF IT IS INVISIBLE UNLESS THE SPLIT IS ON — see
 * `InertiaRedirectsTest`'s own docblock; `setUp()` here sets both hosts the
 * same way.
 *
 * @package Tests\Feature
 */
class InertiaRedirectsAppSignInTest extends TestCase
{
    private const APP_HOST = 'web.piju.test';
    private const AUTH_HOST = 'piju.test';
    private const PASSWORD = 'correct-horse-battery';
    private const VERIFIER = 'iEuBg2GTPRy1UUlyaN9tR5Vb6iEV0zC2xVcXqAHUxKQpm3nS4tLbW7dZeR8cQ1sY';

    protected function setUp(): void
    {
        parent::setUp();

        Config::set('piju.hosts.app', self::APP_HOST);
        Config::set('piju.hosts.auth', self::AUTH_HOST);

        Config::set('social.providers.google', [
            'label' => 'Google',
            'client_id' => 'client.apps.googleusercontent.com',
            'client_secret' => 'a-google-client-secret',
        ]);
    }

    /**
     * The three headers `@inertiajs/core`'s axios actually sends — copied
     * from `InertiaRedirectsTest`'s own helper.
     *
     * @return array<string, string>
     */
    private function inertia(): array
    {
        return [
            'X-Inertia' => 'true',
            'X-Inertia-Version' => (string) (new HandleInertiaRequests())->version(Request::create('/')),
            'Accept' => 'text/html, application/xhtml+xml',
        ];
    }

    /**
     * @return User
     */
    private function person(): User
    {
        $id = DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Phone Owner',
            'full_name' => 'Phone Owner',
            'email' => 'phone@piju.test',
            'password_hash' => Hash::make(self::PASSWORD),
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'admin',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    // -------------------------------------------------- GET /login/app (start)

    public function test_the_provider_choice_leaves_with_a_409_the_client_can_follow(): void
    {
        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $this->withHeaders($this->inertia())
            ->get('http://' . self::AUTH_HOST . '/login/app?code_challenge=' . $challenge . '&provider=google')
            ->assertStatus(409)
            ->assertHeader('X-Inertia-Location', route('social.redirect', ['provider' => 'google']));
    }

    /**
     * ⚠️ AND THE SAME DOOR IS STILL AN ORDINARY 302 FOR THE BROWSER THAT
     * ACTUALLY OPENS IT. This is the app's first hit; `Inertia::location()`
     * answers `Redirect::away()`/`redirect()->route()` alike when the request
     * carries no `X-Inertia` header, which is what keeps
     * `AppSignInTest`'s own assertions on this door reading the same thing
     * they always did.
     */
    public function test_the_same_provider_choice_from_a_cold_open_is_still_an_ordinary_302(): void
    {
        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $this->get('http://' . self::AUTH_HOST . '/login/app?code_challenge=' . $challenge . '&provider=google')
            ->assertRedirect(route('social.redirect', ['provider' => 'google']));
    }

    // --------------------------------------------- POST /login/app/confirm (decide)

    public function test_the_finished_handoff_leaves_with_a_409_the_client_can_follow(): void
    {
        $person = $this->person();
        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $this->actingAs($person)->get('http://' . self::AUTH_HOST . '/login/app?code_challenge=' . $challenge);

        $to = $this->withHeaders($this->inertia())
            ->post('http://' . self::AUTH_HOST . '/login/app/confirm', ['decision' => 'allow']);

        $to->assertStatus(409);
        $this->assertStringStartsWith('piju://auth?code=', (string) $to->headers->get('X-Inertia-Location'));
    }

    /**
     * ⚠️ THE SAME `piju://` ANSWER, PLAIN, FOR A BROWSER THAT POSTED A FORM.
     * `AppSignInTest::allow()` reads exactly this — a plain `Location` header
     * — so the conversion to `Inertia::location()` must leave it reading the
     * same thing.
     */
    public function test_the_same_handoff_from_a_plain_form_is_still_an_ordinary_redirect(): void
    {
        $person = $this->person();
        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $this->actingAs($person)->get('http://' . self::AUTH_HOST . '/login/app?code_challenge=' . $challenge);

        $to = $this->post('http://' . self::AUTH_HOST . '/login/app/confirm', ['decision' => 'allow']);

        $to->assertStatus(302);
        $this->assertStringStartsWith('piju://auth?code=', (string) $to->headers->get('Location'));
    }

    /**
     * ⚠️ THE OTHER TWO EXITS FROM `decide()` ARE UNCHANGED — plain 302s to a
     * screen on THIS host, `login.app.declined` and `login` alike. Batch 1's
     * `InertiaRedirectsTest::test_the_challenge_doors_that_flash_still_flash`
     * is this test's model: the point is that NOT every exit became a 409.
     */
    public function test_a_refusal_stays_a_same_host_302_whose_target_is_an_inertia_screen(): void
    {
        $person = $this->person();
        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $this->actingAs($person)->get('http://' . self::AUTH_HOST . '/login/app?code_challenge=' . $challenge);

        $this->withHeaders($this->inertia())
            ->post('http://' . self::AUTH_HOST . '/login/app/confirm', ['decision' => 'deny'])
            ->assertRedirect('http://' . self::AUTH_HOST . '/login/app/declined');

        $this->withHeaders($this->inertia())
            ->get('http://' . self::AUTH_HOST . '/login/app/declined')
            ->assertOk()
            ->assertHeader('X-Inertia', 'true')
            ->assertJsonPath('component', 'Auth/AppDeclined');
    }
}
