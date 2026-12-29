<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * My tasks is ONE list across every workspace the reader is in.
 *
 * ⚠️ THE DESIGN CHOICE, PINNED. A personal board is per workspace, so
 * "my own work" is one board per workspace; the page walks all of them
 * and says which row is whose in a column drawn only for a reader with more
 * than one. Narrowing is the filter's job, never a switch between lists.
 */
class UnifiedMyTasksTest extends TestCase
{
    private User $person;
    private int $alpha;
    private int $beta;

    /** @var array<string, int> Where the board is => the task on it. */
    private array $taskIds = [];

    /** @var array<int, int> Ids handed out by boardInBeta(), so a second call gets its own. */
    private array $extraOwners = [];

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 151, 'name' => 'In Two Orgs', 'email' => 'two@example.test', 'password' => 'x'],
        ]);
        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Org', ownerId: 151);
        $this->beta = $provisioner->workspace('Beta Org', ownerId: 151);
        $this->person = User::find(151);

        // A personal board in each workspace, with one task on each —
        // written the way the page writes them.
        foreach ([$this->alpha => 'Alpha chore', $this->beta => 'Beta chore'] as $tenant => $title) {
            $where = $tenant === $this->alpha ? 'alpha' : 'beta';
            TenantContext::apply([$tenant], $tenant);
            $space = (int) DB::table('spaces')->insertGetId([
                'name' => 'My tasks', 'visibility' => 'private', 'personal_user_id' => 151,
                'owner_user_id' => 151, 'created_by' => 151, 'created_at' => now(), 'updated_at' => now(),
            ]);
            DB::table('space_members')->insert([
                'space_id' => $space, 'user_id' => 151, 'role' => 'owner', 'created_by' => 151, 'created_at' => now(),
            ]);
            $task = (int) DB::table('tasks')->insertGetId([
                'space_id' => $space, 'title' => $title, 'created_by' => 151, 'created_at' => now(), 'updated_at' => now(),
            ]);
            DB::table('space_links')->insert([
                'task_id' => $task, 'space_id' => $space, 'rank' => 'a0001',
                'is_home' => true, 'is_listed' => true, 'linked_at' => now(), 'linked_by' => 151,
            ]);

            $this->taskIds[$where] = $task;
        }
    }

    public function test_both_workspaces_own_boards_are_one_list_with_the_workspace_named(): void
    {
        $props = $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/mine?view=list&scope=personal')
            ->assertOk()
            ->inertiaProps();

        $this->assertSame('list', $props['view'] ?? null, 'GET /mine?view=list resolved elsewhere.');

        // ⚠️ `workspaceColumn` IS NOT WHAT DRAWS THE COLUMN — REVISED. It is a
        // top-level prop (`MyTasksController.php:962`) with no React reader at
        // all: `grep -rn workspaceColumn resources/js/` turns up only a type
        // (`props.ts:1208`) and a comment. The cell itself comes from the
        // COLUMN PLAN — `MineListRow.tsx:2783`'s `if (column.key ===
        // 'workspace')` — which `MyTasksController.php:818-834` builds by
        // folding `TaskSort::WORKSPACE` into `columnOrder` under the SAME
        // `$workspaceColumn` condition, and `MineScreen::chrome()`'s
        // `columns()` (:320-327) turns `columnOrder` into the wire's
        // `columns` array `ListHost.tsx`/`MineListRow.tsx` actually read. So
        // the real, provable fact is the column PLAN naming `workspace` — the
        // same one `test_a_person_in_one_workspace_sees_no_workspace_column()`
        // already checks on its negative half via
        // `array_column($props['columns'], 'key')`. Both are asserted: the
        // flag as a real (if currently unread) prop, and the plan it is
        // supposed to travel with.
        $this->assertTrue($props['workspaceColumn'] ?? false, 'the workspace column flag is set');
        $this->assertContains(
            'workspace',
            array_column($props['columns'] ?? [], 'key'),
            'the column plan must carry a workspace heading for a reader in two workspaces.'
        );

        $alphaRow = $this->taskRow($props, $this->taskIds['alpha']);
        $betaRow = $this->taskRow($props, $this->taskIds['beta']);

        $this->assertNotNull($alphaRow, "no row for task {$this->taskIds['alpha']} on this page");
        $this->assertNotNull($betaRow, "no row for task {$this->taskIds['beta']} on this page");

        $this->assertSame('Alpha Org', $alphaRow['workspaceName'] ?? null);
        $this->assertSame('Beta Org', $betaRow['workspaceName'] ?? null);
    }

    /** ⚠️ NOT A SWITCH: the active workspace changes nothing about what is listed. */
    public function test_the_list_is_the_same_whichever_workspace_is_active(): void
    {
        $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->beta])
            ->get('/mine?view=list&scope=personal')
            ->assertOk()
            ->assertSee('Alpha chore')
            ->assertSee('Beta chore');
    }

    public function test_the_list_can_be_ordered_by_workspace(): void
    {
        $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/mine?view=list&scope=personal&sort=workspace:desc')
            ->assertOk()
            ->assertSeeInOrder(['Beta chore', 'Alpha chore']);

        $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/mine?view=list&scope=personal&sort=workspace:asc')
            ->assertOk()
            ->assertSeeInOrder(['Alpha chore', 'Beta chore']);
    }

    /**
     * ⚠️ AND EVERY ROW IS THE READER'S OWN WORK, whichever workspace it is in.
     *
     * `data-can-edit` is what web/menu/row.ts reads, and a 0 there is a menu with
     * Duplicate, Convert to, Priority, Plan time…, Add to space and Delete
     * taken out of it. The editable set was built from the ACTIVE workspace's
     * personal board alone, so the reader's own work in every other workspace
     * was drawn read-only — on a page whose whole point is that it spans them.
     *
     * ⚠️ ASSERTED ON THE ROWS, not on the page. The list emits one
     * `data-can-edit="1"` of its own in `tasks-row-template-list` — the row
     * task-create.js clones, drawn with a hardcoded `canEdit` — so a count over
     * the whole document is a count that passes with no rows at all.
     */
    public function test_own_work_in_every_workspace_is_editable(): void
    {
        $props = $this->props('/mine?view=list&scope=personal');

        foreach ($this->taskIds as $where => $taskId) {
            $row = $this->taskRow($props, $taskId);
            $this->assertNotNull($row, "no row for task {$taskId} on this page");
            $this->assertTrue($row['canEdit'] ?? false, "the reader's own {$where} board was drawn read-only");
        }
    }

    /**
     * ⚠️ AND ON THE BOARD AND THE CALENDAR TOO, which read the same set: the
     * cards' `data-can-edit`, the chips' one, and the list's row all come from
     * `editableSpaces()`. A fix that reached one view and not the others would
     * leave the same menu short on the same task under a different tab.
     */
    public function test_the_board_and_the_calendar_answer_for_every_workspace_too(): void
    {
        // A date inside the current month, so the chip is drawn at all.
        //
        // ⚠️ ONE UPDATE PER TENANT, EACH UNDER ITS OWN ACTIVE CONTEXT.
        // setUp()'s own loop leaves the connection's RLS context on beta alone
        // (the last TenantContext::apply() call it made), so an UPDATE here
        // with no context of its own would silently touch only the beta row
        // and report success while the alpha row's due_date stayed null — the
        // exact "DELETE 0 and nothing changes" trap AGENTS.md's tenancy page
        // warns RLS-filtered writes fall into. And it cannot be ONE update
        // spanning both ids either: {@see \App\Support\Tenancy\Rls::protect()}'s
        // own UPDATE policy is `USING (tenant_id = ANY(ids)) WITH CHECK
        // (tenant_id = active)` — the ids list finds the rows, but the CHECK
        // on the new row only ever admits the ACTIVE tenant, so a single
        // statement naming both ids fails with "new row violates row-level
        // security policy" the moment it reaches the tenant that is not
        // active. Two updates, two active tenants — the same shape a real
        // request takes writing to one row at a time.
        $due = now()->startOfMonth()->addDays(3)->toDateString();

        TenantContext::apply([$this->alpha], $this->alpha);
        DB::table('tasks')->where('id', $this->taskIds['alpha'])->update(['due_date' => $due]);

        TenantContext::apply([$this->beta], $this->beta);
        DB::table('tasks')->where('id', $this->taskIds['beta'])->update(['due_date' => $due]);

        $boardProps = $this->props('/mine?view=board&scope=personal');
        $this->assertSame('board', $boardProps['view'] ?? null, 'GET /mine?view=board resolved elsewhere.');

        foreach ($this->taskIds as $where => $taskId) {
            $row = $this->taskRow($boardProps, $taskId);
            $this->assertNotNull($row, "no row for task {$taskId} on the board");
            $this->assertTrue($row['canEdit'] ?? false, "the {$where} board's work is read-only on the board");
        }

        $calendarProps = $this->props('/mine?view=calendar&scope=personal');
        $this->assertSame('calendar', $calendarProps['view'] ?? null, 'GET /mine?view=calendar resolved elsewhere.');

        foreach ($this->taskIds as $where => $taskId) {
            $chip = $this->calendarChip($calendarProps, $taskId);
            $this->assertNotNull($chip, "no chip for task {$taskId} on the calendar");
            $this->assertTrue($chip['can_edit'] ?? false, "the {$where} board's work is read-only on the calendar");
        }
    }

    /**
     * ⚠️ AND A BOARD THEY MAY ONLY READ IS STILL READ-ONLY. The rule this page
     * follows is not "the reader may edit everything on it" — it is one answer
     * per board — and without this the two tests above pass just as well for
     * code that marked every row editable, which is the failure `stateOf()`
     * calls the product lying about itself.
     */
    public function test_a_board_they_may_only_read_is_still_not_editable(): void
    {
        $viewOnly = $this->boardInBeta('Beta ledger', 'Beta ledger entry', 'viewer');

        $props = $this->props('/mine?view=list&scope=all');

        $row = $this->taskRow($props, $viewOnly);
        $this->assertNotNull($row, "no row for task {$viewOnly} on this page");
        $this->assertFalse($row['canEdit'] ?? false, 'a board the reader may only read offered the edit menu');
    }

    /**
     * ⚠️ AND SO IS WORK ASSIGNED TO THEM ON SOMEBODY ELSE'S BOARD IN THE OTHER
     * WORKSPACE — the other half of the same question, and the half that goes
     * through `TaskAccessService::canEdit()`. The role is read across
     * workspaces (RLS spans every one the reader belongs to); only the active
     * workspace's directory decides whether they may edit at all, and they are
     * in it.
     */
    public function test_a_board_they_edit_in_another_workspace_is_editable(): void
    {
        $editable = $this->boardInBeta('Beta board', 'Beta duty', 'editor');

        $props = $this->props('/mine?view=list&scope=all');

        $row = $this->taskRow($props, $editable);
        $this->assertNotNull($row, "no row for task {$editable} on this page");
        $this->assertTrue($row['canEdit'] ?? false);
    }

    /**
     * ⚠️ EDITABLE IS NOT ARRANGEABLE, and this is the line the fix above had to
     * be careful not to cross. A place is a `position` and the `section_id` of
     * the group it landed in, and those groups belong to the ONE board this
     * page arranges — the active workspace's. So a row from another of the
     * reader's own boards edits like any other and does not move:
     * `data-can-arrange="0"`, no grip, and list-dnd.js refuses to pick it up.
     *
     * Without it the drop posts a section from the Alpha board for a task on
     * the Beta one, and TaskService::resolveSectionId() answers
     * `sectionBelongsToAnotherSpace` — a drag the reader can start, watch land
     * and then watch undo itself.
     */
    public function test_own_work_from_another_workspace_edits_but_does_not_move(): void
    {
        $props = $this->props('/mine?view=list&scope=personal&sort=manual');

        $alpha = $this->taskRow($props, $this->taskIds['alpha']);
        $beta = $this->taskRow($props, $this->taskIds['beta']);

        $this->assertNotNull($alpha, "no row for task {$this->taskIds['alpha']} on this page");
        $this->assertNotNull($beta, "no row for task {$this->taskIds['beta']} on this page");

        // ⚠️ `data-can-arrange`/`tasks-grip` never had a wire field of their
        // own — ListHost.tsx derives both from `page.pickerSpaceId === null ||
        // row.spaceId === page.pickerSpaceId` (ListHost.tsx:1664/1759). The
        // props equivalent is that same comparison: `pickerSpaceId` is "the
        // board this page arranges" (the active workspace's own personal
        // board), and a row's `spaceId` says which board it is actually on.
        $pickerSpaceId = $props['pickerSpaceId'] ?? null;
        $this->assertNotNull($pickerSpaceId, 'a sort=manual request must name the arranged board.');

        $this->assertTrue($alpha['canEdit'] ?? false, 'the arranged board lost its edit right');
        $this->assertSame(
            $pickerSpaceId,
            $alpha['spaceId'] ?? null,
            'the alpha board must be the one this page arranges, or canArrange proves nothing below'
        );

        $this->assertTrue($beta['canEdit'] ?? false, 'a row this page cannot file must still edit');
        $this->assertNotSame(
            $pickerSpaceId,
            $beta['spaceId'] ?? null,
            'a row this page cannot file was on the arranged board — the test proves nothing'
        );
    }

    /**
     * ⚠️ AND THE TICK BOX THE SAME FLAG DRAWS HAS TO MEAN SOMETHING. Widening
     * `data-can-edit` put a selection box on rows from every workspace, so the
     * bulk bar can now be handed two tasks on two boards in two workspaces —
     * and the acts that are the TASK'S rather than a board's have to carry
     * across. (The board-scoped menus stay shut on a mixed selection: they are
     * keyed on `data-bulk-space`, which is the arranged board alone.)
     */
    public function test_a_bulk_act_carries_across_workspaces(): void
    {
        $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->postJson('/items/bulk', [
                'task_ids' => array_values($this->taskIds),
                'action' => 'complete',
            ])
            ->assertOk();

        foreach ($this->taskIds as $where => $taskId) {
            $this->assertNotNull(
                DB::table('tasks')->where('id', $taskId)->value('completed_at'),
                "the {$where} task was not completed"
            );
        }
    }

    /**
     * One page's Inertia props, signed in, with Alpha active.
     *
     * ⚠️ PROPS, NOT MARKUP — `/mine` answers Inertia now (the Blade page and
     * `tasks.react_mine` are both gone), so `getContent()` is a serialised
     * `<script data-page>` blob rather than rendered HTML: an `assertSee()`
     * against it would match the JSON and prove nothing about what the screen
     * draws. See `inertiaProps()`, the macro this whole file's repair reads
     * off {@see \Tests\Tasks\MinePageReactTest} for.
     *
     * @param string $url
     * @return array<string, mixed>
     */
    private function props(string $url): array
    {
        return $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get($url)
            ->assertOk()
            ->inertiaProps();
    }

    /**
     * One task's wire row, off `props['tasks']` or `props['assignedGroup']['tasks']`
     * — the props equivalent of the old `row()`, which grepped rendered HTML
     * for `data-task-id="{id}"`. {@see \App\Services\Mine\TaskWireRow} is a
     * flat list on both views (list and board alike), never keyed by id, so
     * this is a linear search rather than an array lookup.
     *
     * @param array<string, mixed> $props
     * @param int $taskId
     * @return array<string, mixed>|null
     */
    private function taskRow(array $props, int $taskId): ?array
    {
        foreach ($props['tasks'] ?? [] as $row) {
            if (($row['id'] ?? null) === $taskId) {
                return $row;
            }
        }

        foreach ($props['assignedGroup']['tasks'] ?? [] as $row) {
            if (($row['id'] ?? null) === $taskId) {
                return $row;
            }
        }

        return null;
    }

    /**
     * One task's calendar chip, off `props['byDate']` — keyed by date string,
     * each holding a flat list of chips ({@see \App\Services\CalendarSpans::plan()}).
     * The props equivalent of grepping rendered HTML for
     * `data-task-id="{id}"` on a calendar cell.
     *
     * @param array<string, mixed> $props
     * @param int $taskId
     * @return array<string, mixed>|null
     */
    private function calendarChip(array $props, int $taskId): ?array
    {
        foreach ($props['byDate'] ?? [] as $chips) {
            foreach ($chips as $chip) {
                if (($chip['id'] ?? null) === $taskId) {
                    return $chip;
                }
            }
        }

        return null;
    }

    /**
     * A board in Beta somebody else owns, with one task on it assigned to the
     * reader at the given role.
     *
     * @param string $name
     * @param string $title
     * @param string $role `editor` or `viewer`.
     * @return int The task's id.
     */
    private function boardInBeta(string $name, string $title, string $role): int
    {
        $owner = 153 + count($this->extraOwners);
        $this->extraOwners[] = $owner;

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => $owner, 'name' => 'Beta Boss ' . $owner, 'email' => 'boss' . $owner . '@example.test', 'password' => 'x'],
        ]);
        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            ['tenant_id' => $this->beta, 'user_id' => $owner, 'role' => 'member', 'created_at' => now(), 'updated_at' => now()],
        ]);

        TenantContext::apply([$this->beta], $this->beta);
        $space = (int) DB::table('spaces')->insertGetId([
            'name' => $name, 'visibility' => 'private',
            'owner_user_id' => $owner, 'created_by' => $owner, 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('space_members')->insert([
            ['space_id' => $space, 'user_id' => $owner, 'role' => 'owner', 'created_by' => $owner, 'created_at' => now()],
            ['space_id' => $space, 'user_id' => 151, 'role' => $role, 'created_by' => $owner, 'created_at' => now()],
        ]);
        $task = (int) DB::table('tasks')->insertGetId([
            'space_id' => $space, 'title' => $title, 'assigned_to' => 151,
            'created_by' => $owner, 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('space_links')->insert([
            'task_id' => $task, 'space_id' => $space, 'rank' => 'a0001',
            'is_home' => true, 'is_listed' => true, 'linked_at' => now(), 'linked_by' => $owner,
        ]);

        return $task;
    }

    /**
     * Somebody in one workspace gets no column and no such order.
     *
     * ⚠️ RE-POINTED AT THE WIRE. `tasks-col-workspace`/`sort=workspace` were
     * markup `assertDontSee` scraped out of Blade; `/mine` answers Inertia
     * unconditionally now, so a real absence check reads the same facts off
     * the props instead: `App\Services\Mine\MineScreen::columns()` never adds
     * a `key === 'workspace'` entry (hence no `tasks-col-workspace` class)
     * and `MyTasksController::mine()` strips `TaskSort::WORKSPACE` out of
     * `$sortOptions` (hence no `sort=workspace` href in `toolbarChrome.sortAdd`)
     * — both gated by the SAME `$workspaceColumn = Workspaces::several(...)`
     * flag, itself a top-level prop.
     */
    public function test_a_person_in_one_workspace_sees_no_workspace_column(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 152, 'name' => 'In One Org', 'email' => 'one@example.test', 'password' => 'x'],
        ]);
        $only = (new TenantProvisioner())->workspace('Only Org', ownerId: 152);

        $props = $this->actingAs(User::find(152))
            ->withSession(['active_tenant_id' => $only])
            ->get('/mine?view=list')
            ->assertOk()
            ->inertiaProps();

        $this->assertFalse($props['workspaceColumn'], 'a reader in one workspace must not get a workspace column flag.');
        $this->assertNotContains(
            'workspace',
            array_column($props['columns'], 'key'),
            'the column plan must not carry a workspace heading for a reader in one workspace.'
        );
        $this->assertNotContains(
            'workspace',
            array_column($props['toolbarChrome']['sortAdd'], 'key'),
            'the sort picker must not offer "by workspace" for a reader in one workspace.'
        );
    }
}
