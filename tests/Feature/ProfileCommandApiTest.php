<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\RailLayout;
use App\Services\RegionPreference;
use App\Services\SuggestionsPreference;
use App\Services\TimezonePreference;
use App\Support\Locales;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * `profile.preferences` over `POST /api/v1/tasks/commands` — step 1 of
 * dev-docs/2026-10-04-offline-profile-preferences.md.
 *
 * Scoped to what is new about this transport: a replay lands in one state, a
 * body names only what changed, a bad value writes nothing, and `timezone_auto`
 * reads "0" as off through both doors. The write itself is
 * {@see \App\Services\Api\ProfileWrite}, which `ApiProfileTest` and
 * `TaskReminderZoneTest` also exercise through the PATCH.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/ProfileCommandApiTest.php
 */
final class ProfileCommandApiTest extends TestCase
{
    use BuildsTaskSchema, CallsTheApi;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->owner = $this->admin('owner');
    }

    /** @param array<string, mixed> $args */
    private function command(array $args): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->postJson('/api/v1/tasks/commands', [
            'commands' => [['id' => 'c1', 'type' => 'profile.preferences', 'args' => $args]],
        ], $this->headers())->assertOk();
    }

    /** @return array<string, mixed> */
    private function column(): array
    {
        return (array) DB::table('users')->where('id', $this->owner->id)
            ->first(['timezone', 'language_preference']);
    }

    private function region(): array
    {
        return app(RegionPreference::class)->forUser((int) $this->owner->id);
    }

    public function test_a_subset_applied_twice_gives_one_state(): void
    {
        $args = ['language' => 'it', 'timezone' => 'Asia/Tokyo', 'week_start' => 'sunday', 'time_format' => '12h'];

        $first = $this->command($args);
        $second = $this->command($args);

        $this->assertSame('ok', $second->json('results.0.status'));
        $this->assertSame($first->json('results.0.data'), $second->json('results.0.data'));
        $this->assertSame('it', $second->json('results.0.data.locale'));
        $this->assertSame(['timezone' => 'Asia/Tokyo', 'language_preference' => 'it'], $this->column());
        $this->assertSame(['week_start' => 'sunday', 'time_format' => '12h'], $this->region());
    }

    public function test_week_start_alone_keeps_the_time_format(): void
    {
        $this->command(['week_start' => 'saturday', 'time_format' => '24h']);
        $this->command(['week_start' => 'sunday']);

        $this->assertSame(['week_start' => 'sunday', 'time_format' => '24h'], $this->region());
    }

    public function test_empty_args_are_a_no_op(): void
    {
        $this->command(['language' => 'it']);

        $this->assertSame('ok', $this->command([])->json('results.0.status'));
        $this->assertSame('it', $this->column()['language_preference']);
    }

    public function test_language_null_clears_it_and_answers_the_workspace_locale(): void
    {
        // ⚠️ THE WORKSPACE'S ROW, NOT `config('app.locale')`: the request's own
        // locale middleware rewrites that to the language the reader HAD.
        DB::table('settings')->insert([
            'tenant_id' => self::TENANT, 'setting_key' => Locales::SETTING, 'setting_value' => 'es',
        ]);
        $this->command(['language' => 'it']);

        $response = $this->command(['language' => null]);

        $this->assertNull($this->column()['language_preference']);
        $this->assertSame('es', $response->json('results.0.data.locale'));
    }

    /**
     * @return array<string, array{0: array<string, mixed>}>
     */
    public static function badArgs(): array
    {
        return [
            'language not shipped' => [['language' => 'xx']],
            'zone not a zone' => [['timezone' => 'Mars/Olympus']],
            'week start not a day' => [['week_start' => 'friday']],
            'time format not a format' => [['time_format' => '13h']],
            'switch not a boolean' => [['timezone_auto' => 'maybe']],
            'one bad among good' => [['language' => 'it', 'week_start' => 'friday']],
            'layout not an object' => [['rail_layout' => 'spaces']],
            'layout with a stranger key' => [['rail_layout' => ['order' => [], 'more' => [], 'extra' => []]]],
            'layout key not a string' => [['rail_layout' => ['order' => [1], 'more' => []]]],
            'layout key twice' => [['rail_layout' => ['order' => ['spaces', 'spaces'], 'more' => []]]],
            'layout key too long' => [['rail_layout' => ['order' => [], 'more' => [str_repeat('a', 33)]]]],
        ];
    }

    /**
     * @param array<string, mixed> $args
     */
    #[DataProvider('badArgs')]
    public function test_a_bad_value_is_422_and_writes_nothing(array $args): void
    {
        $response = $this->command($args);

        $this->assertSame('invalid_args', $response->json('results.0.error.code'));
        $this->assertSame(422, $response->json('results.0.error.http_status'));
        $this->assertSame(['timezone' => null, 'language_preference' => null], $this->column());
        $this->assertSame(['week_start' => RegionPreference::WEEK_MONDAY, 'time_format' => RegionPreference::FORMAT_AUTO], $this->region());
        $this->assertNull(RailLayout::forUser((int) $this->owner->id));
    }

    /**
     * ⚠️ `(bool) "0"` IS FALSE BUT THE POINT IS THE SPELLING THE `boolean` RULE
     * LETS THROUGH — "0" must store off through the PATCH and the command alike.
     */
    public function test_timezone_auto_zero_stores_false_through_both_doors(): void
    {
        $auto = app(TimezonePreference::class);
        $id = (int) $this->owner->id;

        $auto->remember($id, true);
        $this->command(['timezone_auto' => '0']);
        $this->assertFalse($auto->isAuto($id));

        $auto->remember($id, true);
        $this->app['auth']->forgetGuards();
        $this->patchJson('/api/v1/profile', ['timezone_auto' => '0'], $this->headers())->assertOk();
        $this->assertFalse($auto->isAuto($id));

        $this->command(['timezone_auto' => '1']);
        $this->assertTrue($auto->isAuto($id));
    }

    /** `profile.preferences` used to drop the key; absent is on, a named `false` turns it off. */
    public function test_quick_add_suggestions_is_written_by_the_command_and_on_when_absent(): void
    {
        $suggestions = app(SuggestionsPreference::class);
        $id = (int) $this->owner->id;

        $this->assertTrue($suggestions->isOn($id));

        $this->command(['quick_add_suggestions' => false]);
        $this->assertFalse($suggestions->isOn($id));

        $this->command(['week_start' => 'sunday']);
        $this->assertFalse($suggestions->isOn($id), 'A body that never named it must leave it standing.');

        $this->command(['quick_add_suggestions' => true]);
        $this->assertTrue($suggestions->isOn($id));
    }

    /**
     * The sidebar layout: an unknown or fixed key is dropped rather than
     * refused (a newer client's key must not cost the whole command), `more` is
     * cut to `more` within `order`, a body that never names it leaves it
     * standing, and a null forgets it.
     */
    public function test_the_rail_layout_is_written_normalised_and_forgotten_by_null(): void
    {
        $id = (int) $this->owner->id;

        $this->assertNull(RailLayout::forUser($id));

        $this->command(['rail_layout' => [
            'order' => ['spaces', 'home', 'ghost', 'notes', 'plan', 'focus'],
            'more' => ['focus', 'ghost', 'search', 'habits'],
        ]]);

        $this->assertSame(['order' => ['spaces', 'notes', 'plan', 'focus'], 'more' => ['focus']], RailLayout::forUser($id));

        $this->command(['week_start' => 'sunday']);
        $this->assertNotNull(RailLayout::forUser($id), 'A body that never named it must leave it standing.');

        $this->command(['rail_layout' => ['order' => ['plan', 'spaces'], 'more' => []]]);
        // A row the body leaves out keeps its place: right after the row that preceded it before.
        $this->assertSame(['order' => ['plan', 'focus', 'spaces', 'notes'], 'more' => ['focus']], RailLayout::forUser($id), 'A second save reorders what it names and keeps the rest.');

        $this->command(['rail_layout' => null]);
        $this->assertNull(RailLayout::forUser($id));
        $this->assertDatabaseMissing('preferences', ['user_id' => $id, 'key' => RailLayout::SETTING_KEY]);
    }
}
