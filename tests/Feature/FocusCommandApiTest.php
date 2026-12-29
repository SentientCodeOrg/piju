<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\FocusTimerPreferences;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * `focus.preferences` / `focus.reset` over `POST /api/v1/tasks/commands` —
 * batch S2 of dev-docs/2026-09-23-mobile-focus.md (D9).
 *
 * Scoped to what is new about this transport: a replay lands in one state,
 * the bounds are {@see \App\Http\Requests\FocusSettingsRequest::fields()}'s,
 * `log_time` is required here, and a service that answers `false` is a
 * refusal rather than an `ok`.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/FocusCommandApiTest.php
 */
final class FocusCommandApiTest extends TestCase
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
    private function command(string $type, array $args = []): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->postJson('/api/v1/tasks/commands', [
            'commands' => [['id' => 'c1', 'type' => $type, 'args' => $args]],
        ], $this->headers())->assertOk();
    }

    /** @return array<int, array<string, mixed>> */
    private function rows(): array
    {
        return DB::table('focus_preferences')->where('user_id', $this->owner->id)
            ->get(['focus_minutes', 'break_minutes', 'log_time'])
            ->map(fn ($row) => (array) $row)->all();
    }

    /**
     * The sync feed's two default keys — the answer and the feed are one shape.
     *
     * @return array{default_focus_minutes: int, default_break_minutes: int}
     */
    private function defaults(): array
    {
        return [
            'default_focus_minutes' => (int) config('tasks.focus.minutes'),
            'default_break_minutes' => (int) config('tasks.focus.break_minutes'),
        ];
    }

    public function test_preferences_applied_twice_give_one_state_read_back(): void
    {
        $args = ['focus_minutes' => 15, 'break_minutes' => 0, 'log_time' => true];

        $first = $this->command('focus.preferences', $args);
        $second = $this->command('focus.preferences', $args);

        $this->assertSame('ok', $second->json('results.0.status'));
        $this->assertSame(
            ['focus_minutes' => 15, 'break_minutes' => 0, 'log_time' => true, 'chosen' => true]
                + $this->defaults(),
            $second->json('results.0.data.preferences')
        );
        $this->assertSame($first->json('results.0.data'), $second->json('results.0.data'));
        $this->assertSame([['focus_minutes' => 15, 'break_minutes' => 0, 'log_time' => true]], $this->rows());
    }

    /**
     * @return array<string, array{0: array<string, mixed>}>
     */
    public static function badArgs(): array
    {
        return [
            'run too short' => [['focus_minutes' => FocusTimerPreferences::MIN_MINUTES - 1, 'break_minutes' => 5, 'log_time' => false]],
            'run too long' => [['focus_minutes' => FocusTimerPreferences::MAX_MINUTES + 1, 'break_minutes' => 5, 'log_time' => false]],
            'break too long' => [['focus_minutes' => 25, 'break_minutes' => FocusTimerPreferences::MAX_BREAK + 1, 'log_time' => false]],
            'negative break' => [['focus_minutes' => 25, 'break_minutes' => -1, 'log_time' => false]],
            'no log_time' => [['focus_minutes' => 25, 'break_minutes' => 5]],
            'log_time not a boolean' => [['focus_minutes' => 25, 'break_minutes' => 5, 'log_time' => 'maybe']],
        ];
    }

    /**
     * @param array<string, mixed> $args
     */
    #[DataProvider('badArgs')]
    public function test_out_of_range_or_missing_values_are_422_and_write_nothing(array $args): void
    {
        $response = $this->command('focus.preferences', $args);

        $this->assertSame('invalid_args', $response->json('results.0.error.code'));
        $this->assertSame(422, $response->json('results.0.error.http_status'));
        $this->assertSame([], $this->rows());
    }

    public function test_reset_forgets_the_row_and_answers_the_defaults_twice(): void
    {
        $this->command('focus.preferences', ['focus_minutes' => 40, 'break_minutes' => 10, 'log_time' => true]);

        foreach ([1, 2] as $_) {
            $response = $this->command('focus.reset');

            $this->assertSame('ok', $response->json('results.0.status'));
            $this->assertSame([
                'focus_minutes' => (int) config('tasks.focus.minutes'),
                'break_minutes' => (int) config('tasks.focus.break_minutes'),
                'log_time' => false,
                'chosen' => false,
            ] + $this->defaults(), $response->json('results.0.data.preferences'));
            $this->assertSame([], $this->rows());
        }
    }

    /**
     * ⚠️ THE SERVICE SWALLOWS ITS EXCEPTION AND ANSWERS FALSE, so the command
     * must turn that into a refusal — an `ok` would tell the phone a switch
     * turned off that is still on.
     */
    public function test_a_save_that_did_not_land_is_refused_not_ok(): void
    {
        $this->mock(FocusTimerPreferences::class)->shouldReceive('remember')->once()->andReturn(false);

        $response = $this->command('focus.preferences', ['focus_minutes' => 25, 'break_minutes' => 5, 'log_time' => false]);

        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('not_saved', $response->json('results.0.error.code'));
    }

    public function test_a_reset_that_did_not_land_is_refused_not_ok(): void
    {
        $this->mock(FocusTimerPreferences::class)->shouldReceive('forget')->once()->andReturn(false);

        $response = $this->command('focus.reset');

        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('not_saved', $response->json('results.0.error.code'));
    }
}
