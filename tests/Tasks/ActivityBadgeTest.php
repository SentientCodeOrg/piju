<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Space;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskActivityFeed;
use App\Services\TaskActivityReads;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * `/activity/unseen`: the count the rail's Activity item carries.
 *
 * See dev-docs/proposals/2026-08-31-tasks-activity-feed-design.md §4.3, whose
 * decision this reverses and says why.
 *
 * ⚠️ THE ACCESS ASSERTIONS ARE THE POINT, AGAIN AND FOR A NEW REASON. The page
 * itself leaks a title; a count leaks the FACT that something happened on a
 * board the reader is not on — quieter, on every page in the product, and
 * impossible to notice. The scope is the same one `TaskActivityFeed::readable()`
 * gives the page, which is the whole argument for the two sharing it.
 *
 * ⚠️ AND THE NUMBER HAS TO MEAN WHAT CLICKING IT SHOWS. A badge promising rows
 * the page then declines to draw teaches the reader to stop believing it, which
 * is worse than no badge at all — hence the window and the mark below.
 */
final class ActivityBadgeTest extends TestCase
{
    private TaskAccessService $access;
    private TaskService $tasks;
    private TaskSpaceService $spaces;

    private User $owner;
    private User $reader;
    private int $spaceId = 0;
    private int $privateId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService(
            $this->access,
            new TaskEventRecorder(),
            new TaskNotifier($this->access)
        );

        $this->owner = $this->admin('owner');
        $this->reader = $this->admin('reader');
        $this->access->flush();

        // Open to the workspace, so both of them read it. That is what makes
        // "somebody else's work" testable at all.
        $this->spaceId = (int) $this->spaces->create(
            ['name' => 'Ops', 'visibility' => Space::VISIBILITY_MODULE],
            (int) $this->owner->id
        )->id;

        $this->privateId = (int) $this->spaces->create(
            ['name' => 'Board matters', 'visibility' => Space::VISIBILITY_PRIVATE],
            (int) $this->owner->id
        )->id;

        $this->tasks->create($this->spaceId, ['title' => 'Close the books'], (int) $this->owner->id);
    }

    public function test_it_counts_what_somebody_else_did(): void
    {
        // The board's own creation and the task's, two subjects, two bundles.
        $this->assertSame(2, $this->unseen($this->reader));
    }

    /**
     * ⚠️ THE ONE PLACE THIS DISAGREES WITH THE DIVIDER BELOW IT, deliberately.
     * On the individual plan — one person, one workspace — a badge counting the
     * reader's own edits would light on every act they took and never mean
     * anything again.
     */
    public function test_a_readers_own_work_is_not_news_to_them(): void
    {
        $this->assertSame(0, $this->unseen($this->owner));
    }

    /**
     * ⚠️ QUIETER THAN THE PAGE'S LEAK AND ON EVERY SCREEN. A number that moves
     * when a board the reader is not on gets busy is a channel, not a badge.
     */
    public function test_a_board_the_reader_is_not_on_moves_nothing(): void
    {
        $before = $this->unseen($this->reader);

        $this->tasks->create($this->privateId, ['title' => 'Sign the lease'], (int) $this->owner->id);

        $this->assertSame($before, $this->unseen($this->reader));
    }

    public function test_looking_clears_it(): void
    {
        $this->assertGreaterThan(0, $this->unseen($this->reader));

        $this->actingAs($this->reader)->get('/activity')->assertStatus(200);

        $this->assertSame(0, $this->unseen($this->reader));
    }

    public function test_and_what_happens_after_that_counts_again(): void
    {
        $this->actingAs($this->reader)->get('/activity')->assertStatus(200);

        // ⚠️ A SECOND BEHIND THE MARK, because the mark is written to the
        // second: an event stamped in the same second is not `> last_seen_at`.
        Carbon::setTestNow(Carbon::now()->addSeconds(2));

        $this->tasks->create($this->spaceId, ['title' => 'File the VAT'], (int) $this->owner->id);

        $this->assertSame(1, $this->unseen($this->reader));

        Carbon::setTestNow();
    }

    /**
     * ⚠️ ASKING WHAT IS NEW IS NOT LOOKING AT IT. A rail that moved the mark
     * would clear its own badge on the first page load after anything happened.
     */
    public function test_asking_does_not_move_the_mark(): void
    {
        $this->unseen($this->reader);

        $this->assertNull(app(TaskActivityReads::class)->lastSeen((int) $this->reader->id));
    }

    /**
     * ⚠️ THE CAP IS WHAT BOUNDS THE WORK, and the browser draws it as "9+".
     */
    public function test_it_stops_counting_at_the_cap(): void
    {
        for ($i = 0; $i < 12; $i++) {
            $this->tasks->create($this->spaceId, ['title' => 'Task ' . $i], (int) $this->owner->id);
        }

        $payload = $this->ask($this->reader);

        $this->assertSame(TaskActivityFeed::UNSEEN_CAP, $payload['count']);
        $this->assertSame(TaskActivityFeed::UNSEEN_CAP, $payload['cap']);
    }

    /**
     * ⚠️ THE PAGE'S OWN WINDOW IS THE FLOOR. Somebody who has never opened the
     * page has no mark at all, so without this the rail would count a year of
     * history and then show them thirty days of it.
     */
    public function test_it_counts_no_further_back_than_the_page_looks(): void
    {
        DB::table('activity')->update(['created_at' => Carbon::now()->subDays(60)->format('Y-m-d H:i:s')]);

        $this->assertSame(0, $this->unseen($this->reader));
    }

    /**
     * The rail's half of the contract: the item this file's own count is
     * read through actually reaches the rail, on every page in the product.
     *
     * ⚠️ REPOINTED AT `Chrome::props()`. `id="tasksActivityBadge"` was
     * Blade's hook — `activity-badge.js` filled it after asking
     * `/activity/unseen` for itself — and it is gone with the rest of the
     * server-drawn chrome (`resources/views/inertia.blade.php`'s `#app` is a
     * static skeleton now). React's `Rail.tsx` draws the badge on its own
     * now, deliberately carrying NO id (see that component's own docblock,
     * `RailBadge`), so there is no markup left for a PHP test to grep for
     * either way. What this can still prove from the server side is the half
     * that is still the server's to state: the rail's activity item
     * advertises the SAME endpoint this file's own `unseen()`/`ask()`
     * helpers exercise throughout, so the two cannot drift apart by a rename
     * on one side alone. It does NOT prove the count paints on screen — that
     * is `resources/js/web/chrome/__tests__/Rail.test.tsx`'s job, which
     * fetches `badge.url`, renders the figure, and caps it at nine.
     */
    public function test_the_rail_draws_the_badge_the_count_goes_into(): void
    {
        $this->actingAs($this->reader)->get('/spaces')->assertOk();

        // The item moved from the rail to the app bar's icons.
        $actions = app(\App\Services\Chrome::class)->props(request())['bar']['actions'];
        $activity = collect($actions)->firstWhere('key', 'activity');

        $this->assertNotNull($activity, 'no activity item in the app bar');
        $this->assertNotNull($activity['badge'], 'the rail carries no badge for the activity item');
        $this->assertSame(
            '/activity/unseen',
            $activity['badge']['url'],
            "not the endpoint this file's own count comes from"
        );
    }

    /**
     * @param User $as
     * @return array<string, mixed>
     */
    private function ask(User $as): array
    {
        return (array) $this->actingAs($as)
            ->get('/activity/unseen')
            ->assertStatus(200)
            ->json();
    }

    /**
     * @param User $as
     * @return int
     */
    private function unseen(User $as): int
    {
        return (int) $this->ask($as)['count'];
    }

    /**
     * @param string $name
     * @return User
     */
    private function admin(string $name): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::find($id);
    }
}
