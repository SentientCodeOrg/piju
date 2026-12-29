<?php

namespace Tests\Feature;

use App\Exceptions\TaskAccessDenied;
use App\Models\Activity;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\User;
use App\Services\TaskRuleViolation;
use App\Services\TaskSpaceLinkService;
use App\Services\TaskSpaceService;
use App\Services\TaskTransferService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

final class TaskTransferTest extends TestCase
{
    private User $user;
    private int $personalTenantId;
    private int $companyA;
    private int $companyB;
    private Space $personalSpace;
    private Space $companySpaceA;
    private Space $companySpaceB;

    protected function setUp(): void
    {
        parent::setUp();

        $userId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'transfer_tester_' . bin2hex(random_bytes(4)),
            'email' => 'transfer.tester.' . bin2hex(random_bytes(4)) . '@example.test',
            'full_name' => 'Transfer Tester',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->user = User::findOrFail($userId);
        $provisioner = new TenantProvisioner();

        $this->personalTenantId = $provisioner->personalTenantFor($userId, 'Tester Personal');
        $this->companyA = $provisioner->workspace('Company Alpha', ownerId: $userId);
        $this->companyB = $provisioner->workspace('Company Beta', ownerId: $userId);

        // ⚠️ THE THIRD ARGUMENT IS LOAD-BEARING HERE, not housekeeping. The pin
        // trigger's exception asks `app.user_id` whether the workspace being
        // left is this person's OWN personal one; omitted, it reads 0, matches
        // nobody, and every transfer below is refused. See
        // {@see \App\Support\Tenancy\Rls::definePinFunction()}.
        TenantContext::apply(
            [$this->personalTenantId, $this->companyA, $this->companyB],
            $this->personalTenantId,
            $userId
        );

        $this->personalSpace = app(TaskSpaceService::class)->personalFor($userId);

        TenantContext::actIn($this->companyA);
        $this->companySpaceA = app(TaskSpaceService::class)->create(['name' => 'Alpha Board'], $userId);

        TenantContext::actIn($this->companyB);
        $this->companySpaceB = app(TaskSpaceService::class)->create(['name' => 'Beta Board'], $userId);

        TenantContext::actIn($this->personalTenantId);
    }

    public function test_transfers_task_and_children_in_place_from_personal_to_company(): void
    {
        TenantContext::actIn($this->personalTenantId);

        $task = Task::create([
            'space_id' => $this->personalSpace->id,
            'title' => 'Personal Task with Children',
            'created_by' => $this->user->id,
        ]);
        app(TaskSpaceLinkService::class)->createHome($task, (int) $this->user->id, null);

        // Add children across various tables
        $commentId = DB::table('comments')->insertGetId([
            'tenant_id' => $this->personalTenantId,
            'task_id' => $task->id,
            'user_id' => $this->user->id,
            'body' => 'A personal comment',
            'created_at' => now(),
        ]);

        DB::table('comment_reactions')->insert([
            'tenant_id' => $this->personalTenantId,
            'comment_id' => $commentId,
            'user_id' => $this->user->id,
            'emoji' => '👍',
            'created_at' => now(),
        ]);

        DB::table('attachments')->insert([
            'tenant_id' => $this->personalTenantId,
            'task_id' => $task->id,
            'uploaded_by' => $this->user->id,
            'filename' => 'spec.pdf',
            'original_name' => 'spec.pdf',
            'storage_path' => 'tasks/' . $task->id . '/spec.pdf',
            'size_bytes' => 1024,
            'mime_type' => 'application/pdf',
            'created_at' => now(),
        ]);

        $labelId = DB::table('labels')->insertGetId([
            'tenant_id' => $this->personalTenantId,
            'space_id' => $this->personalSpace->id,
            'name' => 'Personal Tag',
            'created_at' => now(),
        ]);

        DB::table('label_task')->insert([
            'tenant_id' => $this->personalTenantId,
            'task_id' => $task->id,
            'label_id' => $labelId,
            'created_at' => now(),
        ]);

        DB::table('followers')->insert([
            'tenant_id' => $this->personalTenantId,
            'task_id' => $task->id,
            'user_id' => $this->user->id,
            'created_at' => now(),
        ]);

        // Perform transfer
        app(TaskTransferService::class)->transfer($task, (int) $this->companySpaceA->id, null, (int) $this->user->id);

        // Verification: task moved in-place to Company Alpha
        $reloaded = DB::table('tasks')->where('id', $task->id)->first();
        $this->assertSame($this->companyA, (int) $reloaded->tenant_id);
        $this->assertSame((int) $this->companySpaceA->id, (int) $reloaded->space_id);

        // space_links is on Company Alpha
        $links = DB::table('space_links')->where('task_id', $task->id)->get();
        $this->assertCount(1, $links);
        $this->assertSame($this->companyA, (int) $links[0]->tenant_id);
        $this->assertSame((int) $this->companySpaceA->id, (int) $links[0]->space_id);
        $this->assertTrue((bool) $links[0]->is_home);

        // Children updated tenant_id
        $this->assertSame($this->companyA, (int) DB::table('comments')->where('id', $commentId)->value('tenant_id'));
        $this->assertSame($this->companyA, (int) DB::table('comment_reactions')->where('comment_id', $commentId)->value('tenant_id'));
        $this->assertSame($this->companyA, (int) DB::table('attachments')->where('task_id', $task->id)->value('tenant_id'));
        $this->assertSame($this->companyA, (int) DB::table('followers')->where('task_id', $task->id)->value('tenant_id'));

        // Personal label migrated to mine_label_task and removed from label_task
        $this->assertDatabaseMissing('label_task', ['task_id' => $task->id]);
        $this->assertDatabaseHas('mine_label_task', [
            'user_id' => $this->user->id,
            'task_id' => $task->id,
            'mine_label_id' => $labelId,
        ]);

        // Activity recorded on target space
        $activity = DB::table('activity')
            ->where('task_id', $task->id)
            ->where('event_type', Activity::TYPE_SPACE_LINK)
            ->where('tenant_id', $this->companyA)
            ->first();
        $this->assertNotNull($activity);
    }

    public function test_a_live_rooms_stored_copy_of_the_description_stays_behind_with_nobody(): void
    {
        TenantContext::actIn($this->personalTenantId);

        $parent = Task::create(['space_id' => $this->personalSpace->id, 'title' => 'Parent', 'description' => 'text', 'created_by' => $this->user->id]);
        $sub = Task::create(['space_id' => $this->personalSpace->id, 'parent_task_id' => $parent->id, 'title' => 'Sub', 'created_by' => $this->user->id]);
        app(TaskSpaceLinkService::class)->createHome($parent, (int) $this->user->id, null);
        app(TaskSpaceLinkService::class)->createHome($sub, (int) $this->user->id, null);

        foreach ([$parent, $sub] as $t) {
            DB::table('collab_docs')->insert(['tenant_id' => $this->personalTenantId, 'task_id' => $t->id, 'state' => "\x01", 'markdown_sha' => sha1('text'), 'schema' => 1, 'updated_at' => now()]);
        }

        app(TaskTransferService::class)->transfer($parent, (int) $this->companySpaceA->id, null, (int) $this->user->id);

        foreach ([$this->personalTenantId, $this->companyA] as $tenant) {
            TenantContext::actIn($tenant);
            $this->assertSame(0, DB::table('collab_docs')->whereIn('task_id', [$parent->id, $sub->id])->count(), "workspace {$tenant}");
        }
    }

    public function test_transfers_subtasks_together_with_parent(): void
    {
        TenantContext::actIn($this->personalTenantId);

        $parent = Task::create([
            'space_id' => $this->personalSpace->id,
            'title' => 'Parent Task',
            'created_by' => $this->user->id,
        ]);
        app(TaskSpaceLinkService::class)->createHome($parent, (int) $this->user->id, null);

        $subtask = Task::create([
            'space_id' => $this->personalSpace->id,
            'parent_task_id' => $parent->id,
            'title' => 'Subtask',
            'created_by' => $this->user->id,
        ]);
        app(TaskSpaceLinkService::class)->createHome($subtask, (int) $this->user->id, null);

        app(TaskTransferService::class)->transfer($parent, (int) $this->companySpaceA->id, null, (int) $this->user->id);

        // Both parent and subtask are now in Company Alpha
        $this->assertSame($this->companyA, (int) DB::table('tasks')->where('id', $parent->id)->value('tenant_id'));
        $this->assertSame($this->companyA, (int) DB::table('tasks')->where('id', $subtask->id)->value('tenant_id'));
        $this->assertSame((int) $this->companySpaceA->id, (int) DB::table('tasks')->where('id', $parent->id)->value('space_id'));
        $this->assertSame((int) $this->companySpaceA->id, (int) DB::table('tasks')->where('id', $subtask->id)->value('space_id'));

        $this->assertSame($this->companyA, (int) DB::table('space_links')->where('task_id', $parent->id)->value('tenant_id'));
        $this->assertSame($this->companyA, (int) DB::table('space_links')->where('task_id', $subtask->id)->value('tenant_id'));
    }

    public function test_refuses_transfer_when_blocked_by_external_dependency(): void
    {
        TenantContext::actIn($this->personalTenantId);

        $task1 = Task::create([
            'space_id' => $this->personalSpace->id,
            'title' => 'Moving Task',
            'created_by' => $this->user->id,
        ]);
        app(TaskSpaceLinkService::class)->createHome($task1, (int) $this->user->id, null);

        $task2 = Task::create([
            'space_id' => $this->personalSpace->id,
            'title' => 'Staying Task',
            'created_by' => $this->user->id,
        ]);
        app(TaskSpaceLinkService::class)->createHome($task2, (int) $this->user->id, null);

        // task2 blocks task1
        DB::table('dependencies')->insert([
            'tenant_id' => $this->personalTenantId,
            'blocker_task_id' => $task2->id,
            'blocked_task_id' => $task1->id,
            'created_at' => now(),
        ]);

        $this->expectException(TaskRuleViolation::class);
        $this->expectExceptionMessage(__('app.transfer_blocked_by_dependency', ['title' => 'Staying Task']));

        app(TaskTransferService::class)->transfer($task1, (int) $this->companySpaceA->id, null, (int) $this->user->id);
    }

    public function test_allows_transfer_when_dependency_is_internal_between_parent_and_subtask(): void
    {
        TenantContext::actIn($this->personalTenantId);

        $parent = Task::create([
            'space_id' => $this->personalSpace->id,
            'title' => 'Parent Task',
            'created_by' => $this->user->id,
        ]);
        app(TaskSpaceLinkService::class)->createHome($parent, (int) $this->user->id, null);

        $subtask = Task::create([
            'space_id' => $this->personalSpace->id,
            'parent_task_id' => $parent->id,
            'title' => 'Subtask Blocker',
            'created_by' => $this->user->id,
        ]);
        app(TaskSpaceLinkService::class)->createHome($subtask, (int) $this->user->id, null);

        // subtask blocks parent
        DB::table('dependencies')->insert([
            'tenant_id' => $this->personalTenantId,
            'blocker_task_id' => $subtask->id,
            'blocked_task_id' => $parent->id,
            'created_at' => now(),
        ]);

        app(TaskTransferService::class)->transfer($parent, (int) $this->companySpaceA->id, null, (int) $this->user->id);

        $this->assertSame($this->companyA, (int) DB::table('tasks')->where('id', $parent->id)->value('tenant_id'));
        $this->assertSame($this->companyA, (int) DB::table('dependencies')->where('blocker_task_id', $subtask->id)->value('tenant_id'));
    }

    public function test_adversarial_cannot_move_task_between_two_company_workspaces(): void
    {
        // Task created in Company Alpha
        TenantContext::actIn($this->companyA);

        $task = Task::create([
            'space_id' => $this->companySpaceA->id,
            'title' => 'Company Alpha Task',
            'created_by' => $this->user->id,
        ]);
        app(TaskSpaceLinkService::class)->createHome($task, (int) $this->user->id, null);

        // User is owner of Company Alpha and owner of Company Beta, but cross-company transfer is forbidden
        $this->expectException(TaskRuleViolation::class);
        $this->expectExceptionMessage(__('app.transfer_only_from_personal'));

        app(TaskTransferService::class)->transfer($task, (int) $this->companySpaceB->id, null, (int) $this->user->id);
    }

    public function test_adversarial_cannot_move_task_belonging_to_another_users_personal_workspace(): void
    {
        $otherUserId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'other_user_' . bin2hex(random_bytes(4)),
            'email' => 'other.' . bin2hex(random_bytes(4)) . '@example.test',
            'full_name' => 'Other User',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $provisioner = new TenantProvisioner();
        $otherPersonalTenant = $provisioner->personalTenantFor($otherUserId, 'Other Personal');

        TenantContext::apply([$otherPersonalTenant], $otherPersonalTenant);
        $otherSpace = app(TaskSpaceService::class)->personalFor($otherUserId);

        $task = Task::create([
            'space_id' => $otherSpace->id,
            'title' => 'Other Personal Task',
            'created_by' => $otherUserId,
        ]);
        app(TaskSpaceLinkService::class)->createHome($task, $otherUserId, null);

        // Now tester tries to transfer other user's task
        TenantContext::apply([$this->personalTenantId, $this->companyA], $this->companyA);

        $this->expectException(TaskRuleViolation::class);
        $this->expectExceptionMessage(__('app.transfer_only_from_personal'));

        app(TaskTransferService::class)->transfer($task, (int) $this->companySpaceA->id, null, (int) $this->user->id);
    }

    public function test_refuses_transfer_when_target_is_personal_workspace(): void
    {
        TenantContext::actIn($this->personalTenantId);

        $task = Task::create([
            'space_id' => $this->personalSpace->id,
            'title' => 'Task for Invalid Target',
            'created_by' => $this->user->id,
        ]);
        app(TaskSpaceLinkService::class)->createHome($task, (int) $this->user->id, null);

        $this->expectException(TaskRuleViolation::class);
        $this->expectExceptionMessage(__('app.transfer_target_not_personal'));

        app(TaskTransferService::class)->transfer($task, (int) $this->personalSpace->id, null, (int) $this->user->id);
    }

    public function test_transfer_is_idempotent_when_replayed(): void
    {
        TenantContext::actIn($this->personalTenantId);

        $task = Task::create([
            'space_id' => $this->personalSpace->id,
            'title' => 'Idempotent Task',
            'created_by' => $this->user->id,
        ]);
        app(TaskSpaceLinkService::class)->createHome($task, (int) $this->user->id, null);

        app(TaskTransferService::class)->transfer($task, (int) $this->companySpaceA->id, null, (int) $this->user->id);

        // Replaying transfer on already transferred task is a no-op
        app(TaskTransferService::class)->transfer($task, (int) $this->companySpaceA->id, null, (int) $this->user->id);

        $this->assertSame($this->companyA, (int) DB::table('tasks')->where('id', $task->id)->value('tenant_id'));
    }

    public function test_transfer_http_endpoint(): void
    {
        TenantContext::actIn($this->personalTenantId);

        $task = Task::create([
            'space_id' => $this->personalSpace->id,
            'title' => 'HTTP Transfer Task',
            'created_by' => $this->user->id,
        ]);
        app(TaskSpaceLinkService::class)->createHome($task, (int) $this->user->id, null);

        $this->actingAs($this->user)
            ->postJson("/items/{$task->id}/transfer", [
                'space_id' => $this->companySpaceA->id,
            ])
            ->assertOk();

        $this->assertSame($this->companyA, (int) DB::table('tasks')->where('id', $task->id)->value('tenant_id'));
    }

    public function test_space_options_offers_company_boards_as_transfer_destinations_for_a_personal_task(): void
    {
        TenantContext::actIn($this->personalTenantId);

        $task = Task::create([
            'space_id' => $this->personalSpace->id,
            'title' => 'Needs a company home',
            'created_by' => $this->user->id,
        ]);
        app(TaskSpaceLinkService::class)->createHome($task, (int) $this->user->id, null);

        $answer = $this->actingAs($this->user)
            ->getJson("/items/{$task->id}/spaces/options")
            ->assertOk()
            ->json();

        $this->assertTrue($answer['is_personal']);
        $this->assertSame([], $answer['spaces'], 'home is already linked — nothing left to link in the personal tenant');

        $ids = collect($answer['transfer_spaces'])->pluck('id')->all();
        $this->assertContains((int) $this->companySpaceA->id, $ids);
        $this->assertContains((int) $this->companySpaceB->id, $ids);
        $this->assertSame('Company Alpha', collect($answer['transfer_spaces'])->firstWhere('id', $this->companySpaceA->id)['workspace']);
    }

    public function test_transfers_soft_deleted_subtasks_and_preserves_space_links_upon_restore(): void
    {
        TenantContext::actIn($this->personalTenantId);

        $parent = Task::create([
            'space_id' => $this->personalSpace->id,
            'title' => 'Parent with Trashed Child',
            'created_by' => $this->user->id,
        ]);
        app(TaskSpaceLinkService::class)->createHome($parent, (int) $this->user->id, null);

        $child = Task::create([
            'space_id' => $this->personalSpace->id,
            'parent_task_id' => $parent->id,
            'title' => 'Soft-deleted Child',
            'created_by' => $this->user->id,
            'deleted_at' => now(),
            'deleted_by' => $this->user->id,
        ]);
        app(TaskSpaceLinkService::class)->createHome($child, (int) $this->user->id, null);

        // Transfer parent to companyA
        app(TaskTransferService::class)->transfer($parent, (int) $this->companySpaceA->id, null, (int) $this->user->id);

        // Subtask has tenant_id and space_id updated
        $childDb = DB::table('tasks')->where('id', $child->id)->first();
        $this->assertSame($this->companyA, (int) $childDb->tenant_id);
        $this->assertSame((int) $this->companySpaceA->id, (int) $childDb->space_id);

        // Space link was created for the soft-deleted child on the target board (SEC-01)
        $link = DB::table('space_links')
            ->where('task_id', $child->id)
            ->where('space_id', $this->companySpaceA->id)
            ->first();

        $this->assertNotNull($link, 'space_links must exist for soft-deleted descendant in target space');
        $this->assertTrue((bool) $link->is_home);

        // Restore child via TaskTrashService
        TenantContext::actIn($this->companyA);
        $restored = app(\App\Services\TaskTrashService::class)->restore((int) $child->id, (int) $this->user->id);
        $this->assertNull($restored->deleted_at);
        $this->assertSame((int) $this->companySpaceA->id, (int) $restored->space_id);
    }

    public function test_transfer_clears_non_member_assignee_and_prunes_non_member_followers(): void
    {
        TenantContext::actIn($this->personalTenantId);

        // Create an external user not in companyA
        $externalId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'external_user_' . bin2hex(random_bytes(4)),
            'email' => 'external.' . bin2hex(random_bytes(4)) . '@example.test',
            'full_name' => 'External User',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $task = Task::create([
            'space_id' => $this->personalSpace->id,
            'title' => 'Task with External Assignee and Followers',
            'created_by' => $this->user->id,
            'assigned_to' => $externalId,
        ]);
        app(TaskSpaceLinkService::class)->createHome($task, (int) $this->user->id, null);

        // Follower for external user (not in companyA)
        DB::table('followers')->insert([
            'tenant_id' => $this->personalTenantId,
            'task_id' => $task->id,
            'user_id' => $externalId,
            'created_at' => now(),
        ]);

        // Follower for this->user (is member of companyA)
        DB::table('followers')->insert([
            'tenant_id' => $this->personalTenantId,
            'task_id' => $task->id,
            'user_id' => $this->user->id,
            'created_at' => now(),
        ]);

        app(TaskTransferService::class)->transfer($task, (int) $this->companySpaceA->id, null, (int) $this->user->id);

        // External assignee is cleared (SEC-06)
        $this->assertNull(DB::table('tasks')->where('id', $task->id)->value('assigned_to'));

        // External follower was pruned
        $this->assertFalse(
            DB::table('followers')->where('task_id', $task->id)->where('user_id', $externalId)->exists()
        );

        // Member follower is preserved and updated to target tenant
        $memberFollower = DB::table('followers')
            ->where('task_id', $task->id)
            ->where('user_id', $this->user->id)
            ->first();
        $this->assertNotNull($memberFollower);
        $this->assertSame($this->companyA, (int) $memberFollower->tenant_id);
    }
}
