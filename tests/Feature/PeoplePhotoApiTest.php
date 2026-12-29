<?php

namespace Tests\Feature;

use App\Models\SpaceMember;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * `GET /api/v1/people/{user}/photo` — a colleague's face, bytes reachable by
 * a bearer token.
 *
 * ⚠️ THE ROUTE `/v1/profile/photo` ALREADY PROVED EXISTS, NARROWED. That one
 * answers only for the caller's own id; this one takes an id off `/v1/people`
 * itself and re-checks it against `WorkspacePeople::isAssignable()`, which is
 * the one fact these tests are actually about — {@see ApiProfileTest} already
 * covers "bytes once there is a file" and "never cacheable by a shared
 * proxy" for the shape this route shares with it.
 *
 * Fixture conventions follow `ApiContractTest`: a real Sanctum bearer token,
 * never `actingAs()`.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=avatars php artisan test tests/Feature/PeoplePhotoApiTest.php
 */
final class PeoplePhotoApiTest extends TestCase
{
    use BuildsTaskSchema, CallsTheApi;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));

        $this->owner = $this->admin('owner');
        $this->access->flush();
    }

    /** A bearer token for `$this->owner`, plus anything the caller adds. */
    private function headers(array $extra = []): array
    {
        return array_merge(
            ['Authorization' => 'Bearer ' . $this->owner->createToken('probe')->plainTextToken],
            $extra
        );
    }

    private function photo(int $userId, array $extra = []): TestResponse
    {
        $this->flushApiRoute('api.v1.people.photo');
        // ⚠️ SANCTUM CACHES THE RESOLVED USER ON THE GUARD, and these tests
        // switch actors within one test method (upload as the colleague, read
        // as the owner) — see `CallsTheApi::sync()`'s own note.
        $this->app['auth']->forgetGuards();

        return $this->getJson("/api/v1/people/{$userId}/photo", $this->headers($extra));
    }

    /** A colleague sharing a board with the owner, so they are assignable. */
    private function colleague(): User
    {
        $colleague = $this->admin('colleague');

        $space = $this->spaces->create(['name' => 'Shared board'], (int) $this->owner->id);
        $this->spaces->addMember($space, (int) $colleague->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $this->access->flush();

        return $colleague;
    }

    public function test_404_until_there_is_a_photo_and_then_it_is_bytes(): void
    {
        $colleague = $this->colleague();
        Storage::disk('local')->deleteDirectory(\App\Services\Admin\AvatarService::DIRECTORY);

        $this->photo((int) $colleague->id)->assertNotFound();

        $this->app['auth']->forgetGuards();
        $this->post(
            '/api/v1/profile/photo',
            ['file' => UploadedFile::fake()->image('colleague.jpg', 400, 400)],
            ['Authorization' => 'Bearer ' . $colleague->createToken('probe')->plainTextToken]
        )->assertOk();

        $shown = $this->photo((int) $colleague->id);

        $shown->assertOk();
        $this->assertNotEmpty($shown->streamedContent() ?: $shown->getContent());
    }

    /**
     * ⚠️ THE POINT OF THIS ROUTE. Somebody outside the reader's own visible
     * set is refused as 404 — never 403 — matching `Attachment::visibleTo()`'s
     * rule that a picture refused and a picture that does not exist must read
     * identically.
     */
    public function test_a_stranger_with_no_shared_board_is_refused_even_with_a_real_photo(): void
    {
        $stranger = $this->admin('stranger');
        $this->access->flush();

        $this->app['auth']->forgetGuards();
        $this->post(
            '/api/v1/profile/photo',
            ['file' => UploadedFile::fake()->image('stranger.jpg', 400, 400)],
            ['Authorization' => 'Bearer ' . $stranger->createToken('probe')->plainTextToken]
        )->assertOk();

        $this->photo((int) $stranger->id)->assertNotFound();
    }

    public function test_the_caller_may_always_see_their_own_face(): void
    {
        $this->photo((int) $this->owner->id)->assertNotFound();
    }

    public function test_a_read_only_token_may_see_it(): void
    {
        $colleague = $this->colleague();

        $this->app['auth']->forgetGuards();
        $this->post(
            '/api/v1/profile/photo',
            ['file' => UploadedFile::fake()->image('colleague.jpg', 400, 400)],
            ['Authorization' => 'Bearer ' . $colleague->createToken('probe')->plainTextToken]
        )->assertOk();

        $token = $this->owner->createToken('read-only', [DeviceTokens::READ])->plainTextToken;

        $this->app['auth']->forgetGuards();
        $this->getJson(
            "/api/v1/people/{$colleague->id}/photo",
            ['Authorization' => 'Bearer ' . $token]
        )->assertOk();
    }

    public function test_an_unauthenticated_caller_is_refused(): void
    {
        $colleague = $this->colleague();

        $this->getJson("/api/v1/people/{$colleague->id}/photo")->assertUnauthorized();
    }

    /**
     * ⚠️ THE OTHER HALF OF THE FEATURE — this endpoint is reachable only
     * because `/v1/people` handed out its URL. See `ApiContractTest`'s own
     * `test_a_person_with_no_photo_carries_a_null_avatar()` for the default;
     * this is the same field once there is a file to point at.
     */
    public function test_the_directory_hands_back_this_route_once_there_is_a_photo(): void
    {
        $colleague = $this->colleague();

        $this->app['auth']->forgetGuards();
        $this->post(
            '/api/v1/profile/photo',
            ['file' => UploadedFile::fake()->image('colleague.jpg', 400, 400)],
            ['Authorization' => 'Bearer ' . $colleague->createToken('probe')->plainTextToken]
        )->assertOk();

        $this->flushApiRoute('api.v1.people');
        $this->app['auth']->forgetGuards();
        $people = $this->getJson('/api/v1/people', $this->headers())->assertOk()->json('people');

        $row = collect($people)->firstWhere('id', (int) $colleague->id);

        $this->assertNotNull($row);
        $this->assertIsString($row['avatar']);
        $this->assertStringContainsString("/api/v1/people/{$colleague->id}/photo", $row['avatar']);
    }
}
