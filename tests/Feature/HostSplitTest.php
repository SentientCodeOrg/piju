<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

/**
 * The application on one host, sign-in on the other.
 *
 * ⚠️ THE OFF CASE IS FIRST AND IS NOT A FORMALITY. Local, CI and every preview
 * environment serve both halves from one name, so a split that half-configured
 * itself from one host would redirect a developer's browser to a name that does
 * not resolve — and the failure would read as the application being broken
 * rather than as the middleware being wrong.
 *
 * ⚠️ AND THE REDIRECTS MUST NOT BE AIMABLE. The case that matters most here is
 * the one asserting that a query string cannot move the destination: a sign-in
 * host that redirects where the request asks is an open redirect, and an open
 * redirect on the host that takes the password is the one that gets used.
 */
class HostSplitTest extends TestCase
{
    private const APP_HOST = 'web.piju.test';
    private const AUTH_HOST = 'piju.test';

    private function person(): User
    {
        $id = DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Someone',
            'email' => 'someone@piju.test',
            'password_hash' => Hash::make('correct-horse-battery'),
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

    private function split(): void
    {
        Config::set('piju.hosts.app', self::APP_HOST);
        Config::set('piju.hosts.auth', self::AUTH_HOST);
    }

    public function test_with_no_hosts_configured_nothing_is_redirected(): void
    {
        Config::set('piju.hosts.app', null);
        Config::set('piju.hosts.auth', null);

        $this->get('http://anything.test/login')->assertOk();
    }

    public function test_one_host_alone_is_not_a_split(): void
    {
        Config::set('piju.hosts.app', self::APP_HOST);
        Config::set('piju.hosts.auth', null);

        $this->get('http://' . self::APP_HOST . '/login')->assertOk();
    }

    public function test_the_sign_in_host_serves_sign_in(): void
    {
        $this->split();

        $this->get('http://' . self::AUTH_HOST . '/login')->assertOk();
    }

    public function test_a_signed_in_reader_leaves_the_sign_in_host(): void
    {
        $this->split();

        $this->actingAs($this->person())
            ->get('http://' . self::AUTH_HOST . '/login?next=https://elsewhere.test')
            ->assertRedirect('https://' . self::APP_HOST . '/');
    }

    public function test_the_sign_in_host_sends_everything_else_to_the_application(): void
    {
        $this->split();

        foreach (['/mine', '/1', '/spaces'] as $path) {
            $this->get('http://' . self::AUTH_HOST . $path)
                ->assertRedirect('https://' . self::APP_HOST . $path);
        }
    }

    public function test_laravel_no_longer_serves_the_public_root(): void
    {
        $this->split();

        $this->get('http://' . self::AUTH_HOST . '/')
            ->assertRedirect('https://' . self::APP_HOST . '/');
    }

    /**
     * ⚠️ THE ONE THING THIS RESTRUCTURING MUST NOT BREAK. `/` moved out of the
     * `auth`-gated route group in routes/app.php so RootByHost could run ahead
     * of `auth` on it — this proves the application host's own root still
     * requires signing in, exactly as before the move.
     */
    public function test_the_application_host_root_still_requires_signing_in(): void
    {
        $this->split();

        $this->get('http://' . self::APP_HOST . '/')
            ->assertRedirect(route('login'));
    }

    public function test_the_application_host_sends_sign_in_to_the_other(): void
    {
        $this->split();

        $this->get('http://' . self::APP_HOST . '/login')
            ->assertRedirect('https://' . self::AUTH_HOST . '/login');
    }

    /**
     * ⚠️ THE ONE THAT MATTERS. A redirect built from anything the caller sends
     * is a redirect the caller chooses.
     */
    public function test_no_query_string_can_move_the_destination(): void
    {
        $this->split();

        $this->get('http://' . self::AUTH_HOST . '/mine?next=https://evil.test&return=//evil.test')
            ->assertRedirect('https://' . self::APP_HOST . '/mine?next=https%3A%2F%2Fevil.test&return=%2F%2Fevil.test');
    }

    /**
     * ⚠️ WHOLE SEGMENTS. `loginish` is not `login`, and a prefix test would say
     * it was — which would leave an arbitrary path served by the host that
     * serves the password form.
     */
    public function test_a_path_that_merely_starts_like_an_allowed_one_is_not_allowed(): void
    {
        $this->split();

        $this->get('http://' . self::AUTH_HOST . '/loginish')
            ->assertRedirect('https://' . self::APP_HOST . '/loginish');
    }

    /**
     * ⚠️ THE SIGN-OUT BUTTON IS ON EVERY APPLICATION PAGE, so the host that
     * serves those pages has to serve the POST behind it. `logout` was on
     * `config('piju.auth_paths')`, which sent it to the sign-in host — and a
     * 302 answering a POST is refetched as a GET, so production answered
     * "405 Method Not Allowed" to everybody signing out.
     */
    public function test_the_application_host_signs_people_out_itself(): void
    {
        $this->split();

        $this->actingAs($this->person())
            ->post('http://' . self::APP_HOST . '/logout')
            ->assertRedirect('https://' . self::AUTH_HOST . '/login');
    }

    /**
     * ⚠️ AND THE MIDDLEWARE MUST NOT DOWNGRADE A METHOD EVEN WHEN THE PATH
     * BELONGS ON THE OTHER HOST. 307 is the one redirect status a browser may
     * not rewrite to GET; under a 302 the POST arrives without its method or
     * its body and is refused by whatever route it lands on.
     */
    public function test_a_post_across_the_split_keeps_its_method(): void
    {
        $this->split();

        $this->post('http://' . self::APP_HOST . '/login')
            ->assertStatus(307)
            ->assertRedirect('https://' . self::AUTH_HOST . '/login');

        $this->post('http://' . self::AUTH_HOST . '/mine')
            ->assertStatus(307)
            ->assertRedirect('https://' . self::APP_HOST . '/mine');
    }

    /**
     * ⚠️ THE ONE API ENDPOINT THAT TAKES A PASSWORD IS ON THE SIGN-IN HOST.
     * `auth_paths` is "everything that takes or sets a password", and the
     * mobile sign-in was left off it when the API was written — so the phone
     * posted an address and a password to the same name that renders other
     * people's task titles, which is the one thing the split exists to prevent.
     *
     * ⚠️ AND IT CROSSES AS A 307, which is what makes the move free for the
     * client: the method and the body survive, so the app can keep holding one
     * base URL and let the redirect route it, exactly as `/login/app` does.
     *
     * @return void
     */
    public function test_the_api_sign_in_is_served_from_the_sign_in_host(): void
    {
        $this->split();

        foreach ([
            '/api/v1/tokens',
            '/api/v1/tokens/two-factor',
            '/api/v1/tokens/two-factor/email',
            '/api/v1/tokens/exchange',
            '/api/v1/profile/password',
            '/api/v1/profile/email',
        ] as $path) {
            $this->post('http://' . self::APP_HOST . $path)
                ->assertStatus(307)
                ->assertRedirect('https://' . self::AUTH_HOST . $path);
        }
    }

    /**
     * ⚠️ AND THE REST OF THE API STAYS WHERE IT IS. The list matches whole
     * segments, so an entry that was one segment shorter would have taken the
     * sync feed and every command with it.
     *
     * ⚠️ AND `api/v1/profile/confirmation/resend` AND `.../cancel` STAY HERE
     * TOO, on purpose — a review finding pins what used to be a real hole.
     * Both used to live nested under `api/v1/profile/email`, which IS on
     * `config('piju.auth_paths')` because the route beside them takes a
     * password; the allowlist matches a whole SEGMENT, so anything nested
     * under it inherited a 307 to the sign-in host meant for a credentialed
     * route. Neither of these two takes a password, and every mobile HTTP
     * client strips `Authorization` on a cross-origin redirect, which would
     * have left a walled phone holding a bearer token the sign-in host has
     * no use for — and no way back to the host that would have honoured it.
     * Renaming them onto their own `confirmation` segment is the fix; this
     * assertion is what would have caught the bug the day it shipped.
     *
     * @return void
     */
    public function test_the_rest_of_the_api_stays_on_the_application_host(): void
    {
        $this->split();

        foreach ([
            '/api/v1/tasks/sync',
            '/api/v1/tasks/commands',
            '/api/v1/people',
            '/api/v1/profile',
            '/api/v1/profile/confirmation/resend',
            '/api/v1/profile/confirmation/cancel',
        ] as $path) {
            $this->post('http://' . self::AUTH_HOST . $path)
                ->assertStatus(307)
                ->assertRedirect('https://' . self::APP_HOST . $path);
        }
    }

    public function test_a_host_that_is_neither_is_left_alone(): void
    {
        $this->split();

        // A health check, a direct hit on the container, a name pointed here by
        // mistake: the application's own guards answer, not this middleware.
        $this->get('http://somewhere.else.test/login')->assertOk();
    }

}
