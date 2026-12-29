<?php

namespace Tests\Tasks;

use App\Models\Space;
use App\Models\Task;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Stage 5's PHP batch — dev-docs/2026-09-09-pijuapp-my-tasks.md §6.5's two
 * decisions taken with the user 2026-09-11, and
 * dev-docs/vanilla-maps/stage5-explore-markup-server.md's own §3/§4/§6.5.
 *
 * WHAT THIS PINS
 *
 *  1. `MyTasksController::mine()`'s sub-task gate at (what was) line 701 now
 *     also opens for `?view=timeline`, so `MineWire::timelineProps()` (which
 *     already shipped `subtasksByParent` eagerly, on the reasoning that a
 *     Gantt child bar "is simply part of the chart the instant its parent's
 *     is") finally receives something other than `[]`. `allSubtasksByParent`
 *     and the promoted-parent trio stay list-only — decision 2 lifted one
 *     gate, not the other — checked here on the WIRE, not just read off the
 *     controller.
 *  2. `MineScreen::timelineChrome()` carries the nine static, page-level
 *     strings the four Blade partials print, is `null` off `?view=timeline`,
 *     and does NOT carry `gantt_subtasks_deeper`/`gantt_links_undrawn` —
 *     those two are per-row `trans_choice()` calls and belong in the `js`
 *     lang group instead (`MineCard.tsx:287,293`'s `blocked_flag` precedent).
 *
 * ⚠️ THE DEV FIXTURE DRAWS A BLANK CHART — `DevSeeder` seeds six undated,
 * unlinked, flat tasks. Nothing below relies on it; every test seeds its own
 * spans, its own parent/child pairs and its own dependency link (through the
 * real `POST /tasks/items/{task}/depends-on` endpoint, body
 * `blocker_task_id` — the map's own §7 seeding steps).
 *
 * ⚠️ `?view=timeline` ANSWERS INERTIA SINCE THE STAGE-5 FLIP, and these tests
 * got simpler for it. They were written one commit earlier, when
 * `rendersReact()` still fell through to `false` here, so `timelineWire()`
 * rebuilt the wire by hand off the Blade `View`'s own data
 * ({@see \Tests\Tasks\MineWirePropsContractTest::wireFor()}'s technique) —
 * the only honest way to exercise the real controller change at the time. It
 * now reads the response's own Inertia props instead, which is the SAME
 * payload a browser receives rather than a reconstruction of it, so a future
 * divergence between what the controller sends and what this test rebuilds
 * can no longer hide.
 *
 * ⚠️ VALUES, NOT JUST KEYS. AGENTS.md's own warning, paid for repeatedly on
 * this page: "a sibling test... passes today while asserting only that a
 * request happened." Every assertion below reads an actual id, an actual
 * translated sentence or an actual date back out of the wire.
 */
final class MineTimelineWireTest extends TestCase
{
    private User $reader;
    private User $colleague;
    private int $workspaceA = 0;
    private int $workspaceB = 0;
    private int $personalSpaceId = 0;
    private int $colleagueBoardId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        // SeedTasksDemoSpace would give the reader's first /mine hit a demo
        // board nobody here asked for — MineWirePropsContractTest's own
        // reason for the same line.
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

        $readerId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'timeline_wire_reader',
            'email' => 'timeline.wire.reader@example.test',
            'full_name' => 'Timeline Wire Reader',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $colleagueId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'timeline_wire_colleague',
            'email' => 'timeline.wire.colleague@example.test',
            'full_name' => 'Timeline Wire Colleague',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $provisioner = new TenantProvisioner();

        $this->workspaceA = $provisioner->workspace('Timeline Wire Org A', ownerId: $readerId);
        $this->workspaceB = $provisioner->workspace('Timeline Wire Org B', ownerId: $colleagueId);
        $provisioner->addMember($this->workspaceB, $readerId);

        $this->reader = User::findOrFail($readerId);
        $this->colleague = User::findOrFail($colleagueId);

        TenantContext::apply([$this->workspaceA, $this->workspaceB], $this->workspaceA);

        $this->personalSpaceId = (int) app(TaskSpaceService::class)->personalFor($readerId)->id;
        app(TaskAccessService::class)->flush();
    }

    // ─────────────────────────────────────────────────────────────────────
    // Job 1 — the sub-task gate.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * The core of decision 2: `timeline.blade.php:207` nests a child's bar
     * under its parent's row through `$subtasksByParent`, and until now the
     * controller only ever filled that map `if ($view === 'list')`.
     */
    public function test_a_dated_childs_row_reaches_the_timelines_subtasks_by_parent(): void
    {
        TenantContext::actIn($this->workspaceA);

        $tasks = app(TaskService::class);
        $readerId = (int) $this->reader->id;
        $today = Carbon::now();

        $parent = $tasks->create($this->personalSpaceId, [
            'title' => 'Ship the release',
            'due_date' => $today->copy()->addDay()->toDateString(),
        ], $readerId);

        $child = $tasks->create($this->personalSpaceId, [
            'title' => 'Write the changelog',
            'parent_task_id' => $parent->id,
            'due_date' => $today->copy()->addDays(2)->toDateString(),
            'priority' => Task::PRIORITY_HIGH,
        ], $readerId);

        $wire = $this->timelineWire();

        $this->assertArrayHasKey(
            (int) $parent->id,
            $wire['subtasksByParent'],
            'MyTasksController::mine() must fill $subtasksByParent for ?view=timeline too, not only ?view=list — '
            . 'dev-docs/2026-09-09-pijuapp-my-tasks.md §6.5 decision 2.'
        );
        $this->assertSame(
            [(int) $child->id],
            $wire['subtasksByParent'][(int) $parent->id],
            'the parent’s own child list must name exactly the one dated child seeded, in the map MineWire ships.'
        );

        $this->assertArrayHasKey((int) $child->id, $wire['subtasks'], 'the flat subtasks dictionary must carry the child’s own row.');
        $row = $wire['subtasks'][(int) $child->id];
        $this->assertSame('Write the changelog', $row['title']);
        $this->assertSame('high', $row['priority']);
        $this->assertSame($today->copy()->addDays(2)->toDateString(), $row['dueDate']);

        // ⚠️ STILL LIST-ONLY — MineWire::timelineProps()'s own comment: "no
        // allSubtasksByParent, no promoted*... Both concepts are list-only."
        // Not merely absent-or-empty: the KEY itself must never reach the
        // timeline wire, because MineWire::PROPS_BY_VIEW['timeline'] never
        // names it and MineWire::timelineProps() never returns it.
        $this->assertArrayNotHasKey('allSubtasksByParent', $wire);
        $this->assertArrayNotHasKey('promotedParents', $wire);
        $this->assertArrayNotHasKey('promotedIds', $wire);
    }

    /**
     * `MineWire::subtaskStructures()`'s own `$idsByParent` closure only
     * admits a `$byParent` entry whose PARENT id is a top-level KEPT id
     * (`$own`/`$assigned` — never a child's own id), so a grandchild never
     * reaches the wire at all, even though the CONTROLLER's own
     * `TaskTree::byParent($descendants)` groups every depth. Ported from
     * list's identical one-level pruning; timeline shares the mechanism, not
     * just the map.
     */
    public function test_subtasks_by_parent_stays_one_level_even_though_the_controllers_tree_goes_deeper(): void
    {
        TenantContext::actIn($this->workspaceA);

        $tasks = app(TaskService::class);
        $readerId = (int) $this->reader->id;
        $today = Carbon::now();

        $parent = $tasks->create($this->personalSpaceId, [
            'title' => 'Grandparent',
            'due_date' => $today->copy()->addDay()->toDateString(),
        ], $readerId);

        $child = $tasks->create($this->personalSpaceId, [
            'title' => 'Parent',
            'parent_task_id' => $parent->id,
            'due_date' => $today->copy()->addDays(2)->toDateString(),
        ], $readerId);

        $grandchild = $tasks->create($this->personalSpaceId, [
            'title' => 'Grandchild',
            'parent_task_id' => $child->id,
            'due_date' => $today->copy()->addDays(3)->toDateString(),
        ], $readerId);

        $wire = $this->timelineWire();

        $this->assertSame([(int) $child->id], $wire['subtasksByParent'][(int) $parent->id] ?? null);
        $this->assertArrayNotHasKey(
            (int) $child->id,
            $wire['subtasksByParent'],
            'the child is not itself a top-level kept id, so its own children must not surface on this response.'
        );
        $this->assertArrayHasKey((int) $child->id, $wire['subtasks']);
        $this->assertArrayNotHasKey(
            (int) $grandchild->id,
            $wire['subtasks'],
            'a grandchild of a kept parent is two levels down and must not reach the wire at all — one level only.'
        );
    }

    /**
     * dev-docs/2026-09-09-pijuapp-my-tasks.md's own reasoning for the LIST's
     * identical gate, extended: "a branch's rows are tasks and the panel's
     * controls are about tasks, so 'hide completed' that leaves the
     * completed sub-tasks on screen is a control the reader can watch fail."
     * Job 1 reuses list's exact `$filters->keep($descendants, …)` call for
     * the timeline, so the same filter now reaches a sub-task's BAR too.
     */
    public function test_a_hide_completed_filter_also_hides_a_completed_child_from_the_timelines_bars(): void
    {
        TenantContext::actIn($this->workspaceA);

        $tasks = app(TaskService::class);
        $readerId = (int) $this->reader->id;
        $today = Carbon::now();

        $parent = $tasks->create($this->personalSpaceId, [
            'title' => 'Parent with two children',
            'due_date' => $today->copy()->addDay()->toDateString(),
        ], $readerId);

        $open = $tasks->create($this->personalSpaceId, [
            'title' => 'Still open',
            'parent_task_id' => $parent->id,
            'due_date' => $today->copy()->addDays(2)->toDateString(),
        ], $readerId);

        $done = $tasks->create($this->personalSpaceId, [
            'title' => 'Already finished',
            'parent_task_id' => $parent->id,
            'due_date' => $today->copy()->addDays(3)->toDateString(),
        ], $readerId);
        $done->forceFill(['completed_at' => $today->copy()->subHour()])->save();

        $unfiltered = $this->timelineWire();
        $this->assertEqualsCanonicalizing(
            [(int) $open->id, (int) $done->id],
            $unfiltered['subtasksByParent'][(int) $parent->id] ?? [],
            'with no filter, both children — including the finished one — must be on the chart.'
        );

        $hidingDone = $this->timelineWire('&done=hide');
        $this->assertSame(
            [(int) $open->id],
            $hidingDone['subtasksByParent'][(int) $parent->id] ?? [],
            '?done=hide must drop the completed child from the parent’s own bar list, the same as it already does '
            . 'for the list view’s identical map.'
        );
        $this->assertArrayNotHasKey(
            (int) $done->id,
            $hidingDone['subtasks'],
            '?done=hide must also drop the completed child out of the flat subtasks dictionary.'
        );
    }

    /**
     * `MyTasksController.php` (around :1108, `TimelineWindow::from()`'s own
     * call site) already spreads `collect($subtasksByParent)->flatten()`'s
     * dates into the window — that line was always correct, it simply never
     * received anything to spread while the gate stayed list-only. A dated
     * child beyond every top-level date must now widen the chart rather than
     * being dropped and re-listed under "no due date", the exact regression
     * that comment guards against.
     */
    public function test_the_window_extends_to_a_dated_child_beyond_every_top_level_date(): void
    {
        TenantContext::actIn($this->workspaceA);

        $tasks = app(TaskService::class);
        $readerId = (int) $this->reader->id;
        $today = Carbon::now();

        $parent = $tasks->create($this->personalSpaceId, [
            'title' => 'Early parent',
            'due_date' => $today->copy()->addDay()->toDateString(),
        ], $readerId);

        $lateChild = $tasks->create($this->personalSpaceId, [
            'title' => 'Far-out child',
            'parent_task_id' => $parent->id,
            'due_date' => $today->copy()->addDays(40)->toDateString(),
        ], $readerId);

        $wire = $this->timelineWire();

        $this->assertArrayHasKey((int) $parent->id, $wire['subtasksByParent'], 'the fixture itself must have reached the gate — see the first test.');

        $windowEnd = Carbon::parse($wire['window']['end']);
        $childDue = Carbon::parse($today->copy()->addDays(40)->toDateString());

        $this->assertTrue(
            $windowEnd->gte($childDue),
            "window.end ({$windowEnd->toDateString()}) must reach at least the far-out child's own due date "
            . "({$childDue->toDateString()}) — TimelineWindow::from() is fed the child's dates now, not only the "
            . 'parent’s.'
        );
    }

    /**
     * The map's own §7 seeding steps, run for real: `MineWire::linksAmongKept()`
     * keeps a link whenever either end survived onto this response, and job 1
     * touches none of that — this is the existing contract, pinned against a
     * SEEDED link rather than DevSeeder's zero rows in `dependencies`.
     */
    public function test_dependency_links_created_through_the_real_endpoint_survive_onto_the_timeline_wire(): void
    {
        TenantContext::actIn($this->workspaceA);

        $tasks = app(TaskService::class);
        $readerId = (int) $this->reader->id;
        $today = Carbon::now();

        $blocker = $tasks->create($this->personalSpaceId, [
            'title' => 'Must finish first',
            'due_date' => $today->copy()->addDays(2)->toDateString(),
        ], $readerId);

        $blocked = $tasks->create($this->personalSpaceId, [
            'title' => 'Waits on the other one',
            'start_date' => $today->copy()->addDays(3)->toDateString(),
            'due_date' => $today->copy()->addDays(5)->toDateString(),
        ], $readerId);

        $response = $this->actingAs($this->reader)->postJson(
            route('app.items.depend', ['task' => $blocked->id]),
            ['blocker_task_id' => $blocker->id]
        );
        $response->assertOk();

        $wire = $this->timelineWire();

        $links = array_filter(
            $wire['dependencyLinks'] ?? [],
            static fn (array $link): bool => (int) ($link['blocker'] ?? 0) === (int) $blocker->id
                && (int) ($link['blocked'] ?? 0) === (int) $blocked->id
        );

        $this->assertNotEmpty(
            $links,
            'the dependency created through POST /tasks/items/{task}/depends-on must reach dependencyLinks on the '
            . 'timeline wire, with the blocker/blocked ids the endpoint itself was given.'
        );
    }

    /**
     * ⚠️ THE DUPLICATE DECISION 2 WOULD OTHERWISE HAVE CREATED, and this is
     * the test that caught it. `MyTaskQuery::tasks()`'s `assigned_to =
     * $adminId` arm carries no `parent_task_id` restriction — only the "own
     * board" arm does, via `whereNull('parent_task_id')` — so a sub-task
     * assigned to the reader on a board that is not their own reaches
     * `$assigned` as a flat row whether or not its parent is also kept. The
     * moment the nesting walk was lifted to the timeline, that same child
     * ALSO nested under its parent: one `data-task-id`, two bars, and the
     * drawer, the row menu and every count keying off exactly that.
     *
     * The first version of this test PINNED the duplicate as "current,
     * verified behaviour" and said in its own failure message that a failure
     * here would mean the duplicate had been fixed. It was, in the same
     * round: `MyTasksController`'s reject-nested step now runs for `list` and
     * `timeline` together, because it answers a different question from the
     * promoted-parent values that genuinely are list-only — whether to draw a
     * child twice, not what to call one standing where a top-level row
     * stands. The assertion is inverted accordingly.
     */
    public function test_a_sub_task_assigned_on_another_board_nests_under_its_parent_and_does_not_also_stand_flat(): void
    {
        TenantContext::actIn($this->workspaceB);

        $colleagueId = (int) $this->colleague->id;
        $readerId = (int) $this->reader->id;
        $today = Carbon::now();

        $this->colleagueBoardId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Colleague board',
            'visibility' => Space::VISIBILITY_MODULE,
            'owner_user_id' => $colleagueId,
            'created_by' => $colleagueId,
            'updated_by' => $colleagueId,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::table('space_members')->insert([
            'space_id' => $this->colleagueBoardId,
            'user_id' => $colleagueId,
            'role' => 'owner',
            'created_by' => $colleagueId,
            'created_at' => now(),
        ]);

        app(TaskAccessService::class)->flush();

        $tasks = app(TaskService::class);

        $assignedParent = $tasks->create($this->colleagueBoardId, [
            'title' => 'Assigned to me, elsewhere',
            'due_date' => $today->copy()->addDay()->toDateString(),
            'assigned_to' => $readerId,
        ], $colleagueId);

        $assignedChild = $tasks->create($this->colleagueBoardId, [
            'title' => 'Its own sub-task, also assigned to me',
            'parent_task_id' => $assignedParent->id,
            'due_date' => $today->copy()->addDays(2)->toDateString(),
            'assigned_to' => $readerId,
        ], $colleagueId);

        TenantContext::actIn($this->workspaceA);

        $wire = $this->timelineWire();

        $nested = $wire['subtasksByParent'][(int) $assignedParent->id] ?? [];
        $this->assertContains(
            (int) $assignedChild->id,
            $nested,
            'the child must nest under its parent — this half is job 1’s own intended fix.'
        );

        $flatIds = array_map(
            static fn (array $row): int => (int) $row['id'],
            $wire['assignedGroup']['tasks'] ?? []
        );
        $this->assertNotContains(
            (int) $assignedChild->id,
            $flatIds,
            'the child nests under its parent, so it must NOT also stand as its own flat row in assignedGroup: one '
            . 'task drawn as two bars puts the same data-task-id on screen twice, and the drawer, the row menu and '
            . 'every count key off exactly that. If this fails, the reject-nested step has stopped reaching '
            . '?view=timeline — see MyTasksController’s own comment above that gate.'
        );

        $this->assertContains(
            (int) $assignedParent->id,
            $flatIds,
            'the PARENT still stands flat, which is what makes the child’s absence a fold rather than a loss.'
        );
    }

    /**
     * The "N deeper" badge's own number — `timeline.blade.php:498`'s
     * `count($subtasksByParent[$childId] ?? [])`, which Blade reads off the
     * CONTROLLER's unpruned tree and no client can read off this wire.
     *
     * ⚠️ FOUND IN A BROWSER, 2026-09-11, not by a suite. Blade drew `1` beside
     * a child row and React drew nothing, and both were reading their own
     * data correctly: `subtasksByParent` is pruned to one level below a kept
     * top-level id (see the test above, which pins exactly that), so a child
     * is never a KEY in it and counting it answers 0 forever.
     */
    public function test_the_deeper_count_reaches_the_wire_for_a_child_with_children_of_its_own(): void
    {
        TenantContext::actIn($this->workspaceA);

        $tasks = app(TaskService::class);
        $readerId = (int) $this->reader->id;
        $today = Carbon::now();

        $parent = $tasks->create($this->personalSpaceId, [
            'title' => 'Grandparent',
            'due_date' => $today->copy()->addDay()->toDateString(),
        ], $readerId);

        $child = $tasks->create($this->personalSpaceId, [
            'title' => 'Parent',
            'parent_task_id' => $parent->id,
            'due_date' => $today->copy()->addDays(2)->toDateString(),
        ], $readerId);

        foreach (['First grandchild', 'Second grandchild'] as $title) {
            $tasks->create($this->personalSpaceId, [
                'title' => $title,
                'parent_task_id' => $child->id,
                'due_date' => $today->copy()->addDays(3)->toDateString(),
            ], $readerId);
        }

        $wire = $this->timelineWire();

        $this->assertSame(
            2,
            $wire['subtasksDeeper'][(int) $child->id] ?? null,
            'the drawn child row must carry the count of ITS own children, which is the number the badge prints.'
        );

        // The rows themselves stay pruned — the count is shipped instead of
        // them, which is the whole point of the key.
        $this->assertArrayNotHasKey((int) $child->id, $wire['subtasksByParent']);

        $this->assertArrayNotHasKey(
            (int) $parent->id,
            $wire['subtasksDeeper'],
            'a TOP-LEVEL row never carries the badge — timeline.blade.php:498 is `$isChild ? … : 0`.'
        );
    }

    /**
     * A drawn CHILD's assignee must be in `people`, or its disc is an empty
     * cell — found in a browser beside the Blade chart, which drew the disc.
     *
     * ⚠️ ONLY REACHABLE SINCE §6.5's DECISION 2. Before the sub-task gate
     * opened for `?view=timeline` the chart drew no child rows, so a child's
     * assignee was nobody's business. `MineWire::listProps()` already passes
     * the flattened tree as `peopleFor()`'s third argument for exactly this;
     * the timeline was passing two.
     */
    public function test_a_drawn_childs_assignee_reaches_the_people_dictionary(): void
    {
        // A board BOTH can see, so the colleague is a legal assignee — the
        // reader's own personal space refuses one outright.
        TenantContext::actIn($this->workspaceB);

        $readerId = (int) $this->reader->id;
        $colleagueId = (int) $this->colleague->id;
        $today = Carbon::now();

        // ⚠️ A THIRD PERSON, AND THE TEST IS VACUOUS WITHOUT ONE.
        // `peopleFor()` collects a task's CREATOR as well as its assignee, so
        // a child assigned to whoever created the parent reaches `people`
        // either way — mutation-tested, and the two-person version of this
        // test passed with the fix removed.
        $strangerId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'timeline_wire_stranger',
            'email' => 'timeline.wire.stranger@example.test',
            'full_name' => 'Timeline Wire Stranger',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        (new TenantProvisioner())->addMember($this->workspaceB, $strangerId);

        $shared = (int) DB::table('spaces')->insertGetId([
            'name' => 'Shared board',
            'visibility' => Space::VISIBILITY_MODULE,
            'owner_user_id' => $colleagueId,
            'created_by' => $colleagueId,
            'updated_by' => $colleagueId,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        foreach ([[$colleagueId, 'owner'], [$readerId, 'editor'], [$strangerId, 'editor']] as [$memberId, $role]) {
            DB::table('space_members')->insert([
                'space_id' => $shared,
                'user_id' => $memberId,
                'role' => $role,
                'created_by' => $colleagueId,
                'created_at' => now(),
            ]);
        }

        app(TaskAccessService::class)->flush();

        $tasks = app(TaskService::class);

        $parent = $tasks->create($shared, [
            'title' => 'Parent assigned to the reader',
            'due_date' => $today->copy()->addDay()->toDateString(),
            'assigned_to' => $readerId,
        ], $colleagueId);

        $child = $tasks->create($shared, [
            'title' => 'Child assigned to a third person',
            'parent_task_id' => $parent->id,
            'due_date' => $today->copy()->addDays(2)->toDateString(),
            'assigned_to' => $strangerId,
        ], $colleagueId);

        TenantContext::actIn($this->workspaceA);

        $wire = $this->timelineWire();

        $this->assertSame(
            [(int) $child->id],
            $wire['subtasksByParent'][(int) $parent->id] ?? null,
            'the child must be drawn at all for this test to mean anything.'
        );
        $this->assertArrayHasKey(
            $strangerId,
            $wire['people'],
            'the child is a ROW on this chart and its assignee disc resolves through `people`; without an entry '
            . 'the cell draws nothing at all, where Blade draws the person. MineWire::timelineProps() must pass '
            . 'the flattened subtask tree to peopleFor(), as listProps() already does.'
        );
    }

    /** A child with nothing under it gets no entry at all — a badge is absent, never `0`. */
    public function test_a_childless_child_is_left_out_of_the_deeper_map_rather_than_written_as_zero(): void
    {
        TenantContext::actIn($this->workspaceA);

        $tasks = app(TaskService::class);
        $readerId = (int) $this->reader->id;
        $today = Carbon::now();

        $parent = $tasks->create($this->personalSpaceId, [
            'title' => 'Leafy parent',
            'due_date' => $today->copy()->addDay()->toDateString(),
        ], $readerId);

        $child = $tasks->create($this->personalSpaceId, [
            'title' => 'Leaf',
            'parent_task_id' => $parent->id,
            'due_date' => $today->copy()->addDays(2)->toDateString(),
        ], $readerId);

        $wire = $this->timelineWire();

        $this->assertSame([(int) $child->id], $wire['subtasksByParent'][(int) $parent->id] ?? null);
        $this->assertArrayNotHasKey((int) $child->id, $wire['subtasksDeeper']);
    }

    /**
     * ⚠️ RELEVANCE CHOOSES WHO SITS; THE READER'S SORT CHOOSES WHERE — found
     * in a browser beside the Blade chart, 2026-09-11.
     * `MineWire::seatByRelevance()` buckets rows into "draws in the window"
     * and "draws elsewhere" so a page-sized cut cannot starve the window, and
     * it used to return them in THAT order. A summary parent — no dates of
     * its own, so tier 1, while the chart still draws it a bracket over its
     * children's span — therefore came last on the React chart and fifth on
     * the Blade one, with every other row agreeing.
     */
    public function test_an_undated_summary_parent_keeps_its_place_in_the_readers_own_order(): void
    {
        TenantContext::actIn($this->workspaceA);

        $tasks = app(TaskService::class);
        $readerId = (int) $this->reader->id;
        $today = Carbon::now();

        $first = $tasks->create($this->personalSpaceId, [
            'title' => 'Alpha, dated',
            'due_date' => $today->copy()->addDay()->toDateString(),
        ], $readerId);

        $summary = $tasks->create($this->personalSpaceId, ['title' => 'Bravo, no dates of its own'], $readerId);

        $tasks->create($this->personalSpaceId, [
            'title' => 'Bravo’s child',
            'parent_task_id' => $summary->id,
            'start_date' => $today->copy()->addDays(2)->toDateString(),
            'due_date' => $today->copy()->addDays(4)->toDateString(),
        ], $readerId);

        $last = $tasks->create($this->personalSpaceId, [
            'title' => 'Charlie, dated',
            'due_date' => $today->copy()->addDays(6)->toDateString(),
        ], $readerId);

        $wire = $this->timelineWire('&sort=title');

        $titles = array_column(array_merge($wire['tasks'], $wire['assignedGroup']['tasks']), 'title');
        $places = array_flip($titles);

        $this->assertArrayHasKey('Bravo, no dates of its own', $places, 'the summary parent must be on the page at all.');

        $this->assertLessThan(
            $places['Bravo, no dates of its own'],
            $places['Alpha, dated'],
            'Alpha sorts before Bravo and must stay before it.'
        );
        $this->assertLessThan(
            $places['Charlie, dated'],
            $places['Bravo, no dates of its own'],
            'the dateless Bravo must NOT be pushed behind Charlie: relevance decides who gets a seat, not where it sits. '
            . 'Blade draws $assigned in the controller’s own order and has never done this.'
        );

        // Unused beyond the sort — named so the seeded ids read as deliberate.
        $this->assertNotSame((int) $first->id, (int) $last->id);
    }

    // ─────────────────────────────────────────────────────────────────────
    // Job 2 — MineScreen::timelineChrome().
    // ─────────────────────────────────────────────────────────────────────

    /**
     * The nine keys, matched against the SAME `__('app.…')` calls the
     * partials themselves make — not a frozen copy of today's English.
     * `space, timelineZoom, timelineZoomIn, timelineZoomOut, ganttDetail,
     * ganttCritical, ganttCriticalShort, ganttSummaryOf, noDueDate`.
     */
    public function test_timeline_chrome_carries_the_nine_keys_with_their_real_translated_values(): void
    {
        TenantContext::actIn($this->workspaceA);

        app(TaskService::class)->create($this->personalSpaceId, [
            'title' => 'Anchor task',
            'due_date' => Carbon::now()->addDay()->toDateString(),
        ], (int) $this->reader->id);

        // The chrome as the RESPONSE carries it. `MineScreen::chrome()` runs
        // inside the controller, before `json_encode()` and with the live
        // `TaskSort`/`SpaceFilters`/`TaskGrouping` objects still in hand — an
        // ordering this test used to have to reproduce by hand, and now only
        // has to read.
        $chrome = $this->timelineWire();

        $this->assertIsArray($chrome['timelineChrome'] ?? null, 'timelineChrome must be an array on ?view=timeline.');
        $this->assertNull($chrome['boardChrome'], 'boardChrome must stay null on the timeline.');
        $this->assertNull($chrome['calendarChrome'], 'calendarChrome must stay null on the timeline.');

        $timelineChrome = $chrome['timelineChrome'];

        $this->assertSame(
            [
                'space', 'timelineZoom', 'timelineZoomIn', 'timelineZoomOut',
                'ganttDetail', 'ganttCritical', 'ganttCriticalShort',
                'ganttSummaryOf', 'noDueDate',
            ],
            array_keys($timelineChrome),
            'timelineChrome must carry exactly these nine keys, in this order — no gantt_subtasks_deeper/'
            . 'gantt_links_undrawn (those are js-group, per-row, resolved client-side).'
        );

        $this->assertSame(__('app.space'), $timelineChrome['space']);
        $this->assertSame(__('app.timeline_zoom'), $timelineChrome['timelineZoom']);
        $this->assertSame(__('app.timeline_zoom_in'), $timelineChrome['timelineZoomIn']);
        $this->assertSame(__('app.timeline_zoom_out'), $timelineChrome['timelineZoomOut']);
        $this->assertSame(__('app.gantt_detail'), $timelineChrome['ganttDetail']);
        $this->assertSame(__('app.gantt_critical'), $timelineChrome['ganttCritical']);
        $this->assertSame(__('app.gantt_critical_short'), $timelineChrome['ganttCriticalShort']);
        $this->assertSame(__('app.gantt_summary_of'), $timelineChrome['ganttSummaryOf']);
        $this->assertSame(__('app.no_due_date'), $timelineChrome['noDueDate']);

        // None of the nine is the empty string — a silently-missing lang key
        // still resolves through __() (it renders the key's own name back),
        // so this would not catch that on its own; it does catch an
        // accidentally-blank translation entry.
        foreach ($timelineChrome as $key => $value) {
            $this->assertNotSame('', $value, "timelineChrome.{$key} must not be blank.");
        }
    }

    /**
     * {@see \Tests\Tasks\MinePageReactTest::test_calendar_chrome_is_null_off_the_calendar_view()}'s
     * own precedent, one view later: the KEY is unconditional on every
     * response `MineScreen::chrome()` builds, and only the VALUE is null off
     * the timeline. Reached through a real Inertia response — unlike the
     * tests above, `?view=list` really does answer JSON once the flag is on.
     */
    public function test_timeline_chrome_is_null_off_the_timeline_view(): void
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=list');
        $response->assertOk();

        $response->assertInertia(fn ($page) => $page
            ->component('App/Mine', false)
            ->where('timelineChrome', null));
    }

    // ─────────────────────────────────────────────────────────────────────
    // Helpers.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * The real `/mine?view=timeline` response's own Inertia props — the exact
     * payload a browser receives, `MineWire::forView('timeline', …)` and
     * `MineScreen::chrome()` both already applied by the controller.
     *
     * ⚠️ READ, NOT REBUILT. An earlier form of this helper called
     * `MineWire::forView()` itself over the Blade `View`'s data, because the
     * timeline answered Blade. Rebuilding a payload in a test can only ever
     * prove the rebuild right; this asks the response.
     *
     * @return array<string, mixed>
     */
    private function timelineWire(string $extraQuery = ''): array
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=timeline' . $extraQuery);
        $response->assertOk();

        $props = $response->inertiaProps();

        $this->assertSame(
            'timeline',
            $props['view'] ?? null,
            "GET /mine?view=timeline{$extraQuery} resolved to '" . (string) ($props['view'] ?? 'null')
            . "' instead — this test would be reading the wrong view's data."
        );

        return $props;
    }
}
