<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Services\TaskAccessService;
use App\Services\TaskBulkService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * One act, applied to many tasks.
 *
 * ⚠️ THE WHOLE POINT IS WHAT IT REFUSES PER TASK. A selection comes off one
 * screen and may sit on boards the reader holds different roles on — My tasks
 * lists work from every board theirs is on — so the interesting cases are all
 * the ones where the batch is not uniform:
 *
 *  - a row on a board they only READ must be refused without refusing the rest;
 *  - an id they cannot see at all must be indistinguishable from one that does
 *    not exist, which is the product's 404-not-403 rule in a shape a batch can
 *    carry;
 *  - a parent and its own child selected together must not be counted twice,
 *    because a delete takes the whole subtree;
 *  - and none of it may reach a second copy of the rules: every act here is a
 *    TaskService call, so a done section still completes what is moved into it.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/BulkActionTest.php
 */
final class BulkActionTest extends TestCase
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
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskService $tasks;
    private TaskSpaceService $spaces;

    private User $owner;
    private User $reader;
    private int $spaceId = 0;
    private int $readOnlySpaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = app(TaskService::class);

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->reader = $this->admin('reader', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;

        // A board the owner may READ and not write: the row that has to be
        // refused while everything around it goes through.
        $this->readOnlySpaceId = (int) $this->spaces->create(['name' => 'Comms'], (int) $this->reader->id)->id;
        DB::table('space_members')->insert([
            'space_id' => $this->readOnlySpaceId,
            'user_id' => (int) $this->owner->id,
            'role' => 'viewer',
        ]);

        $this->access->flush();
    }

    // ------------------------------------------------------------- the acts

    public function test_completing_a_selection_closes_all_of_it(): void
    {
        $ids = $this->tasksNamed(['One', 'Two', 'Three']);

        $result = $this->bulk($ids, TaskBulkService::COMPLETE);

        $this->assertSame(3, $result['done']);
        $this->assertSame(0, $result['refused']);

        foreach ($ids as $id) {
            $this->assertNotNull(Task::find($id)->completed_at);
        }
    }

    /**
     * Already closed is not an error and not a skip: the reader asked for an
     * end state, and it holds for every row they picked.
     */
    public function test_a_task_already_closed_is_still_counted(): void
    {
        $ids = $this->tasksNamed(['One', 'Two']);
        $this->tasks->complete(Task::find($ids[0]), (int) $this->owner->id);

        $this->assertSame(2, $this->bulk($ids, TaskBulkService::COMPLETE)['done']);
    }

    public function test_reopening_a_selection_opens_all_of_it(): void
    {
        $ids = $this->tasksNamed(['One', 'Two']);
        $this->bulk($ids, TaskBulkService::COMPLETE);

        $this->assertSame(2, $this->bulk($ids, TaskBulkService::REOPEN)['done']);
        $this->assertNull(Task::find($ids[0])->completed_at);
    }

    /**
     * ⚠️ ONLY the priority. update() fills what it is handed and leaves the
     * rest, so a bulk edit must not carry a whole task back — anything changed
     * between the page load and the click would be overwritten with what the
     * page happened to be showing.
     */
    public function test_a_priority_is_set_without_touching_anything_else(): void
    {
        $ids = $this->tasksNamed(['One', 'Two']);
        DB::table('tasks')->where('id', $ids[0])->update(['due_date' => '2030-01-01']);

        $this->assertSame(2, $this->bulk($ids, TaskBulkService::PRIORITY, ['priority' => 'urgent'])['done']);

        $first = Task::find($ids[0]);
        $this->assertSame('urgent', $first->priority);
        $this->assertSame('2030-01-01', $first->due_date->format('Y-m-d'));
        $this->assertSame('One', $first->title);
    }

    public function test_a_selection_gets_one_deadline_and_can_lose_it(): void
    {
        $ids = $this->tasksNamed(['One', 'Two']);
        DB::table('tasks')->where('id', $ids[0])->update(['start_date' => '2030-06-01', 'due_time' => '09:00']);

        $this->assertSame(2, $this->bulk($ids, TaskBulkService::DUE, ['due_date' => '2030-05-01'])['done']);
        $first = Task::find($ids[0]);
        $this->assertSame('2030-05-01', $first->due_date->format('Y-m-d'));
        // A start after the new deadline collapses onto it.
        $this->assertSame('2030-05-01', $first->start_date->format('Y-m-d'));
        $this->assertSame('2030-05-01', Task::find($ids[1])->due_date->format('Y-m-d'));

        $this->assertSame(2, $this->bulk($ids, TaskBulkService::DUE, ['due_date' => null])['done']);
        $this->assertNull(Task::find($ids[0])->due_date);
        $this->assertNull(Task::find($ids[0])->due_time);
    }

    public function test_a_deadline_must_be_named_and_be_a_day(): void
    {
        $ids = $this->tasksNamed(['One']);

        foreach ([[], ['due_date' => 'tomorrow']] as $arguments) {
            $this->actingAs($this->owner)
                ->postJson('/items/bulk', ['task_ids' => $ids, 'action' => TaskBulkService::DUE] + $arguments)
                ->assertStatus(422);
        }
    }

    public function test_a_selection_can_be_given_to_one_person(): void
    {
        $ids = $this->tasksNamed(['One', 'Two']);
        DB::table('space_members')->insert([
            'space_id' => $this->spaceId,
            'user_id' => (int) $this->reader->id,
            'role' => 'editor',
        ]);
        $this->access->flush();

        $this->assertSame(2, $this->bulk($ids, TaskBulkService::ASSIGN, [
            'assigned_to' => (int) $this->reader->id,
        ])['done']);

        $this->assertSame((int) $this->reader->id, (int) Task::find($ids[0])->assigned_to);
    }

    /**
     * "Nobody" is an answer, and unassigning a batch is one of the two most
     * likely bulk edits there are.
     */
    public function test_a_selection_can_be_given_to_nobody(): void
    {
        $ids = $this->tasksNamed(['One']);
        $this->tasks->assign(Task::find($ids[0]), (int) $this->owner->id, (int) $this->owner->id);

        $this->assertSame(1, $this->bulk($ids, TaskBulkService::ASSIGN, ['assigned_to' => null])['done']);
        $this->assertNull(Task::find($ids[0])->assigned_to);
    }

    /**
     * ⚠️ ASSIGNMENT STILL DOES NOT GRANT ACCESS. The invariant is the service's
     * and a batch must not be a way round it — one refusal, and the rest of the
     * selection goes through.
     */
    public function test_a_batch_cannot_assign_to_somebody_who_cannot_see_the_board(): void
    {
        $ids = $this->tasksNamed(['One', 'Two']);

        $result = $this->bulk($ids, TaskBulkService::ASSIGN, ['assigned_to' => (int) $this->reader->id]);

        $this->assertSame(0, $result['done']);
        $this->assertSame(2, $result['refused']);
        $this->assertNotNull($result['reason']);
        $this->assertNull(Task::find($ids[0])->assigned_to);
    }

    public function test_a_selection_moves_to_one_section_in_the_order_it_was_picked(): void
    {
        $ids = $this->tasksNamed(['One', 'Two', 'Three']);
        $section = $this->section('In progress');

        $this->assertSame(3, $this->bulk($ids, TaskBulkService::SECTION, ['section_id' => $section])['done']);

        // Picked in reverse, so this cannot pass on the creation order.
        $reordered = [$ids[2], $ids[0], $ids[1]];
        $this->bulk($reordered, TaskBulkService::SECTION, ['section_id' => $section]);

        $landed = Task::inSpace($this->spaceId)
            ->whereIn('tasks.id', $reordered)
            ->orderBy('link_rank')->orderBy('tasks.id')
            ->pluck('tasks.id')->map(fn ($id): int => (int) $id)->all();

        $this->assertSame($reordered, $landed);
    }

    /**
     * ⚠️ THE SAME RULE A DRAG FOLLOWS. Every act here is a TaskService call, so
     * a done section still completes what is moved into it — a bulk path with
     * its own UPDATE would be the one place that quietly did not.
     */
    public function test_moving_a_selection_into_a_done_section_closes_it(): void
    {
        $ids = $this->tasksNamed(['One', 'Two']);
        $done = $this->section('Done', true);

        $this->bulk($ids, TaskBulkService::SECTION, ['section_id' => $done]);

        $this->assertNotNull(Task::find($ids[0])->completed_at);
        $this->assertNotNull(Task::find($ids[1])->completed_at);
    }

    /**
     * ⚠️ A SKIP, NOT A REFUSAL. A sub-task is drawn under its parent on every
     * screen and never as a card, so moving one between sections is a write
     * with nothing to show for it — and a control whose effect is invisible is
     * worse than one that says it passed the row by.
     */
    public function test_a_sub_task_is_passed_over_by_a_section_move(): void
    {
        $parent = $this->tasksNamed(['Parent'])[0];
        $child = (int) $this->tasks->create(
            $this->spaceId,
            ['title' => 'Child', 'parent_task_id' => $parent],
            (int) $this->owner->id
        )->id;

        $result = $this->bulk([$parent, $child], TaskBulkService::SECTION, [
            'section_id' => $this->section('In progress'),
        ]);

        $this->assertSame(1, $result['done']);
        $this->assertSame(1, $result['skipped']);
        $this->assertSame(0, $result['refused']);
        $this->assertNull(Task::find($child)->section_id);
    }

    public function test_deleting_a_selection_puts_all_of_it_in_the_bin(): void
    {
        $ids = $this->tasksNamed(['One', 'Two']);

        $this->assertSame(2, $this->bulk($ids, TaskBulkService::DELETE)['done']);
        $this->assertSame(0, Task::whereIn('id', $ids)->count());
    }

    /**
     * ⚠️ A DELETE TAKES THE WHOLE SUBTREE, so a parent and one of its own
     * children selected together is ONE delete and one no-op. Counting the
     * child as skipped would say something false — from the reader's side it
     * is gone — and deleting it a second time would record a second event for
     * a task that was already in the bin.
     */
    public function test_a_child_selected_beside_its_parent_is_not_deleted_twice(): void
    {
        $parent = $this->tasksNamed(['Parent'])[0];
        $child = (int) $this->tasks->create(
            $this->spaceId,
            ['title' => 'Child', 'parent_task_id' => $parent],
            (int) $this->owner->id
        )->id;

        // ⚠️ COUNTED, because the tally alone cannot tell the two apart: a
        // second delete of an already-binned task answers the same "done" and
        // only writes `deleted_at` again. On a selection holding a whole tree
        // that is one redundant write per node.
        $stamps = 0;
        DB::listen(function ($query) use (&$stamps): void {
            if (preg_match('/^update .*tasks.*deleted_at/is', $query->sql) === 1) {
                $stamps++;
            }
        });

        $result = $this->bulk([$parent, $child], TaskBulkService::DELETE);

        $this->assertSame(2, $result['done']);
        $this->assertSame(0, $result['skipped']);
        $this->assertSame(0, Task::whereIn('id', [$parent, $child])->count());
        $this->assertSame(
            2,
            $stamps,
            'the child was binned a second time by its own turn in the selection'
        );
    }

    /**
     * ⚠️ A REFUSED DELETE MUST TAKE NOTHING WITH IT. The register of "already
     * gone with an ancestor" used to be filled from a walk taken BEFORE the
     * delete — so a delete the service then refused still marked every
     * descendant as gone, and a child sitting in the same selection was
     * counted `done` while it was still on the board.
     */
    public function test_a_refused_delete_does_not_count_its_children_as_gone(): void
    {
        $parent = (int) $this->tasks->create(
            $this->readOnlySpaceId,
            ['title' => 'Theirs'],
            (int) $this->reader->id
        )->id;
        $child = (int) $this->tasks->create(
            $this->readOnlySpaceId,
            ['title' => 'Their sub-task', 'parent_task_id' => $parent],
            (int) $this->reader->id
        )->id;

        // The owner may READ this board and not write it, so both deletes are
        // refused — and neither may be reported as having happened.
        $result = $this->bulk([$parent, $child], TaskBulkService::DELETE);

        $this->assertSame(0, $result['done'], 'a refused delete was reported as done');
        $this->assertSame(2, $result['refused']);
        $this->assertNotNull(Task::find($parent));
        $this->assertNotNull(Task::find($child));
    }

    // ------------------------------------------------- what a batch refuses

    /**
     * ⚠️ ONE ROW OUT OF REACH MUST NOT REFUSE THE REST. All-or-nothing here
     * would mean a reader whose selection happens to include one task from a
     * board they only read cannot act on any of it.
     */
    public function test_a_row_on_a_read_only_board_is_refused_and_the_rest_goes_through(): void
    {
        $mine = $this->tasksNamed(['Mine', 'Also mine']);
        $theirs = (int) $this->tasks->create(
            $this->readOnlySpaceId,
            ['title' => 'Theirs'],
            (int) $this->reader->id
        )->id;

        $result = $this->bulk(array_merge($mine, [$theirs]), TaskBulkService::COMPLETE);

        $this->assertSame(2, $result['done']);
        $this->assertSame(1, $result['refused']);
        $this->assertNotNull($result['reason']);

        $this->assertNotNull(Task::find($mine[0])->completed_at);
        $this->assertNull(Task::find($theirs)->completed_at);
    }

    /**
     * ⚠️ THE 404-NOT-403 RULE, in a shape a batch can carry. "Skipped" is the
     * same answer for an id that never existed, one deleted in another tab, and
     * one on a board the reader cannot see — so the tally discloses nothing
     * about which it was.
     */
    public function test_an_id_the_reader_cannot_see_is_skipped_rather_than_fatal(): void
    {
        $mine = $this->tasksNamed(['Mine']);
        $invisible = (int) $this->tasks->create(
            (int) $this->spaces->create(['name' => 'Private'], (int) $this->reader->id)->id,
            ['title' => 'Not for you'],
            (int) $this->reader->id
        )->id;
        $this->access->flush();

        $result = $this->bulk(array_merge($mine, [$invisible, 999999]), TaskBulkService::COMPLETE);

        $this->assertSame(1, $result['done']);
        $this->assertSame(2, $result['skipped']);
        $this->assertSame(0, $result['refused'], 'a skip must not read as a refusal');
        $this->assertNull(Task::find($invisible)->completed_at);
    }

    public function test_the_same_id_twice_is_acted_on_once(): void
    {
        $ids = $this->tasksNamed(['One']);

        $this->assertSame(1, $this->bulk([$ids[0], $ids[0]], TaskBulkService::COMPLETE)['done']);
    }

    /**
     * A refusal about the CALL rather than about a task. Both of these are 422:
     * there is nothing partial to report.
     */
    public function test_an_act_this_endpoint_does_not_have_is_refused(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/items/bulk', [
                'task_ids' => $this->tasksNamed(['One']),
                'action' => 'shred',
            ])
            ->assertStatus(422);
    }

    public function test_a_batch_above_the_cap_is_refused_before_anything_is_written(): void
    {
        $ids = $this->tasksNamed(['One']);
        $padded = array_merge($ids, range(100000, 100000 + TaskBulkService::MAX));

        $this->actingAs($this->owner)
            ->postJson('/items/bulk', [
                'task_ids' => $padded,
                'action' => TaskBulkService::COMPLETE,
            ])
            ->assertStatus(422);

        $this->assertNull(Task::find($ids[0])->completed_at);
    }

    public function test_a_call_naming_no_tasks_is_refused(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/items/bulk', ['task_ids' => [], 'action' => TaskBulkService::COMPLETE])
            ->assertStatus(422);
    }

    /**
     * ⚠️ ABSENT AND NULL HAVE TO BE DIFFERENT THINGS. "Nobody" is an answer, so
     * the key may be null — but a payload that simply forgot it must not read
     * as "give all of these to nobody", which is a destructive answer to a
     * question nobody asked. Same rule ReparentRequest states for
     * parent_task_id.
     */
    public function test_assigning_without_naming_anybody_is_refused_rather_than_unassigning(): void
    {
        $ids = $this->tasksNamed(['One']);
        $this->tasks->assign(Task::find($ids[0]), (int) $this->owner->id, (int) $this->owner->id);

        $this->actingAs($this->owner)
            ->postJson('/items/bulk', ['task_ids' => $ids, 'action' => TaskBulkService::ASSIGN])
            ->assertStatus(422);

        $this->assertSame((int) $this->owner->id, (int) Task::find($ids[0])->assigned_to);

        // And an explicit null still unassigns.
        $this->assertSame(1, $this->bulk($ids, TaskBulkService::ASSIGN, ['assigned_to' => null])['done']);
        $this->assertNull(Task::find($ids[0])->assigned_to);
    }

    public function test_moving_without_naming_a_section_is_refused_rather_than_emptying(): void
    {
        $ids = $this->tasksNamed(['One']);
        $section = $this->section('In progress');
        $this->bulk($ids, TaskBulkService::SECTION, ['section_id' => $section]);

        $this->actingAs($this->owner)
            ->postJson('/items/bulk', ['task_ids' => $ids, 'action' => TaskBulkService::SECTION])
            ->assertStatus(422);

        $this->assertSame($section, (int) DB::table('space_links')
            ->where('task_id', $ids[0])
            ->where('space_id', $this->spaceId)
            ->value('section_id'));
    }

    /**
     * ⚠️ THE CAP IS ON THE PAYLOAD AS WELL AS ON THE WORK. The service checks
     * it after array_unique, so without a rule here a hundred thousand copies
     * of one id paid for a hundred thousand `integer` checks before the cap saw
     * a single task and let it through.
     */
    public function test_a_payload_of_duplicates_is_refused_at_the_door(): void
    {
        $ids = $this->tasksNamed(['One']);

        $this->actingAs($this->owner)
            ->postJson('/items/bulk', [
                'task_ids' => array_fill(0, TaskBulkService::MAX + 1, $ids[0]),
                'action' => TaskBulkService::COMPLETE,
            ])
            ->assertStatus(422);

        $this->assertNull(Task::find($ids[0])->completed_at);
    }

    /**
     * ⚠️ update() fills whatever it is handed, so an unchecked priority would
     * be written into the column and drawn as a chip nobody has a colour for.
     */
    public function test_a_priority_that_is_not_one_is_refused(): void
    {
        $ids = $this->tasksNamed(['One']);

        $this->actingAs($this->owner)
            ->postJson('/items/bulk', [
                'task_ids' => $ids,
                'action' => TaskBulkService::PRIORITY,
                'priority' => 'catastrophic',
            ])
            ->assertStatus(422);

        $this->assertNotSame('catastrophic', Task::find($ids[0])->priority);
    }

    /**
     * The route is `,edit`-gated like every other write in the product, and the
     * gate is the middleware rather than anything in the service.
     */
    /**
     * ⚠️ IT WAS "A VIEW-ONLY ADMIN", AND THE ROLE THAT MAKES ONE IS THE BOARD'S.
     * The module grants are gone — `Directory::editorIds()` answers the viewers,
     * because reaching this product means you may edit what you have been
     * granted — so the person this endpoint has to refuse is somebody holding
     * VIEWER on the board the selection is on. The refusal itself is unchanged
     * and still the service's.
     */
    public function test_a_board_viewer_is_refused_row_by_row(): void
    {
        $ids = $this->tasksNamed(['One']);
        $viewer = $this->admin('viewer', []);

        $this->spaces->addMember(
            \App\Models\Space::findOrFail($this->spaceId),
            (int) $viewer->id,
            \App\Models\SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );

        $this->access->flush();

        // ⚠️ 200, AND NOTHING DONE — which is this endpoint's shape rather than
        // a hole. A bulk act reports PER ROW: `done`, `skipped` and `refused`,
        // with the reason the service gave, because a selection can span boards
        // the reader holds different roles on and refusing the whole request
        // would throw away the rows they may act on. The refusal is still a
        // refusal; it is just counted rather than thrown.
        $this->actingAs($viewer)
            ->postJson('/items/bulk', [
                'task_ids' => $ids,
                'action' => TaskBulkService::COMPLETE,
            ])
            ->assertStatus(200)
            ->assertJson(['done' => 0, 'refused' => 1]);

        $this->assertNull(Task::find($ids[0])->completed_at);
    }

    // ------------------------------------------------------------- the screen

    /**
     * ⚠️ SELECTION IS A MODE, NOT A COLUMN. The box that picks a row stands in
     * place of the grip that drags it and the tick that closes it, in the cell
     * those two already share — three controls down the left of every name is a
     * cell nobody reads at a glance, and two of the three mean nothing at any
     * one moment.
     *
     * The switch is in EVERY section head, so a reader deciding to act on
     * several rows never has to leave them to reach it.
     *
     * ⚠️ PREMISE DIED WITH THE BLADE PAGE. There is no `bulk`-anything key
     * anywhere on the wire — grepped across `props.ts` and every method
     * `MineScreen`/`MineWire` build a response from — because selection is a
     * MODE the client holds entirely in its own state
     * (`resources/js/web/app/mine/useMineSelection.ts`) over rows and
     * dictionaries (`tasks`, `people`, `sections`) this response already
     * carries for other reasons. `data-select`/`data-bulk-toggle`/
     * `data-bulk-all`/`#tasks-bulk-bar`/`data-bulk="…"`/`data-bulk-field="…"`
     * are all DOM detail with nothing behind them to convert onto.
     *
     * Covered, exactly, by
     * `resources/js/ui/app/mine/__tests__/MineBulkBar.test.tsx` (the bar
     * itself: complete/reopen/delete light up once something is picked, the
     * priority/assignee/section pickers), and
     * `resources/js/ui/app/mine/__tests__/MineBulkToggle.test.tsx` (the
     * toggle) and `resources/js/web/app/mine/__tests__/useMineSelection.test.ts`
     * (the mode itself, and per-row selectability).
     */
    public function test_the_list_offers_a_selection_mode_and_a_bar_to_act_from(): void
    {
        $this->markTestSkipped(
            'Selection is client-only state with no wire representation at all — nothing to convert onto. '
            . 'Covered by resources/js/ui/app/mine/__tests__/MineBulkBar.test.tsx, '
            . 'MineBulkToggle.test.tsx and resources/js/web/app/mine/__tests__/useMineSelection.test.ts.'
        );
    }

    /**
     * ⚠️ ONE SWITCH, IN THE TOOLBAR. It used to be drawn in every section head,
     * which put the same button down the page in the one strip whose job is the
     * section's own name, fold and grip — and the mode it turns on is page-wide
     * either way, so the copies were never telling the reader anything the first
     * one had not.
     *
     * The count is what this pins: `1`, not `>= 1`. A partial that kept its own
     * copy while the toolbar grew one is exactly the regression, and it would
     * satisfy every "contains" assertion above.
     *
     * ⚠️ PREMISE DIED WITH THE BLADE PAGE, for the same reason as {@see
     * self::test_the_list_offers_a_selection_mode_and_a_bar_to_act_from()}:
     * "drawn once" and "in the toolbar, before the list" are facts about
     * React's component TREE (one `<MineBulkToggle>` in `Toolbar.tsx`, never
     * one per `MineSectionHead`), which no prop count or ordering can
     * restate — a JSON response has no "toolbar" and no "before". Covered,
     * exactly, by `resources/js/ui/app/mine/__tests__/MineBulkToggle.test.tsx`
     * and by `Toolbar.tsx` mounting the component once by construction rather
     * than once per section.
     */
    public function test_the_selection_switch_is_drawn_once_and_in_the_toolbar(): void
    {
        $this->markTestSkipped(
            'Component-tree placement ("drawn once", "in the toolbar before the list") has no wire equivalent. '
            . 'Covered by resources/js/ui/app/mine/__tests__/MineBulkToggle.test.tsx.'
        );
    }

    /**
     * ⚠️ THE OTHER THREE VIEWS HAVE NOTHING TO TICK. The switch turns on a mode
     * the list draws; on a board, a calendar or a timeline it would be a control
     * that changes nothing on screen.
     *
     * ⚠️ RE-AUDITED (coordinator follow-up) AND PREMISE DIED, the same way as
     * this file's own bulk-selection pair above: `data-bulk-toggle` is
     * client-only DOM with no wire representation on ANY view, board
     * included — the old `assertStringNotContainsString` over `getContent()`
     * was VACUOUS, since the string could never have appeared regardless of
     * which view answered. `MineBulkToggle` is imported and mounted only
     * inside `resources/js/web/app/mine/ListHost.tsx` (never `BoardHost.tsx`
     * /`CalendarHost.tsx`/`AgendaHost.tsx`) — a component-tree fact with
     * nothing on the wire to convert onto.
     */
    public function test_the_board_view_offers_no_selection_switch(): void
    {
        $this->markTestSkipped(
            'Selection is client-only state with no wire representation on any view — nothing to convert onto. '
            . 'MineBulkToggle mounts only inside resources/js/web/app/mine/ListHost.tsx, never BoardHost.tsx. '
            . 'Covered by resources/js/ui/app/mine/__tests__/MineBulkToggle.test.tsx.'
        );
    }

    /**
     * ⚠️ EVERY WIDTH IS A CLASS NOW. They were nth-child(2) through
     * nth-child(5) — a width bound to a column's PLACE — so a column added or
     * removed at either end silently handed each of them to its neighbour.
     * Selection turned out to be a mode rather than a column, but the fragility
     * was real either way.
     *
     * ⚠️ RE-PREMISED AT THE FLIP. The heading plan `list.blade.php` drew as
     * `<th class="tasks-col-…">` is `columns` now — `MineScreen::columns()`
     * (see `tests/Tasks/BoardSortTest.php`'s own conversion of the sibling
     * ordering file for the same prop) — one entry per heading, `class`
     * carrying the identical string this used to search the page for.
     *
     * ⚠️ THE INLINE SECTION PICKER ITSELF HAS NO PER-ROW PROP: `tasks-section-
     * pick`/`data-inline="section"` are `MineListRow.tsx`'s own DOM, gated on
     * `pickerSpaceId` matching the row's board — converted onto that key,
     * which names the one board whose rows draw a LIVE picker rather than a
     * read-only label.
     */
    public function test_every_column_carries_its_own_name_rather_than_its_position(): void
    {
        // A row, because half of what this checks is no longer a column: the
        // section picker lives in the name cell and only exists where a task
        // does.
        $this->tasksNamed(['One']);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=list')
            ->assertOk()
            ->inertiaProps();

        $classes = array_column($props['columns'], 'class');

        foreach (['tasks-col-name', 'tasks-col-labels', 'tasks-col-assignee', 'tasks-col-due', 'tasks-col-priority'] as $class) {
            $this->assertContains($class, $classes, "no {$class} column in the plan.");
        }

        // ⚠️ AND `section` IS NOT ONE OF THEM ANY MORE. It repeated a select
        // down every row to state what the section HEADING the row sits under
        // already says, and it cost the task name a fifth of the table to do
        // it. The picker is an icon in the name cell; a `tasks-col-section`
        // entry in the plan would be a heading over nothing.
        $this->assertNotContains('tasks-col-section', $classes);

        // The control itself is still there, and still a real picker: this is
        // the reader's own board, which is the one `pickerSpaceId` names —
        // the fact that turns the section/people cells into live editors
        // rather than read-only labels.
        $this->assertSame($this->spaceId, $props['pickerSpaceId']);
    }

    /**
     * A board this reader may only read offers nothing to pick and no way into
     * the mode: every bulk act is a write.
     *
     * ⚠️ RE-PREMISED. `data-select`/`data-bulk-toggle`/`#tasks-bulk-bar` are
     * DOM with no wire behind them (see this file's own conversion note on
     * {@see self::test_the_list_offers_a_selection_mode_and_a_bar_to_act_from()}),
     * but the FACT that gates every one of them client-side — every bulk act
     * is a write — is `canEdit`, the identical page-wide flag
     * `window.TASKS_CAN_EDIT` used to restate. "Theirs" is still drawn either
     * way: a read-only board still shows its own work, only without a way to
     * act on it in bulk.
     */
    public function test_a_board_the_reader_only_reads_offers_no_selection_at_all(): void
    {
        $this->tasksNamed(['Mine']);
        $this->tasks->create(
            $this->readOnlySpaceId,
            ['title' => 'Theirs'],
            (int) $this->reader->id
        );

        $readOnly = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->readOnlySpaceId . '?view=list')
            ->assertOk()
            ->inertiaProps();

        $this->assertFalse($readOnly['canEdit'], 'a board the reader only reads must not carry the flag every bulk act is gated on.');
        $this->assertContains('Theirs', array_column($readOnly['tasks'], 'title'), 'the row is still drawn; only acting on it in bulk is refused.');

        // And on their own board the flag is true.
        $own = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=list')
            ->assertOk()
            ->inertiaProps();

        $this->assertTrue($own['canEdit']);
        $this->assertContains('Mine', array_column($own['tasks'], 'title'));
    }

    /**
     * ⚠️ Which board a row is from, so the bar can keep its two option-driven
     * menus shut until every picked row belongs to the one they were built
     * from. My tasks lists rows from several.
     *
     * ⚠️ RE-PREMISED. `data-space-id`/`data-bulk-space` are two DOM copies of
     * one wire fact — `MineTaskRow.spaceId` — which is what the client reads
     * to decide whether a selection spans more than one board (see
     * `resources/js/ui/app/mine/__tests__/MineBulkBar.test.tsx`'s own "shut
     * the moment the selection spans more than one board" case).
     */
    public function test_every_row_says_which_board_it_is_from(): void
    {
        $ids = $this->tasksNamed(['One']);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=list')
            ->assertOk()
            ->inertiaProps();

        $rowsById = array_column($props['tasks'], null, 'id');

        $this->assertSame($this->spaceId, $rowsById[$ids[0]]['spaceId'] ?? null);
    }

    // ------------------------------------------------------------- fixtures

    /**
     * The endpoint, as the reader's own board's owner.
     *
     * @param array<int, int> $ids
     * @param string $action
     * @param array<string, mixed> $arguments
     * @return array{done: int, skipped: int, refused: int, reason: ?string}
     */
    private function bulk(array $ids, string $action, array $arguments = []): array
    {
        $body = $this->actingAs($this->owner)
            ->postJson('/items/bulk', array_merge(
                ['task_ids' => $ids, 'action' => $action],
                $arguments
            ))
            ->assertStatus(200)
            ->json();

        return [
            'done' => (int) $body['done'],
            'skipped' => (int) $body['skipped'],
            'refused' => (int) $body['refused'],
            'reason' => $body['reason'] ?? null,
        ];
    }

    /**
     * @param array<int, string> $titles
     * @return array<int, int>
     */
    private function tasksNamed(array $titles): array
    {
        return array_map(
            fn (string $title): int => (int) $this->tasks
                ->create($this->spaceId, ['title' => $title], (int) $this->owner->id)->id,
            $titles
        );
    }

    /**
     * @param string $name
     * @param bool $completes
     * @return int
     */
    private function section(string $name, bool $completes = false): int
    {
        return (int) DB::table('sections')->insertGetId([
            'space_id' => $this->spaceId,
            'name' => $name,
            'is_done_section' => $completes,
        ]);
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
