<?php

namespace Tests\Feature;

use App\Contracts\HostClock;
use App\Models\Habit;
use App\Models\HabitCheckin;
use App\Models\HabitRewardEntry;
use App\Models\User;
use App\Services\HabitService;
use Carbon\CarbonImmutable;
use DateTimeZone;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * The queued habit verbs beside `habit.checkin`: create, update, archive,
 * restore, note, reorder, skip and pause — each refused on somebody else's
 * habit, each landing where it did on a replay, each refusing bad args.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/HabitCommandsTest.php
 */
final class HabitCommandsTest extends TestCase
{
    use BuildsTaskSchema, CallsTheApi;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();
        $this->owner = $this->admin('owner');

        $this->app->bind(HostClock::class, fn (): HostClock => new class implements HostClock {
            public function timezoneFor(int $userId): DateTimeZone
            {
                return new DateTimeZone('Europe/Rome');
            }

            public function nowFor(int $userId): CarbonImmutable
            {
                return CarbonImmutable::create(2026, 9, 23, 22, 0, 0, 'Europe/Rome');
            }
        });
    }

    /** @param array<string, mixed> $data */
    private function habit(array $data = [], ?User $for = null): int
    {
        return (int) app(HabitService::class)->create((int) ($for ?? $this->owner)->id, $data + [
            'title' => 'Stretch', 'starts_on' => '2026-09-01',
        ])->id;
    }

    /** @param array<string, mixed> $args */
    private function send(string $type, array $args): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->flushApiRoute('api.v1.tasks.commands');

        return $this->postJson('/api/v1/tasks/commands', ['commands' => [
            ['id' => 'c1', 'type' => $type, 'args' => $args],
        ]], $this->headers())->assertOk();
    }

    /** @param array<string, mixed> $args */
    private function twice(string $type, array $args): void
    {
        $this->send($type, $args)->assertJsonPath('results.0.status', 'ok');
        $this->send($type, $args)->assertJsonPath('results.0.status', 'ok');
    }

    private function row(int $id): Habit
    {
        return Habit::query()->findOrFail($id);
    }

    public function test_create_answers_the_new_id_and_a_replay_the_same_one(): void
    {
        $args = ['client_token' => 'tok-1', 'title' => 'Read', 'goal_kind' => 'count', 'goal_target' => 20, 'goal_unit_name' => 'pages'];

        $id = (int) $this->send('habit.create', $args)->assertJsonPath('results.0.status', 'ok')->json('results.0.data.habit_id');
        $again = (int) $this->send('habit.create', $args)->json('results.0.data.habit_id');

        $this->assertSame($id, $again);
        $this->assertSame(1, Habit::query()->where('user_id', $this->owner->id)->count());
        $this->assertSame(20, (int) $this->row($id)->goal_target);
    }

    public function test_a_replay_racing_the_first_reads_the_winner_back(): void
    {
        // The winner lands between the replay's lookup and its insert: the
        // lookup misses, the index refuses, and the loser answers the winner.
        $winner = null;
        DB::listen(function ($query) use (&$winner): void {
            if ($winner === null && str_contains($query->sql, 'client_token') && str_starts_with(strtolower($query->sql), 'select')) {
                $winner = 0;
                $winner = $this->habit(['client_token' => 'race']);
            }
        });

        $id = (int) $this->send('habit.create', ['client_token' => 'race', 'title' => 'Read'])
            ->assertJsonPath('results.0.status', 'ok')->json('results.0.data.habit_id');

        $this->assertSame($winner, $id);
        $this->assertSame(1, Habit::query()->where('user_id', $this->owner->id)->count());
    }

    public function test_another_readers_token_answers_duplicate_token_and_never_their_habit(): void
    {
        $theirs = $this->habit(['client_token' => 'shared'], $this->admin('someone'));

        $answer = $this->send('habit.create', ['client_token' => 'shared', 'title' => 'Read'])
            ->assertJsonPath('results.0.error.code', 'duplicate_token');

        $this->assertNull($answer->json('results.0.data.habit_id'));
        $this->assertStringNotContainsString((string) $theirs, (string) json_encode($answer->json('results.0.data')));
        $this->assertSame(0, Habit::query()->where('user_id', $this->owner->id)->count());
    }

    public function test_create_refuses_a_missing_token_and_a_missing_title(): void
    {
        $this->send('habit.create', ['title' => 'Read'])->assertJsonPath('results.0.error.code', 'invalid_args');
        $this->send('habit.create', ['client_token' => 'tok-2'])->assertJsonPath('results.0.error.code', 'invalid_args');
        $this->assertSame(0, Habit::query()->count());
    }

    public function test_update_changes_only_what_it_sends_and_replays_to_the_same_state(): void
    {
        $habit = $this->habit(['reminders' => ['07:30'], 'color' => '#3b82f6']);

        $this->twice('habit.update', ['habit_id' => $habit, 'title' => 'Stretch more', 'goal_kind' => 'count', 'goal_target' => 3]);

        $row = $this->row($habit);
        $this->assertSame('Stretch more', $row->title);
        $this->assertSame(3, (int) $row->goal_target);
        $this->assertSame(['07:30'], $row->reminders);
        $this->assertSame('#3b82f6', $row->color);
    }

    public function test_update_without_a_title_keeps_the_servers_title(): void
    {
        $habit = $this->habit();
        // Renamed on the web while the phone's colour change sat queued.
        Habit::query()->whereKey($habit)->update(['title' => 'Renamed on the web']);

        $this->send('habit.update', ['habit_id' => $habit, 'color' => '#10b981'])->assertJsonPath('results.0.status', 'ok');

        $row = $this->row($habit);
        $this->assertSame('Renamed on the web', $row->title);
        $this->assertSame('#10b981', $row->color);
    }

    public function test_update_refuses_a_bad_field_and_changes_nothing(): void
    {
        $habit = $this->habit();

        $this->send('habit.update', ['habit_id' => $habit, 'title' => 'X', 'frequency' => 'hourly'])
            ->assertJsonPath('results.0.error.code', 'invalid_args');
        $this->send('habit.update', ['habit_id' => $habit, 'title' => ''])->assertJsonPath('results.0.error.code', 'invalid_args');

        $this->assertSame('Stretch', $this->row($habit)->title);
    }

    public function test_archive_and_restore_are_states(): void
    {
        $habit = $this->habit();

        $this->send('habit.archive', ['habit_id' => $habit])->assertJsonPath('results.0.status', 'ok');
        $archivedAt = $this->row($habit)->archived_at;
        $this->assertNotNull($archivedAt);

        // A replay leaves the first archive's stamp alone.
        $this->travel(1)->hours();
        $this->send('habit.archive', ['habit_id' => $habit])->assertJsonPath('results.0.status', 'ok');
        $this->assertEquals($archivedAt, $this->row($habit)->archived_at);

        $this->twice('habit.restore', ['habit_id' => $habit]);
        $this->assertNull($this->row($habit)->archived_at);

        $this->send('habit.archive', [])->assertJsonPath('results.0.error.code', 'invalid_args');
    }

    public function test_note_lands_on_the_day_it_names_and_needs_a_check_in(): void
    {
        $habit = $this->habit();

        $this->send('habit.note', ['habit_id' => $habit, 'day' => '2026-09-22', 'note' => 'Stiff'])
            ->assertJsonPath('results.0.error.code', 'no_checkin');

        app(HabitService::class)->setDay($this->row($habit), '2026-09-22', 1);
        $this->twice('habit.note', ['habit_id' => $habit, 'day' => '2026-09-22', 'note' => 'Stiff']);
        $this->assertSame('Stiff', HabitCheckin::query()->where('habit_id', $habit)->value('note'));

        $this->send('habit.note', ['habit_id' => $habit, 'day' => '2026-09-24', 'note' => 'x'])
            ->assertJsonPath('results.0.error.code', 'future_day');
        $this->send('habit.note', ['habit_id' => $habit, 'day' => 'tomorrow', 'note' => 'x'])
            ->assertJsonPath('results.0.error.code', 'invalid_args');
    }

    public function test_reorder_states_the_whole_order_and_ignores_somebody_elses(): void
    {
        $a = $this->habit(['title' => 'A']);
        $b = $this->habit(['title' => 'B']);
        $theirs = $this->habit([], $this->admin('someone'));

        $this->twice('habit.reorder', ['habit_ids' => [$b, $theirs, $a]]);

        $this->assertSame([$b, $a], Habit::query()->where('user_id', $this->owner->id)->orderBy('position')->pluck('id')->map(fn ($id): int => (int) $id)->all());
        $this->send('habit.reorder', ['habit_ids' => []])->assertJsonPath('results.0.error.code', 'invalid_args');
    }

    public function test_skip_lands_on_a_past_day_it_names_and_takes_back_its_miss(): void
    {
        $habit = $this->habit(['reward_enabled' => true]);
        HabitRewardEntry::query()->create([
            'habit_id' => $habit, 'user_id' => $this->owner->id, 'day' => '2026-09-22',
            'kind' => HabitRewardEntry::KIND_DEBIT, 'amount' => -5, 'reason' => HabitRewardEntry::REASON_MISS, 'created_at' => now(),
        ]);
        Habit::query()->whereKey($habit)->update(['reward_started_on' => '2026-09-01']);

        $this->twice('habit.skip', ['habit_id' => $habit, 'day' => '2026-09-22']);

        $this->assertTrue((bool) HabitCheckin::query()->where('habit_id', $habit)->where('day', '2026-09-22')->value('skipped'));
        $this->assertFalse(HabitRewardEntry::query()->where('habit_id', $habit)->where('day', '2026-09-22')->where('reason', HabitRewardEntry::REASON_MISS)->exists());

        $this->send('habit.skip', ['habit_id' => $habit, 'day' => '2026-09-24'])->assertJsonPath('results.0.error.code', 'future_day');
    }

    public function test_skip_never_wipes_a_kept_day(): void
    {
        $habit = $this->habit();
        app(HabitService::class)->setDay($this->row($habit), '2026-09-21', 1);

        $this->send('habit.skip', ['habit_id' => $habit, 'day' => '2026-09-21'])->assertJsonPath('results.0.status', 'ok');

        $this->assertSame(1, (int) HabitCheckin::query()->where('habit_id', $habit)->value('amount'));
    }

    public function test_pause_is_a_state_and_null_resumes(): void
    {
        $habit = $this->habit();

        $this->twice('habit.pause', ['habit_id' => $habit, 'paused_until' => '2026-10-01']);
        $this->assertSame('2026-10-01', $this->row($habit)->paused_until?->format('Y-m-d'));

        $this->twice('habit.pause', ['habit_id' => $habit, 'paused_until' => null]);
        $this->assertNull($this->row($habit)->paused_until);

        $this->send('habit.pause', ['habit_id' => $habit])->assertJsonPath('results.0.error.code', 'invalid_args');
    }

    public function test_another_readers_habit_is_not_found_for_every_verb(): void
    {
        $theirs = $this->habit([], $this->admin('someone'));

        foreach ([
            'habit.update' => ['title' => 'Mine now'],
            'habit.archive' => [],
            'habit.restore' => [],
            'habit.note' => ['day' => '2026-09-22', 'note' => 'x'],
            'habit.skip' => ['day' => '2026-09-22'],
            'habit.pause' => ['paused_until' => null],
        ] as $type => $args) {
            $this->send($type, ['habit_id' => $theirs] + $args)->assertJsonPath('results.0.error.code', 'not_found');
        }

        $row = $this->row($theirs);
        $this->assertSame('Stretch', $row->title);
        $this->assertNull($row->archived_at);
        $this->assertSame(0, HabitCheckin::query()->where('habit_id', $theirs)->count());
    }
}
