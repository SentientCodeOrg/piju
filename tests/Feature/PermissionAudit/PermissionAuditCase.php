<?php

namespace Tests\Feature\PermissionAudit;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceLinkService;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Permission-audit fixture (2026-09-25). Each subclass pins one hole the
 * audit proved and this round closed: it asserts the SECURE behaviour, so a
 * red run is the hole reopening.
 *
 * One shape throughout — a task that lives on two boards:
 *   home  — the task's home board, owned by `owner`
 *   far   — a second board the task is linked onto, owned by `owner`
 *   other — a third board, for move targets
 * and `linker`, who is EDITOR on `far` and `other`, and on `home` is either a
 * VIEWER or nothing at all (a private board they cannot open). Editing the task
 * is a union across its boards (TaskAccessService::roleInTask), so `linker`
 * may edit the task; what they must not do is write onto `home` itself.
 */
abstract class PermissionAuditCase extends TestCase
{
    use BuildsTaskSchema;

    protected TaskAccessService $access;
    protected TaskSpaceService $spaces;
    protected TaskService $tasks;
    protected TaskSpaceLinkService $links;

    protected User $owner;
    protected User $linker;
    protected Space $home;
    protected Space $far;
    protected Space $other;
    protected Task $task;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = app(TaskSpaceService::class);
        $this->tasks = app(TaskService::class);
        $this->links = app(TaskSpaceLinkService::class);

        $this->owner = $this->admin('owner');
        $this->linker = $this->admin('linker');
        $this->access->flush();

        $ownerId = (int) $this->owner->id;
        $this->home = $this->spaces->create(['name' => 'Home'], $ownerId);
        $this->far = $this->spaces->create(['name' => 'Far'], $ownerId);
        $this->other = $this->spaces->create(['name' => 'Other'], $ownerId);
        $this->access->flush();

        $this->spaces->addMember($this->far, (int) $this->linker->id, SpaceMember::ROLE_EDITOR, $ownerId);
        $this->spaces->addMember($this->other, (int) $this->linker->id, SpaceMember::ROLE_EDITOR, $ownerId);

        if ($this->linkerIsViewerOnHome()) {
            $this->spaces->addMember($this->home, (int) $this->linker->id, SpaceMember::ROLE_VIEWER, $ownerId);
        }

        $this->access->flush();

        $this->task = $this->tasks->create((int) $this->home->id, ['title' => 'Shared task'], $ownerId);
        $this->links->link($this->task, (int) $this->far->id, null, $ownerId);
        $this->access->flush();
    }

    /** True: linker is a viewer on `home`. False: `home` is private to them. */
    abstract protected function linkerIsViewerOnHome(): bool;

    protected function api(string $method, string $uri, array $body = [], ?User $as = null): TestResponse
    {
        $who = $as ?? $this->linker;
        $response = $this->json($method, $uri, $body, [
            'Authorization' => 'Bearer ' . $who->createToken('audit')->plainTextToken,
        ]);

        $this->restore();

        return $response;
    }

    protected function command(string $type, array $args, ?User $as = null): array
    {
        $response = $this->api('POST', '/api/v1/tasks/commands', [
            'commands' => [['id' => 'c1', 'type' => $type, 'args' => $args]],
        ], $as);

        $response->assertOk();

        return (array) $response->json('results.0');
    }

    protected function restore(): void
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();
        TenantContext::apply(TenantContext::membershipsFor((int) $this->owner->id), self::TENANT);
    }
}
