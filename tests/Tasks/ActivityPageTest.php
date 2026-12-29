<?php

namespace SentientOS\Tests\Tasks;

use App\Http\Middleware\HandleInertiaRequests;
use App\Models\User;
use App\Models\Task;
use App\Models\Space;
use App\Services\RegionPreference;
use App\Services\TaskAccessService;
use App\Services\TaskActivityReads;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\SpaceTabs;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia;
use Tests\Tasks\Concerns\BuildsTaskFieldSchema;
use Tests\TestCase;
use App\Support\SpacePath;

/**
 * `/activity` and `/spaces/{space}?view=activity`: the product's record, now
 * an Inertia screen.
 *
 * See dev-docs/proposals/2026-08-31-tasks-activity-feed-design.md and
 * dev-docs/2026-09-06-pijuapp-work-surfaces.md §4.2.
 *
 * ⚠️ THE ACCESS ASSERTIONS ARE THE POINT. Every other screen in the product is
 * reached through a board or a task the caller already resolved; this one spans
 * every board at once, so the scope IS the check. A private board's task title
 * appearing on somebody else's record is leak surface #1 restated.
 *
 * ⚠️ AND THE MARK IS THE OTHER HALF. It moves when a reader opens the page and
 * must NOT move when a browser renders it on speculation, or when a request
 * carries `?cursor=` — a scroll that moved the mark would make the divider
 * jump under the reader's own eyes.
 *
 * ⚠️ THE PAGE IS REACT NOW, SO READING THE RESPONSE BODY AS HTML PROVES
 * NOTHING HERE. `assertInertia()`/`inertiaProps()` read the props instead —
 * see dev-docs/2026-09-06-pijuapp-work-surfaces.md §6 and
 * `tests/Tasks/StatsPageTest.php`, which this file's idiom is copied from.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/ActivityPageTest.php
 */
final class ActivityPageTest extends TestCase
{
    // For dropTableForTest(), which puts the schema back afterwards.
    use \Tests\Concerns\BuildsTaskSchema;

    use BuildsTaskFieldSchema;

    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        '2026_08_23_120000_create_task_space_links',
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        ...self::FIELD_MIGRATIONS,
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        '2026_08_31_120500_create_task_activity_reads_table',
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskService $tasks;
    private TaskSpaceService $spaces;
    private TaskEventRecorder $recorder;

    private User $owner;
    private User $stranger;
    private int $spaceId = 0;
    private int $privateId = 0;
    private Task $task;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->recorder = new TaskEventRecorder();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, $this->recorder, new TaskNotifier($this->access));

        $this->owner = $this->admin('owner');
        $this->stranger = $this->admin('stranger');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(
            ['name' => 'Ops', 'visibility' => Space::VISIBILITY_PRIVATE],
            (int) $this->owner->id
        )->id;
        $this->privateId = (int) $this->spaces->create(
            ['name' => 'Board matters', 'visibility' => Space::VISIBILITY_PRIVATE],
            (int) $this->owner->id
        )->id;

        $this->task = $this->tasks->create($this->spaceId, ['title' => 'Close the books'], (int) $this->owner->id);
    }

    public function test_the_page_says_what_happened(): void
    {
        $props = $this->activityProps();

        $task = $this->bundleFor($props['bundles'], 'Close the books');
        $this->assertNotNull($task, 'the task bundle is missing');
        $this->assertHas(__('app.event_created'), $task['text']);

        $this->assertNotNull($this->bundleFor($props['bundles'], 'Ops'), 'the board bundle is missing');
    }

    /**
     * ⚠️ A ROW WITH NO TASK LINKS TO THE BOARD. Since phase 6 the record also
     * holds what happened to the board itself — created, renamed, somebody
     * given the keys — and `ActivityScreen::bundles()` has a branch of its own
     * for them: a row that pointed at `/t/0` would be a link to nothing.
     */
    public function test_a_board_row_is_drawn_and_points_at_the_board(): void
    {
        $props = $this->activityProps();

        $board = $this->bundleFor($props['bundles'], 'Ops');
        $this->assertNotNull($board);
        $this->assertSame('board', $board['subject']['kind']);
        $this->assertHas(__('app.event_space_created'), $board['text']);
        $this->assertSame(url(SpacePath::for($this->spaceId, 'Ops')), $board['subject']['href']);

        foreach ($props['bundles'] as $bundle) {
            if ($bundle['subject']['href'] !== null) {
                $this->assertLacks('/t/0', $bundle['subject']['href']);
            }
        }
    }

    /**
     * ⚠️ THE REPAIR THIS ONCE PINNED HAS NO REACHABLE CALLER, and that is worth
     * a test of its own rather than a deletion.
     *
     * `TaskSpaceService::keepAnOwner()` makes the actor a board's owner when a
     * narrowing would otherwise strand it, and records the grant — the one path
     * in the product that hands somebody the keys without a request. It fires
     * only when the board has NO owner, and its caller, `changeVisibility()`,
     * begins with `assertCanManage()`, which asks for exactly that. In Sentient
     * OS the two met: a superadmin held `owner` on every module-visible board
     * by the role alone, so they could narrow one that had no owner row. This
     * product removed that elevation deliberately — a tenant admin is a free
     * seat, and `Directory::isSuperuser()` answers false always — so the two
     * conditions are now contradictory and the repair cannot run.
     *
     * What that leaves is the state below: a workspace-wide board whose
     * owner is gone can be read by everyone and managed by nobody. It is
     * reachable — the last owner's account being erased is the ordinary way in
     * — so it is asserted here rather than assumed away, and whoever decides
     * what should happen to such a board (a tenant admin who may adopt it, or
     * removing the repair) will find this test naming the question.
     */
    public function test_a_board_with_no_owner_can_be_managed_by_nobody(): void
    {
        $wide = $this->spaces->create(
            ['name' => 'Everyone board', 'visibility' => Space::VISIBILITY_MODULE],
            (int) $this->owner->id
        );

        // The owner row goes; the board stays readable, because it is open to
        // the whole workspace.
        DB::table('space_members')->where('space_id', (int) $wide->id)->delete();
        $this->access->flush();

        $this->assertTrue(
            $this->access->canView((int) $wide->id, (int) $this->owner->id),
            'a workspace-wide board stopped being readable'
        );
        $this->assertFalse($this->access->canManageSpace((int) $wide->id, (int) $this->owner->id));

        $this->expectException(\App\Services\TaskAccessDenied::class);

        $this->spaces->changeVisibility($wide->fresh(), Space::VISIBILITY_PRIVATE, (int) $this->owner->id);
    }

    /**
     * ⚠️ LEAK SURFACE #1 RESTATED. This is the one screen that spans boards, so
     * a task title from a board the reader is not on must not reach it — not in
     * the list, and not through the board filter either. Checked across the
     * WHOLE payload, not one prop, because a title reaching the wire anywhere
     * — `bundles`, `filters.board`, anything else added later — is the same
     * leak.
     */
    public function test_a_reader_sees_nothing_from_boards_they_are_not_on(): void
    {
        $this->tasks->create($this->privateId, ['title' => 'Sign the lease'], (int) $this->owner->id);

        $payload = (string) json_encode($this->activityResponse('', $this->stranger)->inertiaProps());

        $this->assertLacks('Close the books', $payload);
        $this->assertLacks('Sign the lease', $payload);
        $this->assertLacks('Board matters', $payload);
    }

    public function test_the_board_filter_of_a_board_the_reader_cannot_read_answers_nothing(): void
    {
        $this->tasks->create($this->privateId, ['title' => 'Sign the lease'], (int) $this->owner->id);

        $payload = (string) json_encode(
            $this->activityResponse('?space=' . $this->privateId, $this->stranger)->inertiaProps()
        );

        $this->assertLacks('Sign the lease', $payload);
    }

    public function test_the_board_filter_narrows_the_record(): void
    {
        $this->tasks->create($this->privateId, ['title' => 'Sign the lease'], (int) $this->owner->id);

        $titles = $this->subjectTitles($this->activityProps('?space=' . $this->privateId)['bundles']);

        $this->assertContains('Sign the lease', $titles);
        $this->assertNotContains('Close the books', $titles);
    }

    public function test_the_kind_filter_narrows_to_one_sort_of_act(): void
    {
        $this->tasks->complete($this->task, (int) $this->owner->id);

        $texts = implode(' | ', array_column($this->activityProps('?kind=done')['bundles'], 'text'));

        $this->assertHas(__('app.event_completed'), $texts);
        $this->assertLacks(__('app.event_created'), $texts);
    }

    /**
     * ⚠️ THE WINDOW IS BOUNDED AND THE PAGE SAYS SO. "Everything, ever" is the
     * one query shape the index cannot serve, and the least useful default.
     */
    public function test_the_window_bounds_what_is_drawn(): void
    {
        DB::table('activity')->update(['created_at' => Carbon::now()->subDays(60)->format('Y-m-d H:i:s')]);

        $this->assertSame([], $this->activityProps('?days=30')['bundles']);
        $this->assertNotSame([], $this->activityProps('?days=90')['bundles']);
    }

    public function test_opening_the_page_moves_the_mark(): void
    {
        $this->assertNull(app(TaskActivityReads::class)->lastSeen((int) $this->owner->id));

        $this->activityResponse();

        $this->assertNotNull(app(TaskActivityReads::class)->lastSeen((int) $this->owner->id));
    }

    /**
     * ⚠️ THE MARK IS A CONVENIENCE AND MUST NOT TAKE THE PAGE DOWN — an instance
     * between a deploy and its migrate has no such table. It must not be SILENT
     * either: a mark that fails for good leaves the divider at one moment and
     * tells the reader a week of rows is new on every visit.
     */
    public function test_a_missing_mark_table_neither_throws_nor_passes_unremarked(): void
    {
        // ⚠️ THE ARRANGEMENT, WHICH HAD GONE MISSING — leaving the assertions
        // below to describe a table that was right there, so the mark was
        // written, `lastSeen()` answered a date, and nothing was logged.
        $this->dropTableForTest('activity_reads');

        \Illuminate\Support\Facades\Log::spy();

        $this->actingAs($this->owner)->get('/activity')->assertStatus(200);

        $this->assertNull(app(TaskActivityReads::class)->lastSeen((int) $this->owner->id));

        \Illuminate\Support\Facades\Log::shouldHaveReceived('warning')
            ->withArgs(static fn (string $message): bool => str_contains($message, 'activity read mark'));
    }

    /**
     * ⚠️ A PRERENDER IS A PAGE RENDERED FOR A HOVER NOBODY FOLLOWED. Marking a
     * week of work as seen on the strength of one is one way this mark can be
     * actively wrong.
     */
    public function test_a_speculative_render_does_not_move_the_mark(): void
    {
        $this->actingAs($this->owner)
            ->withHeaders(['Sec-Purpose' => 'prefetch;prerender'])
            ->get('/activity')
            ->assertStatus(200);

        $this->assertNull(app(TaskActivityReads::class)->lastSeen((int) $this->owner->id));
    }

    public function test_the_divider_marks_what_arrived_since_the_last_visit(): void
    {
        $this->activityResponse();
        $lastSeen = app(TaskActivityReads::class)->lastSeen((int) $this->owner->id);
        $this->assertNotNull($lastSeen);

        // ⚠️ THE NEW ROW IS FROZEN A COUPLE OF MINUTES AFTER THE MARK ITSELF
        // (never after some arbitrary fixed date), because the divider
        // compares 'Y-m-d H:i' strings — minute precision, the partial's own
        // rule — and a row created in the SAME minute as the mark would tie
        // rather than sit above it. Something happens after the reader looked
        // away.
        Carbon::setTestNow($lastSeen->copy()->addMinutes(2));
        $later = $this->tasks->create($this->spaceId, ['title' => 'File the VAT'], (int) $this->owner->id);
        Carbon::setTestNow(null);
        $this->assertNotNull($later->id);

        $props = $this->activityProps();

        $bundles = $props['bundles'];
        $withDivider = array_values(array_filter($bundles, static fn (array $b): bool => $b['newAbove'] === true));

        // Exactly one bundle carries the divider, and it is never the newest
        // row — that one arrived AFTER the mark, which is the whole point of
        // drawing it there.
        $this->assertCount(1, $withDivider);
        $this->assertNotSame($bundles[0]['key'], $withDivider[0]['key']);
        $this->assertSame(__('app.activity_new_above'), $props['labels']['newAbove']);
    }

    /**
     * ⚠️ PAGING FURTHER BACK IS NOT LOOKING AGAIN. A partial reload that moved
     * the mark would make the divider jump under the reader's own eyes — and
     * there is no `/activity/rows` any more to ask it of: this is the same
     * route, asked again with `?cursor=`. The cursor itself is a future date
     * that precedes every real row, so this proves only that a cursor PAGE —
     * whatever it answers — leaves the mark alone and carries `bundles` and
     * `cursor` as `mergeProps`, without running the `filters` closure. A real
     * second page, actually after a real first one, is
     * {@see self::test_a_cursor_page_continues_after_page_one_and_draws_no_divider()}.
     */
    public function test_a_cursor_page_answers_bundles_and_leaves_the_mark_alone(): void
    {
        $reads = app(TaskActivityReads::class);
        $reads->see((int) $this->owner->id, Carbon::now()->subDays(2));
        $before = $reads->lastSeen((int) $this->owner->id)?->format('Y-m-d H:i:s');

        $payload = $this->partialReload(
            '/activity?cursor=' . urlencode('2030-01-01 00:00:00|999999'),
            ['bundles', 'cursor']
        )->json();

        $this->assertArrayHasKey('bundles', $payload['props']);
        $this->assertArrayHasKey('cursor', $payload['props']);
        // ⚠️ THE CLOSURE WAS NEVER CALLED. A partial reload asking only for
        // bundles/cursor must not answer `filters` at all — proof that the
        // board picker's query was skipped, not merely hidden.
        $this->assertArrayNotHasKey('filters', $payload['props']);
        $this->assertContains('bundles', $payload['mergeProps']);
        $this->assertSame($before, $reads->lastSeen((int) $this->owner->id)?->format('Y-m-d H:i:s'));
    }

    /**
     * ⚠️ A REAL CURSOR, TAKEN FROM A REAL FIRST PAGE — the future-dated
     * fixture used elsewhere in this file (`'2030-01-01 00:00:00|999999'`)
     * precedes every row that exists, so it always answers page one again and
     * proves nothing about a SECOND page actually continuing after the first.
     * This seeds enough bundles to overflow one page, takes page one's own
     * `cursor` out of its own props, and pages with that.
     */
    public function test_a_cursor_page_continues_after_page_one_and_draws_no_divider(): void
    {
        $this->seedBulkBundles();

        $page1 = $this->activityProps();
        $cursor = $page1['cursor'];
        $this->assertNotNull($cursor, 'the fixture must overflow one page for this test to prove anything');

        $page1Keys = array_column($page1['bundles'], 'key');
        $lastAt = end($page1['bundles'])['at'];

        $payload = $this->partialReload(
            '/activity?cursor=' . urlencode((string) $cursor),
            ['bundles', 'cursor']
        )->json();

        $page2 = $payload['props']['bundles'];

        $this->assertNotEmpty($page2, 'a real cursor must answer a real second page');
        $this->assertContains('bundles', $payload['mergeProps']);

        foreach ($page2 as $bundle) {
            $this->assertNotContains($bundle['key'], $page1Keys, 'page two repeated a bundle page one already drew');
            $this->assertLessThanOrEqual($lastAt, $bundle['at'], 'page two must continue no later than page one ended');
            $this->assertFalse($bundle['newAbove'], 'a cursor page must never draw the divider');
        }
    }

    /**
     * ⚠️ DEFECT 3. THE ONE WAY A FULL LOAD EVER CARRIES `?cursor=` is
     * `Inertia\Middleware::onVersionChange()` answering a post-deploy "Show
     * more" with `Inertia::location($request->fullUrl())` — a hard visit to
     * whatever URL the button's own partial reload was about to ask, cursor
     * and all. A page that obeyed it would draw a truncated record calling
     * itself the whole window, never move the mark, and draw no divider — so
     * a PLAIN GET carrying `?cursor=` (no `X-Inertia` header at all) must
     * answer exactly as a bare visit does: the first page, the mark moved,
     * the divider drawn where a bare visit would draw it.
     */
    public function test_a_full_load_ignores_a_cursor_and_starts_at_the_top(): void
    {
        $this->seedBulkBundles();

        $page1 = $this->activityProps();
        $cursor = $page1['cursor'];
        $this->assertNotNull($cursor, 'the fixture must produce a real cursor');

        $mark = app(TaskActivityReads::class)->lastSeen((int) $this->owner->id);
        $this->assertNotNull($mark);

        // A row that lands after the mark, so a bare revisit — and a
        // cursor-carrying full load — should both draw the divider on it.
        Carbon::setTestNow($mark->copy()->addMinutes(2));
        $later = $this->tasks->create($this->spaceId, ['title' => 'File the VAT'], (int) $this->owner->id);
        Carbon::setTestNow(null);
        $this->assertNotNull($later->id);

        // Pinned back to the same moment before each visit, so both requests
        // read the identical "since you last looked" mark.
        app(TaskActivityReads::class)->see((int) $this->owner->id, $mark);
        $bare = $this->activityProps();

        app(TaskActivityReads::class)->see((int) $this->owner->id, $mark);
        // A PLAIN GET — no `X-Inertia` headers at all — carrying the very
        // cursor a partial reload would have asked with.
        $cursored = $this->activityProps('?cursor=' . urlencode((string) $cursor));

        $this->assertSame(
            $bare['bundles'][0]['key'],
            $cursored['bundles'][0]['key'],
            'a full load must answer the first page whether or not it carries ?cursor='
        );

        $bareDivider = array_values(array_filter($bare['bundles'], static fn (array $b): bool => $b['newAbove'] === true));
        $cursoredDivider = array_values(array_filter($cursored['bundles'], static fn (array $b): bool => $b['newAbove'] === true));
        $this->assertCount(1, $bareDivider);
        $this->assertCount(1, $cursoredDivider);
        $this->assertSame(
            $bareDivider[0]['key'],
            $cursoredDivider[0]['key'],
            'the cursor-carrying full load must draw the divider exactly where a bare visit would'
        );

        // ⚠️ THE MARK MOVED ON A CURSOR-CARRYING FULL LOAD TOO — proof it was
        // treated as a full load, never honoured as a paging request. Pinned
        // unambiguously into the past first, so "moved" cannot tie on a clock
        // tick the way comparing against $mark (set moments ago) could.
        $farPast = $mark->copy()->subDays(5);
        app(TaskActivityReads::class)->see((int) $this->owner->id, $farPast);
        $this->activityProps('?cursor=' . urlencode((string) $cursor));

        $movedTo = app(TaskActivityReads::class)->lastSeen((int) $this->owner->id);
        $this->assertNotNull($movedTo);
        $this->assertTrue($movedTo->greaterThan($farPast));
    }

    /**
     * ⚠️ THE ROWS ARE RENDERED BY THE SAME ROUTE THE PAGE ITSELF IS, and a link
     * built from the CURRENT url would point every name and board in an
     * appended page at `/activity/rows` (or worse, at a url carrying a stale
     * `cursor`). Found in a browser, not by a test, which is why there is now
     * a test.
     */
    public function test_a_link_out_of_an_appended_row_goes_to_the_page_not_the_pager(): void
    {
        $payload = $this->partialReload(
            '/activity?days=90&cursor=' . urlencode('2030-01-01 00:00:00|999999'),
            ['bundles', 'cursor']
        )->json();

        $bundles = $payload['props']['bundles'];
        $this->assertNotEmpty($bundles);

        foreach ($bundles as $bundle) {
            if ($bundle['actor']['href'] === null) {
                continue;
            }

            // ⚠️ `route('app.activity', …)` CARRIES THE SCHEME AND HOST in
            // this environment — `Chrome::isReact()`'s own `parse_url()` note
            // says as much — so "goes to the page" is a CONTAINS check, never
            // an exact match or a `str_starts_with()`, exactly as the Blade
            // partial's own assertion read the rendered markup.
            $this->assertHas('/activity?', $bundle['actor']['href']);
            $this->assertLacks('cursor', $bundle['actor']['href']);
            $this->assertLacks('/activity/rows', $bundle['actor']['href']);
        }
    }

    public function test_the_empty_state_names_the_window_it_asked_about(): void
    {
        $props = $this->activityProps('?days=7', $this->stranger);

        $this->assertNotNull($props['empty']);
        $this->assertSame(trans_choice('app.activity_empty', 7, ['count' => 7]), $props['empty']['text']);
    }

    // ── The board's own tab ──────────────────────────────────────────────────

    public function test_a_board_tab_shows_that_boards_record_and_no_other(): void
    {
        $this->tasks->create($this->privateId, ['title' => 'Sign the lease'], (int) $this->owner->id);

        $response = $this->boardActivity();
        $props = $response->inertiaProps();

        $titles = $this->subjectTitles($props['bundles']);
        $this->assertContains('Close the books', $titles);
        $this->assertNotContains('Sign the lease', $titles);

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Activity')
            ->where('space.id', $this->spaceId));

        // The board is not a choice on its own tab.
        $this->assertNull($props['filters']['board']);

        $items = $props['tabs']['items'];
        $current = array_values(array_filter($items, static fn (array $t): bool => $t['current'] === true));
        $this->assertCount(1, $current);
        $this->assertSame('activity', $current[0]['key']);
        $this->assertTrue($current[0]['inertia']);

        // ⚠️ A TAB ANSWERS INERTIA IF, AND ONLY IF, IT IS ONE OF
        // SpaceTabs::REACT_VIEWS — asserted against the constant rather than
        // against a literal, because this set grows by one every time a page
        // crosses. It read `!== 'activity'` until page 4 put `files` in the
        // list, at which point a correct flip failed a test that was only ever
        // describing which pages had crossed so far.
        foreach ($items as $item) {
            $expected = in_array($item['key'], SpaceTabs::REACT_VIEWS, true);

            $this->assertSame(
                $expected,
                $item['inertia'],
                $item['key'] . ($expected ? ' should answer Inertia' : ' should not answer Inertia')
            );
        }

        $boardTab = $this->tabFor($items, 'board');
        $this->assertSame(SpacePath::for($this->spaceId, 'Ops'), $boardTab['href']);
    }

    /**
     * ⚠️ CHECKED, NOT FIXED — THIS SCREEN NEVER SEES A PERSONAL BOARD'S
     * NUMBERED URL. `SpaceController::show()` dispatches `?view=trash`/
     * `files`/`notes` to their own controllers BEFORE its redirect to `/mine`
     * for a personal board, but the redirect sits ABOVE the `?view=activity`
     * dispatch — so `/spaces/{personalId}?view=activity` never reaches
     * `ActivityController::forSpace()` at all; it 302s to `/mine?view=activity`
     * first. (`/mine` never draws an Activity tab in the first place — see
     * `FilesController::forSpace()`'s own `without: $basePath === '/mine' ?
     * ['activity'] : null`.) This is what makes Files'/Notes' `mast.personalMine`
     * fix unnecessary here: there is no numbered-URL rendering of this screen
     * for a personal board to mislight the rail on.
     */
    public function test_a_personal_boards_activity_tab_is_redirected_to_mine_rather_than_rendered_at_its_numbered_url(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);

        $this->actingAs($this->owner)
            ->get('/spaces/' . $personal->id . '?view=activity')
            ->assertRedirect('/mine?view=activity');
    }

    /**
     * ⚠️ A BOARD THE READER MAY NOT SEE IS A 404, NOT AN EMPTY RECORD. A 403
     * would confirm the board is there, which is the one thing a private board
     * keeps.
     */
    public function test_a_board_tab_on_a_board_the_reader_cannot_see_is_a_404(): void
    {
        $this->actingAs($this->stranger)
            ->get('/spaces/' . $this->privateId . '?view=activity')
            ->assertStatus(404);
    }

    /**
     * ⚠️ THE BOARD IS IN THE PATH, NOT IN THE QUERY STRING, so a partial
     * reload has to carry it or "Show more" answers with every board's
     * record — the one place this page could widen what the reader asked for
     * without saying so.
     */
    public function test_the_board_tabs_pager_stays_on_that_board(): void
    {
        $this->tasks->create($this->privateId, ['title' => 'Sign the lease'], (int) $this->owner->id);

        $payload = $this->partialReload(
            SpacePath::for($this->spaceId, 'Ops') . '?view=activity&cursor=' . urlencode('2030-01-01 00:00:00|999999'),
            ['bundles', 'cursor']
        )->json();

        $titles = $this->subjectTitles($payload['props']['bundles']);
        $this->assertNotContains('Sign the lease', $titles);
    }

    /**
     * ⚠️ DEFECT 2. A `?cursor=` LANDING ON A BOARD TAB (the post-deploy
     * `Inertia::location()` visit `test_a_full_load_ignores_a_cursor_and_starts_at_the_top()`
     * describes) must not ride onto every OTHER tab this board offers, nor
     * onto the "show every kind" link its own empty state draws — both built
     * from `$boardQuery`, which is this URL's filters, order and grouping,
     * never its own paging state.
     */
    public function test_a_boards_cursor_never_rides_onto_its_other_tabs_or_its_empty_state(): void
    {
        // Filtered to a kind with no matching rows, so `empty.allKinds` is
        // drawn — the other href `$boardQuery` builds.
        $props = $this->boardActivity('&kind=done&cursor=' . urlencode('2030-01-01 00:00:00|999999'))
            ->inertiaProps();

        $this->assertNotNull($props['empty']);
        $this->assertNotNull($props['empty']['allKinds']);
        $this->assertLacks('cursor', $props['empty']['allKinds']['href']);

        foreach ($props['tabs']['items'] as $item) {
            $this->assertLacks('cursor', $item['href']);
        }
    }

    /**
     * ⚠️ THE MARK IS ABOUT THE WHOLE RECORD. Moving it from one board's tab
     * would tell the reader they had seen everything on every other board too.
     */
    public function test_a_board_tab_does_not_move_the_mark(): void
    {
        $this->boardActivity();

        $this->assertNull(app(TaskActivityReads::class)->lastSeen((int) $this->owner->id));
    }

    // ── Added for the crossing (dev-docs/2026-09-06-pijuapp-work-surfaces.md §4.2) ──

    public function test_the_screen_wears_the_work_surface_shell_on_both_entry_points(): void
    {
        $this->activityResponse()->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Activity')
            ->where('appShell', true)
            ->where('bodyClass', 'tasks-page')
            ->where('url', '/activity')
            ->where('title', __('app.activity'))
            ->etc());

        $this->boardActivity()->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Activity')
            ->where('appShell', true)
            ->where('bodyClass', 'tasks-page')
            ->where('url', SpacePath::for($this->spaceId, 'Ops'))
            ->where('title', 'Ops · Activity')
            ->etc());
    }

    public function test_the_masthead_chips_are_finished_sentences(): void
    {
        $first = $this->activityProps();
        $this->assertNull($first['chips']['lastLooked'], 'the very first visit has no mark to name');
        $this->assertSame(trans_choice('app.activity_window_days', 30, ['count' => 30]), $first['chips']['window']);

        $seenAt = app(TaskActivityReads::class)->lastSeen((int) $this->owner->id);
        $this->assertNotNull($seenAt);

        $second = $this->activityProps();
        // ⚠️ A LITERAL EXPECTATION, NOT ONE BUILT FROM `inReaderZone()` —
        // calling the function under test to build its own expectation
        // proves only that it agrees with itself. `test_the_lastlooked_label_
        // pins_a_12h_and_a_24h_reader()` below pins the real strings for both
        // clocks; this one only proves the sentence wraps whatever the label
        // is.
        $this->assertStringContainsString(
            (string) $seenAt->format('Y'),
            (string) $second['chips']['lastLooked']
        );

        // Never on the board tab, whatever the mark says.
        $this->assertNull($this->boardActivity()->inertiaProps()['chips']['lastLooked']);
    }

    /**
     * ⚠️ LITERAL STRINGS, NOT `inReaderZone()` CALLED A SECOND TIME to build
     * its own expectation — that would only prove the function agrees with
     * itself. `inReaderZone()`'s default draws the translated `j M Y` date
     * (never `d/m/Y`, which reads a day and a month back to front for half
     * this product's readers — see that function's own docblock) beside this
     * reader's own 12h/24h clock — plan D3/D9, Formatter's `formatClock()`.
     */
    public function test_the_lastlooked_label_pins_a_12h_and_a_24h_reader(): void
    {
        $ownerId = (int) $this->owner->id;
        $at = Carbon::create(2026, 9, 25, 14, 30, 0, 'UTC');

        foreach (['12h' => '25 Sep 2026, 2:30 PM', '24h' => '25 Sep 2026, 14:30'] as $format => $expected) {
            DB::table('activity_reads')->where('user_id', $ownerId)->delete();
            app(RegionPreference::class)->remember($ownerId, RegionPreference::WEEK_MONDAY, $format);

            Carbon::setTestNow($at);
            try {
                $this->activityProps();
            } finally {
                Carbon::setTestNow();
            }

            $this->assertSame(
                __('app.activity_last_looked', ['at' => $expected]),
                $this->activityProps()['chips']['lastLooked'],
                $format . ' reader'
            );
        }
    }

    public function test_a_kind_options_href_carries_the_window_and_the_board_tab_stays_on_its_own_board(): void
    {
        // ⚠️ `route('app.activity')` IS THE ACTION HERE, so the href carries a
        // scheme and host in this environment — a CONTAINS check, not an
        // exact match. The board tab's own action is `$spaceUrl`, a plain
        // string built by SpacePath::for() with none of that, so its href IS
        // exact below.
        $option = collect($this->activityProps()['filters']['kind']['options'])->firstWhere('value', 'done');
        $this->assertHas('/activity?kind=done&days=30', $option['href']);

        $boardOption = collect($this->boardActivity()->inertiaProps()['filters']['kind']['options'])
            ->firstWhere('value', 'done');
        $this->assertSame(
            SpacePath::for($this->spaceId, 'Ops') . '?view=activity&kind=done&days=30',
            $boardOption['href']
        );
    }

    public function test_an_options_href_carries_the_lens_and_the_actor(): void
    {
        $this->secondWorkspace();

        $props = $this->activityProps('?workspace=' . self::TENANT . '&actor=' . $this->owner->id);
        $option = collect($props['filters']['kind']['options'])->firstWhere('value', 'done');

        $this->assertHas('workspace=' . self::TENANT, $option['href']);
        $this->assertHas('actor=' . $this->owner->id, $option['href']);
    }

    public function test_the_lens_note_names_the_narrowed_workspace(): void
    {
        $this->secondWorkspace();

        $props = $this->activityProps('?workspace=' . self::TENANT);

        $this->assertSame(
            __('app.workspace_lens_narrowed', ['name' => 'Test Org']),
            $props['lensNote']['text']
        );
        $this->assertSame('/activity?workspace=all', $props['lensNote']['clear']['href']);

        // Never on the board tab — one board is one workspace.
        $this->assertNull($this->boardActivity()->inertiaProps()['lensNote']);
    }

    /**
     * ⚠️ DEFECT 2, THE LENS NOTE'S HALF. Its own "show every workspace" link
     * is built from the request's query with `workspace` dropped and nothing
     * else added — and `cursor` is this URL's own paging state, not the
     * lens's, so it must not ride along onto the widened record either.
     */
    public function test_the_lens_notes_clear_link_never_carries_a_stale_cursor(): void
    {
        $this->secondWorkspace();

        $props = $this->activityProps(
            '?workspace=' . self::TENANT . '&cursor=' . urlencode('2030-01-01 00:00:00|999999')
        );

        $this->assertNotNull($props['lensNote']);
        $this->assertLacks('cursor', $props['lensNote']['clear']['href']);
    }

    public function test_the_board_picker_groups_by_workspace_once_the_reader_is_in_several(): void
    {
        $beta = $this->secondWorkspace();

        TenantContext::apply([self::TENANT, $beta], $beta);
        $betaBoard = $this->spaces->create(['name' => 'Beta board'], (int) $this->owner->id);
        $this->access->flush();
        TenantContext::apply([self::TENANT, $beta], self::TENANT);

        $groups = $this->activityProps()['filters']['board']['groups'];

        $this->assertCount(2, $groups);
        $labels = array_column($groups, 'label');
        sort($labels);
        $this->assertSame(['Beta', 'Test Org'], $labels);

        $betaGroup = collect($groups)->firstWhere('label', 'Beta');
        $this->assertSame([(string) $betaBoard->id], array_column($betaGroup['options'], 'value'));
    }

    /**
     * ⚠️ DEFECT 4. `?space=` CAN NAME A BOARD OUTSIDE THE LENS — a workspace
     * switch stepping over a board pick left in the URL, the deleted Blade's
     * own scenario. `Lens::narrow()` only ever takes boards away from
     * `visibleSpaceIds()` (never widens `TenantContext::current()['ids']`), so
     * narrowing to Beta here drops "Ops" (Alpha's board) out of `$spaces`
     * while `?space=` still names it — a controlled `<select>` whose value
     * names no `<option>` would otherwise render blank rather than "Every
     * board".
     */
    public function test_the_board_select_falls_back_to_every_board_when_the_current_one_is_outside_the_lens(): void
    {
        $beta = $this->secondWorkspace();

        $props = $this->activityProps('?workspace=' . $beta . '&space=' . $this->spaceId);

        $this->assertSame('', $props['filters']['board']['value']);
    }

    public function test_the_narrowed_banner_names_the_actor_and_its_link_drops_only_the_actor(): void
    {
        $props = $this->activityProps('?actor=' . $this->owner->id . '&days=90');
        $this->assertNotEmpty($props['bundles']);

        $name = $props['bundles'][0]['actor']['name'];

        $this->assertSame(__('app.activity_only_named', ['name' => $name]), $props['narrowed']['text']);
        $this->assertLacks('actor=', $props['narrowed']['everyone']['href']);
        $this->assertHas('days=90', $props['narrowed']['everyone']['href']);
    }

    public function test_more_is_null_on_a_single_line_bundle_and_carries_the_rest_on_a_multi_line_one(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-09-01 09:00:00'));
        $multi = $this->tasks->create($this->spaceId, ['title' => 'Reworked all morning'], (int) $this->owner->id);

        Carbon::setTestNow(Carbon::parse('2026-09-01 09:10:00'));
        $this->tasks->complete($multi, (int) $this->owner->id);

        Carbon::setTestNow(Carbon::parse('2026-09-01 09:20:00'));
        $this->tasks->reopen($multi->fresh(), (int) $this->owner->id);

        Carbon::setTestNow(null);

        $props = $this->activityProps('?days=365');

        $single = $this->bundleFor($props['bundles'], 'Close the books');
        $this->assertNotNull($single);
        $this->assertNull($single['more']);

        $multiBundle = $this->bundleFor($props['bundles'], 'Reworked all morning');
        $this->assertNotNull($multiBundle);
        $this->assertNotNull($multiBundle['more']);
        $this->assertSame(
            trans_choice('app.activity_more_changes', 2, ['count' => 2]),
            $multiBundle['more']['label']
        );
        $this->assertCount(2, $multiBundle['more']['lines']);

        // ⚠️ EITHER SHAPE — 'time' is now this reader's own 12h/24h clock
        // label (week-start-and-time-format plan §4), which at
        // APP_LOCALE=en's default 'auto' reads 12h ("9:10 AM").
        foreach ($multiBundle['more']['lines'] as $line) {
            $this->assertMatchesRegularExpression('/^\d{1,2}:\d{2}( [AP]M)?$/', $line['time']);
        }
    }

    /**
     * ⚠️ SEEDED AT SCALE, NOT ON THE DEV DEFAULTS. `TaskActivityFeed::PAGE` is
     * 40, so 45 distinct subjects fills a first page completely rather than
     * measuring a handful of rows and calling it representative — the trap
     * dev-docs/2026-09-06-pijuapp-work-surfaces.md §3.6 names by name.
     */
    public function test_the_props_payload_stays_under_the_two_hundred_kilobyte_budget(): void
    {
        $this->seedBulkBundles();

        $response = $this->activityResponse();
        $bytes = strlen((string) json_encode($response->inertiaProps()));

        // Printed once so the checkpoint in
        // dev-docs/2026-09-06-pijuapp-work-surfaces.md §12 can record it
        // without re-running the suite.
        fwrite(STDERR, sprintf("\n[ActivityPageTest] props payload: %d bytes\n", $bytes));

        $this->assertLessThan(
            200_000,
            $bytes,
            sprintf('the props payload was %d bytes, over the 200 kB budget', $bytes)
        );
    }

    // --------------------------------------------------------------- helpers

    /**
     * @param string $query
     * @param User|null $as
     * @return TestResponse
     */
    private function activityResponse(string $query = '', ?User $as = null): TestResponse
    {
        return $this->actingAs($as ?? $this->owner)
            ->get('/activity' . $query)
            ->assertStatus(200);
    }

    /**
     * @param string $query
     * @param User|null $as
     * @return array<string, mixed>
     */
    private function activityProps(string $query = '', ?User $as = null): array
    {
        return $this->activityResponse($query, $as)->inertiaProps();
    }

    /**
     * The board tab, on `$this->spaceId` ("Ops") — the only board these tests
     * narrow to.
     *
     * @param string $extraQuery Leading `&`, e.g. '&kind=done'.
     * @param User|null $as
     * @return TestResponse
     */
    private function boardActivity(string $extraQuery = '', ?User $as = null): TestResponse
    {
        return $this->actingAs($as ?? $this->owner)
            ->get(SpacePath::for($this->spaceId, 'Ops') . '?view=activity' . $extraQuery)
            ->assertStatus(200);
    }

    /**
     * An Inertia PARTIAL reload — `router.reload({ only })`'s own request
     * shape, headers and all. See `tests/Feature/ChromePropsTest.php:310` for
     * the same version-header idiom.
     *
     * @param string $path Full path and query, `?cursor=` included.
     * @param array<int, string> $only
     * @param User|null $as
     * @return TestResponse
     */
    private function partialReload(string $path, array $only, ?User $as = null): TestResponse
    {
        $version = (new HandleInertiaRequests())->version($this->app['request']);

        return $this->actingAs($as ?? $this->owner)
            ->withHeaders(array_filter([
                'X-Inertia' => 'true',
                'X-Inertia-Partial-Component' => 'App/Activity',
                'X-Inertia-Partial-Data' => implode(',', $only),
                'X-Inertia-Version' => $version,
            ]))
            ->get($path)
            ->assertStatus(200);
    }

    /**
     * The first bundle whose subject carries this title, for a test that
     * needs to find one row among several without knowing its position.
     *
     * @param array<int, array<string, mixed>> $bundles
     * @param string $title
     * @return array<string, mixed>|null
     */
    private function bundleFor(array $bundles, string $title): ?array
    {
        foreach ($bundles as $bundle) {
            if (($bundle['subject']['title'] ?? null) === $title) {
                return $bundle;
            }
        }

        return null;
    }

    /**
     * @param array<int, array<string, mixed>> $bundles
     * @return array<int, string>
     */
    private function subjectTitles(array $bundles): array
    {
        return array_column(array_column($bundles, 'subject'), 'title');
    }

    /**
     * @param array<int, array<string, mixed>> $tabs
     * @param string $key
     * @return array<string, mixed>|null
     */
    private function tabFor(array $tabs, string $key): ?array
    {
        foreach ($tabs as $tab) {
            if ($tab['key'] === $key) {
                return $tab;
            }
        }

        return null;
    }

    /**
     * "Somewhere in this string" — for a payload-wide privacy check
     * (`json_encode($response->inertiaProps())`) and for one href among
     * several, spelled without calling PHPUnit's own string assertions by
     * name: this file tests props, never markup, and a bare `str_contains()`
     * says so at every call site rather than at the top of the file.
     *
     * @param string $needle
     * @param string $haystack
     * @return void
     */
    private function assertHas(string $needle, string $haystack): void
    {
        $this->assertTrue(str_contains($haystack, $needle), 'Expected to find "' . $needle . '" in: ' . $haystack);
    }

    /**
     * @param string $needle
     * @param string $haystack
     * @return void
     */
    private function assertLacks(string $needle, string $haystack): void
    {
        $this->assertFalse(str_contains($haystack, $needle), 'Did not expect to find "' . $needle . '" in: ' . $haystack);
    }

    /**
     * A second workspace this owner also belongs to — the membership alone,
     * for the tests that need `Workspaces::several()` to answer true. Mirrors
     * `admin()`'s own bare-insert style rather than a full provisioner:
     * nothing here needs a real signup.
     *
     * @return int The new tenant's id.
     */
    private function secondWorkspace(): int
    {
        // ⚠️ THE PROVISIONING CONNECTION, NOT THE REQUEST ONE — AGENTS.md's
        // rule: signup cannot use `pgsql`, and a plain insert against it is
        // refused by RLS ("new row violates row-level security policy for
        // table tenants"), exactly as {@see \Tests\TestCase}'s own seed row
        // inserts through `pgsql_provisioning` for the same reason.
        $tenantId = (int) DB::connection('pgsql_provisioning')->table('tenants')->insertGetId([
            'name' => 'Beta',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // ⚠️ AND THE MEMBERSHIP ROW TOO — the grant naming `pgsql_provisioning`
        // lists `tenants, tenant_users, users` together, and a membership row
        // for a workspace that is not the request's ACTIVE one is exactly the
        // insert the request connection's own RLS policy refuses.
        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => $tenantId,
            'user_id' => (int) $this->owner->id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return $tenantId;
    }

    /**
     * ⚠️ SEEDED AT SCALE, NOT ON THE DEV DEFAULTS. `TaskActivityFeed::PAGE` is
     * 40, so 45 distinct subjects fills a first page completely rather than
     * measuring a handful of rows and calling it representative — the trap
     * dev-docs/2026-09-06-pijuapp-work-surfaces.md §3.6 names by name. Shared
     * by the size test and the real-cursor paging tests, both of which need a
     * record that does not fit on one page.
     *
     * @param int $count
     * @return void
     */
    private function seedBulkBundles(int $count = 45): void
    {
        for ($i = 0; $i < $count; $i++) {
            $this->tasks->create($this->spaceId, ['title' => 'Bulk task ' . $i], (int) $this->owner->id);
        }
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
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
