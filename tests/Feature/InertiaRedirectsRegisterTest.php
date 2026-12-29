<?php

namespace Tests\Feature;

use App\Http\Middleware\HandleInertiaRequests;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\RateLimiter;
use Tests\TestCase;

/**
 * Where `/register`'s own crossing sends an INERTIA visit, and what shape the
 * answer has — `InertiaRedirectsTest`'s own row for this door, in its own
 * file per the plan's §5 (two sessions in one checkout must not both hold a
 * pencil over the same file).
 *
 * ⚠️ THE SAME RULE AS SIGN-IN, RESTATED FOR A DIFFERENT DOOR. A redirect out
 * of an Inertia visit is safe only when its destination answers with an
 * Inertia response of its own; the client follows a 302 with XHR and looks
 * for one header, and a response with no `x-inertia` on it ends at
 * `dialog_default.show()` — an error modal over the register card, on the
 * one POST that creates an account. `RegisterController::onwards()` mints
 * exactly what `SessionController::onwards()` does: a 409 carrying
 * `X-Inertia-Location` for an Inertia request, `Redirect::away()` otherwise.
 *
 * ⚠️ AND INVISIBLE UNLESS THE SPLIT IS ON — `setUp()` sets both hosts the way
 * `HostSplitTest::split()` and `InertiaRedirectsTest::setUp()` do.
 *
 * See dev-docs/2026-09-06-pijuapp-phase7-sign-in-host-and-public-pages.md
 * §3.6, whose table is this file's checklist.
 *
 * @package Tests\Feature
 */
class InertiaRedirectsRegisterTest extends TestCase
{
    private const APP_HOST = 'web.piju.test';
    private const AUTH_HOST = 'piju.test';
    private const PASSWORD = 'a-long-enough-password';

    /** 40 alphanumerics — `App\Services\Invitations::looksLikeToken()`'s shape. */
    private const JOIN_TOKEN = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

    protected function setUp(): void
    {
        parent::setUp();

        Config::set('piju.hosts.app', self::APP_HOST);
        Config::set('piju.hosts.auth', self::AUTH_HOST);

        RateLimiter::clear('register|127.0.0.1');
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
     * @param array<string, mixed> $overrides
     * @return array<string, mixed>
     */
    private function payload(array $overrides = []): array
    {
        return array_merge([
            'full_name' => 'New Person',
            'email' => 'new@piju.test',
            'password' => self::PASSWORD,
            'password_confirmation' => self::PASSWORD,
        ], $overrides);
    }

    /**
     * ⚠️ A PLAIN SIGNUP NO LONGER LEAVES THIS HOST AT ALL, AND THAT IS THE
     * POINT OF THE CHANGE THIS TEST WAS REWRITTEN FOR. It lands on
     * `/verify-email`, which is an Inertia screen on THIS host — so an
     * ordinary 302 is the right answer and a 409 would be the wrong one: the
     * client follows the redirect with XHR and gets an Inertia response back,
     * which is the whole condition the 409 exists to work around when it does
     * NOT hold. The two errands that still cross are the next two tests.
     */
    public function test_a_finished_registration_stops_at_the_confirmation_screen_on_this_host(): void
    {
        $this->withHeaders($this->inertia())
            ->post('http://' . self::AUTH_HOST . '/register', $this->payload())
            ->assertRedirect(route('verify-email'));

        $this->assertTrue(Auth::check(), 'the account exists and is signed in; only the address is unproven');
    }

    /**
     * ⚠️ AND A BROWSER THAT POSTED A FORM READS THE SAME ANSWER, which is what
     * makes the screen above reachable without JavaScript having decided
     * anything: one 302, same host, no `Inertia::location()` in the path at
     * all.
     */
    public function test_the_same_registration_from_a_plain_form_is_the_same_302(): void
    {
        $this->post('http://' . self::AUTH_HOST . '/register', $this->payload(['email' => 'plain@piju.test']))
            ->assertRedirect(route('verify-email'));
    }

    /**
     * ⚠️ ONE HOP, NOT TWO — `RegisterController::onwards()`'s own docblock.
     * `/join/{token}` is not on `config('piju.auth_paths')`, so a 302 to it
     * on this host would be answered by `RouteByHost` with a second redirect
     * the client's XHR cannot follow into HTML.
     */
    public function test_a_held_invitation_is_one_hop_to_the_application_host_from_register(): void
    {
        $this->withSession(['join.token' => self::JOIN_TOKEN])
            ->withHeaders($this->inertia())
            ->post('http://' . self::AUTH_HOST . '/register', $this->payload(['email' => 'join@piju.test']))
            ->assertStatus(409)
            ->assertHeader('X-Inertia-Location', 'https://' . self::APP_HOST . '/join/' . self::JOIN_TOKEN);
    }

    /**
     * ⚠️ THE DESTINATION IS STILL NOT A PARAMETER, and the confirmation screen
     * did not become a new way to name one — copied from
     * `InertiaRedirectsTest`'s own test of the identical risk on `/login`, and
     * kept pointed at whatever `store()` decides rather than at a literal, so
     * this stays a test about the caller having no say.
     */
    public function test_no_destination_moves_when_the_request_names_one(): void
    {
        $this->withHeaders($this->inertia())
            ->post('http://' . self::AUTH_HOST . '/register?next=https://evil.test', $this->payload([
                'email' => 'aimed@piju.test',
                'next' => 'https://evil.test',
                'intended' => 'https://evil.test',
            ]))
            ->assertRedirect(route('verify-email'));
    }
}
