<?php

namespace Tests\Feature;

use App\Http\Middleware\IdempotentWrite;
use App\Http\Middleware\SetApiTenantContext;
use App\Models\Note;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskAccessService;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The eight `/api/v1/tasks/{task}/…` action routes — S3 of
 * dev-docs/2026-09-22-mobile-reactions-and-task-menu.md.
 *
 * ⚠️ EVERY ONE OF THESE IS `TaskController`/`NoteController`'s EXISTING WEB
 * ACTION, registered again on `/api/v1` per D8 — nothing was forked to get
 * here, and this file exercises that claim with a real Sanctum bearer token
 * rather than `actingAs()`, the same reasoning `TaskCommandApiTest` states in
 * its own docblock.
 */
final class TaskActionApiTest extends TestCase
{
    use BuildsTaskSchema;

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

    /** @param array<string, mixed> $extra @return array<string, string> */
    private function headers(User $user, array $extra = [], array $abilities = ['*']): array
    {
        return array_merge(
            ['Authorization' => 'Bearer ' . $user->createToken('probe', $abilities)->plainTextToken],
            $extra
        );
    }

    private function task(string $title = 'A task'): Task
    {
        return $this->tasks->create($this->spaceId, ['title' => $title], (int) $this->owner->id);
    }

    private function idempotencyKey(): string
    {
        return bin2hex(random_bytes(9));
    }

    // ---------------------------------------------------------- happy path

    public function test_duplicate_returns_a_fresh_task_id_the_phone_can_open(): void
    {
        $task = $this->task('Original');

        $response = $this->postJson(
            "/api/v1/tasks/{$task->id}/duplicate",
            [],
            $this->headers($this->owner)
        );

        $response->assertOk();
        $newId = (int) $response->json('task_id');
        $this->assertGreaterThan(0, $newId);
        $this->assertNotSame((int) $task->id, $newId);
        $this->assertSame('Copy of Original', Task::find($newId)->title);
    }

    public function test_follow_up_returns_a_fresh_task_id(): void
    {
        $task = $this->task('Ship it');

        $response = $this->postJson(
            "/api/v1/tasks/{$task->id}/follow-up",
            [],
            $this->headers($this->owner)
        );

        $response->assertOk();
        $this->assertGreaterThan(0, (int) $response->json('task_id'));
    }

    public function test_parent_reparents_the_task_and_returns_the_new_parent_and_section(): void
    {
        $parent = $this->task('New parent');
        $child = $this->task('Will be indented');

        $response = $this->postJson(
            "/api/v1/tasks/{$child->id}/parent",
            ['parent_task_id' => $parent->id, 'at' => 'end'],
            $this->headers($this->owner)
        );

        $response->assertOk();
        $this->assertSame((int) $parent->id, (int) $response->json('parent_task_id'));
        $this->assertSame((int) $parent->id, (int) Task::find($child->id)->parent_task_id);
    }

    public function test_to_space_returns_the_new_spaces_id_the_phone_opens(): void
    {
        $task = $this->task('Becomes a board');

        $response = $this->postJson(
            "/api/v1/tasks/{$task->id}/to-space",
            [],
            $this->headers($this->owner)
        );

        $response->assertOk();
        $newSpaceId = (int) $response->json('space_id');
        $this->assertGreaterThan(0, $newSpaceId);
        $this->assertNotNull($response->json('url'));
        $this->assertNotNull(Space::find($newSpaceId));
    }

    public function test_to_note_returns_the_new_notes_id_the_phone_opens(): void
    {
        $task = $this->task('Becomes a note');

        $response = $this->postJson(
            "/api/v1/tasks/{$task->id}/to-note",
            [],
            $this->headers($this->owner)
        );

        $response->assertOk();
        $newNoteId = (int) $response->json('note_id');
        $this->assertGreaterThan(0, $newNoteId);
        $this->assertNotNull($response->json('url'));
        $this->assertNotNull(Note::find($newNoteId));
    }

    /**
     * ⚠️ `TaskTransferService::transfer()` only moves a task OUT OF THE
     * ACTOR'S OWN PERSONAL WORKSPACE and into a company one — it is not a
     * same-tenant board move (that is `/to-space`/`/move-to-space`) — so the
     * fixture has to give the owner a REAL personal tenant
     * (`TenantProvisioner::personalTenantFor()`, `personal_for_user_id` set),
     * not merely `TaskSpaceService::personalFor()`'s private space, which
     * `personalFor()`'s own body leaves in the CURRENT tenant when no personal
     * tenant already exists for that admin.
     */
    public function test_transfer_moves_a_personal_task_into_a_company_space(): void
    {
        $provisioner = new TenantProvisioner();
        $personalTenantId = $provisioner->personalTenantFor((int) $this->owner->id, 'My tasks');

        TenantContext::apply([self::TENANT, $personalTenantId], $personalTenantId);
        $this->access->flush();
        $personal = $this->spaces->personalFor((int) $this->owner->id);
        $task = $this->tasks->create((int) $personal->id, ['title' => 'Moves out of My tasks'], (int) $this->owner->id);

        TenantContext::apply([self::TENANT, $personalTenantId], self::TENANT);
        $this->access->flush();

        $response = $this->postJson(
            "/api/v1/tasks/{$task->id}/transfer",
            ['space_id' => $this->spaceId],
            $this->headers($this->owner)
        );

        $response->assertOk();
        $this->assertSame($this->spaceId, (int) Task::find($task->id)->space_id);
    }

    public function test_space_options_and_parent_options_answer_with_bearer_token(): void
    {
        $task = $this->task('Wants a picker');

        $this->getJson("/api/v1/tasks/{$task->id}/space-options", $this->headers($this->owner))
            ->assertOk()
            ->assertJsonStructure(['spaces', 'transfer_spaces']);

        $this->getJson("/api/v1/tasks/{$task->id}/parent-options", $this->headers($this->owner))
            ->assertOk()
            ->assertJsonStructure(['options']);
    }

    // -------------------------------------------------------- idempotency

    /**
     * ⚠️ A ROW COUNT, NOT ONLY THE RESPONSE — the same shape
     * `TaskCommandApiTest::test_the_same_idempotency_key_replays_the_first_response_and_runs_the_work_once()`
     * asserts, because a middleware that stored the first answer but let
     * `duplicate()` mint a second row anyway would still show an identical body.
     */
    public function test_a_replayed_idempotency_key_on_duplicate_makes_one_copy(): void
    {
        $task = $this->task('Replay me');
        $key = $this->idempotencyKey();

        $first = $this->postJson(
            "/api/v1/tasks/{$task->id}/duplicate",
            [],
            $this->headers($this->owner, [IdempotentWrite::HEADER => $key])
        );
        $first->assertOk();
        $this->assertNull($first->headers->get(IdempotentWrite::REPLAY_HEADER));

        $second = $this->postJson(
            "/api/v1/tasks/{$task->id}/duplicate",
            [],
            $this->headers($this->owner, [IdempotentWrite::HEADER => $key])
        );
        $second->assertOk();
        $this->assertSame('1', $second->headers->get(IdempotentWrite::REPLAY_HEADER));
        $this->assertSame($first->json('task_id'), $second->json('task_id'));

        $this->assertSame(
            1,
            Task::where('title', 'Copy of Replay me')->count(),
            'a replayed idempotency key must not mint a second copy'
        );
    }

    // ------------------------------------------------------------ tenancy

    /**
     * The row is followed, never the header. A task in the actor's FIRST
     * workspace, asked about with `X-Tenant-Id` naming a SECOND workspace the
     * same actor also belongs to, still resolves and writes correctly — because
     * `findTaskOr404()` calls `TenantContext::actIn()` off the task's own row.
     */
    public function test_row_following_tenancy_with_a_mismatched_x_tenant_id_header(): void
    {
        $user = $this->admin('multi-org');
        $this->access->flush();

        $provisioner = new TenantProvisioner();
        $orgOne = $provisioner->workspace('Org One', ownerId: (int) $user->id);
        $orgTwo = $provisioner->workspace('Org Two', ownerId: (int) $user->id);

        TenantContext::apply([$orgOne, $orgTwo], $orgOne);
        $this->access->flush();
        $spaceInOrgOne = (int) $this->spaces->create(['name' => 'Org One Board'], (int) $user->id)->id;
        $this->access->flush();
        $task = $this->tasks->create($spaceInOrgOne, ['title' => 'Lives in org one'], (int) $user->id);

        // Asked about with the OTHER workspace named in the header.
        $response = $this->postJson(
            "/api/v1/tasks/{$task->id}/duplicate",
            [],
            $this->headers($user, [SetApiTenantContext::HEADER => (string) $orgTwo])
        );

        $response->assertOk();
        $newId = (int) $response->json('task_id');

        // Read back under a context that can see both — RLS would otherwise
        // hide a row filed under the wrong workspace.
        TenantContext::apply([$orgOne, $orgTwo], $orgOne);
        $copy = Task::find($newId);

        $this->assertNotNull($copy);
        $this->assertSame($orgOne, (int) $copy->tenant_id, 'the copy must follow the ORIGINAL row\'s workspace, not the header');
    }

    // -------------------------------------------------------- refusals

    public function test_a_viewer_is_refused_403_on_a_post(): void
    {
        $task = $this->task('Only an editor may duplicate this');

        $viewer = $this->admin('viewer');
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $viewer->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $response = $this->postJson(
            "/api/v1/tasks/{$task->id}/duplicate",
            [],
            $this->headers($viewer)
        );

        $response->assertStatus(403);
        $this->assertSame(1, Task::where('title', 'Only an editor may duplicate this')->count());
    }

    public function test_a_read_only_token_is_refused_403_on_every_post(): void
    {
        $task = $this->task('Read-only token');
        $headers = $this->headers($this->owner, abilities: [DeviceTokens::READ]);

        foreach ([
            "/api/v1/tasks/{$task->id}/duplicate",
            "/api/v1/tasks/{$task->id}/follow-up",
        ] as $path) {
            $this->postJson($path, [], $headers)->assertStatus(403);
        }

        $this->assertSame(1, Task::where('title', 'Read-only token')->count());
    }

    public function test_a_read_only_token_still_reads_the_gets(): void
    {
        $task = $this->task('Read-only can still open the picker');
        $headers = $this->headers($this->owner, abilities: [DeviceTokens::READ]);

        $this->getJson("/api/v1/tasks/{$task->id}/space-options", $headers)->assertOk();
        $this->getJson("/api/v1/tasks/{$task->id}/parent-options", $headers)->assertOk();
    }

    // -------------------------------------------------------------- locale

    public function test_an_italian_actors_duplicate_title_comes_back_in_italian(): void
    {
        $italian = $this->admin('italiano');
        $italian->forceFill(['language_preference' => 'it'])->save();
        $this->access->flush();

        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $italian->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();

        $task = $this->task('Originale');

        $response = $this->postJson(
            "/api/v1/tasks/{$task->id}/duplicate",
            [],
            $this->headers($italian)
        );

        $response->assertOk();
        $this->assertSame('Copia di Originale', Task::find((int) $response->json('task_id'))->title);
    }
}
