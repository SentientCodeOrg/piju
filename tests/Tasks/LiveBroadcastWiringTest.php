<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Task;
use App\Models\FieldDefinition;
use App\Models\Space;
use App\Services\TaskAccessService;
use App\Services\TaskFieldService;
use App\Services\TaskLiveBroadcaster;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * That a write actually reaches the live channel — the half LiveBroadcastTest
 * cannot see.
 *
 * ⚠️ ITS SIBLING TESTS THE COLLECTOR BY CALLING touch() BY HAND, and that is
 * exactly the gap this file closes. The first version of the feature hooked
 * `FieldValue` model events and stopped there; the events never fire,
 * because a field answer is written with `DB::table(...)->updateOrInsert()` and
 * cleared with a mass `->delete()` on a builder. Every unit test passed and
 * every live board missed every Status change. So what is asserted here is the
 * WIRING: save a thing, and see the touch arrive.
 *
 * ⚠️ THE BROADCASTER IS SWAPPED IN THE CONTAINER, not mocked at the driver.
 * AppServiceProvider registers it as a singleton and the model listeners
 * resolve it per call, so an instance bound here is the one they find —
 * without standing up a broadcast driver, which would be a test of Laravel.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/LiveBroadcastWiringTest.php
 */
final class LiveBroadcastWiringTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        '2026_08_23_120000_create_task_space_links',
        // Where a card sits on a board is the membership's fact and no longer a
        // column on `tasks` — this drops the mirror, so a fixture without it
        // tests a schema that no instance has.
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        // Phase 3 stage 2 dual write: TaskFieldService::create() and
        // reorder() now write a rank alongside every position — see
        // dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md.
        '2026_08_31_162252_add_rank_to_task_field_definitions',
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
    private TaskFieldService $fields;
    private int $ownerId = 0;
    private int $spaceId = 0;
    private int $otherSpaceId = 0;

    /** @var object&TaskLiveBroadcaster */
    private $live;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        // ⚠️ BOUND BEFORE ANYTHING RESOLVES THE REAL ONE. TaskFieldService takes
        // it as a constructor argument, so a swap after that service is built
        // would leave the old instance behind it.
        $this->live = new class () extends TaskLiveBroadcaster {
            /** @var array<int, array{0: int|null, 1: int|null}> */
            public array $touched = [];

            public function touch(?int $spaceId, ?int $taskId = null): void
            {
                $this->touched[] = [$spaceId, $taskId];
            }
        };

        $this->app->instance(TaskLiveBroadcaster::class, $this->live);

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = app(TaskService::class);
        $this->fields = app(TaskFieldService::class);

        $this->ownerId = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(
            ['name' => 'Gala', 'visibility' => 'tenant'],
            $this->ownerId
        )->id;
        $this->otherSpaceId = (int) $this->spaces->create(
            ['name' => 'Comms', 'visibility' => 'tenant'],
            $this->ownerId
        )->id;
        $this->access->flush();
    }

    public function test_creating_a_task_tells_its_board(): void
    {
        $this->live->touched = [];

        $task = $this->task('Book the hall');

        $this->assertContains($this->spaceId, $this->spaces());
        $this->assertContains((int) $task->id, $this->taskIds());
    }

    public function test_editing_a_task_tells_its_board(): void
    {
        $task = $this->task('Book the hall');
        $this->live->touched = [];

        $this->tasks->update($task, ['title' => 'Book the other hall'], $this->ownerId);

        $this->assertContains($this->spaceId, $this->spaces());
    }

    /**
     * ⚠️ THE ONE THE MODEL EVENTS MISS. `setValue()` writes through the query
     * builder, so nothing here comes from Eloquent — if TaskFieldService stops
     * announcing by hand, this is what fails.
     */
    public function test_answering_a_custom_field_tells_the_board(): void
    {
        $task = $this->task('Book the hall');
        $field = $this->fields->create(
            Space::find($this->spaceId),
            ['name' => 'Stage', 'type' => FieldDefinition::TYPE_TEXT],
            $this->ownerId
        );

        $this->live->touched = [];

        $this->fields->setValue($task, (int) $field->id, 'Booked', $this->ownerId);

        $this->assertContains($this->spaceId, $this->spaces());
    }

    /**
     * ⚠️ AND CLEARING ONE, which is a mass delete on a builder — a second
     * statement Eloquent never sees.
     */
    public function test_clearing_a_custom_field_tells_the_board(): void
    {
        $task = $this->task('Book the hall');
        $field = $this->fields->create(
            Space::find($this->spaceId),
            ['name' => 'Stage', 'type' => FieldDefinition::TYPE_TEXT],
            $this->ownerId
        );
        $this->fields->setValue($task, (int) $field->id, 'Booked', $this->ownerId);

        $this->live->touched = [];

        $this->fields->setValue($task, (int) $field->id, '', $this->ownerId);

        $this->assertContains($this->spaceId, $this->spaces());
    }

    public function test_adding_a_field_tells_the_board_it_is_a_column_on(): void
    {
        $this->live->touched = [];

        $this->fields->create(
            Space::find($this->spaceId),
            ['name' => 'Stage', 'type' => FieldDefinition::TYPE_TEXT],
            $this->ownerId
        );

        $this->assertContains($this->spaceId, $this->spaces());
    }

    /**
     * ⚠️ THE COLUMN ORDER IS WRITTEN WITH THE QUERY BUILDER TOO, one statement
     * per field, so it has the same no-model-event problem as an answer.
     */
    public function test_reordering_the_columns_tells_the_board(): void
    {
        $space = Space::find($this->spaceId);
        $one = $this->fields->create($space, ['name' => 'Stage', 'type' => FieldDefinition::TYPE_TEXT], $this->ownerId);
        $two = $this->fields->create($space, ['name' => 'Budget', 'type' => FieldDefinition::TYPE_TEXT], $this->ownerId);

        $this->live->touched = [];

        $this->fields->reorder($space, [(int) $two->id, (int) $one->id], $this->ownerId);

        $this->assertContains($this->spaceId, $this->spaces());
    }

    /**
     * ⚠️ BOTH BOARDS. The card has to leave one as well as arrive on the other,
     * and only the row's ORIGINAL space_id knows where it came from.
     */
    public function test_moving_a_task_between_boards_tells_both(): void
    {
        $task = $this->task('Book the hall');
        $this->live->touched = [];

        $this->tasks->moveToSpace($task, $this->otherSpaceId, $this->ownerId);

        $spaces = $this->spaces();

        $this->assertContains($this->spaceId, $spaces);
        $this->assertContains($this->otherSpaceId, $spaces);
    }

    /**
     * The subtree is re-homed through the query builder, so no model event
     * names a sub-task's old board unless setHome() does.
     */
    public function test_a_new_home_tells_the_board_a_sub_task_left(): void
    {
        $third = (int) $this->spaces->create(['name' => 'Ops', 'visibility' => 'tenant'], $this->ownerId)->id;
        $this->access->flush();
        $parent = $this->task('Parent');
        $child = $this->tasks->create($this->spaceId, ['title' => 'Child', 'parent_task_id' => $parent->id], $this->ownerId);
        $links = app(\App\Services\TaskSpaceLinkService::class);
        $links->link($parent, $this->otherSpaceId, null, $this->ownerId);
        $links->link($parent, $third, null, $this->ownerId);
        DB::table('space_links')->where('task_id', $child->id)->update(['is_home' => false]);
        DB::table('space_links')->where('task_id', $child->id)->where('space_id', $third)->update(['is_home' => true]);
        DB::table('tasks')->where('id', $child->id)->update(['space_id' => $third]);
        $this->live->touched = [];

        $links->setHome($parent->fresh(), $this->otherSpaceId, $this->ownerId);

        $this->assertContains($third, $this->spaces());
    }

    public function test_deleting_a_task_tells_its_board(): void
    {
        $task = $this->task('Book the hall');
        $this->live->touched = [];

        $this->tasks->delete($task, $this->ownerId);

        $this->assertContains($this->spaceId, $this->spaces());
    }

    /**
     * @return array<int, int|null>
     */
    private function spaces(): array
    {
        return array_map(static fn (array $pair) => $pair[0], $this->live->touched);
    }

    /**
     * @return array<int, int|null>
     */
    private function taskIds(): array
    {
        return array_map(static fn (array $pair) => $pair[1], $this->live->touched);
    }

    private function task(string $title): Task
    {
        return $this->tasks->create($this->spaceId, ['title' => $title], $this->ownerId);
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }

    /**
     * ⚠️ AN ID, NOT A MODEL. Nothing here needs an User instance — every
     * service in the product takes an actor id — and `User::findOrFail()` is
     * Eloquent's magic static, which plain PHPStan cannot resolve and which
     * only passes elsewhere because it predates the baseline.
     *
     * @param string $name
     * @param string[] $permissions
     * @return int
     */
    private function admin(string $name, array $permissions): int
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

        return $id;
    }
}
