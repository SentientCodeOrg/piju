<?php

namespace Tests\Feature;

use App\Models\Section;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The eight `section.*` commands (batch 3c) over `POST /api/v1/tasks/commands`
 * — each one the web's `SpaceSettingsController` route, queued. One test per
 * verb, plus the 404/403 split every handler inherits from `section()`.
 *
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/SectionCommandApiTest.php
 */
final class SectionCommandApiTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private User $owner;
    private Space $space;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner');
        $this->access->flush();
        $this->space = $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id);
        $this->access->flush();
    }

    private function run1(string $type, array $args, ?User $as = null): TestResponse
    {
        $who = $as ?? $this->owner;
        $response = $this->postJson('/api/v1/tasks/commands', [
            'commands' => [['id' => 'c1', 'type' => $type, 'args' => $args]],
        ], ['Authorization' => 'Bearer ' . $who->createToken('probe')->plainTextToken]);
        $this->app['auth']->forgetGuards();
        TenantContext::apply(TenantContext::membershipsFor((int) $this->owner->id), self::TENANT);

        return $response->assertOk();
    }

    private function section(string $name): Section
    {
        return $this->spaces->createSection($this->space, $name, (int) $this->owner->id);
    }

    /** @return list<string> */
    private function order(): array
    {
        return Section::query()->where('space_id', $this->space->id)->ordered()->pluck('name')->all();
    }

    public function test_create_appends_a_section_and_a_replayed_token_makes_one(): void
    {
        $this->section('To do');
        $args = ['space_id' => (int) $this->space->id, 'name' => 'Doing', 'client_token' => (string) Str::uuid()];

        $first = $this->run1('section.create', $args);
        $again = $this->run1('section.create', $args);

        $this->assertSame('ok', $first->json('results.0.status'));
        $this->assertSame($first->json('results.0.data.section_id'), $again->json('results.0.data.section_id'));
        $this->assertSame(['To do', 'Doing'], $this->order());
    }

    public function test_rename_changes_the_name_and_nothing_else(): void
    {
        $done = $this->section('Done');
        $done->forceFill(['is_done_section' => true])->save();

        $this->run1('section.rename', ['section_id' => (int) $done->id, 'name' => 'Shipped'])->assertJsonPath('results.0.status', 'ok');

        $done->refresh();
        $this->assertSame('Shipped', $done->name);
        $this->assertTrue($done->is_done_section);
    }

    public function test_done_turns_the_flag_on_and_off_and_keeps_the_name(): void
    {
        $doing = $this->section('Doing');

        $this->run1('section.done', ['section_id' => (int) $doing->id, 'is_done_section' => true])->assertJsonPath('results.0.data.is_done_section', true);
        $this->assertTrue($doing->refresh()->is_done_section);

        $this->run1('section.done', ['section_id' => (int) $doing->id, 'is_done_section' => false])->assertJsonPath('results.0.data.is_done_section', false);
        $this->assertFalse($doing->refresh()->is_done_section);
        $this->assertSame('Doing', $doing->name);
    }

    public function test_a_viewer_cannot_set_the_done_flag(): void
    {
        $doing = $this->section('Doing');
        $viewer = $this->admin('viewer');
        $this->spaces->addMember($this->space, (int) $viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->owner->id);
        $this->access->flush();

        $this->run1('section.done', ['section_id' => (int) $doing->id, 'is_done_section' => true], $viewer)
            ->assertJsonPath('results.0.error.http_status', 403);
        $this->assertFalse((bool) $doing->refresh()->is_done_section);
    }

    public function test_reorder_writes_the_named_order_and_ignores_a_foreign_id(): void
    {
        [$a, $b, $c] = [$this->section('A'), $this->section('B'), $this->section('C')];

        $this->run1('section.reorder', ['space_id' => (int) $this->space->id, 'section_ids' => [(int) $c->id, 999999, (int) $a->id, (int) $b->id]]);

        $this->assertSame(['C', 'A', 'B'], $this->order());
    }

    public function test_delete_moves_its_cards_to_no_section_on_that_board(): void
    {
        $doing = $this->section('Doing');
        $task = $this->tasks->create((int) $this->space->id, ['title' => 'Card'], (int) $this->owner->id);
        $this->tasks->move($task, (int) $doing->id, (int) $this->owner->id, null, null, null, TaskService::AT_END);

        $this->run1('section.delete', ['section_id' => (int) $doing->id])->assertJsonPath('results.0.status', 'ok');

        $this->assertSoftDeleted('sections', ['id' => $doing->id]);
        $this->assertNull(DB::table('space_links')->where('task_id', $task->id)->value('section_id'));
        $this->assertNull(DB::table('tasks')->where('id', $task->id)->value('deleted_at'), 'the card survives');
        // A second application finds nothing — `note.delete`'s story.
        $this->run1('section.delete', ['section_id' => (int) $doing->id])->assertJsonPath('results.0.error.code', 'not_found');
    }

    public function test_limit_answers_the_stored_value_and_null_clears(): void
    {
        $doing = $this->section('Doing');

        $this->run1('section.limit', ['section_id' => (int) $doing->id, 'limit' => 3])->assertJsonPath('results.0.data.limit', 3);
        $this->assertSame(3, $doing->refresh()->wip_limit);

        $this->run1('section.limit', ['section_id' => (int) $doing->id, 'limit' => TaskSpaceService::MAX_WIP_LIMIT + 1])
            ->assertJsonPath('results.0.status', 'error');
        $this->run1('section.limit', ['section_id' => (int) $doing->id, 'limit' => null])->assertJsonPath('results.0.data.limit', null);
        $this->assertNull($doing->refresh()->wip_limit);
    }

    public function test_colour_takes_the_palette_only_and_empty_clears(): void
    {
        $doing = $this->section('Doing');

        $this->run1('section.colour', ['section_id' => (int) $doing->id, 'color' => '#3b82f6'])->assertJsonPath('results.0.data.color', '#3b82f6');
        $this->run1('section.colour', ['section_id' => (int) $doing->id, 'color' => '#123456'])->assertJsonPath('results.0.status', 'error');
        $this->assertSame('#3b82f6', $doing->refresh()->color);

        $this->run1('section.colour', ['section_id' => (int) $doing->id, 'color' => ''])->assertJsonPath('results.0.data.color', '');
        $this->assertNull($doing->refresh()->color);
    }

    public function test_description_is_trimmed_and_blank_is_none(): void
    {
        $doing = $this->section('Doing');

        $this->run1('section.description', ['section_id' => (int) $doing->id, 'description' => '  In flight  '])
            ->assertJsonPath('results.0.data.description', 'In flight');
        $this->run1('section.description', ['section_id' => (int) $doing->id, 'description' => '   '])
            ->assertJsonPath('results.0.data.description', '');
        $this->assertNull($doing->refresh()->description);
    }

    public function test_duplicate_copies_the_section_and_its_cards_beside_it(): void
    {
        $doing = $this->section('Doing');
        $this->section('Done');
        $task = $this->tasks->create((int) $this->space->id, ['title' => 'Card'], (int) $this->owner->id);
        $this->tasks->move($task, (int) $doing->id, (int) $this->owner->id, null, null, null, TaskService::AT_END);

        $response = $this->run1('section.duplicate', ['section_id' => (int) $doing->id, 'name' => 'Doing copy']);

        $copyId = (int) $response->json('results.0.data.section_id');
        $this->assertSame((int) $this->space->id, $response->json('results.0.data.space_id'));
        $this->assertSame(['Doing', 'Doing copy', 'Done'], $this->order());
        $this->assertSame(1, DB::table('space_links')->where('section_id', $copyId)->count());
    }

    public function test_a_viewer_is_refused_403_and_a_stranger_404(): void
    {
        $doing = $this->section('Doing');
        $viewer = $this->admin('viewer');
        $this->spaces->addMember($this->space, (int) $viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->owner->id);
        $stranger = $this->admin('stranger');
        $this->access->flush();

        $this->run1('section.rename', ['section_id' => (int) $doing->id, 'name' => 'X'], $viewer)
            ->assertJsonPath('results.0.error.http_status', 403);
        $this->run1('section.rename', ['section_id' => (int) $doing->id, 'name' => 'X'], $stranger)
            ->assertJsonPath('results.0.error.http_status', 404);

        $this->assertSame('Doing', $doing->refresh()->name);
    }

    public function test_a_copy_follows_its_section_into_that_sections_own_workspace(): void
    {
        $second = $this->secondWorkspace('Second Org', $this->owner);
        TenantContext::actIn($second);
        $board = $this->spaces->create(['name' => 'Elsewhere'], (int) $this->owner->id);
        $doing = $this->spaces->createSection($board, 'Doing', (int) $this->owner->id);
        $this->access->flush();

        $response = $this->run1('section.duplicate', ['section_id' => (int) $doing->id, 'name' => 'Doing copy']);

        $copyId = (int) $response->json('results.0.data.section_id');
        $this->assertGreaterThan(0, $copyId, (string) $response->getContent());
        $this->assertSame($second, (int) DB::table('sections')->where('id', $copyId)->value('tenant_id'));
    }

    /** A board in a second workspace, with one section: the request's own workspace is the first. */
    private function elsewhere(): array
    {
        $second = $this->secondWorkspace('Second Org', $this->owner);
        TenantContext::actIn($second);
        $board = $this->spaces->create(['name' => 'Elsewhere'], (int) $this->owner->id);
        $doing = $this->spaces->createSection($board, 'Doing', (int) $this->owner->id);
        $task = $this->tasks->create((int) $board->id, ['title' => 'Card'], (int) $this->owner->id);
        $this->tasks->move($task, (int) $doing->id, (int) $this->owner->id, null, null, null, TaskService::AT_END);
        $this->access->flush();

        return [$second, $doing, $task];
    }

    public function test_a_rename_follows_its_section_into_that_sections_own_workspace(): void
    {
        [, $doing] = $this->elsewhere();

        $this->run1('section.rename', ['section_id' => (int) $doing->id, 'name' => 'Shipped'])->assertJsonPath('results.0.status', 'ok');

        $this->assertSame('Shipped', DB::table('sections')->where('id', $doing->id)->value('name'));
    }

    public function test_a_delete_follows_its_section_into_that_sections_own_workspace(): void
    {
        [, $doing, $task] = $this->elsewhere();

        $this->run1('section.delete', ['section_id' => (int) $doing->id])->assertJsonPath('results.0.status', 'ok');

        $this->assertSoftDeleted('sections', ['id' => $doing->id]);
        $this->assertNull(DB::table('space_links')->where('task_id', $task->id)->value('section_id'));
    }

    public function test_a_replayed_copy_token_copies_once_even_into_a_new_board(): void
    {
        $doing = $this->section('Doing');
        $args = ['section_id' => (int) $doing->id, 'name' => 'Doing copy', 'new_space_name' => 'Copies', 'client_token' => (string) Str::uuid()];

        // Two batches, as after a 5xx drops the first one's idempotency record.
        $first = $this->run1('section.duplicate', $args);
        $again = $this->run1('section.duplicate', $args);

        $this->assertSame($first->json('results.0.data.section_id'), $again->json('results.0.data.section_id'));
        $this->assertSame(1, Space::query()->where('name', 'Copies')->count());
        $this->assertSame(1, Section::query()->where('name', 'Doing copy')->count());
    }
}

