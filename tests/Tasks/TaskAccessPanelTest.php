<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceLinkService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Who can read a task, and through which spaces — GET /tasks/items/{task}/access.
 *
 * ⚠️ THE TWO RULES THIS FILE EXISTS FOR PULL IN OPPOSITE DIRECTIONS.
 *
 * The panel must not UNDERSTATE reach: access flows through every link row a
 * task has, listed or not, so it answers from
 * {@see TaskAccessService::taskSpaceIds()} rather than from the spaces block's
 * `linkedSpaceIds(…, true)`. A sub-task carried onto a space with its parent is
 * readable by that space's members and appears on no list.
 *
 * And it must not DISCLOSE: a task can sit on a private space the reader has no
 * role in — that is the point of being able to put one somewhere shared — so
 * that space is not named, not counted, and its members are not listed. The
 * caveat in the popover is drawn unconditionally, which is what keeps the
 * omission from being a signal.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TaskAccessPanelTest.php
 */
final class TaskAccessPanelTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        '2026_08_23_120000_create_task_space_links',
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;

    private User $owner;
    private User $mate;
    private User $viewer;
    private User $outsider;
    private int $spaceId = 0;
    private int $taskId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner');
        $this->mate = $this->admin('mate');
        $this->viewer = $this->admin('viewer');
        $this->outsider = $this->admin('outsider');
        $this->access->flush();

        // Private by default, which is what makes `outsider` a real outsider.
        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;

        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $this->mate->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $this->viewer->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->taskId = (int) $this->tasks->create($this->spaceId, ['title' => 'Books'], (int) $this->owner->id)->id;
    }

    public function test_it_names_the_space_the_task_is_on(): void
    {
        $body = $this->actingAs($this->owner)->getJson($this->url())->assertStatus(200)->json();

        $this->assertSame(['Ops'], array_column($body['spaces'], 'name'));
        $this->assertTrue($body['spaces'][0]['is_home']);
    }

    /**
     * Everybody with a role on the space, and nobody else. Same list the
     * assignee picker on that space is built from — one answer, several readers.
     */
    public function test_the_readers_are_the_space_membership(): void
    {
        $body = $this->actingAs($this->owner)->getJson($this->url())->json();
        $names = $this->readerNames($body, 0);

        sort($names);

        $this->assertSame(['Mate', 'Owner', 'Viewer'], $names);
    }

    /**
     * ⚠️ HOME FIRST. It is the space the task calls home — what its one-line
     * summary names — and an order that moved when somebody added a space would
     * move that meaning with it.
     *
     * Home is moved to the space linked SECOND, so the raw link rows are not
     * already in the order the answer has to come back in.
     */
    public function test_home_comes_first_whatever_order_the_links_were_written_in(): void
    {
        $second = $this->secondSpace('Comms');

        app(TaskSpaceLinkService::class)->setHome(Task::find($this->taskId), $second, (int) $this->owner->id);

        $body = $this->actingAs($this->owner)->getJson($this->url())->json();

        $this->assertSame(['Comms', 'Ops'], array_column($body['spaces'], 'name'));
        $this->assertTrue($body['spaces'][0]['is_home']);
        $this->assertFalse($body['spaces'][1]['is_home']);
    }

    /**
     * ⚠️ THE RULE THE SPACES BLOCK GETS WRONG FOR THIS QUESTION. A sub-task
     * carried onto a space with its parent has `is_listed = false`, so the block
     * does not offer it — removing it there is removing the parent. Access
     * flows down it all the same, and a panel that skipped it would name fewer
     * people than can read the task.
     */
    public function test_an_unlisted_link_still_grants_access_and_is_named(): void
    {
        $child = (int) $this->tasks->create(
            $this->spaceId,
            ['title' => 'Receipts', 'parent_task_id' => $this->taskId],
            (int) $this->owner->id
        )->id;

        $second = (int) $this->spaces->create(['name' => 'Comms'], (int) $this->owner->id)->id;
        $this->access->flush();

        // ⚠️ `false` IS WHAT MAKES THE CHILD'S LINK UNLISTED. The parent is
        // filed on Comms and the sub-task is carried along unfiled, which is
        // exactly the shape the spaces block cannot show.
        app(TaskSpaceLinkService::class)
            ->link(Task::find($this->taskId), $second, null, (int) $this->owner->id, false);

        $links = app(TaskSpaceLinkService::class);
        $this->assertNotContains($second, $links->linkedSpaceIds($child, true), 'fixture: the child link must be unlisted');
        $this->assertContains($second, $links->linkedSpaceIds($child), 'fixture: the child link must exist');

        $names = array_column(
            $this->actingAs($this->owner)->getJson('/items/' . $child . '/access')->json()['spaces'],
            'name'
        );

        $this->assertContains('Comms', $names);
    }

    /**
     * ⚠️ THE DISCLOSURE RULE. `mate` puts the task on a space `viewer` has no
     * role in. The task stays readable to `viewer` through Ops, so they still
     * get an answer — and that answer must not mention the other space, count
     * it, or name anybody who reads only through it.
     */
    public function test_a_space_the_reader_cannot_see_is_neither_named_nor_counted(): void
    {
        $this->privateSpaceOfMate();

        $body = $this->actingAs($this->viewer)->getJson($this->url())->assertStatus(200)->json();

        $this->assertSame(['Ops'], array_column($body['spaces'], 'name'));
        $this->assertCount(1, $body['spaces']);

        // `mate` reads Ops too, so their presence proves nothing; `outsider`
        // is on neither and must be absent whatever happens.
        $this->assertNotContains('Outsider', array_column($body['people'], 'name'));
    }

    /**
     * The same task, to somebody who holds a role on both. Nothing is hidden
     * from them, which is what makes the test above about the READER rather
     * than about the space.
     */
    public function test_the_same_task_names_both_spaces_to_a_reader_of_both(): void
    {
        $this->privateSpaceOfMate();

        $names = array_column(
            $this->actingAs($this->mate)->getJson($this->url())->json()['spaces'],
            'name'
        );

        $this->assertSame(['Ops', 'Mate only'], $names);
    }

    /**
     * ⚠️ A MAP KEYED BY ID, not a list repeated per space. Most people read
     * most spaces, and the browser joins on the id each space already carries.
     */
    public function test_the_people_travel_once_keyed_by_id(): void
    {
        $second = $this->secondSpace('Comms');

        $this->spaces->addMember(
            Space::find($second),
            (int) $this->mate->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();

        $body = $this->actingAs($this->owner)->getJson($this->url())->json();

        // Owner and mate read both spaces; each appears once in the map and by
        // id in both reader lists.
        $this->assertSame(
            (int) $this->owner->id,
            $body['people'][(string) $this->owner->id]['id']
        );
        $this->assertContains((int) $this->mate->id, $body['spaces'][0]['readers']);
        $this->assertContains((int) $this->mate->id, $body['spaces'][1]['readers']);
        $this->assertCount(1, array_filter(
            $body['people'],
            static fn (array $person): bool => $person['name'] === 'Mate'
        ));
    }

    /**
     * ⚠️ AN ADMIN WITH NO FULL NAME IS STILL LISTED. peopleOn() — who is ON the
     * task — skips one, because a row with no name says nothing. This list is
     * who can SEE it, and dropping somebody from that answer because their
     * profile is incomplete is the one failure this panel must not have.
     */
    public function test_a_nameless_admin_is_listed_under_their_handle(): void
    {
        DB::table('users')->where('id', (int) $this->mate->id)->update(['full_name' => '']);

        $body = $this->actingAs($this->owner)->getJson($this->url())->json();
        $person = $body['people'][(string) $this->mate->id];

        $this->assertSame('mate', $person['name']);
        $this->assertSame('M', $person['initials']);
        $this->assertContains((int) $this->mate->id, $body['spaces'][0]['readers']);
    }

    /**
     * Reading who else can read a task is a read, and the reader who most needs
     * the answer is often the one who cannot change it.
     */
    public function test_a_viewer_may_ask(): void
    {
        $this->actingAs($this->viewer)->getJson($this->url())->assertStatus(200);
    }

    /**
     * The route is scoped by the same Task::visibleTo() rule as every other
     * read here: a task the reader may not see is a 404, not an empty answer.
     */
    public function test_somebody_who_cannot_see_the_task_gets_a_404(): void
    {
        $this->actingAs($this->outsider)->getJson($this->url())->assertStatus(404);
    }

    /**
     * The names of the people who read through one of the answer's spaces.
     *
     * @param array<string, mixed> $body
     * @param int $index
     * @return string[]
     */
    private function readerNames(array $body, int $index): array
    {
        return array_map(
            static fn (int $id): string => $body['people'][(string) $id]['name'],
            $body['spaces'][$index]['readers']
        );
    }

    /**
     * A second space the owner may edit, with the task linked onto it.
     *
     * @param string $name
     * @return int
     */
    private function secondSpace(string $name): int
    {
        $id = (int) $this->spaces->create(['name' => $name], (int) $this->owner->id)->id;
        $this->access->flush();

        app(TaskSpaceLinkService::class)
            ->link(Task::find($this->taskId), $id, null, (int) $this->owner->id);

        return $id;
    }

    /**
     * A space only `mate` belongs to, with the task put onto it by them. The
     * task stays readable to everybody on Ops; the space does not.
     *
     * @return int
     */
    private function privateSpaceOfMate(): int
    {
        $id = (int) $this->spaces->create(['name' => 'Mate only'], (int) $this->mate->id)->id;
        $this->access->flush();

        app(TaskSpaceLinkService::class)
            ->link(Task::find($this->taskId), $id, null, (int) $this->mate->id);

        return $id;
    }

    private function url(): string
    {
        return '/items/' . $this->taskId . '/access';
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
     * @return User
     */
    private function admin(string $name): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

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
