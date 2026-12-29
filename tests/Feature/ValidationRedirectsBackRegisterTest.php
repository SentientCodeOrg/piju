<?php

namespace Tests\Feature;

use App\Http\Middleware\HandleInertiaRequests;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * A refused registration comes back as a redirect with the bag, never as 422
 * JSON — `ValidationRedirectsBackTest`'s own row for `/register`, in its own
 * file per that file's docblock ("two sessions in one checkout must not both
 * hold a pencil over the same file").
 *
 * ⚠️ THIS RESTS ON THE SAME HEADER SIGN-IN'S OWN VERSION DOES. `register()`
 * validates inline through `$request->validate()`, and nothing about that
 * call changed — what decides the shape of a failure is `expectsJson()`, and
 * what decides THAT is the `Accept` header `@inertiajs/core`'s axios sends.
 * See `ValidationRedirectsBackTest`'s own docblock for the full argument.
 *
 * @package Tests\Feature
 */
class ValidationRedirectsBackRegisterTest extends TestCase
{
    private const PASSWORD = 'a-long-enough-password';

    protected function setUp(): void
    {
        parent::setUp();

        RateLimiter::clear('register|127.0.0.1');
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
     * @param array<string, mixed> $overrides
     * @return array<string, mixed>
     */
    private function payload(array $overrides = []): array
    {
        return array_merge([
            'full_name' => 'New Person',
            'email' => 'not-an-email',
            'password' => self::PASSWORD,
            'password_confirmation' => self::PASSWORD,
        ], $overrides);
    }

    public function test_a_refused_registration_is_a_302_with_the_bag_in_the_session(): void
    {
        // The form was on screen first, so `back()` has somewhere to go —
        // exactly as a browser's own submit does.
        $this->withHeaders($this->inertia())->get('/register')->assertOk();

        $this->withHeaders($this->inertia())
            ->post('/register', $this->payload())
            ->assertStatus(302)
            ->assertRedirect('/register')
            ->assertSessionHasErrors('email');
    }

    /**
     * ⚠️ AND THE SENTENCE REACHES THE SCREEN AS A PROP. `Auth/Register.tsx`
     * reads the `errors` PAGE prop rather than `useForm`'s own, precisely so
     * a page that arrived as a full load draws the failure at all.
     */
    public function test_the_refusal_reaches_the_next_render_as_the_errors_prop(): void
    {
        $this->withHeaders($this->inertia())->get('/register');
        $this->withHeaders($this->inertia())->post('/register', $this->payload());

        $this->flushHeaders();

        $this->get('/register')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Auth/Register')
                ->has('errors.email'));
    }

    /**
     * ⚠️ THE CONTRAST. Nothing about the route refuses JSON; what refuses it
     * is the header Inertia sends, and this is what says so.
     */
    public function test_the_same_post_asking_for_json_is_still_422(): void
    {
        $this->postJson('/register', $this->payload())
            ->assertStatus(422)
            ->assertJsonValidationErrors('email');
    }
}
