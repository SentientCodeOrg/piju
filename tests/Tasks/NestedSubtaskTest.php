<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Space;
use App\Services\Ordering\Rank;
use App\Services\Ordering\RankOrder;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskRuleViolation;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TaskTree;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Sub-tasks nest.
 *
 * They were one level deep, which made "the children" a single
 * `where('parent_task_id', $id)` everywhere it appeared. Every one of those
 * places is now asking about a SUBTREE, and the ones that matter are the ones
 * where getting it wrong is silent:
 *
 *  - a delete that walks one level leaves grandchildren alive inside a task
 *    that is gone — present in every count, reachable from nothing;
 *  - a cross-space move that walks one level leaves them in a space their
 *    parent has left, where the next write against them is refused for a rule
 *    nobody broke;
 *  - a reparent with no cycle check makes a ring with no top-level task in it:
 *    invisible on every screen, and impossible to delete, because deleting its
 *    parent is deleting itself.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/NestedSubtaskTest.php
 */
final class NestedSubtaskTest extends TestCase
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
        // Every create goes through TaskService::insert(), which writes the
        // task's kind — so this is needed wherever `tasks` is.
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        // The drawer payload asks a board for its own fields on every open,
        // so the tables have to exist wherever a task is read.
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
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskTree $tree;

    private User $owner;
    private int $spaceId = 0;
    private int $otherSpaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = app(TaskService::class);
        $this->tree = app(TaskTree::class);

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->otherSpaceId = (int) $this->spaces->create(['name' => 'Comms'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    public function test_a_sub_task_may_have_sub_tasks_of_its_own(): void
    {
        $chain = $this->chain(3);

        $this->assertSame($chain[0], (int) Task::find($chain[1])->parent_task_id);
        $this->assertSame($chain[1], (int) Task::find($chain[2])->parent_task_id);
        $this->assertSame(2, $this->tree->depthOf($chain[2]));
    }

    /**
     * ⚠️ The limit is what makes every walk in TaskTree bounded. Unlimited
     * nesting is not a feature anybody asks for by name; it is what you get by
     * forgetting to choose a number.
     */
    public function test_nesting_stops_at_the_limit(): void
    {
        $chain = $this->chain(TaskTree::MAX_DEPTH);

        $this->expectException(TaskRuleViolation::class);

        $this->tasks->create($this->spaceId, [
            'title' => 'One too deep',
            'parent_task_id' => end($chain),
        ], (int) $this->owner->id);
    }

    public function test_the_whole_subtree_is_found_at_any_depth(): void
    {
        $chain = $this->chain(4);

        $this->assertSame(array_slice($chain, 1), $this->tree->descendantIds($chain[0]));
        $this->assertSame([], $this->tree->descendantIds(end($chain)));
    }

    /**
     * ⚠️ THE BULK ANSWER TO depthOf(), and it must agree with it exactly.
     *
     * depthOf() climbs one row's ancestors a query at a time, which is ruinous
     * in a loop: the "make this a sub-task" picker asked it two hundred times
     * and paid a thousand round trips to draw one menu. depthMap() answers for
     * the whole space from a single query — so the two must never disagree,
     * because the picker offers what the endpoint will accept.
     */
    public function test_the_depth_map_says_what_walking_each_row_would_say(): void
    {
        $chain = $this->chain(4);
        // A second branch, so the memoisation has a shared prefix to reuse and
        // a root that is not the first one it met.
        $sibling = $this->tasks->create($this->spaceId, [
            'title' => 'Other branch',
            'parent_task_id' => $chain[1],
        ], (int) $this->owner->id);
        $lonely = $this->tasks->create($this->spaceId, ['title' => 'No parent'], (int) $this->owner->id);

        $map = $this->tree->depthMap($this->spaceId);

        foreach (array_merge($chain, [(int) $sibling->id, (int) $lonely->id]) as $id) {
            $this->assertSame(
                $this->tree->depthOf($id),
                $map[$id] ?? null,
                'depthMap disagreed with depthOf for task ' . $id
            );
        }

        $this->assertSame(0, $map[$chain[0]]);
        $this->assertSame(3, $map[$chain[3]]);
        $this->assertSame(2, $map[(int) $sibling->id]);
        $this->assertSame(0, $map[(int) $lonely->id]);
    }

    /**
     * ⚠️ A ring reports the cap, exactly as depthOf() does, so every write
     * against one is refused rather than letting the walk decide the answer.
     * Depth is capped on write, but a cycle can still exist in data — a bad
     * import, a hand-edited row.
     */
    public function test_the_depth_map_survives_a_cycle_in_the_data(): void
    {
        $chain = $this->chain(3);

        // Straight at the column: the product refuses to write this.
        DB::table('tasks')->where('id', $chain[0])->update(['parent_task_id' => $chain[2]]);

        $map = $this->tree->depthMap($this->spaceId);

        foreach ($chain as $id) {
            $this->assertSame(TaskTree::MAX_DEPTH, $map[$id] ?? null);
        }
    }

    /**
     * A deleted task is not in the map, and its children are read as roots
     * rather than inheriting a depth from a row nobody can see.
     */
    public function test_the_depth_map_ignores_deleted_rows(): void
    {
        $chain = $this->chain(3);

        DB::table('tasks')->where('id', $chain[0])->update(['deleted_at' => now()]);

        $map = $this->tree->depthMap($this->spaceId);

        $this->assertArrayNotHasKey($chain[0], $map);
        $this->assertSame(0, $map[$chain[1]] ?? null);
        $this->assertSame(1, $map[$chain[2]] ?? null);
    }

    /**
     * ⚠️ Deleting used to take the direct children only, which was right while
     * sub-tasks could not nest.
     */
    public function test_deleting_a_task_takes_its_grandchildren_too(): void
    {
        $chain = $this->chain(4);

        $this->tasks->delete(Task::find($chain[0]), (int) $this->owner->id);

        foreach ($chain as $id) {
            $this->assertNotNull(
                DB::table('tasks')->where('id', $id)->value('deleted_at'),
                "task {$id} was left alive inside a deleted parent"
            );
        }
    }

    /**
     * ⚠️ A sub-task lives in its parent's space — every parent check on write
     * depends on it. A move that took only the direct children would leave
     * grandchildren behind, and the next write against them would be refused
     * for a rule nobody broke.
     */
    public function test_moving_a_task_to_another_space_takes_the_whole_subtree(): void
    {
        $chain = $this->chain(4);

        $this->tasks->moveToSpace(Task::find($chain[0]), $this->otherSpaceId, (int) $this->owner->id);

        foreach ($chain as $id) {
            $this->assertSame(
                $this->otherSpaceId,
                (int) Task::find($id)->space_id,
                "task {$id} was left behind in the old space"
            );
        }
    }

    // --------------------------------------------- what the list's drags send

    /**
     * ⚠️ EVERY SHAPE THE LIST'S DRAGS POST, CAPTURED FROM A BROWSER.
     *
     * `list-dnd.js` had three call sites that named no place at all, from the
     * same sweep that missed web/menu/row.ts — see TaskMenuActionsTest's convert
     * tests for the rule, and `parentPayload()` for the wire. Two simply meant
     * "append" and had stopped saying so; the third passed `reparent()` the
     * ARGUMENTS OF A SIGNATURE THAT NO LONGER EXISTED — 3.6 step 4b dropped its
     * `position` parameter, so the INDEX arrived where the neighbours belong
     * and the PAIR arrived where the anchor does.
     *
     * ⚠️ WHICH IS WHY BOTH ITS BRANCHES ARE HERE. A number has no `.after_id`,
     * so a non-zero index left both neighbours `undefined` and
     * `JSON.stringify` dropped them: a bare `{parent_task_id}`, refused for
     * naming no place. At index 0 the number was FALSY instead, the pair went
     * out as `at`, and the refusal was a different one — "The selected at is
     * invalid". One defect, two answers, and a test that only carried one of
     * them would have called the fix proven.
     *
     * The bodies below are the ones the browser actually sent after the fix.
     */
    public static function listDragShapes(): array
    {
        return [
            // A row dropped ONTO a task row, and the indent/outdent buttons:
            // a parent named, no slot, so an end of the group.
            'nest on a row, or indent' => [['parent_task_id' => '@parent', 'at' => TaskService::AT_END], '@parent'],
            'outdent to the top level' => [['parent_task_id' => null, 'at' => TaskService::AT_END], null],
            // The child engine's drop, which names the pair it landed between.
            'drag between two siblings' => [['parent_task_id' => '@parent', 'after_id' => '@first', 'before_id' => '@second'], '@parent'],
            // ⚠️ AND AT THE HEAD OF THE GROUP, where `after_id` is null — the
            // index-0 case, the one that used to post an OBJECT as `at`.
            'drag to the head of a group' => [['parent_task_id' => '@parent', 'after_id' => null, 'before_id' => '@first'], '@parent'],
        ];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('listDragShapes')]
    public function test_every_shape_the_lists_drags_post_names_a_place(array $body, ?string $expected): void
    {
        $parent = $this->tasks->create($this->spaceId, ['title' => 'Parent'], (int) $this->owner->id);
        $first = $this->tasks->create($this->spaceId, [
            'title' => 'First child',
            'parent_task_id' => (int) $parent->id,
        ], (int) $this->owner->id);
        $second = $this->tasks->create($this->spaceId, [
            'title' => 'Second child',
            'parent_task_id' => (int) $parent->id,
        ], (int) $this->owner->id);
        $moved = $this->tasks->create($this->spaceId, ['title' => 'Moved'], (int) $this->owner->id);

        $names = [
            '@parent' => (int) $parent->id,
            '@first' => (string) $first->id,
            '@second' => (string) $second->id,
        ];

        $payload = [];

        foreach ($body as $key => $value) {
            $payload[$key] = is_string($value) && isset($names[$value]) ? $names[$value] : $value;
        }

        $this->actingAs($this->owner)
            ->postJson('/items/' . $moved->id . '/parent', $payload)
            ->assertStatus(200);

        $this->assertSame(
            $expected === null ? null : $names[$expected],
            Task::find($moved->id)->parent_task_id === null
                ? null
                : (int) Task::find($moved->id)->parent_task_id
        );
    }

    // ⚠️ REMOVED, NOT REPAIRED — `test_the_lists_reparent_is_never_handed_an_index()`
    // stood here, grepping `resources/js/app/list-dnd.js` for calls to a
    // POSITIONAL `reparent(row, parentId, sectionId, neighbours, anchor)`
    // function and asserting none of them passed `indexIn(...)` into the
    // `neighbours` slot by mistake. `list-dnd.js` is deleted along with the
    // rest of the vanilla `/mine` stack, and the bug SHAPE this guarded
    // against went with it rather than following the behaviour to a React
    // successor: `resources/js/web/app/mine/useMineRowMove.ts` (`:549`,
    // `:681-689`) builds the identical `POST /items/{id}/parent` request as
    // a NAMED object — `{ parent_task_id: parentId, ...place }`, TypeScript-
    // checked — not a five-argument positional call. There is no `reparent()`
    // function left anywhere to grep for, and no `neighbours`/`anchor`
    // POSITION for an index to land in by accident: the object-literal shape
    // makes this specific defect class impossible by construction, which is
    // a stronger guarantee than a regression test re-pointed at a new file
    // would have stated. The server side of this same malformed-`at` case —
    // a 422 rather than a silent misfile — is `TaskService`'s own concern
    // and is unchanged by this batch.


    // ------------------------------------------------------------- reparenting

    public function test_a_task_can_be_indented_under_another(): void
    {
        $first = $this->tasks->create($this->spaceId, ['title' => 'First'], (int) $this->owner->id);
        $second = $this->tasks->create($this->spaceId, ['title' => 'Second'], (int) $this->owner->id);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $second->id . '/parent', ['parent_task_id' => $first->id, 'at' => TaskService::AT_END])
            ->assertStatus(200);

        $this->assertSame((int) $first->id, (int) Task::find($second->id)->parent_task_id);
    }

    public function test_a_sub_task_can_be_promoted_back_to_the_top(): void
    {
        $chain = $this->chain(3);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $chain[2] . '/parent', ['parent_task_id' => null, 'at' => TaskService::AT_END])
            ->assertStatus(200);

        $this->assertNull(Task::find($chain[2])->parent_task_id);
    }

    /**
     * ⚠️ AND IT LANDS WHERE IT WAS DROPPED. Dragging a sub-task out of its
     * parent and into a section's group is a drop onto a place the reader can
     * see — the server promoted it and then filed it under "no section", so the
     * target was a lie and the row appeared somewhere else on the reload.
     */
    public function test_a_promotion_lands_in_the_section_it_was_dropped_into(): void
    {
        $chain = $this->chain(2);
        $section = DB::table('sections')->insertGetId([
            'space_id' => $this->spaceId,
            'name' => 'In progress',
        ]);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $chain[1] . '/parent', [
                'parent_task_id' => null,
                'section_id' => $section,
                // ⚠️ NAMED, NOT OMITTED. An absent place used to mean
                // "append"; a place is now a neighbour or an end, and
                // `{after_id: null, before_id: null}` means an EMPTY group,
                // which is a different rank. See ReparentRequest.
                'at' => TaskService::AT_END,
            ])
            ->assertStatus(200)
            ->assertJsonPath('section_id', $section);

        $promoted = Task::find($chain[1]);

        $this->assertNull($promoted->parent_task_id);
        $this->assertSame($section, $this->sectionOf($chain[1]));
    }

    /**
     * ⚠️ OUTDENTING MAKES A TASK A SIBLING OF THE ONE IT WAS UNDER, so it
     * belongs where that one is. It used to land in the unsectioned bucket at
     * the top of the board — a different place from the one the reader was
     * looking at, which reads as the row having been thrown away rather than
     * moved up a level.
     *
     * The buttons name no section, and this is what an absent key now means.
     */
    public function test_outdenting_inherits_the_former_parents_section(): void
    {
        $section = DB::table('sections')->insertGetId([
            'space_id' => $this->spaceId,
            'name' => 'In progress',
        ]);

        $parent = $this->tasks->create($this->spaceId, ['title' => 'Parent'], (int) $this->owner->id);
        // ⚠️ THROUGH THE SERVICE, not a raw UPDATE. Which section a task sits
        // in is a fact about the board looking at it and lives on the
        // membership row now; writing `tasks.section_id` alone seeds a state
        // the product can no longer produce, and the board would not agree.
        $this->tasks->move($parent, (int) $section, (int) $this->owner->id, anchor: TaskService::AT_START);

        $child = $this->tasks->create($this->spaceId, [
            'title' => 'Child',
            'parent_task_id' => (int) $parent->id,
        ], (int) $this->owner->id);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $child->id . '/parent', ['parent_task_id' => null, 'at' => TaskService::AT_END])
            ->assertStatus(200)
            ->assertJsonPath('section_id', $section);

        $this->assertSame($section, $this->sectionOf((int) $child->id));
    }

    /**
     * ⚠️ AND A DRAG THAT NAMES THE UNSECTIONED BUCKET STILL LANDS THERE. That
     * is why `section_id` has to stay `sometimes` rather than merely
     * `nullable`: dropping a sub-task into the unsectioned group sends an
     * explicit null, the buttons send no key at all, and collapsing the two
     * into one null would make one of them impossible.
     */
    public function test_a_drag_naming_no_section_still_lands_unsectioned(): void
    {
        $section = DB::table('sections')->insertGetId([
            'space_id' => $this->spaceId,
            'name' => 'In progress',
        ]);

        $parent = $this->tasks->create($this->spaceId, ['title' => 'Parent'], (int) $this->owner->id);
        // ⚠️ THROUGH THE SERVICE, not a raw UPDATE. Which section a task sits
        // in is a fact about the board looking at it and lives on the
        // membership row now; writing `tasks.section_id` alone seeds a state
        // the product can no longer produce, and the board would not agree.
        $this->tasks->move($parent, (int) $section, (int) $this->owner->id, anchor: TaskService::AT_START);

        $child = $this->tasks->create($this->spaceId, [
            'title' => 'Child',
            'parent_task_id' => (int) $parent->id,
        ], (int) $this->owner->id);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $child->id . '/parent', [
                'parent_task_id' => null,
                'section_id' => null,
                // ⚠️ NAMED, NOT OMITTED. An absent place used to mean
                // "append"; a place is now a neighbour or an end, and
                // `{after_id: null, before_id: null}` means an EMPTY group,
                // which is a different rank. See ReparentRequest.
                'at' => TaskService::AT_END,
            ])
            ->assertStatus(200)
            ->assertJsonPath('section_id', null);

        $this->assertNull($this->sectionOf((int) $child->id));
    }

    /**
     * A parent with no section of its own has nothing to hand down, and the
     * promoted task lands where it always did.
     */
    public function test_a_promotion_out_of_an_unsectioned_parent_stays_unsectioned(): void
    {
        $chain = $this->chain(2);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $chain[1] . '/parent', ['parent_task_id' => null, 'at' => TaskService::AT_END])
            ->assertStatus(200);

        $this->assertNull($this->sectionOf($chain[1]));
    }

    /**
     * ⚠️ AND OUTDENTING ONE LEVEL DOWN CHANGES NO SECTION AT ALL. A grandchild
     * promoted to child is still a sub-task, and a sub-task has no section —
     * inheritance is a rule about reaching TOP level, not about every outdent.
     */
    public function test_outdenting_to_another_sub_task_keeps_no_section(): void
    {
        $section = DB::table('sections')->insertGetId([
            'space_id' => $this->spaceId,
            'name' => 'In progress',
        ]);

        $chain = $this->chain(3);
        // ⚠️ THROUGH THE SERVICE. Which section a task sits in is the board's
        // fact, on the membership row — a raw UPDATE of a task column seeds a
        // state the product can no longer produce.
        $this->tasks->move(Task::find($chain[0]), (int) $section, (int) $this->owner->id, anchor: TaskService::AT_START);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $chain[2] . '/parent', ['parent_task_id' => $chain[0], 'at' => TaskService::AT_END])
            ->assertStatus(200);

        $promoted = Task::find($chain[2]);

        $this->assertSame($chain[0], (int) $promoted->parent_task_id);
        $this->assertNull($this->sectionOf($chain[2]));
    }

    /**
     * ⚠️ A DRAG NAMES THE SLOT, AND THE ROW LANDS IN IT. The endpoint used to
     * append whatever the reader had aimed at: a sub-task dropped between two
     * particular children of another parent showed there until the reload put
     * it at the end.
     */
    public function test_a_drag_names_the_slot_among_the_new_siblings(): void
    {
        $parent = $this->tasks->create($this->spaceId, ['title' => 'Parent'], (int) $this->owner->id);
        $first = $this->tasks->create($this->spaceId, [
            'title' => 'First child',
            'parent_task_id' => (int) $parent->id,
        ], (int) $this->owner->id);
        $second = $this->tasks->create($this->spaceId, [
            'title' => 'Second child',
            'parent_task_id' => (int) $parent->id,
        ], (int) $this->owner->id);
        $moved = $this->tasks->create($this->spaceId, ['title' => 'Moved'], (int) $this->owner->id);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $moved->id . '/parent', [
                'parent_task_id' => (int) $parent->id,
                // The index is gone: a place is named by the row it lands
                // beside. Between the two children is "after the first".
                'after_id' => (int) $first->id,
            ])
            ->assertStatus(200);

        $this->assertSame(
            [(int) $first->id, (int) $moved->id, (int) $second->id],
            $this->childOrder((int) $parent->id)
        );
    }

    /**
     * The same slot, on a promotion: dropped between two tasks of a section,
     * it sits between them after the reload too.
     */
    public function test_a_promotion_is_spliced_into_the_section_where_it_was_dropped(): void
    {
        $section = DB::table('sections')->insertGetId([
            'space_id' => $this->spaceId,
            'name' => 'In progress',
        ]);

        $ahead = $this->tasks->create($this->spaceId, ['title' => 'Ahead'], (int) $this->owner->id);
        $behind = $this->tasks->create($this->spaceId, ['title' => 'Behind'], (int) $this->owner->id);
        // ⚠️ THROUGH THE SERVICE, which is what puts them in the section AND
        // numbers them 0 and 1 within it — two facts that live on one
        // membership row and used to be seeded onto two task columns.
        $this->tasks->move($ahead, (int) $section, (int) $this->owner->id, anchor: TaskService::AT_START);
        $this->tasks->move($behind, (int) $section, (int) $this->owner->id, afterId: (int) $ahead->id);

        $chain = $this->chain(2);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $chain[1] . '/parent', [
                'parent_task_id' => null,
                'section_id' => $section,
                // Between the two the service placed above.
                'after_id' => (int) $ahead->id,
            ])
            ->assertStatus(200);

        $this->assertSame(
            [(int) $ahead->id, $chain[1], (int) $behind->id],
            $this->orderIn($section)
        );
    }

    /**
     * ⚠️ NO POSITION IS AN APPEND TO THE ARRIVING GROUP — the buttons' old
     * promise, now actually kept. The append used to be seeded from
     * nextPosition()'s (space, section) group, which for a task staying a
     * sub-task is the top-level unsectioned bucket: with that bucket nearly
     * empty the seed was small, and resequence() spliced the task near the TOP
     * of its new siblings.
     */
    public function test_the_buttons_still_append_to_the_new_siblings(): void
    {
        // Everything lives in a section, so the unsectioned bucket — the group
        // the old seed counted — is empty.
        $section = DB::table('sections')->insertGetId([
            'space_id' => $this->spaceId,
            'name' => 'In progress',
        ]);

        $parent = $this->tasks->create($this->spaceId, ['title' => 'Parent'], (int) $this->owner->id);
        $first = $this->tasks->create($this->spaceId, [
            'title' => 'First child',
            'parent_task_id' => (int) $parent->id,
        ], (int) $this->owner->id);
        $second = $this->tasks->create($this->spaceId, [
            'title' => 'Second child',
            'parent_task_id' => (int) $parent->id,
        ], (int) $this->owner->id);
        $moved = $this->tasks->create($this->spaceId, ['title' => 'Moved'], (int) $this->owner->id);
        $this->tasks->move($parent, (int) $section, (int) $this->owner->id, anchor: TaskService::AT_START);
        $this->tasks->move($moved, (int) $section, (int) $this->owner->id, afterId: (int) $parent->id);

        // ⚠️ THE DISCRIMINATING ARRANGEMENT. With create()-seeded positions the
        // old (space, section) seed was always past the group's end and the
        // clamp hid the wrong group — this test passed over the bug it was
        // written about. Duplicate positions (a state the product's own docs
        // call reachable) pull that seed DOWN: max+1 = 1 against a count of 2,
        // and the old code spliced the "append" into the middle.
        // ⚠️ THE BOARD IS NAMED. A membership row is per board, so an update
        // without one rewrites every board a task is on — harmless while this
        // fixture keeps them on one, and silently destructive to the very
        // property this test exists to pin the moment it does not.
        DB::table('space_links')
            ->whereIn('task_id', [$first->id, $second->id])
            ->where('space_id', $this->spaceId)
            // ⚠️ THIS WAS `position => 0` ON BOTH, a duplicate index. The
            // equivalent under ranks is one rank on both — `space_links.rank`
            // is NOT NULL, so "no order at all" is not sayable here — which is
            // the same undifferentiated pair the append is being tested
            // against, with the id left to break the tie.
            ->update([RankOrder::COLUMN => Rank::first()]);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $moved->id . '/parent', ['parent_task_id' => (int) $parent->id, 'at' => TaskService::AT_END])
            ->assertStatus(200);

        $this->assertSame(
            [(int) $first->id, (int) $second->id, (int) $moved->id],
            $this->childOrder((int) $parent->id)
        );
    }

    /**
     * ⚠️ A DONE SUB-TASK STAYS DONE WHEN IT IS PROMOTED. Reopening is about
     * leaving a DONE section, and a sub-task has no section at all — so
     * promoting one into an ordinary section used to read as "changed
     * section" and quietly un-tick work somebody had finished.
     */
    public function test_a_done_sub_task_promoted_into_an_ordinary_section_stays_done(): void
    {
        $section = DB::table('sections')->insertGetId([
            'space_id' => $this->spaceId,
            'name' => 'In progress',
        ]);

        $chain = $this->chain(2);
        $this->tasks->complete(Task::find($chain[1]), (int) $this->owner->id);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $chain[1] . '/parent', [
                'parent_task_id' => null,
                'section_id' => $section,
                // ⚠️ NAMED, NOT OMITTED. An absent place used to mean
                // "append"; a place is now a neighbour or an end, and
                // `{after_id: null, before_id: null}` means an EMPTY group,
                // which is a different rank. See ReparentRequest.
                'at' => TaskService::AT_END,
            ])
            ->assertStatus(200);

        $this->assertNotNull(Task::find($chain[1])->completed_at);
    }

    /**
     * The mirror: nesting a completed top-level task under a parent takes its
     * section away, and that change of address is not a reopening either.
     */
    public function test_a_done_task_nested_under_a_parent_stays_done(): void
    {
        $section = DB::table('sections')->insertGetId([
            'space_id' => $this->spaceId,
            'name' => 'In progress',
        ]);

        $parent = $this->tasks->create($this->spaceId, ['title' => 'Parent'], (int) $this->owner->id);
        $moved = $this->tasks->create($this->spaceId, ['title' => 'Finished'], (int) $this->owner->id);
        $this->tasks->move($moved, (int) $section, (int) $this->owner->id, anchor: TaskService::AT_START);
        $this->tasks->complete($moved->fresh(), (int) $this->owner->id);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $moved->id . '/parent', ['parent_task_id' => (int) $parent->id, 'at' => TaskService::AT_END])
            ->assertStatus(200);

        $this->assertNotNull(Task::find($moved->id)->completed_at);
    }

    /**
     * ⚠️ A SUB-TASK HAS NO SECTION, on CREATE as well as on reparent. The rule
     * lived only in the composers' JavaScript: a hand-crafted POST carrying
     * both keys wrote a sub-task INTO a section — and into a DONE section it
     * arrived already completed, ticked by a column it is never drawn in.
     */
    public function test_a_sub_task_created_with_a_section_is_filed_under_its_parent_alone(): void
    {
        $done = DB::table('sections')->insertGetId([
            'space_id' => $this->spaceId,
            'name' => 'Done',
            'is_done_section' => 1,
        ]);

        $parent = $this->tasks->create($this->spaceId, ['title' => 'Parent'], (int) $this->owner->id);

        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/items', [
                'title' => 'Rogue',
                'parent_task_id' => (int) $parent->id,
                'section_id' => $done,
            ])
            ->assertStatus(200);

        $rogue = Task::where('title', 'Rogue')->firstOrFail();

        $this->assertSame((int) $parent->id, (int) $rogue->parent_task_id);
        $this->assertNull($this->sectionOf((int) $rogue->id));
        $this->assertNull($rogue->completed_at);
    }

    /**
     * A stale index past the end — rows removed between the render and the
     * drop — is the append it was aiming at, not a refusal.
     */
    public function test_a_position_past_the_end_is_an_append(): void
    {
        $parent = $this->tasks->create($this->spaceId, ['title' => 'Parent'], (int) $this->owner->id);
        $first = $this->tasks->create($this->spaceId, [
            'title' => 'First child',
            'parent_task_id' => (int) $parent->id,
        ], (int) $this->owner->id);
        $moved = $this->tasks->create($this->spaceId, ['title' => 'Moved'], (int) $this->owner->id);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $moved->id . '/parent', [
                'parent_task_id' => (int) $parent->id,
                // ⚠️ THE OLD `position: 99` MEANT "PAST THE END", which the
                // service clamped. There is no index to clamp any more, and an
                // end of the group is named rather than counted to.
                'at' => TaskService::AT_END,
            ])
            ->assertStatus(200);

        $this->assertSame(
            [(int) $first->id, (int) $moved->id],
            $this->childOrder((int) $parent->id)
        );
    }

    /**
     * ⚠️ AND BOTH HALVES OF THE DONE-SECTION RULE, not one. A done section
     * completes what is dropped into it and leaving one reopens what leaves —
     * move() has always done both, and a promotion that carried only the first
     * half left a completed sub-task promoted into "To do" still struck
     * through, while the equivalent top-level card reopened.
     */
    public function test_a_promotion_out_of_a_done_section_reopens_the_task(): void
    {
        $chain = $this->chain(2);
        $done = DB::table('sections')->insertGetId([
            'space_id' => $this->spaceId,
            'name' => 'Done',
            'is_done_section' => true,
        ]);
        $open = DB::table('sections')->insertGetId([
            'space_id' => $this->spaceId,
            'name' => 'To do',
            'is_done_section' => false,
        ]);

        // The sub-task is in the done section and closed, exactly as a card
        // dropped into that column would be.
        //
        // ⚠️ THE MEMBERSHIP ROW, which is the only place this is written now,
        // and reparent() reads the board's own answer.
        DB::table('space_links')
            ->where('task_id', $chain[1])
            ->where('space_id', $this->spaceId)
            ->update(['section_id' => $done]);
        $this->tasks->complete(Task::find($chain[1]), (int) $this->owner->id);
        $this->assertNotNull(Task::find($chain[1])->completed_at);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $chain[1] . '/parent', [
                'parent_task_id' => null,
                'section_id' => $open,
                // ⚠️ NAMED, NOT OMITTED. An absent place used to mean
                // "append"; a place is now a neighbour or an end, and
                // `{after_id: null, before_id: null}` means an EMPTY group,
                // which is a different rank. See ReparentRequest.
                'at' => TaskService::AT_END,
            ])
            ->assertStatus(200);

        $promoted = Task::find($chain[1]);
        $this->assertSame($open, $this->sectionOf($chain[1]));
        $this->assertNull($promoted->completed_at, 'it left a done section and stayed closed');
    }

    /**
     * And the other half still holds: landing IN one closes the task.
     */
    public function test_a_promotion_into_a_done_section_closes_the_task(): void
    {
        $chain = $this->chain(2);
        $done = DB::table('sections')->insertGetId([
            'space_id' => $this->spaceId,
            'name' => 'Done',
            'is_done_section' => true,
        ]);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $chain[1] . '/parent', [
                'parent_task_id' => null,
                'section_id' => $done,
                // ⚠️ NAMED, NOT OMITTED. An absent place used to mean
                // "append"; a place is now a neighbour or an end, and
                // `{after_id: null, before_id: null}` means an EMPTY group,
                // which is a different rank. See ReparentRequest.
                'at' => TaskService::AT_END,
            ])
            ->assertStatus(200);

        $this->assertNotNull(Task::find($chain[1])->completed_at);
    }

    /**
     * A section on another board is somebody else's column, and the same
     * refusal a move already makes.
     */
    public function test_a_promotion_into_another_boards_section_is_refused(): void
    {
        $chain = $this->chain(2);
        $elsewhere = DB::table('sections')->insertGetId([
            'space_id' => $this->otherSpaceId,
            'name' => 'Theirs',
        ]);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $chain[1] . '/parent', [
                'parent_task_id' => null,
                'section_id' => $elsewhere,
                // ⚠️ NAMED, NOT OMITTED. An absent place used to mean
                // "append"; a place is now a neighbour or an end, and
                // `{after_id: null, before_id: null}` means an EMPTY group,
                // which is a different rank. See ReparentRequest.
                'at' => TaskService::AT_END,
            ])
            ->assertStatus(422);

        // Refused BEFORE the write, so the branch is where it was.
        $this->assertSame($chain[0], (int) Task::find($chain[1])->parent_task_id);
    }

    /**
     * ⚠️ THE REFUSAL REPARENTING CANNOT SHIP WITHOUT. A task made a child of
     * its own descendant produces a ring: no top-level task in it, so it
     * belongs to no board, appears on no screen, and cannot be deleted —
     * deleting its parent is deleting itself.
     */
    public function test_a_task_cannot_be_moved_inside_its_own_sub_task(): void
    {
        $chain = $this->chain(3);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $chain[0] . '/parent', ['parent_task_id' => $chain[2], 'at' => TaskService::AT_END])
            ->assertStatus(422);

        $this->assertNull(Task::find($chain[0])->parent_task_id);
    }

    public function test_a_task_cannot_be_made_its_own_parent(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Alone'], (int) $this->owner->id);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $task->id . '/parent', ['parent_task_id' => $task->id, 'at' => TaskService::AT_END])
            ->assertStatus(422);

        $this->assertNull(Task::find($task->id)->parent_task_id);
    }

    /**
     * ⚠️ The subtree's own HEIGHT, not only the new parent's depth. A two-deep
     * branch moved under a task already three deep puts its leaves at five.
     */
    public function test_a_deep_branch_cannot_be_indented_under_a_deep_parent(): void
    {
        $deep = $this->chain(TaskTree::MAX_DEPTH - 1);
        $branch = $this->chain(3, 'Branch');

        $this->actingAs($this->owner)
            ->postJson('/items/' . $branch[0] . '/parent', ['parent_task_id' => end($deep), 'at' => TaskService::AT_END])
            ->assertStatus(422);

        $this->assertNull(Task::find($branch[0])->parent_task_id);
    }

    public function test_a_parent_in_another_space_is_refused(): void
    {
        $here = $this->tasks->create($this->spaceId, ['title' => 'Here'], (int) $this->owner->id);
        $there = $this->tasks->create($this->otherSpaceId, ['title' => 'There'], (int) $this->owner->id);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $here->id . '/parent', ['parent_task_id' => $there->id, 'at' => TaskService::AT_END])
            ->assertStatus(422);
    }

    /**
     * ⚠️ An absent key and an explicit null have to be different things: null
     * promotes a task to top level, so a payload that merely forgot the key
     * must not be read as that instruction.
     */
    public function test_a_payload_with_no_parent_key_is_refused_rather_than_promoting(): void
    {
        $chain = $this->chain(2);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $chain[1] . '/parent', [])
            ->assertStatus(422);

        $this->assertSame($chain[0], (int) Task::find($chain[1])->parent_task_id);
    }

    // ------------------------------------------------------------------- views

    /**
     * ⚠️ CONVERTED AT THE FLIP (`GET /spaces/{space}` now answers Inertia).
     * `data-children-of`/`data-depth`/`data-disclose` are rendered
     * client-side and absent from `getContent()`; the wire fact behind "two
     * levels, and no more" is `MineListProps.subtasksByParent` — "the
     * reader's FILTERED tree — which children to draw under each kept
     * parent" — narrowed to one level, plus `subtasks`, the dictionary those
     * ids resolve against.
     *
     * ⚠️ TWO LEVELS, AND IT USED TO BE ALL OF THEM. The list included itself for
     * each child's own children, so a five-deep branch drew five levels of <tr>
     * into the product's most-read screen — and stacked on a phone that is a card
     * indented inside a card inside a card. Tasks and their DIRECT sub-tasks are
     * drawn; anything below that is read in the drawer.
     */
    public function test_the_list_draws_two_levels_and_no_more(): void
    {
        $chain = $this->chain(4);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=list')
            ->assertOk()
            ->inertiaProps();

        // The top-level task's own children, and nothing deeper: one group, for
        // the one parent whose children the list draws.
        $this->assertSame([$chain[1]], $props['subtasksByParent'][(string) $chain[0]] ?? null);
        $this->assertArrayNotHasKey((string) $chain[1], $props['subtasksByParent'], 'a third level would need its own group here.');

        // ⚠️ AND NO ROW BELOW THE SECOND LEVEL. `subtasks` is the dictionary
        // every drawn sub-task row resolves against; a third level left in it
        // would be invisible on screen (rows are still folded) rather than
        // obviously wrong — which is exactly the failure this pins.
        $this->assertArrayHasKey((string) $chain[1], $props['subtasks']);
        $this->assertArrayNotHasKey((string) $chain[2], $props['subtasks']);
        $this->assertArrayNotHasKey((string) $chain[3], $props['subtasks']);
        $this->assertSame([$chain[0]], array_column($props['tasks'], 'id'), 'only the top-level task is drawn as a row of its own.');

        // ⚠️ THE TOP-LEVEL TASK STILL SAYS SO. `subtasksCount` is what a
        // disclosure caret reads to know there is a folded branch beneath it
        // at all — a conditional attribute the drawer could not build without
        // this same count.
        $top = $this->rowIn($props['tasks'], $chain[0]);
        $this->assertSame(1, $top['subtasksCount'] ?? null);
    }

    /**
     * What a sub-task row offers.
     *
     * ⚠️ ALL FOUR ARE CONTROLS NOW, and they arrived one at a time. Who holds a
     * sub-task and when it is due went first — the two things anybody changes
     * about one, and printed, so on the view whose whole job is showing the
     * branch, dating four sub-tasks was four trips through the drawer. Then the
     * name. The PRIORITY was the last one left, which made triage — the act a
     * reader opens a branch to perform — the only edit still needing the panel.
     *
     * ⚠️ THE TITLE INPUT IS LOAD-BEARING ELSEWHERE, and its presence is what
     * makes the priority select save: list-inline.js asks whether a row has one
     * to choose between `/update` and `/schedule`, and `/schedule` carries a
     * date and nothing else. A sub-task the reader may edit has a title, so its
     * priority reaches `/update` exactly as the top-level row's does.
     *
     * ⚠️ RE-PREMISED AT THE FLIP. Which controls a row draws — a text
     * input vs. a printed span, a real `<select>` vs. nothing — is
     * `MineListRow.tsx`'s own client-side rendering, gated entirely on one
     * wire fact: `canEdit` (`list-row.blade.php:48`'s `$hasCheck = $canEdit
     * && !$task->isApproval()` is the identical gate the tick box used, and
     * every inline editor in this file follows `canEdit` alone —
     * `list-row.blade.php:580` gates the assignee `<select>` on it with no
     * second condition). This response's `subtasks` dictionary is the only
     * place that fact can still be read for a sub-task row; the four
     * specific controls themselves (which HTML element, which four
     * translated priority words) are DOM detail with no prop behind them,
     * already proven by
     * `resources/js/ui/app/mine/__tests__/MineListRow.editing.test.tsx`
     * (title commits on blur, the priority picker offers low/medium/high/
     * urgent, the assignee `<select>` and the due-date panel).
     */
    public function test_a_sub_task_row_offers_the_facts_anybody_changes(): void
    {
        $chain = $this->chain(2);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=list')
            ->assertOk()
            ->inertiaProps();

        $this->assertArrayHasKey((string) $chain[1], $props['subtasks'], 'the sub-task row was not sent at all.');
        $this->assertTrue(
            $props['subtasks'][$chain[1]]['canEdit'] ?? false,
            'a sub-task the owner may edit must carry canEdit, which is the one gate every inline control on the row shares.'
        );
    }

    /**
     * ⚠️ THE DRAWER WAS UNREACHABLE ON A PHONE. A row opens it on click, except
     * where the click landed on a form control — and stacked into a card the
     * row is very nearly nothing but form controls: the name is a full-width
     * <input>, and every cell under it is a select, a date button or a chip.
     * There was no dead space left to tap, so the only way in was a long press
     * into the context menu, which nobody finds.
     *
     * ⚠️ AND ON THE SUB-TASK ROW TOO, where it is now also the only way to the
     * levels the list has stopped drawing.
     *
     * ⚠️ RE-PREMISED. `data-open-task` is the client's own click-delegation
     * marker — every rendered row opens the drawer off itself, so there is no
     * separate wire flag for "this row has a way in" beyond the row existing
     * on the response at all. What this file can still pin is exactly that:
     * both depths this fixture builds arrive as real rows — the top-level
     * task in `tasks`, its child in `subtasks` — which is the one thing a
     * row absent from the payload could never have (see {@see
     * self::test_the_list_draws_two_levels_and_no_more()} for the levels the
     * list stops at).
     */
    public function test_every_row_carries_an_explicit_way_into_the_drawer(): void
    {
        $chain = $this->chain(2);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=list')
            ->assertOk()
            ->inertiaProps();

        $this->assertNotNull($this->rowIn($props['tasks'], $chain[0]), 'depth 0 had no row for the drawer to open.');
        $this->assertArrayHasKey((string) $chain[1], $props['subtasks'], 'depth 1 had no row for the drawer to open.');
    }

    /**
     * ⚠️ AND WHAT IS NOT DRAWN IS STILL DECLARED. A sub-task whose own sub-tasks
     * the list no longer shows carries an icon and a count beside its name, so
     * the reader can see there is more and that opening it is where more lives.
     * Silently dropping the level would make a five-task branch look like a
     * two-task one.
     *
     * ⚠️ RE-PREMISED. `tasks-disclose-count`'s "0/2" is
     * `nestedSubtaskCounts[id]` — "Filtered grandchildren counts; their rows
     * are deliberately omitted from `subtasks`" — read directly rather than
     * matched out of a `<span>`. "AND IT IS NOT A DISCLOSURE" converts onto
     * `subtasksByParent`: a real disclosure control opens a group keyed there,
     * and a sub-task whose own children are folded away carries no such key.
     */
    public function test_a_sub_task_with_its_own_says_how_many(): void
    {
        $chain = $this->chain(3);

        $this->tasks->create($this->spaceId, [
            'title' => 'Second grandchild',
            'parent_task_id' => $chain[1],
        ], (int) $this->owner->id);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=list')
            ->assertOk()
            ->inertiaProps();

        // On the SUB-TASK, which is the row whose children are missing.
        $this->assertSame(
            ['done' => 0, 'total' => 2],
            $props['nestedSubtaskCounts'][$chain[1]] ?? null
        );

        // ⚠️ AND IT IS NOT A DISCLOSURE. It opens nothing — there is nothing on
        // the page for it to reveal — so it must not carry a group of its own.
        $this->assertArrayNotHasKey((string) $chain[1], $props['subtasksByParent']);
    }

    /**
     * ⚠️ AND EVERY LEVEL CAN BE CLOSED FROM WHERE IT IS READ. The list drew the
     * whole tree and offered no way to tick any of it off: closing a task meant
     * a right-click, a long-press or the drawer, on the view readers spend the
     * most time in. The drawer's own sub-task list has had a box per row since
     * it was written.
     *
     * ⚠️ RE-PREMISED. `data-complete` gates on `hasCheck = task.canEdit &&
     * task.kind !== 'approval'` (`MineListRow.tsx:1637,2154`, ported verbatim
     * from `list-row.blade.php:48`'s `$hasCheck`) — the wire facts behind the
     * tick box, for both drawn levels and for the board's own top-level card.
     */
    public function test_every_level_of_the_tree_can_be_closed_from_the_list(): void
    {
        $chain = $this->chain(4);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=list')
            ->assertOk()
            ->inertiaProps();

        // ⚠️ EVERY LEVEL THE LIST DRAWS, which is two — the rest are ticked off
        // in the drawer, which is also where they are read.
        $top = $this->rowIn($props['tasks'], $chain[0]);
        $this->assertNotNull($top, 'depth 0 could not be closed: no row at all.');
        $this->assertTrue($top['canEdit'] ?? false, 'depth 0 could not be closed');
        $this->assertArrayNotHasKey('kind', $top, 'depth 0 is an approval and cannot be ticked.');

        $child = $props['subtasks'][$chain[1]] ?? null;
        $this->assertNotNull($child, 'depth 1 could not be closed: no row at all.');
        $this->assertTrue($child['canEdit'] ?? false, 'depth 1 could not be closed');
        $this->assertArrayNotHasKey('kind', $child, 'depth 1 is an approval and cannot be ticked.');

        // And the board, which had four ways round the gesture every other
        // board offers directly: drag it into a done column, right-click it,
        // long-press it, or open it.
        $boardProps = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=board')
            ->assertOk()
            ->inertiaProps();

        $boardTop = $this->rowIn($boardProps['tasks'], $chain[0]);
        $this->assertNotNull($boardTop);
        $this->assertTrue($boardTop['canEdit'] ?? false);
        $this->assertArrayNotHasKey('kind', $boardTop);
    }

    /**
     * ⚠️ An approval is not COMPLETED, it is answered — and the answer is three
     * outcomes, one of which deliberately leaves the task open. A tick box
     * would state a question it cannot ask, so the drawer keeps that act.
     *
     * ⚠️ RE-AUDITED (coordinator follow-up). `data-complete="…"` never
     * appears on any Inertia response — it is drawn client-side and only
     * client-side — so `assertStringNotContainsString` against `getContent()`
     * was VACUOUS: it would have passed whether or not this task's tick box
     * was correctly gated off. The real claim is the wire fact `hasCheck`
     * reads (`MineListRow.tsx:1637,2154`, `task.canEdit && task.kind !==
     * 'approval'`, already this file's own conversion for {@see
     * self::test_every_level_of_the_tree_can_be_closed_from_the_list()}):
     * the row must carry `kind: 'approval'`.
     */
    public function test_an_approval_gets_no_tick_box(): void
    {
        $task = $this->tasks->create($this->spaceId, [
            'title' => 'Sign the lease',
            'type' => 'approval',
        ], (int) $this->owner->id);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=list')
            ->assertOk()
            ->inertiaProps();

        $row = $this->rowIn($props['tasks'], (int) $task->id);
        $this->assertNotNull($row, 'the approval was not drawn as a row at all.');
        $this->assertSame('approval', $row['kind'] ?? null, 'an approval must carry kind, or nothing gates its tick box off.');
    }

    /**
     * ⚠️ AND A BRANCH CAN BE ADDED TO WHERE IT IS READ. Putting a sub-task
     * under a task used to mean the drawer — leaving the list to add to a tree
     * the list is drawing. One "Add sub-task" per sibling group, folded away
     * with the branch it belongs to.
     *
     * ⚠️ RE-PREMISED. A composer's group is `subtasksByParent`'s own key: a
     * parent this response has expanded into a group of children can be
     * added to from the list; a parent whose branch is not on this screen at
     * all (the sub-task one level down, whose own children this response
     * folds away — see {@see self::test_the_list_draws_two_levels_and_no_more()})
     * has no group to add into. The hidden/reveal-on-open half of the old
     * assertion is `list-inline.js`'s own DOM behaviour with nothing on the
     * wire to pin; the group's existence is what this converts to.
     */
    public function test_every_open_branch_offers_a_way_to_add_a_sibling(): void
    {
        $chain = $this->chain(3);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=list')
            ->assertOk()
            ->inertiaProps();

        // ⚠️ One per group the LIST DRAWS, which is the top-level task's. The
        // sub-task's own branch is not on this screen at all now, so a composer
        // for it would be a control adding to something invisible.
        $this->assertArrayHasKey((string) $chain[0], $props['subtasksByParent']);
        $this->assertArrayNotHasKey((string) $chain[1], $props['subtasksByParent']);
    }

    /**
     * ⚠️ A LEAF HAS NO BRANCH, so it offers nothing. The first sub-task under a
     * task still comes from the drawer — there is no group to add a sibling to,
     * and a control that appeared on every row in the list would be one per
     * task whether or not it meant anything.
     *
     * ⚠️ RE-AUDITED (coordinator follow-up). `data-child-of="…"` is a
     * client-drawn marker with nothing on the wire spelled that way — the
     * old `assertStringNotContainsString` was VACUOUS over `getContent()`, a
     * page whose only text is the props JSON. The real claim is exactly
     * {@see self::test_every_open_branch_offers_a_way_to_add_a_sibling()}'s
     * own conversion: a composer's group is a `subtasksByParent` key, and a
     * leaf has none.
     */
    public function test_a_task_with_no_sub_tasks_offers_no_branch_composer(): void
    {
        $alone = $this->tasks->create($this->spaceId, ['title' => 'Alone'], (int) $this->owner->id);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=list')
            ->assertOk()
            ->inertiaProps();

        $this->assertNotNull($this->rowIn($props['tasks'], (int) $alone->id), 'the task was not drawn at all.');
        $this->assertArrayNotHasKey((string) $alone->id, $props['subtasksByParent'], 'a leaf must carry no group for a sibling composer to add into.');
    }

    /**
     * The board still draws top-level cards only. A sub-task there would be a
     * card for work that already has one, at any depth.
     *
     * ⚠️ RE-AUDITED (coordinator follow-up). "Level 2" not appearing in
     * `getContent()` was true for the wrong reason: a board response carries
     * no per-task title text to search at all outside the JSON payload, and
     * `subtasksByParent`/`subtasks` are dropped from the board view entirely
     * (`MineBoardProps` — see this file's own class docblock precedent on
     * per-view prop deltas), so the string could never have leaked in even if
     * a regression put the sub-task on the board. Converted onto `tasks`
     * itself, plus the absent key that proves there is no sub-task structure
     * for a leaked title to hide in.
     */
    public function test_the_board_is_still_top_level_only(): void
    {
        $chain = $this->chain(3);

        $props = $this->actingAs($this->owner)->get('/spaces/' . $this->spaceId)->assertOk()->inertiaProps();

        $titles = array_column($props['tasks'], 'title');
        $this->assertContains('Level 0', $titles);
        $this->assertNotContains('Level 2', $titles);
        $this->assertNotContains($chain[2], array_column($props['tasks'], 'id'));

        $this->assertArrayNotHasKey('subtasksByParent', $props, 'the board view must carry no sub-task tree at all.');
    }

    /**
     * ⚠️ The drawer lists ONE level — the whole subtree in every payload would
     * be a tree to render a list — so a row with children of its own has to say
     * so, or opening it is the only way to find out there is more underneath.
     */
    public function test_the_drawer_says_which_sub_tasks_have_their_own(): void
    {
        $chain = $this->chain(3);

        $subtasks = $this->actingAs($this->owner)
            ->getJson('/items/' . $chain[0])
            ->assertStatus(200)
            ->json('task.subtasks');

        $this->assertCount(1, $subtasks);
        $this->assertSame($chain[1], (int) $subtasks[0]['id']);
        $this->assertSame(1, (int) $subtasks[0]['subtasks_count']);
    }

    /**
     * A chain of tasks, each the child of the one before.
     *
     * @param int $levels
     * @param string $prefix
     * @return array<int, int> Ids, top first.
     */
    /**
     * ⚠️ A NEW SUB-TASK IS NUMBERED AMONG ITS SIBLINGS, not among the board's
     * top-level cards. It carries no section, so the append used to ask for
     * "the unsectioned bucket" and counted every top-level unsectioned CARD on
     * the board — a group the row is never drawn in. On a board with three of
     * those, the first child of a parent arrived at position 4 among one
     * sibling and sorted last until something else triggered a resequence.
     */
    public function test_a_new_sub_task_is_numbered_among_its_siblings_not_the_boards_cards(): void
    {
        // Three top-level cards in the unsectioned bucket: 0, 1, 2.
        foreach (['One', 'Two', 'Three'] as $title) {
            $this->tasks->create($this->spaceId, ['title' => $title], (int) $this->owner->id);
        }

        $parent = $this->tasks->create($this->spaceId, ['title' => 'Parent'], (int) $this->owner->id);

        $first = $this->tasks->create($this->spaceId, [
            'title' => 'First child',
            'parent_task_id' => (int) $parent->id,
        ], (int) $this->owner->id);

        $second = $this->tasks->create($this->spaceId, [
            'title' => 'Second child',
            'parent_task_id' => (int) $parent->id,
        ], (int) $this->owner->id);

        // ⚠️ THIS ASSERTED `[1, 2]` WHEN A PLACE WAS A NUMBER, and the number
        // is gone: an append no longer counts a group, it takes a rank after
        // the group's last one. What survives the change is the property the
        // number was evidence FOR — the two children are ranked against each
        // other — and the ordering assertion below, which is what the number
        // was only ever standing in for.
        $ranks = [$this->placeOf((int) $first->id), $this->placeOf((int) $second->id)];

        $this->assertNotSame('', $ranks[0], 'a sub-task was appended with no rank at all');
        $this->assertNotSame('', $ranks[1], 'a sub-task was appended with no rank at all');
        $this->assertLessThan(
            0,
            RankOrder::compare($ranks[0], $ranks[1]),
            'a sub-task was ranked against the board rather than against its parent'
        );

        // And they are drawn in that order, which is the point of the number.
        $this->assertSame(
            [(int) $first->id, (int) $second->id],
            $this->childOrder((int) $parent->id)
        );
    }

    /**
     * The one row in a `tasks`-shaped prop array carrying this id, or null.
     *
     * @param array<int, array<string, mixed>> $rows
     * @param int $taskId
     * @return array<string, mixed>|null
     */
    private function rowIn(array $rows, int $taskId): ?array
    {
        foreach ($rows as $row) {
            if ((int) $row['id'] === $taskId) {
                return $row;
            }
        }

        return null;
    }

    /**
     * Where a task sits on this test's board — a rank, compared with
     * {@see RankOrder::compare()} rather than with `<`, because PHP compares
     * two numeric strings numerically and every database compares them as text.
     *
     * @param int $taskId
     * @return string '' when the row is on no board.
     */
    private function placeOf(int $taskId): string
    {
        return (string) DB::table('space_links')
            ->where('task_id', $taskId)
            ->where('space_id', $this->spaceId)
            ->value(RankOrder::COLUMN);
    }

    /**
     * Which section a task is filed under on this test's board.
     *
     * ⚠️ ASKED OF THE MEMBERSHIP, because that is where it is written. A task
     * has no section of its own: the same task is filed in Doing on one board
     * and in Planned on the next.
     *
     * @param int $taskId
     * @return int|null
     */
    private function sectionOf(int $taskId): ?int
    {
        $value = DB::table('space_links')
            ->where('task_id', $taskId)
            ->where('space_id', $this->spaceId)
            ->value('section_id');

        return $value === null ? null : (int) $value;
    }

    /**
     * The top-level ids in a section, in the order the board draws them.
     *
     * @param int|null $sectionId
     * @return array<int, int>
     */
    private function orderIn(?int $sectionId): array
    {
        return Task::inSpace($this->spaceId)
            ->where('space_links.section_id', $sectionId)
            ->whereNull('tasks.parent_task_id')
            ->orderBy('link_rank')
            ->orderBy('tasks.id')
            ->pluck('tasks.id')
            ->map(fn ($id): int => (int) $id)
            ->all();
    }

    /**
     * The ids under a parent, in the order they are drawn beneath it.
     *
     * @param int $parentId
     * @return array<int, int>
     */
    private function childOrder(int $parentId): array
    {
        return Task::inSpace($this->spaceId)
            ->where('tasks.parent_task_id', $parentId)
            ->orderBy('link_rank')
            ->orderBy('tasks.id')
            ->pluck('tasks.id')
            ->map(fn ($id): int => (int) $id)
            ->all();
    }

    private function chain(int $levels, string $prefix = 'Level'): array
    {
        $ids = [];
        $parentId = null;

        for ($depth = 0; $depth < $levels; $depth++) {
            $task = $this->tasks->create($this->spaceId, [
                'title' => $prefix . ' ' . $depth,
                'parent_task_id' => $parentId,
            ], (int) $this->owner->id);

            $ids[] = (int) $task->id;
            $parentId = (int) $task->id;
        }

        return $ids;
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
