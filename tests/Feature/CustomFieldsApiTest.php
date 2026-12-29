<?php

namespace Tests\Feature;

use App\Models\Space;
use App\Models\Task;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskFieldService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Custom fields over the API — batch B6a of
 * dev-docs/2026-09-23-desktop-mine-unified-list.md: `field_definitions` and
 * `field_values` on the feed (whole sets per workspace, `label_links`' rule)
 * and the `task.field` command, the web's `POST /items/{id}/fields`.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/CustomFieldsApiTest.php
 */
final class CustomFieldsApiTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskFieldService $fields;
    private User $reader;
    private Space $team;
    private int $taskId = 0;
    private int $stage = 0;
    private int $budget = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->fields = app(TaskFieldService::class);

        $this->reader = $this->admin('reader');
        $this->access->flush();

        $this->team = $this->spaces->create(['name' => 'Team'], (int) $this->reader->id);
        $this->access->flush();

        $this->taskId = (int) $this->tasks->create((int) $this->team->id, ['title' => 'Book the venue'], (int) $this->reader->id)->id;
        $this->stage = (int) $this->fields->create($this->team, ['name' => 'Stage', 'type' => 'select', 'options' => ['To do', 'Done']], (int) $this->reader->id)->id;
        $this->budget = (int) $this->fields->create($this->team, ['name' => 'Budget', 'type' => 'number'], (int) $this->reader->id)->id;
        $this->access->flush();
    }

    private function sync(User $user): TestResponse
    {
        Route::getRoutes()->getByName('api.v1.tasks.sync')?->flushController();
        $this->app['auth']->forgetGuards();

        return $this->getJson('/api/v1/tasks/sync', [
            'Authorization' => 'Bearer ' . $user->createToken('probe')->plainTextToken,
        ])->assertOk();
    }

    /** @param array<string, mixed> $args */
    private function field(User $user, array $args): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->postJson('/api/v1/tasks/commands', [
            'commands' => [['id' => 'c1', 'type' => 'task.field', 'args' => $args]],
        ], ['Authorization' => 'Bearer ' . $user->createToken('probe')->plainTextToken])->assertOk();
    }

    private function stored(int $fieldId): ?string
    {
        $value = DB::table('field_values')->where('task_id', $this->taskId)->where('field_id', $fieldId)->value('value');

        return $value === null ? null : (string) $value;
    }

    public function test_the_feed_carries_the_boards_fields_and_the_non_blank_answers(): void
    {
        $this->field($this->reader, ['task_id' => $this->taskId, 'field_id' => $this->stage, 'value' => 'Done']);

        $body = $this->sync($this->reader)->json();

        $this->assertSame(
            [
                ['id' => $this->stage, 'space_id' => (int) $this->team->id, 'name' => 'Stage', 'type' => 'select', 'template_key' => null,
                    'options' => json_encode([['label' => 'To do', 'color' => null], ['label' => 'Done', 'color' => null]]),
                    'rank' => (string) DB::table('field_definitions')->where('id', $this->stage)->value('rank')],
                ['id' => $this->budget, 'space_id' => (int) $this->team->id, 'name' => 'Budget', 'type' => 'number', 'template_key' => null,
                    'options' => null, 'rank' => (string) DB::table('field_definitions')->where('id', $this->budget)->value('rank')],
            ],
            $body['field_definitions']
        );
        $this->assertSame([['task_id' => $this->taskId, 'field_id' => $this->stage, 'value' => 'Done']], $body['field_values']);
    }

    public function test_the_command_stores_the_normalised_answer_and_an_empty_one_clears(): void
    {
        $answer = $this->field($this->reader, ['task_id' => $this->taskId, 'field_id' => $this->budget, 'value' => '1,5']);

        $this->assertSame(['task_id' => $this->taskId, 'field_id' => $this->budget, 'value' => '1.5'], $answer->json('results.0.data'));
        $this->assertSame('1.5', $this->stored($this->budget));

        // A replay lands where the first one did.
        $this->field($this->reader, ['task_id' => $this->taskId, 'field_id' => $this->budget, 'value' => '1,5']);
        $this->assertSame(1, DB::table('field_values')->count());

        $cleared = $this->field($this->reader, ['task_id' => $this->taskId, 'field_id' => $this->budget, 'value' => null]);

        $this->assertNull($cleared->json('results.0.data.value'));
        $this->assertNull($this->stored($this->budget));
        $this->assertSame([], $this->sync($this->reader)->json('field_values'));
    }

    public function test_validation_matches_the_web(): void
    {
        // `present`: an absent value is not a clear.
        $absent = $this->field($this->reader, ['task_id' => $this->taskId, 'field_id' => $this->budget]);
        $this->assertSame('invalid_args', $absent->json('results.0.error.code'));

        $long = $this->field($this->reader, ['task_id' => $this->taskId, 'field_id' => $this->budget, 'value' => str_repeat('9', 2001)]);
        $this->assertSame('invalid_args', $long->json('results.0.error.code'));

        // The type's own refusal, never a coercion.
        $choice = $this->field($this->reader, ['task_id' => $this->taskId, 'field_id' => $this->stage, 'value' => 'Nope']);
        $this->assertSame('rule_violation', $choice->json('results.0.error.code'));

        $this->assertSame(0, DB::table('field_values')->count());
    }

    /**
     * ⚠️ ONE SENTENCE, THREE SURFACES. TaskRuleViolation::fieldValueWrongType()
     * and fieldChoiceNotOffered() used to sprintf() raw English — this API's
     * `results.0.error.message`, the web's own catch of the same exception, and
     * desktop's error toast were three different guesses at the same refusal.
     * Both now read `app.js.field_takes_type` / `app.js.field_choice_not_offered`,
     * so a locale switch moves every one of them together.
     */
    public function test_the_refusal_is_translated(): void
    {
        app()->setLocale('it');

        $choice = $this->field($this->reader, ['task_id' => $this->taskId, 'field_id' => $this->stage, 'value' => 'Nope']);
        $this->assertSame(
            'Non è una delle opzioni che "Stage" offre.',
            $choice->json('results.0.error.message')
        );

        $number = $this->field($this->reader, ['task_id' => $this->taskId, 'field_id' => $this->budget, 'value' => 'nope']);
        $this->assertSame(
            '"Budget" richiede un valore di tipo numero.',
            $number->json('results.0.error.message')
        );

        app()->setLocale('en');
    }

    public function test_a_field_of_a_board_the_task_is_not_on_is_refused(): void
    {
        $other = $this->spaces->create(['name' => 'Other'], (int) $this->reader->id);
        $this->access->flush();
        $elsewhere = (int) $this->fields->create($other, ['name' => 'Client', 'type' => 'text'], (int) $this->reader->id)->id;

        $response = $this->field($this->reader, ['task_id' => $this->taskId, 'field_id' => $elsewhere, 'value' => 'Acme']);

        $this->assertSame('rule_violation', $response->json('results.0.error.code'));
        $this->assertSame(0, DB::table('field_values')->count());
    }

    public function test_a_viewer_may_not_answer(): void
    {
        $viewer = $this->admin('viewer');
        $this->access->flush();
        $this->spaces->addMember($this->team, (int) $viewer->id, 'viewer', (int) $this->reader->id);
        $this->access->flush();

        $response = $this->field($viewer, ['task_id' => $this->taskId, 'field_id' => $this->budget, 'value' => '3']);

        $this->assertSame('forbidden', $response->json('results.0.error.code'));
        $this->assertSame(0, DB::table('field_values')->count());
    }

    /**
     * ⚠️ A board the reader cannot open ships only what the web's My Tasks
     * folds ({@see TaskFieldService::valuesAcrossSpaces()}): answers to its
     * TEMPLATED fields on tasks the reader holds, with no board identity. Its
     * own hand-made fields never ship.
     */
    public function test_a_hidden_boards_templated_answers_ship_without_the_board(): void
    {
        $colleague = $this->admin('colleague');
        $this->access->flush();
        $this->spaces->addMember($this->team, (int) $colleague->id, 'editor', (int) $this->reader->id);
        $private = $this->spaces->create(['name' => 'Private'], (int) $colleague->id);
        $this->access->flush();
        $status = $this->fields->createFromTemplate($private, 'status', (int) $colleague->id);
        $secret = (int) $this->fields->create($private, ['name' => 'Secret', 'type' => 'text'], (int) $colleague->id)->id;
        $unanswered = $this->fields->createFromTemplate($private, 'health', (int) $colleague->id);
        $hiddenTask = $this->tasks->create((int) $private->id, ['title' => 'Theirs, linked'], (int) $colleague->id);
        $this->access->flush();
        app(\App\Services\TaskSpaceLinkService::class)->link($hiddenTask, (int) $this->team->id, null, (int) $colleague->id);
        $this->access->flush();
        $choice = $status->choices()[1];
        $this->fields->setValue($hiddenTask, (int) $status->id, $choice, (int) $colleague->id);
        $this->fields->setValue($hiddenTask, $secret, 'hush', (int) $colleague->id);
        $this->access->flush();

        $body = $this->sync($this->reader)->json();

        $hidden = array_values(array_filter($body['field_definitions'], fn (array $f): bool => $f['id'] === (int) $status->id));
        $this->assertSame([[
            'id' => (int) $status->id, 'space_id' => 0, 'name' => '', 'type' => 'select', 'template_key' => 'status',
            'options' => json_encode($status->choicePairs()), 'rank' => '',
        ]], $hidden);
        $this->assertNotContains($secret, array_column($body['field_definitions'], 'id'));
        $this->assertNotContains((int) $unanswered->id, array_column($body['field_definitions'], 'id'));
        $this->assertNotContains((int) $private->id, array_column($body['field_definitions'], 'space_id'));
        $this->assertSame(
            [['task_id' => (int) $hiddenTask->id, 'field_id' => (int) $status->id, 'value' => $choice]],
            $body['field_values']
        );
    }

    /** ⚠️ Tenancy: another workspace's templated answers never ride this one's feed. */
    public function test_another_workspaces_templated_answers_never_ship(): void
    {
        $outsider = $this->admin('outsider');
        $gamma = (new TenantProvisioner())->workspace('Gamma', (int) $outsider->id);

        TenantContext::apply([$gamma], $gamma);
        $board = $this->spaces->create(['name' => 'Theirs'], (int) $outsider->id);
        $this->access->flush();
        $theirTask = $this->tasks->create((int) $board->id, ['title' => 'Not yours'], (int) $outsider->id);
        $status = $this->fields->createFromTemplate($board, 'status', (int) $outsider->id);
        $this->fields->setValue($theirTask, (int) $status->id, $status->choices()[0], (int) $outsider->id);
        TenantContext::apply(TenantContext::membershipsFor((int) $this->reader->id), self::TENANT);
        $this->access->flush();

        $body = $this->sync($this->reader)->json();

        $this->assertNotContains((int) $status->id, array_column($body['field_definitions'], 'id'));
        $this->assertSame([], $body['field_values']);
    }

    /** ⚠️ A task linked into a board the reader cannot open carries no answer of that board's here. */
    public function test_answers_to_a_board_the_reader_cannot_see_never_ship(): void
    {
        $colleague = $this->admin('colleague');
        $this->access->flush();
        $this->spaces->addMember($this->team, (int) $colleague->id, 'editor', (int) $this->reader->id);
        $private = $this->spaces->create(['name' => 'Private'], (int) $colleague->id);
        $this->access->flush();
        $secret = (int) $this->fields->create($private, ['name' => 'Secret', 'type' => 'text'], (int) $colleague->id)->id;
        app(\App\Services\TaskSpaceLinkService::class)->link(Task::find($this->taskId), (int) $private->id, null, (int) $colleague->id);
        $this->access->flush();
        $this->fields->setValue(Task::find($this->taskId), $secret, 'hush', (int) $colleague->id);
        $this->access->flush();
        $this->assertSame('hush', $this->stored($secret));

        $body = $this->sync($this->reader)->json();

        $this->assertNotContains($secret, array_column($body['field_definitions'], 'id'));
        $this->assertSame([], $body['field_values']);
    }

    /** ⚠️ Tenancy: a workspace the reader is not in answers not_found and writes nothing. */
    public function test_a_task_in_another_workspace_cannot_be_answered(): void
    {
        $outsider = $this->admin('outsider');
        $gamma = (new TenantProvisioner())->workspace('Gamma', (int) $outsider->id);

        TenantContext::apply([$gamma], $gamma);
        $board = $this->spaces->create(['name' => 'Theirs'], (int) $outsider->id);
        $this->access->flush();
        $theirTask = (int) $this->tasks->create((int) $board->id, ['title' => 'Not yours'], (int) $outsider->id)->id;
        $theirField = (int) $this->fields->create($board, ['name' => 'Cost', 'type' => 'number'], (int) $outsider->id)->id;
        TenantContext::apply(TenantContext::membershipsFor((int) $this->reader->id), self::TENANT);
        $this->access->flush();

        $response = $this->field($this->reader, ['task_id' => $theirTask, 'field_id' => $theirField, 'value' => '9']);

        $this->assertSame('not_found', $response->json('results.0.error.code'));
        TenantContext::apply([$gamma], $gamma);
        $this->assertSame(0, DB::table('field_values')->count());
    }
}
