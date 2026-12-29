<?php

namespace Tests\Feature;

use App\Http\Controllers\Concerns\RendersGuestScreen;
use App\Http\Middleware\SeedTasksDemoSpace;
use App\Models\TwoFactorSetting;
use App\Models\User;
use App\Services\Auth\TwoFactorService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Route;
use Inertia\Response as InertiaResponse;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * What `App\Http\Controllers\Concerns\RendersGuestScreen::guestScreen()`
 * promises every one of the eight screens on the sign-in host: the guest
 * root view, and `chrome`/`settings` that cost nothing to build because they
 * are never built for a guest at all.
 *
 * ⚠️ ONE THROWAWAY ROUTE, REGISTERED INSIDE THIS TEST. It proves the trait
 * and the middleware gate on their own terms, through an anonymous
 * controller that `use`s the trait exactly as a real one will — independent
 * of whether any real controller has landed yet. Two of the eight real
 * screens (`/login`, `/two-factor-challenge`) prove the same plumbing below,
 * through `SessionController` and `TwoFactorChallengeController`; the other
 * six prove it in their own controller's own test file instead — see the
 * docblock just above `test_the_sign_in_screen_renders_through_the_guest_
 * root_view()` for exactly which file holds which screen.
 *
 * ⚠️ `Auth/Login` NAMES NO FILE YET, ON PURPOSE. `web/screens/Auth/` is
 * empty at this point in the plan, so `component(..., false)` skips
 * `assertInertia`'s on-disk check (`config/inertia.php`'s own docblock
 * explains that check is a *testing* helper, never something `Inertia::
 * render()` itself enforces) — this test is about the trait's plumbing, not
 * about a screen that does not exist yet.
 */
class GuestScreenTest extends TestCase
{
    private int $tenant;

    protected function setUp(): void
    {
        parent::setUp();

        Route::middleware('web')->get('/_p7-guest-screen-test', function (Request $request) {
            $controller = new class {
                use RendersGuestScreen;

                public function screen(Request $request): InertiaResponse
                {
                    return $this->guestScreen($request, 'Auth/Login', [
                        'title' => 'Sign in',
                        'lead' => 'Welcome back',
                    ]);
                }
            };

            return $controller->screen($request);
        });

        DB::connection('pgsql_provisioning')->table('users')->insert([
            'id' => 991, 'name' => 'root', 'email' => 'root@guest-screen.test', 'password' => 'x',
            'is_superadmin' => true, 'full_name' => 'Root Person',
        ]);

        $this->tenant = (new TenantProvisioner())->workspace('Guest Screen Org', ownerId: 991);
    }

    private function asRoot()
    {
        return $this->withoutMiddleware(SeedTasksDemoSpace::class)
            ->actingAs(User::find(991))
            ->withSession(['active_tenant_id' => $this->tenant]);
    }

    public function test_it_renders_through_the_guest_root_view(): void
    {
        $this->get('/_p7-guest-screen-test')
            ->assertOk()
            ->assertViewIs('inertia-auth');
    }

    public function test_chrome_and_settings_are_null_for_a_guest_screen(): void
    {
        $this->get('/_p7-guest-screen-test')->assertOk()->assertInertia(function (AssertableInertia $page): void {
            $page->component('Auth/Login', false)
                ->whereNull('chrome')
                ->whereNull('settings')
                ->whereNull('reader');
        });
    }

    public function test_the_screens_own_props_still_reach_the_page(): void
    {
        $this->get('/_p7-guest-screen-test')->assertOk()->assertInertia(function (AssertableInertia $page): void {
            $page->component('Auth/Login', false)
                ->where('title', 'Sign in')
                ->where('lead', 'Welcome back');
        });
    }

    /**
     * `langs`, built by the trait itself (plan §3.8) — not asked of the
     * screen's own controller.
     */
    public function test_the_language_switch_is_built_for_every_shipped_locale(): void
    {
        $this->get('/_p7-guest-screen-test')->assertOk()->assertInertia(function (AssertableInertia $page): void {
            $page->component('Auth/Login', false)
                ->has('langs', count(\App\Support\Locales::shipped()))
                ->where('langs.'.array_search('en', \App\Support\Locales::shipped()).'.code', 'en')
                ->where('langs.'.array_search('en', \App\Support\Locales::shipped()).'.current', true);
        });
    }

    // ------------------------------------------------- the real paths, as they land

    /**
     * ⚠️ ONLY TWO OF THE EIGHT LIVE HERE, AND THAT IS THE WHOLE POINT OF
     * THEM. The throwaway route above proves the trait; `/login` and
     * `/two-factor-challenge` below prove that a real controller actually
     * calls it — a `guestScreen()` that was never reached would leave every
     * assertion above green and every page still Blade. The other six proved
     * the identical thing for their own screen inside their own controller's
     * own test file instead of here: `/register` in `RegisterTest`,
     * `/forgot-password` and `/reset-password` in `PasswordResetTest`,
     * `/login/app/confirm` and `/login/app/declined` in `AppSignInTest`, and
     * `/join/{token}`'s guest branch in `InvitationTest`.
     */
    public function test_the_sign_in_screen_renders_through_the_guest_root_view(): void
    {
        $this->get('/login')
            ->assertOk()
            ->assertViewIs('inertia-auth')
            ->assertInertia(function (AssertableInertia $page): void {
                $page->component('Auth/Login')
                    ->whereNull('chrome')
                    ->whereNull('settings')
                    ->whereNull('reader')
                    ->where('title', __('auth.sign_in'))
                    ->where('lead', __('auth.sign_in_lead'))
                    ->has('langs', count(\App\Support\Locales::shipped()));
            });
    }

    /**
     * ⚠️ AND THE CHALLENGE IS A GUEST SCREEN TOO, WHICH IS EXACTLY WHY §3.7
     * REFUSED GATING ON `$request->user() === null`. Nobody is signed in here —
     * the second factor stops short of `Auth::login()` — but `/login/app/confirm`
     * is `auth`-gated and draws the same card, so the gate is the controller's
     * own attribute rather than an auth-state test.
     */
    public function test_the_two_factor_challenge_renders_through_the_guest_root_view(): void
    {
        $this->signInHalfway();

        $this->get('/two-factor-challenge')
            ->assertOk()
            ->assertViewIs('inertia-auth')
            ->assertInertia(function (AssertableInertia $page): void {
                $page->component('Auth/TwoFactorChallenge')
                    ->whereNull('chrome')
                    ->whereNull('settings')
                    ->whereNull('reader')
                    ->where('title', __('security.challenge_title'));
            });
    }

    /**
     * A correct password and no second factor answered yet.
     *
     * @return void
     */
    private function signInHalfway(): void
    {
        $id = DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Halfway',
            'email' => 'halfway@guest-screen.test',
            'password_hash' => Hash::make('correct-horse-battery'),
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $service = app(TwoFactorService::class);
        $service->stageSecret($id, $service->newSecret());
        TwoFactorSetting::where('user_id', $id)->update(['totp_confirmed_at' => now()]);

        $this->post('/login', ['email' => 'halfway@guest-screen.test', 'password' => 'correct-horse-battery'])
            ->assertRedirect('/two-factor-challenge');
    }

    /**
     * The invariant §3.7 exists to protect: a real application page — signed
     * in, tenant resolved — still gets `chrome` built and still renders
     * through the ordinary `inertia` root view. Nothing about a plain
     * application request changes because a guest gate now exists.
     */
    public function test_an_app_path_still_renders_through_inertia_with_chrome_built(): void
    {
        $this->asRoot()->get('/trash')
            ->assertOk()
            ->assertViewIs('inertia')
            ->assertInertia(function (AssertableInertia $page): void {
                $page->component('Trash')->whereNotNull('chrome');
            });
    }
}
