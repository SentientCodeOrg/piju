<?php

namespace Tests\Feature\PermissionAudit;

use App\Http\Middleware\HandleInertiaRequests;
use App\Mcp\Wire;
use App\Services\Api\DeviceTokens;
use App\Models\CalendarFeed;
use App\Models\Label;
use App\Services\TaskFieldService;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Services\HomeStale;
use App\Services\Mine\TaskWireRow;
use App\Services\MyTaskQuery;
use App\Services\TaskEventRecorder;
use App\Services\OverviewDigest;
use App\Services\TaskActivityFeed;
use App\Services\TaskCalendarFeedService;

/**
 * HOLE (read leak), nine surfaces, one shape: a task homed on a board the
 * reader has no role in, and linked onto one they are on, is readable through
 * Task::visibleTo() — and every surface below printed `$task->space`, the
 * HOME, so the reader learnt that private board's name (and its columns,
 * labels and fields in the drawer). Each now names a board the reader can see
 * through Task::shownSpace(). A sub-task linked alone onto the reader's board
 * likewise must not read its private parent's title out loud.
 *
 * The documented exception stays: the names of labels ON the task draw on
 * every board it is on (multi-space design §5, "Labels").
 */
final class LinkedTaskNamesPrivateHomeBoardTest extends PermissionAuditCase
{
    private const SECRET = 'Secret-Home-Board';

    protected function linkerIsViewerOnHome(): bool
    {
        return false;
    }

    protected function setUp(): void
    {
        parent::setUp();

        $this->home->forceFill(['name' => self::SECRET])->save();

        // Overdue past HomeStale's threshold, so every Home card and the
        // still-relevant review draw it.
        $this->task->forceFill(['due_date' => now()->subDays(30)->toDateString()])->save();
        $this->assignToLinker($this->task);
    }

    /**
     * Assigned while the linker could see the home, then the home is closed to
     * them — the ordinary way a link-only assignee comes about (and it writes
     * the `alerts` row the For-you cards read).
     */
    private function assignToLinker(Task $task): void
    {
        $ownerId = (int) $this->owner->id;
        $this->spaces->addMember($this->home, (int) $this->linker->id, SpaceMember::ROLE_VIEWER, $ownerId);
        $this->access->flush();
        $this->tasks->assign($task->fresh(), (int) $this->linker->id, $ownerId);
        $this->spaces->removeMember($this->home->fresh(), (int) $this->linker->id, $ownerId);
        $this->access->flush();
    }

    /** @return array<string, mixed> An Inertia page's props, as the linker. */
    private function props(string $uri): array
    {
        $version = (string) (new HandleInertiaRequests())->version($this->app['request']);
        $response = $this->actingAs($this->linker)->withHeaders([
            'X-Inertia' => 'true',
            'X-Requested-With' => 'XMLHttpRequest',
            'X-Inertia-Version' => $version,
        ])->get($uri);
        $this->restore();

        $response->assertOk();

        return (array) $response->json('props');
    }

    private function assertUnnamed(mixed $payload, string $surface): void
    {
        $this->assertStringNotContainsString(
            self::SECRET,
            is_string($payload) ? $payload : (string) json_encode($payload),
            $surface . ' named a board the reader cannot see'
        );
    }

    /**
     * No board-id field anywhere in the payload names the private home. Only
     * the keys that carry a board id are read — never any integer.
     */
    private function assertNoHomeId(mixed $payload, string $surface): void
    {
        $home = (int) $this->home->id;
        $walk = function (mixed $node, string $path) use (&$walk, $home, $surface): void {
            if (!is_array($node)) {
                return;
            }

            foreach ($node as $key => $value) {
                if (in_array($key, ['spaceId', 'visibilitySpaceId', 'space_id'], true) && is_int($value)) {
                    $this->assertNotSame($home, $value, $surface . ' shipped the private home\'s id at ' . $path . '.' . $key);
                }

                $walk($value, $path . '.' . $key);
            }
        };

        $walk(is_string($payload) ? json_decode($payload, true) : json_decode((string) json_encode($payload), true), '');
    }

    public function test_the_drawer_names_the_readers_board_and_none_of_the_homes_structure(): void
    {
        $ownerId = (int) $this->owner->id;
        $this->spaces->createSection($this->home, 'Hidden-Section', $ownerId);
        Label::query()->create(['space_id' => (int) $this->home->id, 'name' => 'Secret-Label', 'color' => '#000000']);
        $this->access->flush();

        $response = $this->actingAs($this->linker)->getJson('/items/' . $this->task->id);
        $this->restore();

        $response->assertOk();
        $this->assertUnnamed($response->getContent(), 'the drawer');
        $this->assertSame('Far', $response->json('task.space.name'));
        $this->assertStringNotContainsString('Hidden-Section', (string) $response->getContent());
        $this->assertStringNotContainsString('Secret-Label', (string) $response->getContent());
        $this->assertArrayNotHasKey('space_id', (array) $response->json('task'));
        $this->assertNoHomeId($response->getContent(), 'the drawer');
    }

    public function test_the_drawer_gives_a_link_only_reader_the_shown_boards_columns_labels_and_fields(): void
    {
        $ownerId = (int) $this->owner->id;
        $this->spaces->createSection($this->far, 'Far-Column', $ownerId);
        Label::query()->create(['space_id' => (int) $this->far->id, 'name' => 'Far-Label', 'color' => '#000000']);
        app(TaskFieldService::class)->create($this->far, ['name' => 'Far-Field', 'type' => 'text'], $ownerId);
        app(TaskFieldService::class)->create($this->home, ['name' => 'Home-Field', 'type' => 'text'], $ownerId);
        $this->access->flush();

        $response = $this->actingAs($this->linker)->getJson('/items/' . $this->task->id);
        $this->restore();

        $response->assertOk();
        $this->assertContains('Far-Column', array_column((array) $response->json('task.sections'), 'name'));
        $this->assertContains('Far-Label', array_column((array) $response->json('available_labels'), 'name'));
        $this->assertSame(['Far-Field'], array_column((array) $response->json('task.custom_fields'), 'name'));
    }

    public function test_the_homes_own_reader_still_gets_the_homes_columns_labels_and_fields(): void
    {
        $ownerId = (int) $this->owner->id;
        $this->spaces->createSection($this->home, 'Home-Column', $ownerId);
        Label::query()->create(['space_id' => (int) $this->home->id, 'name' => 'Home-Label', 'color' => '#000000']);
        app(TaskFieldService::class)->create($this->home, ['name' => 'Home-Field', 'type' => 'text'], $ownerId);
        $this->access->flush();

        $response = $this->actingAs($this->owner)->getJson('/items/' . $this->task->id);
        $this->restore();

        $response->assertOk();
        $this->assertSame(self::SECRET, $response->json('task.space.name'));
        $this->assertSame((int) $this->home->id, $response->json('task.space_id'));
        $this->assertContains('Home-Column', array_column((array) $response->json('task.sections'), 'name'));
        $this->assertContains('Home-Label', array_column((array) $response->json('available_labels'), 'name'));
        $this->assertSame(['Home-Field'], array_column((array) $response->json('task.custom_fields'), 'name'));
    }

    public function test_a_wire_row_ships_the_readers_board_id_not_the_private_homes(): void
    {
        $task = Task::with(MyTaskQuery::renderRelations())->findOrFail($this->task->id);

        $row = TaskWireRow::fromTask($task, false, (int) $this->linker->id, null)->toArray();
        $this->assertSame((int) $this->far->id, $row['spaceId']);

        // The home's own reader still gets the home.
        $row = TaskWireRow::fromTask($task, true, (int) $this->owner->id, null)->toArray();
        $this->assertSame((int) $this->home->id, $row['spaceId']);
    }

    public function test_a_row_readable_only_through_an_unlisted_link_ships_no_private_home_id(): void
    {
        // A sub-task carried onto Far by its parent's link (is_listed = 0):
        // readable there, drawn nowhere, and not in /mine's listed `spaces`.
        $ownerId = (int) $this->owner->id;
        $parent = $this->tasks->create((int) $this->home->id, ['title' => 'Carried parent'], $ownerId);
        $child = $this->tasks->create((int) $this->home->id, ['title' => 'Carried child', 'parent_task_id' => (int) $parent->id], $ownerId);
        $this->links->link($parent->fresh(), (int) $this->far->id, null, $ownerId, false);
        $this->access->flush();
        $this->assertFalse((bool) \Illuminate\Support\Facades\DB::table('space_links')
            ->where('task_id', $child->id)->where('space_id', $this->far->id)->value('is_listed'));

        $task = Task::with(MyTaskQuery::renderRelations())->findOrFail($child->id);
        $row = TaskWireRow::fromTask($task, false, (int) $this->linker->id, null)->toArray();

        $this->assertSame((int) $this->far->id, $row['spaceId']);
        $this->assertNotSame((int) $this->home->id, $row['visibilitySpaceId'] ?? null);
    }

    public function test_the_drawer_timeline_does_not_name_the_homes_sections(): void
    {
        $ownerId = (int) $this->owner->id;
        $from = $this->spaces->createSection($this->home, 'Hidden-From', $ownerId);
        $to = $this->spaces->createSection($this->home, 'Hidden-To', $ownerId);
        app(TaskEventRecorder::class)->moved(
            $this->task,
            $ownerId,
            ['space_id' => (int) $this->home->id, 'section_id' => (int) $from->id],
            ['space_id' => (int) $this->home->id, 'section_id' => (int) $to->id]
        );
        $this->access->flush();

        $response = $this->actingAs($this->linker)->getJson('/items/' . $this->task->id);
        $this->restore();

        $response->assertOk();
        $this->assertNotEmpty($response->json('timeline'));
        $this->assertStringNotContainsString('Hidden-From', (string) $response->getContent());
        $this->assertStringNotContainsString('Hidden-To', (string) $response->getContent());

        // The home's own reader still reads the move by name.
        $response = $this->actingAs($this->owner)->getJson('/items/' . $this->task->id);
        $this->restore();

        $this->assertStringContainsString('Hidden-To', (string) json_encode($response->json('timeline')));
    }

    public function test_my_tasks_planner_and_focus_name_the_readers_board(): void
    {
        foreach (['/mine' => '/mine', space_path($this->far) => 'the board page', '/plan' => '/plan'] as $uri => $surface) {
            $props = $this->props($uri);
            // Present, so the absences below are about this task, not an empty page.
            $this->assertStringContainsString('Shared task', (string) json_encode($props), $surface . ' did not draw the task');
            $this->assertUnnamed($props, $surface);
            $this->assertNoHomeId($props, $surface);
        }

        // The calendar's chips carry their own `spaceId` (MineWire::taskFactsById()).
        $this->task->forceFill(['due_date' => now()->toDateString()])->save();
        $calendar = $this->props('/mine?view=calendar');
        $this->assertStringContainsString('Shared task', (string) json_encode($calendar), 'the calendar did not draw the task');
        $this->assertNoHomeId($calendar, 'the calendar');

        $focus = $this->props('/focus?task=' . $this->task->id);
        $this->assertUnnamed($focus, '/focus');
        $this->assertSame((int) $this->task->id, (int) ($focus['task']['id'] ?? 0));
        $this->assertStringContainsString('Far', (string) ($focus['task']['space'] ?? ''));
    }

    public function test_the_mcp_task_wire_names_the_readers_board(): void
    {
        $response = $this->postJson('/api/mcp', [
            'jsonrpc' => '2.0',
            'id' => 1,
            'method' => 'tools/call',
            'params' => ['name' => 'get_task', 'arguments' => (object) ['task_id' => (int) $this->task->id]],
        ], ['Authorization' => 'Bearer ' . $this->linker->createToken('agent', [DeviceTokens::MCP])->plainTextToken]);
        $this->restore();

        $response->assertOk();
        $this->assertFalse((bool) $response->json('result.isError'), (string) $response->json('result.content.0.text'));
        $this->assertUnnamed($response->getContent(), 'get_task');
        $this->assertSame('Far', $response->json('result.structuredContent.space'));

        // And with an explicit reader: the home's own reader still sees it named.
        $wire = Wire::task(Task::with(Wire::TASK_WITH)->findOrFail($this->task->id), (int) $this->owner->id);
        $this->assertSame(self::SECRET, $wire['space']);
    }

    public function test_home_cards_and_the_stale_review_name_the_readers_board(): void
    {
        $this->assertUnnamed($this->props('/'), 'Home');

        $assigned = app(OverviewDigest::class)->assignedRecently((int) $this->linker->id);
        $row = collect($assigned)->firstWhere('task_id', (int) $this->task->id);
        $this->assertNotNull($row, 'the assignment is still readable through Far');
        $this->assertSame('Far', $row['space_name']);

        $stale = app(HomeStale::class)->items((int) $this->linker->id);
        $this->assertNotEmpty($stale);
        $this->assertUnnamed($stale, 'the still-relevant review');
    }

    public function test_search_names_the_readers_board(): void
    {
        $response = $this->actingAs($this->linker)->getJson('/search/results?q=Shared');
        $this->restore();

        $response->assertOk();
        $this->assertContains((int) $this->task->id, array_column((array) $response->json('results'), 'id'));
        $this->assertUnnamed($response->getContent(), '/search/results');
        $this->assertUnnamed($this->props('/search?q=Shared'), '/search');
    }

    public function test_the_activity_feed_names_the_readers_board(): void
    {
        $bundles = app(TaskActivityFeed::class)->for((int) $this->linker->id)['bundles'];
        $bundle = collect($bundles)->first(fn (array $b): bool => (int) $b['task']['id'] === (int) $this->task->id);

        $this->assertNotNull($bundle, 'the task is readable through Far');
        $this->assertSame('Far', $bundle['task']['space_name']);
        $this->assertSame((int) $this->far->id, $bundle['task']['space_id']);
        $this->assertUnnamed($this->props('/activity'), '/activity');
    }

    public function test_the_activity_feed_does_not_name_the_homes_sections(): void
    {
        $ownerId = (int) $this->owner->id;
        $from = $this->spaces->createSection($this->home, 'Hidden-From', $ownerId);
        $to = $this->spaces->createSection($this->home, 'Hidden-To', $ownerId);
        app(TaskEventRecorder::class)->moved(
            $this->task,
            $ownerId,
            ['space_id' => (int) $this->home->id, 'section_id' => (int) $from->id],
            ['space_id' => (int) $this->home->id, 'section_id' => (int) $to->id]
        );
        $this->access->flush();

        $bundles = app(TaskActivityFeed::class)->for((int) $this->linker->id)['bundles'];
        $this->assertStringContainsString('Shared task', (string) json_encode($bundles));
        $this->assertStringNotContainsString('Hidden-From', (string) json_encode($bundles));
        $this->assertStringNotContainsString('Hidden-To', (string) json_encode($bundles));

        // The home's own reader still reads the move by name.
        $this->access->flush();
        $this->assertStringContainsString('Hidden-To', (string) json_encode(app(TaskActivityFeed::class)->for($ownerId)['bundles']));
    }

    public function test_the_calendar_feed_names_the_owners_board(): void
    {
        $feed = app(TaskCalendarFeedService::class)
            ->create((int) $this->linker->id, CalendarFeed::KIND_SPACE, 'Far', null, (int) $this->far->id);
        $this->app['auth']->forgetGuards();

        $response = $this->get(route('app.feed', ['token' => $feed->token]));
        $this->restore();

        $response->assertOk();
        $response->assertSee('Shared task');
        $this->assertUnnamed($response->getContent(), 'the calendar feed');
    }

    public function test_a_subtask_linked_alone_does_not_read_its_private_parents_title(): void
    {
        $ownerId = (int) $this->owner->id;
        $parent = $this->tasks->create((int) $this->home->id, ['title' => 'Secret-Parent'], $ownerId);
        $child = $this->tasks->create((int) $this->home->id, [
            'title' => 'Book the venue',
            'parent_task_id' => (int) $parent->id,
            'due_date' => now()->subDay()->toDateString(),
        ], $ownerId);
        $this->links->link($child->fresh(), (int) $this->far->id, null, $ownerId, false);
        $this->access->flush();
        $this->assignToLinker($child);

        $response = $this->actingAs($this->linker)->getJson('/items/' . $child->id);
        $this->restore();

        $response->assertOk();
        $this->assertNull($response->json('task.parent'));
        $this->assertArrayNotHasKey('parent_task_id', (array) $response->json('task'));
        $this->assertStringNotContainsString('Secret-Parent', (string) $response->getContent());
        $this->assertStringNotContainsString('Secret-Parent', (string) json_encode($this->props('/')));
    }
}
