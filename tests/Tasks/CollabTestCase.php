<?php

namespace Tests\Tasks;

use App\Events\TaskSpaceChanged;
use App\Models\Note;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\User;
use App\Services\EditorEngine;
use App\Services\TaskAccessService;
use App\Services\TaskLiveBroadcaster;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\SystemSettings;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The fixture every P4 test of the collaborative-editing plan shares
 * (dev-docs/2026-10-05-collaborative-editing-build-plan.md §5): one space with an owner,
 * an editor and a viewer, a note and a task in it, a second workspace with a note of its
 * own, both switches at `prose` / `on`, and helpers for the ticket and internal doors.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=collabp4 php vendor/bin/phpunit tests/Tasks/Collab*Test.php
 */
abstract class CollabTestCase extends TestCase
{
    use BuildsTaskSchema;

    protected const SECRET = 'internal-secret';

    protected TaskNoteService $notes;
    protected TaskService $tasks;
    protected User $owner;
    protected User $editor;
    protected User $viewer;
    protected User $outsider;
    protected Note $note;
    protected Task $task;
    protected Note $foreignNote;
    protected int $spaceId;
    protected int $otherTenant;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        config(['collab.ticket_secret' => 'ticket-secret', 'collab.internal_secret' => self::SECRET, 'collab.ticket_ttl' => 300, 'collab.max_bytes' => 100000]);
        SystemSettings::clearCache();
        $this->switches('prose', 'on');

        $access = app(TaskAccessService::class);
        $access->flush();
        $spaces = new TaskSpaceService($access, new TaskNotifier($access));
        $this->notes = app(TaskNoteService::class);
        $this->tasks = app(TaskService::class);

        $this->owner = $this->admin('owner');
        $this->editor = $this->admin('editor');
        $this->viewer = $this->admin('viewer');
        $access->flush();

        $space = $spaces->create(['name' => 'Ops'], (int) $this->owner->id);
        $spaces->addMember($space, (int) $this->editor->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $spaces->addMember($space, (int) $this->viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->owner->id);
        $this->spaceId = (int) $space->id;
        $access->flush();

        $this->note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => "# Rota\n\nalpha\n"], (int) $this->owner->id);
        $this->task = $this->tasks->create($this->spaceId, ['title' => 'Ship', 'description' => "- [ ] one\n- [ ] two"], (int) $this->owner->id);

        // A person in ANOTHER workspace, with a note of their own there.
        $dave = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId(['username' => 'dave', 'email' => 'dave@example.test', 'full_name' => 'Dave']);
        $this->otherTenant = app(TenantProvisioner::class)->workspace('Other', $dave);
        $this->outsider = User::findOrFail($dave);
        TenantContext::apply([$this->otherTenant], $this->otherTenant, $dave);
        $access->flush();
        $theirs = (new TaskSpaceService($access, new TaskNotifier($access)))->create(['name' => 'Theirs'], $dave);
        $this->foreignNote = $this->notes->create((int) $theirs->id, ['title' => 'Theirs', 'body' => 'secret'], $dave);
        $this->home();
    }

    protected function tearDown(): void
    {
        SystemSettings::clearCache();
        parent::tearDown();
    }

    protected function switches(string $engine, string $collab): void
    {
        SystemSettings::set(EditorEngine::ENGINE_KEY, $engine);
        SystemSettings::set(EditorEngine::COLLAB_KEY, $collab);
        SystemSettings::clearCache();
    }

    protected function home(): void
    {
        TenantContext::apply([self::TENANT], self::TENANT);
        app(TaskAccessService::class)->flush();
    }

    /** @param array<string, mixed> $body */
    protected function internal(string $verb, array $body, array $headers = [], bool $secret = true): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->flushHeaders(); // withHeaders() sticks to every later request of the test
        $headers += $secret ? ['X-Collab-Secret' => self::SECRET] : [];
        $response = $this->withHeaders($headers)->postJson('/api/v1/internal/collab/' . $verb, $body);
        $this->home();

        return $response;
    }

    /** @param array<int, int|string> $actors */
    protected function store(array $actors, ?string $markdown, string $base, array $extra = [], string $doc = 'note', ?int $id = null): TestResponse
    {
        return $this->internal('store', [
            'doc' => $doc, 'id' => $id ?? $this->idOf($doc), 'schema' => 1,
            'actors' => array_map('intval', $actors), 'state' => base64_encode("\x01\x02\x00\x03"), 'base_sha' => $base,
        ] + ($markdown === null ? [] : ['markdown' => $markdown]) + $extra);
    }

    protected function load(User $actor, string $doc = 'note', array $extra = []): TestResponse
    {
        return $this->internal('load', $extra + ['doc' => $doc, 'id' => $this->idOf($doc), 'actor' => (int) $actor->id, 'schema' => 1]);
    }

    protected function poll(User $actor, ?string $known = null, string $doc = 'note'): TestResponse
    {
        return $this->internal('head', ['doc' => $doc, 'id' => $this->idOf($doc), 'actor' => (int) $actor->id] + ($known === null ? [] : ['known_sha' => $known]));
    }

    protected function idOf(string $doc): int
    {
        return (int) ($doc === 'note' ? $this->note->id : $this->task->id);
    }

    protected function column(string $doc = 'note'): string
    {
        return (string) ($doc === 'note'
            ? DB::table('notes')->where('id', $this->note->id)->value('body')
            : DB::table('tasks')->where('id', $this->task->id)->value('description'));
    }

    /** @return array{versions: int, activity: int, updated_by: mixed} */
    protected function facts(): array
    {
        return [
            'versions' => DB::table('note_versions')->where('note_id', $this->note->id)->count(),
            'activity' => DB::table('activity')->where('event_type', 'note')->whereRaw("payload->>'note_id' = ?", [(string) $this->note->id])->count(),
            'updated_by' => DB::table('notes')->where('id', $this->note->id)->value('updated_by'),
        ];
    }

    protected function ticket(User $user, bool $api = false, array $abilities = ['tasks:read', 'tasks:write'], string $doc = 'note', ?int $id = null): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $uri = $doc === 'note'
            ? '/notes/' . ($id ?? $this->note->id) . '/collab-ticket'
            : ($api ? '/tasks/' : '/items/') . ($id ?? $this->task->id) . '/collab-ticket';
        $response = $api
            ? $this->json('POST', '/api/v1' . $uri, [], ['Authorization' => 'Bearer ' . $user->createToken('probe', $abilities)->plainTextToken])
            : $this->actingAs($user)->json('POST', $uri);
        $this->home();

        return $response;
    }

    /** The live channel's messages from here on, as each request's terminate sends them. @return \ArrayObject<int, array<string, mixed>> */
    protected function broadcasts(): \ArrayObject
    {
        $sent = new \ArrayObject();
        $this->app->instance(TaskLiveBroadcaster::class, new class ($sent) extends TaskLiveBroadcaster {
            public function __construct(private readonly \ArrayObject $sent)
            {
            }

            protected function send(TaskSpaceChanged $event): void
            {
                $this->sent[] = $event->broadcastWith();
            }

            protected function anybodyCanListen(): bool
            {
                return true;
            }
        });

        return $sent;
    }

    protected function superadmin(User $user): void
    {
        DB::table('users')->where('id', $user->id)->update(['is_superadmin' => true]);
        $user->refresh();
    }
}
