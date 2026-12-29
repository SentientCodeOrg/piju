<?php

namespace Tests\Feature;

use App\Contracts\HostClock;
use App\Models\HabitCheckin;
use App\Models\HabitRewardEntry;
use App\Models\User;
use App\Services\HabitService;
use Carbon\CarbonImmutable;
use DateTimeZone;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * What the phone and desktop habits lacked beside the web's: today's note on
 * the feed (`habit_notes`), and the diary and reward ledger online.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/HabitNotesAndDiaryApiTest.php
 */
final class HabitNotesAndDiaryApiTest extends TestCase
{
    use BuildsTaskSchema, CallsTheApi;

    private User $owner;

    private CarbonImmutable $now;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();
        $this->owner = $this->admin('owner');
        // "Today" is the reader's day through HostClock (faked here), never APP_TIMEZONE's.
        $this->now = CarbonImmutable::create(2026, 9, 23, 23, 30, 0, 'Europe/Rome');

        $test = $this;
        $this->app->bind(HostClock::class, fn (): HostClock => new class ($test) implements HostClock {
            public function __construct(private HabitNotesAndDiaryApiTest $test) {}

            public function timezoneFor(int $userId): DateTimeZone
            {
                return new DateTimeZone('Europe/Rome');
            }

            public function nowFor(int $userId): CarbonImmutable
            {
                return $this->test->now();
            }
        });
    }

    public function now(): CarbonImmutable
    {
        return $this->now;
    }

    /** @param array<string, mixed> $data */
    private function habit(array $data = [], ?User $for = null): int
    {
        return (int) app(HabitService::class)->create((int) ($for ?? $this->owner)->id, $data + [
            'title' => 'Stretch', 'starts_on' => '2026-07-01',
        ])->id;
    }

    /** @param array<string, mixed> $args */
    private function command(string $type, array $args): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->flushApiRoute('api.v1.tasks.commands');

        return $this->postJson('/api/v1/tasks/commands', ['commands' => [['id' => 'c1', 'type' => $type, 'args' => $args]]], $this->headers())
            ->assertOk()->assertJsonPath('results.0.status', 'ok');
    }

    private function read(string $path, string $route, ?User $as = null): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->flushApiRoute($route);
        $token = ($as ?? $this->owner)->createToken('probe')->plainTextToken;

        return $this->getJson($path, ['Authorization' => 'Bearer ' . $token]);
    }

    /** A pull as core's `pullPage()` makes it: `habit_notes=1`. */
    private function pull(?string $cursor = null, array $extra = []): TestResponse
    {
        $this->flushApiRoute('api.v1.tasks.sync');
        $this->app['auth']->forgetGuards();

        return $this->getJson('/api/v1/tasks/sync?habit_notes=1' . ($cursor !== null ? '&cursor=' . urlencode($cursor) : ''), $this->headers($extra));
    }

    private static function marks(string $cursor): array
    {
        return json_decode(base64_decode(strtr($cursor, '-_', '+/')), true)['m'] ?? [];
    }

    private function checkinOn(int $habit, string $day, ?string $note = null, ?User $for = null): void
    {
        HabitCheckin::query()->create([
            'habit_id' => $habit, 'user_id' => (int) ($for ?? $this->owner)->id, 'day' => $day,
            'amount' => 1, 'skipped' => false, 'note' => $note, 'created_at' => now(),
        ]);
    }

    public function test_todays_note_rides_an_incremental_pull_only_and_only_when_it_changes(): void
    {
        $habit = $this->habit();
        $this->command('habit.checkin', ['habit_id' => $habit, 'day' => '2026-09-23', 'amount' => 1]);
        $this->command('habit.note', ['habit_id' => $habit, 'day' => '2026-09-23', 'note' => '  Easy  ']);
        $this->checkinOn($habit, '2026-09-22', 'Yesterday');

        $first = $this->pull()->assertOk();
        $this->assertArrayNotHasKey('habit_notes', $first->json(), 'the first page carries no notes (its byte budget)');

        $second = $this->pull($first->json('cursor'))->assertOk();
        $this->assertSame(['day' => '2026-09-23', 'notes' => [(string) $habit => 'Easy']], $second->json('habit_notes'));

        $quiet = $this->pull($second->json('cursor'))->assertOk();
        $this->assertArrayNotHasKey('habit_notes', $quiet->json(), 'unchanged, so not sent');

        $this->command('habit.note', ['habit_id' => $habit, 'day' => '2026-09-23', 'note' => 'Hard']);
        $changed = $this->pull($quiet->json('cursor'))->assertOk();
        $this->assertSame('Hard', $changed->json('habit_notes.notes.' . $habit));

        $this->now = $this->now->addDay();
        $tomorrow = $this->pull($changed->json('cursor'))->assertOk();
        $this->assertSame('2026-09-24', $tomorrow->json('habit_notes.day'), "a new day re-sends the reader's own");
        $this->assertStringContainsString('"notes":{}', (string) $tomorrow->getContent(), 'an empty map is an object on the wire');
    }

    public function test_another_readers_notes_and_another_workspaces_answer_carry_none_of_mine(): void
    {
        $someone = $this->admin('someone');
        $theirs = $this->habit([], $someone);
        $this->checkinOn($theirs, '2026-09-23', 'Theirs', $someone);
        $mine = $this->habit();
        $this->checkinOn($mine, '2026-09-23', 'Mine');

        $second = $this->pull($this->pull()->json('cursor'))->assertOk();
        $this->assertSame([(string) $mine => 'Mine'], $second->json('habit_notes.notes'));

        $other = (new \App\Services\TenantProvisioner())->workspace('Elsewhere', ownerId: (int) $this->owner->id);
        $first = $this->pull(null, ['X-Tenant-Id' => (string) $other])->assertOk();
        $this->assertArrayNotHasKey('habit_notes', $this->pull($first->json('cursor'), ['X-Tenant-Id' => (string) $other])->assertOk()->json());
    }

    public function test_a_client_that_does_not_ask_gets_no_notes_and_carries_no_mark(): void
    {
        $habit = $this->habit();
        $this->checkinOn($habit, '2026-09-23', 'Easy');

        $first = $this->sync()->assertOk();
        $old = $this->sync($first->json('cursor'))->assertOk();
        $this->assertArrayNotHasKey('habit_notes', $old->json());
        $this->assertArrayNotHasKey('habit_notes', self::marks((string) $old->json('cursor')), 'an old build must not carry the mark');

        // The new build, inheriting that cursor, is told at once.
        $new = $this->pull($old->json('cursor'))->assertOk();
        $this->assertSame([(string) $habit => 'Easy'], $new->json('habit_notes.notes'));
        $this->assertArrayHasKey('habit_notes', self::marks((string) $new->json('cursor')));

        // And a pull that stops asking drops it again.
        $this->assertArrayNotHasKey('habit_notes', self::marks((string) $this->sync($new->json('cursor'))->json('cursor')));
    }

    public function test_the_diary_answers_a_window_of_days_paged_by_before(): void
    {
        $habit = $this->habit(['goal_kind' => 'count', 'goal_target' => 2]);
        $this->checkinOn($habit, '2026-09-23', 'Today');
        $this->checkinOn($habit, '2026-09-10');
        $this->checkinOn($habit, '2026-08-01', 'Long ago');
        $archived = $this->habit(['title' => 'Gone']);
        $this->checkinOn($archived, '2026-09-20', 'Hidden');
        app(HabitService::class)->archive(\App\Models\Habit::findOrFail($archived));

        $page = $this->read('/api/v1/habits/diary', 'api.v1.habits.diary')->assertOk();
        $this->assertSame([(string) $habit], array_map('strval', array_keys($page->json('diary'))));
        $this->assertSame(['2026-09-23', '2026-09-10'], array_column($page->json('diary.' . $habit), 'day'));
        $this->assertSame(['day' => '2026-09-23', 'note' => 'Today', 'kept' => false, 'skipped' => false, 'amount' => 1],
            array_diff_key($page->json('diary.' . $habit . '.0'), ['dayLabel' => 0]));
        $this->assertSame('', $page->json('diary.' . $habit . '.1.note'), 'a noteless day is listed, as the web lists it');
        $this->assertSame('2026-08-25', $page->json('before'));

        $older = $this->read('/api/v1/habits/diary?before=2026-08-25', 'api.v1.habits.diary')->assertOk();
        $this->assertSame(['Long ago'], array_column($older->json('diary.' . $habit), 'note'));
        $this->assertNull($older->json('before'), 'nothing older is left');

        $gap = $this->read('/api/v1/habits/diary?before=2026-09-05', 'api.v1.habits.diary')->assertOk();
        $this->assertSame('{}', json_encode($gap->getData()->diary), 'an empty window is still an object');
        $this->assertSame('2026-08-06', $gap->json('before'), 'and still points past itself');

        $this->read('/api/v1/habits/diary?before=yesterday', 'api.v1.habits.diary')->assertUnprocessable();
    }

    public function test_the_diary_and_the_ledger_are_the_readers_own(): void
    {
        $someone = $this->admin('someone');
        $theirs = $this->habit([], $someone);
        $this->checkinOn($theirs, '2026-09-22', 'Private', $someone);
        HabitRewardEntry::query()->create(['habit_id' => $theirs, 'user_id' => (int) $someone->id, 'day' => '2026-09-22',
            'kind' => HabitRewardEntry::KIND_CREDIT, 'amount' => 10, 'reason' => HabitRewardEntry::REASON_KEPT, 'created_at' => now()]);

        $this->assertSame([], $this->read('/api/v1/habits/diary', 'api.v1.habits.diary')->assertOk()->json('diary'));
        $this->assertSame([], $this->read('/api/v1/habits/ledger', 'api.v1.habits.ledger')->assertOk()->json('ledger'));

        $ledger = $this->read('/api/v1/habits/ledger', 'api.v1.habits.ledger', $someone)->assertOk();
        $this->assertSame([['habitId' => $theirs, 'habitTitle' => 'Stretch', 'day' => '2026-09-22', 'reason' => HabitRewardEntry::REASON_KEPT,
            'kind' => HabitRewardEntry::KIND_CREDIT, 'amount' => 10, 'signedAmount' => 10, 'label' => '€10']], $ledger->json('ledger'));
        $this->assertNotEmpty($ledger->json('quoteCatalogue'));
        $this->assertSame(['key', 'body'], array_keys($ledger->json('quoteCatalogue.0')));
        $this->assertSame('Private', $this->read('/api/v1/habits/diary', 'api.v1.habits.diary', $someone)->json('diary.' . $theirs . '.0.note'));
    }

    public function test_both_reads_need_a_token(): void
    {
        $this->getJson('/api/v1/habits/diary')->assertUnauthorized();
        $this->getJson('/api/v1/habits/ledger')->assertUnauthorized();
    }
}
