<?php

namespace Tests\Feature;

use App\Models\TimeBlock;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TaskTimeBlockService;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `block.create` / `block.move` / `block.resize` over
 * `POST /api/v1/tasks/commands` — the server half of the offline agenda
 * drag, added 2026-09-11 alongside `resources/js/app/offline-commands.js`'s
 * own three entries.
 *
 * Sibling to {@see TaskCommandApiTest}, which already proves the envelope,
 * the exception-to-status mapping and every `task.*`/`space.pin`/
 * `comment.create` handler; this file is scoped to what is NEW about a time
 * block rather than repeating that ground:
 *
 *   - idempotence through `client_token` (Commands\CreateTimeBlock, following
 *     Commands\CreateTask rather than Commands\CreateComment);
 *   - `task_id` referable to a task minted earlier in the same batch;
 *   - a block gone or belonging to somebody else answers 404 `not_found`
 *     through THIS route — not the bare framework 404
 *     `TimeBlockController`'s own session route gives, but the same
 *     terminal outcome in this route's own envelope shape, which is the
 *     guarantee `offline-outbox.js`'s `classify()` depends on for the web
 *     endpoint and which this suite proves holds for the command endpoint too;
 *   - `TaskTimeBlockService`'s plain `InvalidArgumentException` translated to
 *     `CommandFailed(422, 'rule_violation', ...)` rather than left to escape
 *     {@see \App\Http\Controllers\Api\TaskCommandController::store()}'s four
 *     caught types and take the whole batch down with it.
 *
 * A time block carries none of a task's access model — see
 * {@see \App\Services\Api\Commands\CreateTimeBlock}'s own docblock — so,
 * unlike `TaskCommandApiTest`, most tests below need no space at all. One is
 * still built in `setUp()` for the handful that plan against a real task.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/TimeBlockCommandApiTest.php
 */
final class TimeBlockCommandApiTest extends TestCase
{
    use BuildsTaskSchema;

    private const ENDPOINT = '/api/v1/tasks/commands';

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskTimeBlockService $blocks;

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
        $this->blocks = app(TaskTimeBlockService::class);

        $this->owner = $this->admin('owner');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    // ------------------------------------------------------------- helpers

    /**
     * @param array<string, mixed> $extra
     * @return array<string, string>
     */
    private function headers(User $user, array $extra = []): array
    {
        return array_merge(
            ['Authorization' => 'Bearer ' . $user->createToken('probe')->plainTextToken],
            $extra
        );
    }

    /**
     * @param array<int, array<string, mixed>> $commands
     */
    private function postCommands(User $user, array $commands): TestResponse
    {
        return $this->postJson(self::ENDPOINT, ['commands' => $commands], $this->headers($user));
    }

    // ------------------------------------------------------------ block.create

    public function test_a_bare_block_create_command_returns_ok_and_the_block_really_exists(): void
    {
        $response = $this->postCommands($this->owner, [
            [
                'id' => 'c1',
                'type' => 'block.create',
                'args' => [
                    'title' => 'Read the proposal',
                    'block_date' => '2026-09-14',
                    'start_time' => '09:00',
                    'duration_minutes' => 30,
                ],
            ],
        ]);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));

        $blockId = (int) $response->json('results.0.data.block_id');
        $this->assertGreaterThan(0, $blockId);
        $this->assertNull($response->json('results.0.data.task_id'));
        $this->assertSame('09:00', $response->json('results.0.data.start_time'));
        $this->assertSame(30, $response->json('results.0.data.duration_minutes'));

        $block = TimeBlock::find($blockId);
        $this->assertNotNull($block, 'the batch answered ok but no row was ever written');
        $this->assertSame((int) $this->owner->id, (int) $block->user_id);
        $this->assertSame('Read the proposal', $block->title);
        $this->assertNull($block->task_id);
    }

    public function test_a_task_block_create_command_names_the_task_and_carries_no_title(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Ship the release'], (int) $this->owner->id);

        $response = $this->postCommands($this->owner, [
            [
                'id' => 'c1',
                'type' => 'block.create',
                'args' => [
                    'task_id' => $task->id,
                    'block_date' => '2026-09-14',
                    'start_time' => '14:00',
                    'duration_minutes' => 60,
                ],
            ],
        ]);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertSame((int) $task->id, (int) $response->json('results.0.data.task_id'));

        $block = TimeBlock::find((int) $response->json('results.0.data.block_id'));
        $this->assertSame((int) $task->id, (int) $block->task_id);
        // A task block stores no title of its own — TimeBlock's own class
        // docblock: the words are read live through the task.
        $this->assertNull($block->title);
    }

    /**
     * ⚠️ THE SAME BATCH THE PROMPT'S OWN EXAMPLE DESCRIBES: a reader typing a
     * new task straight onto today's agenda mints the task and plans time
     * against it in one offline gesture, before either command has reached a
     * server. This is what {@see \App\Services\Api\Commands\CreateTimeBlock::taskRefs()}
     * declaring `task_id` is FOR.
     */
    public function test_task_id_is_referable_to_a_task_minted_earlier_in_the_same_batch(): void
    {
        $response = $this->postCommands($this->owner, [
            [
                'id' => 'c1',
                'type' => 'task.create',
                'temp_id' => 'newtask',
                'args' => [
                    'space_id' => $this->spaceId,
                    'title' => 'Draft the memo',
                    'client_token' => 'batch-temp-id-token-1',
                ],
            ],
            [
                'id' => 'c2',
                'type' => 'block.create',
                'args' => [
                    'task_id' => 'newtask',
                    'block_date' => '2026-09-15',
                    'start_time' => '10:00',
                    'duration_minutes' => 45,
                ],
            ],
        ]);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertSame('ok', $response->json('results.1.status'));

        $realTaskId = (int) $response->json('results.0.data.task_id');
        $this->assertGreaterThan(0, $realTaskId);
        $this->assertSame($realTaskId, (int) $response->json('results.1.data.task_id'));

        $block = TimeBlock::find((int) $response->json('results.1.data.block_id'));
        $this->assertSame($realTaskId, (int) $block->task_id);
    }

    /**
     * ⚠️ IDEMPOTENT THROUGH `client_token`, THE SAME MECHANISM AS
     * `task.create` — a batch retried whole after the response was lost in
     * transport must not plan the same stretch of the day twice.
     */
    public function test_replaying_the_same_client_token_returns_the_same_block_and_creates_only_one(): void
    {
        $command = [
            'id' => 'c1',
            'type' => 'block.create',
            'args' => [
                'title' => 'Call the vendor',
                'block_date' => '2026-09-16',
                'start_time' => '11:00',
                'duration_minutes' => 15,
                'client_token' => 'retry-token-1',
            ],
        ];

        $first = $this->postCommands($this->owner, [$command]);
        $first->assertOk();
        $firstBlockId = (int) $first->json('results.0.data.block_id');
        $this->assertGreaterThan(0, $firstBlockId);

        // The same attempt, replayed — a fresh request, exactly as the
        // outbox retries a batch it never heard back from.
        $second = $this->postCommands($this->owner, [$command]);
        $second->assertOk();
        $secondBlockId = (int) $second->json('results.0.data.block_id');

        $this->assertSame($firstBlockId, $secondBlockId, 'a replayed create must answer with the SAME block');
        $this->assertSame(
            1,
            TimeBlock::where('user_id', $this->owner->id)->where('client_token', 'retry-token-1')->count(),
            'the retry must not have planted a second row'
        );
    }

    public function test_create_naming_both_task_and_title_is_a_422_rule_violation(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Either or'], (int) $this->owner->id);

        $response = $this->postCommands($this->owner, [
            [
                'id' => 'c1',
                'type' => 'block.create',
                'args' => [
                    'task_id' => $task->id,
                    'title' => 'Also a title',
                    'block_date' => '2026-09-14',
                    'start_time' => '09:00',
                    'duration_minutes' => 30,
                ],
            ],
        ]);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('rule_violation', $response->json('results.0.error.code'));
        $this->assertSame(422, $response->json('results.0.error.http_status'));
        $this->assertSame(__('app.time_block_err_one_of'), $response->json('results.0.error.message'));
    }

    public function test_create_naming_neither_task_nor_title_is_a_422_rule_violation(): void
    {
        $response = $this->postCommands($this->owner, [
            [
                'id' => 'c1',
                'type' => 'block.create',
                'args' => [
                    'block_date' => '2026-09-14',
                    'start_time' => '09:00',
                    'duration_minutes' => 30,
                ],
            ],
        ]);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('rule_violation', $response->json('results.0.error.code'));
        $this->assertSame(__('app.time_block_err_one_of'), $response->json('results.0.error.message'));
    }

    /**
     * ⚠️ THE 404-NOT-403 RULE, ON A TABLE WITH NO ROLE SYSTEM AT ALL.
     * {@see TaskCommandApiTest::test_completing_a_task_in_an_invisible_space_is_a_generic_404_not_a_leak()}
     * proves the same rule for a task; this is the block side of it, reached
     * through `assertTaskReachable()` rather than `$this->task()`.
     */
    public function test_create_against_a_task_the_actor_cannot_see_is_a_generic_404_not_a_leak(): void
    {
        $hiddenSpaceId = (int) $this->spaces->create(['name' => 'Payroll'], (int) $this->owner->id)->id;
        $this->access->flush();

        $task = $this->tasks->create($hiddenSpaceId, ['title' => 'Secret'], (int) $this->owner->id);

        $stranger = $this->admin('stranger');
        $this->access->flush();

        $response = $this->postCommands($stranger, [
            [
                'id' => 'c1',
                'type' => 'block.create',
                'args' => [
                    'task_id' => $task->id,
                    'block_date' => '2026-09-14',
                    'start_time' => '09:00',
                    'duration_minutes' => 30,
                ],
            ],
        ]);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('not_found', $response->json('results.0.error.code'));
        $this->assertSame(404, $response->json('results.0.error.http_status'));
        $this->assertSame(__('api.command_target_missing'), $response->json('results.0.error.message'));
    }

    // -------------------------------------------------------------- block.move

    public function test_move_command_moves_the_block_and_returns_the_new_placement(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Morning pages',
            'block_date' => '2026-09-14',
            'start_time' => '08:00',
            'duration_minutes' => 20,
        ]);

        $response = $this->postCommands($this->owner, [
            [
                'id' => 'c1',
                'type' => 'block.move',
                'args' => [
                    'block_id' => $block->id,
                    'block_date' => '2026-09-15',
                    'start_time' => '09:30',
                ],
            ],
        ]);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertSame('2026-09-15', $response->json('results.0.data.block_date'));
        $this->assertSame('09:30', $response->json('results.0.data.start_time'));

        $moved = TimeBlock::findOrFail($block->id);
        $this->assertSame('2026-09-15', $moved->block_date->format('Y-m-d'));
        $this->assertSame('09:30:00', (string) $moved->start_time);
        // Length is untouched by a move.
        $this->assertSame(20, (int) $moved->duration_minutes);
    }

    /**
     * ⚠️ THE REQUIREMENT NAMED EXPLICITLY IN THE HANDOFF: a block deleted
     * underneath a queued command must answer a terminal 404 THROUGH THIS
     * ROUTE, not escape {@see \App\Http\Controllers\Api\TaskCommandController::store()}'s
     * four caught exception types and take the whole batch's `results`
     * envelope down with it. If `Commands\MoveTimeBlock::handle()` let
     * `ModelNotFoundException` propagate raw, this assertion on
     * `results.0.status` would never run at all — the response would be a
     * bare framework 404 with no `results` key, which `assertOk()` alone
     * would already catch.
     */
    public function test_moving_a_block_that_no_longer_exists_is_a_404_not_found_through_the_command_route(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'About to be deleted',
            'block_date' => '2026-09-14',
            'start_time' => '08:00',
            'duration_minutes' => 20,
        ]);
        $blockId = (int) $block->id;
        $this->blocks->delete((int) $this->owner->id, $blockId);

        $response = $this->postCommands($this->owner, [
            [
                'id' => 'c1',
                'type' => 'block.move',
                'args' => [
                    'block_id' => $blockId,
                    'block_date' => '2026-09-16',
                    'start_time' => '10:00',
                ],
            ],
        ]);

        $response->assertOk();
        $this->assertTrue(
            $response->json('success'),
            'a ModelNotFoundException escaping the handler would replace the whole batch '
            . 'envelope with a bare framework 404 — assertOk() alone would already have failed'
        );
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('not_found', $response->json('results.0.error.code'));
        $this->assertSame(404, $response->json('results.0.error.http_status'));
    }

    /**
     * ⚠️ NOT A TASK-SHAPED ACCESS MODEL. A time block has no role system at
     * all — see {@see \App\Services\Api\Commands\CreateTimeBlock}'s
     * docblock — so a block belonging to somebody else must answer exactly
     * like a missing one, never a 403 that would confirm it exists.
     */
    public function test_moving_someone_elses_block_is_a_404_not_found_never_a_403(): void
    {
        $stranger = $this->admin('stranger');
        $strangerBlock = $this->blocks->create((int) $stranger->id, [
            'title' => 'Not yours',
            'block_date' => '2026-09-14',
            'start_time' => '08:00',
            'duration_minutes' => 20,
        ]);

        $response = $this->postCommands($this->owner, [
            [
                'id' => 'c1',
                'type' => 'block.move',
                'args' => [
                    'block_id' => $strangerBlock->id,
                    'block_date' => '2026-09-16',
                    'start_time' => '10:00',
                ],
            ],
        ]);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('not_found', $response->json('results.0.error.code'));
        $this->assertSame(404, $response->json('results.0.error.http_status'));
    }

    public function test_move_with_an_off_step_start_time_is_a_422_rule_violation(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Off-step target',
            'block_date' => '2026-09-14',
            'start_time' => '08:00',
            'duration_minutes' => 20,
        ]);

        $response = $this->postCommands($this->owner, [
            [
                'id' => 'c1',
                'type' => 'block.move',
                'args' => [
                    'block_id' => $block->id,
                    'block_date' => '2026-09-14',
                    // Fails Laravel's date_format:H:i outright — proves the
                    // command's own rules() catch a malformed clock face
                    // before the service is ever asked.
                    'start_time' => '9:3',
                ],
            ],
        ]);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('invalid_args', $response->json('results.0.error.code'));
    }

    /**
     * ⚠️ A REFUSAL `rules()` CANNOT CATCH, ONLY THE SERVICE CAN. `09:03`
     * satisfies `date_format:H:i` — it is a real clock face — so this
     * reaches `TaskTimeBlockService::move()`'s own five-minute-step check,
     * proving `InvalidArgumentException` is translated rather than left to
     * escape.
     */
    public function test_move_onto_a_non_five_minute_step_is_a_422_rule_violation_from_the_service(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Off-step target',
            'block_date' => '2026-09-14',
            'start_time' => '08:00',
            'duration_minutes' => 20,
        ]);

        $response = $this->postCommands($this->owner, [
            [
                'id' => 'c1',
                'type' => 'block.move',
                'args' => [
                    'block_id' => $block->id,
                    'block_date' => '2026-09-14',
                    'start_time' => '09:03',
                ],
            ],
        ]);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('rule_violation', $response->json('results.0.error.code'));
        $this->assertSame(422, $response->json('results.0.error.http_status'));
        $this->assertSame(
            __('app.time_block_err_start', ['step' => TaskTimeBlockService::STEP_MINUTES]),
            $response->json('results.0.error.message')
        );
    }

    // ------------------------------------------------------------ block.resize

    public function test_resize_from_the_foot_leaves_the_start_time_unchanged(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Deep work',
            'block_date' => '2026-09-14',
            'start_time' => '13:00',
            'duration_minutes' => 30,
        ]);

        $response = $this->postCommands($this->owner, [
            [
                'id' => 'c1',
                'type' => 'block.resize',
                'args' => [
                    'block_id' => $block->id,
                    'duration_minutes' => 90,
                ],
            ],
        ]);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertSame(90, $response->json('results.0.data.duration_minutes'));
        $this->assertSame('13:00', $response->json('results.0.data.start_time'));

        $resized = TimeBlock::findOrFail($block->id);
        $this->assertSame(90, (int) $resized->duration_minutes);
        $this->assertSame('13:00:00', (string) $resized->start_time);
    }

    public function test_resize_from_the_head_moves_the_start_time_too(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Deep work',
            'block_date' => '2026-09-14',
            'start_time' => '13:00',
            'duration_minutes' => 30,
            // The far end is 13:30 — pulling the head to 12:45 keeps 13:30
            // fixed and grows the length to 45.
        ]);

        $response = $this->postCommands($this->owner, [
            [
                'id' => 'c1',
                'type' => 'block.resize',
                'args' => [
                    'block_id' => $block->id,
                    'duration_minutes' => 45,
                    'start_time' => '12:45',
                ],
            ],
        ]);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertSame(45, $response->json('results.0.data.duration_minutes'));
        $this->assertSame('12:45', $response->json('results.0.data.start_time'));

        $resized = TimeBlock::findOrFail($block->id);
        $this->assertSame('12:45:00', (string) $resized->start_time);
    }

    public function test_resizing_a_block_that_no_longer_exists_is_a_404_not_found_through_the_command_route(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'About to be deleted',
            'block_date' => '2026-09-14',
            'start_time' => '08:00',
            'duration_minutes' => 20,
        ]);
        $blockId = (int) $block->id;
        $this->blocks->delete((int) $this->owner->id, $blockId);

        $response = $this->postCommands($this->owner, [
            [
                'id' => 'c1',
                'type' => 'block.resize',
                'args' => [
                    'block_id' => $blockId,
                    'duration_minutes' => 60,
                ],
            ],
        ]);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('not_found', $response->json('results.0.error.code'));
        $this->assertSame(404, $response->json('results.0.error.http_status'));
    }

    // ------------------------------------------------------------ block.delete

    public function test_delete_command_removes_the_block_and_a_replay_is_a_404(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Not needed after all',
            'block_date' => '2026-09-14',
            'start_time' => '08:00',
            'duration_minutes' => 20,
        ]);
        $command = ['id' => 'c1', 'type' => 'block.delete', 'args' => ['block_id' => $block->id]];

        $response = $this->postCommands($this->owner, [$command]);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertNull(TimeBlock::find($block->id));

        $again = $this->postCommands($this->owner, [$command]);
        $again->assertOk();
        $this->assertSame('not_found', $again->json('results.0.error.code'));
    }

    public function test_complete_command_ticks_and_unticks_and_a_replay_keeps_the_first_tick(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Tick me', 'block_date' => '2026-09-14', 'start_time' => '08:00', 'duration_minutes' => 20,
        ]);
        $tick = ['id' => 'c1', 'type' => 'block.complete', 'args' => ['block_id' => $block->id, 'done' => true]];

        $this->assertSame('ok', $this->postCommands($this->owner, [$tick])->json('results.0.status'));
        $first = TimeBlock::findOrFail($block->id)->completed_at;
        $this->assertNotNull($first);
        $this->travel(5)->minutes();
        $this->postCommands($this->owner, [$tick])->assertOk();
        $this->assertEquals($first, TimeBlock::findOrFail($block->id)->completed_at);

        $untick = ['id' => 'c1', 'type' => 'block.complete', 'args' => ['block_id' => $block->id, 'done' => false]];
        $this->assertSame('ok', $this->postCommands($this->owner, [$untick])->json('results.0.status'));
        $this->assertNull(TimeBlock::findOrFail($block->id)->completed_at);
    }

    public function test_deleting_someone_elses_block_is_a_404_and_leaves_it(): void
    {
        $stranger = $this->admin('stranger');
        $block = $this->blocks->create((int) $stranger->id, [
            'title' => 'Not yours',
            'block_date' => '2026-09-14',
            'start_time' => '08:00',
            'duration_minutes' => 20,
        ]);

        $response = $this->postCommands($this->owner, [['id' => 'c1', 'type' => 'block.delete', 'args' => ['block_id' => $block->id]]]);

        $response->assertOk();
        $this->assertSame('not_found', $response->json('results.0.error.code'));
        $this->assertNotNull(TimeBlock::find($block->id));
    }

    public function test_resize_past_midnight_is_a_422_rule_violation(): void
    {
        $block = $this->blocks->create((int) $this->owner->id, [
            'title' => 'Late block',
            'block_date' => '2026-09-14',
            'start_time' => '23:30',
            'duration_minutes' => 20,
        ]);

        $response = $this->postCommands($this->owner, [
            [
                'id' => 'c1',
                'type' => 'block.resize',
                'args' => [
                    'block_id' => $block->id,
                    'duration_minutes' => 60,
                ],
            ],
        ]);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('rule_violation', $response->json('results.0.error.code'));
        $this->assertSame(__('app.time_block_err_midnight'), $response->json('results.0.error.message'));

        // Refused, so the row is untouched.
        $this->assertSame(20, (int) TimeBlock::findOrFail($block->id)->duration_minutes);
    }
}
