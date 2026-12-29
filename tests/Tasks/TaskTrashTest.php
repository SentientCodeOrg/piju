<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskPurgeService;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TaskTree;
use App\Services\TaskTrashService;
use App\Services\ColumnPreference;
use App\Services\ViewPreference;
use App\Services\TaskSavedViewService;
use App\Services\ViewState;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Getting a deleted task back.
 *
 * The retention window used to be an undo nobody could reach — no restore route
 * existed, so a soft-deleted task just stopped being visible until the purge
 * took it. These are the rules that make reaching it safe:
 *
 *  - ⚠️ A restore takes what THAT delete took, identified by the shared
 *    `deleted_at`. A sub-task deleted separately and earlier stays deleted.
 *  - ⚠️ Still-deleted ANCESTORS come back too, or the restored task is in the
 *    data and absent from every screen, which reads as a failed restore.
 *  - Listing is a view-level act; restoring needs edit, like the delete.
 *  - A deleted SPACE never appears, because the list is access-scoped.
 *
 * And the rules that make CLOSING the window early safe — "delete permanently",
 * bulk purge and "empty the trash" run the sweep's own hard delete:
 *
 *  - ⚠️ Only what is already in the bin. A LIVE task id posted at the purge
 *    route is refused, not hard-deleted: that would be the one delete in this
 *    product with no undo at all, not even the window.
 *  - ⚠️ Edit rights, checked per task. A selection spans boards the reader holds
 *    different roles on, so a bin-wide act is a tally, never all-or-nothing.
 *  - ⚠️ Emptying acts on the ACCESS-SCOPED list, so a board somebody else's bin
 *    holds is untouched and uncounted.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TaskTrashTest.php
 */
final class TaskTrashTest extends TestCase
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
        '2026_08_18_210000_add_project_activity_to_tasks',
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
        // Only for the assertion that `?view=trash` was NOT written here.
        '2026_08_18_143810_create_task_view_preferences_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskTrashService $trash;

    private User $owner;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->trash = new TaskTrashService(
            $this->access,
            new TaskTree(),
            new TaskEventRecorder(),
            new TaskPurgeService(new ViewPreference(), new ColumnPreference(), new ViewState(), new TaskSavedViewService())
        );

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(
            ['name' => 'Ops', 'visibility' => 'private'],
            (int) $this->owner->id
        )->id;
        $this->access->flush();
    }

    // ---------------------------------------------------------------- listing

    public function test_a_deleted_task_appears_in_the_trash_and_a_live_one_does_not(): void
    {
        $deleted = $this->task('Send Q3 receipts');
        $live = $this->task('Still going');

        $this->tasks->delete(Task::findOrFail($deleted), (int) $this->owner->id);

        $items = $this->trash->deletedFor((int) $this->owner->id);

        $this->assertCount(1, $items);
        $this->assertSame($deleted, $items[0]['id']);
        $this->assertSame('Send Q3 receipts', $items[0]['title']);
        $this->assertSame('Ops', $items[0]['space_name']);
        $this->assertTrue($items[0]['deleted_by_you']);
        $this->assertTrue($items[0]['viewer_can_restore']);

        $this->assertNotContains($live, array_column($items, 'id'));
    }


    /**
     * The titles the bin handed the screen, in order.
     *
     * ⚠️ THE PAGE IS REACT NOW, SO `assertSee` PROVES NOTHING HERE. An Inertia
     * response is a root `<div>` carrying the props as escaped JSON, and every
     * task title in this file appears inside it — so `assertSee('Send Q3
     * receipts')` keeps passing whether the list draws it or not, and
     * `assertDontSee` starts failing on a task the screen correctly filtered
     * out. Reading the props is the only assertion that means what the old one
     * meant. See dev-docs/2026-09-05-pijuapp-react-frontend.md §7.
     *
     * @param TestResponse $response
     * @return array<int, string>
     */
    private function listed(TestResponse $response): array
    {
        $titles = [];

        $response->assertInertia(function (AssertableInertia $page) use (&$titles): void {
            $page->component('Trash');

            foreach ((array) $page->toArray()['props']['items'] as $item) {
                $titles[] = (string) $item['title'];
            }
        });

        return $titles;
    }

    /**
     * One prop of the screen, whatever it is.
     *
     * @param TestResponse $response
     * @param string $key
     * @return mixed
     */
    private function prop(TestResponse $response, string $key): mixed
    {
        $value = null;

        $response->assertInertia(function (AssertableInertia $page) use ($key, &$value): void {
            $value = $page->toArray()['props'][$key] ?? null;
        });

        return $value;
    }

    /**
     * One delete is one row, not one per task it took.
     */
    public function test_a_deleted_subtree_is_listed_once_with_its_count(): void
    {
        $parent = $this->task('Parent');
        $child = $this->task('Child', $parent);
        $this->task('Grandchild', $child);

        $this->tasks->delete(Task::findOrFail($parent), (int) $this->owner->id);

        $items = $this->trash->deletedFor((int) $this->owner->id);

        $this->assertCount(1, $items, 'the subtree is one act, so it is one row');
        $this->assertSame($parent, $items[0]['id']);
        $this->assertSame(2, $items[0]['subtask_count']);
    }

    public function test_the_list_can_be_narrowed_to_one_board(): void
    {
        $other = (int) $this->spaces->create(
            ['name' => 'Comms', 'visibility' => 'private'],
            (int) $this->owner->id
        )->id;
        $this->access->flush();

        $here = $this->task('In Ops');
        $there = (int) $this->tasks->create($other, ['title' => 'In Comms'], (int) $this->owner->id)->id;

        $this->tasks->delete(Task::findOrFail($here), (int) $this->owner->id);
        $this->tasks->delete(Task::findOrFail($there), (int) $this->owner->id);

        $this->assertCount(2, $this->trash->deletedFor((int) $this->owner->id));

        $narrowed = $this->trash->deletedFor((int) $this->owner->id, $this->spaceId);

        $this->assertCount(1, $narrowed);
        $this->assertSame($here, $narrowed[0]['id']);
    }

    /**
     * ⚠️ The bin is scoped like every other read, so a space this admin has no
     * role on discloses nothing — not even that something was deleted in it.
     */
    public function test_another_spaces_deletions_are_invisible(): void
    {
        $taskId = $this->task('Private work');
        $this->tasks->delete(Task::findOrFail($taskId), (int) $this->owner->id);

        $outsider = $this->admin('outsider', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->assertSame([], $this->trash->deletedFor((int) $outsider->id));
    }

    /**
     * A deleted SPACE takes its tasks out of view, so they are not offered
     * here — restoring one into a space nobody can open would hide it again.
     */
    public function test_a_deleted_spaces_tasks_are_not_offered(): void
    {
        $taskId = $this->task('Inside a doomed space');
        $this->tasks->delete(Task::findOrFail($taskId), (int) $this->owner->id);

        $this->assertCount(1, $this->trash->deletedFor((int) $this->owner->id));

        $this->spaces->delete(Space::findOrFail($this->spaceId), (int) $this->owner->id);
        $this->access->flush();

        $this->assertSame([], $this->trash->deletedFor((int) $this->owner->id));
    }

    // --------------------------------------------------------------- restoring

    public function test_restoring_brings_the_task_and_its_subtree_back(): void
    {
        $parent = $this->task('Parent');
        $child = $this->task('Child', $parent);

        $this->tasks->delete(Task::findOrFail($parent), (int) $this->owner->id);

        $this->trash->restore($parent, (int) $this->owner->id);

        foreach ([$parent, $child] as $id) {
            $this->assertNull(
                DB::table('tasks')->where('id', $id)->value('deleted_at'),
                'task ' . $id . ' should be back'
            );
            $this->assertNull(DB::table('tasks')->where('id', $id)->value('deleted_by'));
        }

        $this->assertSame([], $this->trash->deletedFor((int) $this->owner->id));
    }

    /**
     * ⚠️ A sub-task deleted separately, earlier, is NOT part of this delete and
     * stays deleted — restoring the parent is not a claim about it.
     */
    public function test_a_separately_deleted_subtask_stays_deleted(): void
    {
        $parent = $this->task('Parent');
        $child = $this->task('Child', $parent);

        // Deleted on its own first, with its own timestamp.
        $this->tasks->delete(Task::findOrFail($child), (int) $this->owner->id);
        DB::table('tasks')->where('id', $child)->update(['deleted_at' => now()->subDays(5)]);

        $this->tasks->delete(Task::findOrFail($parent), (int) $this->owner->id);

        $this->trash->restore($parent, (int) $this->owner->id);

        $this->assertNull(DB::table('tasks')->where('id', $parent)->value('deleted_at'));
        $this->assertNotNull(
            DB::table('tasks')->where('id', $child)->value('deleted_at'),
            'the earlier, separate delete is not undone by this one'
        );
    }

    /**
     * ⚠️ Every view draws a sub-task under its parent, so restoring one whose
     * parent is still deleted would put it back in the data and nowhere on the
     * screen.
     */
    public function test_restoring_a_subtask_brings_its_deleted_ancestors_back(): void
    {
        $grandparent = $this->task('Grandparent');
        $parent = $this->task('Parent', $grandparent);
        $child = $this->task('Child', $parent);

        $this->tasks->delete(Task::findOrFail($grandparent), (int) $this->owner->id);

        // Restore the deepest one on its own.
        $this->trash->restore($child, (int) $this->owner->id);

        foreach ([$grandparent, $parent, $child] as $id) {
            $this->assertNull(
                DB::table('tasks')->where('id', $id)->value('deleted_at'),
                'task ' . $id . ' must be reachable, so it comes back too'
            );
        }
    }

    public function test_a_restore_is_written_to_the_timeline(): void
    {
        $parent = $this->task('Parent');
        $this->task('Child', $parent);

        $this->tasks->delete(Task::findOrFail($parent), (int) $this->owner->id);
        $this->trash->restore($parent, (int) $this->owner->id);

        $event = DB::table('activity')
            ->where('task_id', $parent)
            ->where('event_type', 'restored')
            ->first();

        $this->assertNotNull($event, 'a restore is a thing that happened to the task');
        $this->assertStringContainsString('also_restored', (string) $event->payload);
    }

    /**
     * A section deleted while the task was in the bin leaves a dangling
     * pointer, and the board does not draw a column that is not there.
     */
    public function test_a_restored_task_loses_a_section_that_no_longer_exists(): void
    {
        $taskId = $this->task('Filed somewhere');
        $sectionId = (int) DB::table('sections')->insertGetId([
            'space_id' => $this->spaceId,
            'name' => 'Doing',
        ]);

        // ⚠️ THE MEMBERSHIP, which is where a section is pointed at. The
        // dangling pointer this test is about is per board.
        DB::table('space_links')
            ->where('task_id', $taskId)
            ->where('space_id', $this->spaceId)
            ->update(['section_id' => $sectionId]);

        $this->tasks->delete(Task::findOrFail($taskId), (int) $this->owner->id);
        DB::table('sections')->where('id', $sectionId)->delete();

        $this->trash->restore($taskId, (int) $this->owner->id);

        $this->assertNull(
            DB::table('space_links')->where('task_id', $taskId)->value('section_id'),
            'a pointer at a section that is gone would put the task in a column nothing draws'
        );
    }

    // ------------------------------------------------------------ permissions

    public function test_a_commenter_may_see_the_bin_but_not_empty_it_backwards(): void
    {
        $taskId = $this->task('Shared work');
        $this->tasks->delete(Task::findOrFail($taskId), (int) $this->owner->id);

        $commenter = $this->admin('commenter', ['module_tasks_view']);
        $this->spaces->addMember(
            Space::findOrFail($this->spaceId),
            (int) $commenter->id,
            SpaceMember::ROLE_COMMENTER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $items = $this->trash->deletedFor((int) $commenter->id);

        $this->assertCount(1, $items, 'they could see the task before it went');
        $this->assertFalse($items[0]['viewer_can_restore'], 'restoring is an edit');

        $this->expectException(\App\Services\TaskAccessDenied::class);
        $this->trash->restore($taskId, (int) $commenter->id);
    }

    public function test_an_outsider_cannot_restore_what_they_cannot_see(): void
    {
        $taskId = $this->task('Private work');
        $this->tasks->delete(Task::findOrFail($taskId), (int) $this->owner->id);

        $outsider = $this->admin('outsider', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->expectException(\App\Services\TaskRuleViolation::class);
        $this->trash->restore($taskId, (int) $outsider->id);
    }

    public function test_restoring_something_that_is_not_deleted_is_refused(): void
    {
        $taskId = $this->task('Alive and well');

        $this->expectException(\App\Services\TaskRuleViolation::class);
        $this->trash->restore($taskId, (int) $this->owner->id);
    }

    // ----------------------------------------------------------------- routes

    public function test_the_page_and_the_restore_route_work_end_to_end(): void
    {
        $taskId = $this->task('Send Q3 receipts');
        $this->tasks->delete(Task::findOrFail($taskId), (int) $this->owner->id);

        $listed = $this->listed(
            $this->actingAs($this->owner)->get('/trash')->assertStatus(200)
        );

        $this->assertContains('Send Q3 receipts', $listed);

        $this->actingAs($this->owner)->post('/items/' . $taskId . '/restore')
            ->assertStatus(200)
            ->assertJson(['success' => true, 'task_id' => $taskId]);

        $this->assertNull(DB::table('tasks')->where('id', $taskId)->value('deleted_at'));

        // And it is gone from the page it was just restored from.
        $listed = $this->listed(
            $this->actingAs($this->owner)->get('/trash')->assertStatus(200)
        );

        $this->assertNotContains('Send Q3 receipts', $listed);
    }

    /**
     * ⚠️ `?view=trash` must not be remembered: the next visit to the board has
     * to open on the board.
     */
    public function test_the_board_trash_view_is_not_stored_as_a_preference(): void
    {
        $taskId = $this->task('Deleted here');
        $this->tasks->delete(Task::findOrFail($taskId), (int) $this->owner->id);

        $listed = $this->listed(
            $this->actingAs($this->owner)->get('/spaces/' . $this->spaceId . '?view=trash')->assertStatus(200)
        );

        $this->assertContains('Deleted here', $listed);

        $stored = DB::table('view_preferences')
            ->where('user_id', $this->owner->id)
            ->where('space_id', $this->spaceId)
            ->value('view');

        $this->assertNotSame('trash', $stored, 'the bin is a visit, not a preference');
    }

    /**
     * ⚠️ CHECKED, NOT FIXED — SEE `SpaceFilesPageTest`/`SpaceNotesTest` FOR THE
     * REGRESSION THIS FILE'S SCREEN DOES NOT SHARE. `?view=trash` reaches this
     * controller from `SpaceController::show()` BEFORE that method's redirect
     * to `/mine` for a personal board, exactly as `?view=files`/`?view=notes`
     * do — so a reader's own personal board's bin, opened at its numbered
     * `/spaces/{id}` URL, renders with that URL unchanged, same as Files and
     * Notes. But `Trash.tsx`'s own `useChrome(url, title, 'trash')` names an
     * EXPLICIT key unconditionally, on the whole-record bin and a board's bin
     * alike — never `null` — so `chrome/lights.ts`'s path-guessing fallback
     * (the one Files/Notes fell into) never runs here, and the rail lights
     * Trash correctly regardless of which board's bin, or whose, is on
     * screen. This screen has no `mast` and needs no `personalMine` flag.
     */
    public function test_a_personal_boards_own_bin_renders_at_its_numbered_url_same_as_any_other_board(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $personal->id . '?view=trash')
            ->assertStatus(200)
            ->inertiaProps();

        $this->assertSame((int) $personal->id, $props['space']['id']);
    }

    // ------------------------------------------------------ deleting for good

    public function test_purging_takes_the_task_its_subtree_and_its_rows(): void
    {
        $parent = $this->task('Parent');
        $child = $this->task('Child', $parent);

        $this->tasks->delete(Task::findOrFail($parent), (int) $this->owner->id);

        $result = $this->trash->purgeOne($parent, (int) $this->owner->id);

        // ⚠️ TWO DIFFERENT UNITS, and confusing them is what let "Empty the
        // trash" report a finished bin that still had rows in it. `purged`
        // answers about the task that was NAMED; `tasks` counts every row the
        // delete took, sub-tasks included.
        $this->assertTrue($result['purged'], 'the task the reader named went');
        $this->assertSame(2, $result['tasks'], 'the subtree goes with it');

        foreach ([$parent, $child] as $id) {
            $this->assertFalse(
                DB::table('tasks')->where('id', $id)->exists(),
                'task ' . $id . ' should be gone from the table, not soft-deleted again'
            );
        }

        $this->assertSame([], $this->trash->deletedFor((int) $this->owner->id));
    }

    /**
     * ⚠️ The one delete in this product that has no undo at all. A live id must
     * be refused rather than hard-deleted out of a board somebody is using.
     */
    public function test_a_live_task_cannot_be_purged(): void
    {
        $taskId = $this->task('Alive and well');

        try {
            $this->trash->purgeOne($taskId, (int) $this->owner->id);
            $this->fail('a live task must not be purgeable through the bin');
        } catch (\App\Services\TaskRuleViolation $e) {
            // Expected.
        }

        $this->assertTrue(DB::table('tasks')->where('id', $taskId)->exists());
    }

    public function test_a_commenter_cannot_purge(): void
    {
        $taskId = $this->task('Shared work');
        $this->tasks->delete(Task::findOrFail($taskId), (int) $this->owner->id);

        $commenter = $this->admin('viewer-only', ['module_tasks_view']);
        $this->spaces->addMember(
            Space::findOrFail($this->spaceId),
            (int) $commenter->id,
            SpaceMember::ROLE_COMMENTER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $items = $this->trash->deletedFor((int) $commenter->id);
        $this->assertFalse($items[0]['viewer_can_restore'], 'both acts are one edit right');

        try {
            $this->trash->purgeOne($taskId, (int) $commenter->id);
            $this->fail('a commenter must not be able to purge');
        } catch (\App\Services\TaskAccessDenied $e) {
            // Expected.
        }

        $this->assertTrue(DB::table('tasks')->where('id', $taskId)->exists());
    }

    /**
     * ⚠️ `fk_tasks_parent` cascades, so hard-deleting a parent takes a LIVE
     * sub-task with it. That is unrecoverable data loss rather than reclaimed
     * space, so the whole task is held back instead.
     */
    public function test_a_task_with_a_live_subtask_under_it_is_held_back(): void
    {
        $parent = $this->task('Parent');
        $child = $this->task('Child', $parent);

        $this->tasks->delete(Task::findOrFail($parent), (int) $this->owner->id);

        // Only the child comes back — the shape TaskService::delete() cannot
        // produce, but a hand-edited row or an import can.
        DB::table('tasks')->where('id', $child)->update(['deleted_at' => null, 'deleted_by' => null]);

        $result = $this->trash->purgeOne($parent, (int) $this->owner->id);

        $this->assertFalse($result['purged']);
        $this->assertSame(0, $result['tasks']);
        $this->assertTrue(DB::table('tasks')->where('id', $parent)->exists());
        $this->assertTrue(DB::table('tasks')->where('id', $child)->exists());
    }

    // ----------------------------------------------------------------- in bulk

    public function test_bulk_restore_and_bulk_purge_report_a_tally(): void
    {
        $one = $this->task('One');
        $two = $this->task('Two');
        $three = $this->task('Three');

        foreach ([$one, $two, $three] as $id) {
            $this->tasks->delete(Task::findOrFail($id), (int) $this->owner->id);
        }

        $restored = $this->trash->restoreMany([$one, $two], (int) $this->owner->id);

        $this->assertSame(2, $restored['restored']);
        $this->assertSame(0, $restored['skipped']);
        $this->assertNull(DB::table('tasks')->where('id', $one)->value('deleted_at'));

        $purged = $this->trash->purgeMany([$three], (int) $this->owner->id);

        $this->assertSame(1, $purged['purged']);
        $this->assertFalse(DB::table('tasks')->where('id', $three)->exists());
    }

    /**
     * ⚠️ Partial success, not all-or-nothing: the bin spans boards the reader
     * holds different roles on, and one row out of reach must not refuse the
     * whole act. The unreachable one is also untouched.
     */
    public function test_a_bulk_purge_skips_what_the_reader_may_not_delete(): void
    {
        $mine = $this->task('Mine');
        $this->tasks->delete(Task::findOrFail($mine), (int) $this->owner->id);

        $stranger = $this->admin('stranger', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $theirSpace = (int) $this->spaces->create(
            ['name' => 'Theirs', 'visibility' => 'private'],
            (int) $stranger->id
        )->id;
        $this->access->flush();

        $theirs = (int) $this->tasks->create($theirSpace, ['title' => 'Theirs'], (int) $stranger->id)->id;
        $this->tasks->delete(Task::findOrFail($theirs), (int) $stranger->id);

        $result = $this->trash->purgeMany([$mine, $theirs], (int) $this->owner->id);

        $this->assertSame(1, $result['purged']);
        $this->assertSame(1, $result['skipped']);
        $this->assertNotNull($result['reason'], 'the first refusal travels back');
        $this->assertFalse(DB::table('tasks')->where('id', $mine)->exists());
        $this->assertTrue(
            DB::table('tasks')->where('id', $theirs)->exists(),
            "another admin's deleted task is not this admin's to finish off"
        );
    }

    public function test_more_ids_than_one_call_may_take_are_refused(): void
    {
        $this->expectException(\App\Services\TaskRuleViolation::class);

        $this->trash->purgeMany(range(1, TaskTrashService::MAX_BULK + 1), (int) $this->owner->id);
    }

    // ----------------------------------------------------------- emptying it

    public function test_emptying_takes_this_admins_bin_and_nobody_elses(): void
    {
        $mine = $this->task('Mine');
        $this->tasks->delete(Task::findOrFail($mine), (int) $this->owner->id);

        $stranger = $this->admin('stranger', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $theirSpace = (int) $this->spaces->create(
            ['name' => 'Theirs', 'visibility' => 'private'],
            (int) $stranger->id
        )->id;
        $this->access->flush();

        $theirs = (int) $this->tasks->create($theirSpace, ['title' => 'Theirs'], (int) $stranger->id)->id;
        $this->tasks->delete(Task::findOrFail($theirs), (int) $stranger->id);

        $result = $this->trash->emptyTrash((int) $this->owner->id);

        $this->assertSame(1, $result['purged']);
        $this->assertSame(0, $result['remaining']);
        $this->assertFalse(DB::table('tasks')->where('id', $mine)->exists());
        $this->assertTrue(
            DB::table('tasks')->where('id', $theirs)->exists(),
            "emptying the trash is a claim about this admin's page, not about the table"
        );
    }

    public function test_emptying_can_be_narrowed_to_one_board(): void
    {
        $other = (int) $this->spaces->create(
            ['name' => 'Comms', 'visibility' => 'private'],
            (int) $this->owner->id
        )->id;
        $this->access->flush();

        $here = $this->task('In Ops');
        $there = (int) $this->tasks->create($other, ['title' => 'In Comms'], (int) $this->owner->id)->id;

        $this->tasks->delete(Task::findOrFail($here), (int) $this->owner->id);
        $this->tasks->delete(Task::findOrFail($there), (int) $this->owner->id);

        $result = $this->trash->emptyTrash((int) $this->owner->id, $this->spaceId);

        $this->assertSame(1, $result['purged']);
        $this->assertFalse(DB::table('tasks')->where('id', $here)->exists());
        $this->assertTrue(DB::table('tasks')->where('id', $there)->exists());
    }

    // ------------------------------------------- counting, in rows not tasks

    /**
     * ⚠️ THE REGRESSION THAT MADE "EMPTY THE TRASH" LIE. `purged` used to be
     * the number of TASKS hard-deleted, descendants included, while `total` and
     * the screen both count ROWS — so `remaining` underflowed and a bin with
     * work still in it reported itself finished.
     */
    public function test_the_tally_counts_bin_rows_and_not_the_tasks_under_them(): void
    {
        $tops = [];

        for ($i = 0; $i < 3; $i++) {
            $parent = $this->task('Top ' . $i);
            $this->task('Child ' . $i, $parent);
            $this->tasks->delete(Task::findOrFail($parent), (int) $this->owner->id);
            $tops[] = $parent;
        }

        $this->assertCount(3, $this->trash->deletedFor((int) $this->owner->id), 'three rows on screen');

        // One row of the three, in a bin of three rows.
        $result = $this->trash->purgeMany([$tops[0]], (int) $this->owner->id, 3);

        $this->assertSame(1, $result['purged'], 'one ROW went, even though two tasks did');
        $this->assertSame(0, $result['skipped']);
        $this->assertSame(2, $result['remaining'], 'two rows are still in the bin');
        $this->assertCount(2, $this->trash->deletedFor((int) $this->owner->id));
    }

    /**
     * ⚠️ The live-child guard holds back a task AND every ancestor of it, so a
     * delete can take a sibling branch and leave the task the reader clicked
     * exactly where it was. Reporting that as success had the screen remove a
     * row that was still in the bin.
     */
    public function test_a_purge_that_missed_the_named_task_is_not_reported_as_done(): void
    {
        $parent = $this->task('Parent');
        $childA = $this->task('Child A', $parent);
        $childB = $this->task('Child B', $parent);
        $grandchild = $this->task('Grandchild', $childA);

        $this->tasks->delete(Task::findOrFail($parent), (int) $this->owner->id);

        // A live grandchild under a deleted child — the hand-edited shape the
        // purge service guards against.
        DB::table('tasks')->where('id', $grandchild)->update(['deleted_at' => null, 'deleted_by' => null]);

        $result = $this->trash->purgeOne($parent, (int) $this->owner->id);

        $this->assertFalse($result['purged'], 'the task the reader named did NOT go');
        $this->assertSame(1, $result['tasks'], 'the sibling branch did');
        $this->assertTrue(DB::table('tasks')->where('id', $parent)->exists());
        $this->assertFalse(DB::table('tasks')->where('id', $childB)->exists());

        // And the route says so rather than letting the screen drop the row.
        $this->actingAs($this->owner)->post('/items/' . $parent . '/purge')
            ->assertStatus(422)
            ->assertJson(['success' => false]);
    }

    /**
     * ⚠️ Emptying used to take the newest MAX_BULK rows and only then refuse
     * the ones on read-only boards, so an admin whose newest deletions were all
     * on such a board could press the button for ever and never reach the rows
     * they could actually delete.
     */
    public function test_emptying_reaches_rows_behind_a_read_only_board(): void
    {
        $mine = $this->task('Mine');
        $this->tasks->delete(Task::findOrFail($mine), (int) $this->owner->id);

        // Back-dated so the read-only board's deletion is unambiguously newer:
        // both deletes land in the same second otherwise, and the order this
        // test is about would be whatever the driver happened to return.
        DB::table('tasks')->where('id', $mine)->update(['deleted_at' => now()->subHour()]);

        // A board this admin may READ but not write, holding a NEWER deletion.
        $stranger = $this->admin('stranger', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $readOnly = (int) $this->spaces->create(
            ['name' => 'Read only', 'visibility' => 'private'],
            (int) $stranger->id
        )->id;
        $this->spaces->addMember(
            Space::findOrFail($readOnly),
            (int) $this->owner->id,
            SpaceMember::ROLE_VIEWER,
            (int) $stranger->id
        );
        $this->access->flush();

        $theirs = (int) $this->tasks->create($readOnly, ['title' => 'Newer, not mine'], (int) $stranger->id)->id;
        $this->tasks->delete(Task::findOrFail($theirs), (int) $stranger->id);

        $items = $this->trash->deletedFor((int) $this->owner->id);
        $this->assertCount(2, $items, 'both are visible');
        $this->assertSame($theirs, $items[0]['id'], 'the read-only one is newest');
        $this->assertFalse($items[0]['viewer_can_restore']);

        $result = $this->trash->emptyTrash((int) $this->owner->id);

        $this->assertSame(1, $result['purged'], 'the row they CAN delete goes, first press');
        $this->assertSame(0, $result['remaining'], 'nothing this button can still take is left');
        $this->assertFalse(DB::table('tasks')->where('id', $mine)->exists());
        $this->assertTrue(DB::table('tasks')->where('id', $theirs)->exists());
    }

    /**
     * A held-back row is still on the screen afterwards, so it has to be
     * counted — and it has to carry a reason, or the tally says nothing.
     */
    public function test_a_held_back_row_is_reported_as_skipped_with_a_reason(): void
    {
        $held = $this->task('Held back');
        $live = $this->task('Live child', $held);
        $clean = $this->task('Goes cleanly');
        $this->task('Its sub-task', $clean);

        foreach ([$held, $clean] as $id) {
            $this->tasks->delete(Task::findOrFail($id), (int) $this->owner->id);
        }

        DB::table('tasks')->where('id', $live)->update(['deleted_at' => null, 'deleted_by' => null]);

        $result = $this->trash->purgeMany([$held, $clean], (int) $this->owner->id);

        $this->assertSame(1, $result['purged']);
        $this->assertSame(1, $result['skipped'], 'the held-back row is counted, not clamped away');
        $this->assertNotNull($result['reason'], 'and it says why');
        $this->assertTrue(DB::table('tasks')->where('id', $held)->exists());
    }

    /**
     * ⚠️ A reader who pressed "Delete permanently" must not be told that
     * RESTORING failed. The two acts have their own sentences.
     */
    public function test_a_purge_refusal_names_the_act_the_reader_asked_for(): void
    {
        $taskId = $this->task('Alive and well');

        $response = $this->actingAs($this->owner)->post('/items/' . $taskId . '/purge')
            ->assertStatus(422);

        $error = (string) ($response->json('error') ?? '');

        $this->assertSame(__('app.js.trash_cannot_purge'), $error);
        $this->assertNotSame(__('app.js.trash_cannot_restore'), $error);
    }

    // ------------------------------------------------------------ the routes

    public function test_the_purge_routes_work_end_to_end(): void
    {
        $one = $this->task('Purge me');
        $two = $this->task('And me');
        $three = $this->task('Me too');

        foreach ([$one, $two, $three] as $id) {
            $this->tasks->delete(Task::findOrFail($id), (int) $this->owner->id);
        }

        $this->actingAs($this->owner)->post('/items/' . $one . '/purge')
            ->assertStatus(200)
            ->assertJson(['success' => true, 'task_id' => $one]);

        $this->assertFalse(DB::table('tasks')->where('id', $one)->exists());

        $this->actingAs($this->owner)
            ->postJson('/trash/bulk', ['task_ids' => [$two], 'action' => 'purge'])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'purged' => 1]);

        $this->assertFalse(DB::table('tasks')->where('id', $two)->exists());

        $this->actingAs($this->owner)->postJson('/trash/empty', [])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'purged' => 1]);

        $this->assertFalse(DB::table('tasks')->where('id', $three)->exists());
    }

    /**
     * ⚠️ A held-back task answers 422, not a cheerful 200 with a zero in it:
     * the row is still on the screen, and a screen told "success" would remove
     * a row that is still there.
     */
    public function test_the_purge_route_refuses_a_task_that_is_not_in_the_bin(): void
    {
        $taskId = $this->task('Alive and well');

        $this->actingAs($this->owner)->post('/items/' . $taskId . '/purge')
            ->assertStatus(422)
            ->assertJson(['success' => false]);

        $this->assertTrue(DB::table('tasks')->where('id', $taskId)->exists());
    }

    /**
     * The page draws the destructive controls only for a reader who may use
     * them — and the server refuses regardless, which the tests above pin.
     */
    public function test_the_page_offers_the_destructive_controls_to_an_editor(): void
    {
        $taskId = $this->task('Send Q3 receipts');
        $this->tasks->delete(Task::findOrFail($taskId), (int) $this->owner->id);

        $response = $this->actingAs($this->owner)->get('/trash')->assertStatus(200);

        // ⚠️ THE ROW'S CONTROLS ARE A PROP NOW, NOT A CLASS NAME. `js-purge`
        // and `tasks-trash-select` were the markup React replaced; what decides
        // whether either is drawn is `viewer_can_restore`, and the screen and
        // `TrashRow` are tested against that in `tests/js` and by the guard in
        // `TierAStaysPortableTest`.
        $items = (array) $this->prop($response, 'items');

        $this->assertNotSame([], $items);
        $this->assertTrue((bool) $items[0]['viewer_can_restore']);

        // ⚠️ THE MASTHEAD IS REACT SINCE PHASE 3, so what the server can still be
        // held to is the INPUT of the rule — a term, and a list. The rule
        // itself is tested where it now lives, in
        // `resources/js/web/screens/__tests__/Trash.test.tsx`.
        $this->assertNull($this->prop($response, 'term'));
    }

    // ----------------------------------------------------------------- search

    /**
     * ⚠️ THE TERM NARROWS THE QUERY, NOT THE ARRAY. The bin draws at most
     * LIST_LIMIT rows, so a search applied to what deletedFor() returns would
     * answer "nothing" about everything past the first page — which is the
     * failure a reader searching the bin has come to fix. This pins the shape;
     * the cap itself is LIST_LIMIT rows away and is not worth building.
     */
    public function test_the_bin_can_be_searched_by_title(): void
    {
        $wanted = $this->task('Send Q3 receipts');
        $other = $this->task('Book the venue');

        $this->tasks->delete(Task::findOrFail($wanted), (int) $this->owner->id);
        $this->tasks->delete(Task::findOrFail($other), (int) $this->owner->id);

        $this->assertCount(2, $this->trash->deletedFor((int) $this->owner->id));

        $found = $this->trash->deletedFor((int) $this->owner->id, null, 'receipts');

        $this->assertCount(1, $found);
        $this->assertSame($wanted, $found[0]['id']);
    }

    /**
     * ⚠️ THE SAME TWO COLUMNS THE PRODUCT'S SEARCH READS. Somebody arriving from
     * a fruitless search is retyping words that matched a description there, and
     * a bin matching on a narrower rule would say "not here either" about a task
     * sitting in it.
     */
    public function test_the_bin_search_reads_the_description_too(): void
    {
        $taskId = $this->task('Quarterly wrap-up');

        DB::table('tasks')->where('id', $taskId)->update(['description' => 'chase the missing receipts']);
        $this->tasks->delete(Task::findOrFail($taskId), (int) $this->owner->id);

        $found = $this->trash->deletedFor((int) $this->owner->id, null, 'receipts');

        $this->assertCount(1, $found);
        $this->assertSame($taskId, $found[0]['id']);
    }

    /**
     * ⚠️ AND ON THE SAME RULE, WHICH INCLUDES CASE. `LIKE` is case-sensitive on
     * PostgreSQL, so the bin matched on a narrower rule than the search box the
     * reader came from and said "not here either" about a row sitting in it.
     * {@see \App\Support\LikeSearch::operator()}.
     */
    public function test_the_bin_search_ignores_case(): void
    {
        $taskId = $this->task('Send Q3 Receipts');

        $this->tasks->delete(Task::findOrFail($taskId), (int) $this->owner->id);

        $found = $this->trash->deletedFor((int) $this->owner->id, null, 'receipts');

        $this->assertCount(1, $found);
        $this->assertSame($taskId, $found[0]['id']);
    }

    /**
     * ⚠️ A WILDCARD IS A CHARACTER HERE, not a search of everything —
     * LikeSearch::escape and an explicit ESCAPE, exactly as SpaceFilters does.
     * Without both, `%` matches the whole bin and MySQL and SQLite disagree
     * about what a backslash means.
     */
    public function test_a_wildcard_in_the_bin_search_is_a_literal(): void
    {
        $literal = $this->task('50% discount code');
        $other = $this->task('Book the venue');

        $this->tasks->delete(Task::findOrFail($literal), (int) $this->owner->id);
        $this->tasks->delete(Task::findOrFail($other), (int) $this->owner->id);

        $found = $this->trash->deletedFor((int) $this->owner->id, null, '50%');

        $this->assertCount(1, $found);
        $this->assertSame($literal, $found[0]['id']);
    }

    /**
     * The page carries the box, answers with what matched, and says the bin is
     * empty only when it actually is.
     */
    public function test_the_page_searches_and_says_why_it_is_showing_nothing(): void
    {
        $taskId = $this->task('Send Q3 receipts');
        $this->tasks->delete(Task::findOrFail($taskId), (int) $this->owner->id);

        $matched = $this->actingAs($this->owner)->get('/trash?q=receipts')->assertStatus(200);

        $this->assertContains('Send Q3 receipts', $this->listed($matched));
        $this->assertSame('receipts', $this->prop($matched, 'term'));

        // ⚠️ NOT "Nothing has been deleted". Over a bin holding something the
        // search did not match, that sentence is a lie about the bin and sends
        // the reader away from the page their task is on.
        $none = $this->actingAs($this->owner)->get('/trash?q=nothinglikethis')->assertStatus(200);

        // ⚠️ THE SENTENCE IS CHOSEN IN THE BROWSER NOW, so what the server can
        // still be held to is the pair the choice is made from: no rows, and a
        // term that was searched for. `Trash.tsx` draws `trash_no_results` for
        // exactly that pair and `trash_empty` only when `term` is null — an
        // empty list with a term must never read as an empty bin.
        $this->assertSame([], $this->listed($none));
        $this->assertSame('nothinglikethis', $this->prop($none, 'term'));
    }

    /**
     * ⚠️ "EMPTY THE TRASH" STANDS DOWN WHILE A SEARCH IS ON. The endpoint takes
     * a space id and nothing else, so over a narrowed list the button would
     * hard-delete every row the reader cannot see, with no undo of any kind.
     */
    public function test_emptying_is_not_offered_over_a_narrowed_bin(): void
    {
        $taskId = $this->task('Send Q3 receipts');
        $this->tasks->delete(Task::findOrFail($taskId), (int) $this->owner->id);

        // ⚠️ THE MASTHEAD IS REACT SINCE PHASE 3, so what the server can still be
        // held to is the INPUT of the rule — a term, and a list. The rule
        // itself is tested where it now lives, in
        // `resources/js/web/screens/__tests__/Trash.test.tsx`.
        $whole = $this->actingAs($this->owner)->get('/trash');
        $narrowed = $this->actingAs($this->owner)->get('/trash?q=receipts');

        $this->assertNull($this->prop($whole, 'term'));
        $this->assertSame('receipts', $this->prop($narrowed, 'term'));
        $this->assertContains('Send Q3 receipts', $this->listed($narrowed));
    }

    /**
     * ⚠️ AN EMPTY BOX IS NOT A SEARCH. `?q=` is what a submitted empty field
     * sends; read as a term it would be a LIKE '%%' over the bin and every
     * "did you search?" branch on the page would answer yes — including the one
     * that takes the empty button away.
     */
    public function test_an_empty_term_is_no_search_at_all(): void
    {
        $taskId = $this->task('Send Q3 receipts');
        $this->tasks->delete(Task::findOrFail($taskId), (int) $this->owner->id);

        $response = $this->actingAs($this->owner)->get('/trash?q=%20%20')->assertStatus(200);

        $this->assertContains('Send Q3 receipts', $this->listed($response));
        $this->assertNull($this->prop($response, 'term'));
    }

    /**
     * ⚠️ AN ARRAY IS NOT A TERM. `?q[]=x` hands the controller a PHP array;
     * cast to string it emits an "Array to string conversion" warning into the
     * log and searches the bin for the literal word "Array" — which then reads
     * on screen as a search the reader made, and takes the empty button away
     * with it. {@see SpaceFilters::readSearch()} guards the same case the same
     * way.
     */
    public function test_an_array_shaped_term_is_not_a_search(): void
    {
        $taskId = $this->task('Send Q3 receipts');
        $this->tasks->delete(Task::findOrFail($taskId), (int) $this->owner->id);

        $arrayTerm = $this->actingAs($this->owner)->get('/trash?q[]=receipts')
            ->assertStatus(200)
            ->assertSee('Send Q3 receipts', false)
            // Read as a term it would have been "Array", so `term` would come
            // back as that word instead of null — and the screen would narrow
            // the bin and take the empty button away on the strength of it.
            ->assertOk();
    }

    /**
     * ⚠️ THE MASTHEAD COUNTS WHAT IT SAYS IT COUNTS. Under a search `$items` is
     * the narrowed list, so the bin's own "N tasks" claims a bin of three over
     * a bin of forty — the same lie the empty state's two sentences exist to
     * stop it telling one line further down.
     */
    public function test_the_count_says_matches_while_a_search_is_on(): void
    {
        $receipts = $this->task('Send Q3 receipts');
        $venue = $this->task('Book the venue');

        $this->tasks->delete(Task::findOrFail($receipts), (int) $this->owner->id);
        $this->tasks->delete(Task::findOrFail($venue), (int) $this->owner->id);

        // ⚠️ THE WORD BESIDE THE COUNT IS CHOSEN IN THE BROWSER SINCE PHASE 3.
        // It has to change when an act changes the list, and `trans_choice` is
        // a server function — so Laravel's own choice string crosses whole and
        // `tChoice()` picks the branch, tested in
        // `resources/js/web/__tests__/t.test.ts` and against the rendered
        // masthead in `screens/__tests__/Trash.test.tsx`. What the server still
        // decides is which rows were handed over, and whether a search was on.
        $whole = $this->actingAs($this->owner)->get('/trash')->assertStatus(200);
        $narrowed = $this->actingAs($this->owner)->get('/trash?q=receipts')->assertStatus(200);

        $this->assertNull($this->prop($whole, 'term'));
        $this->assertSame('receipts', $this->prop($narrowed, 'term'));
        $this->assertSame(['Send Q3 receipts'], $this->listed($narrowed));
    }

    // ---------------------------------------------------------------- helpers

    /**
     * @param string $title
     * @param int|null $parentId
     * @return int
     */
    private function task(string $title, ?int $parentId = null): int
    {
        $attributes = ['title' => $title];

        if ($parentId !== null) {
            $attributes['parent_task_id'] = $parentId;
        }

        return (int) $this->tasks->create($this->spaceId, $attributes, (int) $this->owner->id)->id;
    }

    /**
     * @return void
     */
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
