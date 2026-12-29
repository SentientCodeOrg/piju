<?php

namespace Tests\Feature;

use App\Models\Comment;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskCommentService;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `comment.react {comment_id, emoji, on}` over `POST /api/v1/tasks/commands`.
 *
 * ⚠️ `on` IS A STATE: replayed after a lost answer it must land where the
 * first one did, where the web's toggle would undo itself.
 */
final class ReactionCommandApiTest extends TestCase
{
    use BuildsTaskSchema;

    private const ENDPOINT = '/api/v1/tasks/commands';

    private User $owner;
    private int $spaceId = 0;
    private Comment $comment;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $access = app(TaskAccessService::class);
        $access->flush();
        $this->owner = $this->admin('owner');
        $access->flush();

        $this->spaceId = (int) app(TaskSpaceService::class)->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $access->flush();
        $task = app(TaskService::class)->create($this->spaceId, ['title' => 'Venue'], (int) $this->owner->id);
        $this->comment = app(TaskCommentService::class)->create(Task::findOrFail($task->id), 'Booked?', (int) $this->owner->id);
    }

    /** @param array<string, mixed> $args */
    private function react(array $args, ?User $as = null): TestResponse
    {
        $as ??= $this->owner;

        return $this->postJson(self::ENDPOINT, [
            'commands' => [['id' => 'c1', 'type' => 'comment.react', 'args' => $args + ['comment_id' => (int) $this->comment->id]]],
        ], ['Authorization' => 'Bearer ' . $as->createToken('probe')->plainTextToken])->assertOk();
    }

    /** @return array<int, int> reaction ids on the comment */
    private function rows(): array
    {
        app(TaskAccessService::class)->flush();
        TenantContext::apply(TenantContext::membershipsFor((int) $this->owner->id), self::TENANT);

        return DB::table('comment_reactions')->where('comment_id', $this->comment->id)->pluck('id')->map('intval')->all();
    }

    private function member(string $name, string $role): User
    {
        $user = $this->admin($name);
        app(TaskSpaceService::class)->addMember(Space::findOrFail($this->spaceId), (int) $user->id, $role, (int) $this->owner->id);
        app(TaskAccessService::class)->flush();

        return $user;
    }

    public function test_on_applied_twice_leaves_one_reaction_and_the_same_row(): void
    {
        $first = $this->react(['emoji' => '👍', 'on' => true]);
        $this->assertSame('ok', $first->json('results.0.status'));
        $this->assertTrue($first->json('results.0.data.on'));
        $rows = $this->rows();
        $this->assertCount(1, $rows);

        // ⚠️ THE NO-OP: the web's toggle would have deleted it here.
        $this->assertTrue($this->react(['emoji' => '👍', 'on' => true])->json('results.0.data.on'));
        $this->assertSame($rows, $this->rows());
    }

    public function test_off_applied_twice_leaves_none(): void
    {
        $this->react(['emoji' => '👍', 'on' => true]);

        $this->assertFalse($this->react(['emoji' => '👍', 'on' => false])->json('results.0.data.on'));
        $this->assertFalse($this->react(['emoji' => '👍', 'on' => false])->json('results.0.data.on'));
        $this->assertSame([], $this->rows());
    }

    public function test_the_web_toggle_still_toggles(): void
    {
        $service = app(TaskCommentService::class);

        $this->assertTrue($service->react($this->comment, (int) $this->owner->id, '🎉'));
        $this->assertFalse($service->react($this->comment, (int) $this->owner->id, '🎉'));
    }

    public function test_a_commenter_may_react(): void
    {
        $commenter = $this->member('commenter', SpaceMember::ROLE_COMMENTER);

        $this->assertSame('ok', $this->react(['emoji' => '👍', 'on' => true], $commenter)->json('results.0.status'));
        $this->assertCount(1, $this->rows());
    }

    public function test_a_viewer_is_a_403_and_writes_nothing(): void
    {
        $viewer = $this->member('viewer', SpaceMember::ROLE_VIEWER);

        $response = $this->react(['emoji' => '👍', 'on' => true], $viewer);

        $this->assertSame('forbidden', $response->json('results.0.error.code'));
        $this->assertSame([], $this->rows());
    }

    public function test_not_an_emoji_is_invalid_args(): void
    {
        $response = $this->react(['emoji' => 'lol', 'on' => true]);

        $this->assertSame('invalid_args', $response->json('results.0.error.code'));
        $this->assertSame([], $this->rows());
    }

    public function test_a_missing_on_is_invalid_args(): void
    {
        $this->assertSame('invalid_args', $this->react(['emoji' => '👍'])->json('results.0.error.code'));
    }
}
