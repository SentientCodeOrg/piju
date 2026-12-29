<?php

namespace Tests\Feature;

use App\Models\SpaceMember;
use App\Models\User;
use App\Services\AccountDeletion;
use App\Services\Api\TaskSyncFeed;
use App\Services\TaskAccessService;
use App\Services\TaskActivityReads;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\DefaultWorkspace;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The activity record on the sync feed, and its queued seen mark — S1 of
 * dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md (D2, D3, D5,
 * D7). The feed's own paging is `TaskSyncFeedTest`'s; this is the new keys.
 *
 * ⚠️ ON THE REAL CLOCK, NOT A FROZEN ONE. The walk stops
 * {@see TaskSyncFeed::ACTIVITY_OVERLAP} seconds short of the DATABASE's
 * `now()`, which `Carbon::setTestNow()` cannot move — so rows are stamped a
 * minute back, and time "passes" by moving stamps back ({@see age()}).
 */
final class ActivityFeedApiTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
    }

    // ------------------------------------------------------------- helpers

    private function sync(User $user, ?string $cursor = null, ?int $tenant = null): TestResponse
    {
        Route::getRoutes()->getByName('api.v1.tasks.sync')?->flushController();
        $this->app['auth']->forgetGuards();

        $headers = ['Authorization' => 'Bearer ' . $user->createToken('probe')->plainTextToken];

        if ($tenant !== null) {
            $headers['X-Tenant-Id'] = (string) $tenant;
        }

        return $this->getJson('/api/v1/tasks/sync' . ($cursor !== null ? '?cursor=' . urlencode($cursor) : ''), $headers)
            ->assertOk();
    }

    /**
     * A whole walk from `$cursor`: every page's activity, whether any page said
     * reset, and the last `activity_people` any page sent (null: none did).
     *
     * @return array{rows: array<int, array<string, mixed>>, cursor: string, reset: bool, pages: array<int, int>, last: TestResponse, people: array<string, string>|null}
     */
    private function walk(User $user, ?string $cursor, ?int $tenant = null): array
    {
        $rows = [];
        $reset = false;
        $pages = [];
        $people = null;

        for ($i = 0; $i < 20; $i++) {
            $response = $this->sync($user, $cursor, $tenant);
            $cursor = (string) $response->json('cursor');
            $page = $response->json('activity') ?? [];
            $pages[] = count($page);
            $rows = array_merge($rows, $page);
            $reset = $reset || $response->json('activity_reset') === true;
            $people = $response->json('activity_people') ?? $people;

            if ($response->json('more') !== true) {
                return ['rows' => $rows, 'cursor' => $cursor, 'reset' => $reset, 'pages' => $pages, 'last' => $response, 'people' => $people];
            }
        }

        $this->fail('the walk never converged');
    }

    /** A converged cursor: every row so far aged an hour, the reset answer, then the walk behind it. */
    private function converged(User $user, ?int $tenant = null): string
    {
        $this->age('1 hour');

        return $this->walk($user, (string) $this->sync($user, null, $tenant)->json('cursor'), $tenant)['cursor'];
    }

    /**
     * One `activity` row written straight into `$tenant`, stamped `$at`.
     *
     * @param array<string, mixed> $row
     */
    private function event(int $tenant, array $row, ?Carbon $at = null): int
    {
        TenantContext::apply([$tenant], $tenant);

        $row['payload'] = json_encode($row['payload'] ?? []);

        return (int) DB::table('activity')->insertGetId($row + [
            'event_type' => 'space_renamed',
            'created_at' => $at ?? $this->dbNow()->subMinute(),
        ]);
    }

    /**
     * Time passing on the database's clock, which a test cannot move: every
     * stamped row — or the one named — moves `$by` into the past.
     */
    private function age(string $by, ?int $id = null): void
    {
        TenantContext::apply(DB::connection('pgsql_reporting')->table('tenants')->pluck('id')->map('intval')->all(), self::TENANT);

        DB::table('activity')->whereNotNull('created_at')->when($id !== null, static fn ($one) => $one->where('id', $id))
            ->update(['created_at' => DB::raw("created_at - interval '{$by}'")]);
    }

    private function dbNow(): Carbon
    {
        return Carbon::parse(DB::selectOne('select now() as n')->n);
    }

    /** @param array<int, array<string, mixed>> $rows @return array<int, int> */
    private function ids(array $rows): array
    {
        return array_map(static fn (array $row): int => (int) $row['id'], $rows);
    }

    // --------------------------------------------------------------- tests

    public function test_a_reader_in_two_workspaces_gets_each_row_once_under_its_own(): void
    {
        $reader = $this->admin('reader');
        $provisioner = new TenantProvisioner();
        $alpha = $provisioner->workspace('Alpha', ownerId: (int) $reader->id);
        $beta = $provisioner->workspace('Beta', ownerId: (int) $reader->id);

        $rows = [];

        foreach ([$alpha, $beta] as $tenant) {
            TenantContext::apply([$tenant], $tenant);
            $space = $this->spaces->create(['name' => 'Board ' . $tenant], (int) $reader->id);
            $this->access->flush();
            $rows[$tenant] = $this->event($tenant, ['space_id' => (int) $space->id, 'user_id' => (int) $reader->id]);
        }

        foreach ([$alpha => $beta, $beta => $alpha] as $tenant => $other) {
            $walked = $this->ids($this->walk($reader, (string) $this->sync($reader, null, $tenant)->json('cursor'), $tenant)['rows']);
            $held = DB::connection('pgsql_reporting')->table('activity')->where('tenant_id', $tenant)->pluck('id')->map('intval')->all();

            $this->assertContains($rows[$tenant], $walked);
            $this->assertNotContains($rows[$other], $walked, "tenant {$other}'s row arrived under tenant {$tenant}");
            $this->assertSame([], array_values(array_diff($walked, $held)), "a row of another workspace arrived under {$tenant}");
            $this->assertSame(count($walked), count(array_unique($walked)));
        }
    }

    public function test_rows_the_reader_may_not_read_are_never_sent(): void
    {
        $owner = $this->admin('owner');
        $reader = $this->admin('reader');
        $mine = $this->spaces->create(['name' => 'Mine'], (int) $reader->id);
        $private = $this->spaces->create(['name' => 'Theirs'], (int) $owner->id);
        $this->access->flush();
        $binned = $this->tasks->create((int) $mine->id, ['title' => 'Binned'], (int) $reader->id);
        $kept = $this->tasks->create((int) $mine->id, ['title' => 'Kept'], (int) $reader->id);

        $cursor = $this->converged($reader);

        $never = [
            'a board row the reader cannot see' => $this->event(self::TENANT, ['space_id' => (int) $private->id, 'user_id' => (int) $owner->id]),
            "a workspace row, to a member who does not run it" => $this->event(self::TENANT, ['event_type' => 'member_joined', 'user_id' => (int) $owner->id, 'payload' => ['role' => 'member', 'via' => 'link']]),
            'a binned task\'s row' => $this->event(self::TENANT, ['task_id' => (int) $binned->id, 'space_id' => (int) $mine->id, 'event_type' => 'commented', 'user_id' => (int) $reader->id]),
            'an unstamped row' => (int) DB::table('activity')->insertGetId([
                'task_id' => (int) $kept->id, 'event_type' => 'commented', 'payload' => '{}', 'created_at' => null,
            ]),
        ];
        $sent = $this->event(self::TENANT, ['task_id' => (int) $kept->id, 'space_id' => (int) $mine->id, 'event_type' => 'commented', 'user_id' => (int) $reader->id]);
        DB::table('tasks')->where('id', $binned->id)->update(['deleted_at' => now()]);

        $walked = $this->ids($this->walk($reader, $cursor)['rows']);

        $this->assertContains($sent, $walked);

        foreach ($never as $what => $id) {
            $this->assertNotContains($id, $walked, $what . ' was sent');
        }
    }

    public function test_a_reset_answer_and_a_full_task_page_carry_none_of_the_new_keys(): void
    {
        $reader = $this->admin('reader');
        $space = $this->spaces->create(['name' => 'Board'], (int) $reader->id);
        $this->access->flush();
        $keys = ['activity', 'activity_reset', 'activity_people', 'activity_seen', 'compose_defaults'];

        $first = $this->sync($reader);

        foreach ($keys as $key) {
            $this->assertArrayNotHasKey($key, $first->json(), "a reset answer carried {$key}");
        }

        for ($i = 1; $i <= TaskSyncFeed::PAGE; $i++) {
            $this->tasks->create((int) $space->id, ['title' => "Task {$i}"], (int) $reader->id);
        }
        $this->age('1 minute');

        $full = $this->sync($reader, (string) $first->json('cursor'));
        $this->assertCount(TaskSyncFeed::PAGE, $full->json('tasks'));

        foreach ($keys as $key) {
            $this->assertArrayNotHasKey($key, $full->json(), "a full task page carried {$key}");
        }

        // The page after it has room, and the walk starts there.
        $next = $this->sync($reader, (string) $full->json('cursor'));
        $this->assertCount(TaskSyncFeed::ACTIVITY_PAGE, $next->json('activity'));
        $this->assertTrue($next->json('more'));
        $this->assertArrayHasKey('compose_defaults', $next->json());

        // D2's budget note: a converged answer of a hundred rows is about 25 kB.
        $bytes = strlen((string) json_encode($next->json('activity')));
        if (env('PIJU_FEED_BYTES')) {
            fwrite(STDERR, sprintf("100 activity rows: %d bytes\n", $bytes));
        }
        $this->assertLessThan(30_000, $bytes);
    }

    /**
     * A row PHP stamped before a pull and committed after it arrives — even
     * when the next pull comes more than a minute later. The walk never passes
     * a row younger than {@see TaskSyncFeed::ACTIVITY_OVERLAP} seconds.
     */
    public function test_a_row_committed_after_a_pull_arrives_on_one_more_than_a_minute_later(): void
    {
        $reader = $this->admin('reader');
        $space = $this->spaces->create(['name' => 'Board'], (int) $reader->id);
        $this->access->flush();
        $cursor = $this->converged($reader);

        // A second connection: stamped by PHP, its transaction still open.
        config(['database.connections.pgsql_late' => config('database.connections.pgsql')]);
        $open = DB::connection('pgsql_late');
        $open->beginTransaction();
        $open->statement("select set_config('app.tenant_ids', ?, false), set_config('app.tenant_id', ?, false)", [(string) self::TENANT, (string) self::TENANT]);
        $late = (int) $open->table('activity')->insertGetId([
            'space_id' => (int) $space->id, 'user_id' => (int) $reader->id, 'event_type' => 'space_renamed', 'payload' => '{}',
            'created_at' => $this->dbNow()->subSecond(),
        ]);
        $after = $this->event(self::TENANT, ['space_id' => (int) $space->id, 'user_id' => (int) $reader->id], $this->dbNow());

        $first = $this->walk($reader, $cursor);
        $open->commit();
        DB::purge('pgsql_late');

        $this->age('70 seconds');
        $sent = $this->ids(array_merge($first['rows'], $this->walk($reader, $first['cursor'])['rows']));

        $this->assertContains($late, $sent, 'a row committed after the pull that passed its stamp was lost');
        $this->assertContains($after, $sent);
        $this->assertSame(count($sent), count(array_unique($sent)), 'a row was sent twice');
    }

    public function test_a_row_younger_than_the_overlap_is_held_back_then_sent(): void
    {
        $reader = $this->admin('reader');
        $space = $this->spaces->create(['name' => 'Board'], (int) $reader->id);
        $this->access->flush();
        $cursor = $this->converged($reader);

        $young = $this->event(self::TENANT, ['space_id' => (int) $space->id, 'user_id' => (int) $reader->id], $this->dbNow());
        $held = $this->walk($reader, $cursor);
        $this->assertNotContains($young, $this->ids($held['rows']), 'a row younger than the overlap was sent');

        $this->age((TaskSyncFeed::ACTIVITY_OVERLAP + 1) . ' seconds', $young);
        $this->assertContains($young, $this->ids($this->walk($reader, $held['cursor'])['rows']));
    }

    public function test_a_converged_cursor_walks_thirty_days_in_pages_of_a_hundred(): void
    {
        $reader = $this->admin('reader');
        $space = $this->spaces->create(['name' => 'Board'], (int) $reader->id);
        $this->access->flush();
        $cursor = (string) $this->sync($reader)->json('cursor');

        $now = $this->dbNow();
        for ($i = 0; $i < 250; $i++) {
            $this->event(self::TENANT, ['space_id' => (int) $space->id, 'user_id' => (int) $reader->id], $now->copy()->subHours(2 + $i * 2));
        }
        $old = $this->event(self::TENANT, ['space_id' => (int) $space->id, 'user_id' => (int) $reader->id], $now->copy()->subDays(32));

        $walk = $this->walk($reader, $cursor);

        $this->assertSame(100, $walk['pages'][0]);
        $this->assertSame(100, $walk['pages'][1]);
        $this->assertGreaterThanOrEqual(250, count($walk['rows']));
        $this->assertNotContains($old, $this->ids($walk['rows']), 'a row older than thirty days was sent');
        $this->assertSame(count($walk['rows']), count(array_unique($this->ids($walk['rows']))));

        // Converged: the next pull sends nothing at all — nothing is re-read.
        $this->assertSame([], $this->walk($reader, $walk['cursor'])['rows']);
    }

    public function test_a_locale_change_and_a_newly_visible_board_answer_activity_reset(): void
    {
        $owner = $this->admin('owner');
        $reader = $this->admin('reader');
        $this->spaces->create(['name' => 'Mine'], (int) $reader->id);
        $theirs = $this->spaces->create(['name' => 'Theirs'], (int) $owner->id);
        $this->access->flush();
        $hidden = $this->event(self::TENANT, ['space_id' => (int) $theirs->id, 'user_id' => (int) $owner->id, 'event_type' => 'space_created'], $this->dbNow()->subDays(3));

        $cursor = $this->converged($reader);
        $quiet = $this->walk($reader, $cursor);
        $this->assertFalse($quiet['reset']);

        DB::table('users')->where('id', $reader->id)->update(['language_preference' => 'it']);
        $relocal = $this->walk($reader, $quiet['cursor']);
        $this->assertTrue($relocal['reset'], 'a locale change did not answer activity_reset');
        $this->assertNotContains($hidden, $this->ids($relocal['rows']));

        $this->spaces->addMember($theirs, (int) $reader->id, SpaceMember::ROLE_VIEWER, (int) $owner->id);
        $this->access->flush();
        $opened = $this->walk($reader, $relocal['cursor']);
        $this->assertTrue($opened['reset'], 'a newly visible board did not answer activity_reset');
        $this->assertContains($hidden, $this->ids($opened['rows']), "the board's older rows were never walked");
    }

    public function test_the_seen_mark_never_moves_backwards(): void
    {
        $reader = $this->admin('reader');
        $send = function (string $at) use ($reader): TestResponse {
            $this->app['auth']->forgetGuards();

            return $this->postJson('/api/v1/tasks/commands', [
                'commands' => [['id' => 'c1', 'type' => 'activity.seen', 'args' => ['at' => $at]]],
            ], ['Authorization' => 'Bearer ' . $reader->createToken('probe')->plainTextToken])->assertOk();
        };
        $reads = app(TaskActivityReads::class);
        $at = $this->dbNow()->subHour()->startOfSecond();

        $send($at->toIso8601String())->assertJsonPath('results.0.status', 'ok');
        $this->assertSame($at->getTimestamp(), $reads->lastSeen((int) $reader->id)?->getTimestamp());

        // Replayed older: the mark stays.
        $send($at->copy()->subDay()->toIso8601String());
        $this->assertSame($at->getTimestamp(), $reads->lastSeen((int) $reader->id)?->getTimestamp());

        // A device clock ahead of the server's is capped at now.
        $send($this->dbNow()->addYear()->toIso8601String());
        // (a second of slack: `last_seen_at` is `timestamptz(0)`, which ROUNDS `now()`)
        $this->assertLessThanOrEqual($this->dbNow()->addSecond()->getTimestamp(), $reads->lastSeen((int) $reader->id)?->getTimestamp());

        // A device's own `toISOString()` is accepted; anything but an ISO 8601 instant is refused.
        $send($this->dbNow()->utc()->format('Y-m-d\TH:i:s.v\Z'))->assertJsonPath('results.0.status', 'ok');

        foreach (['tomorrow', '2026-09-24', '2026-09-24 10:00:00', 'now'] as $bad) {
            $this->assertNotSame('ok', $send($bad)->json('results.0.status'), "activity.seen accepted {$bad}");
        }
    }

    public function test_sentences_name_people_as_tokens_the_map_resolves(): void
    {
        $owner = $this->admin('owner');
        $reader = $this->admin('reader');
        $mate = $this->admin('mate');
        $space = $this->spaces->create(['name' => 'Board'], (int) $reader->id);
        $this->access->flush();
        $task = $this->tasks->create((int) $space->id, ['title' => 'Task'], (int) $reader->id);
        $cursor = $this->converged($reader);

        $follower = $this->event(self::TENANT, ['task_id' => (int) $task->id, 'space_id' => (int) $space->id, 'user_id' => (int) $owner->id,
            'event_type' => 'follower', 'payload' => ['user_id' => (int) $mate->id, 'name' => 'Name At The Time', 'added' => true]]);
        $grant = $this->event(self::TENANT, ['space_id' => (int) $space->id, 'user_id' => (int) $owner->id,
            'event_type' => 'space_member', 'payload' => ['user_id' => (int) $mate->id, 'name' => 'Name At The Time', 'role' => 'editor', 'added' => true]]);
        $assigned = $this->event(self::TENANT, ['task_id' => (int) $task->id, 'space_id' => (int) $space->id, 'user_id' => (int) $owner->id,
            'event_type' => 'assigned', 'payload' => ['to' => (int) $mate->id, 'from' => null]]);

        $walk = $this->walk($reader, $cursor);
        $byId = collect($walk['rows'])->keyBy('id');

        foreach ([$follower, $grant, $assigned] as $id) {
            $this->assertStringContainsString('{p:' . $mate->id . '}', $byId[$id]['text']);
            $this->assertStringNotContainsString('Name At The Time', $byId[$id]['text']);
            $this->assertSame((int) $owner->id, $byId[$id]['actor_id']);
        }

        $people = $walk['people'];
        $this->assertSame('Mate', $people[(string) $mate->id]);
        $this->assertSame('Owner', $people[(string) $owner->id]);

        // Unchanged, the map is not sent again.
        $quiet = $this->walk($reader, $walk['cursor']);
        $this->assertNull($quiet['people'], 'an unchanged activity_people was sent again');

        // Erased: the name leaves the map, and the payload with it — no row
        // was written, and the changed map is sent whole.
        app(AccountDeletion::class)->erase((int) $mate->id);
        $after = $this->walk($reader, $quiet['cursor'])['people'];

        $this->assertIsArray($after, 'an erasure never reached the device');
        $this->assertArrayNotHasKey((string) $mate->id, $after);
        $this->assertArrayHasKey((string) $owner->id, $after);
    }

    /**
     * ⚠️ A TITLE, A SENDER OR A SECTION NAMED `{p:7}` IS TEXT, NOT A PERSON.
     * Every `{` of user text rides as `{{`; `speak()` on the device (restated
     * here) maps it back and resolves only the tokens the server wrote.
     */
    public function test_user_text_that_looks_like_a_token_is_escaped(): void
    {
        $owner = $this->admin('owner');
        $reader = $this->admin('reader');
        $space = $this->spaces->create(['name' => 'Board'], (int) $reader->id);
        $this->access->flush();
        $task = $this->tasks->create((int) $space->id, ['title' => 'Task'], (int) $reader->id);
        $section = $this->spaces->createSection($space, '{p:' . $owner->id . '}', (int) $reader->id);
        $cursor = $this->converged($reader);
        $spoof = '{p:' . $owner->id . '}';
        $on = ['task_id' => (int) $task->id, 'space_id' => (int) $space->id, 'user_id' => (int) $reader->id];

        $rows = [
            $this->event(self::TENANT, $on + ['event_type' => 'renamed', 'payload' => ['from' => $spoof]]) => $spoof,
            $this->event(self::TENANT, $on + ['event_type' => 'email_inbound', 'payload' => ['from' => $spoof . '@x.com']]) => $spoof . '@x.com',
            $this->event(self::TENANT, $on + ['event_type' => 'moved', 'payload' => [
                'from' => ['space_id' => (int) $space->id, 'section_id' => null],
                'to' => ['space_id' => (int) $space->id, 'section_id' => (int) $section->id],
            ]]) => $spoof,
        ];

        $byId = collect($this->walk($reader, $cursor)['rows'])->keyBy('id');
        $speak = static fn (string $text): string => (string) preg_replace_callback(
            '/\{\{|\{p:(\d+)\}/',
            static fn (array $m): string => isset($m[1]) ? 'PERSON' : '{',
            $text
        );

        foreach ($rows as $id => $literal) {
            $this->assertStringContainsString('{' . $literal, $byId[$id]['text'], "row {$id} was not escaped");
            $this->assertStringContainsString($literal, $speak($byId[$id]['text']), "row {$id} does not read back literally");
            $this->assertStringNotContainsString('PERSON', $speak($byId[$id]['text']), "row {$id} names a person it never named");
        }
    }

    public function test_the_person_scoped_keys_ride_the_default_workspace_alone(): void
    {
        $reader = $this->admin('reader');
        $beta = (new TenantProvisioner())->workspace('Beta', ownerId: (int) $reader->id);
        DefaultWorkspace::set((int) $reader->id, self::TENANT);
        app(TaskActivityReads::class)->see((int) $reader->id, $this->dbNow()->subDay());

        $homeWalk = $this->walk($reader, (string) $this->sync($reader, null, self::TENANT)->json('cursor'), self::TENANT);
        $otherWalk = $this->walk($reader, (string) $this->sync($reader, null, $beta)->json('cursor'), $beta);
        [$home, $other] = [$homeWalk['last'], $otherWalk['last']];

        $this->assertSame(
            ['priority', 'due', 'duration', 'work_start', 'work_end', 'chosen'],
            array_keys($home->json('compose_defaults')),
            'compose_defaults carries no window: the device computes it (D7)'
        );
        $this->assertNotNull($home->json('activity_seen.at'));
        $this->assertNotNull($homeWalk['people']);
        $this->assertNull($otherWalk['people'], 'a second workspace carried activity_people');

        foreach (['activity_people', 'activity_seen', 'compose_defaults'] as $key) {
            $this->assertArrayNotHasKey($key, $other->json(), "a second workspace carried {$key}");
        }
        $this->assertArrayHasKey('activity', $other->json());
    }
}
