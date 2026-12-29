<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * Making an account.
 *
 * ⚠️ THIS IS THE ONE ENDPOINT AN ANONYMOUS STRANGER CAN POST TO, and most of
 * what is asserted here is what a payload CANNOT do: name a role, name an
 * workspace, arrive a thousand times, or take an address somebody holds.
 *
 * @package Tests\Feature
 */
class RegisterTest extends TestCase
{
    private const PASSWORD = 'a-long-enough-password';

    protected function setUp(): void
    {
        parent::setUp();

        RateLimiter::clear('register|127.0.0.1');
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

    public function test_it_creates_the_person_signs_them_in_and_gives_them_a_home(): void
    {
        $this->post('/register', $this->payload())->assertRedirect();

        $person = User::where('email', 'new@piju.test')->firstOrFail();

        $this->assertAuthenticatedAs($person);
        $this->assertSame('New Person', $person->full_name);
        $this->assertTrue($person->is_active);
        $this->assertTrue(Hash::check(self::PASSWORD, $person->password_hash));

        // ⚠️ EVERY PERSON GETS A PERSONAL WORKSPACE AT SIGNUP. A nullable
        // tenant anywhere else would put a hole in every policy, so an account
        // without one is an account nothing can be written for.
        $this->assertTrue(
            DB::connection('pgsql_provisioning')->table('tenants')
                ->where('personal_for_user_id', $person->id)->exists(),
            'The new account has no personal workspace.'
        );
    }

    /**
     * ⚠️ ALWAYS ARMED, BECAUSE THERE IS NO CHECKBOX ON THIS FORM. Nobody is
     * asked whether they meant to create the account they are three fields
     * into creating, so the answer cannot come from a box that does not exist.
     * The trade is 400 days with a recaller against the 30 days idle a session
     * gets without one — both long, and the longer one is right here because
     * the credential is this product's own: a password chosen on this form two
     * minutes ago, which no third party can withdraw.
     *
     * @return void
     */
    public function test_the_recaller_cookie_is_armed(): void
    {
        $response = $this->post('/register', $this->payload())->assertRedirect();

        $response->assertCookie(Auth::guard('web')->getRecallerName());

        $person = User::where('email', 'new@piju.test')->firstOrFail();
        $this->assertNotNull($person->remember_token);
    }

    /**
     * ⚠️ THE BROWSER'S ZONE IS TAKEN AT SIGNUP, and until it was, `users.timezone`
     * was null for every row in production — so `piju.timezone` answered for
     * everybody, which is right for one country and wrong for the first person
     * who registers from another.
     */
    public function test_the_browsers_zone_is_kept(): void
    {
        $this->post('/register', $this->payload(['timezone' => 'Pacific/Auckland']))
            ->assertRedirect();

        $this->assertSame(
            'Pacific/Auckland',
            User::where('email', 'new@piju.test')->firstOrFail()->timezone
        );
    }

    /**
     * ⚠️ AND A ZONE THAT IS NOT ONE COSTS THE ACCOUNT NOTHING. A validation
     * rule here would turn an old engine, or a privacy extension that blanks
     * `Intl`, into a 422 on a registration form — an account lost over a
     * display preference. The value is dropped and the person gets the product
     * default, which is what everybody had before the field existed.
     *
     * ⚠️ `+02:00` IS THE CASE WORTH NAMING. `new DateTimeZone('+02:00')`
     * succeeds, so it would pass a check that only asked PHP; stored, it is a
     * clock that never moves for summer time.
     */
    public function test_a_zone_that_is_not_one_is_dropped_rather_than_refused(): void
    {
        $this->post('/register', $this->payload(['timezone' => '+02:00']))
            ->assertRedirect();

        $person = User::where('email', 'new@piju.test')->firstOrFail();

        $this->assertAuthenticatedAs($person);
        $this->assertNull($person->timezone, 'An offset was stored as a time zone.');
    }

    public function test_the_payload_cannot_name_a_role_or_a_state(): void
    {
        // ⚠️ THE ONE THAT MATTERS. The insert names every column it writes, so
        // a browser that adds fields changes nothing — there is no
        // $request->all() to sweep them in.
        $this->post('/register', $this->payload([
            'is_superadmin' => 1,
            'is_active' => 0,
            'language_preference' => '../../etc',
            'avatar_path' => 'avatars/somebody-elses.jpg',
        ]))->assertRedirect();

        $person = User::where('email', 'new@piju.test')->firstOrFail();

        $this->assertFalse((bool) $person->is_superadmin);
        $this->assertTrue((bool) $person->is_active);
        $this->assertNull($person->language_preference);
        $this->assertNull($person->avatar_path);
    }

    public function test_an_address_that_is_taken_is_refused(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            'name' => 'First', 'email' => 'new@piju.test',
            'password_hash' => Hash::make(self::PASSWORD), 'is_active' => true,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->post('/register', $this->payload())->assertSessionHasErrors('email');

        $this->assertSame(1, User::where('email', 'new@piju.test')->count());
        $this->assertGuest();
    }

    public function test_a_short_password_is_refused(): void
    {
        $this->post('/register', $this->payload([
            'password' => 'short', 'password_confirmation' => 'short',
        ]))->assertSessionHasErrors('password');

        $this->assertSame(0, User::where('email', 'new@piju.test')->count());
    }

    public function test_a_mistyped_confirmation_is_refused(): void
    {
        $this->post('/register', $this->payload([
            'password_confirmation' => 'something-else-entirely',
        ]))->assertSessionHasErrors('password');

        $this->assertSame(0, User::where('email', 'new@piju.test')->count());
    }

    public function test_it_is_rate_limited(): void
    {
        for ($i = 0; $i < 5; $i++) {
            $this->post('/register', $this->payload(['email' => "n{$i}@piju.test"]));
            $this->post('/logout');
        }

        $this->post('/register', $this->payload(['email' => 'one-too-many@piju.test']))
            ->assertSessionHasErrors('email');

        $this->assertSame(0, User::where('email', 'one-too-many@piju.test')->count());
    }

    public function test_somebody_already_signed_in_is_sent_away(): void
    {
        // Registering while signed in is either confusion or somebody at a
        // screen that was left unlocked. The profile page is where a password
        // is changed once you are in, and it asks for the current one.
        $this->post('/register', $this->payload())->assertRedirect();

        $this->get('/register')->assertRedirect();
    }

    // ---------------------------------------------- the guest root view

    /**
     * ⚠️ THE FIRST OF PHASE 7's THREE, PROVING `guestScreen()` IS ACTUALLY
     * REACHED — a `RegisterController::create()` that still called
     * `view('auth.register')` would leave every other test in this file
     * green and the page still Blade. Added here rather than to
     * `GuestScreenTest`, which another batch is editing at the same time
     * (plan §5).
     */
    public function test_the_register_screen_renders_through_the_guest_root_view(): void
    {
        $this->get('/register')
            ->assertOk()
            ->assertViewIs('inertia-auth')
            ->assertInertia(function (AssertableInertia $page): void {
                $page->component('Auth/Register')
                    ->whereNull('chrome')
                    ->whereNull('settings')
                    ->whereNull('reader')
                    ->where('title', __('auth.register'))
                    ->where('lead', __('auth.register_lead'))
                    ->has('langs', count(\App\Support\Locales::shipped()));
            });
    }
}
