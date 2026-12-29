<?php

namespace Tests\Feature;

use App\Http\Middleware\SetApiTenantContext;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\User;
use App\Services\Api\SyncCursor;
use App\Services\TaskAccessService;
use App\Services\TaskCommentService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceLinkService;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `GET /api/v1/tasks/sync` — the read half of the offline sync API.
 *
 * The cursor's own shape and its four refusal reasons belong to
 * {@see \App\Services\Api\SyncCursor} and are pinned in `SyncCursorTest`; this
 * file exercises the feed that reads through it — {@see \App\Services\Api\TaskSyncFeed}
 * — the way the phone does: a real Sanctum bearer token, not `actingAs()`,
 * because `actingAs()` never goes near the `auth:sanctum` guard
 * `SetApiTenantContext` actually depends on. Fixture conventions (the token
 * helper, `admin()`, the `TaskSpaceService`/`TaskService` pair built by hand)
 * follow `TaskCommandApiTest`; the two-workspace fixture follows
 * `ApiTenantContextTest`.
 *
 * Run with:
 *   DB_DATABASE=piju_test_7e php artisan test tests/Feature/TaskSyncFeedTest.php
 */
final class TaskSyncFeedTest extends TestCase
{
    use BuildsTaskSchema;

    private const ENDPOINT = '/api/v1/tasks/sync';

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;

    protected function setUp(): void
    {
        parent::setUp();

        // ⚠️ FROZEN IN A CLOSED SECOND BY DEFAULT. A row stamped in the second
        // the database has not closed yet is re-sent on the next pull by
        // design (TaskSyncFeed::nextMark()), so a test asserting "the second
        // pull is quiet" on the real clock would pass or fail by the
        // millisecond. A test needing its own instant sets it.
        Carbon::setTestNow(Carbon::parse('2026-03-03T00:00:00Z'));

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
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
     * @param array<string, mixed> $extraHeaders
     * @param array<string, string> $query
     */
    private function sync(User $user, ?string $cursor = null, array $extraHeaders = [], array $query = []): TestResponse
    {
        $this->resetSyncRouteControllerCache();

        if ($cursor !== null) {
            $query['cursor'] = $cursor;
        }

        $url = self::ENDPOINT . ($query === [] ? '' : '?' . http_build_query($query));

        return $this->getJson($url, $this->headers($user, $extraHeaders));
    }

    /**
     * ⚠️ TEST-HARNESS-ONLY WORKAROUND, DOCUMENTED HERE BECAUSE IT TOOK REAL
     * DEBUGGING TO FIND. `Illuminate\Routing\Route::getController()` resolves
     * a route's controller ONCE and caches the instance on the `Route` object
     * itself (`public $controller`), reusing it for every later dispatch of
     * that SAME route — normally invisible, because a real deployment boots a
     * fresh application (and therefore a fresh `Route`) per HTTP request. This
     * PHPUnit suite does not: `Tests\TestCase` keeps one application alive for
     * every `$this->getJson()` call within a test method, so a SECOND sync in
     * the SAME test reuses the FIRST call's already-resolved `TaskSyncController`
     * — and with it, the same `TaskAccessService` instance and its memoised
     * `visibleSpaceIds()` cache.
     *
     * Measured directly: two real dispatches of `/api/v1/tasks/sync` in one
     * test report the IDENTICAL `spl_object_id()` for both the controller and
     * the injected `TaskAccessService`. Left alone, a second sync call in a
     * test where access changed between calls (a membership revoked, a second
     * workspace created) silently answers from the FIRST call's stale
     * cache — which reads as the application being broken when it is this
     * harness's instance reuse. `Route::flushController()` is the framework's
     * own public escape hatch for exactly this, so every {@see sync()} call
     * uses it to force a fresh controller — i.e. to make each simulated
     * request behave like the independent one it would be in production.
     *
     * See this file's final report for why this is ALSO flagged as a genuine,
     * if dormant, application concern: nothing in `TaskSyncController` or
     * `TaskSyncFeed` ever calls `TaskAccessService::flush()`, unlike every
     * access-mutating path in `TaskSpaceService`. That is safe only as long as
     * every request gets a brand new instance — true under classic PHP-FPM,
     * false the moment this application runs behind a persistent worker.
     */
    private function resetSyncRouteControllerCache(): void
    {
        $route = Route::getRoutes()->getByName('api.v1.tasks.sync');

        if ($route !== null) {
            $route->flushController();
        }
    }

    /**
     * A reader who owns one space of their own — the base fixture for tests
     * that only need somewhere to put a row.
     *
     * @return array{reader: User, space: Space}
     */
    private function readerWithSpace(string $spaceName = 'Board'): array
    {
        $reader = $this->admin('reader');
        $this->access->flush();

        $space = $this->spaces->create(['name' => $spaceName], (int) $reader->id);
        $this->access->flush();

        return ['reader' => $reader, 'space' => $space];
    }

    /**
     * {@see readerWithSpace()}, plus a section and a task in it, so a first
     * sync produces a mark for every resource type, not just 'space'.
     *
     * ⚠️ WHY THIS EXISTS RATHER THAN readerWithSpace() EVERYWHERE — historically
     * a bare space (no section, no task) was undecodable for ever, because
     * `TaskSyncFeed::nextMark()` legitimately returns `null` for a resource
     * with zero rows and `SyncCursor::hasValidShape()` rejected any mark that
     * was not a real pair, `null` included. That is now FIXED — a null mark
     * is omitted from the marks map rather than written through, so a bare
     * space decodes fine; {@see test_the_returned_cursor_decodes_for_this_tenant()}
     * pins exactly that with `readerWithSpace()` directly. This populated
     * fixture still earns its keep for every test below that wants to
     * exercise a REAL incremental mark on 'section' or 'task' — a bare space
     * would leave those two marks perpetually absent instead of advancing,
     * which is correct but useless for a test that specifically wants to
     * assert incremental behaviour on those resources.
     *
     * @return array{reader: User, space: Space}
     */
    private function readerWithPopulatedSpace(string $spaceName = 'Board'): array
    {
        $fixture = $this->readerWithSpace($spaceName);
        $this->spaces->createSection($fixture['space'], 'To do', (int) $fixture['reader']->id);
        $this->tasks->create((int) $fixture['space']->id, ['title' => 'Seed task'], (int) $fixture['reader']->id);

        return $fixture;
    }

    /**
     * A space owned by somebody else, a task inside it, a reader granted a
     * direct role, one sync while they could still see it, and the role taken
     * away again — the shared setup for the two tombstone-on-access-loss
     * tests below, which check two different fields of the same answer.
     *
     * A section is included for the same reason {@see readerWithPopulatedSpace()}
     * exists — otherwise the first sync's cursor could never decode on the
     * second call, for a reason unrelated to what these two tests check.
     *
     * @return array{owner: User, reader: User, space: Space, task: Task, response: TestResponse}
     */
    private function buildLostAccessFixture(): array
    {
        $owner = $this->admin('owner');
        $this->access->flush();

        $space = $this->spaces->create(['name' => 'Payroll'], (int) $owner->id);
        $this->access->flush();

        $this->spaces->createSection($space, 'To do', (int) $owner->id);
        $task = $this->tasks->create((int) $space->id, ['title' => 'Confidential'], (int) $owner->id);

        $reader = $this->admin('reader');
        $this->access->flush();

        $this->spaces->addMember($space, (int) $reader->id, SpaceMember::ROLE_VIEWER, (int) $owner->id);
        $this->access->flush();

        $first = $this->sync($reader);
        $first->assertOk();

        $this->spaces->removeMember($space, (int) $reader->id, (int) $owner->id);
        $this->access->flush();

        return [
            'owner' => $owner,
            'reader' => $reader,
            'space' => $space,
            'task' => $task,
            'response' => $this->sync($reader, (string) $first->json('cursor')),
        ];
    }

    // ---------------------------------------------------------------- shape

    public function test_a_request_with_no_bearer_token_is_refused_with_401(): void
    {
        $this->getJson(self::ENDPOINT)->assertStatus(401);
    }

    public function test_a_first_sync_with_no_cursor_returns_reset_true_and_every_visible_row(): void
    {
        ['reader' => $reader, 'space' => $space] = $this->readerWithSpace('Launch Board');

        $section = $this->spaces->createSection($space, 'Doing', (int) $reader->id);
        $task = $this->tasks->create(
            (int) $space->id,
            ['title' => 'Ship it', 'section_id' => (int) $section->id],
            (int) $reader->id
        );
        $label = $this->spaces->createLabel($space, 'Urgent', '#ff0000', (int) $reader->id);

        $response = $this->sync($reader);

        $response->assertOk();
        $this->assertTrue($response->json('reset'));

        // ⚠️ AN ACTUAL ROW, NOT MERELY THE KEY. `assertArrayHasKey('spaces', ...)`
        // would pass against an empty array; the reader has just made this
        // board, and the first answer must actually carry it.
        $spaceRow = collect($response->json('spaces'))->firstWhere('id', (int) $space->id);
        $this->assertNotNull($spaceRow, 'the space the reader just made must be in the first answer');
        $this->assertSame('Launch Board', $spaceRow['name']);

        $sectionRow = collect($response->json('sections'))->firstWhere('id', (int) $section->id);
        $this->assertNotNull($sectionRow);
        $this->assertSame('Doing', $sectionRow['name']);
        $this->assertSame((int) $space->id, $sectionRow['space_id']);

        $taskRow = collect($response->json('tasks'))->firstWhere('id', (int) $task->id);
        $this->assertNotNull($taskRow);
        $this->assertSame('Ship it', $taskRow['title']);
        $this->assertSame((int) $space->id, $taskRow['space_id']);

        $linkRow = collect($response->json('links'))->firstWhere('task_id', (int) $task->id);
        $this->assertNotNull($linkRow, 'every task carries at least its home link');
        $this->assertSame((int) $space->id, $linkRow['space_id']);
        $this->assertTrue($linkRow['is_home']);

        $labelRow = collect($response->json('labels'))->firstWhere('id', (int) $label->id);
        $this->assertNotNull($labelRow);
        $this->assertSame('Urgent', $labelRow['name']);
    }

    /**
     * ⚠️ DEFECT A'S OWN REPRODUCTION — DELIBERATELY THE BARE FIXTURE.
     * `readerWithSpace()` gives the reader a space and NOTHING filed in it:
     * no section, no task. That is the ordinary state of a brand-new space,
     * not an edge case, and it is exactly what used to break decoding: with
     * no rows yet, `TaskSyncFeed::nextMark()` legitimately returns `null` for
     * 'section' and 'task', and writing that `null` through into the cursor's
     * marks map made `SyncCursor::hasValidShape()` refuse the cursor the feed
     * had itself just minted — every later sync would then answer in full
     * for ever. The fix is that a null mark is OMITTED from the map instead,
     * so `markFor()` returning null for 'section'/'task' (see its own
     * docblock: absent means the same as null) is not ambiguous with a
     * malformed cursor.
     */
    public function test_the_returned_cursor_decodes_for_this_tenant(): void
    {
        ['reader' => $reader] = $this->readerWithSpace();

        $response = $this->sync($reader);
        $response->assertOk();

        $decoded = SyncCursor::decode($response->json('cursor'), TestCase::TENANT, 90);

        $this->assertNotNull($decoded, 'the feed must hand back a cursor its own SyncCursor::decode() accepts');
        $this->assertSame(TestCase::TENANT, $decoded->tenantId);

        // The shape this defect is actually about: a mark for the one
        // resource that exists (the space itself), and NO mark at all — not
        // a null-holding one — for the two resources with zero rows yet.
        $this->assertNotNull($decoded->markFor('space'), 'the one space that exists must still produce a mark');
        $this->assertNull(
            $decoded->markFor('section'),
            'no section has ever been seen — its mark must be absent from the map, not null within it'
        );
        $this->assertNull(
            $decoded->markFor('task'),
            'no task has ever been seen — its mark must be absent from the map, not null within it'
        );
    }

    // ----------------------------------------------------------- incremental

    /**
     * ⚠️ EXPLICIT EMPTINESS. A feed that re-sent everything on every call
     * would pass every other test in this file — this is the one that would
     * catch it.
     */
    public function test_an_incremental_sync_with_nothing_changed_returns_empty_resource_arrays(): void
    {
        ['reader' => $reader, 'space' => $space] = $this->readerWithPopulatedSpace();
        $this->tasks->create((int) $space->id, ['title' => 'Untouched'], (int) $reader->id);

        $first = $this->sync($reader);
        $first->assertOk();

        $second = $this->sync($reader, (string) $first->json('cursor'));

        $second->assertOk();
        $this->assertFalse($second->json('reset'));
        $this->assertSame([], $second->json('spaces'));
        $this->assertSame([], $second->json('sections'));
        $this->assertSame([], $second->json('tasks'));
    }

    /**
     * ⚠️ TWO FROZEN INSTANTS, DELIBERATELY, NOT ONE. `tasks.updated_at` is
     * declared `timestampTz('updated_at')` with no explicit precision —
     * Laravel's schema builder defaults an omitted precision to 0 fractional
     * digits, and nothing in this codebase raises it (nor should it — the
     * models write `Y-m-d H:i:s`, so the column genuinely stores whole
     * seconds only). `$changed` is created FIRST, at the EARLIER instant T0;
     * `$untouched` — the row that actually sets the mark — is created
     * afterwards, at the LATER instant T. The mark the first sync produces is
     * therefore `(T, [$untouched->id])`: `$changed`'s timestamp at that point
     * is T0, not T, so it was never a candidate for that page's ids-at-T.
     * `$changed` is then edited AT T — landing exactly on the mark's own
     * second, despite being the LOWER id, because it is the OLDER row that
     * changed most recently, not the newer one.
     *
     * The OLD `(updated_at, id)` tuple mark gets this wrong regardless of
     * which two ids are involved: `(T, changed.id) > (T, untouched.id)` is
     * false whenever `changed.id < untouched.id`, which is exactly this
     * case — the tie-break assumes id order tracks write recency, true for
     * fresh inserts and false the moment an OLDER row is edited. The NEW
     * mark does not depend on id order at all: `changed.id` was simply never
     * in the exclusion set, because it was never delivered as-of T.
     *
     * ⚠️ WHAT THIS DOES NOT, AND CANNOT, PIN: editing a row that was ALREADY
     * delivered AT the exact timestamp T the mark itself carries. There is no
     * signal left to tell "delivered, unchanged" apart from "delivered, then
     * edited again inside the identical truncated second" — no version
     * column, no sub-second precision — so that specific collision is a
     * genuine residual of a wall-clock mark (see the class docblock), not
     * this test's concern, and not defect B's reproduction either: defect B
     * is about an OLDER row whose ORIGINAL timestamp predates the mark.
     */
    public function test_changing_one_tasks_title_returns_only_that_task_on_the_next_sync(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-03-01T00:00:00Z'));

        ['reader' => $reader, 'space' => $space] = $this->readerWithPopulatedSpace();

        $changed = $this->tasks->create((int) $space->id, ['title' => 'Original title'], (int) $reader->id);

        Carbon::setTestNow(Carbon::parse('2026-03-01T00:05:00Z'));
        $untouched = $this->tasks->create((int) $space->id, ['title' => 'Leave me alone'], (int) $reader->id);

        $first = $this->sync($reader);
        $first->assertOk();

        // Still at the LATER instant — the same second the mark itself now
        // carries.
        $this->tasks->update($changed, ['title' => 'Renamed'], (int) $reader->id);

        $second = $this->sync($reader, (string) $first->json('cursor'));

        $second->assertOk();
        $tasks = $second->json('tasks');
        $this->assertCount(1, $tasks, 'the untouched sibling must not have come back along with it');
        $this->assertSame((int) $changed->id, $tasks[0]['id']);
        $this->assertSame('Renamed', $tasks[0]['title']);
        $this->assertNotContains(
            (int) $untouched->id,
            array_column($tasks, 'id'),
            "the row that set the mark must not come back merely because it shares the mark's own second"
        );
    }

    /**
     * ⚠️ PINS DEFECT B DIRECTLY, INDEPENDENTLY OF THE TITLE-EDIT TEST ABOVE.
     * Same shape (an older, lower id row edited at the mark's own later
     * second) but built explicitly around the id/recency inversion the OLD
     * `(updated_at, id)` tuple got wrong, so a regression back to that tuple
     * fails THIS test even if some other one is weakened: `$lower` is the
     * LOWER id (created first, at the EARLIER instant T0) and `$higher` is
     * the HIGHER id (created second, at the LATER instant T that becomes the
     * mark). `$lower` is edited AT T. Under the OLD scheme the mark was
     * `(T, higher.id)` and the comparison `(T, lower.id) > (T, higher.id)`
     * is false whenever `lower.id < higher.id` — always, here, by
     * construction — so the edit was lost for ever. Under the fix, the
     * mark's ids-at-T are `[higher.id]` only (`$lower`'s pre-edit timestamp
     * was T0, never T), so `lower.id NOT IN [higher.id]` is true and the row
     * comes back.
     */
    public function test_an_edit_to_the_lower_id_task_at_the_marks_second_beats_the_old_tuples_id_tiebreak(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-04-01T00:00:00Z'));

        ['reader' => $reader, 'space' => $space] = $this->readerWithSpace();
        $this->spaces->createSection($space, 'To do', (int) $reader->id);

        $lower = $this->tasks->create((int) $space->id, ['title' => 'Lower id'], (int) $reader->id);

        Carbon::setTestNow(Carbon::parse('2026-04-01T00:05:00Z'));
        $higher = $this->tasks->create((int) $space->id, ['title' => 'Higher id'], (int) $reader->id);

        $this->assertLessThan((int) $higher->id, (int) $lower->id, 'sanity: the edited task really is the lower id');

        $first = $this->sync($reader);
        $first->assertOk();

        // Still at the LATER instant — the same second the mark itself
        // carries, despite the id being the older, lower one.
        $this->tasks->update($lower, ['title' => 'Lower id, edited'], (int) $reader->id);

        $second = $this->sync($reader, (string) $first->json('cursor'));

        $second->assertOk();
        $tasks = $second->json('tasks');
        $this->assertCount(1, $tasks, 'only the edited lower-id task should come back');
        $this->assertSame((int) $lower->id, $tasks[0]['id']);
        $this->assertSame('Lower id, edited', $tasks[0]['title']);
    }

    /**
     * ⚠️ See {@see \App\Services\Api\TaskSyncFeed}'s class docblock: `labels`
     * and `space_links` carry no `updated_at` and no `deleted_at`, so absence
     * from the set is the only way either can express a delete — which only
     * works if the set sent really is the whole thing, every time. A change
     * that paginated either of them like every other resource would make an
     * untouched label look deleted for ever the moment it fell off a page.
     */
    public function test_links_and_labels_return_in_full_even_when_nothing_changed(): void
    {
        ['reader' => $reader, 'space' => $space] = $this->readerWithPopulatedSpace();
        $this->tasks->create((int) $space->id, ['title' => 'Has a home link'], (int) $reader->id);
        $this->spaces->createLabel($space, 'Keep me', null, (int) $reader->id);

        $first = $this->sync($reader);
        $first->assertOk();

        $second = $this->sync($reader, (string) $first->json('cursor'));

        $second->assertOk();
        $this->assertSame([], $second->json('tasks'), 'sanity: the incremental half of this answer really is quiet');
        $this->assertNotEmpty(
            $second->json('links'),
            'links have no updated_at — absence IS the tombstone, so they must be sent whole every time'
        );
        $this->assertNotEmpty(
            $second->json('labels'),
            'labels have no updated_at — absence IS the tombstone, so they must be sent whole every time'
        );
    }

    public function test_dependencies_return_in_full_without_blocked_tasks_updated_at_moving(): void
    {
        ['reader' => $reader, 'space' => $space] = $this->readerWithPopulatedSpace();
        $blocked = $this->tasks->create((int) $space->id, ['title' => 'Blocked task'], (int) $reader->id);
        $blocker = $this->tasks->create((int) $space->id, ['title' => 'Blocker task'], (int) $reader->id);

        $first = $this->sync($reader);
        $first->assertOk();

        app(\App\Services\TaskDependencyService::class)->link($blocked, $blocker, (int) $reader->id);

        $second = $this->sync($reader, (string) $first->json('cursor'));
        $second->assertOk();

        $this->assertSame([], $second->json('tasks'), 'blocked task updated_at did not move');
        $this->assertSame([
            [
                'blocker_task_id' => (int) $blocker->id,
                'blocked_task_id' => (int) $blocked->id,
                'blocker_open' => true,
            ],
        ], $second->json('dependencies'));

        $this->tasks->complete($blocker, (int) $reader->id);
        $third = $this->sync($reader, (string) $second->json('cursor'));
        $third->assertOk();
        $this->assertSame([
            [
                'blocker_task_id' => (int) $blocker->id,
                'blocked_task_id' => (int) $blocked->id,
                'blocker_open' => false,
            ],
        ], $third->json('dependencies'));
    }

    // ------------------------------------------------------------ tombstones

    /**
     * ⚠️ TWO FROZEN INSTANTS — the same reason
     * {@see test_changing_one_tasks_title_returns_only_that_task_on_the_next_sync()}
     * needs them, applied to a delete instead of an edit. `$doomed` (created
     * FIRST, lower id) is created at the EARLIER instant T0; `$survivor`
     * (created after, the row that sets the mark) is created at the LATER
     * instant T, so the first sync's mark is `(T, [$survivor->id])` — a set
     * `$doomed` was never part of, because its timestamp at that point was
     * still T0. `TaskService::delete()` bumps `updated_at` on its way to
     * setting `deleted_at`, landing `$doomed` on T — the mark's own second —
     * despite being the lower, older id.
     *
     * The OLD `(updated_at, id)` tuple mark gets this wrong regardless:
     * `(T, doomed.id) > (T, survivor.id)` is false whenever `doomed.id <
     * survivor.id`, which is exactly this case — so the delete itself, not
     * merely a title, could go missing from the page, and `$doomed` would be
     * absent from BOTH `tasks` and `tombstones.task` rather than moving into
     * the latter. See that test's docblock for why a SINGLE frozen instant
     * cannot pin this: a row already counted in the mark's own ids-at-T has
     * no way back in by design, which is a different, residual limitation,
     * not this defect.
     */
    public function test_a_soft_deleted_task_becomes_a_tombstone_and_leaves_the_tasks_array(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-03-02T00:00:00Z'));

        ['reader' => $reader, 'space' => $space] = $this->readerWithPopulatedSpace();

        $doomed = $this->tasks->create((int) $space->id, ['title' => 'Going away'], (int) $reader->id);

        Carbon::setTestNow(Carbon::parse('2026-03-02T00:05:00Z'));
        $survivor = $this->tasks->create((int) $space->id, ['title' => 'Staying'], (int) $reader->id);

        $first = $this->sync($reader);
        $first->assertOk();

        // Still at the LATER instant — the same second the mark itself now
        // carries.
        $this->tasks->delete($doomed, (int) $reader->id);

        $second = $this->sync($reader, (string) $first->json('cursor'));

        $second->assertOk();
        $this->assertContains((int) $doomed->id, $second->json('tombstones.task'));
        $this->assertNotContains((int) $doomed->id, array_column($second->json('tasks'), 'id'));
        // The untouched sibling was never modified, so it should not have
        // come back either — this second sync is otherwise about the delete.
        $this->assertNotContains((int) $survivor->id, array_column($second->json('tasks'), 'id'));
    }

    /**
     * ⚠️ THE ACCESS-REMOVAL CASE, which is the one with teeth. Without a
     * space-level tombstone for a role that was taken away, the device keeps
     * a private board for ever — its rows simply stop changing, which looks
     * identical to a quiet board rather than to one the reader can no longer
     * see.
     */
    public function test_losing_access_to_a_space_tombstones_the_space(): void
    {
        $fixture = $this->buildLostAccessFixture();
        $response = $fixture['response'];

        $response->assertOk();
        $this->assertContains(
            (int) $fixture['space']->id,
            $response->json('tombstones.space'),
            'a space the reader lost their membership on must tombstone by id, exactly like a real delete'
        );
    }

    /**
     * ⚠️ THE OTHER HALF OF THE SAME ANSWER, PINNED SEPARATELY SO IT CANNOT BE
     * "FIXED" LATER. Losing the space is the whole message — the client drops
     * everything filed under it — so the task inside it must NOT also appear
     * as its own tombstone, and must not appear in `tasks` either.
     */
    public function test_losing_a_space_does_not_tombstone_its_tasks_individually(): void
    {
        $fixture = $this->buildLostAccessFixture();
        $response = $fixture['response'];

        $response->assertOk();
        $this->assertSame(
            [],
            $response->json('tombstones.task'),
            'a lost space carries its own tombstone; nothing inside it needs a second one'
        );
        $this->assertNotContains(
            (int) $fixture['task']->id,
            array_column($response->json('tasks'), 'id')
        );
    }

    // ------------------------------------------------------ newly visible

    /**
     * ⚠️ THE ONE A MARK-ONLY IMPLEMENTATION GETS WRONG. `$oldSpace` and
     * everything in it are older than the cursor's own mark — they existed
     * before the reader could see them at all — so an incremental filter
     * applied to a newly-granted space would hide a board the reader has
     * just been given instead of handing it over in full.
     */
    public function test_a_space_granted_after_the_first_sync_arrives_in_full_even_though_its_rows_predate_the_cursor(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-01-01T00:00:00Z'));

        $owner = $this->admin('owner');
        $this->access->flush();

        $oldSpace = $this->spaces->create(['name' => 'Archive'], (int) $owner->id);
        $oldSection = $this->spaces->createSection($oldSpace, 'Backlog', (int) $owner->id);
        $oldTask = $this->tasks->create(
            (int) $oldSpace->id,
            ['title' => 'Ancient task', 'section_id' => (int) $oldSection->id],
            (int) $owner->id
        );

        Carbon::setTestNow(Carbon::parse('2026-01-05T00:00:00Z'));

        $reader = $this->admin('reader');
        $this->access->flush();

        // A section and a task of the reader's own — see
        // readerWithPopulatedSpace()'s docblock for why a bare space alone
        // would make the cursor below undecodable for an unrelated reason.
        $readerSpace = $this->spaces->create(['name' => 'Reader Board'], (int) $reader->id);
        $this->spaces->createSection($readerSpace, 'To do', (int) $reader->id);
        $this->tasks->create((int) $readerSpace->id, ['title' => 'Reader seed task'], (int) $reader->id);
        $this->access->flush();

        $first = $this->sync($reader);
        $first->assertOk();
        $this->assertNotContains(
            (int) $oldSpace->id,
            array_column($first->json('spaces'), 'id'),
            'sanity: the old space must not be visible yet, or the second sync below proves nothing'
        );

        $this->spaces->addMember($oldSpace, (int) $reader->id, SpaceMember::ROLE_VIEWER, (int) $owner->id);
        $this->access->flush();

        $second = $this->sync($reader, (string) $first->json('cursor'));

        $second->assertOk();
        $this->assertContains(
            (int) $oldTask->id,
            array_column($second->json('tasks'), 'id'),
            'a newly visible space must arrive in full, whatever its rows\' own timestamps say'
        );
        $this->assertContains((int) $oldSection->id, array_column($second->json('sections'), 'id'));
    }

    // -------------------------------------------------------- multi-homed

    /**
     * ⚠️ WALKING TASKS BY `space_id` ALONE SENDS THE LINK AND NOT THE TASK.
     * `$homeSpace` is private to the owner; `$task` lives there but is also
     * LINKED into `$sharedSpace`, which the reader can see. `links` is scoped
     * to the reader's visible spaces, so the link comes back regardless — the
     * defect this pins is a client holding a link that points at a task row
     * it was never given.
     */
    public function test_a_multi_homed_tasks_home_space_is_invisible_but_the_task_and_its_link_still_sync(): void
    {
        $owner = $this->admin('owner');
        $this->access->flush();

        $homeSpace = $this->spaces->create(['name' => 'Private Home'], (int) $owner->id);
        $sharedSpace = $this->spaces->create(['name' => 'Shared Board'], (int) $owner->id);
        $this->access->flush();

        $task = $this->tasks->create((int) $homeSpace->id, ['title' => 'Cross-space task'], (int) $owner->id);

        app(TaskSpaceLinkService::class)->link($task, (int) $sharedSpace->id, null, (int) $owner->id);

        $reader = $this->admin('reader');
        $this->access->flush();

        $this->spaces->addMember($sharedSpace, (int) $reader->id, SpaceMember::ROLE_VIEWER, (int) $owner->id);
        $this->access->flush();

        $response = $this->sync($reader);
        $response->assertOk();

        $this->assertContains(
            (int) $task->id,
            array_column($response->json('tasks'), 'id'),
            'the task must be sent even though its HOME board is invisible to this reader'
        );

        $linkRow = collect($response->json('links'))->firstWhere('task_id', (int) $task->id);
        $this->assertNotNull($linkRow, 'the link into the visible board must be sent too, pointing at the same task');
        $this->assertSame((int) $sharedSpace->id, $linkRow['space_id']);
    }

    // ------------------------------------------------------------ tenancy

    /**
     * ⚠️ ROW-LEVEL SECURITY RETURNS THE UNION OF A PERSON'S WORKSPACES; IT
     * DOES NOT SCOPE THIS. `TaskAccessService::visibleSpaceIds()` reads
     * through the same policy the whole application does, so `TaskSyncFeed`
     * has to narrow to the active tenant itself — see its own class
     * docblock, which is the design this test pins.
     */
    public function test_a_second_workspaces_task_is_absent_when_the_header_names_the_first(): void
    {
        $reader = $this->admin('reader');
        $this->access->flush();

        $spaceOne = $this->spaces->create(['name' => 'Org One Board'], (int) $reader->id);
        $this->access->flush();
        $taskOne = $this->tasks->create((int) $spaceOne->id, ['title' => 'Org one task'], (int) $reader->id);

        $orgTwo = (new TenantProvisioner())->workspace('Org Two', ownerId: (int) $reader->id);

        TenantContext::apply([TestCase::TENANT, $orgTwo], $orgTwo);
        $this->access->flush();
        $spaceTwo = $this->spaces->create(['name' => 'Org Two Board'], (int) $reader->id);
        $taskTwo = $this->tasks->create((int) $spaceTwo->id, ['title' => 'Org two task'], (int) $reader->id);
        $this->access->flush();

        $response = $this->sync($reader, null, [SetApiTenantContext::HEADER => (string) TestCase::TENANT]);

        $response->assertOk();
        $taskIds = array_column($response->json('tasks'), 'id');

        $this->assertNotContains((int) $taskTwo->id, $taskIds, "the second workspace's task must not leak in");
        // And present, so the assertion above cannot pass merely because
        // everything came back empty.
        $this->assertContains((int) $taskOne->id, $taskIds);
    }

    public function test_a_cursor_from_one_workspace_resets_when_presented_to_another(): void
    {
        $reader = $this->admin('reader');
        $this->access->flush();

        $spaceOne = $this->spaces->create(['name' => 'Org One Board'], (int) $reader->id);
        $this->access->flush();
        // A section too — not load-bearing for decoding any more (see
        // readerWithPopulatedSpace()'s docblock: that was defect A, now
        // fixed), kept so cursorA below carries a real task mark, which is
        // closer to what a genuine client cursor looks like.
        $this->spaces->createSection($spaceOne, 'To do', (int) $reader->id);
        $this->tasks->create((int) $spaceOne->id, ['title' => 'Org one task'], (int) $reader->id);

        $first = $this->sync($reader, null, [SetApiTenantContext::HEADER => (string) TestCase::TENANT]);
        $first->assertOk();
        $cursorA = (string) $first->json('cursor');

        $orgTwo = (new TenantProvisioner())->workspace('Org Two', ownerId: (int) $reader->id);

        TenantContext::apply([TestCase::TENANT, $orgTwo], $orgTwo);
        $this->access->flush();
        $spaceTwo = $this->spaces->create(['name' => 'Org Two Board'], (int) $reader->id);
        $taskTwo = $this->tasks->create((int) $spaceTwo->id, ['title' => 'Org two task'], (int) $reader->id);
        $this->access->flush();

        $second = $this->sync($reader, $cursorA, [SetApiTenantContext::HEADER => (string) $orgTwo]);

        $second->assertOk();
        $this->assertTrue(
            $second->json('reset'),
            "org A's cursor names a different tenant than app.tenant_id now, so SyncCursor::decode() must refuse it"
        );
        $this->assertSame([(int) $taskTwo->id], array_column($second->json('tasks'), 'id'));
    }

    // -------------------------------------------------------- cursor advance

    /**
     * ⚠️ THE LAST ROW ACTUALLY SENT, NEVER THE TABLE'S TRUE MAXIMUM — see
     * {@see \App\Services\Api\TaskSyncFeed}'s class docblock. A mark set to
     * the maximum rather than to the last row of the page actually answered
     * is how a paged feed would silently skip everything past a page it never
     * sent. Not exercised by actually filling a page — {@see TaskSyncFeed::PAGE}
     * is 500 — but by pinning that the mark IS the last row, which paging
     * depends on.
     *
     * Also pins the ORDINARY (non-colliding) shape of a task mark: 'First'
     * and 'Second, and last' are created five minutes apart, so they do NOT
     * share a timestamp, and the ids list carries exactly one id — the same
     * single-id case defect B's fix must not complicate when there is no
     * collision to guard against.
     */
    public function test_the_cursors_task_mark_is_the_updated_at_and_id_of_the_last_task_sent(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-02-01T00:00:00Z'));

        // A section is created too — not load-bearing for decoding any more
        // (that was defect A, now fixed; see readerWithPopulatedSpace()'s
        // docblock), kept only for a fixture that looks like a real space.
        ['reader' => $reader, 'space' => $space] = $this->readerWithSpace();
        $this->spaces->createSection($space, 'To do', (int) $reader->id);
        $this->tasks->create((int) $space->id, ['title' => 'First'], (int) $reader->id);

        Carbon::setTestNow(Carbon::parse('2026-02-01T00:05:00Z'));
        $last = $this->tasks->create((int) $space->id, ['title' => 'Second, and last'], (int) $reader->id);

        $response = $this->sync($reader);
        $response->assertOk();

        $cursor = SyncCursor::decode($response->json('cursor'), TestCase::TENANT, 90);
        $this->assertNotNull($cursor);

        $stored = Task::find($last->id);
        $this->assertNotNull($stored);

        $this->assertSame(
            [$stored->updated_at->toIso8601String(), [(int) $stored->id]],
            $cursor->markFor('task')
        );
    }

    // ------------------------------------------------------------ retention

    public function test_a_retention_window_excludes_old_completed_tasks_but_keeps_open_tasks_and_links_consistent(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-05-01T12:00:00Z'));

        ['reader' => $reader, 'space' => $space] = $this->readerWithSpace();
        $label = $this->spaces->createLabel($space, 'History', null, (int) $reader->id);
        $old = $this->tasks->create((int) $space->id, ['title' => 'Old completed'], (int) $reader->id);
        $this->tasks->setLabels($old, [(int) $label->id], (int) $reader->id);
        $this->tasks->complete($old, (int) $reader->id);
        $oldComment = app(TaskCommentService::class)->create($old, 'Old task history', (int) $reader->id);

        Carbon::setTestNow(Carbon::parse('2026-09-19T12:00:00Z'));

        $open = $this->tasks->create((int) $space->id, ['title' => 'Open task'], (int) $reader->id);
        $recent = $this->tasks->create((int) $space->id, ['title' => 'Recent completed'], (int) $reader->id);
        $this->tasks->setLabels($recent, [(int) $label->id], (int) $reader->id);
        $this->tasks->complete($recent, (int) $reader->id);

        $legacy = $this->sync($reader);
        $legacy->assertOk();
        $this->assertContains((int) $old->id, array_column($legacy->json('tasks'), 'id'));

        $response = $this->sync($reader, null, [], [
            'retain_completed_since' => '2026-06-21',
            'calendar_from' => '2025-09-19',
            'calendar_to' => '2027-09-19',
        ]);

        $response->assertOk();

        $taskIds = array_column($response->json('tasks'), 'id');
        $this->assertNotContains((int) $old->id, $taskIds);
        $this->assertContains((int) $open->id, $taskIds);
        $this->assertContains((int) $recent->id, $taskIds);

        $returnedTaskIds = array_flip($taskIds);
        foreach ($response->json('links') as $link) {
            $this->assertArrayHasKey((int) $link['task_id'], $returnedTaskIds, 'links may not name retained-away tasks');
        }
        foreach ($response->json('label_links') as $labelLink) {
            $this->assertArrayHasKey((int) $labelLink['task_id'], $returnedTaskIds, 'label links may not name retained-away tasks');
        }
        $this->assertNotContains(
            (int) $oldComment->id,
            array_column($response->json('comments'), 'id'),
            'task history may not survive after its completed task is retained away'
        );
    }

    public function test_a_retention_window_rejects_invalid_or_inverted_dates(): void
    {
        ['reader' => $reader] = $this->readerWithSpace();

        $this->sync($reader, null, [], ['retain_completed_since' => 'not-a-date'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('retain_completed_since');

        $this->sync($reader, null, [], [
            'calendar_from' => '2026-09-20',
            'calendar_to' => '2026-09-19',
        ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('calendar_to');
    }

    public function test_a_cursor_older_than_the_retention_window_forces_a_reset(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-06-01T00:00:00Z'));

        // Populated so cursor decoding here exercises a real 'task' mark too,
        // not just 'space' — see readerWithPopulatedSpace()'s docblock.
        ['reader' => $reader] = $this->readerWithPopulatedSpace();

        $first = $this->sync($reader);
        $first->assertOk();

        Carbon::setTestNow(Carbon::parse('2026-06-01T00:00:00Z')->addDays(100));

        $second = $this->sync($reader, (string) $first->json('cursor'));

        $second->assertOk();
        $this->assertTrue(
            $second->json('reset'),
            'a cursor issued 100 days ago must be refused under the default 90-day retention'
        );
    }

    /**
     * ⚠️ THE MULTI-HOMED TEST ABOVE IS A FIRST SYNC; THIS IS THE SECOND, AND
     * IT USED TO COME BACK EMPTY. A task in a board the reader cannot see,
     * linked onto one they can AFTER their cursor was issued: the `links` row
     * is a whole set and arrived, the task never did — `link()` writes
     * `space_links` and nothing on the task, so `tasks.updated_at` sat below
     * the mark for ever and the phone held a link pointing at a row it was
     * never given. Its thread stayed behind for the same reason.
     *
     * `2026_09_05_150000_a_task_linked_to_a_board_arrives_there` stamps the
     * task and its comments on the insert. The reader holds a task mark and a
     * comment mark of their own first, or the feed would send everything and
     * the test would prove nothing; the linked rows are aged a day below them.
     */
    public function test_a_task_linked_onto_a_visible_board_after_the_cursor_arrives_with_its_thread(): void
    {
        $owner = $this->admin('owner');
        $this->access->flush();

        $homeSpace = $this->spaces->create(['name' => 'Private Home'], (int) $owner->id);
        $sharedSpace = $this->spaces->create(['name' => 'Shared Board'], (int) $owner->id);
        $this->access->flush();

        $task = $this->tasks->create((int) $homeSpace->id, ['title' => 'Cross-space task'], (int) $owner->id);
        $said = app(\App\Services\TaskCommentService::class)->create($task, 'Said before the link.', (int) $owner->id);

        \Illuminate\Support\Facades\DB::table('tasks')->where('id', $task->id)->update(['updated_at' => now()->subDay()]);
        \Illuminate\Support\Facades\DB::table('comments')->where('id', $said->id)->update(['updated_at' => now()->subDay()]);

        $reader = $this->admin('reader');
        $this->access->flush();
        $this->spaces->addMember($sharedSpace, (int) $reader->id, SpaceMember::ROLE_VIEWER, (int) $owner->id);
        $this->access->flush();

        $seed = $this->tasks->create((int) $sharedSpace->id, ['title' => 'Reader seed task'], (int) $owner->id);
        app(\App\Services\TaskCommentService::class)->create($seed, 'Something on the shared board.', (int) $owner->id);
        $this->access->flush();

        $first = $this->sync($reader);
        $first->assertOk();
        $this->assertNotContains(
            (int) $task->id,
            array_column($first->json('tasks'), 'id'),
            'sanity: the task must not be visible before the link, or the second sync proves nothing'
        );

        app(TaskSpaceLinkService::class)->link($task, (int) $sharedSpace->id, null, (int) $owner->id);
        $this->access->flush();

        $second = $this->sync($reader, (string) $first->json('cursor'));
        $second->assertOk();

        $this->assertContains(
            (int) $task->id,
            array_column($second->json('tasks'), 'id'),
            'a task linked onto a visible board must arrive on the next sync, though nothing about it changed'
        );
        $this->assertContains(
            (int) $said->id,
            array_column($second->json('comments'), 'id'),
            'and its thread must come with it'
        );
    }

    // ------------------------------------- what My tasks needs to be asked

    /**
     * ⚠️ THE ONE FACT THE DEVICE CANNOT DERIVE. `MyTaskQuery`'s personal half
     * is "top-level, listed, on the reader's OWN board", and nothing else in
     * the payload says which board that is: a personal space is an ordinary
     * private space in every respect except `spaces.personal_user_id`
     * ({@see \App\Models\Space::isPersonal()}, "the one place that answers
     * it"). Without this the phone answered My tasks with every cached task
     * in every workspace.
     *
     * ⚠️ AND IT IS A FIELD OF THE ANSWER, NOT A COLUMN OF A SPACE ROW — see
     * {@see test_the_readers_own_board_arrives_although_no_space_row_does()}
     * for why that distinction is the whole repair.
     */
    public function test_the_answer_names_the_readers_own_personal_board(): void
    {
        $reader = $this->admin('reader');
        $this->access->flush();

        $this->spaces->create(['name' => 'Programme'], (int) $reader->id);
        $personal = $this->spaces->personalFor((int) $reader->id);
        $this->access->flush();

        $this->assertSame(
            (int) $personal->id,
            $this->sync($reader)->assertOk()->json('personal_space_id'),
            'the reader’s own personal board must be named, or My tasks cannot be asked at all'
        );
    }

    /**
     * ⚠️ THE DAY IS TEN CHARACTERS, NOT AN INSTANT: `Note` casts `date:Y-m-d`, and a bare `date` cast would
     * send an east-of-UTC device yesterday. An ordinary note carries null.
     */
    public function test_a_note_row_carries_its_journal_day_as_a_date_and_null_when_it_has_none(): void
    {
        $reader = $this->admin('reader');
        $this->access->flush();

        $personal = (int) $this->spaces->personalFor((int) $reader->id)->id;
        $this->access->flush();

        $notes = app(\App\Services\TaskNoteService::class);
        $day = $notes->create($personal, ['journal_day' => '2026-10-29'], (int) $reader->id);
        $plain = $notes->create($personal, ['title' => 'Ordinary'], (int) $reader->id);

        $rows = collect($this->sync($reader)->assertOk()->json('notes'));

        $this->assertSame('2026-10-29', $rows->firstWhere('id', (int) $day->id)['journal_day']);
        $this->assertNull($rows->firstWhere('id', (int) $plain->id)['journal_day']);
    }

    /**
     * ⚠️ THE SCENARIO IS A DEPLOY, AND IT IS THE ONE A ROW COULD NOT SURVIVE.
     * A device that has already synced holds a cursor with a mark per
     * resource; shipping this feature moved no `spaces.updated_at` and
     * {@see \App\Services\Api\SyncCursor::VERSION} is unchanged, so every
     * later answer carries `spaces: []`. A marker on the space row would have
     * reached every new install and no existing one — the phone's personal
     * half empty behind an apology, permanently. A whole-set field arrives on
     * the next pull, which is what this asserts with the reviewer's own probe.
     */
    public function test_the_readers_own_board_arrives_although_no_space_row_does(): void
    {
        $reader = $this->admin('reader');
        $this->access->flush();

        $personal = $this->spaces->personalFor((int) $reader->id);
        $this->access->flush();

        $first = $this->sync($reader)->assertOk();
        $cursor = (string) $first->json('cursor');

        // Nothing has changed since, which is exactly the state a deploy
        // leaves behind: the boards are all known and none of them was touched.
        $second = $this->sync($reader, $cursor)->assertOk();

        $this->assertSame([], $second->json('spaces'), 'sanity: the incremental answer carries no space rows');
        $this->assertSame(
            (int) $personal->id,
            $second->json('personal_space_id'),
            'a device that has already synced must still be told which board is its reader’s own'
        );
    }

    /**
     * ⚠️ A COLLEAGUE'S PERSONAL BOARD IS NEVER NAMED HERE, and this test would
     * still pass if the feed answered from `personal_user_id` alone — because
     * that board is not visible to this reader today. That is exactly the case
     * {@see \App\Models\Space::isPersonalMineTo()}'s docblock warns about: the
     * answer "that stops being safe the day that scope changes". So the field
     * is resolved against the caller AND intersected with what this answer
     * could deliver, and the assertion is the stronger one available — the
     * only board named is the reader's own.
     */
    public function test_a_colleagues_personal_board_is_never_named_as_the_readers_own(): void
    {
        $owner = $this->admin('owner');
        $this->access->flush();
        $theirs = $this->spaces->personalFor((int) $owner->id);

        $reader = $this->admin('reader');
        $this->access->flush();
        $mine = $this->spaces->personalFor((int) $reader->id);
        $this->access->flush();

        $answer = $this->sync($reader)->assertOk();

        $this->assertSame((int) $mine->id, $answer->json('personal_space_id'));
        $this->assertNotContains(
            (int) $theirs->id,
            collect($answer->json('spaces'))->pluck('id')->map(fn ($id): int => (int) $id)->all(),
            'sanity: a colleague’s personal board is not visible at all'
        );
    }

    /**
     * ⚠️ AND "NONE HERE IS YOURS" IS AN ANSWER, NOT A SILENCE. A reader with
     * no personal board in this workspace gets `null`, which the client writes
     * down as told-and-told-no; only a server from before the field says
     * nothing at all, and that is the state `view/mine.ts` draws a sentence
     * for. The two must not arrive as the same thing.
     */
    public function test_a_reader_with_no_personal_board_is_told_so(): void
    {
        ['reader' => $reader] = $this->readerWithSpace();

        $this->assertNull($this->sync($reader)->assertOk()->json('personal_space_id'));
    }

    /**
     * ⚠️ `is_home` COULD NOT ANSWER THIS. A sub-task carried onto a board with
     * its parent is `is_home = false` AND `is_listed = false`; a task LINKED
     * onto a second board in its own right is `is_home = false` and
     * `is_listed = TRUE`. A client holding only `is_home` reads the two as the
     * same row, and My tasks then lists every inherited sub-task on the
     * reader's own board as a top-level card.
     */
    public function test_a_link_row_distinguishes_an_inherited_subtask_from_a_listed_one(): void
    {
        ['reader' => $reader, 'space' => $home] = $this->readerWithSpace('Home board');
        $other = $this->spaces->create(['name' => 'Other board'], (int) $reader->id);
        $this->access->flush();

        $parent = $this->tasks->create((int) $home->id, ['title' => 'Parent'], (int) $reader->id);
        $child = $this->tasks->create(
            (int) $home->id,
            ['title' => 'Child', 'parent_task_id' => (int) $parent->id],
            (int) $reader->id
        );

        // The parent goes onto the other board without its subtree. The child
        // still gets a row there — access follows the parent — at
        // `is_listed = 0`: reachable, and not drawn as a card of its own.
        app(TaskSpaceLinkService::class)->link($parent, (int) $other->id, null, (int) $reader->id, false);
        $this->access->flush();

        $links = collect($this->sync($reader)->assertOk()->json('links'));
        $inherited = $links->firstWhere(
            fn (array $row): bool => (int) $row['task_id'] === (int) $child->id
                && (int) $row['space_id'] === (int) $other->id
        );
        $onItsHome = $links->firstWhere(
            fn (array $row): bool => (int) $row['task_id'] === (int) $child->id
                && (int) $row['space_id'] === (int) $home->id
        );

        $this->assertNotNull($inherited, 'sanity: the inherited link must exist or this test asserts nothing');
        $this->assertFalse($inherited['is_listed'], 'an inherited sub-task is carried, not listed');
        $this->assertFalse($inherited['is_home'], 'and it is not home there either — which is why is_home cannot answer this');
        $this->assertTrue($onItsHome['is_listed'], 'on its own board a sub-task is listed; the row under its parent is what draws it');
    }

    public function test_blocks_ride_default_workspace_answer_only_and_are_filtered_by_retention(): void
    {
        ['reader' => $reader, 'space' => $space] = $this->readerWithSpace('Calendar Space');

        DB::table('time_blocks')->insert([
            [
                'user_id' => (int) $reader->id,
                'title' => 'Morning pages',
                'block_date' => '2026-09-15',
                'start_time' => '09:00:00',
                'duration_minutes' => 30,
                'client_token' => 'tb-sep',
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'user_id' => (int) $reader->id,
                'title' => 'October review',
                'block_date' => '2026-10-15',
                'start_time' => '14:00:00',
                'duration_minutes' => 60,
                'client_token' => 'tb-oct',
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        $first = $this->sync($reader);
        $first->assertOk();
        $this->assertArrayHasKey('blocks', $first->json());
        $blocks = $first->json('blocks');
        $this->assertCount(2, $blocks);
        $this->assertSame('Morning pages', $blocks[0]['title']);
        $this->assertSame('09:00', $blocks[0]['start_time']);
        $this->assertSame(30, $blocks[0]['duration_minutes']);

        // Now with a retention window covering only September
        $filtered = $this->sync($reader, null, [], [
            'calendar_from' => '2026-09-01',
            'calendar_to' => '2026-09-30',
        ]);
        $filtered->assertOk();
        $this->assertArrayHasKey('blocks', $filtered->json());
        $filteredBlocks = $filtered->json('blocks');
        $this->assertCount(1, $filteredBlocks);
        $this->assertSame('Morning pages', $filteredBlocks[0]['title']);
    }

    public function test_a_block_whose_task_is_in_the_bin_is_not_sent(): void
    {
        ['reader' => $reader, 'space' => $space] = $this->readerWithSpace('Blocks and bins');
        $kept = $this->tasks->create((int) $space->id, ['title' => 'Kept'], (int) $reader->id);
        $binned = $this->tasks->create((int) $space->id, ['title' => 'Binned'], (int) $reader->id);
        foreach ([['kept', $kept->id], ['binned', $binned->id], ['bare', null]] as [$token, $taskId]) {
            DB::table('time_blocks')->insert([
                'user_id' => (int) $reader->id, 'task_id' => $taskId, 'title' => $taskId === null ? 'Bare' : null,
                'block_date' => now()->format('Y-m-d'), 'start_time' => '09:00:00', 'duration_minutes' => 30,
                'client_token' => 'tb-' . $token, 'created_at' => now(), 'updated_at' => now(),
            ]);
        }
        $binned->delete();

        $response = $this->sync($reader);

        $response->assertOk();
        $this->assertEqualsCanonicalizing([(int) $kept->id, null], array_column($response->json('blocks'), 'task_id'));
    }

    public function test_non_default_workspace_omits_blocks_key_entirely(): void
    {
        $provisioner = new \App\Services\TenantProvisioner();
        $reader = $this->admin('multi-org-reader');
        $alpha = $provisioner->workspace('Org Alpha', ownerId: (int) $reader->id);
        $beta = $provisioner->workspace('Org Beta', ownerId: (int) $reader->id);

        DB::table('time_blocks')->insert([
            'user_id' => (int) $reader->id,
            'title' => 'Personal block',
            'block_date' => '2026-09-15',
            'start_time' => '10:00:00',
            'duration_minutes' => 45,
            'client_token' => 'tb-multi',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        \App\Support\Tenancy\DefaultWorkspace::set((int) $reader->id, $alpha);

        // Default workspace is alpha (chosen explicitly)
        $defaultResp = $this->sync($reader, null, ['X-Tenant-Id' => (string) $alpha]);
        $defaultResp->assertOk();
        $this->assertArrayHasKey('blocks', $defaultResp->json());

        // Non-default workspace omits blocks key entirely
        $otherResp = $this->sync($reader, null, ['X-Tenant-Id' => (string) $beta]);
        $otherResp->assertOk();
        $this->assertArrayNotHasKey('blocks', $otherResp->json());
    }

    /**
     * `home_cards` rides the same rule `blocks` does — batch 2 of
     * dev-docs/2026-09-22-desktop-home-layout.md: present in the default
     * workspace's answer, absent everywhere else, `-` marks on the hidden
     * entries, a space card's own `spaceN` name among them.
     */
    public function test_home_cards_carries_the_stored_arrangement_with_its_marks(): void
    {
        ['reader' => $reader, 'space' => $space] = $this->readerWithSpace('Gala');

        DB::table('home_preferences')->insert([
            'user_id' => (int) $reader->id,
            'cards' => 'blocked,-mentions,assigned|notes,files',
            'updated_at' => now(),
        ]);
        DB::table('home_space_cards')->insert([
            'user_id' => (int) $reader->id,
            'space_id' => (int) $space->id,
            'slot' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $response = $this->sync($reader);

        $response->assertOk();
        $this->assertArrayHasKey('home_cards', $response->json());

        $home = $response->json('home_cards');
        $this->assertArrayHasKey('stacks', $home);
        $this->assertArrayHasKey('stock', $home);

        $names = array_merge(...$home['stacks']);
        $this->assertContains('blocked', $names);
        $this->assertContains('-mentions', $names);
        $this->assertContains('assigned', $names);
        $this->assertContains('space1', $names, 'the live space card was not named');

        // The stock answer is what "Reset layout" restores to: the default
        // layout, no hidden marks, the space card folded in.
        $stockNames = array_merge(...$home['stock']);
        $this->assertContains('space1', $stockNames);
        $this->assertNotContains('-mentions', $stockNames);
        // ...and the day sheet leaves three cards off a page nobody has arranged.
        foreach (['-badges', '-notes', '-files'] as $off) {
            $this->assertContains($off, $stockNames);
        }
    }

    /**
     * Absent for a second membership, exactly like `blocks` — a person-scoped
     * table with no `tenant_id`, so sending it in every answer would attach
     * one reader's front page to every workspace they belong to.
     */
    public function test_home_cards_is_absent_outside_the_default_workspace(): void
    {
        $provisioner = new \App\Services\TenantProvisioner();
        $reader = $this->admin('multi-org-home-reader');
        $alpha = $provisioner->workspace('Org Alpha Home', ownerId: (int) $reader->id);
        $beta = $provisioner->workspace('Org Beta Home', ownerId: (int) $reader->id);

        \App\Support\Tenancy\DefaultWorkspace::set((int) $reader->id, $alpha);

        $defaultResp = $this->sync($reader, null, ['X-Tenant-Id' => (string) $alpha]);
        $defaultResp->assertOk();
        $this->assertArrayHasKey('home_cards', $defaultResp->json());

        $otherResp = $this->sync($reader, null, ['X-Tenant-Id' => (string) $beta]);
        $otherResp->assertOk();
        $this->assertArrayNotHasKey('home_cards', $otherResp->json());
    }

    /**
     * ⚠️ THE SAME CURSOR, BECAUSE THE TABLE CARRIES NO MARK A CURSOR COULD
     * WALK. A web POST to `/preferences/home` shows up on the very next pull
     * with no reset and no cursor bump — the same guarantee `pins` and
     * `blocks` already give.
     */
    public function test_a_web_arrangement_shows_on_the_next_pull_with_the_same_cursor(): void
    {
        ['reader' => $reader] = $this->readerWithSpace('Gala Web');

        $first = $this->sync($reader);
        $first->assertOk();
        $cursor = $first->json('cursor');
        $names = array_merge(...$first->json('home_cards.stacks'));
        $this->assertNotContains('-blocked', $names, 'the fixture must start with nothing hidden');

        // The web's own session route, not the API — see HomeController::arrange().
        $this->actingAs($reader)
            ->postJson('/preferences/home', [
                'stacks' => [['today_plan'], ['-blocked', 'assigned', 'mentions'], ['notes', 'files'], []],
            ])
            ->assertOk();

        // ⚠️ FORGET THE GUARDS BEFORE THE NEXT SANCTUM CALL, the same fix
        // `CallsTheApi::sync()` carries and this file's own class docblock
        // warns about: `actingAs()` resolves the session ('web') guard, and
        // Sanctum caches ITS OWN resolved user on the guard for the rest of
        // the test unless this runs first.
        $this->app['auth']->forgetGuards();

        $second = $this->sync($reader, $cursor);
        $second->assertOk();
        // ⚠️ THE MARKS, NOT THE WHOLE CURSOR. `i` is when the cursor was
        // issued and ticks whenever the two pulls straddle a second — the
        // full-suite run failed here on exactly that. `m` is what a table
        // moves, and it is the claim.
        // The activity walk's own marks start on the first incremental pull (D2); not this table's.
        $marks = static fn (string $c): mixed => array_diff_key(json_decode(base64_decode(strtr($c, '-_', '+/')), true)['m'] ?? [], ['activity' => 0, 'activity_scope' => 0, 'activity_people' => 0, 'my_reminders' => 0, 'habit_notes' => 0]);
        $this->assertSame($marks($cursor), $marks($second->json('cursor')), 'a person-scoped table moves no cursor mark');
        $this->assertActivityMarksHold($reader, (string) $second->json('cursor'));

        $names = array_merge(...$second->json('home_cards.stacks'));
        $this->assertContains('-blocked', $names, 'the web write never reached the next pull');
    }

    /**
     * The narrowing above leaves the activity marks out, because the first
     * incremental pull starts them; from the second on, a quiet pull moves
     * them no more than any other mark.
     */
    private function assertActivityMarksHold(User $reader, string $cursor): void
    {
        $this->app['auth']->forgetGuards();
        $third = $this->sync($reader, $cursor);
        $third->assertOk();

        $activity = static fn (string $c): array => array_intersect_key(
            json_decode(base64_decode(strtr($c, '-_', '+/')), true)['m'] ?? [],
            ['activity' => 0, 'activity_scope' => 0, 'activity_people' => 0, 'my_reminders' => 0, 'habit_notes' => 0]
        );
        $this->assertNotSame([], $activity($cursor), 'the second pull started no activity marks');
        $this->assertSame($activity($cursor), $activity((string) $third->json('cursor')), 'a quiet pull moved an activity mark');
    }

    /**
     * `focus_preferences` rides the same rule `home_cards` does — see
     * TaskSyncFeed::since() and dev-docs/2026-09-23-mobile-focus.md D7.
     * Present, whole-value, in the default workspace's answer only; a save
     * moves no cursor and the defaults follow config('tasks.focus.*').
     */
    public function test_focus_preferences_carries_the_stored_row_in_the_default_workspace_only(): void
    {
        $provisioner = new \App\Services\TenantProvisioner();
        $reader = $this->admin('multi-org-focus-reader');
        $alpha = $provisioner->workspace('Org Alpha Focus', ownerId: (int) $reader->id);
        $beta = $provisioner->workspace('Org Beta Focus', ownerId: (int) $reader->id);

        \App\Support\Tenancy\DefaultWorkspace::set((int) $reader->id, $alpha);

        $defaultResp = $this->sync($reader, null, ['X-Tenant-Id' => (string) $alpha]);
        $defaultResp->assertOk();
        $this->assertArrayHasKey('focus_preferences', $defaultResp->json());

        $otherResp = $this->sync($reader, null, ['X-Tenant-Id' => (string) $beta]);
        $otherResp->assertOk();
        $this->assertArrayNotHasKey('focus_preferences', $otherResp->json());
    }

    /**
     * `chosen` is false before any save, and the defaults follow
     * `config('tasks.focus.*')` (D7, D8) rather than being hard-coded here.
     */
    public function test_focus_preferences_is_unchosen_with_config_defaults_before_any_save(): void
    {
        ['reader' => $reader] = $this->readerWithSpace('Focus Defaults');

        $response = $this->sync($reader);
        $response->assertOk();

        $prefs = $response->json('focus_preferences');
        $this->assertFalse($prefs['chosen']);
        $this->assertFalse($prefs['log_time']);
        $this->assertSame((int) config('tasks.focus.minutes'), $prefs['focus_minutes']);
        $this->assertSame((int) config('tasks.focus.break_minutes'), $prefs['break_minutes']);
        $this->assertSame((int) config('tasks.focus.minutes'), $prefs['default_focus_minutes']);
        $this->assertSame((int) config('tasks.focus.break_minutes'), $prefs['default_break_minutes']);
    }

    /**
     * After a save, `chosen` is true, the stored values ride the field, and
     * the defaults stay put (D8 keeps default and chosen apart). No cursor
     * bump — the same guarantee `home_cards` and `pins` give (D7).
     */
    public function test_focus_preferences_is_chosen_and_stores_the_saved_values_with_no_cursor_bump(): void
    {
        ['reader' => $reader] = $this->readerWithSpace('Focus Saved');

        $first = $this->sync($reader);
        $first->assertOk();
        $cursor = $first->json('cursor');

        app(\App\Services\FocusTimerPreferences::class)->remember((int) $reader->id, 45, 10, true);

        $second = $this->sync($reader, $cursor);
        $second->assertOk();

        // The activity walk's own marks start on the first incremental pull (D2); not this table's.
        $marks = static fn (string $c): mixed => array_diff_key(json_decode(base64_decode(strtr($c, '-_', '+/')), true)['m'] ?? [], ['activity' => 0, 'activity_scope' => 0, 'activity_people' => 0, 'my_reminders' => 0, 'habit_notes' => 0]);
        $this->assertSame($marks($cursor), $marks($second->json('cursor')), 'a person-scoped table moves no cursor mark');
        $this->assertActivityMarksHold($reader, (string) $second->json('cursor'));

        $prefs = $second->json('focus_preferences');
        $this->assertTrue($prefs['chosen']);
        $this->assertTrue($prefs['log_time']);
        $this->assertSame(45, $prefs['focus_minutes']);
        $this->assertSame(10, $prefs['break_minutes']);
        $this->assertSame((int) config('tasks.focus.minutes'), $prefs['default_focus_minutes']);
        $this->assertSame((int) config('tasks.focus.break_minutes'), $prefs['default_break_minutes']);
    }

    /**
     * ⚠️ A READ THAT FAILED IS NOT "NEVER CHOSEN". {@see \App\Services\FocusTimerPreferences::forAdmin()}
     * would answer the defaults, and the phone would store them — `log_time`
     * off included — over the reader's real choice. The feed omits the key
     * instead, which the phone reads as "leave the stored row alone".
     */
    public function test_focus_preferences_is_omitted_when_the_stored_read_fails(): void
    {
        ['reader' => $reader] = $this->readerWithSpace('Focus Unreadable');
        $this->dropTableForTest('focus_preferences');

        $response = $this->sync($reader);

        $response->assertOk();
        $this->assertArrayNotHasKey('focus_preferences', $response->json());
    }

    // ----------------------------------------------- reactions and roles

    /**
     * Acceptance (a): a reaction by B re-sends the comment to A's cursor
     * with B's row.
     */
    public function test_a_reaction_by_another_reader_resends_the_comment_with_their_row(): void
    {
        ['reader' => $owner, 'space' => $space] = $this->readerWithSpace();
        $reactor = $this->admin('b');
        $this->access->flush();
        $this->spaces->addMember($space, (int) $reactor->id, SpaceMember::ROLE_COMMENTER, (int) $owner->id);
        $this->access->flush();

        $task = $this->tasks->create((int) $space->id, ['title' => 'Seed'], (int) $owner->id);
        $comment = app(TaskCommentService::class)->create($task, 'Hello', (int) $owner->id);

        // ⚠️ PINNED TO A FIXED PAST SECOND, NOT THE REAL WALL CLOCK. The
        // `comments_touched` trigger stamps `updated_at` with the DATABASE's
        // `now()`, which `Carbon::setTestNow()` cannot move — so without
        // this, create-then-react in the same test can land in the same
        // real second, and the tuple mark `(updated_at, id NOT IN ids)`
        // then excludes the very row that changed, the collision
        // `test_an_edit_to_the_lower_id_task_at_the_marks_second_beats_the_old_tuples_id_tiebreak`
        // pins for tasks. An explicit value passes the trigger through
        // (`IS NOT DISTINCT FROM` in `piju_comment_touched()`), guaranteeing
        // the reaction's own `now()` lands in a LATER second regardless of
        // how fast the test runs.
        DB::table('comments')->where('id', $comment->id)->update(['updated_at' => '2000-01-01 00:00:00+00']);

        $first = $this->sync($owner);
        $first->assertOk();

        app(TaskCommentService::class)->react($comment, (int) $reactor->id, '👍');

        $second = $this->sync($owner, (string) $first->json('cursor'));
        $second->assertOk();

        $row = $second->json('comments')[0];
        $this->assertSame((int) $comment->id, $row['id']);
        $this->assertSame(
            [['user_id' => (int) $reactor->id, 'emoji' => '👍']],
            $row['reactions']
        );
    }

    /** Acceptance (b): withdrawing a reaction re-sends the comment without it. */
    public function test_withdrawing_a_reaction_resends_the_comment_without_it(): void
    {
        ['reader' => $owner, 'space' => $space] = $this->readerWithSpace();
        $task = $this->tasks->create((int) $space->id, ['title' => 'Seed'], (int) $owner->id);
        $comment = app(TaskCommentService::class)->create($task, 'Hello', (int) $owner->id);

        app(TaskCommentService::class)->react($comment, (int) $owner->id, '👍');

        // Pinned to a fixed past second for the same reason the acceptance
        // (a) test above pins it: the trigger stamps `updated_at` with the
        // DATABASE's real `now()`, which `Carbon::setTestNow()` cannot move,
        // so without this the withdrawal below can land in the same real
        // second as the reaction and the tuple mark drops it.
        DB::table('comments')->where('id', $comment->id)->update(['updated_at' => '2000-01-01 00:00:00+00']);

        $first = $this->sync($owner);
        $first->assertOk();
        $this->assertNotEmpty($first->json('comments')[0]['reactions'], 'fixture must start reacted');

        app(TaskCommentService::class)->react($comment, (int) $owner->id, '👍');

        $second = $this->sync($owner, (string) $first->json('cursor'));
        $second->assertOk();

        $row = $second->json('comments')[0];
        $this->assertSame((int) $comment->id, $row['id']);
        $this->assertSame([], $row['reactions']);
    }

    /**
     * A second reaction landing in the SAME whole second as the first, after a
     * pull already sent that second, still arrives: the mark never parks on a
     * second the database has not closed yet.
     */
    public function test_a_second_reaction_in_the_same_second_still_arrives(): void
    {
        ['reader' => $owner, 'space' => $space] = $this->readerWithSpace();
        $task = $this->tasks->create((int) $space->id, ['title' => 'Seed'], (int) $owner->id);
        $comments = app(TaskCommentService::class);
        $comment = $comments->create($task, 'Hello', (int) $owner->id);

        // ⚠️ THE DATABASE CLOCK CANNOT BE FROZEN, SO THE SECOND IS. Stamped a
        // second that has not closed yet on the database's own clock — what a
        // trigger's `now()` is when the pull lands inside it — and stamped
        // back to it after the second reaction, which is "the same second".
        $open = DB::selectOne("select (now() + interval '1 hour')::timestamptz(0) as s")->s;
        $comments->react($comment, (int) $owner->id, '👍');
        DB::table('comments')->where('id', $comment->id)->update(['updated_at' => $open]);

        $first = $this->sync($owner);
        $first->assertOk();
        $this->assertCount(1, $first->json('comments')[0]['reactions']);

        $comments->react($comment, (int) $owner->id, '🎉');
        DB::table('comments')->where('id', $comment->id)->update(['updated_at' => $open]);

        $second = $this->sync($owner, (string) $first->json('cursor'));
        $second->assertOk();

        $row = collect($second->json('comments'))->firstWhere('id', (int) $comment->id);
        $this->assertNotNull($row, 'the second reaction in the same second was dropped by the mark');
        $this->assertCount(2, $row['reactions']);
    }

    /** Acceptance (c): a reaction on a task outside retainedTaskIds() is never sent. */
    public function test_a_reaction_on_a_retained_away_task_is_never_sent(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-05-01T12:00:00Z'));

        ['reader' => $reader, 'space' => $space] = $this->readerWithSpace();
        $old = $this->tasks->create((int) $space->id, ['title' => 'Old completed'], (int) $reader->id);
        $comment = app(TaskCommentService::class)->create($old, 'History', (int) $reader->id);
        $this->tasks->complete($old, (int) $reader->id);

        Carbon::setTestNow(Carbon::parse('2026-09-19T12:00:00Z'));
        $this->tasks->create((int) $space->id, ['title' => 'Open task'], (int) $reader->id);

        app(TaskCommentService::class)->react($comment, (int) $reader->id, '👍');

        $response = $this->sync($reader, null, [], ['retain_completed_since' => '2026-06-21']);

        $response->assertOk();
        $this->assertNotContains(
            (int) $comment->id,
            array_column($response->json('comments'), 'id'),
            'a reaction must not resurrect a comment whose task fell outside retention'
        );
    }

    /** Acceptance (d): space_roles changes when a grant changes and no space row moved. */
    public function test_space_roles_changes_when_a_grant_changes_alone(): void
    {
        ['reader' => $owner, 'space' => $space] = $this->readerWithSpace();
        $reader = $this->admin('reader2');
        $this->access->flush();
        $this->spaces->addMember($space, (int) $reader->id, SpaceMember::ROLE_VIEWER, (int) $owner->id);
        $this->access->flush();

        $first = $this->sync($reader);
        $first->assertOk();
        $before = array_column($first->json('space_roles'), 'role', 'space_id');
        $this->assertSame('viewer', $before[(int) $space->id]);

        $this->spaces->addMember($space, (int) $reader->id, SpaceMember::ROLE_EDITOR, (int) $owner->id);
        $this->access->flush();

        $second = $this->sync($reader, (string) $first->json('cursor'));
        $second->assertOk();
        $after = array_column($second->json('space_roles'), 'role', 'space_id');
        $this->assertSame(
            'editor',
            $after[(int) $space->id],
            'space_roles is a whole-set field: it must carry the new grant even though the same cursor is reused'
        );
    }

    /** Acceptance (e): a viewer-only space reads 'viewer'. */
    public function test_space_roles_reads_viewer_for_a_viewer_only_space(): void
    {
        ['reader' => $owner, 'space' => $space] = $this->readerWithSpace();
        $viewer = $this->admin('viewer');
        $this->access->flush();
        $this->spaces->addMember($space, (int) $viewer->id, SpaceMember::ROLE_VIEWER, (int) $owner->id);
        $this->access->flush();

        $response = $this->sync($viewer);
        $response->assertOk();

        $roles = array_column($response->json('space_roles'), 'role', 'space_id');
        $this->assertSame('viewer', $roles[(int) $space->id]);
    }

    /** Acceptance (f): no space_roles row from another tenant appears. */
    public function test_space_roles_never_names_another_tenants_space(): void
    {
        $reader = $this->admin('reader');
        $this->access->flush();

        $spaceOne = $this->spaces->create(['name' => 'Org One Board'], (int) $reader->id);
        $this->access->flush();

        $orgTwo = (new TenantProvisioner())->workspace('Org Two', ownerId: (int) $reader->id);
        TenantContext::apply([TestCase::TENANT, $orgTwo], $orgTwo);
        $this->access->flush();
        $spaceTwo = $this->spaces->create(['name' => 'Org Two Board'], (int) $reader->id);
        $this->access->flush();

        $response = $this->sync($reader, null, [SetApiTenantContext::HEADER => (string) TestCase::TENANT]);
        $response->assertOk();

        $spaceIds = array_column($response->json('space_roles'), 'space_id');
        $this->assertContains((int) $spaceOne->id, $spaceIds);
        $this->assertNotContains((int) $spaceTwo->id, $spaceIds, "the second workspace's role must not leak in");
    }

    /**
     * S1's query-count assertion for `rolesIn()`: it must cost the SAME
     * number of `space_members`/`space_teams` queries whichever way the
     * fixture's board count goes, not one `roleIn()` pair per visible board.
     *
     * ⚠️ NOT A BARE `assertCount()` AGAINST A MAGIC NUMBER. `visibleSpaceIds()`
     * (called once already, before `rolesIn()` runs, to compute `$visible`)
     * also queries `space_members` and `space_teams` — so the true floor
     * this test protects is "flat as board count grows", which a fixed
     * constant would not distinguish from "two per board, memoised oddly".
     * Counting queries for a 1-board and a 5-board reader and asserting they
     * are equal is what actually pins `rolesIn()` batching rather than
     * looping.
     */
    public function test_space_roles_query_count_does_not_grow_with_visible_spaces(): void
    {
        $countRoleQueries = function (User $reader): int {
            // ⚠️ A FRESH GUARD FOR EACH READER. Two bearer-token requests to
            // the same Sanctum guard within one test otherwise answer both
            // as the FIRST reader — the guard resolves its user once and
            // keeps it, the same class of harness-only caching this file's
            // own resetSyncRouteControllerCache() docblock describes for the
            // controller. Measured directly: without this, the second call
            // below still resolves Auth::id() to the first reader.
            $this->app['auth']->forgetGuards();

            // flushQueryLog(), NOT JUST enable/disable — the log otherwise
            // keeps every query since the FIRST enableQueryLog() in this
            // test, so the second reader's "count" silently includes the
            // first reader's queries too.
            DB::flushQueryLog();
            DB::enableQueryLog();
            $response = $this->sync($reader);
            $queries = DB::getQueryLog();
            DB::disableQueryLog();

            $response->assertOk();

            return count(array_filter(
                $queries,
                static fn (array $q): bool => str_contains($q['query'], 'space_members')
                    || str_contains($q['query'], 'space_teams')
            ));
        };

        $one = $this->admin('one');
        $this->access->flush();
        $this->spaces->create(['name' => 'Only board'], (int) $one->id);
        $this->access->flush();

        $many = $this->admin('many');
        $this->access->flush();
        for ($i = 0; $i < 5; $i++) {
            $this->spaces->create(['name' => 'Board ' . $i], (int) $many->id);
            $this->access->flush();
        }

        $this->assertSame(
            $countRoleQueries($one),
            $countRoleQueries($many),
            'rolesIn() must batch its role lookup in whereIn queries, not run one pair per visible space'
        );
    }

    /**
     * D11: `saved_views` is the whole set a reader may apply — their own
     * rows and the shared ones, on boards they can see — never a colleague's
     * private view. A My tasks view (`scope` set) rides along with its scope.
     */
    public function test_saved_views_carries_own_and_shared_views_but_never_a_colleagues_private_one(): void
    {
        $owner = $this->admin('owner');
        $this->access->flush();
        $space = $this->spaces->create(['name' => 'Ops'], (int) $owner->id);
        $reader = $this->admin('reader');
        $this->access->flush();
        $this->spaces->addMember($space, (int) $reader->id, SpaceMember::ROLE_VIEWER, (int) $owner->id);
        $own = $this->spaces->create(['name' => 'Mine'], (int) $reader->id);
        $this->access->flush();

        $views = app(\App\Services\TaskSavedViewService::class);
        $mineView = $views->create((int) $space->id, (int) $reader->id, 'Urgent first', 'list', ['sort' => 'priority', 'group' => 'label']);
        $views->create((int) $space->id, (int) $owner->id, 'Owner only', 'list', ['priority' => 'high']);
        $personal = $this->spaces->personalFor((int) $reader->id);
        $this->access->flush();
        $scoped = $views->create((int) $personal->id, (int) $reader->id, 'My overdue', 'list', ['due' => 'overdue'], false, 'all');
        // A My tasks view on a board that is not the personal one — not on the web's picker.
        $views->create((int) $own->id, (int) $reader->id, 'Stray', 'list', ['due' => 'week'], false, 'all');
        $shared = new \App\Models\SavedView([
            'space_id' => (int) $space->id, 'user_id' => null, 'created_by' => (int) $owner->id,
            'visibility' => \App\Models\SavedView::SHARED, 'name' => 'Team week', 'view' => 'board',
            'scope' => null, 'state' => 'due=week', 'is_default' => true,
        ]);
        $shared->save();

        $rows = collect($this->sync($reader)->assertOk()->json('saved_views'))->keyBy('id');

        $this->assertEqualsCanonicalizing([(int) $mineView->id, (int) $scoped->id, (int) $shared->id], $rows->keys()->all());
        $this->assertSame([
            'id' => (int) $mineView->id, 'space_id' => (int) $space->id, 'name' => 'Urgent first', 'view' => 'list',
            'scope' => null, 'state' => 'group=label&sort=priority', 'is_default' => false, 'shared' => false,
        ], $rows[(int) $mineView->id]);
        $this->assertSame('all', $rows[(int) $scoped->id]['scope']);
        $this->assertTrue($rows[(int) $shared->id]['shared']);
        $this->assertTrue($rows[(int) $shared->id]['is_default']);
    }

    /**
     * dev-docs/2026-09-24-mine-views-menu.md Phase 1: `mode` rides only when
     * the row actually has one — absent, never `null`, off calendar — so the
     * byte budget (see below) is untouched for every `list`/`board`/`timeline`
     * row exactly as it was before this column existed.
     */
    public function test_saved_views_mode_rides_only_when_the_row_has_one(): void
    {
        $owner = $this->admin('owner');
        $this->access->flush();
        $space = $this->spaces->create(['name' => 'Ops'], (int) $owner->id);
        $this->access->flush();

        $views = app(\App\Services\TaskSavedViewService::class);
        $agenda = $views->create((int) $space->id, (int) $owner->id, 'Agenda', 'calendar', [], false, null, 'day');
        $plain = $views->create((int) $space->id, (int) $owner->id, 'Plain list', 'list', []);

        $rows = collect($this->sync($owner)->assertOk()->json('saved_views'))->keyBy('id');

        $this->assertSame('day', $rows[(int) $agenda->id]['mode']);
        $this->assertArrayNotHasKey('mode', $rows[(int) $plain->id]);
    }

    /** D10: the raiser and the creation instant ride the task row, for the creator/created keys. */
    public function test_a_task_row_carries_its_creator_and_creation_instant(): void
    {
        ['reader' => $reader, 'space' => $space] = $this->readerWithSpace();
        $task = $this->tasks->create((int) $space->id, ['title' => 'Raised'], (int) $reader->id);

        $mate = $this->admin('mate');
        $this->spaces->addMember($space, (int) $mate->id, SpaceMember::ROLE_EDITOR, (int) $reader->id);
        $this->access->flush();
        $theirs = $this->tasks->create((int) $space->id, ['title' => 'Raised by a colleague'], (int) $mate->id);
        $nobodys = $this->tasks->create((int) $space->id, ['title' => 'Raised by nobody'], (int) $reader->id);
        DB::table('tasks')->where('id', $nobodys->id)->update(['created_by' => null]);

        $rows = collect($this->sync($reader)->assertOk()->json('tasks'))->keyBy('id');

        // Epoch seconds; the reader's own raiser left out, anybody else's sent, nobody null.
        $this->assertSame(Carbon::parse('2026-03-03T00:00:00Z')->getTimestamp(), $rows[(int) $task->id]['created_at']);
        $this->assertArrayNotHasKey('created_by', $rows[(int) $task->id]);
        $this->assertSame((int) $mate->id, $rows[(int) $theirs->id]['created_by']);
        $this->assertArrayHasKey('created_by', $rows[(int) $nobodys->id]);
        $this->assertNull($rows[(int) $nobodys->id]['created_by']);
    }

    /**
     * B2 review: what a realistic first page costs on the wire — a full page of
     * tasks (`TaskSyncFeed::PAGE`) on one board with sections, a label and a
     * saved view. 275,000 bytes is the owner's budget (2026-09-24, raised from
     * 200 kB; this page measured ~272 kB after B2); `PIJU_FEED_BYTES=1` prints
     * the measurement.
     */
    public function test_a_full_first_page_stays_under_its_byte_limit(): void
    {
        ['reader' => $reader, 'space' => $space] = $this->readerWithSpace();
        $section = $this->spaces->createSection($space, 'To do', (int) $reader->id);

        for ($i = 1; $i <= \App\Services\Api\TaskSyncFeed::PAGE; $i++) {
            $this->tasks->create((int) $space->id, [
                'title' => "Task number {$i} with an ordinary title",
                'priority' => ['low', 'medium', 'high', 'urgent'][$i % 4],
                'due_date' => $i % 3 === 0 ? '2026-03-' . str_pad((string) (1 + $i % 28), 2, '0', STR_PAD_LEFT) : null,
                'section_id' => (int) $section->id,
            ], (int) $reader->id);
        }

        app(\App\Services\TaskSavedViewService::class)
            ->create((int) $space->id, (int) $reader->id, 'Urgent first', 'list', ['sort' => 'priority', 'done' => 'hide']);

        // Ten reward habits with six weeks of check-ins and a quote of the day
        // (mobile web-parity C, D14): what a keen reader's `habits` costs.
        $habits = app(\App\Services\HabitService::class);
        $keys = \App\Support\Habits\StockQuotes::keys();
        $titles = ['Drink eight glasses of water', 'Morning run', 'Read twenty pages', 'Meditate', 'No sugar',
            'Stretch before bed', 'Practise Italian', 'Walk 10,000 steps', 'Journal', 'Floss'];
        // A real reader's mix of the form's settings: most daily with no end,
        // some on weekdays, a weekly count, an interval, reminders on half.
        $settings = [
            ['reminders' => ['07:30']],
            ['frequency' => 'daily', 'schedule' => ['days' => [1, 2, 3, 4, 5]], 'reminders' => ['07:00', '21:30']],
            [],
            ['frequency' => 'weekly', 'schedule' => ['times_per_week' => 3], 'reminders' => ['18:00']],
            ['duration_kind' => 'days', 'duration_days' => 90],
            ['frequency' => 'interval', 'schedule' => ['every' => 2], 'reminders' => ['22:00']],
            ['frequency' => 'daily', 'schedule' => ['days' => [1, 3, 5]], 'duration_kind' => 'custom', 'ends_on' => now()->addDays(90)->format('Y-m-d')],
            ['reminders' => ['12:30'], 'reward_unit' => 25],
            [],
            ['frequency' => 'daily', 'schedule' => ['days' => [6, 7]], 'reminders' => ['09:00']],
        ];
        foreach ($titles as $i => $title) {
            $habit = $habits->create((int) $reader->id, [
                'title' => $title, 'color' => '#10b981', 'starts_on' => now()->subDays(60)->format('Y-m-d'),
                'goal_kind' => $i % 3 === 0 ? 'count' : 'binary', 'goal_target' => 8, 'goal_unit_name' => 'glasses',
                'reward_enabled' => true, 'reward_unit' => 10, 'reward_aim' => 'A new pair of running shoes', 'reward_target' => 500,
                'quotes' => [['source' => 'stock', 'stock_key' => $keys[$i % count($keys)], 'enabled' => true]],
            ] + $settings[$i % count($settings)]);
            for ($d = 1; $d <= 42; $d++) {
                if (($d + $i) % 4 !== 0) {
                    \App\Models\HabitCheckin::query()->create([
                        'habit_id' => $habit->id, 'user_id' => (int) $reader->id, 'day' => now()->subDays($d)->format('Y-m-d'),
                        'amount' => $i % 3 === 0 ? 8 : 1, 'skipped' => false, 'created_at' => now(),
                    ]);
                }
            }
        }

        $response = $this->sync($reader)->assertOk();
        $body = (string) $response->getContent();
        $tasks = strlen((string) json_encode($response->json('tasks')));
        $this->assertCount(10, $response->json("habits.rows"));

        if (env('PIJU_FEED_BYTES')) {
            fwrite(STDERR, sprintf("first page: %d bytes, of which tasks: %d (%d rows), habits: %d\n", strlen($body), $tasks, count($response->json('tasks')), strlen((string) json_encode($response->json('habits')))));
        }

        $this->assertArrayNotHasKey('habit_notes', $response->json(), 'habit_notes rides the settled pulls, never the first page');
        $this->assertCount(\App\Services\Api\TaskSyncFeed::PAGE, $response->json('tasks'));
        $this->assertLessThan(275_000, strlen($body), 'The first page outgrew the owner\'s 275 kB budget — ask before raising it.');
    }

    /**
     * `home_latest` — Home's "Assigned to you" is `OverviewDigest::assignedRecently()`
     * itself, in its order, each row naming its workspace; with the board slots.
     * Settled pulls of the default workspace only, never a first page.
     */
    public function test_home_latest_carries_assigned_recently_and_the_space_slots(): void
    {
        ['reader' => $reader, 'space' => $space] = $this->readerWithPopulatedSpace('Gala');
        $older = $this->tasks->create((int) $space->id, ['title' => 'Older'], (int) $reader->id);
        $newer = $this->tasks->create((int) $space->id, ['title' => 'Newer'], (int) $reader->id);
        foreach ([[$older, 2], [$newer, 1]] as [$task, $hoursAgo]) {
            DB::table('alerts')->insert([
                'task_id' => (int) $task->id, 'space_id' => (int) $space->id, 'user_id' => (int) $reader->id,
                'event' => 'assigned', 'created_at' => now()->subHours($hoursAgo),
            ]);
        }

        $first = $this->sync($reader)->assertOk();
        $this->assertArrayNotHasKey('home_latest', $first->json(), 'never a first page\'s bytes');

        $latest = $this->sync($reader, (string) $first->json('cursor'))->assertOk()->json('home_latest');

        $this->assertSame([(int) $newer->id, (int) $older->id], array_column($latest['assigned'], 'task_id'));
        $this->assertSame((int) DB::table('spaces')->where('id', $space->id)->value('tenant_id'), $latest['assigned'][0]['tenant_id']);
        $this->assertSame('Gala', $latest['assigned'][0]['space_name']);
        $this->assertSame([], $latest['demo_spaces']);
        $this->assertSame(['1' => (int) $space->id], $latest['space_cards']);
    }

    /**
     * `home_latest` is the person's, not the workspace's: an assignment in a
     * second workspace names THAT workspace, a demo board is listed, and a
     * pull of the non-default workspace carries no key at all.
     */
    public function test_home_latest_spans_workspaces_and_rides_the_default_workspace_only(): void
    {
        ['reader' => $reader] = $this->readerWithPopulatedSpace('Home');
        $beta = (new TenantProvisioner())->workspace('Org Beta Latest', ownerId: (int) $reader->id);
        \App\Support\Tenancy\DefaultWorkspace::set((int) $reader->id, self::TENANT);
        $demo = $this->spaces->create(['name' => 'Demo'], (int) $reader->id);
        DB::table('spaces')->where('id', $demo->id)->update(['demo_user_id' => (int) $reader->id]);

        TenantContext::apply([self::TENANT, $beta], $beta);
        $far = $this->spaces->create(['name' => 'Far'], (int) $reader->id);
        $this->spaces->createSection($far, 'To do', (int) $reader->id);
        $task = $this->tasks->create((int) $far->id, ['title' => 'Far task'], (int) $reader->id);
        DB::table('alerts')->insert([
            'task_id' => (int) $task->id, 'space_id' => (int) $far->id, 'user_id' => (int) $reader->id,
            'event' => 'assigned', 'created_at' => now()->subHour(),
        ]);
        TenantContext::apply([self::TENANT], self::TENANT);
        $this->access->flush();

        $settled = function (int $tenant) use ($reader): TestResponse {
            $header = [SetApiTenantContext::HEADER => (string) $tenant];
            $first = $this->sync($reader, null, $header)->assertOk();

            return $this->sync($reader, (string) $first->json('cursor'), $header)->assertOk();
        };

        $latest = $settled(self::TENANT)->json('home_latest');
        $this->assertSame([['task_id' => (int) $task->id, 'tenant_id' => $beta]], array_map(
            static fn (array $row): array => ['task_id' => $row['task_id'], 'tenant_id' => $row['tenant_id']],
            $latest['assigned']
        ));
        $this->assertSame([(int) $demo->id], $latest['demo_spaces']);

        $this->assertArrayNotHasKey('home_latest', $settled($beta)->json());
    }

    /**
     * `reminders` — the zone, all-day hour and push switch the phone needs to
     * ring a reminder itself (dev-docs/2026-09-25-phone-local-reminders.md).
     * `home_latest`'s gate: settled pulls of the default workspace only.
     */
    public function test_reminders_ride_the_settled_default_workspace_pull_only(): void
    {
        ['reader' => $reader] = $this->readerWithPopulatedSpace('Home');
        $beta = (new TenantProvisioner())->workspace('Org Beta Reminders', ownerId: (int) $reader->id);
        \App\Support\Tenancy\DefaultWorkspace::set((int) $reader->id, self::TENANT);
        TenantContext::apply([self::TENANT], self::TENANT);
        $this->access->flush();
        // Literal expectations: a zone, an hour and a switch none of them default to.
        DB::table('users')->where('id', $reader->id)->update(['timezone' => 'Asia/Kolkata']);
        $this->app->forgetInstance(\App\Contracts\HostClock::class); // its per-reader memo
        config(['tasks.reminder_all_day_hour' => 7]);
        $preferences = app(\App\Services\TaskNotificationPreferences::class);
        $matrix = $preferences->for((int) $reader->id);
        $matrix['reminder']['push'] = false;
        $preferences->save((int) $reader->id, $matrix);

        $pull = function (int $tenant) use ($reader): array {
            $header = [SetApiTenantContext::HEADER => (string) $tenant];
            $first = $this->sync($reader, null, $header)->assertOk();
            $this->assertArrayNotHasKey('reminders', $first->json(), 'never a first page\'s bytes');

            return $this->sync($reader, (string) $first->json('cursor'), $header)->assertOk()->json();
        };

        $this->assertSame(
            ['zone' => 'Asia/Kolkata', 'all_day_hour' => 7, 'push' => false],
            $pull(self::TENANT)['reminders']
        );
        $this->assertArrayNotHasKey('reminders', $pull($beta));
    }

    // ------------------------------------------------- mine_flags (2026-10-12 plan)

    /** @param array<string, mixed> $args */
    private function flagTask(User $user, array $args): void
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        $this->postJson('/api/v1/tasks/commands', [
            'commands' => [['id' => 'c1', 'type' => 'task.flags', 'args' => $args]],
        ], $this->headers($user))->assertOk()->assertJsonPath('results.0.status', 'ok');

        $this->app['auth']->forgetGuards();
    }

    public function test_mine_flags_waits_for_a_settled_answer_and_then_is_the_readers_whole_set(): void
    {
        ['reader' => $reader, 'space' => $space] = $this->readerWithSpace();
        $pinned = (int) $this->tasks->create((int) $space->id, ['title' => 'Pinned'], (int) $reader->id)->id;
        $snoozed = (int) $this->tasks->create((int) $space->id, ['title' => 'Snoozed'], (int) $reader->id)->id;
        $this->access->flush();

        $this->flagTask($reader, ['task_id' => $pinned, 'pinned' => true]);
        $this->flagTask($reader, ['task_id' => $snoozed, 'snoozed_until' => '2026-03-10']);

        // Somebody else's flag on the same task is not this reader's.
        $colleague = $this->admin('colleague');
        $this->access->flush();
        $this->spaces->addMember($space, (int) $colleague->id, SpaceMember::ROLE_VIEWER, (int) $reader->id);
        $this->flagTask($colleague, ['task_id' => $pinned, 'parked' => true]);

        $first = $this->sync($reader)->assertOk();
        $this->assertArrayNotHasKey('mine_flags', $first->json(), 'the first page has no bytes to spare');

        $settled = $this->sync($reader, (string) $first->json('cursor'))->assertOk();
        $this->assertSame([
            ['tenant_id' => self::TENANT, 'task_id' => $pinned, 'pinned_at' => Carbon::now()->toIso8601String(), 'snoozed_until' => null, 'parked' => false],
            ['tenant_id' => self::TENANT, 'task_id' => $snoozed, 'pinned_at' => null, 'snoozed_until' => '2026-03-10', 'parked' => false],
        ], $settled->json('mine_flags'));

        // Whole every settled answer, with no hash: the same set comes again.
        $again = $this->sync($reader, (string) $settled->json('cursor'))->assertOk();
        $this->assertCount(2, $again->json('mine_flags'));

        // A lost task is not named; the last flag gone leaves `[]`, not silence.
        DB::table('tasks')->where('id', $snoozed)->update(['deleted_at' => now()]);
        $this->flagTask($reader, ['task_id' => $pinned, 'pinned' => false]);
        $this->assertSame([], $this->sync($reader, (string) $again->json('cursor'))->assertOk()->json('mine_flags'));
    }

    public function test_mine_flags_rides_only_the_default_workspaces_answer(): void
    {
        ['reader' => $reader] = $this->readerWithSpace();
        $provisioner = new TenantProvisioner();
        $alpha = $provisioner->workspace('Alpha', ownerId: (int) $reader->id);
        \App\Support\Tenancy\DefaultWorkspace::set((int) $reader->id, self::TENANT);
        $this->access->flush();

        $first = $this->sync($reader, null, ['X-Tenant-Id' => (string) $alpha])->assertOk();
        $next = $this->sync($reader, (string) $first->json('cursor'), ['X-Tenant-Id' => (string) $alpha])->assertOk();
        $this->assertArrayNotHasKey('mine_flags', $next->json());

        $home = $this->sync($reader)->assertOk();
        $this->assertSame([], $this->sync($reader, (string) $home->json('cursor'))->assertOk()->json('mine_flags'));
    }

    /** D18: a phone-only account gets its personal space from its own personal workspace's pull. */
    public function test_a_pull_of_the_readers_personal_workspace_makes_the_personal_space_it_lacks(): void
    {
        $reader = $this->admin('reader');
        $personalTenant = (new TenantProvisioner())->personalTenantFor((int) $reader->id, 'Reader');
        $this->access->flush();

        // The team workspace's answer creates nothing.
        $this->assertNull($this->sync($reader)->assertOk()->json('personal_space_id'));
        $this->assertFalse(Space::withoutGlobalScopes()->where('personal_user_id', (int) $reader->id)->exists());

        $answer = $this->sync($reader, null, ['X-Tenant-Id' => (string) $personalTenant])->assertOk();
        $made = Space::query()->where('personal_user_id', (int) $reader->id)->first();
        $this->assertNotNull($made);
        $this->assertSame($personalTenant, (int) $made->tenant_id);
        $this->assertSame((int) $made->id, $answer->json('personal_space_id'));
    }

    public function test_a_reader_who_may_not_get_a_personal_space_still_syncs(): void
    {
        $reader = $this->admin('reader');
        $personalTenant = (new TenantProvisioner())->personalTenantFor((int) $reader->id, 'Reader');
        $this->access->flush();

        $this->mock(TaskSpaceService::class, function ($mock): void {
            $mock->shouldReceive('personalFor')->once()->andThrow(new \App\Services\TaskAccessDenied('no', 0, 0, false));
        });

        $this->assertNull($this->sync($reader, null, ['X-Tenant-Id' => (string) $personalTenant])->assertOk()->json('personal_space_id'));
    }
    // ------------------------------------------- day_priorities, week_intentions

    /**
     * ⚠️ `day_priorities` AND `week_intentions` RIDE `focus_preferences`' RULE
     * (dev-docs/2026-10-19-home-week-and-day-focus.md): whole sets, the default
     * workspace's answer only, a window two days either side of the reader's
     * today. 2026-03-03 is a Tuesday, so today - 2 is Sunday the 1st and its
     * Monday is the 23rd of February.
     */
    public function test_the_default_answer_carries_the_priority_window_and_the_weeks_from_two_days_back(): void
    {
        ['reader' => $reader] = $this->readerWithSpace('Gala');
        $id = (int) $reader->id;
        $stamp = ['user_id' => $id, 'title' => 'x', 'task_id' => null, 'created_at' => now(), 'updated_at' => now()];

        foreach (['2026-02-28', '2026-03-01', '2026-03-03', '2026-03-05'] as $day) {
            DB::table('day_priorities')->insert($stamp + ['day' => $day]);
        }
        foreach (['2026-02-16', '2026-02-23', '2026-03-09'] as $monday) {
            DB::table('week_intentions')->insert([
                'user_id' => $id, 'monday' => $monday, 'position' => 1, 'title' => $monday, 'held' => false,
                'created_at' => now(), 'updated_at' => now(),
            ]);
        }

        $response = $this->sync($reader)->assertOk();

        $this->assertSame(['2026-03-01', '2026-03-03', '2026-03-05'], array_column($response->json('day_priorities'), 'day'));
        $this->assertSame(['2026-02-23', '2026-03-09'], array_column($response->json('week_intentions'), 'monday'));
        $this->assertSame(['monday', 'position', 'title'], array_keys($response->json('week_intentions.0')));
    }

    public function test_a_second_workspaces_answer_carries_neither_key(): void
    {
        $reader = $this->admin('multi-focus-reader');
        $provisioner = new TenantProvisioner();
        $alpha = $provisioner->workspace('Focus Alpha', ownerId: (int) $reader->id);
        $beta = $provisioner->workspace('Focus Beta', ownerId: (int) $reader->id);
        \App\Support\Tenancy\DefaultWorkspace::set((int) $reader->id, $alpha);

        $this->assertArrayHasKey('day_priorities', $this->sync($reader, null, ['X-Tenant-Id' => (string) $alpha])->assertOk()->json());
        $this->assertArrayHasKey('week_intentions', $this->sync($reader, null, ['X-Tenant-Id' => (string) $alpha])->assertOk()->json());

        $other = $this->sync($reader, null, ['X-Tenant-Id' => (string) $beta])->assertOk()->json();
        $this->assertArrayNotHasKey('day_priorities', $other);
        $this->assertArrayNotHasKey('week_intentions', $other);
    }

    public function test_a_priority_names_its_tasks_workspace_and_loses_a_task_the_reader_cannot_see(): void
    {
        ['reader' => $reader, 'space' => $space] = $this->readerWithSpace('Gala');
        $id = (int) $reader->id;
        $seen = (int) $this->tasks->create((int) $space->id, ['title' => 'Seen'], $id)->id;
        $binned = (int) $this->tasks->create((int) $space->id, ['title' => 'Binned'], $id)->id;
        $this->access->flush();
        DB::table('tasks')->where('id', $binned)->update(['deleted_at' => now()]);

        $stranger = $this->admin('stranger');
        $this->access->flush();
        $theirs = (int) $this->tasks->create(
            (int) $this->spaces->create(['name' => 'Theirs', 'visibility' => 'private'], (int) $stranger->id)->id,
            ['title' => 'Theirs'],
            (int) $stranger->id
        )->id;
        $this->access->flush();

        foreach (['2026-03-01' => $seen, '2026-03-02' => $binned, '2026-03-03' => $theirs] as $day => $taskId) {
            DB::table('day_priorities')->insert([
                'user_id' => $id, 'day' => $day, 'title' => 'Sentence ' . $day, 'task_id' => $taskId,
                'created_at' => now(), 'updated_at' => now(),
            ]);
        }

        $rows = collect($this->sync($reader)->assertOk()->json('day_priorities'))->keyBy('day');

        $this->assertSame($seen, $rows['2026-03-01']['task_id']);
        $this->assertSame(self::TENANT, $rows['2026-03-01']['tenant_id']);
        foreach (['2026-03-02', '2026-03-03'] as $day) {
            $this->assertNull($rows[$day]['task_id'], $day);
            $this->assertNull($rows[$day]['tenant_id'], $day);
            $this->assertSame('Sentence ' . $day, $rows[$day]['title']);
        }
    }

    public function test_a_priority_linked_into_a_second_workspace_carries_that_tenant_id(): void
    {
        ['reader' => $reader] = $this->readerWithSpace('Gala');
        $tenant = $this->secondWorkspace('Far Org', $reader);
        TenantContext::actIn($tenant);
        $this->access->flush();
        $far = $this->spaces->create(['name' => 'Far', 'visibility' => 'private'], (int) $reader->id);
        $farTask = (int) $this->tasks->create((int) $far->id, ['title' => 'Far'], (int) $reader->id)->id;
        TenantContext::actIn(self::TENANT);
        $this->access->flush();

        DB::table('day_priorities')->insert([
            'user_id' => (int) $reader->id, 'day' => '2026-03-03', 'title' => 'Far', 'task_id' => $farTask,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        $row = $this->sync($reader)->assertOk()->json('day_priorities.0');

        $this->assertSame($farTask, $row['task_id']);
        $this->assertSame($tenant, $row['tenant_id']);
    }
}
