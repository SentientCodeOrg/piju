<?php

namespace Tests\Feature;

use App\Http\Middleware\IdempotentWrite;
use App\Models\Task;
use App\Models\User;
use App\Services\Api\TaskCommand;
use App\Services\Api\TaskCommandRegistry;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `POST /api/v1/tasks/commands` — the temp-id map that lets a command name a
 * task an EARLIER command in the same batch created, when the database has
 * not minted that task's real id yet.
 *
 * Modelled on {@see TaskCommandApiTest}, which this file does not duplicate:
 * envelope basics (missing `commands`, duplicate `id`, `MAX_COMMANDS`), the
 * stop-on-first-failure rule, the 404-not-403 split and the plain
 * client_token replay story are all exercised there. This file is only the
 * temp-id surface {@see \App\Services\Api\TempIdMap} and the envelope rules
 * around `temp_id` add.
 *
 * A real Sanctum bearer token, never `actingAs()` — see that file's own
 * docblock for why `actingAs()` never reaches the `auth:sanctum` guard this
 * route actually depends on.
 *
 * Run with:
 *   DB_DATABASE=piju_test_7e php artisan test tests/Feature/TaskCommandTempIdTest.php
 */
final class TaskCommandTempIdTest extends TestCase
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

    /** A fresh globally-unique client_token for a create command. */
    private function clientToken(): string
    {
        return 'tok-' . Str::random(16);
    }

    // ------------------------------------------------------- the core wire

    /**
     * The scenario the whole map exists for: `[task.create, task.complete of
     * that task]` in one batch, expressible only because the second command
     * can name the first by a client-minted temp id instead of a real id it
     * cannot possibly know yet.
     */
    public function test_a_create_naming_a_temp_id_lets_a_later_complete_target_it_and_the_task_really_completes(): void
    {
        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.create', 'temp_id' => 't1', 'args' => [
                'space_id' => $this->spaceId,
                'title' => 'Created and completed in one batch',
                'client_token' => $this->clientToken(),
            ]],
            ['id' => 'c2', 'type' => 'task.complete', 'args' => ['task_id' => 't1']],
        ]);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertSame('ok', $response->json('results.1.status'));

        $taskId = (int) $response->json('results.0.data.task_id');
        $this->assertSame($taskId, (int) $response->json('results.1.data.task_id'));

        $task = Task::find($taskId);
        $this->assertNotNull($task);
        $this->assertNotNull(
            $task->completed_at,
            'task.complete must have resolved "t1" to the row task.create just made, not been rejected as a malformed integer'
        );
    }

    /**
     * The create's own result carries `temp_id` back, so a client reading its
     * own queue entry can see the name it minted next to the real id the
     * server gave it, without cross-referencing anything.
     */
    public function test_the_creates_own_result_echoes_the_temp_id_back(): void
    {
        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.create', 'temp_id' => 't1', 'args' => [
                'space_id' => $this->spaceId,
                'title' => 'Echo check',
                'client_token' => $this->clientToken(),
            ]],
        ]);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertSame('t1', $response->json('results.0.temp_id'));
    }

    /**
     * `CreateTask::taskRefs()` declares `parent_task_id` — a sub-task can be
     * created in the same batch as its not-yet-real parent.
     */
    public function test_a_later_create_can_use_an_earlier_creates_temp_id_as_its_parent_task_id(): void
    {
        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.create', 'temp_id' => 't1', 'args' => [
                'space_id' => $this->spaceId,
                'title' => 'Parent',
                'client_token' => $this->clientToken(),
            ]],
            ['id' => 'c2', 'type' => 'task.create', 'args' => [
                'space_id' => $this->spaceId,
                'title' => 'Child',
                'parent_task_id' => 't1',
            ]],
        ]);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertSame('ok', $response->json('results.1.status'));

        $parentId = (int) $response->json('results.0.data.task_id');
        $childId = (int) $response->json('results.1.data.task_id');

        $child = Task::find($childId);
        $this->assertNotNull($child);
        $this->assertSame($parentId, (int) $child->parent_task_id);
    }

    /**
     * `MoveTask::taskRefs()` declares all three of `task_id`, `after_id` and
     * `before_id` — a card created in this batch can be dropped, in the same
     * batch, between two neighbours ALSO created in this batch.
     *
     * Verified against `space_links.rank` with `strcmp()`, the same
     * comparison `tests/Tasks/OrderingNeighbourMoveTest.php` uses and for the
     * same reason: PHP compares numeric strings numerically, so a `<` here
     * could agree with a bug a real collation would not.
     */
    public function test_task_move_resolves_temp_id_references_in_after_id_and_before_id(): void
    {
        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.create', 'temp_id' => 'anchorA', 'args' => [
                'space_id' => $this->spaceId, 'title' => 'Anchor A', 'client_token' => $this->clientToken(),
            ]],
            ['id' => 'c2', 'type' => 'task.create', 'temp_id' => 'anchorB', 'args' => [
                'space_id' => $this->spaceId, 'title' => 'Anchor B', 'client_token' => $this->clientToken(),
            ]],
            ['id' => 'c3', 'type' => 'task.create', 'temp_id' => 'moving', 'args' => [
                'space_id' => $this->spaceId, 'title' => 'Moving', 'client_token' => $this->clientToken(),
            ]],
            ['id' => 'c4', 'type' => 'task.move', 'args' => [
                'task_id' => 'moving',
                'after_id' => 'anchorA',
                'before_id' => 'anchorB',
            ]],
        ]);

        $response->assertOk();
        $this->assertSame(
            ['ok', 'ok', 'ok', 'ok'],
            [
                $response->json('results.0.status'),
                $response->json('results.1.status'),
                $response->json('results.2.status'),
                $response->json('results.3.status'),
            ]
        );

        $anchorAId = (int) $response->json('results.0.data.task_id');
        $anchorBId = (int) $response->json('results.1.data.task_id');
        $movingId = (int) $response->json('results.2.data.task_id');

        $ranks = DB::table('space_links')
            ->where('space_id', $this->spaceId)
            ->whereIn('task_id', [$anchorAId, $anchorBId, $movingId])
            ->pluck('rank', 'task_id');

        $this->assertLessThan(
            0,
            strcmp((string) $ranks[$anchorAId], (string) $ranks[$movingId]),
            'the moved card did not sort above anchorA — after_id was not resolved to the real row'
        );
        $this->assertLessThan(
            0,
            strcmp((string) $ranks[$movingId], (string) $ranks[$anchorBId]),
            'the moved card did not sort below anchorB — before_id was not resolved to the real row'
        );
    }

    // --------------------------------------------------------- refusals

    /**
     * ⚠️ A GARBAGE ID IS A GARBAGE ID, NOT A TEMP REFERENCE. This batch
     * declares no names at all, so `"never-minted"` is nothing but a
     * malformed `task_id` and must be reported as one — `invalid_args`,
     * naming the field, exactly as it was before the temp-id map existed.
     *
     * ⚠️ THIS IS A REGRESSION TEST FOR A DIAGNOSTIC, WHICH IS WHY IT ASSERTS
     * THE FIELD NAME. The first cut of `TempIdMap::resolve()` treated every
     * non-numeric string as a reference, so a client whose id serialisation
     * was simply broken got told "No command in this batch created abc" —
     * pointed at a feature it was not using, about a field it was not told
     * the name of. Only a value matching a name the batch DECLARED is a
     * reference now.
     */
    public function test_a_non_numeric_task_id_the_batch_never_declared_is_an_ordinary_invalid_args(): void
    {
        $skippedTitle = 'Should never exist — c2 was skipped';

        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.complete', 'args' => ['task_id' => 'never-minted']],
            ['id' => 'c2', 'type' => 'task.create', 'args' => ['space_id' => $this->spaceId, 'title' => $skippedTitle]],
        ]);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('invalid_args', $response->json('results.0.error.code'));
        $this->assertSame(422, $response->json('results.0.error.http_status'));
        $this->assertArrayHasKey('task_id', $response->json('results.0.error.errors'));

        // The stop rule still applies — a per-command failure halts the batch.
        $this->assertSame('skipped', $response->json('results.1.status'));
        $this->assertSame(0, Task::where('title', $skippedTitle)->count());
    }

    /**
     * ⚠️ THE MAP IS ORDERED, AND NAMING FORWARDS IS THE ONE WAY TO GET
     * `unknown_temp_id` NOW. The name IS minted in this batch — by a command
     * that has not run yet — so the client did not mistype anything and the
     * fix is the order of its queue, which is what the message has to say.
     *
     * ⚠️ AND IT PINS THE ORDERING ITSELF, WHICH RESTS ON AN IMPLEMENTATION
     * DETAIL: the dispatch loop binds AFTER handling rather than pre-scanning
     * the envelope. A future refactor that registered every declared name up
     * front — an obvious-looking optimisation — would make a forward
     * reference silently resolve to a task that does not exist yet, and
     * without this test nothing would go red.
     */
    public function test_a_forward_reference_to_a_name_minted_later_is_refused_and_names_the_field(): void
    {
        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.complete', 'args' => ['task_id' => 'later']],
            ['id' => 'c2', 'type' => 'task.create', 'temp_id' => 'later', 'args' => [
                'space_id' => $this->spaceId, 'title' => 'Minted too late', 'client_token' => $this->clientToken(),
            ]],
        ]);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('unknown_temp_id', $response->json('results.0.error.code'));
        $this->assertSame('task_id', $response->json('results.0.error.field'));
        $this->assertSame('later', $response->json('results.0.error.temp_id'));
        $this->assertSame(
            __('api.command_unknown_temp_id', ['field' => 'task_id', 'temp_id' => 'later']),
            $response->json('results.0.error.message')
        );

        $this->assertSame('skipped', $response->json('results.1.status'));
        $this->assertSame(0, Task::where('space_id', $this->spaceId)->count());
    }

    /**
     * ⚠️ ONLY A COMMAND THAT CREATES A TASK MAY BE NAMED, AND BEFORE THIS
     * RULE EXISTED EVERY ONE OF THE NINE COULD BE. All nine handlers return a
     * `task_id`, so all nine would bind — while the `client_token`
     * requirement that is supposed to make a named command replay-stable was
     * being met by eight commands that strip `client_token` in their own
     * rules() and never read it. The gate passed and provided nothing.
     */
    public function test_a_temp_id_on_a_command_that_cannot_create_a_task_is_refused(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Already real'], (int) $this->owner->id);

        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.complete', 'temp_id' => 'pointless', 'args' => [
                'task_id' => (int) $task->id, 'client_token' => $this->clientToken(),
            ]],
        ]);

        $response->assertStatus(422);
        $this->assertFalse($response->json('success'));
        $this->assertSame(
            __('api.batch_temp_id_not_minting', ['temp_id' => 'pointless', 'type' => 'task.complete']),
            $response->json('error')
        );

        // Refused before dispatch — the task was not completed.
        $this->assertNull(Task::find($task->id)->completed_at);
    }

    /**
     * ⚠️ AN UNKNOWN TYPE MUST STAY A PER-COMMAND REFUSAL EVEN WHEN IT CARRIES
     * A `temp_id`. The minting gate above runs at the envelope, where a
     * whole-batch 422 would tell the client that the commands AROUND the
     * unknown one had failed too — so it asks the registry whether it knows
     * the type first and steps aside when it does not.
     */
    public function test_a_temp_id_on_an_unknown_command_type_stays_a_per_command_refusal(): void
    {
        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.teleport', 'temp_id' => 'whatever', 'args' => []],
        ]);

        $response->assertOk();
        $this->assertTrue($response->json('success'));
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('unknown_command', $response->json('results.0.error.code'));
    }

    /**
     * ⚠️ THIS PASSES FOR A DIFFERENT REASON THAN IT LOOKS LIKE, AND THE
     * DIFFERENCE IS WORTH KNOWING. The empty string satisfies every rule the
     * envelope declares for `temp_id`; what refuses it is Laravel's global
     * `ConvertEmptyStringsToNull`, which rewrites "" to null before
     * validation, after which `string` rejects the null. Deleting the
     * `min:1` this test was written to cover leaves it green — measured.
     *
     * ⚠️ SO IT IS A TEST ABOUT THE ENDPOINT, NOT ABOUT THE RULE, and it is
     * kept for exactly that: if somebody excludes `api/*` from that
     * middleware — an ordinary thing to do to a JSON API, where turning ""
     * into null is usually unwanted — this is what notices that an empty
     * name became bindable.
     *
     * ⚠️ AND IT IS HERE BECAUSE A REVIEW FINDING WAS WRONG. "The empty
     * string is accepted" was verified against `Validator` directly, which
     * bypasses the middleware that already handled it — the probe differed
     * from production in precisely the dimension under test. The mutation
     * that was supposed to turn this test red is what exposed that.
     */
    public function test_an_empty_temp_id_is_refused_by_envelope_validation(): void
    {
        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.create', 'temp_id' => '', 'args' => [
                'space_id' => $this->spaceId, 'title' => 'Nameless', 'client_token' => $this->clientToken(),
            ]],
        ]);

        $response->assertStatus(422);
        $response->assertJsonValidationErrors('commands.0.temp_id');
        $this->assertSame(0, Task::where('space_id', $this->spaceId)->count());
    }

    /**
     * ⚠️ CHECKED AT THE ENVELOPE, BEFORE DISPATCH. `TempIdMap::bind()` would
     * simply keep the second binding and silently drop the first, so every
     * later reference to the name would act on whichever create happened to
     * run last — refusing it here, before either command runs, is what makes
     * that ambiguity impossible rather than merely unlikely.
     */
    public function test_two_commands_minting_the_same_temp_id_is_a_422_with_the_translated_sentence(): void
    {
        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.create', 'temp_id' => 'dup', 'args' => [
                'space_id' => $this->spaceId, 'title' => 'A', 'client_token' => $this->clientToken(),
            ]],
            ['id' => 'c2', 'type' => 'task.create', 'temp_id' => 'dup', 'args' => [
                'space_id' => $this->spaceId, 'title' => 'B', 'client_token' => $this->clientToken(),
            ]],
        ]);

        $response->assertStatus(422);
        $this->assertFalse($response->json('success'));
        $this->assertSame(__('api.batch_duplicate_temp_id'), $response->json('error'));

        // Refused before dispatch — neither task exists.
        $this->assertSame(0, Task::where('space_id', $this->spaceId)->count());
    }

    /**
     * ⚠️ WITHOUT `client_token` A REPLAYED BATCH WOULD MINT A SECOND TASK, and
     * the temp id would then bind to the DUPLICATE rather than the original —
     * the controller's own docblock calls this out as exactly the "silently
     * complete the wrong row" failure the feature exists to avoid. Refused
     * loudly at the envelope rather than left as a hazard.
     */
    public function test_a_temp_id_with_no_client_token_is_a_422_with_the_translated_sentence(): void
    {
        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.create', 'temp_id' => 'lonely', 'args' => [
                'space_id' => $this->spaceId, 'title' => 'No token',
            ]],
        ]);

        $response->assertStatus(422);
        $this->assertFalse($response->json('success'));
        $this->assertSame(
            __('api.batch_temp_id_needs_token', ['temp_id' => 'lonely']),
            $response->json('error')
        );

        $this->assertSame(0, Task::where('space_id', $this->spaceId)->count());
    }

    /**
     * ⚠️ THE `not_regex` RULE IS WHAT MAKES A REFERENCE UNAMBIGUOUS.
     * `TempIdMap::resolve()` treats an all-digits string as a real id and
     * anything else as a reference — if a client could mint `temp_id: "12"`,
     * then `task_id: "12"` would mean task 12 in one batch and a newly
     * created task in another. Refused at the envelope, before either
     * meaning could apply.
     */
    public function test_an_all_digits_temp_id_is_refused_by_envelope_validation(): void
    {
        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.create', 'temp_id' => '12345', 'args' => [
                'space_id' => $this->spaceId, 'title' => 'X', 'client_token' => $this->clientToken(),
            ]],
        ]);

        $response->assertStatus(422);
        $response->assertJsonValidationErrors('commands.0.temp_id');

        $this->assertSame(0, Task::where('space_id', $this->spaceId)->count());
    }

    // ------------------------------------------------- real ids stay real

    /**
     * ⚠️ A TEMP MAP BEING IN PLAY MUST NOT LEAK ONTO UNRELATED COMMANDS. A
     * command naming a real, pre-existing task by its real integer id must
     * complete THAT task — not be quietly redirected because some other
     * command in the same batch happens to be minting temp ids.
     */
    public function test_a_real_numeric_task_id_still_works_while_a_temp_map_is_in_play(): void
    {
        $preexisting = $this->tasks->create($this->spaceId, ['title' => 'Already on the board'], (int) $this->owner->id);

        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.create', 'temp_id' => 'newTask', 'args' => [
                'space_id' => $this->spaceId, 'title' => 'Freshly created', 'client_token' => $this->clientToken(),
            ]],
            ['id' => 'c2', 'type' => 'task.complete', 'args' => ['task_id' => (int) $preexisting->id]],
        ]);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertSame('ok', $response->json('results.1.status'));

        $newTaskId = (int) $response->json('results.0.data.task_id');

        $this->assertNotNull(
            Task::find($preexisting->id)->completed_at,
            'the real numeric id must have completed the pre-existing task'
        );
        $this->assertNull(
            Task::find($newTaskId)->completed_at,
            'the temp map must not have redirected the real id onto the newly created task'
        );
    }

    /**
     * ⚠️ A NUMERIC STRING IS A REAL ID, NEVER A REFERENCE. `"12"` reaching
     * `TempIdMap::resolve()` is returned untouched — see the method's own
     * docblock — so a transport that stringified an integer (JSON clients do
     * this routinely) must still complete the task it actually names.
     */
    public function test_a_numeric_string_task_id_is_treated_as_a_real_id_not_a_reference(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Completed via a stringified id'], (int) $this->owner->id);

        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.complete', 'args' => ['task_id' => (string) $task->id]],
        ]);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertNotNull(Task::find($task->id)->completed_at);
    }

    /**
     * ⚠️ THE FAILURE MODE THIS GUARDS AGAINST: A RESOLVER THAT WALKS EVERY
     * ARG RATHER THAN ONLY DECLARED REFERENCE FIELDS. `title` is free text a
     * person typed, not in `CreateTask::taskRefs()` — a substitution that
     * ignored that boundary would corrupt a task titled the same as some
     * other command's temp id, exactly the failure `TempIdMap`'s own
     * docblock calls out as the "obvious implementation" it refused to be.
     */
    public function test_free_text_is_never_substituted_for_a_temp_id(): void
    {
        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.create', 'temp_id' => 't1', 'args' => [
                'space_id' => $this->spaceId, 'title' => 'Names itself t1 elsewhere', 'client_token' => $this->clientToken(),
            ]],
            ['id' => 'c2', 'type' => 'task.create', 'args' => [
                'space_id' => $this->spaceId, 'title' => 't1',
            ]],
        ]);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertSame('ok', $response->json('results.1.status'));

        $secondId = (int) $response->json('results.1.data.task_id');
        $this->assertSame(
            't1',
            Task::find($secondId)->title,
            'title is free text, not a declared taskRefs() field, and must never be substituted'
        );
    }

    // ------------------------------------------------------- replay

    /**
     * ⚠️ THE MAP LIVES FOR ONE REQUEST, SO A REPLAY MUST REBUILD IT FROM THE
     * DATABASE, NOT FROM MEMORY OF THE FIRST ATTEMPT. Two SEPARATE HTTP
     * requests (different `X-Idempotency-Key`, so `IdempotentWrite` does not
     * simply replay the stored response) post the identical batch — the
     * shape a real replay from the offline outbox takes after the first
     * response was lost in transport. `task.create`'s `client_token`
     * deduplicates it to the SAME row on the second post
     * ({@see \App\Services\TaskService::insert()}), and because the
     * controller binds a temp id from `data['task_id']` — what the database
     * actually answered, never what the client sent — `t1` on the SECOND
     * request must resolve to that same original row, so `task.complete`
     * lands on it rather than on a phantom second task that was never made.
     */
    public function test_a_replayed_batch_with_a_new_idempotency_key_binds_the_temp_id_to_the_same_row(): void
    {
        $token = 'client-token-' . Str::random(16);
        $commands = [
            ['id' => 'c1', 'type' => 'task.create', 'temp_id' => 't1', 'args' => [
                'space_id' => $this->spaceId, 'title' => 'Replayed with a temp id', 'client_token' => $token,
            ]],
            ['id' => 'c2', 'type' => 'task.complete', 'args' => ['task_id' => 't1']],
        ];

        $first = $this->postCommands($this->owner, $commands, [IdempotentWrite::HEADER => $this->idempotencyKey()]);
        $first->assertOk();
        $this->assertSame('ok', $first->json('results.0.status'));
        $this->assertSame('ok', $first->json('results.1.status'));
        $firstTaskId = (int) $first->json('results.0.data.task_id');

        $second = $this->postCommands($this->owner, $commands, [IdempotentWrite::HEADER => $this->idempotencyKey()]);
        $second->assertOk();
        $this->assertSame('ok', $second->json('results.0.status'));
        $this->assertSame('ok', $second->json('results.1.status'));
        $secondTaskId = (int) $second->json('results.0.data.task_id');

        $this->assertSame(
            $firstTaskId,
            $secondTaskId,
            'the replay must bind "t1" to the SAME row client_token deduplicated to, not a second one'
        );

        $this->assertSame(
            1,
            Task::where('client_token', $token)->count(),
            'the replay must not have made a second task under the same client_token'
        );
    }

    // ---------------------------------------------------------- structure

    /**
     * ⚠️ A TYPO'D FIELD NAME IN `taskRefs()` WOULD BE SILENTLY INERT FOR EVER.
     * `TempIdMap::resolve()` only substitutes keys named in `taskRefs()`
     * that also appear in `args` — a name that does not match any key in the
     * handler's own `rules()` would simply never fire on a real payload
     * (the validator would reject the field as unrecognised, or the field
     * would sit unused), and nothing would ever fail loudly to reveal the
     * mismatch. Checked structurally instead of hoping a test happens to
     * exercise every misnamed field.
     */
    public function test_every_handlers_task_refs_name_only_keys_that_appear_in_its_own_rules(): void
    {
        $registry = app(TaskCommandRegistry::class);

        foreach (TaskCommandRegistry::COMMANDS as $type => $class) {
            $handler = $registry->make($type);
            $this->assertInstanceOf(TaskCommand::class, $handler);

            $stray = array_diff($handler->taskRefs(), array_keys($handler->rules()));

            $this->assertSame(
                [],
                $stray,
                "'{$type}'s taskRefs() names a field its own rules() does not declare: " . implode(', ', $stray)
            );
        }
    }

    /**
     * The drawer's four task commands name their task by `task_id`, so a task
     * made offline can be filed onto a board, made at home there, converted
     * and taken off its first board in the same batch that creates it.
     * `comment.react` names a comment, never a task, so it declares none.
     */
    public function test_the_drawer_commands_resolve_a_temp_id_in_task_id(): void
    {
        $far = (int) $this->spaces->create(['name' => 'Comms'], (int) $this->owner->id)->id;
        $this->access->flush();

        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'task.create', 'temp_id' => 't1', 'args' => [
                'space_id' => $this->spaceId, 'title' => 'Filed offline', 'client_token' => $this->clientToken(),
            ]],
            ['id' => 'c2', 'type' => 'task.link_space', 'args' => ['task_id' => 't1', 'space_id' => $far]],
            ['id' => 'c3', 'type' => 'task.set_home_space', 'args' => ['task_id' => 't1', 'space_id' => $far]],
            ['id' => 'c4', 'type' => 'task.type', 'args' => ['task_id' => 't1', 'type' => 'approval']],
            ['id' => 'c5', 'type' => 'task.unlink_space', 'args' => ['task_id' => 't1', 'space_id' => $this->spaceId]],
        ]);

        $response->assertOk();
        $this->assertSame(['ok', 'ok', 'ok', 'ok', 'ok'], array_column($response->json('results'), 'status'));

        $task = Task::findOrFail((int) $response->json('results.0.data.task_id'));
        $this->assertSame($far, (int) $task->space_id);
        $this->assertSame('approval', $task->kind());
        $this->assertSame([$far], DB::table('space_links')->where('task_id', $task->id)->pluck('space_id')->map('intval')->all());
        $this->assertSame([], app(TaskCommandRegistry::class)->make('comment.react')->taskRefs());
    }
}
