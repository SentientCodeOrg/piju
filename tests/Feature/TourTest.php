<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\TaskPreferences;
use App\Support\Tour;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Who is still owed the first-run walkthrough, and that one showing settles it.
 *
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/TourTest.php
 */
final class TourTest extends TestCase
{
    use BuildsTaskSchema;

    private User $reader;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);
        $this->reader = $this->since(Tour::WEB_SINCE . ' 09:00:00');
    }

    /** The reader, as an account made at this moment. */
    private function since(string $at): User
    {
        $reader = $this->reader ?? $this->admin('reader');
        DB::table('users')->where('id', (int) $reader->id)->update([
            'created_at' => $at,
            // Confirmed, or the 7-day email wall turns these into redirects a week after `$at`.
            'email_verified_at' => $at,
        ]);

        return $reader->refresh();
    }

    private function owed(string $path = '/'): mixed
    {
        // Preferences are memoised per request; one test process is many requests.
        $this->app->forgetScopedInstances();

        return $this->actingAs($this->reader)->get($path)->assertOk()->inertiaProps('chrome.tour');
    }

    public function test_a_new_account_is_owed_it_until_it_has_been_shown_once(): void
    {
        $this->assertTrue($this->owed());

        $this->postJson('/preferences/tour', ['surface' => 'web'])->assertOk()->assertJson(['first' => true]);
        $this->assertFalse($this->owed());

        $this->postJson('/preferences/tour', ['surface' => 'web'])->assertOk()->assertJson(['first' => false]);
    }

    public function test_an_account_older_than_the_walkthrough_is_not_interrupted(): void
    {
        $this->reader = $this->since('2026-12-21 23:59:59');

        $this->assertFalse($this->owed());
    }

    public function test_a_section_page_never_offers_it(): void
    {
        $this->assertFalse($this->owed('/account/profile'));
    }

    public function test_the_desktop_is_owed_its_own_whatever_the_web_has_shown(): void
    {
        app(TaskPreferences::class)->put((int) $this->reader->id, 'tour_web', 'seen');
        $token = $this->reader->createToken('t', [DeviceTokens::WRITE])->plainTextToken;
        $this->app['auth']->forgetGuards();
        $ask = fn (string $key) => $this->postJson('/api/v1/tour', ['surface' => 'desktop'], ['Authorization' => 'Bearer ' . $token, 'X-Idempotency-Key' => $key]);

        $ask('tour-1')->assertOk()->assertJson(['first' => true]);
        $ask('tour-2')->assertOk()->assertJson(['first' => false]);
    }

    public function test_an_unknown_surface_is_refused(): void
    {
        $this->actingAs($this->reader)->postJson('/preferences/tour', ['surface' => 'fridge'])->assertStatus(422);
    }

    public function test_the_shared_demo_is_never_owed_it_and_writes_nothing(): void
    {
        config(['piju.demo' => ['email' => $this->reader->email, 'password' => 'piju-demo']]);

        $this->assertFalse($this->owed());
        $this->assertFalse(Tour::claim($this->reader, 'web'));
        $this->assertNull(app(TaskPreferences::class)->get((int) $this->reader->id, 'tour_web'));
    }
}
