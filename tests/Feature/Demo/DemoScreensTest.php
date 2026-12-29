<?php

namespace Tests\Feature\Demo;

use App\Models\User;
use App\Support\Locales;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * What the demo visitor sees: the /demo door, the banner, the account menu,
 * the way out and a language that belongs to one browser.
 *
 * dev-docs/2026-10-08-onboarding-guide-and-demo-account.md §D6, P3
 *
 * @package Tests\Feature\Demo
 */
final class DemoScreensTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        config(['piju.demo' => ['email' => 'demo@piju.test', 'password' => 'piju-demo']]);
    }

    private function person(string $email, bool $active = true): User
    {
        $id = DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Person', 'full_name' => 'Person', 'email' => $email,
            'password_hash' => Hash::make('x'), 'is_active' => $active,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT, 'user_id' => $id, 'role' => 'admin',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    public function test_the_demo_door_signs_a_guest_in_as_the_demo(): void
    {
        $demo = $this->person('demo@piju.test');

        $this->get('/demo')->assertRedirect('/');

        $this->assertAuthenticatedAs($demo);
    }

    public function test_the_demo_door_leaves_a_signed_in_reader_alone(): void
    {
        $this->person('demo@piju.test');
        $me = $this->person('me@example.test');

        $this->actingAs($me)->get('/demo')->assertRedirect('/');

        $this->assertAuthenticatedAs($me);
    }

    public function test_the_demo_door_is_a_404_when_the_demo_is_off(): void
    {
        $this->person('demo@piju.test');
        config(['piju.demo' => ['email' => '', 'password' => '']]);

        $this->get('/demo')->assertNotFound();
        $this->assertGuest();
    }

    public function test_the_demo_door_says_resetting_while_the_demo_row_is_inactive(): void
    {
        $this->person('demo@piju.test', active: false);

        $this->get('/demo')->assertRedirect()->assertSessionHas('status', __('demo.login_resetting'));
        $this->assertGuest();
    }

    public function test_the_login_page_carries_no_demo(): void
    {
        $this->person('demo@piju.test');

        $this->get('/login')->assertInertia(fn (AssertableInertia $page) => $page->missing('demo')->etc());
    }

    public function test_the_banner_is_the_demos_and_nobody_elses(): void
    {
        $this->actingAs($this->person('demo@piju.test'))->get('/trash')->assertInertia(fn (AssertableInertia $page) => $page
            ->where('chrome.banner.text', trans_choice('demo.banner', $m = \App\Support\Demo::minutesToReset(), ['minutes' => $m]))
            ->where('chrome.banner.linkLabel', __('demo.banner_link'))
            ->where('chrome.banner.linkHref', url('/demo/leave'))
            ->etc());

        $this->actingAs($this->person('other@piju.test'))->get('/trash')->assertInertia(fn (AssertableInertia $page) => $page
            ->where('chrome.banner', null)->etc());
    }

    public function test_the_account_menu_drops_security_for_the_demo_only(): void
    {
        $this->actingAs($this->person('demo@piju.test'))->get('/trash')->assertInertia(fn (AssertableInertia $page) => $page
            ->where('chrome.user.urls.security', null)->etc());

        $this->actingAs($this->person('other@piju.test'))->get('/trash')->assertInertia(fn (AssertableInertia $page) => $page
            ->where('chrome.user.urls.security.href', url('/account/security'))->etc());
    }

    public function test_leaving_signs_the_demo_out_to_register_and_is_a_404_for_anyone_else(): void
    {
        $this->actingAs($this->person('demo@piju.test'))->get('/demo/leave')->assertRedirect(url('/register'));
        $this->assertGuest();

        $this->actingAs($this->person('other@piju.test'))->get('/demo/leave')->assertNotFound();
        $this->assertAuthenticated();

        $this->flushSession();
        $this->app['auth']->forgetGuards();
        $this->get('/demo/leave')->assertNotFound();
    }

    public function test_the_demos_language_is_the_visitors_session_not_the_row(): void
    {
        $demo = $this->person('demo@piju.test');

        $this->actingAs($demo)->post('/account/language', ['locale' => 'it'])->assertRedirect();

        $this->assertSame('it', session(Locales::SESSION));
        $this->assertNull(DB::connection('pgsql_provisioning')->table('users')->where('id', $demo->id)->value('language_preference'));

        $other = $this->person('other@piju.test');
        $this->actingAs($other)->post('/account/language', ['locale' => 'it'])->assertRedirect();
        $this->assertSame('it', DB::connection('pgsql_provisioning')->table('users')->where('id', $other->id)->value('language_preference'));
    }
}
