<?php

namespace Tests\Feature;

use App\Http\Middleware\IdempotentWrite;
use App\Http\Middleware\SetApiTenantContext;
use App\Models\Attachment;
use App\Models\Label;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\User;
use App\Services\RecurrenceRule;
use App\Services\Api\DeviceTokens;
use App\Services\Api\TaskCommand;
use App\Services\Api\TaskCommandRegistry;
use App\Services\TaskAccessService;
use App\Services\TaskAttachmentService;
use App\Services\TaskDependencyService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `POST /api/v1/tasks/commands` — the offline outbox's batch endpoint.
 *
 * The envelope, the per-command result shape and the exception-to-status
 * mapping are all owned by {@see \App\Http\Controllers\Api\TaskCommandController};
 * this file exercises it the way the phone does — a real Sanctum bearer
 * token, not `actingAs()` — because `actingAs()` never goes near the
 * `auth:sanctum` guard the middleware actually depends on.
 *
 * Run with:
 *   DB_DATABASE=piju_test_7e php artisan test tests/Feature/TaskCommandApiTest.php
 */
final class TaskCommandApiTest extends TestCase
{
    use BuildsTaskSchema;

    private const ENDPOINT = '/api/v1/tasks/commands';

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;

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
     * @param array<string, mixed> $extraHeaders
     */
    private function postCommands(User $user, array $commands, array $extraHeaders = []): TestResponse
    {
        return $this->postJson(self::ENDPOINT, ['commands' => $commands], $this->headers($user, $extraHeaders));
    }

    /** A 16+ char key matching IdempotentWrite::KEY_PATTERN. */
    private function idempotencyKey(): string
    {
        return bin2hex(random_bytes(9));
    }

    /**
     * Stores real bytes through {@see TaskAttachmentService::store()} directly
     * — never through an HTTP upload — for the same reason
     * `TaskAttachmentApiTest::attachmentIdFor()` does: a prior request as one
     * actor would leave Sanctum's `RequestGuard` answering the next request
     * as that same actor regardless of the token it carries. See that
     * method's own docblock.
     */
    private function attach(Task $task, User $uploader, string $name = 'receipt.pdf'): Attachment
    {
        Storage::fake('local');

        $file = UploadedFile::fake()->create($name, 12, 'application/pdf');

        return app(TaskAttachmentService::class)->store($task, $file, (int) $uploader->id);
    }

    /**
     * `GET /api/v1/tasks/sync` as an arbitrary user.
     *
     * ⚠️ NOT `Tests\Concerns\CallsTheApi::sync()` — that trait hardcodes
     * `$this->owner` as the caller, and this file needs several. The
     * `forgetGuards()` call is the same fix for the same reason: see that
     * trait's own docblock.
     */
    private function syncAs(User $user): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->getJson('/api/v1/tasks/sync', $this->headers($user));
    }

    /**
     * @return array<string, mixed>
     */
    private function attachmentRowFor(TestResponse $response, int $attachmentId): array
    {
        $response->assertOk();

        foreach ((array) $response->json('attachments') as $row) {
            if ((int) $row['id'] === $attachmentId) {
                return $row;
            }
        }

        $this->fail('attachment ' . $attachmentId . ' was not in the sync feed');
    }

    // ------------------------------------------------------ auth & envelope

    public function test_a_request_with_no_bearer_token_is_refused_with_401(): void
    {
        // No Authorization header at all — the whole point of `auth:sanctum`
        // being first in the route's middleware list, ahead of `idempotent`
        // and the controller itself.
        $response = $this->postJson(self::ENDPOINT, [
            'commands' => [
                ['id' => 'c1', 'type' => 'task.create', 'args' => ['space_id' => $this->spaceId, 'title' => 'X']],
            ],
        ]);

        $response->assertStatus(401);
    }

    public function test_a_created_task_keeps_its_source_link(): void
    {
        $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.create', 'args' => [
                'space_id' => $this->spaceId,
                'title' => 'Read the source',
                'source_url' => 'https://example.test/reference',
            ]],
        ])->assertOk()->assertJsonPath('results.0.status', 'ok');

        $this->assertSame(
            'https://example.test/reference',
            Task::where('title', 'Read the source')->sole()->source_url,
        );
    }

    /**
     * `repeat`, `new_labels` and `label_ids` mirror what the web's quick add
     * sends (`TaskRequest`'s own rules) — see {@see \App\Services\Api\Commands\CreateTask::rules()}.
     * A replay under the SAME idempotency key must apply the create once:
     * the label made from `new_labels` must not be minted twice, and the
     * existing label named by `label_ids` must not be linked twice either.
     */
    public function test_a_queued_create_carries_repeat_new_labels_and_label_ids_and_is_idempotent_on_replay(): void
    {
        $existing = Label::create(['space_id' => $this->spaceId, 'name' => 'urgent', 'color' => '#ff0000']);

        $key = $this->idempotencyKey();
        $commands = [
            ['id' => 'c1', 'type' => 'task.create', 'args' => [
                'space_id' => $this->spaceId,
                'title' => 'Ring the printer',
                'label_ids' => [$existing->id],
                'new_labels' => ['fresh-label'],
                'repeat' => ['frequency' => RecurrenceRule::WEEKLY, 'interval' => 1, 'weekdays' => '1'],
            ]],
        ];

        $first = $this->postCommands($this->owner, $commands, [IdempotentWrite::HEADER => $key]);
        $first->assertOk();
        $this->assertSame('ok', $first->json('results.0.status'));

        $task = Task::where('title', 'Ring the printer')->sole();
        $this->assertTrue($task->labels()->where('name', 'urgent')->exists());
        $this->assertTrue($task->labels()->where('name', 'fresh-label')->exists());
        $this->assertDatabaseHas('recurrences', ['task_id' => $task->id, 'frequency' => RecurrenceRule::WEEKLY]);

        $second = $this->postCommands($this->owner, $commands, [IdempotentWrite::HEADER => $key]);
        $second->assertOk();
        $this->assertSame('1', $second->headers->get(IdempotentWrite::REPLAY_HEADER));

        // The replay never re-ran the handler, so nothing doubled.
        $this->assertSame(1, Task::where('title', 'Ring the printer')->count());
        $this->assertSame(1, Label::where('space_id', $this->spaceId)->where('name', 'fresh-label')->count());
        $this->assertSame(1, $task->labels()->where('name', 'fresh-label')->count());

        // ⚠️ AND UNDER A FRESH KEY WITH THE SAME `client_token`, the outbox's
        // retry after a lost response: the middleware cannot replay it, so the
        // handler runs — and must answer the first task without re-applying
        // `new_labels` or `repeat` to it.
        $commands[0]['args']['client_token'] = 'client-token-' . Str::random(16);
        $this->postCommands($this->owner, [['id' => 'c2'] + $commands[0]], [IdempotentWrite::HEADER => $this->idempotencyKey()])
            ->assertOk()->assertJsonPath('results.0.status', 'ok');
        $retried = $this->postCommands($this->owner, [['id' => 'c3'] + $commands[0]], [IdempotentWrite::HEADER => $this->idempotencyKey()]);
        $retried->assertOk()->assertJsonPath('results.0.status', 'ok');
        $this->assertNull($retried->headers->get(IdempotentWrite::REPLAY_HEADER));

        $tokened = Task::where('client_token', $commands[0]['args']['client_token'])->sole();
        $this->assertSame($tokened->id, (int) $retried->json('results.0.data.task_id'));
        $this->assertSame(1, Label::where('space_id', $this->spaceId)->where('name', 'fresh-label')->count());
        $this->assertSame(1, $tokened->labels()->where('name', 'fresh-label')->count());
        $this->assertSame(1, $tokened->labels()->where('name', 'urgent')->count());
        $this->assertSame(1, DB::table('recurrences')->where('task_id', $tokened->id)->count());
    }

    public function test_a_missing_commands_key_is_a_422(): void
    {
        $this->postCommands($this->owner, [])
            ->assertStatus(422);

        // `min:1` on the array is what actually fires: an EMPTY `commands` is
        // a different shape than a missing one is not, so assert the field
        // that failed rather than merely the status.
        $response = $this->postJson(self::ENDPOINT, [], $this->headers($this->owner));
        $response->assertStatus(422);
        $response->assertJsonValidationErrors('commands');
    }

    /**
     * ⚠️ THE MESSAGE, NOT ONLY THE STATUS. `commands.max` carries a custom
     * translated string precisely because Laravel's stock "must not have more
     * than 50 items" is not run through `__()` — a test that stopped at 422
     * would not notice the custom message silently reverting to the default.
     */
    public function test_more_than_fifty_commands_is_a_422_with_the_translated_sentence(): void
    {
        $commands = [];
        for ($i = 0; $i < 51; $i++) {
            $commands[] = ['id' => 'c' . $i, 'type' => 'task.create', 'args' => ['space_id' => $this->spaceId, 'title' => 'T' . $i]];
        }

        $response = $this->postCommands($this->owner, $commands);

        $response->assertStatus(422);
        $response->assertJsonValidationErrors('commands');
        $this->assertContains(
            __('api.batch_too_many'),
            $response->json('errors.commands'),
            'the array-size rule must use the translated api.batch_too_many sentence, not the framework default'
        );

        // And nothing in the oversized batch was ever dispatched.
        $this->assertSame(0, Task::where('space_id', $this->spaceId)->count());
    }

    /**
     * ⚠️ CHECKED BEFORE DISPATCH, NOT DISCOVERED COMMAND-BY-COMMAND. Two
     * commands sharing an id make the response unreadable — a client cannot
     * tell which of its own queue entries a result belongs to — so the whole
     * batch is refused up front rather than half-applied.
     */
    public function test_two_commands_sharing_one_id_is_a_422_with_the_translated_sentence(): void
    {
        $response = $this->postCommands($this->owner, [
            ['id' => 'dup', 'type' => 'task.create', 'args' => ['space_id' => $this->spaceId, 'title' => 'A']],
            ['id' => 'dup', 'type' => 'task.create', 'args' => ['space_id' => $this->spaceId, 'title' => 'B']],
        ]);

        $response->assertStatus(422);
        $this->assertSame(__('api.batch_duplicate_id'), $response->json('error'));

        // Refused before dispatch — neither task exists.
        $this->assertSame(0, Task::where('space_id', $this->spaceId)->count());
    }

    // ---------------------------------------------------------- happy path

    public function test_a_single_create_command_returns_ok_and_the_task_really_exists(): void
    {
        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.create', 'args' => ['space_id' => $this->spaceId, 'title' => 'Book the venue']],
        ]);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));

        $taskId = (int) $response->json('results.0.data.task_id');
        $this->assertGreaterThan(0, $taskId);

        $task = Task::find($taskId);
        $this->assertNotNull($task, 'the batch answered ok but no row was ever written');
        $this->assertSame('Book the venue', $task->title);
        $this->assertSame((int) $this->owner->id, (int) $task->created_by);
    }

    public function test_complete_marks_the_task_done_and_returns_its_dependents(): void
    {
        $blocker = $this->tasks->create($this->spaceId, ['title' => 'Blocker'], (int) $this->owner->id);
        $blocked = $this->tasks->create($this->spaceId, ['title' => 'Waits on blocker'], (int) $this->owner->id);

        $dependencies = new TaskDependencyService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $dependencies->link($blocked, $blocker, (int) $this->owner->id);

        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.complete', 'args' => ['task_id' => $blocker->id]],
        ]);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertContains(
            (int) $blocked->id,
            $response->json('results.0.data.dependents'),
            'the task waiting on the blocker must be named so the client can refresh it'
        );

        $this->assertNotNull(Task::find($blocker->id)->completed_at);
    }

    // --------------------------------------------- per-command failure & stop

    public function test_an_unknown_command_type_is_a_200_batch_with_an_error_result(): void
    {
        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.frobnicate', 'args' => []],
        ]);

        // ⚠️ 200, NOT 400. The transport succeeded; the refusal is this
        // command's own outcome — see the controller's class docblock on why
        // a batch never answers with the status of one command inside it.
        $response->assertStatus(200);
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('unknown_command', $response->json('results.0.error.code'));
        $this->assertSame(400, $response->json('results.0.error.http_status'));
    }

    /**
     * ⚠️ THE STOP RULE, PROVED AGAINST THE DATABASE AND NOT JUST THE RESPONSE
     * SHAPE. A test that only checked `results[].status` could pass even if
     * the second command's failure had rolled back the first, or if the
     * "skipped" third had actually run — the whole reason this endpoint is
     * NOT wrapped in a transaction (see the controller's docblock) is that
     * those two things must be independently true.
     */
    public function test_a_batch_of_three_stops_after_the_second_fails_and_the_world_shows_it(): void
    {
        $thirdTitle = 'Should never exist — c3 was skipped';

        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.create', 'args' => ['space_id' => $this->spaceId, 'title' => 'First really happened']],
            ['id' => 'c2', 'type' => 'task.complete', 'args' => ['task_id' => 999999999]],
            ['id' => 'c3', 'type' => 'task.create', 'args' => ['space_id' => $this->spaceId, 'title' => $thirdTitle]],
        ]);

        $response->assertOk();
        $this->assertSame(
            ['ok', 'error', 'skipped'],
            [
                $response->json('results.0.status'),
                $response->json('results.1.status'),
                $response->json('results.2.status'),
            ]
        );
        $this->assertSame('not_found', $response->json('results.1.error.code'));

        // The first command's write really happened — nothing was rolled back.
        $this->assertSame(1, Task::where('title', 'First really happened')->count());

        // The third command's write really did NOT happen — it was never run.
        $this->assertSame(0, Task::where('title', $thirdTitle)->count());
    }

    public function test_invalid_args_on_a_known_command_names_the_offending_field(): void
    {
        $response = $this->postCommands($this->owner, [
            // No `title` — task.create's own rules() require one.
            ['id' => 'c1', 'type' => 'task.create', 'args' => ['space_id' => $this->spaceId]],
        ]);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('invalid_args', $response->json('results.0.error.code'));
        $this->assertArrayHasKey('title', $response->json('results.0.error.errors'));
    }

    // ------------------------------------------------------- access refusals

    /**
     * ⚠️ THE 404-NOT-403 RULE, ASSERTED ON THE MESSAGE. A test that only
     * checked the status code would pass even if the handler leaked
     * `TaskAccessDenied`'s own "No access to this space." sentence — which is
     * exactly what would confirm the space exists to a caller who is not
     * supposed to be able to tell.
     */
    public function test_completing_a_task_in_an_invisible_space_is_a_generic_404_not_a_leak(): void
    {
        $hiddenSpaceId = (int) $this->spaces->create(['name' => 'Payroll'], (int) $this->owner->id)->id;
        $this->access->flush();

        $task = $this->tasks->create($hiddenSpaceId, ['title' => 'Secret'], (int) $this->owner->id);

        $stranger = $this->admin('stranger');
        $this->access->flush();

        $response = $this->postCommands($stranger, [
            ['id' => 'c1', 'type' => 'task.complete', 'args' => ['task_id' => $task->id]],
        ]);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('not_found', $response->json('results.0.error.code'));
        $this->assertSame(404, $response->json('results.0.error.http_status'));

        $message = $response->json('results.0.error.message');
        $this->assertSame(__('api.command_target_missing'), $message);
        $this->assertStringNotContainsString(
            'No access to this space',
            $message,
            'TaskAccessDenied::invisible()\'s own sentence must never reach the client — its presence alone discloses the row exists'
        );
    }

    /**
     * The other half of the same rule: somebody who CAN see the space (they
     * hold a role on it) but may not complete this task gets told the truth.
     */
    public function test_a_viewer_who_can_see_the_space_gets_403_not_404(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Only an editor may close this'], (int) $this->owner->id);

        $viewer = $this->admin('viewer');
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $viewer->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $response = $this->postCommands($viewer, [
            ['id' => 'c1', 'type' => 'task.complete', 'args' => ['task_id' => $task->id]],
        ]);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('forbidden', $response->json('results.0.error.code'));
        $this->assertSame(403, $response->json('results.0.error.http_status'));

        $this->assertNull(Task::find($task->id)->completed_at, 'a refused command must not have applied');
    }

    public function test_assigning_to_someone_with_no_access_to_the_space_is_refused(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Needs an assignee'], (int) $this->owner->id);

        $outsider = $this->admin('outsider');
        $this->access->flush();

        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.assign', 'args' => ['task_id' => $task->id, 'assigned_to' => $outsider->id]],
        ]);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('assignee_no_access', $response->json('results.0.error.code'));
        $this->assertSame(422, $response->json('results.0.error.http_status'));
        $this->assertSame((int) $outsider->id, $response->json('results.0.error.assignee_id'));
        $this->assertSame($this->spaceId, $response->json('results.0.error.space_id'));

        $this->assertNull(Task::find($task->id)->assigned_to);
    }

    /**
     * A neighbour named in `after_id`/`before_id` must be a row in the group
     * the card is landing in — same board, same section. One that lives in a
     * different section is refused rather than silently placed at an end.
     */
    public function test_moving_a_task_beside_a_neighbour_outside_its_group_is_a_rule_violation(): void
    {
        $moving = $this->tasks->create($this->spaceId, ['title' => 'Dragged card'], (int) $this->owner->id);

        $section = $this->spaces->createSection(Space::find($this->spaceId), 'Doing', (int) $this->owner->id);
        $elsewhere = $this->tasks->create(
            $this->spaceId,
            ['title' => 'Lives in a different section', 'section_id' => $section->id],
            (int) $this->owner->id
        );

        $response = $this->postCommands($this->owner, [
            [
                'id' => 'c1',
                'type' => 'task.move',
                'args' => ['task_id' => $moving->id, 'after_id' => $elsewhere->id],
            ],
        ]);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('rule_violation', $response->json('results.0.error.code'));
        $this->assertSame(422, $response->json('results.0.error.http_status'));
    }

    /**
     * `base` names what the caller last saw for a field; a value that has
     * since moved is a conflict, not a silent overwrite.
     */
    public function test_update_with_a_stale_base_is_a_409_naming_the_conflicting_field(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Current title on the server'], (int) $this->owner->id);

        $response = $this->postCommands($this->owner, [
            [
                'id' => 'c1',
                'type' => 'task.update',
                'args' => [
                    'task_id' => $task->id,
                    'title' => 'What the caller wants to write',
                    'base' => ['title' => 'Not what is actually stored'],
                ],
            ],
        ]);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('conflict', $response->json('results.0.error.code'));
        $this->assertSame(409, $response->json('results.0.error.http_status'));

        $conflicts = $response->json('results.0.error.conflicts');
        $this->assertIsArray($conflicts);
        $this->assertSame('title', $conflicts[0]['field'] ?? null);

        // The conflicting field must not have been overwritten.
        $this->assertSame('Current title on the server', Task::find($task->id)->title);
    }

    // ---------------------------------------------------------- attachment.delete

    public function test_an_editor_deletes_an_attachment_and_the_row_and_file_are_gone(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Has a file'], (int) $this->owner->id);
        $attachment = $this->attach($task, $this->owner);
        $storagePath = $attachment->storage_path;

        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'attachment.delete', 'args' => ['attachment_id' => $attachment->id]],
        ]);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertSame((int) $attachment->id, $response->json('results.0.data.attachment_id'));
        $this->assertSame((int) $task->id, $response->json('results.0.data.task_id'));

        $this->assertNull(Attachment::find($attachment->id), 'the row must be gone');
        Storage::disk('local')->assertMissing($storagePath);
    }

    /**
     * `TaskAttachmentService::delete()` lets the UPLOADER remove their own
     * file even without the editor role — a commenter here, not an owner.
     */
    public function test_a_non_editor_who_uploaded_the_file_may_delete_their_own(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Shared'], (int) $this->owner->id);

        $commenter = $this->admin('commenter');
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $commenter->id,
            SpaceMember::ROLE_COMMENTER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $attachment = $this->attach($task, $commenter);

        $response = $this->postCommands($commenter, [
            ['id' => 'c1', 'type' => 'attachment.delete', 'args' => ['attachment_id' => $attachment->id]],
        ]);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertNull(Attachment::find($attachment->id));
    }

    /**
     * The other half of the same rule: a commenter who did NOT upload the
     * file is refused — the house shape for that (403, `forbidden`), not a
     * 500 — and nothing is deleted.
     */
    public function test_a_non_editor_who_did_not_upload_it_is_refused_not_a_500(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Shared'], (int) $this->owner->id);
        $attachment = $this->attach($task, $this->owner);

        $commenter = $this->admin('commenter');
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $commenter->id,
            SpaceMember::ROLE_COMMENTER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $response = $this->postCommands($commenter, [
            ['id' => 'c1', 'type' => 'attachment.delete', 'args' => ['attachment_id' => $attachment->id]],
        ]);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('forbidden', $response->json('results.0.error.code'));
        $this->assertSame(403, $response->json('results.0.error.http_status'));

        $this->assertNotNull(Attachment::find($attachment->id), 'a refused command must not have applied');
    }

    /**
     * ⚠️ `memberless()`, NOT `admin()` — this is the workspace boundary, not
     * the space one. `admin()` always adds a `tenant_users` row for
     * `Tests\TestCase::TENANT`, the very workspace `$this->spaceId` lives in,
     * so it can only build a stranger to the SPACE. `memberless()` is a token
     * holder in no workspace at all — certainly not the one this attachment's
     * task lives in — so `Attachment::visibleTo()` finds nothing through
     * row-level security, and the answer is the same 404 a stranger to the
     * space gets, never a 403 that would confirm the row exists.
     */
    public function test_an_attachment_in_a_workspace_the_token_is_not_in_is_a_404(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'In the first workspace'], (int) $this->owner->id);
        $attachment = $this->attach($task, $this->owner);

        $stranger = $this->memberless('stranger');

        $response = $this->postCommands($stranger, [
            ['id' => 'c1', 'type' => 'attachment.delete', 'args' => ['attachment_id' => $attachment->id]],
        ]);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('not_found', $response->json('results.0.error.code'));
        $this->assertSame(404, $response->json('results.0.error.http_status'));

        // ⚠️ CONTEXT RESTORED BEFORE READING BACK. The request just left
        // `app.tenant_ids` set to the stranger's own (empty) membership list,
        // and this connection is the same one the test code runs on — a read
        // here would see nothing through row-level security regardless of
        // whether the row survived, which would pass this assertion for the
        // wrong reason. See `TaskAccessService`-adjacent tests and
        // `BuildsTaskSchema::secondWorkspace()` for the same restoration.
        TenantContext::apply(TenantContext::membershipsFor((int) $this->owner->id), self::TENANT);

        $this->assertNotNull(Attachment::find($attachment->id));
    }

    /**
     * ⚠️ THE OTHER HALF OF THE SAME BOUNDARY, AND THE ONE ROW-LEVEL SECURITY
     * CANNOT CATCH ON ITS OWN. `stranger` is a member of THIS workspace — RLS
     * alone would let them read the row — but holds no role on `$this->spaceId`
     * at all, so only `Attachment::scopeVisibleTo()`'s own join through
     * `Task::visibleTo()` refuses them. A handler that resolved through bare
     * `Attachment::find()` would pass the workspace test above (RLS still
     * blocks a stranger to the WHOLE tenant) while failing this one silently —
     * proved in the report by mutating `visibleTo()` to `find()` and watching
     * this test, and only this one, turn red.
     */
    public function test_an_attachment_on_a_task_in_a_space_the_caller_cannot_see_is_a_404(): void
    {
        $hiddenSpaceId = (int) $this->spaces->create(['name' => 'Payroll'], (int) $this->owner->id)->id;
        $this->access->flush();

        $task = $this->tasks->create($hiddenSpaceId, ['title' => 'Secret'], (int) $this->owner->id);
        $attachment = $this->attach($task, $this->owner);

        $stranger = $this->admin('stranger');
        $this->access->flush();

        $response = $this->postCommands($stranger, [
            ['id' => 'c1', 'type' => 'attachment.delete', 'args' => ['attachment_id' => $attachment->id]],
        ]);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('not_found', $response->json('results.0.error.code'));
        $this->assertSame(404, $response->json('results.0.error.http_status'));

        $this->assertNotNull(Attachment::find($attachment->id));
    }

    /**
     * ⚠️ THE SAFE OUTCOME, NOT ORDINARY IDEMPOTENCE — see
     * `Commands\DeleteAttachment`'s own docblock. The first application
     * deletes the row; the second can no longer find it through
     * `visibleTo()`, so it 404s rather than running the deletion again.
     */
    public function test_a_replayed_delete_finds_nothing_and_answers_404(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Replay target'], (int) $this->owner->id);
        $attachment = $this->attach($task, $this->owner);

        $command = ['id' => 'c1', 'type' => 'attachment.delete', 'args' => ['attachment_id' => $attachment->id]];

        $first = $this->postCommands($this->owner, [$command]);
        $first->assertOk();
        $this->assertSame('ok', $first->json('results.0.status'));

        $second = $this->postCommands($this->owner, [$command]);
        $second->assertOk();
        $this->assertSame('error', $second->json('results.0.status'));
        $this->assertSame('not_found', $second->json('results.0.error.code'));
        $this->assertSame(404, $second->json('results.0.error.http_status'));

        $this->assertNull(Attachment::find($attachment->id));
    }

    /**
     * ⚠️ THREE READERS, NOT TWO. `viewer_can_delete` is
     * `canEditTask() || uploader` — an editor is true through the first half,
     * a non-editing uploader is true through the second, and a non-editing
     * non-uploader is the only false. Asserting only true/false without both
     * halves of "true" could pass with the uploader clause silently dropped.
     */
    public function test_the_feed_marks_viewer_can_delete_per_reader_editor_uploader_and_neither(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Has a file'], (int) $this->owner->id);

        $commenter = $this->admin('commenter');
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $commenter->id,
            SpaceMember::ROLE_COMMENTER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $uploaded = $this->attach($task, $commenter);

        $viewer = $this->admin('viewer');
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $viewer->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->assertTrue(
            $this->attachmentRowFor($this->syncAs($this->owner), (int) $uploaded->id)['viewer_can_delete'],
            'an editor must be able to delete, regardless of who uploaded it'
        );

        $this->assertTrue(
            $this->attachmentRowFor($this->syncAs($commenter), (int) $uploaded->id)['viewer_can_delete'],
            'a non-editor who uploaded the file must be able to delete their own'
        );

        $this->assertFalse(
            $this->attachmentRowFor($this->syncAs($viewer), (int) $uploaded->id)['viewer_can_delete'],
            'a non-editor who did not upload the file must not be offered delete'
        );
    }

    // ---------------------------------------------------------- idempotency

    /**
     * ⚠️ A ROW COUNT, NOT ONLY THE RESPONSE. A middleware that stored the
     * first answer but let the handler run again would still show the client
     * an identical body — the row count is what proves the SECOND POST never
     * reached the dispatch loop at all.
     */
    public function test_the_same_idempotency_key_replays_the_first_response_and_runs_the_work_once(): void
    {
        $key = $this->idempotencyKey();
        $commands = [
            ['id' => 'c1', 'type' => 'task.create', 'args' => ['space_id' => $this->spaceId, 'title' => 'Idempotent create']],
        ];

        $first = $this->postCommands($this->owner, $commands, [IdempotentWrite::HEADER => $key]);
        $first->assertOk();
        $this->assertNull($first->headers->get(IdempotentWrite::REPLAY_HEADER), 'the first response must not be marked as a replay');

        $second = $this->postCommands($this->owner, $commands, [IdempotentWrite::HEADER => $key]);
        $second->assertOk();
        $this->assertSame('1', $second->headers->get(IdempotentWrite::REPLAY_HEADER));

        $this->assertSame($first->getContent(), $second->getContent(), 'a replay must be byte-identical to the original answer');

        // And the work behind that identical body happened exactly once.
        $this->assertSame(1, Task::where('title', 'Idempotent create')->count());
    }

    /**
     * ⚠️ TEST 16 FROM THE BRIEF — THE ANSWER MATTERS MORE THAN THE ASSERTION.
     *
     * Two SEPARATE HTTP requests (different `X-Idempotency-Key`, so
     * IdempotentWrite does not recognise this as a replay at all) carry a
     * `task.create` with the SAME `client_token`, same actor, same space —
     * the shape a real replay from the offline outbox takes after the first
     * response was lost in transport.
     *
     * `TaskService::insert()` is documented as handling exactly this: before
     * ever attempting the write it looks the token up via `taskForToken()`,
     * scoped to `(client_token, space_id, created_by)`. Because these two
     * requests run one after the other (not concurrently) inside one test,
     * the second request's lookup finds the row the first one already
     * committed, and returns it without ever touching the unique index — so
     * THIS specific replay shape does NOT 500.
     *
     * ⚠️ BUT A REPLAY THAT DIFFERS ON ANY DIMENSION `taskForToken()` FILTERS
     * ON — a different actor, or the same actor retrying against a different
     * `space_id` — DOES 500, confirmed by a throwaway probe against this same
     * fixture shape (not committed here — the brief's own scenario is this
     * one): `insert()`'s `catch (QueryException $e)` recomputes `$duplicate`
     * with the NEW request's `$actorId`/`$spaceId`, finds nothing (the
     * existing row was filed under the FIRST actor/space), and rethrows.
     * `TaskCommandController::store()` only catches `CommandFailed`,
     * `TaskAccessDenied`, `TaskRuleViolation` and `AssigneeHasNoAccess` — a
     * bare `Illuminate\Database\UniqueConstraintViolationException` is none
     * of those, so it escapes as an uncaught 500 with no `results` envelope
     * at all. Measured: `SQLSTATE[23505]: Unique violation: 7 ERROR:
     * duplicate key value violates unique constraint "uq_tasks_client_token"`.
     * Reported prominently as a live defect — see the report handed back with
     * this file.
     */
    public function test_a_replayed_create_token_across_two_requests_deduplicates_without_a_500(): void
    {
        $token = 'client-token-' . Str::random(16);

        $first = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.create', 'args' => [
                'space_id' => $this->spaceId,
                'title' => 'Replayed create',
                'client_token' => $token,
            ]],
        ], [IdempotentWrite::HEADER => $this->idempotencyKey()]);

        $first->assertStatus(200);
        $this->assertSame('ok', $first->json('results.0.status'));
        $firstTaskId = $first->json('results.0.data.task_id');

        $second = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.create', 'args' => [
                'space_id' => $this->spaceId,
                'title' => 'Replayed create',
                'client_token' => $token,
            ]],
        ], [IdempotentWrite::HEADER => $this->idempotencyKey()]);

        // ⚠️ THE LIVE QUESTION. If this fails with a 500 instead, that IS the
        // defect the brief asked to have surfaced — do not "fix" this
        // assertion to hide it; change it to assert the 500 and say so loudly
        // in the report.
        $second->assertStatus(200);
        $this->assertSame('ok', $second->json('results.0.status'));
        $this->assertSame($firstTaskId, $second->json('results.0.data.task_id'), 'a genuine replay must resolve to the SAME task, not a second one');

        $this->assertSame(
            1,
            Task::where('client_token', $token)->count(),
            'the global unique index on client_token must not have let a second row through either'
        );
    }

    /**
     * The same token on a different board is NOT a replay the service can answer.
     *
     * ⚠️ AND UNTIL THIS ENDPOINT EXISTED IT WAS A 500. `tasks.client_token` is
     * unique GLOBALLY on purpose — the schema comment says so, so that a replay
     * is caught even from a workspace the original is invisible in.
     * `TaskService::insert()` answers a violation by looking the original up
     * again, but by `(token, space_id, created_by)` using the RETRY's space and
     * actor. Same person, same board, it deduplicates — the test above. Change
     * either and the lookup finds nothing and the exception is rethrown.
     *
     * ⚠️ A 500 IS STRICTLY WORSE HERE THAN ANYWHERE ELSE IN THIS CLASS, which
     * is why it is caught rather than left: it carries no `results` envelope at
     * all, so the client cannot tell WHICH command failed, and the whole batch
     * — including commands that already applied — looks unanswered. That is the
     * exact failure the controller's 200-with-per-command-status is built to
     * avoid.
     *
     * @return void
     */
    public function test_the_same_token_on_another_board_is_refused_per_command_rather_than_500(): void
    {
        $token = 'client-token-' . Str::random(16);
        $otherSpaceId = (int) $this->spaces->create(['name' => 'Second board'], (int) $this->owner->id)->id;
        $this->access->flush();

        $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.create', 'args' => [
                'space_id' => $this->spaceId,
                'title' => 'First home',
                'client_token' => $token,
            ]],
        ])->assertStatus(200);

        $second = $this->postCommands($this->owner, [
            ['id' => 'c2', 'type' => 'task.create', 'args' => [
                'space_id' => $otherSpaceId,
                'title' => 'Same token, other board',
                'client_token' => $token,
            ]],
            ['id' => 'c3', 'type' => 'task.create', 'args' => [
                'space_id' => $this->spaceId,
                'title' => 'Never reached',
            ]],
        ]);

        $second->assertStatus(200);
        $this->assertSame('error', $second->json('results.0.status'));
        $this->assertSame('duplicate_token', $second->json('results.0.error.code'));
        $this->assertSame(409, $second->json('results.0.error.http_status'));

        // The envelope survived, which is the whole point — a 500 would have
        // left the client with no per-command answer at all.
        $this->assertSame('skipped', $second->json('results.1.status'));

        $this->assertSame(
            1,
            Task::where('client_token', $token)->count(),
            'the refusal must not have made a second row either'
        );
    }

    // ------------------------------------------------------------ tenancy

    public function test_a_caller_in_two_workspaces_creates_in_the_one_named_by_the_header(): void
    {
        $user = $this->admin('multi-org');
        $this->access->flush();

        $provisioner = new TenantProvisioner();
        $orgOne = $provisioner->workspace('Org One', ownerId: (int) $user->id);
        $orgTwo = $provisioner->workspace('Org Two', ownerId: (int) $user->id);

        // A space that exists only in the second workspace.
        TenantContext::apply([$orgOne, $orgTwo], $orgTwo);
        $this->access->flush();
        $spaceTwo = $this->spaces->create(['name' => 'Org Two Space'], (int) $user->id);
        $this->access->flush();

        $response = $this->postCommands(
            $user,
            [['id' => 'c1', 'type' => 'task.create', 'args' => ['space_id' => $spaceTwo->id, 'title' => 'Second org task']]],
            [SetApiTenantContext::HEADER => (string) $orgTwo]
        );

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $response->assertHeader(SetApiTenantContext::HEADER, (string) $orgTwo);

        $taskId = $response->json('results.0.data.task_id');

        // Read back under a context that can see org two — RLS would hide the
        // row from a connection still holding only org one.
        TenantContext::apply([$orgOne, $orgTwo], $orgTwo);
        $task = Task::find($taskId);

        $this->assertNotNull($task);
        $this->assertSame($orgTwo, (int) $task->tenant_id);
    }

    // ------------------------------------------------------------ structure

    /**
     * ⚠️ THE ONE TEST IN THIS FILE THAT USES A SESSION, AND IT IS HERE
     * BECAUSE `routes/api.php` MAKES A TWELVE-LINE CLAIM NOTHING EXECUTED.
     * That comment argues the `ability:` gate is inert for a first-party
     * browser caller — Sanctum hands a cookie-authenticated request a
     * TransientToken, whose `can()` returns true unconditionally — and that
     * argument is the entire reason gating these routes does not lock the web
     * UI out of them. Every other test in this file, and both sync files,
     * deliberately use a bearer token, so the claim had never once been run.
     *
     * ⚠️ AND IT ASSERTS THE MECHANISM, NOT JUST THE OUTCOME. Gating on an
     * ability that appears in no token anywhere would refuse any bearer
     * caller; a session caller passing it is what distinguishes "TransientToken
     * allows everything" from "this route happened to be gated on something
     * the token had". The second assertion below is the one that tells them
     * apart, and it is why the route is re-registered here with a deliberately
     * absurd ability rather than the real one.
     */
    public function test_a_session_caller_passes_the_ability_gate_that_constrains_tokens(): void
    {
        // The real route, reached with a cookie session rather than a bearer.
        $response = $this->actingAs($this->owner)->postJson(self::ENDPOINT, [
            'commands' => [
                ['id' => 'c1', 'type' => 'task.create', 'args' => [
                    'space_id' => $this->spaceId,
                    'title' => 'Made from a browser',
                ]],
            ],
        ]);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));

        // The mechanism: an ability no token in this application can hold.
        $absurd = 'nonsense:' . Str::random(8);

        Route::middleware(['auth:sanctum', 'ability:' . $absurd])
            ->post('/api/_probe/ability', fn () => response()->json(['reached' => true]))
            ->name('api.probe.ability');

        $this->actingAs($this->owner)
            ->postJson('/api/_probe/ability')
            ->assertOk()
            ->assertJson(['reached' => true]);
    }

    /**
     * ⚠️ THE OTHER HALF, AND WITHOUT IT THE TEST ABOVE PROVES NOTHING. "A
     * session caller got through" is equally true of a TransientToken that
     * allows everything and of an `ability:` middleware that is inert — a
     * misresolved alias, a gate that never runs. Watching the SAME shape of
     * route refuse a real bearer token is what makes the session's pass mean
     * something: the gate is live, it does refuse, and the session is the
     * exception.
     *
     * ⚠️ AND IT IS A SEPARATE TEST BECAUSE `actingAs()` OUTLIVES THE REQUEST
     * THAT USED IT. The first draft asserted both halves in one method, with
     * the bearer call second, and it came back 200 where 403 was expected —
     * which reads exactly like a broken gate. It was not: the test client
     * keeps session state between requests within a test, so the earlier
     * `actingAs()` was still authenticating the bearer call, Sanctum resolved
     * it through the web guard, and the TransientToken allowed the absurd
     * ability. A session left over from a previous assertion is invisible in
     * the call that follows it.
     */
    public function test_a_bearer_token_without_the_ability_is_refused_by_the_same_gate(): void
    {
        $absurd = 'nonsense:' . Str::random(8);

        Route::middleware(['auth:sanctum', 'ability:' . $absurd])
            ->post('/api/_probe/ability-refused', fn () => response()->json(['reached' => true]))
            ->name('api.probe.ability.refused');

        $token = $this->owner->createToken('probe', [DeviceTokens::READ])->plainTextToken;

        $this->postJson('/api/_probe/ability-refused', [], [
            'Authorization' => 'Bearer ' . $token,
        ])->assertForbidden();
    }

    /**
     * ⚠️ ASSERTS A NON-ZERO COUNT FIRST, so a registry that was accidentally
     * emptied could not make this test pass vacuously.
     */
    public function test_every_registered_command_type_resolves_to_a_task_command_subclass(): void
    {
        $types = TaskCommandRegistry::COMMANDS;
        $this->assertNotEmpty($types, 'the registry must not be empty — an empty map would pass every check below vacuously');

        $registry = app(TaskCommandRegistry::class);

        foreach ($types as $type => $class) {
            $this->assertTrue(class_exists($class), "handler class for '{$type}' does not exist: {$class}");

            $handler = $registry->make($type);
            $this->assertInstanceOf(TaskCommand::class, $handler, "'{$type}'s handler must extend TaskCommand");
        }
    }

    /**
     * ⚠️ `require`, NOT `trans()`/`__()`. A missing key falls back to
     * returning the key itself, which is truthy — a check built on `__()`
     * would pass whether or not the key actually exists in the file.
     */
    public function test_every_api_lang_key_the_code_uses_exists_in_every_locale(): void
    {
        $keys = [
            'command_target_missing',
            'command_unknown',
            'command_invalid_args',
            'command_conflict',
            'batch_duplicate_id',
            'batch_too_many',
        ];

        foreach (['en', 'it', 'es'] as $locale) {
            $translations = require base_path("lang/{$locale}/api.php");

            foreach ($keys as $key) {
                $this->assertArrayHasKey($key, $translations, "lang/{$locale}/api.php is missing '{$key}'");
            }
        }
    }
}
