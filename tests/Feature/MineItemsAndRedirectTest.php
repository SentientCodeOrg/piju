<?php

namespace Tests\Feature;

use App\Models\Space;
use App\Models\Task;
use App\Models\User;
use App\Services\TaskSpaceLinkService;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

final class MineItemsAndRedirectTest extends TestCase
{
    private User $user;
    private int $personalTenantId;
    private int $companyTenantId;
    private Space $personalSpace;
    private Space $companySpace;

    protected function setUp(): void
    {
        parent::setUp();

        $userId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'mine_tester_' . bin2hex(random_bytes(4)),
            'email' => 'mine.tester.' . bin2hex(random_bytes(4)) . '@example.test',
            'full_name' => 'Mine Tester',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->user = User::findOrFail($userId);
        $provisioner = new TenantProvisioner();

        $this->personalTenantId = $provisioner->personalTenantFor($userId, 'Mine Tester Personal');
        $this->companyTenantId = $provisioner->workspace('Mine Tester Company', ownerId: $userId);

        TenantContext::apply([$this->personalTenantId, $this->companyTenantId], $this->personalTenantId);

        $this->personalSpace = app(TaskSpaceService::class)->personalFor($userId);

        TenantContext::actIn($this->companyTenantId);
        $this->companySpace = app(TaskSpaceService::class)->create(['name' => 'Company Board'], $userId);

        TenantContext::actIn($this->personalTenantId);
    }

    public function test_personal_board_url_redirects_to_mine_preserving_query_string(): void
    {
        $response = $this->actingAs($this->user)
            ->get("/spaces/{$this->personalSpace->id}?view=calendar&filter=mine");

        $response->assertStatus(302);
        $location = (string) $response->headers->get('Location');
        $this->assertStringStartsWith('http://localhost:8000/mine?', $location);
        $this->assertStringContainsString('view=calendar', $location);
        $this->assertStringContainsString('filter=mine', $location);
    }

    public function test_personal_board_settings_redirects_to_mine_settings(): void
    {
        $this->actingAs($this->user)
            ->get("/spaces/{$this->personalSpace->id}/settings")
            ->assertStatus(302)
            ->assertRedirect('/mine/settings');
    }

    public function test_company_board_url_does_not_redirect(): void
    {
        $this->actingAs($this->user)
            ->get("/spaces/{$this->companySpace->id}")
            ->assertOk();
    }

    public function test_place_endpoint_writes_mine_links(): void
    {
        TenantContext::actIn($this->personalTenantId);

        // Personal section in personal tenant
        $secId = DB::table('sections')->insertGetId([
            'tenant_id' => $this->personalTenantId,
            'space_id' => $this->personalSpace->id,
            'name' => 'Today',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        TenantContext::actIn($this->companyTenantId);

        $task = Task::create([
            'space_id' => $this->companySpace->id,
            'title' => 'Company Task for My List',
            'created_by' => $this->user->id,
        ]);
        app(TaskSpaceLinkService::class)->createHome($task, (int) $this->user->id, null);

        $this->actingAs($this->user)
            ->postJson("/mine/items/{$task->id}/place", [
                'mine_section_id' => $secId,
                'target_rank' => 'a00001',
            ])
            ->assertOk()
            ->assertJson([
                'success' => true,
                'completed' => false,
            ]);

        $this->assertDatabaseHas('mine_links', [
            'user_id' => $this->user->id,
            'task_id' => $task->id,
            'mine_section_id' => $secId,
        ]);
    }

    /**
     * `determineRank()` renormalises a tied group before placing into it, but
     * the rewrite used to UPDATE `mine_links` alone: a row that was only on
     * the reader's personal board (`space_links`, no `mine_links` row yet)
     * got its new rank computed and then thrown away, so it kept its stale
     * tied rank while the placed task landed at the fresh one — scrambling
     * the section's read order.
     */
    public function test_place_renormalises_and_saves_space_link_only_rows(): void
    {
        TenantContext::actIn($this->personalTenantId);

        $secId = DB::table('sections')->insertGetId([
            'tenant_id' => $this->personalTenantId,
            'space_id' => $this->personalSpace->id,
            'name' => 'Tied',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $taskA = Task::create([
            'space_id' => $this->personalSpace->id,
            'title' => 'A',
            'created_by' => $this->user->id,
        ]);
        $taskB = Task::create([
            'space_id' => $this->personalSpace->id,
            'title' => 'B',
            'created_by' => $this->user->id,
        ]);
        $taskC = Task::create([
            'space_id' => $this->personalSpace->id,
            'title' => 'C',
            'created_by' => $this->user->id,
        ]);

        foreach ([$taskA, $taskB] as $task) {
            DB::table('space_links')->insert([
                'tenant_id' => $this->personalTenantId,
                'task_id' => $task->id,
                'space_id' => $this->personalSpace->id,
                'section_id' => $secId,
                'rank' => 'i',
                'is_home' => true,
                'is_listed' => true,
                'linked_at' => now(),
                'linked_by' => $this->user->id,
            ]);
        }

        // Neither A nor B has a mine_links row yet — both live only on the
        // personal board's space_links, tied at rank 'i'.
        $this->assertSame(0, DB::table('mine_links')->whereIn('task_id', [$taskA->id, $taskB->id])->count());

        $this->actingAs($this->user)
            ->postJson("/mine/items/{$taskC->id}/place", [
                'mine_section_id' => $secId,
                'after_id' => $taskA->id,
            ])
            ->assertOk();

        $ranks = DB::table('mine_links')
            ->where('user_id', $this->user->id)
            ->whereIn('task_id', [$taskA->id, $taskB->id, $taskC->id])
            ->pluck('rank', 'task_id');

        $this->assertCount(3, $ranks, 'The renormalised space-link rows must now exist in mine_links too.');
        $this->assertSame($secId, DB::table('mine_links')->where('task_id', $taskA->id)->value('mine_section_id'));
        $this->assertSame($secId, DB::table('mine_links')->where('task_id', $taskB->id)->value('mine_section_id'));

        $rankA = (string) $ranks[$taskA->id];
        $rankB = (string) $ranks[$taskB->id];
        $rankC = (string) $ranks[$taskC->id];

        $this->assertLessThan(0, strcmp($rankA, $rankC), 'A must still read before C.');
        $this->assertLessThan(0, strcmp($rankC, $rankB), 'C must read before B — this is what was scrambled.');
    }

    /**
     * A task the reader placed in section B, whose board link still says A,
     * is drawn in B — so a renumber of A must leave it there.
     */
    public function test_renumbering_a_section_leaves_a_task_placed_in_another_section_alone(): void
    {
        [$secA, $secB] = [$this->makeSection('A'), $this->makeSection('B')];
        [$a1, $a2, $moved, $dropped] = array_map(fn (string $t): Task => $this->makeTask($t), ['A1', 'A2', 'Moved', 'Dropped']);

        foreach ([$a1, $a2, $moved] as $task) {
            $this->linkToPersonal($task, $secA);
        }

        DB::table('mine_links')->insert([
            'user_id' => $this->user->id,
            'task_id' => $moved->id,
            'mine_section_id' => $secB,
            'rank' => 'm',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->actingAs($this->user)
            ->postJson("/mine/items/{$dropped->id}/place", ['mine_section_id' => $secA, 'after_id' => $a1->id])
            ->assertOk();

        $this->assertSame($secB, DB::table('mine_links')->where('task_id', $moved->id)->value('mine_section_id'));
        $this->assertSame('m', DB::table('mine_links')->where('task_id', $moved->id)->value('rank'));
    }

    /**
     * Sub-tasks and carried (unlisted) links are not top-level rows of the
     * section, so a renumber must not give them a mine_links row.
     */
    public function test_renumbering_a_section_skips_sub_tasks_and_unlisted_links(): void
    {
        $sec = $this->makeSection('Tied');
        [$a1, $a2, $dropped] = array_map(fn (string $t): Task => $this->makeTask($t), ['A1', 'A2', 'Dropped']);
        $child = $this->makeTask('Child', $a1->id);
        $carried = $this->makeTask('Carried');

        foreach ([$a1, $a2, $child] as $task) {
            $this->linkToPersonal($task, $sec);
        }
        $this->linkToPersonal($carried, $sec, listed: false);

        $this->actingAs($this->user)
            ->postJson("/mine/items/{$dropped->id}/place", ['mine_section_id' => $sec, 'after_id' => $a1->id])
            ->assertOk();

        $this->assertSame(3, DB::table('mine_links')->whereIn('task_id', [$a1->id, $a2->id, $dropped->id])->count());
        $this->assertSame(0, DB::table('mine_links')->whereIn('task_id', [$child->id, $carried->id])->count());
    }

    private function makeSection(string $name): int
    {
        TenantContext::actIn($this->personalTenantId);

        return (int) DB::table('sections')->insertGetId([
            'tenant_id' => $this->personalTenantId,
            'space_id' => $this->personalSpace->id,
            'name' => $name,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    private function makeTask(string $title, ?int $parentId = null): Task
    {
        return Task::create([
            'space_id' => $this->personalSpace->id,
            'title' => $title,
            'created_by' => $this->user->id,
            'parent_task_id' => $parentId,
        ]);
    }

    /** Tied at 'i', so any drop into the section renumbers it. */
    private function linkToPersonal(Task $task, int $sectionId, bool $listed = true): void
    {
        DB::table('space_links')->insert([
            'tenant_id' => $this->personalTenantId,
            'task_id' => $task->id,
            'space_id' => $this->personalSpace->id,
            'section_id' => $sectionId,
            'rank' => 'i',
            'is_home' => $listed,
            'is_listed' => $listed,
            'linked_at' => now(),
            'linked_by' => $this->user->id,
        ]);
    }

    public function test_labels_endpoint_syncs_mine_label_task(): void
    {
        TenantContext::actIn($this->personalTenantId);

        // Personal labels in personal tenant
        $label1 = DB::table('labels')->insertGetId([
            'tenant_id' => $this->personalTenantId,
            'space_id' => $this->personalSpace->id,
            'name' => 'Urgent',
            'created_at' => now(),
        ]);
        $label2 = DB::table('labels')->insertGetId([
            'tenant_id' => $this->personalTenantId,
            'space_id' => $this->personalSpace->id,
            'name' => 'Waiting',
            'created_at' => now(),
        ]);

        TenantContext::actIn($this->companyTenantId);

        $task = Task::create([
            'space_id' => $this->companySpace->id,
            'title' => 'Company Task for Labeling',
            'created_by' => $this->user->id,
        ]);
        app(TaskSpaceLinkService::class)->createHome($task, (int) $this->user->id, null);

        $this->actingAs($this->user)
            ->postJson("/mine/items/{$task->id}/labels", [
                'labels' => [$label1, $label2],
            ])
            ->assertOk()
            ->assertJson([
                'success' => true,
                'labels' => [$label1, $label2],
            ]);

        $this->assertDatabaseHas('mine_label_task', [
            'user_id' => $this->user->id,
            'task_id' => $task->id,
            'mine_label_id' => $label1,
        ]);
        $this->assertDatabaseHas('mine_label_task', [
            'user_id' => $this->user->id,
            'task_id' => $task->id,
            'mine_label_id' => $label2,
        ]);

        // SEC-03: personalLabelsFor queries mine_label_id without SQL error
        $map = app(\App\Services\Mine\MineVocabulary::class)->personalLabelsFor(
            (int) $this->user->id,
            [(int) $task->id]
        );
        $this->assertSame([$label1, $label2], $map[(int) $task->id]);
    }

    /**
     * ⚠️ THE CASE THE WHOLE PERSON-SCOPED LAYER EXISTS FOR, POSTED THE WAY THE
     * INTERFACE NOW POSTS IT. A colleague's task, on a board in a workspace
     * that is not the reader's, filed into one of the READER'S sections.
     * `space_links` could not hold that place — it is composite-FK'd to
     * `(task_id, tenant_id)` — so before `mine_links` the picker was drawn
     * read-only on rows like this one:
     * dev-docs/2026-09-13-pijuapp-one-my-tasks.md §6.2.
     *
     * ⚠️ AND THE BODY IS THE SECTION PICKER'S OWN, `{section_id, at: 'end'}`
     * — `useMineRowEdit.ts`'s `onMove`. Asserting the shape the UI sends, not
     * the widest shape the controller accepts.
     */
    public function test_a_colleagues_task_from_another_workspace_is_filed_into_the_readers_own_section(): void
    {
        $colleague = $this->makeUser('colleague');

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => $this->companyTenantId,
            'user_id' => (int) $colleague->id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        TenantContext::actIn($this->companyTenantId);
        app(TaskSpaceService::class)->addMember(
            $this->companySpace,
            (int) $colleague->id,
            \App\Models\SpaceMember::ROLE_EDITOR,
            (int) $this->user->id
        );
        app(\App\Services\TaskAccessService::class)->flush();

        // The colleague's own task on the company board, put on the reader's
        // plate — the row My tasks draws from somebody else's workspace.
        $task = Task::create([
            'space_id' => $this->companySpace->id,
            'title' => 'Draft the appeal copy',
            'created_by' => (int) $colleague->id,
            'assigned_to' => (int) $this->user->id,
        ]);
        app(TaskSpaceLinkService::class)->createHome($task, (int) $colleague->id, null);

        $homeSectionBefore = DB::table('space_links')
            ->where('space_id', $this->companySpace->id)
            ->where('task_id', $task->id)
            ->value('section_id');

        TenantContext::actIn($this->personalTenantId);

        $sectionId = DB::table('sections')->insertGetId([
            'tenant_id' => $this->personalTenantId,
            'space_id' => $this->personalSpace->id,
            'name' => 'This week',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->actingAs($this->user)
            ->postJson("/mine/items/{$task->id}/place", ['section_id' => $sectionId, 'at' => 'end'])
            ->assertOk()
            ->assertJson(['success' => true, 'completed' => false]);

        $this->assertDatabaseHas('mine_links', [
            'user_id' => (int) $this->user->id,
            'task_id' => (int) $task->id,
            'mine_section_id' => $sectionId,
        ]);

        // ⚠️ AND THE COLLEAGUE'S BOARD DID NOT MOVE. A place on My tasks is
        // the reader's own arrangement; the task still sits where the company
        // board put it, which is what makes this safe to offer on every row.
        TenantContext::actIn($this->companyTenantId);
        $this->assertSame(
            $homeSectionBefore,
            DB::table('space_links')->where('space_id', $this->companySpace->id)->where('task_id', $task->id)->value('section_id')
        );
    }

    /**
     * ⚠️ A PERSONAL LABEL IS THE READER'S, AND NOBODY ELSE ON THE BOARD CAN
     * SEE IT — dev-docs/2026-09-13-pijuapp-my-tasks-belongs-to-the-person.md
     * §8. Two mechanisms, and this asserts both: `mine_label_task` is keyed on
     * `(user_id, task_id)`, and the LABEL itself is a row on the reader's own
     * personal board, in the reader's own tenant, which RLS keeps out of a
     * colleague's reach entirely.
     */
    public function test_a_personal_label_on_a_shared_task_is_invisible_to_another_member_of_that_board(): void
    {
        $colleague = $this->makeUser('nosy');
        $colleaguePersonalTenantId = (new TenantProvisioner())->personalTenantFor((int) $colleague->id, 'Nosy Personal');

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => $this->companyTenantId,
            'user_id' => (int) $colleague->id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        TenantContext::actIn($this->companyTenantId);
        app(TaskSpaceService::class)->addMember(
            $this->companySpace,
            (int) $colleague->id,
            \App\Models\SpaceMember::ROLE_EDITOR,
            (int) $this->user->id
        );
        app(\App\Services\TaskAccessService::class)->flush();

        $task = Task::create([
            'space_id' => $this->companySpace->id,
            'title' => 'Shared with a colleague',
            'created_by' => (int) $this->user->id,
        ]);
        app(TaskSpaceLinkService::class)->createHome($task, (int) $this->user->id, null);

        TenantContext::actIn($this->personalTenantId);

        $privateLabelId = (int) DB::table('labels')->insertGetId([
            'tenant_id' => $this->personalTenantId,
            'space_id' => $this->personalSpace->id,
            'name' => 'Do not tell anyone',
            'created_at' => now(),
        ]);

        $this->actingAs($this->user)
            ->postJson("/mine/items/{$task->id}/labels", ['mine_label_ids' => [$privateLabelId]])
            ->assertOk()
            ->assertJson(['success' => true, 'labels' => [$privateLabelId]]);

        $vocabulary = app(\App\Services\Mine\MineVocabulary::class);

        $this->assertSame(
            [$privateLabelId],
            $vocabulary->personalLabelsFor((int) $this->user->id, [(int) $task->id])[(int) $task->id]
        );

        // The colleague, on the same board, reading the same task.
        TenantContext::apply([$colleaguePersonalTenantId, $this->companyTenantId], $colleaguePersonalTenantId);
        app(\App\Services\TaskAccessService::class)->flush();

        $this->assertSame(
            [],
            $vocabulary->personalLabelsFor((int) $colleague->id, [(int) $task->id])[(int) $task->id],
            'a personal label leaked into another reader’s row.'
        );

        // Nor is it in their own vocabulary, so their menu cannot even offer it…
        $this->assertNotContains(
            $privateLabelId,
            $vocabulary->labelsFor((int) $colleague->id)->pluck('id')->map('intval')->all()
        );

        // …and naming the id by hand writes nothing: `syncLabels()` keeps only
        // the ids that are on the CALLER'S own personal board.
        $this->actingAs($colleague)
            ->postJson("/mine/items/{$task->id}/labels", ['mine_label_ids' => [$privateLabelId]])
            ->assertOk()
            ->assertJson(['success' => true, 'labels' => []]);

        $this->assertDatabaseMissing('mine_label_task', [
            'user_id' => (int) $colleague->id,
            'task_id' => (int) $task->id,
        ]);

        // The reader's own row survived the colleague's write untouched.
        $this->assertDatabaseHas('mine_label_task', [
            'user_id' => (int) $this->user->id,
            'task_id' => (int) $task->id,
            'mine_label_id' => $privateLabelId,
        ]);
    }

    private function makeUser(string $prefix): User
    {
        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => $prefix . '_' . bin2hex(random_bytes(4)),
            'email' => $prefix . '.' . bin2hex(random_bytes(4)) . '@example.test',
            'full_name' => ucfirst($prefix) . ' User',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    public function test_place_rolls_back_cleanly_when_completion_is_denied(): void
    {
        $provisioner = new \App\Services\TenantProvisioner();
        $viewerId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'viewer_user_' . bin2hex(random_bytes(4)),
            'email' => 'viewer.' . bin2hex(random_bytes(4)) . '@example.test',
            'full_name' => 'Viewer User',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $viewer = User::findOrFail($viewerId);
        $viewerPersonalTenantId = $provisioner->personalTenantFor($viewerId, 'Viewer Personal');

        // Add viewer to company workspace with viewer role
        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => $this->companyTenantId,
            'user_id' => $viewerId,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        TenantContext::actIn($this->companyTenantId);
        app(TaskSpaceService::class)->addMember($this->companySpace, $viewerId, \App\Models\SpaceMember::ROLE_VIEWER, (int) $this->user->id);

        TenantContext::apply([$viewerPersonalTenantId, $this->companyTenantId], $viewerPersonalTenantId);
        app(\App\Services\TaskAccessService::class)->flush();
        $viewerPersonalSpace = app(TaskSpaceService::class)->personalFor($viewerId);

        // Create a Done section in viewer's personal space
        TenantContext::actIn($viewerPersonalTenantId);
        $doneSectionId = DB::table('sections')->insertGetId([
            'tenant_id' => $viewerPersonalTenantId,
            'space_id' => $viewerPersonalSpace->id,
            'name' => 'Done',
            'is_done_section' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // Create task in company space owned/assigned by first user
        TenantContext::actIn($this->companyTenantId);
        $task = Task::create([
            'space_id' => $this->companySpace->id,
            'title' => 'Viewer Cannot Complete This',
            'created_by' => $this->user->id,
            'assigned_to' => $this->user->id,
        ]);
        app(TaskSpaceLinkService::class)->createHome($task, (int) $this->user->id, null);

        // Viewer attempts to place the task in their personal Done section
        // Viewer is forbidden from completing this task, so the entire place() must roll back (SEC-05)
        $response = $this->actingAs($viewer)
            ->postJson("/mine/items/{$task->id}/place", [
                'section_id' => $doneSectionId,
            ]);

        $response->assertStatus(403);

        // mine_links must not have the row (rolled back)
        $this->assertDatabaseMissing('mine_links', [
            'user_id' => $viewerId,
            'task_id' => $task->id,
        ]);
    }
}
