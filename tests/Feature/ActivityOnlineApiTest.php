<?php

namespace Tests\Feature;

use App\Models\Activity;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\TaskAccessService;
use App\Services\TaskActivityReads;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * `GET /api/v1/activity` — S2 of
 * dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md, the
 * desktop's own read of the record beyond the device's own 30 days.
 *
 * ⚠️ UNLIKE THE SYNC FEED, ONE CALL SPANS EVERY WORKSPACE — the web page's own
 * `readable()`, with no `tenant_id` filter: {@see \App\Services\TaskActivityFeed::readableSince()}
 * is the feed's private `activity()` query minus the one clause that exists
 * only because the feed answers once per tenant.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/ActivityOnlineApiTest.php
 */
final class ActivityOnlineApiTest extends TestCase
{
    use BuildsTaskSchema, CallsTheApi;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
    }

    // ------------------------------------------------------------- helpers

    /** @param array<string, string> $extra */
    private function bearer(User $user, array $extra = []): array
    {
        $this->app['auth']->forgetGuards();

        return array_merge(['Authorization' => 'Bearer ' . $user->createToken('probe')->plainTextToken], $extra);
    }

    private function online(User $user, int $days = 90, ?string $cursor = null, ?int $spaceId = null): TestResponse
    {
        $this->flushApiRoute('api.v1.activity');
        $query = 'days=' . $days . ($cursor === null ? '' : '&cursor=' . urlencode($cursor));
        $query .= $spaceId === null ? '' : '&space=' . $spaceId;

        return $this->getJson('/api/v1/activity?' . $query, $this->bearer($user));
    }

    /** @param array<string, mixed> $row */
    private function event(int $tenant, array $row, ?Carbon $at = null): int
    {
        TenantContext::apply([$tenant], $tenant);

        $row['payload'] = json_encode($row['payload'] ?? []);

        return (int) DB::table('activity')->insertGetId($row + [
            'event_type' => 'space_renamed',
            'created_at' => $at ?? Carbon::now()->subMinute(),
        ]);
    }

    /** @param array<int, array<string, mixed>> $rows @return array<int, int> */
    private function ids(array $rows): array
    {
        return array_map(static fn (array $row): int => (int) $row['id'], $rows);
    }

    // --------------------------------------------------------------- tests

    public function test_a_guest_is_refused(): void
    {
        $this->getJson('/api/v1/activity')->assertUnauthorized();
    }

    public function test_the_readers_own_readable_row_is_returned(): void
    {
        $reader = $this->admin('reader');
        $space = $this->spaces->create(['name' => 'Mine'], (int) $reader->id);
        $this->access->flush();

        $row = $this->event(self::TENANT, ['space_id' => (int) $space->id, 'user_id' => (int) $reader->id]);

        $this->assertContains($row, $this->ids($this->online($reader)->assertOk()->json('activity')));
    }

    public function test_space_filter_includes_linked_task_history_but_cannot_reveal_its_private_home(): void
    {
        $owner = $this->admin('owner');
        $reader = $this->admin('reader');
        $shared = $this->spaces->create(['name' => 'Shared'], (int) $reader->id);
        $other = $this->spaces->create(['name' => 'Other'], (int) $reader->id);
        $private = $this->spaces->create(['name' => 'Private'], (int) $owner->id);
        $task = Task::create(['space_id' => (int) $private->id, 'title' => 'Linked', 'created_by' => (int) $owner->id]);
        DB::table('space_links')->insert([
            'task_id' => (int) $task->id, 'space_id' => (int) $shared->id,
            'is_home' => false, 'is_listed' => true, 'linked_at' => now(), 'linked_by' => (int) $owner->id,
        ]);
        $this->access->flush();
        $old = Carbon::now()->subDays(60);
        $linked = $this->event(self::TENANT, [
            'task_id' => (int) $task->id, 'space_id' => (int) $private->id,
            'user_id' => (int) $owner->id, 'event_type' => Activity::TYPE_COMPLETED,
        ], $old);
        $boardRow = $this->event(self::TENANT, ['space_id' => (int) $shared->id, 'user_id' => (int) $reader->id], $old);
        $otherRow = $this->event(self::TENANT, ['space_id' => (int) $other->id, 'user_id' => (int) $reader->id], $old);

        foreach ([90, 365] as $days) {
            $ids = $this->ids($this->online($reader, $days, null, (int) $shared->id)->assertOk()->json('activity'));
            $this->assertContains($linked, $ids);
            $this->assertContains($boardRow, $ids);
            $this->assertNotContains($otherRow, $ids);
            $this->online($reader, $days, null, (int) $private->id)->assertOk()->assertJsonPath('activity', []);
            $this->online($reader, $days, null, 999999)->assertOk()->assertJsonPath('activity', []);
        }
    }

    public function test_only_a_tenant_admin_sees_a_workspace_row_with_no_task_and_no_board(): void
    {
        $tenantAdmin = $this->tenantAdmin('boss');
        $member = $this->admin('member');

        // No `task_id`, no `space_id` — the third ground {@see \App\Services\TaskActivityFeed::readable()}
        // states: readable only to whoever RUNS the workspace, never an
        // ordinary member of it.
        $workspaceRow = $this->event(self::TENANT, ['user_id' => (int) $tenantAdmin->id, 'event_type' => Activity::TYPE_MEMBER_JOINED]);

        $memberIds = $this->ids($this->online($member)->assertOk()->json('activity'));
        $this->assertNotContains($workspaceRow, $memberIds, 'a non-admin member was shown a workspace-level row');

        $adminIds = $this->ids($this->online($tenantAdmin)->assertOk()->json('activity'));
        $this->assertContains($workspaceRow, $adminIds, "the tenant admin's own workspace row was withheld");
    }

    public function test_a_soft_deleted_tasks_rows_stay_out(): void
    {
        $reader = $this->admin('reader');
        $space = $this->spaces->create(['name' => 'Board'], (int) $reader->id);
        $this->access->flush();

        $task = Task::create(['space_id' => (int) $space->id, 'title' => 'Gone', 'created_by' => (int) $reader->id]);
        $row = $this->event(self::TENANT, [
            'task_id' => (int) $task->id,
            'space_id' => (int) $space->id,
            'user_id' => (int) $reader->id,
        ]);

        $this->assertContains($row, $this->ids($this->online($reader)->assertOk()->json('activity')), 'the row was missing before the task was ever binned');

        $task->delete();

        $this->assertNotContains($row, $this->ids($this->online($reader)->assertOk()->json('activity')), "a soft-deleted task's rows reached the online endpoint");
    }

    public function test_a_task_title_with_a_token_pattern_comes_back_escaped(): void
    {
        $reader = $this->admin('reader');
        $space = $this->spaces->create(['name' => 'Board'], (int) $reader->id);
        $this->access->flush();

        $task = Task::create(['space_id' => (int) $space->id, 'title' => '{p:9}', 'created_by' => (int) $reader->id]);
        $this->event(self::TENANT, [
            'task_id' => (int) $task->id,
            'space_id' => (int) $space->id,
            'user_id' => (int) $reader->id,
            'event_type' => Activity::TYPE_DUPLICATED,
            'payload' => ['title' => '{p:9}'],
        ]);

        $rows = $this->online($reader)->assertOk()->json('activity');
        $row = collect($rows)->firstWhere('task_id', (int) $task->id);

        $this->assertNotNull($row, "the task's own row was not in the answer");
        // `{` doubled to `{{` — {@see \App\Services\TaskEventSentence::text()}'s
        // token-mode escape — so a title reading `{p:9}` cannot be mistaken by
        // the device for a person token it must resolve.
        $this->assertStringContainsString('{{p:9}', $row['text']);
    }

    /**
     * ⚠️ ONE PAST `ActivityController::ONLINE_LIMIT` (1000), BULK-INSERTED. A
     * loop of `event()` calls would insert one row per round trip; this
     * writes every row in one statement so the test stays fast while still
     * proving the real cutoff rather than a stand-in constant.
     */
    public function test_over_the_limit_answers_more_with_a_cursor_that_walks_every_row_once(): void
    {
        $reader = $this->admin('reader');
        $space = $this->spaces->create(['name' => 'Board'], (int) $reader->id);
        $this->access->flush();

        $total = 1001;
        $rows = [];

        for ($i = 0; $i < $total; $i++) {
            $rows[] = [
                'space_id' => (int) $space->id,
                'user_id' => (int) $reader->id,
                'event_type' => 'space_renamed',
                'payload' => json_encode([]),
                // Distinct, strictly ordered timestamps — the cursor's own key.
                'created_at' => Carbon::now()->subSeconds($total - $i),
            ];
        }

        DB::table('activity')->insert($rows);
        // Every row this board actually holds — `$total` plus whatever
        // `$this->spaces->create()` recorded of its own, so the split below is
        // checked against reality rather than an assumption about that count.
        $ids = DB::table('activity')->where('space_id', (int) $space->id)->pluck('id')->map(fn ($id) => (int) $id)->all();
        $this->assertGreaterThan(1000, count($ids), 'the fixture did not actually reach the limit');

        $other = $this->spaces->create(['name' => 'Outside filter'], (int) $reader->id);
        $this->event(self::TENANT, ['space_id' => (int) $other->id, 'user_id' => (int) $reader->id]);
        $this->access->flush();
        $first = $this->online($reader, 90, null, (int) $space->id)->assertOk();
        $this->assertTrue($first->json('more'), 'a page over the limit did not say so');
        $this->assertNotNull($first->json('next'));
        $this->assertCount(1000, $first->json('activity'));

        $second = $this->online($reader, 90, $first->json('next'), (int) $space->id)->assertOk();
        $this->assertFalse($second->json('more'));
        $this->assertNull($second->json('next'));
        $this->assertCount(count($ids) - 1000, $second->json('activity'));

        $walked = array_merge($this->ids($first->json('activity')), $this->ids($second->json('activity')));
        sort($ids);
        sort($walked);
        $this->assertSame($ids, $walked, 'paging with the cursor did not walk every row exactly once');
    }

    public function test_a_reader_in_two_workspaces_gets_both_rows_in_one_answer(): void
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
            $rows[] = $this->event($tenant, ['space_id' => (int) $space->id, 'user_id' => (int) $reader->id]);
        }

        // A single call, no `X-Tenant-Id` singling one workspace out — unlike
        // the sync feed, this is the whole record in one answer.
        $ids = $this->ids($this->online($reader)->assertOk()->json('activity'));

        foreach ($rows as $id) {
            $this->assertContains($id, $ids);
        }
    }

    public function test_a_board_the_reader_cannot_see_is_never_sent(): void
    {
        $owner = $this->admin('owner');
        $reader = $this->admin('reader');
        $this->spaces->create(['name' => 'Mine'], (int) $reader->id);
        $private = $this->spaces->create(['name' => 'Theirs'], (int) $owner->id);
        $this->access->flush();

        $hidden = $this->event(self::TENANT, ['space_id' => (int) $private->id, 'user_id' => (int) $owner->id]);
        $seen = $this->event(self::TENANT, ['space_id' => (int) $private->id, 'user_id' => (int) $owner->id]);

        $readerIds = $this->ids($this->online($reader)->assertOk()->json('activity'));
        $this->assertNotContains($hidden, $readerIds, "a private board's row reached a reader who cannot see it");
        $this->assertNotContains($seen, $readerIds);

        $ownerIds = $this->ids($this->online($owner)->assertOk()->json('activity'));
        $this->assertContains($hidden, $ownerIds, "the board owner's own row was withheld");
    }

    public function test_the_people_map_rides_the_answer(): void
    {
        $owner = $this->admin('owner');
        $reader = $this->admin('reader');
        $mate = $this->admin('mate');
        $space = $this->spaces->create(['name' => 'Board'], (int) $reader->id);
        $this->access->flush();

        $this->event(self::TENANT, ['space_id' => (int) $space->id, 'user_id' => (int) $owner->id,
            'event_type' => 'space_member', 'payload' => ['user_id' => (int) $mate->id, 'name' => 'Whoever', 'role' => 'editor', 'added' => true]]);

        $answer = $this->online($reader)->assertOk();
        $people = $answer->json('activity_people');

        $this->assertSame('Mate', $people[(string) $mate->id] ?? null);
        $this->assertSame('Owner', $people[(string) $owner->id] ?? null);
    }

    public function test_it_never_moves_the_seen_mark(): void
    {
        $reader = $this->admin('reader');
        $space = $this->spaces->create(['name' => 'Board'], (int) $reader->id);
        $this->access->flush();
        $this->event(self::TENANT, ['space_id' => (int) $space->id, 'user_id' => (int) $reader->id]);

        $reads = app(TaskActivityReads::class);
        $this->assertNull($reads->lastSeen((int) $reader->id), 'the mark was already set before this test ran');

        $this->online($reader)->assertOk();

        $this->assertNull($reads->lastSeen((int) $reader->id), 'GET /api/v1/activity moved the reader\'s seen mark');
    }

    public function test_an_unrecognised_window_falls_back_to_the_pages_default(): void
    {
        $reader = $this->admin('reader');
        $space = $this->spaces->create(['name' => 'Board'], (int) $reader->id);
        $this->access->flush();
        // Forty days back: inside the 90-day window, outside the 30-day default
        // `ActivityController::days()` falls back to for anything it does not
        // recognise (the page's own WINDOWS list is `[7, 30, 90, 365]`).
        $old = $this->event(self::TENANT, ['space_id' => (int) $space->id, 'user_id' => (int) $reader->id], Carbon::now()->subDays(40));

        $this->assertNotContains($old, $this->ids($this->online($reader, 999)->assertOk()->json('activity')), 'an unrecognised ?days= was not clamped to the default');
        $this->assertContains($old, $this->ids($this->online($reader, 90)->assertOk()->json('activity')));
    }

    public function test_a_token_scoped_to_read_may_call_it_and_write_cannot_be_required(): void
    {
        $reader = $this->admin('reader');
        $this->app['auth']->forgetGuards();
        $this->flushApiRoute('api.v1.activity');

        $token = $reader->createToken('probe', [DeviceTokens::READ])->plainTextToken;
        $this->getJson('/api/v1/activity', ['Authorization' => 'Bearer ' . $token])->assertOk();
    }
}
