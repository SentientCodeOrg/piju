<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Activity;
use App\Models\Label;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskRuleViolation;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * What the right-click menu does — the half that happens on the server.
 *
 * Four acts, and each one is here because of what it must NOT do:
 *
 *  - **Duplicate** copies the work, not the record of it. A copy that arrived
 *    already finished, carrying a conversation nobody in it had, is a copy of
 *    the history rather than of the task.
 *  - **Follow-up** is a SIBLING with no dates. Underneath, it would make the
 *    original impossible to finish — every progress count would read 1/2
 *    forever — and an inherited date has usually already passed, which files
 *    new work straight into the overdue pile.
 *  - **Convert to milestone** drops the start date, because a milestone is a
 *    point in time and a marker drawn from a range has to pick an end.
 *  - **Approve** is completing with an answer attached, except for the one
 *    outcome that is not an ending.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TaskMenuActionsTest.php
 */
final class TaskMenuActionsTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // ⚠️ A TASK'S BOARD MEMBERSHIP, written by TaskService::insert() on
        // every create — a task with no row here is invisible to every board
        // query in the product, so this is needed wherever `tasks` is.
        '2026_08_23_120000_create_task_space_links',
        // Where a card sits on a board is the membership's fact and no longer a
        // column on `tasks` — this drops the mirror, so a fixture without it
        // tests a schema that no instance has.
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        // Every task carries the activity it is work on, and TaskService::insert()
        // writes the column on every create — so it is needed wherever `tasks` is.
        '2026_08_18_210000_add_project_activity_to_tasks',
        // The drawer payload reads the time logged on every open, so this is
        // needed wherever a task is read.
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        '2026_08_18_144405_create_task_recurrences_table',
        // ⚠️ THE SAME FIXTURE REPAIR OverviewPageTest CARRIES, for the same
        // reason: /tasks now draws blocks, Google and subscribed feeds on
        // every load. `add_duration_minutes_to_tasks` is load-bearing —
        // `dueTodayTimed()` selects that column on `tasks`, an old table,
        // unguarded — but the two calendar-table migrations below are NOT:
        // `ReadsCalendarFeeds::googleChips()`/`subscribedChips()` now carry
        // the same young-table posture `TimeBlockReader::chips()` does
        // (those two tables are 2026-08-26/27, siblings of
        // `task_time_blocks`'s own rollout, not old tables). Kept so this
        // fixture exercises the real read against real, empty tables rather
        // than resting on the catch — see OverviewPageTest's own comment.
        '2026_08_22_165553_add_duration_minutes_to_tasks',
        '2026_08_26_225447_create_task_google_calendar_tables',
        '2026_08_27_113928_create_task_calendar_subscription_tables',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;

    private User $owner;
    private User $commenter;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = app(TaskService::class);

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->commenter = $this->admin('commenter', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $space = $this->spaces->create(['name' => 'Gala', 'visibility' => 'tenant'], (int) $this->owner->id);
        $this->spaceId = (int) $space->id;
        $this->spaces->addMember($space, (int) $this->commenter->id, 'commenter', (int) $this->owner->id);
        $this->access->flush();
    }

    // ----------------------------------------------------------- duplicating

    public function test_a_copy_carries_the_work_and_its_whole_subtree(): void
    {
        $parent = $this->task('Print the programme', [
            'due_date' => '2026-09-01',
            'priority' => Task::PRIORITY_HIGH,
        ]);
        $child = $this->task('Proof it', ['parent_task_id' => $parent->id]);
        $this->task('Sign it off', ['parent_task_id' => $child->id]);

        $label = Label::create(['space_id' => $this->spaceId, 'name' => 'Print', 'created_at' => now()]);
        $this->tasks->setLabels($parent, [(int) $label->id], (int) $this->owner->id);

        $copy = $this->tasks->duplicate($parent, 'Copy of Print the programme', (int) $this->owner->id);

        $this->assertSame('Copy of Print the programme', $copy->title);
        $this->assertSame('2026-09-01', $copy->due_date?->format('Y-m-d'));
        $this->assertSame(Task::PRIORITY_HIGH, $copy->priority);
        $this->assertSame([(int) $label->id], $copy->labels()->pluck('labels.id')->map(fn ($id): int => (int) $id)->all());

        // The whole subtree, at every depth — one level would leave the
        // grandchild behind and the copy would claim work it does not have.
        $copiedChild = Task::where('parent_task_id', $copy->id)->first();
        $this->assertNotNull($copiedChild);
        $this->assertSame('Proof it', $copiedChild->title);
        $this->assertSame(1, Task::where('parent_task_id', $copiedChild->id)->count());
    }

    /**
     * ⚠️ A duplicate is a copy of the WORK. Comments, the completion and the
     * repeat rule are the record of it.
     */
    public function test_a_copy_carries_neither_the_conversation_nor_the_completion(): void
    {
        $task = $this->task('Print the programme');
        $this->tasks->complete($task, (int) $this->owner->id);
        DB::table('comments')->insert([
            'task_id' => $task->id,
            'user_id' => $this->owner->id,
            'body' => 'Done and collected',
            'created_at' => now(),
        ]);

        $copy = $this->tasks->duplicate($task, 'Copy', (int) $this->owner->id);

        $this->assertNull($copy->completed_at);
        $this->assertSame(0, DB::table('comments')->where('task_id', $copy->id)->count());
    }

    public function test_the_original_records_that_it_was_copied(): void
    {
        $task = $this->task('Print the programme');

        $copy = $this->tasks->duplicate($task, 'Copy', (int) $this->owner->id);

        $event = Activity::where('task_id', $task->id)
            ->where('event_type', Activity::TYPE_DUPLICATED)
            ->first();

        $this->assertNotNull($event);
        $this->assertSame((int) $copy->id, (int) $event->payload['task_id']);
        // The title travels too: the copy can be deleted, and "duplicated to
        // 412" is a row nobody can interpret afterwards.
        $this->assertSame('Copy', $event->payload['title']);
    }

    // ------------------------------------------------------------ follow-ups

    public function test_a_follow_up_is_a_sibling_with_no_dates(): void
    {
        $original = $this->task('Run the gala', [
            'start_date' => '2026-09-01',
            'due_date' => '2026-09-02',
            'assigned_to' => $this->owner->id,
        ]);

        $next = $this->tasks->followUp($original, 'Follow-up: Run the gala', 'Follows on.', (int) $this->owner->id);

        $this->assertNull($next->parent_task_id);
        $this->assertNull($next->start_date);
        $this->assertNull($next->due_date);
        $this->assertSame((int) $this->owner->id, (int) $next->assigned_to);
        $this->assertSame((int) $original->space_id, (int) $next->space_id);
    }

    public function test_the_original_records_what_it_led_to(): void
    {
        $original = $this->task('Run the gala');

        $next = $this->tasks->followUp($original, 'Follow-up', null, (int) $this->owner->id);

        $event = Activity::where('task_id', $original->id)
            ->where('event_type', Activity::TYPE_FOLLOWED_UP)
            ->first();

        $this->assertNotNull($event);
        $this->assertSame((int) $next->id, (int) $event->payload['task_id']);
    }

    // --------------------------------------------------------------- kinds

    public function test_a_milestone_is_a_point_in_time(): void
    {
        $task = $this->task('Ship it', ['start_date' => '2026-08-01', 'due_date' => '2026-09-01']);

        $this->tasks->convertType($task, Task::TYPE_MILESTONE, (int) $this->owner->id);

        $this->assertTrue($task->fresh()->isMilestone());
        // ⚠️ The start date is DROPPED. A milestone drawn from a range has to
        // pick an end, and picking one silently is how a chart starts lying.
        $this->assertNull($task->fresh()->start_date);
        $this->assertSame('2026-09-01', $task->fresh()->due_date?->format('Y-m-d'));
    }

    /**
     * ⚠️ AND IT STAYS ONE, however the task is written next.
     *
     * The rule used to be spelled out at each write site, and update() — which
     * the drawer and a calendar drag both reach — was the one that did not have
     * it. So a milestone could be handed back the start date the conversion had
     * just warned the reader it would lose, and the timeline drew it as a bar
     * again.
     */
    public function test_a_milestone_cannot_be_given_a_start_date_back(): void
    {
        $task = $this->task('Ship it', ['due_date' => '2026-09-01']);
        $this->tasks->convertType($task, Task::TYPE_MILESTONE, (int) $this->owner->id);

        $this->tasks->update(
            $task->fresh(),
            ['title' => 'Ship it', 'start_date' => '2026-08-01', 'due_date' => '2026-09-01'],
            (int) $this->owner->id
        );

        $this->assertNull($task->fresh()->start_date);
        $this->assertSame('2026-09-01', $task->fresh()->due_date?->format('Y-m-d'));
    }

    /**
     * The same rule from the other side: a task that is not an approval cannot
     * be left carrying a decision, whichever write put one there.
     */
    public function test_an_edit_cannot_leave_a_decision_on_something_that_is_not_an_approval(): void
    {
        $task = $this->task('Sign the contract');
        $this->tasks->convertType($task, Task::TYPE_APPROVAL, (int) $this->owner->id);
        $this->tasks->approve($task, Task::APPROVAL_APPROVED, (int) $this->owner->id);

        // Straight at the column, the way a stale row or a hand-edit would be.
        DB::table('tasks')->where('id', (int) $task->id)->update(['type' => Task::TYPE_TASK]);

        $this->tasks->update($task->fresh(), ['title' => 'Sign the contract'], (int) $this->owner->id);

        $this->assertNull($task->fresh()->approval_status);
    }

    public function test_an_unknown_kind_is_refused(): void
    {
        $task = $this->task('Ship it');

        $this->expectException(TaskRuleViolation::class);

        $this->tasks->convertType($task, 'epic', (int) $this->owner->id);
    }

    public function test_converting_away_from_an_approval_clears_its_answer(): void
    {
        $task = $this->task('Sign the contract');
        $this->tasks->convertType($task, Task::TYPE_APPROVAL, (int) $this->owner->id);
        $this->tasks->approve($task, Task::APPROVAL_REJECTED, (int) $this->owner->id);

        $this->tasks->convertType($task, Task::TYPE_TASK, (int) $this->owner->id);

        // A decision recorded on something that is no longer an approval is a
        // decision no screen draws.
        $this->assertNull($task->fresh()->approval_status);
    }

    // ------------------------------------------------------------ approvals

    public function test_approving_records_the_answer_and_closes_the_task(): void
    {
        $task = $this->task('Sign the contract');
        $this->tasks->convertType($task, Task::TYPE_APPROVAL, (int) $this->owner->id);

        $this->tasks->approve($task, Task::APPROVAL_APPROVED, (int) $this->owner->id);

        $this->assertSame(Task::APPROVAL_APPROVED, $task->fresh()->approval_status);
        $this->assertNotNull($task->fresh()->completed_at);
    }

    /**
     * ⚠️ The outcome that is not an ending, and the whole reason the answer
     * cannot live in `completed_at`.
     */
    public function test_asking_for_changes_leaves_the_task_open(): void
    {
        $task = $this->task('Sign the contract');
        $this->tasks->convertType($task, Task::TYPE_APPROVAL, (int) $this->owner->id);

        $this->tasks->approve($task, Task::APPROVAL_CHANGES_REQUESTED, (int) $this->owner->id);

        $this->assertSame(Task::APPROVAL_CHANGES_REQUESTED, $task->fresh()->approval_status);
        $this->assertNull($task->fresh()->completed_at);
    }

    public function test_asking_for_changes_reopens_one_that_was_closed(): void
    {
        $task = $this->task('Sign the contract');
        $this->tasks->convertType($task, Task::TYPE_APPROVAL, (int) $this->owner->id);
        $this->tasks->approve($task, Task::APPROVAL_APPROVED, (int) $this->owner->id);

        $this->tasks->approve($task, Task::APPROVAL_CHANGES_REQUESTED, (int) $this->owner->id);

        $this->assertNull($task->fresh()->completed_at);
    }

    public function test_only_an_approval_can_be_approved(): void
    {
        $task = $this->task('Ordinary work');

        $this->expectException(TaskRuleViolation::class);

        $this->tasks->approve($task, Task::APPROVAL_APPROVED, (int) $this->owner->id);
    }

    public function test_an_unknown_outcome_is_refused(): void
    {
        $task = $this->task('Sign the contract');
        $this->tasks->convertType($task, Task::TYPE_APPROVAL, (int) $this->owner->id);

        $this->expectException(TaskRuleViolation::class);

        $this->tasks->approve($task, 'maybe', (int) $this->owner->id);
    }

    /**
     * ⚠️ Approving is COMPLETING with an answer attached, so it is decided by
     * the same gate: a commenter may answer what was assigned to them, and may
     * not answer somebody else's.
     */
    public function test_a_commenter_may_answer_their_own_approval_and_not_anothers(): void
    {
        $mine = $this->task('Mine', ['assigned_to' => $this->commenter->id]);
        $theirs = $this->task('Theirs', ['assigned_to' => $this->owner->id]);

        $this->tasks->convertType($mine, Task::TYPE_APPROVAL, (int) $this->owner->id);
        $this->tasks->convertType($theirs, Task::TYPE_APPROVAL, (int) $this->owner->id);

        $this->tasks->approve($mine, Task::APPROVAL_APPROVED, (int) $this->commenter->id);
        $this->assertSame(Task::APPROVAL_APPROVED, $mine->fresh()->approval_status);

        $this->expectException(\App\Services\TaskAccessDenied::class);
        $this->tasks->approve($theirs, Task::APPROVAL_APPROVED, (int) $this->commenter->id);
    }

    // ------------------------------------------------------------------ HTTP

    public function test_the_menus_endpoints_answer(): void
    {
        $task = $this->task('Print the programme');

        $copyId = $this->actingAs($this->owner)
            ->postJson('/items/' . $task->id . '/duplicate')
            ->assertStatus(200)
            ->json('task_id');

        $this->assertNotNull(Task::find($copyId));

        $followUpId = $this->actingAs($this->owner)
            ->postJson('/items/' . $task->id . '/follow-up')
            ->assertStatus(200)
            ->json('task_id');

        $this->assertNotNull(Task::find($followUpId));

        $this->actingAs($this->owner)
            ->postJson('/items/' . $task->id . '/type', ['type' => 'milestone'])
            ->assertStatus(200)
            ->assertJsonPath('type', 'milestone');
    }

    /**
     * ⚠️ THE DRAWER OFFERS THE SAME CONVERSIONS AS THE RIGHT-CLICK MENU.
     *
     * The drawer used to be the one place a task could be opened and NOT be
     * turned into a milestone, an approval or a sub-task — you had to close it
     * and right-click the card you had just come from. Both menus build their
     * rows from `TasksMenu.convertItems()` now, and both apply them through
     * `TasksMenu.applyConvert()`, so the warning a milestone conversion needs
     * is asked once wherever it is reached.
     *
     * ⚠️ **THE BOARD HAS NO SIDE OF THIS LEFT, AND THE METHOD IS GONE WITH
     * IT.** What this pinned was a pair of hooks in the board's own markup —
     * `tasks-drawer-convert-wrap`, `tasks-drawer-convert-list`,
     * `data-convert-open`, and `task-drawer.js` loading before `web/menu/row.ts`
     * — all of which came from `@include('app.partials.task-drawer')` in
     * `space.blade.php`. `SpaceController::show()` answers Inertia now, and
     * `resources/views/inertia.blade.php` deliberately does NOT include that
     * partial (its own comment at `:171`), so `#tasks-drawer` does not exist
     * on a board at all: `task-drawer.js` returns at its own `if (!drawer)
     * return` and `TaskPanelHost.tsx` publishes `window.TasksDrawer` instead.
     * There is no server-rendered element and no script order left for a PHP
     * test to assert, and asserting the strings against the Inertia body would
     * pass or fail on the props JSON rather than on anything drawn.
     *
     * The convert flyout is `TaskSurface.tsx:4172-4197` now — the same four
     * rows, glyph for glyph off `web/menu/row.ts` — and it is covered
     * by `resources/js/web/screens/App/__tests__/Task.test.tsx` on the React
     * side and `tests/js/tasks-convert-reload.test.mjs` on the vanilla one.
     * See this batch's report: the proposal is deletion, not a replacement
     * assertion.
     *
     * (method removed — see the note above)
     */

    /**
     * The product's long-standing stable link to a task — in notification
     * emails, deadline digests, search results and the global header.
     *
     * ⚠️ IT LANDS ON THE TASK'S PAGE NOW, not on the board with `?task=`. A
     * link followed from outside the app has no board scroll to keep its place
     * in, and the old destination depended on `space_id` naming a board the
     * reader would recognise — which for a task on several spaces it need not.
     */
    public function test_the_open_link_redirects_to_the_tasks_own_page(): void
    {
        $task = $this->task('Print the programme');

        $this->actingAs($this->owner)
            ->get('/items/' . $task->id . '/open')
            ->assertRedirect('/t/' . $task->id);
    }

    /**
     * And the in-app deep link is untouched: a board with `?task=` still opens
     * the panel over it, which is what every row and card on that board links
     * to. The task's own PAGE is for links from OUTSIDE.
     *
     * ⚠️ THIS WAS `markTestIncomplete()` FOR THE LENGTH OF THE BOARD FLIP, AND
     * THE DEFECT IT CARRIED IS FIXED RATHER THAN DOCUMENTED. The reader was
     * `resources/js/app/task-drawer.js:15259`, which sits ~14,000 lines below
     * that same file's `if (!drawer) return` (`:868`) — and
     * `resources/views/inertia.blade.php` ships no `#tasks-drawer` (its own
     * comment at `:171`), so the module returned before the deep-link block on
     * every Inertia document and `GET /spaces/{space}?task={id}` rendered the
     * board with the parameter silently ignored. It is ported now, once, into
     * `resources/js/web/app/task/TaskPanelHost.tsx` — the panel host
     * `Shell.tsx` mounts on EVERY Inertia route, so the board and `/mine` are
     * served by the same reader.
     *
     * ⚠️ WHAT A PHP TEST CAN HONESTLY CLAIM HERE, AND WHAT IT CANNOT. The
     * open is a browser act; `resources/js/web/app/task/__tests__/
     * TaskPanelHost.test.tsx`'s own `the ?task= deep link` block is what
     * proves it (the `/^\d+$/` guard, the untouched address, the close that
     * does not spring back, and both directions of an Inertia visit). What is
     * asserted from here is the SERVER half the reader depends on, and every
     * line of it is load-bearing:
     *
     *   - the link is not redirected or refused — it still answers 200;
     *   - it answers the shared React screen, which is where the panel host is
     *     mounted at all;
     *   - and the query string survives onto the Inertia page object's own
     *     `url`. That string IS what the reader parses
     *     (`TaskPanelHost.tsx`'s `askedTaskId()`), so a future change that
     *     normalised the address — a redirect to the canonical board path, a
     *     `Str::before($url, '?')` in a URL resolver — would break the deep
     *     link again with nothing else in the suite to notice.
     *
     * ⚠️ AND THE `url` PROP IS ASSERTED BESIDE IT PRECISELY BECAUSE IT IS THE
     * TRAP. `RendersAppScreen::appScreen()` sets it from
     * `$request->getPathInfo()` — the PATH, with the query dropped — and a
     * reader written against that prop (the obvious-looking one, named `url`,
     * sitting right there in the props) would find no `?task=` on any address
     * in the product. The two strings differ on exactly this request, and
     * pinning both is what says so.
     */
    public function test_the_board_deep_link_still_opens_the_drawer_over_the_board(): void
    {
        $task = $this->task('Chase the printer');

        $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?task=' . $task->id)
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Mine')
                // The address the reader is at, query and all — what
                // `TaskPanelHost.tsx` reads `?task=` off.
                ->url('/spaces/' . $this->spaceId . '?task=' . $task->id)
                // And the same request's `url` PROP, which is the path alone.
                ->where('url', '/spaces/' . $this->spaceId)
                ->etc());
    }

    /**
     * ⚠️ REWRITTEN FOR WORK SURFACES PAGE 10, BATCH 10D — A REAL BEHAVIOUR
     * CHANGE, NOT A TEST-ONLY ONE. The page was a THIRD FRAME around the same
     * `tasks/partials/task-detail.blade.php` the drawer includes, so this test
     * used to prove that partial's own ids and `window.TASK_BOOT` were on the
     * page. `TaskController::page()` answers `Inertia::render('App/Task',
     * …)` now — there is no server-rendered partial and no `window.TASK_BOOT`
     * to find — so what a pasted link painting on first load now means is
     * that the Inertia page's own props carry the task whole, which
     * `assertInertia()` proves directly rather than by grepping for markup a
     * React screen no longer emits.
     */
    public function test_the_task_page_renders_the_panel_with_its_payload_inlined(): void
    {
        $task = $this->task('Book the venue');

        $this->actingAs($this->owner)
            ->get('/t/' . $task->id)
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Task')
                ->where('task.id', $task->id)
                // ⚠️ `schedule` MOVED FROM `page()` INTO `detailPayload()` AT
                // WORK-SURFACES PAGE 10 STAGE 2 — `page()` no longer builds
                // this array itself, it only spreads `detailPayload()`'s, so
                // this pins that the move kept the page's own props whole
                // rather than trusting the refactor by construction.
                ->where('schedule.allDayHour', (int) \App\Services\TaskSettings::allDayHour())
                ->where('schedule.labels.due', __('app.due'))
                ->where('task.title', 'Book the venue')
                ->etc());
    }

    public function test_the_task_page_carries_the_readers_history_filter_and_the_route_stores_it(): void
    {
        $task = $this->task('Book the venue');

        $this->actingAs($this->owner)->get('/t/' . $task->id)
            ->assertInertia(fn (AssertableInertia $page) => $page->where('history_filter', 'all')->etc());

        $this->actingAs($this->owner)
            ->postJson('/preferences/task-history', ['filter' => 'bogus'])->assertStatus(422);
        $this->actingAs($this->owner)
            ->postJson('/preferences/task-history', [])->assertStatus(422);
        $this->actingAs($this->owner)
            ->postJson('/preferences/task-history', ['filter' => 'comments'])
            ->assertOk()->assertJson(['success' => true]);

        app()->forgetInstance(\App\Services\TaskPreferences::class);

        $this->actingAs($this->owner)->get('/t/' . $task->id)
            ->assertInertia(fn (AssertableInertia $page) => $page->where('history_filter', 'comments')->etc());
    }

    /**
     * ⚠️ AND IT HANDS THE BROWSER ITS STRINGS, which it did not. Every `t()` in
     * web/menu/row.ts and task-drawer.js answers with the KEY when the reader's
     * bundle is missing, so the ⋯ menu, the convert flyout and the "Task
     * duplicated" notification would read `duplicate_created` on a page whose
     * server-rendered half is in the reader's own language.
     *
     * ⚠️ THE MECHANISM CHANGED AND THIS ASSERTED THE OLD ONE. It looked for a
     * `window.translations` block written by the host's layout into every page;
     * strings are projected by `php artisan lang:js` into
     * `resources/js/lang/{locale}.js` now and loaded as an entry, FIRST, before
     * any module. So what is pinned is that the page loads the bundle — which
     * `withoutVite()` renders as the entry's name, and `EveryViteEntryExistsTest`
     * separately proves is a file that exists.
     */
    public function test_the_task_page_hands_the_browser_its_translations(): void
    {
        $task = $this->task('Book the venue');

        $this->actingAs($this->owner)
            ->get('/t/' . $task->id)
            ->assertStatus(200)
            ->assertSee('resources/js/lang/' . app()->getLocale() . '.js', false);
    }

    /**
     * The place control belongs to the drawer and is on the screens the drawer
     * opens on. It used to be absent from the task's own page too — the old
     * Blade `app.task` view had no `app.partials.task-drawer` of its own, only
     * the bare panel.
     *
     * ⚠️ THAT SECOND HALF IS NO LONGER TRUE, AND THIS IS A REAL BEHAVIOUR
     * CHANGE FROM WORK SURFACES PAGE 10 BATCH 10D, NOT A TEST-ONLY ONE.
     * `TaskController::page()` answers through the SAME root view every
     * other Inertia screen does, and `resources/views/inertia.blade.php:162`
     * `@include`s `app.partials.task-drawer` UNCONDITIONALLY on every one of
     * them — Home, Search, Trash, and the task's own page now. That partial
     * carries `app.partials.task-place`, so `data-place-pick` is on this
     * page's markup too, exactly as it already is on Search's. The place
     * control is simply never PRESSED here — nothing on `/t/{id}` opens the
     * drawer over itself, `Task.tsx` navigates to another task's own page
     * instead of ever calling `openDrawer()` — but that is a fact about which
     * buttons this screen's own React tree wires, not about what the shared
     * chrome renders, and a raw HTTP response proves only the second. What
     * still distinguishes the task's own page is that `task-place.js` — the
     * MODULE, dynamically imported by `loadDrawer()` on a real press — has
     * not been fetched by anything on this page's own mount, which the first
     * `assertDontSee` below still holds.
     *
     * ⚠️ AND `assertSee('app-bar-title-link', …)` IS GONE TOO, for the same
     * root cause the docblock above states in general: the board-name link
     * the reader's way off a dead end is now `Task.tsx`'s own `chips`, drawn
     * client-side after hydration, which a plain HTTP response (no SSR bundle
     * in test) cannot show in its markup. What that assertion actually
     * proved — that the page knows which board to point back to — is exactly
     * the `task.space` prop, and `assertInertia()` proves that directly
     * rather than grepping for a class name a React screen without SSR will
     * never emit.
     */
    public function test_the_place_control_is_on_the_drawer_screens_and_not_on_the_page(): void
    {
        $task = $this->task('Draw the poster');

        // ⚠️ THE BOARD ARM IS GONE, AND IT IS THE FLIP RATHER THAN A LOSS.
        // The four `data-place-pick` buttons and `task-place.js` reached the
        // board through `space.blade.php`'s
        // `@include('app.partials.task-drawer')`; `SpaceController::show()`
        // answers Inertia now and `inertia.blade.php` includes no such
        // partial, so the board is not a "drawer screen" in the sense this
        // test's name means any more — the React panel `TaskPanelHost.tsx`
        // owns its own placement (`web/app/task/place.ts`, pinned by
        // `resources/js/web/app/task/__tests__/place.test.ts` and
        // `TaskPanelHost.test.tsx`). `/mine` and `/plan` are the Blade pages
        // that still include the partial (`web/drawer.ts:67-70`, whose list is
        // one page stale — see this batch's report) and they belong to whoever
        // owns their tests, not here.
        //
        // What is still THIS file's, and is what survives, is the half about
        // the task's OWN page: it fetches nothing for a control it never
        // presses, and it knows which board to point back to.
        $this->actingAs($this->owner)
            ->get('/t/' . $task->id)
            ->assertStatus(200)
            ->assertDontSee('task-place.js', false)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('task.space.id', $this->spaceId)
                ->etc());
    }

    // ⚠️ REMOVED, NOT REPAIRED — `test_no_inertia_screen_seeds_a_drawer_placement()`
    // stood here. Its own docblock already named the day this would happen:
    // "`/mine` — the one work surface still on Blade while `tasks.react_mine`
    // is off — is asked in the same test and MUST still carry the attribute.
    // The day it stops, either `/mine` flipped too or the seed was deleted."
    // `/mine` has now flipped — `config('tasks.react_mine')` and
    // `my-tasks.blade.php` are both deleted — and with it went
    // `resources/views/app/partials/task-drawer.blade.php`, the one place
    // `data-drawer-place="split"` was ever written. That was this test's
    // whole SUBJECT, not merely its guard (the `assertFalse(config(...))`
    // premise check above the final request): with no Blade page left
    // anywhere in the app that seeds the attribute, a passing `assertSee`
    // for it cannot exist to assert, and a passing `assertDontSee` in its
    // place would be exactly the "passes for free once the markup is gone"
    // trap this test's own docblock warned against for the FIRST two arms —
    // now true of the third as well. The first two arms (`/` and
    // `/spaces/{id}` carry no `data-drawer-place` at all) are not left
    // uncovered: {@see \Tests\Feature\InertiaFitsTheLayoutTest::test_the_task_drawer_is_off_every_inertia_document()}
    // already proves the general case — no Inertia document carries
    // `#tasks-drawer` at all, which is the stronger fact this test's own
    // narrower one followed from.

    /**
     * Scoped like every other read here: a task the reader cannot see is a 404,
     * not a page with a title on it.
     */
    public function test_the_task_page_is_a_404_for_a_task_the_reader_cannot_see(): void
    {
        $stranger = $this->admin('page-stranger', ['module_tasks_view']);
        $this->access->flush();

        $private = $this->spaces->create(['name' => 'Private page'], (int) $this->owner->id);
        $hidden = $this->tasks->create((int) $private->id, ['title' => 'Hidden'], (int) $this->owner->id);

        $this->actingAs($stranger)
            ->get('/t/' . $hidden->id)
            ->assertStatus(404);
    }

    public function test_the_open_link_is_a_404_for_a_task_the_reader_cannot_see(): void
    {
        $stranger = $this->admin('stranger', ['module_tasks_view']);
        $this->access->flush();

        $private = $this->spaces->create(['name' => 'Private'], (int) $this->owner->id);
        $hidden = $this->tasks->create((int) $private->id, ['title' => 'Hidden'], (int) $this->owner->id);

        $this->actingAs($stranger)
            ->get('/items/' . $hidden->id . '/open')
            ->assertStatus(404);
    }

    /**
     * ⚠️ The picker is computed server-side because the refusals are: itself,
     * its own descendants, another space, and anything already at the depth
     * limit. A picker built from what is on the page offers all four.
     */
    public function test_the_parent_picker_never_offers_the_task_or_its_own_children(): void
    {
        $parent = $this->task('Parent');
        $child = $this->task('Child', ['parent_task_id' => $parent->id]);
        $other = $this->task('Somewhere else');

        $options = $this->actingAs($this->owner)
            ->getJson('/items/' . $parent->id . '/parent-options')
            ->assertStatus(200)
            ->json('options');

        $ids = array_column($options, 'id');

        $this->assertContains((int) $other->id, $ids);
        $this->assertNotContains((int) $parent->id, $ids);
        $this->assertNotContains((int) $child->id, $ids);
    }

    /**
     * ⚠️ "CONVERT TO > SUBTASK" NAMES AN END, AND IT HAD STOPPED.
     *
     * This is the gap AssignablePayloadKeyTest describes, in the other
     * direction: 3.6 step 3b retired the absolute index and made a reparent
     * name a PLACE — two neighbours or an end of the arriving group — and
     * `ReparentRequest` enforces it with
     * `required_without_all:after_id,before_id`. The commit swept the PHP
     * callers and `list-dnd.js`'s drags; `web/menu/row.ts`'s convert flyout sent
     * `{parent_task_id}` and nothing else, so from that commit every "Convert
     * to > Subtask" — on the right-click card menu AND on the drawer's own
     * `tasks-drawer-convert-wrap`, which shares the dispatcher — was answered
     * 422 and the task did not move.
     *
     * ⚠️ NOTHING ELSE COULD HAVE CAUGHT IT. Both halves passed: every
     * `/parent` call site in NestedSubtaskTest sends `at` explicitly, and the
     * flyout has no JS suite. So this asks the QUESTION OF THE FILE and then
     * of the endpoint — the word is read out of `web/menu/row.ts` and posted,
     * rather than asserted as a literal here, because a payload this test
     * writes for itself would keep passing while the browser sent nothing.
     *
     * The flyout has no group on screen to read a pair off: the reader picks a
     * task out of a LIST OF NAMES and its children are nowhere. "The end" is
     * the honest answer and the one every other placeless caller gives.
     */
    public function test_convert_to_subtask_names_an_end_and_lands(): void
    {
        $parent = $this->task('Parent');
        $moved = $this->task('Moved');

        $this->actingAs($this->owner)
            ->postJson('/items/' . $moved->id . '/parent', [
                'parent_task_id' => (int) $parent->id,
                'at' => $this->anchorTheConvertFlyoutSends(),
            ])
            ->assertStatus(200);

        $this->assertSame(
            (int) $parent->id,
            (int) Task::find($moved->id)->parent_task_id,
            'the convert flyout\'s payload did not reparent the task'
        );
    }

    /**
     * ⚠️ AND THE PAYLOAD IT USED TO SEND IS REFUSED, which is the whole reason
     * the file has to say the word. Without this the test above would go on
     * passing if `at` were dropped from `web/menu/row.ts` again and the endpoint
     * quietly went back to appending — the two assertions together are what
     * pin "the browser must name a place" rather than "a place is accepted".
     */
    public function test_a_reparent_that_names_no_place_is_refused_and_writes_nothing(): void
    {
        $parent = $this->task('Parent');
        $moved = $this->task('Moved');

        $this->actingAs($this->owner)
            ->postJson('/items/' . $moved->id . '/parent', ['parent_task_id' => (int) $parent->id])
            ->assertStatus(422)
            ->assertJsonPath('success', false);

        $this->assertNull(
            Task::find($moved->id)->parent_task_id,
            'a refused reparent must not have moved the task'
        );
    }

    /**
     * The end `applyConvert()`'s `parent:` branch actually posts.
     *
     * Read off the source for the reason AssignablePayloadKeyTest reads both
     * of its sides: the value may change — `start` is as legal a place as
     * `end` — but the branch sending NO place is the defect, and only the file
     * can be asked whether it still does.
     *
     * @return string
     */
    private function anchorTheConvertFlyoutSends(): string
    {
        $source = file_get_contents(base_path('resources/js/web/menu/row.ts'));

        $this->assertIsString($source, 'resources/js/web/menu/row.ts is unreadable');

        // The one `post()` in the file that reaches this endpoint. Nowdocs
        // because both patterns are mostly quotes — the JavaScript's own.
        $call = <<<'REGEX'
            /post\(\s*'\/items\/'\s*\+\s*id\s*\+\s*'\/parent'\s*,\s*\{(.*?)\}\s*\)/s
            REGEX;
        $anchored = <<<'REGEX'
            /\bat:\s*'([a-z]+)'/
            REGEX;

        $found = preg_match($call, $source, $payload);

        $this->assertSame(1, $found, 'applyConvert() no longer posts to /items/{id}/parent as one object literal');

        $named = preg_match($anchored, $payload[1], $anchor);

        $this->assertSame(
            1,
            $named,
            'web/menu/row.ts\'s "Convert to > Subtask" posts no `at`, and names no'
                . ' `after_id`/`before_id` either — ReparentRequest refuses that'
                . ' payload with a 422 and the task does not move. See'
                . ' ReparentRequest::rules().'
        );

        $this->assertContains(
            $anchor[1],
            [TaskService::AT_START, TaskService::AT_END],
            'web/menu/row.ts posts an `at` the endpoint does not accept'
        );

        return $anchor[1];
    }

    // --------------------------------------------------------------- helpers

    /**
     * @param string $title
     * @param array<string, mixed> $attributes
     * @return Task
     */
    private function task(string $title, array $attributes = []): Task
    {
        return $this->tasks->create(
            $this->spaceId,
            ['title' => $title] + $attributes,
            (int) $this->owner->id
        );
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }

    /**
     * @param string $name
     * @param string[] $permissions
     * @return User
     */
    private function admin(string $name, array $permissions): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

        // ⚠️ THE MEMBERSHIP IS UNCONDITIONAL, AND THIS LOOPED OVER THE OLD
        // MODULE PERMISSIONS TO WRITE IT. Every entry wrote the same row —
        // `insertOrIgnore`, so two grants meant one membership — and an EMPTY
        // list wrote none at all, which made "an admin with no permissions" a
        // person in no workspace by accident. There is no module gate here
        // (see Tests\Concerns\BuildsTaskSchema::admin(), which says so at
        // length); a fixture that wants somebody outside builds them
        // deliberately.
        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }
}
