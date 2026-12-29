<?php

namespace Tests\Feature;

use App\Http\Middleware\HandleInertiaRequests;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * A refused sign-in comes back as a redirect with the bag, never as 422 JSON.
 *
 * ⚠️ THIS RESTS ON A HEADER A LIBRARY SETS, WHICH IS WHY IT IS PINNED HERE
 * RATHER THAN DISCOVERED AFTER A BUMP. `LoginRequest` extends Laravel's own
 * `Illuminate\Foundation\Http\FormRequest`, not this application's — it has no
 * `wantsJsonFailure()` and does not need one — so what decides the shape of a
 * failure is `expectsJson()`, and what decides THAT is the `Accept` header.
 * `@inertiajs/core`'s axios sends `Accept: text/html, application/xhtml+xml`,
 * so `expectsJson()` is false, the `ValidationException` redirects back, and
 * `Inertia\Middleware::share()` republishes the bag as the `errors` prop the
 * card draws. Change that header upstream and the sign-in form starts answering
 * a JSON body the client renders as an error modal.
 *
 * ⚠️ AND THE CONTRAST CASE IS THE HALF THAT MAKES THE FIRST ONE MEAN ANYTHING.
 * The same POST asking for JSON answers 422 — so the assertion above is about
 * the header, not about a route that could not answer JSON if it tried.
 *
 * See dev-docs/2026-09-06-pijuapp-phase7-sign-in-host-and-public-pages.md §3.6.
 * ⚠️ `/register` IS BATCH 2'S AND BELONGS IN ITS OWN FILE beside this one, for
 * the reason the plan's §5 gives: two sessions in one checkout must not both
 * hold a pencil over the same file.
 *
 * @package Tests\Feature
 */
class ValidationRedirectsBackTest extends TestCase
{
    private const PASSWORD = 'correct-horse-battery';

    protected function setUp(): void
    {
        parent::setUp();

        RateLimiter::clear('someone@piju.test|127.0.0.1');
    }

    /**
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
            'name' => 'Someone',
            'email' => 'someone@piju.test',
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

    public function test_a_refused_sign_in_is_a_302_with_the_bag_in_the_session(): void
    {
        $person = $this->person();

        // The form was on screen first, so `back()` has somewhere to go —
        // exactly as a browser's own submit does.
        $this->withHeaders($this->inertia())->get('/login')->assertOk();

        $this->withHeaders($this->inertia())
            ->post('/login', ['email' => $person->email, 'password' => 'nope'])
            ->assertStatus(302)
            ->assertRedirect('/login')
            ->assertSessionHasErrors('email');

        $this->assertFalse(Auth::check());
    }

    /**
     * ⚠️ AND THE SENTENCE REACHES THE SCREEN AS A PROP, WHICH IS THE HALF THE
     * CARD ACTUALLY DRAWS. `Inertia\Middleware::resolveValidationErrors()`
     * flattens the default bag to one string per field; `Auth/Login.tsx` reads
     * the `errors` PAGE prop rather than `useForm`'s own, precisely so a page
     * that arrived as a full load — this one — draws the failure at all.
     */
    public function test_the_refusal_reaches_the_next_render_as_the_errors_prop(): void
    {
        $person = $this->person();

        $this->withHeaders($this->inertia())->get('/login');
        $this->withHeaders($this->inertia())->post('/login', ['email' => $person->email, 'password' => 'nope']);

        $this->flushHeaders();

        $this->get('/login')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Auth/Login')
                ->where('errors.email', __('auth.failed')));
    }

    /**
     * ⚠️ THE CONTRAST. Nothing about the route refuses JSON; what refuses it is
     * the header Inertia sends, and this is what says so.
     */
    public function test_the_same_post_asking_for_json_is_still_422(): void
    {
        $person = $this->person();

        $this->postJson('/login', ['email' => $person->email, 'password' => 'nope'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('email');
    }
}
