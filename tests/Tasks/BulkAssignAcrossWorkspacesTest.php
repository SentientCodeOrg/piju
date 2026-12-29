<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Space;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

/**
 * An answer about a person in one workspace is not an answer about them in
 * the next.
 *
 * ⚠️ `TenantContext::actIn()` MOVES THE ACTIVE WORKSPACE INSIDE ONE REQUEST —
 * a bulk apply does it once per task — and `TaskAccessService` memoises. Its
 * memo was keyed by person (and space) alone, so the list computed for an
 * outsider while acting in the workspace they DO belong to was reused for the
 * one they do not: a batch of [task in Alpha, task in Beta] assigned Beta's
 * task to somebody who is in Alpha only, followed it for them and told them
 * its title.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/BulkAssignAcrossWorkspacesTest.php
 */
final class BulkAssignAcrossWorkspacesTest extends TestCase
{
    private const ACTOR = 161;
    private const OUTSIDER = 162;

    private User $actor;
    private int $alpha;
    private int $beta;

    /** @var array<string, int> */
    private array $spaceIds = [];

    /** @var array<string, int> */
    private array $taskIds = [];

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => self::ACTOR, 'name' => 'In Both', 'email' => 'both@example.test', 'password' => 'x'],
            ['id' => self::OUTSIDER, 'name' => 'Alpha Only', 'email' => 'alpha-only@example.test', 'password' => 'x'],
        ]);

        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Org', ownerId: self::ACTOR);
        $this->beta = $provisioner->workspace('Beta Org', ownerId: self::ACTOR);
        $provisioner->addMember($this->alpha, self::OUTSIDER);
        $this->actor = User::find(self::ACTOR);

        // One board in each workspace that the workspace opens to everybody
        // in it, with one task on each.
        foreach (['alpha' => $this->alpha, 'beta' => $this->beta] as $where => $tenant) {
            TenantContext::apply([$tenant], $tenant);

            $space = (int) DB::table('spaces')->insertGetId([
                'name' => ucfirst($where) . ' board', 'visibility' => Space::VISIBILITY_MODULE,
                'owner_user_id' => self::ACTOR, 'created_by' => self::ACTOR,
                'created_at' => now(), 'updated_at' => now(),
            ]);
            $task = (int) DB::table('tasks')->insertGetId([
                'space_id' => $space, 'title' => ucfirst($where) . ' chore', 'created_by' => self::ACTOR,
                'created_at' => now(), 'updated_at' => now(),
            ]);
            DB::table('space_links')->insert([
                'task_id' => $task, 'space_id' => $space, 'rank' => 'a0001',
                'is_home' => true, 'is_listed' => true, 'linked_at' => now(), 'linked_by' => self::ACTOR,
            ]);

            $this->spaceIds[$where] = $space;
            $this->taskIds[$where] = $task;
        }

        // ⚠️ THE QUEUE IS HELD, AS IT IS IN PRODUCTION. Under the suite's `sync`
        // driver the first task's notification job runs inline, and
        // `ActsInTenants` flushes the access memo on its way through — which
        // hides exactly the reuse this file is about.
        Queue::fake();

        app(TaskAccessService::class)->flush();
    }

    public function test_a_batch_across_two_workspaces_does_not_assign_to_somebody_outside_the_second(): void
    {
        $response = $this->bulkAssign([$this->taskIds['alpha'], $this->taskIds['beta']]);

        $this->assertSame(1, $response['done'] ?? null, 'the Alpha task is assignable to an Alpha member.');
        $this->assertSame(1, $response['refused'] ?? null, 'the Beta task must be refused, not assigned.');

        $this->asActorEverywhere();

        $this->assertSame(
            self::OUTSIDER,
            (int) DB::table('tasks')->where('id', $this->taskIds['alpha'])->value('assigned_to')
        );
        $this->assertNull(
            DB::table('tasks')->where('id', $this->taskIds['beta'])->value('assigned_to'),
            "Beta's task was handed to somebody who is not in Beta."
        );
        $this->assertFalse(
            DB::table('followers')
                ->where('task_id', $this->taskIds['beta'])->where('user_id', self::OUTSIDER)->exists(),
            "an outsider was made a follower of Beta's task."
        );
        $this->assertFalse(
            DB::table('alerts')
                ->where('task_id', $this->taskIds['beta'])->where('user_id', self::OUTSIDER)->exists(),
            "an outsider was told about Beta's task."
        );
    }

    /** The control: the same refusal the batch must reach, with nothing before it to warm a cache. */
    public function test_the_second_workspaces_task_alone_is_refused(): void
    {
        $response = $this->bulkAssign([$this->taskIds['beta']]);

        $this->assertSame(1, $response['refused'] ?? null);

        $this->asActorEverywhere();

        $this->assertNull(DB::table('tasks')->where('id', $this->taskIds['beta'])->value('assigned_to'));
    }

    public function test_the_memo_does_not_carry_an_answer_across_a_change_of_workspace(): void
    {
        $this->asActorEverywhere();
        $access = app(TaskAccessService::class);
        $access->flush();

        // Asked while acting in Alpha, where the outsider is a member.
        $this->assertTrue($access->canView($this->spaceIds['alpha'], self::OUTSIDER));
        $access->visibleSpaceIds(self::OUTSIDER);

        TenantContext::actIn($this->beta);

        $this->assertSame([], $access->visibleSpaceIds(self::OUTSIDER), 'they are nobody in Beta.');
        $this->assertNull($access->roleIn($this->spaceIds['beta'], self::OUTSIDER));
        $this->assertFalse($access->canView($this->spaceIds['beta'], self::OUTSIDER));

        // And moving back is still a hit on the first answer, not a third
        // computation: the key is the workspace, not "whichever came last".
        TenantContext::actIn($this->alpha);

        DB::enableQueryLog();
        DB::flushQueryLog();
        $this->assertTrue($access->canView($this->spaceIds['alpha'], self::OUTSIDER));
        $this->assertContains($this->spaceIds['alpha'], $access->visibleSpaceIds(self::OUTSIDER));
        $queries = DB::getQueryLog();
        DB::disableQueryLog();

        $this->assertSame([], $queries, 'a repeated question in the same workspace must cost no query.');
    }

    /**
     * @param array<int, int> $taskIds
     * @return array<string, mixed>
     */
    private function bulkAssign(array $taskIds): array
    {
        return (array) $this->actingAs($this->actor)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->postJson('/items/bulk', [
                'task_ids' => $taskIds,
                'action' => 'assign',
                'assigned_to' => self::OUTSIDER,
            ])
            ->assertOk()
            ->json();
    }

    /** Read as the actor does — both workspaces — so an assertion is not answered by RLS instead. */
    private function asActorEverywhere(): void
    {
        TenantContext::apply([$this->alpha, $this->beta], $this->alpha, self::ACTOR);
    }
}
