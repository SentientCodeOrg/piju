<?php

namespace Tests\Feature;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskService;
use App\Services\TaskSpaceLinkService;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `task.link_space`, `task.unlink_space`, `task.set_home_space` and
 * `task.type` over `POST /api/v1/tasks/commands` — the phone's queued half of
 * the drawer's ⋯ menu (dev-docs/2026-09-22-mobile-reactions-and-task-menu.md).
 * The rules are the services'; this pins that each command reaches them, is
 * replay-safe, and answers in the per-command envelope.
 */
final class SpaceLinkCommandApiTest extends TestCase
{
    use BuildsTaskSchema;

    private const ENDPOINT = '/api/v1/tasks/commands';

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskSpaceLinkService $links;

    private User $owner;
    private int $home = 0;
    private int $far = 0;
    private int $taskId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = app(TaskSpaceService::class);
        $this->links = app(TaskSpaceLinkService::class);

        $this->owner = $this->admin('owner');
        $this->access->flush();

        $this->home = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->far = (int) $this->spaces->create(['name' => 'Comms'], (int) $this->owner->id)->id;
        $this->access->flush();

        $this->taskId = (int) app(TaskService::class)->create($this->home, ['title' => 'Report'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    /**
     * @param array<int, array<string, mixed>> $commands
     */
    private function batch(array $commands, ?User $as = null): TestResponse
    {
        $as ??= $this->owner;

        return $this->postJson(self::ENDPOINT, ['commands' => $commands], [
            'Authorization' => 'Bearer ' . $as->createToken('probe')->plainTextToken,
        ])->assertOk();
    }

    /** @param array<string, mixed> $args */
    private function one(string $type, array $args, ?User $as = null): TestResponse
    {
        return $this->batch([['id' => 'c1', 'type' => $type, 'args' => $args]], $as);
    }

    private function again(): void
    {
        $this->access->flush();
        TenantContext::apply(TenantContext::membershipsFor((int) $this->owner->id), self::TENANT);
    }

    /** @return array<int, int> */
    private function linked(): array
    {
        $this->again();

        return $this->links->linkedSpaceIds($this->taskId, true);
    }

    // ------------------------------------------------------------ link_space

    public function test_a_link_applied_twice_leaves_one_link(): void
    {
        $args = ['task_id' => $this->taskId, 'space_id' => $this->far];

        $first = $this->one('task.link_space', $args);
        $this->assertSame('ok', $first->json('results.0.status'));
        $this->assertEqualsCanonicalizing([$this->home, $this->far], $first->json('results.0.data.spaces'));

        $this->assertSame('ok', $this->one('task.link_space', $args)->json('results.0.status'));

        $this->again();
        $this->assertSame(1, DB::table('space_links')->where('task_id', $this->taskId)->where('space_id', $this->far)->count());
    }

    public function test_a_link_to_a_board_in_another_workspace_is_refused_and_writes_nothing(): void
    {
        $other = $this->secondWorkspace('Other Org', $this->owner);
        TenantContext::apply(TenantContext::membershipsFor((int) $this->owner->id), $other);
        $elsewhere = (int) $this->spaces->create(['name' => 'Elsewhere'], (int) $this->owner->id)->id;
        $this->again();

        $response = $this->one('task.link_space', ['task_id' => $this->taskId, 'space_id' => $elsewhere]);

        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('rule_violation', $response->json('results.0.error.code'));
        $this->assertSame([$this->home], $this->linked());
        $this->assertSame(0, DB::table('space_links')->where('space_id', $elsewhere)->count());
    }

    /** The refusal is said in the actor's own language, not `APP_LOCALE`. */
    public function test_a_refusal_answers_in_the_actors_language(): void
    {
        $other = $this->secondWorkspace('Other Org', $this->owner);
        TenantContext::apply(TenantContext::membershipsFor((int) $this->owner->id), $other);
        $elsewhere = (int) $this->spaces->create(['name' => 'Elsewhere'], (int) $this->owner->id)->id;
        $this->again();
        $this->owner->forceFill(['language_preference' => 'it'])->save();

        $response = $this->one('task.link_space', ['task_id' => $this->taskId, 'space_id' => $elsewhere]);

        $this->assertSame('rule_violation', $response->json('results.0.error.code'));
        $this->assertSame(trans('app.link_other_workspace', [], 'it'), $response->json('results.0.error.message'));
    }

    public function test_a_board_the_actor_only_views_is_a_403(): void
    {
        $insider = $this->admin('insider');
        $this->access->flush();
        $private = $this->spaces->create(['name' => 'Private'], (int) $insider->id);
        $this->spaces->addMember($private, (int) $this->owner->id, SpaceMember::ROLE_VIEWER, (int) $insider->id);
        $this->again();

        $response = $this->one('task.link_space', ['task_id' => $this->taskId, 'space_id' => (int) $private->id]);

        $this->assertSame('forbidden', $response->json('results.0.error.code'));
        $this->assertSame(403, $response->json('results.0.error.http_status'));
        $this->assertSame([$this->home], $this->linked());
    }

    public function test_a_board_the_actor_cannot_see_is_a_404(): void
    {
        $insider = $this->admin('insider');
        $this->access->flush();
        $hidden = (int) $this->spaces->create(['name' => 'Hidden'], (int) $insider->id)->id;
        $this->again();

        $response = $this->one('task.link_space', ['task_id' => $this->taskId, 'space_id' => $hidden]);

        $this->assertSame('not_found', $response->json('results.0.error.code'));
    }

    // ---------------------------------------------------------- unlink_space

    public function test_unlinking_the_last_board_is_a_rule_violation(): void
    {
        $response = $this->one('task.unlink_space', ['task_id' => $this->taskId, 'space_id' => $this->home]);

        $this->assertSame('rule_violation', $response->json('results.0.error.code'));
        $this->assertSame(422, $response->json('results.0.error.http_status'));
        $this->assertSame([$this->home], $this->linked());
    }

    public function test_unlinking_the_home_board_is_a_rule_violation(): void
    {
        $this->links->link(Task::findOrFail($this->taskId), $this->far, null, (int) $this->owner->id);

        $response = $this->one('task.unlink_space', ['task_id' => $this->taskId, 'space_id' => $this->home]);

        $this->assertSame('rule_violation', $response->json('results.0.error.code'));
        $this->assertEqualsCanonicalizing([$this->home, $this->far], $this->linked());
    }

    public function test_an_unlink_applied_twice_leaves_it_unlinked(): void
    {
        $this->links->link(Task::findOrFail($this->taskId), $this->far, null, (int) $this->owner->id);
        $args = ['task_id' => $this->taskId, 'space_id' => $this->far];

        $this->assertSame('ok', $this->one('task.unlink_space', $args)->json('results.0.status'));
        $this->assertSame('ok', $this->one('task.unlink_space', $args)->json('results.0.status'));
        $this->assertSame([$this->home], $this->linked());
    }

    /**
     * ⚠️ A QUESTION, NOT A REFUSAL: the web's `confirmNeeded()` body inside
     * the command's slot, nothing written, and the batch stops behind it.
     */
    public function test_a_stranded_assignee_asks_first_and_confirm_applies(): void
    {
        $insider = $this->admin('insider');
        $this->spaces->addMember(Space::findOrFail($this->far), (int) $insider->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $this->access->flush();
        $this->links->link(Task::findOrFail($this->taskId), $this->far, null, (int) $this->owner->id);
        DB::table('tasks')->where('id', $this->taskId)->update(['assigned_to' => $insider->id]);

        $args = ['task_id' => $this->taskId, 'space_id' => $this->far];
        $asked = $this->batch([
            ['id' => 'c1', 'type' => 'task.unlink_space', 'args' => $args],
            ['id' => 'c2', 'type' => 'task.type', 'args' => ['task_id' => $this->taskId, 'type' => 'milestone']],
        ]);

        $this->assertSame('error', $asked->json('results.0.status'));
        $this->assertSame('needs_confirm', $asked->json('results.0.error.code'));
        $this->assertSame(409, $asked->json('results.0.error.http_status'));
        $this->assertSame($this->far, $asked->json('results.0.error.space_id'));
        $this->assertSame([(int) $insider->id], array_column($asked->json('results.0.error.assignees_at_risk'), 'id'));
        $this->assertIsString($asked->json('results.0.error.message'));
        $this->assertSame('skipped', $asked->json('results.1.status'));
        $this->assertEqualsCanonicalizing([$this->home, $this->far], $this->linked());

        $confirmed = $this->one('task.unlink_space', $args + ['confirm' => true]);

        $this->assertSame('ok', $confirmed->json('results.0.status'));
        $this->assertSame([$this->home], $this->linked());
    }

    /** The question is asked in the actor's own language too. */
    public function test_a_stranded_assignee_is_asked_about_in_the_actors_language(): void
    {
        $insider = $this->admin('insider');
        $this->spaces->addMember(Space::findOrFail($this->far), (int) $insider->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $this->access->flush();
        $this->links->link(Task::findOrFail($this->taskId), $this->far, null, (int) $this->owner->id);
        DB::table('tasks')->where('id', $this->taskId)->update(['assigned_to' => $insider->id]);
        $this->owner->forceFill(['language_preference' => 'it'])->save();

        $asked = $this->one('task.unlink_space', ['task_id' => $this->taskId, 'space_id' => $this->far]);

        $this->assertSame('needs_confirm', $asked->json('results.0.error.code'));
        $this->assertStringContainsString('non potrà', (string) $asked->json('results.0.error.message'));
        $this->assertSame(
            trans('app.assignee_would_lose_access', ['names' => 'Insider'], 'it'),
            $asked->json('results.0.error.message')
        );
    }

    // -------------------------------------------------------- set_home_space

    public function test_setting_the_home_twice_lands_once(): void
    {
        $this->links->link(Task::findOrFail($this->taskId), $this->far, null, (int) $this->owner->id);
        $args = ['task_id' => $this->taskId, 'space_id' => $this->far];

        $first = $this->one('task.set_home_space', $args);
        $this->assertSame($this->far, $first->json('results.0.data.space_id'));
        $this->assertSame('ok', $this->one('task.set_home_space', $args)->json('results.0.status'));

        $this->again();
        $this->assertSame($this->far, (int) DB::table('tasks')->where('id', $this->taskId)->value('space_id'));
        $this->assertSame(1, DB::table('space_links')->where('task_id', $this->taskId)->where('is_home', true)->count());
    }

    public function test_a_home_on_a_board_the_task_is_not_on_is_a_rule_violation(): void
    {
        $response = $this->one('task.set_home_space', ['task_id' => $this->taskId, 'space_id' => $this->far]);

        $this->assertSame('rule_violation', $response->json('results.0.error.code'));
    }

    // ------------------------------------------------------------------ type

    public function test_a_conversion_applied_twice_is_one_milestone_with_no_start(): void
    {
        DB::table('tasks')->where('id', $this->taskId)->update(['start_date' => '2026-09-01', 'due_date' => '2026-09-05']);
        $args = ['task_id' => $this->taskId, 'type' => 'milestone'];

        $first = $this->one('task.type', $args);
        $this->assertSame('milestone', $first->json('results.0.data.type'));
        $this->assertNull($first->json('results.0.data.start_date'));
        $this->assertSame('ok', $this->one('task.type', $args)->json('results.0.status'));

        $this->again();
        $this->assertSame(1, DB::table('activity')->where('task_id', $this->taskId)->where('event_type', 'type_changed')->count());
    }

    public function test_an_unknown_type_is_invalid_args(): void
    {
        $response = $this->one('task.type', ['task_id' => $this->taskId, 'type' => 'epic']);

        $this->assertSame('invalid_args', $response->json('results.0.error.code'));
    }
}
