<?php

namespace Tests\Feature;

use App\Http\Middleware\RemembersWorkspaceLens;
use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\Lens;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * Home, Focus, Plan my day, the spaces list and the record narrow to one
 * workspace on request, and to nothing by default — and the choice follows the
 * reader from one of them to the next.
 *
 * ⚠️ A FILTER, NOT A GUARD: the lens takes boards away from the set the
 * access rules already allowed, and is cleared before the page renders.
 */
class WorkspaceLensTest extends TestCase
{
    private User $person;
    private int $alpha;
    private int $beta;
    /** @var array<int, int> tenant id => the overdue task in it */
    private array $tasks = [];
    /** @var array<int, int> tenant id => the board that task is on */
    private array $boards = [];

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 181, 'name' => 'In Two Orgs', 'email' => 'two@example.test', 'password' => 'x'],
            // Whoever the record says did the other half of the work.
            ['id' => 183, 'name' => 'Somebody Else', 'email' => 'else@example.test', 'password' => 'x'],
        ]);
        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Org', ownerId: 181);
        $this->beta = $provisioner->workspace('Beta Org', ownerId: 181);
        $this->person = User::find(181);

        // An overdue task assigned to them in each workspace: both are
        // "needs you now" on Home.
        foreach ([$this->alpha => 'Alpha overdue', $this->beta => 'Beta overdue'] as $tenant => $title) {
            TenantContext::apply([$tenant], $tenant);
            $space = (int) DB::table('spaces')->insertGetId([
                'name' => $title . ' board', 'visibility' => 'private', 'owner_user_id' => 181, 'created_by' => 181,
                'created_at' => now(), 'updated_at' => now(),
            ]);
            DB::table('space_members')->insert([
                'space_id' => $space, 'user_id' => 181, 'role' => 'owner', 'created_by' => 181, 'created_at' => now(),
            ]);
            $task = (int) DB::table('tasks')->insertGetId([
                'space_id' => $space, 'title' => $title, 'created_by' => 181, 'assigned_to' => 181,
                'due_date' => Carbon::yesterday()->format('Y-m-d'), 'created_at' => now(), 'updated_at' => now(),
            ]);
            DB::table('space_links')->insert([
                'task_id' => $task, 'space_id' => $space, 'rank' => 'a0001',
                'is_home' => true, 'is_listed' => true, 'linked_at' => now(), 'linked_by' => 181,
            ]);
            // Something for the record to draw. Written here rather than by
            // completing the task, because these fixtures are DB::table()
            // inserts and no service ran to log one.
            //
            // ⚠️ TWO ROWS, AND THE SECOND IS SOMEBODY ELSE'S. `unseen()` counts
            // only what other people did — your own work is not news to you —
            // so a record made entirely of this reader's own acts would put the
            // rail's badge at 0 whatever the lens said, and the badge tests
            // below would pass for the wrong reason.
            DB::table('activity')->insert([
                ['task_id' => $task, 'user_id' => 181, 'event_type' => 'completed',
                    'space_id' => $space, 'created_at' => now()],
                ['task_id' => $task, 'user_id' => 183, 'event_type' => 'commented',
                    'space_id' => $space, 'created_at' => now()],
            ]);

            $this->tasks[$tenant] = $task;
            $this->boards[$tenant] = $space;
        }
    }

    private function home(string $query = '')
    {
        return $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->actingAs($this->person)->withSession(['active_tenant_id' => $this->alpha])
            ->get('/' . $query);
    }

    /**
     * ⚠️ THE TASK TITLES ARE READ OFF THE PROP NOW, NOT `assertSee()` —
     * verified before converting (2026-09-07): with `GET /` on Inertia (work
     * surfaces page 8) and no SSR bundle running in this suite, `#app`
     * renders empty and `assertSee('Alpha overdue')` was passing *only*
     * because that substring sits inside the escaped `data-page` JSON —
     * where it appears **twice over**, once as the overdue task's own
     * title in `needsYou.rows` and once as a substring of the SPACE named
     * "Alpha overdue board" in `boards.recent`. A bare `assertSee` could not
     * tell those apart and proved neither; `->where('needsYou.rows.*.title', …)`
     * says which one this test actually means. `app-rail-lens` and the pill's
     * own href are genuine Blade chrome (`app.partials.rail-workspace`,
     * rendered outside `#app`) and stay as `assertSee` — confirmed present
     * in the raw HTML independent of the JSON blob.
     */
    public function test_home_shows_every_workspace_by_default_with_a_pill_per_workspace(): void
    {
        $response = $this->home()->assertOk();

        // ⚠️ REPOINTED AT `chrome.rail.lens`, THE `app-rail-lens` BLADE CLASS
        // HAVING GONE WITH THE REST OF THE RAIL — see the docblock above this
        // method for why the task titles were already read off the prop
        // rather than `assertSee` before this change.
        $lens = $response->inertiaProps('chrome.rail.lens');
        $this->assertNotNull($lens, 'a reader in two workspaces gets the lens control');
        $this->assertFalse($lens['narrowed']);
        $this->assertContains('/?workspace=' . $this->beta, array_column($lens['options'], 'href'));

        $titles = array_column((array) $response->inertiaProps('needsYou.rows'), 'title');
        $this->assertContains('Alpha overdue', $titles);
        $this->assertContains('Beta overdue', $titles);
    }

    public function test_home_narrows_to_the_workspace_asked_for(): void
    {
        $response = $this->home('?workspace=' . $this->beta)->assertOk();

        $titles = array_column((array) $response->inertiaProps('needsYou.rows'), 'title');
        $this->assertContains('Beta overdue', $titles);
        $this->assertNotContains('Alpha overdue', $titles);

        $this->assertNull(Lens::current(), 'cleared before the page rendered');
    }

    public function test_an_workspace_that_is_not_theirs_is_ignored(): void
    {
        $response = $this->home('?workspace=999999')->assertOk();

        $titles = array_column((array) $response->inertiaProps('needsYou.rows'), 'title');
        $this->assertContains('Alpha overdue', $titles);
        $this->assertContains('Beta overdue', $titles);
    }

    /**
     * ⚠️ REPOINTED THOUGH IT WAS GREEN. `assertDontSee('app-rail-lens')`
     * passed against the React rail for the wrong reason: the class has not
     * appeared in any response since the Blade rail was deleted, whether or
     * not the reader has one workspace or ten — the assertion had stopped
     * being able to fail. `chrome.rail.lens` null is the actual rule:
     * `Chrome::lens()` returns null for anybody `Workspaces::several()` says
     * no to, before it ever builds an option.
     */
    public function test_a_person_in_one_workspace_gets_no_pills(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 182, 'name' => 'In One', 'email' => 'one@example.test', 'password' => 'x'],
        ]);
        $only = (new TenantProvisioner())->workspace('Only Org', ownerId: 182);

        $one = $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->actingAs(User::find(182))->withSession(['active_tenant_id' => $only]);

        $this->assertNull($one->get('/')->assertOk()->inertiaProps('chrome.rail.lens'));
        $this->assertNull($one->get('/activity')->assertOk()->inertiaProps('chrome.rail.lens'));
    }

    /**
     * ⚠️ A PAGE THAT CANNOT NARROW STILL DRAWS THE ROW, FIXED. Leaving it out
     * moved every destination under it by its own height between pages, so a
     * click aimed at one landed on the next. It offers no list and narrows no
     * pins — and `/trash` lists every workspace, so it says "All workspaces",
     * never the choice the session remembers (Beta), which it does not apply.
     */
    public function test_a_page_that_cannot_narrow_draws_the_lens_fixed_on_all_workspaces(): void
    {
        $lens = $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha, RemembersWorkspaceLens::SESSION_KEY => $this->beta])
            ->get('/trash')->assertOk()->inertiaProps('chrome.rail.lens');

        $this->assertTrue($lens['disabled']);
        $this->assertSame(__('app.home_all_workspaces'), $lens['said']);
        $this->assertSame(__('app.js.rail_workspace_fixed', ['name' => __('app.home_all_workspaces')]), $lens['tooltip']);
        $this->assertFalse($lens['narrowed']);
        $this->assertSame([], $lens['options']);
        $this->assertNull($lens['workspace']);
    }

    private function page(string $path)
    {
        return $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->actingAs($this->person)->withSession(['active_tenant_id' => $this->alpha])
            ->get($path);
    }

    public function test_focus_narrows_to_the_workspace_asked_for_and_keeps_it_on_skip(): void
    {
        // ⚠️ FOCUS IS REACT NOW (work surfaces page 3), so the task and the
        // "Show me another" href are PROPS, not markup — see
        // `App\Http\Controllers\FocusController::show()`.
        $wide = $this->page('/focus?workspace=' . $this->beta)->assertOk();
        $wide->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Focus')
            ->where('task.id', $this->tasks[$this->beta])
            ->where('lensNote.text', __('app.workspace_lens_narrowed', ['name' => 'Beta Org']))
            ->etc());

        // ⚠️ AND KEPT ON SKIP. `skipHref` is where "Show me another" goes, and
        // it is built from the same lens query `NarrowsToWorkspace` composed —
        // losing `workspace=` here would mean pressing past this task widens
        // the record back out to every workspace.
        $this->assertStringContainsString(
            'workspace=' . $this->beta,
            (string) $wide->inertiaProps()['skipHref']
        );

        $narrow = $this->page('/focus?workspace=' . $this->alpha)->assertOk();
        $narrow->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Focus')
            ->where('task.id', $this->tasks[$this->alpha])
            ->where('lensNote.text', __('app.workspace_lens_narrowed', ['name' => 'Alpha Org']))
            ->etc());

        $this->assertNull(Lens::current());
    }

    public function test_the_spaces_list_narrows_to_the_workspace_asked_for(): void
    {
        $wide = $this->page('/spaces')->assertOk()
            ->assertSee('Alpha overdue board')->assertSee('Beta overdue board');

        // ⚠️ REPOINTED AT `chrome.rail.lens`, THE `app-rail-lens` BLADE CLASS
        // HAVING GONE WITH THE REST OF THE RAIL.
        $lens = $wide->inertiaProps('chrome.rail.lens');
        $this->assertNotNull($lens);
        $this->assertContains('/spaces?workspace=' . $this->beta, array_column($lens['options'], 'href'));

        $narrow = $this->page('/spaces?workspace=' . $this->beta)->assertOk();
        $names = array_column($narrow->inertiaProps('spaces'), 'name');
        $this->assertContains('Beta overdue board', $names);
        $this->assertNotContains('Alpha overdue board', $names);
        // The global switcher remains a way to leave the selected workspace.
        $navigation = array_column($narrow->inertiaProps('chrome.spaceNavigation.spaces'), 'name');
        $this->assertContains('Alpha overdue board', $navigation);
        $this->assertContains('Beta overdue board', $navigation);

        $this->assertNull(Lens::current(), 'cleared before the page rendered');
    }

    public function test_the_spaces_list_keeps_the_workspace_across_its_own_controls(): void
    {
        // The order links, the archived toggle and the search box all carry
        // the choice; losing it on any one of them reads as the filter
        // resetting itself.
        // ⚠️ THE HREFS THE SERVER BUILT, NOT THE MARKUP, SINCE PAGE 5
        // (2026-09-06). `/spaces` answers Inertia and every one of its own
        // controls now travels as a finished `href` prop — precisely so that
        // the URL is composed in ONE place instead of in a Blade closure and
        // again in a browser. The hidden `<input name="workspace">` is gone
        // with the form: the search box hands its query to a `router.visit()`
        // of a URL the server already assembled.
        $props = $this->page('/spaces?workspace=' . $this->beta . '&q=Beta')->assertOk()->inertiaProps();

        $name = collect($props['sortTabs'])->firstWhere('key', 'name');

        $this->assertStringContainsString('workspace=' . $this->beta, (string) $name['href']);
        $this->assertStringNotContainsString('sort=', (string) $name['href']);
        $this->assertStringContainsString('q=Beta', (string) $name['href']);

        $this->assertStringContainsString('workspace=' . $this->beta, (string) $props['archive']['href']);
        $this->assertStringContainsString('archived=1', (string) $props['archive']['href']);

        // The clear-search link drops `q` and keeps everything else — losing
        // the workspace there would read as the filter resetting itself.
        $this->assertStringContainsString('workspace=' . $this->beta, (string) $props['clearHref']);
        $this->assertStringNotContainsString('q=Beta', (string) $props['clearHref']);
    }

    public function test_plan_my_day_narrows_and_its_stepper_keeps_the_choice(): void
    {
        $narrow = $this->page('/plan?workspace=' . $this->beta)->assertOk()->assertSee('Beta overdue');
        $this->assertStringNotContainsString('Alpha overdue', json_encode(array_diff_key($narrow->inertiaProps(), ['chrome' => true])));

        // ⚠️ REPOINTED AT `chrome.rail.lens`, THE `app-rail-lens` BLADE CLASS
        // HAVING GONE WITH THE REST OF THE RAIL.
        $lens = $narrow->inertiaProps('chrome.rail.lens');
        $this->assertNotNull($lens);
        $this->assertTrue($lens['narrowed']);
        $this->assertSame('Beta Org', $lens['said']);

        // ⚠️ NOT THE UNFILTERED PAGE ANY MORE. The choice above is remembered,
        // and a bare path is what RemembersWorkspaceLens fills back in.
        $this->page('/plan')->assertRedirect('/plan?workspace=' . $this->beta);

        $this->page('/plan?workspace=all')->assertRedirect('/plan');
        $this->page('/plan')->assertOk()->assertSee('Beta overdue')->assertSee('Alpha overdue');

        $this->page('/plan/head?workspace=' . $this->beta)->assertOk();
        $this->assertNull(Lens::current());
    }

    /**
     * ⚠️ THE RECORD IS THE PAGE THAT MOST NEEDS THIS, and it was the one page
     * spanning workspaces without it: the board picker answers "which of these
     * is ours" one board at a time, and a consultant in four workspaces read
     * four companies' history interleaved by the hour.
     */
    public function test_the_record_narrows_to_the_workspace_asked_for(): void
    {
        // ⚠️ THE RECORD IS REACT (work surfaces page 2), so the rows and the
        // rail's switcher are PROPS, not markup: the page's own `bundles` and
        // the shared `chrome.rail.lens` — see App\Services\Chrome::lens(), which
        // reads the route's `workspace.lens` middleware to decide to draw it.
        $wide = $this->page('/activity')->assertOk();
        $wide->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Activity')
            ->where('chrome.rail.lens.narrowed', false)
            ->etc());

        $this->assertStringContainsString('Alpha overdue', $this->titles($wide));
        $this->assertStringContainsString('Beta overdue', $this->titles($wide));
        $this->assertContains('/activity?workspace=' . $this->beta, $this->lensHrefs($wide));

        // The rows AND the board picker: a lens that took boards out of one
        // and left them in the other offers a filter that answers nothing.
        $narrow = $this->page('/activity?workspace=' . $this->beta)->assertOk();
        $narrow->assertInertia(fn (AssertableInertia $page) => $page
            ->where('chrome.rail.lens.narrowed', true)
            ->where('lensNote.text', __('app.workspace_lens_narrowed', ['name' => 'Beta Org']))
            ->etc());

        $this->assertStringContainsString('Beta overdue', $this->titles($narrow));
        $this->assertStringNotContainsString('Alpha overdue', json_encode(array_diff_key($narrow->inertiaProps(), ['chrome' => true])));

        $this->assertNull(Lens::current(), 'cleared before the page rendered');
    }

    public function test_the_record_inherits_the_choice_and_pages_under_it(): void
    {
        $this->page('/?workspace=' . $this->beta)->assertOk();

        $this->page('/activity')->assertRedirect('/activity?workspace=' . $this->beta);

        // ⚠️ AND THE SECOND SCREENFUL TOO. The page pages through ITSELF — an
        // Inertia partial reload of `/activity?workspace=…&cursor=…` asking for
        // `bundles` and `cursor` only — so the lens rides on the URL the page
        // already carries. The `/activity/rows` endpoint this test used to ask
        // is gone with the Blade page (work surfaces page 2).
        $version = (new \App\Http\Middleware\HandleInertiaRequests())->version($this->app['request']);

        $rows = $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->actingAs($this->person)->withSession(['active_tenant_id' => $this->alpha])
            ->withHeaders(array_filter([
                'X-Inertia' => 'true',
                'X-Inertia-Partial-Component' => 'App/Activity',
                'X-Inertia-Partial-Data' => 'bundles,cursor',
                'X-Inertia-Version' => $version,
            ]))
            ->get('/activity?workspace=' . $this->beta . '&cursor=' . urlencode('2030-01-01 00:00:00|999999'))
            ->assertOk()
            ->assertHeader('X-Inertia', 'true');

        $payload = json_encode($rows->json('props.bundles'));

        $this->assertStringContainsString('Beta overdue', $payload);
        $this->assertStringNotContainsString('Alpha overdue', $payload);
    }

    /**
     * What the rail's badge counts, through the product's own endpoint.
     *
     * @return int
     */
    private function badge(): int
    {
        return (int) $this->page('/activity/unseen')->assertOk()->json('count');
    }

    /**
     * ⚠️ A NARROWED RECORD MAY NOT CLAIM THE WHOLE ONE WAS SEEN, and the mark is
     * one `last_seen_at` per person with no workspace in it. Reading Beta's page
     * used to bury what Alpha did: marked read, never shown, and the only person
     * who would notice is the one who missed it.
     *
     * ⚠️ AND THE BADGE COUNTS WHAT PRESSING IT OPENS. Its own docblock says the
     * window floor exists to keep it "answerable by clicking it"; a count across
     * every workspace, on a rail whose Activity link redirects into one, breaks
     * that the same way a wrong floor would.
     */
    public function test_a_narrowed_record_neither_counts_nor_marks_the_others(): void
    {
        $this->assertSame(2, $this->badge(), 'one thing somebody else did in each workspace');

        $this->page('/activity?workspace=' . $this->beta)->assertOk();

        // Narrowed, so the badge is Beta's — which is the page the rail's own
        // Activity link now lands on, because the choice is remembered.
        $this->assertSame(1, $this->badge());

        // And Alpha's is still unseen: widening proves the narrowed visit did
        // not mark it. Without the guard this is 1 — Beta's, already read.
        $this->page('/activity?workspace=all')->assertRedirect('/activity');
        $this->assertSame(2, $this->badge());

        // The whole record, and now the mark is honest.
        $this->page('/activity')->assertOk();
        $this->assertSame(0, $this->badge());
    }

    /**
     * ⚠️ A BOARD BELONGS TO ONE WORKSPACE, so the pills may not carry `?space=`
     * across a change of workspace: the feed refuses a board outside the lens
     * and answers nothing, while the picker — narrowed with it — no longer holds
     * the option and falls back to "All boards". An empty page under a filter
     * no control on it admits to.
     */
    public function test_the_pills_drop_the_board_filter_and_keep_the_rest(): void
    {
        $page = $this->page('/activity?space=' . $this->boards[$this->alpha] . '&days=7')->assertOk();

        // The pills are the rail's, a React chrome drawn from `chrome.rail.lens`
        // (work surfaces page 2): the hrefs are props now, not markup.
        $hrefs = $this->lensHrefs($page);

        $this->assertContains('/activity?days=7&workspace=' . $this->beta, $hrefs);

        foreach ($hrefs as $href) {
            $this->assertStringNotContainsString('space=' . $this->boards[$this->alpha] . '&workspace=', $href);
        }
    }

    /**
     * Every subject title the record answered, in one string.
     *
     * @param \Illuminate\Testing\TestResponse $response
     * @return string
     */
    private function titles($response): string
    {
        return implode("\n", array_map(
            static fn (array $bundle): string => (string) ($bundle['subject']['title'] ?? ''),
            (array) $response->inertiaProps('bundles')
        ));
    }

    /**
     * The rail's workspace switcher hrefs, as `chrome.rail.lens.options` carries them.
     *
     * @param \Illuminate\Testing\TestResponse $response
     * @return list<string>
     */
    private function lensHrefs($response): array
    {
        return array_map(
            static fn (array $option): string => (string) ($option['href'] ?? ''),
            (array) $response->inertiaProps('chrome.rail.lens.options')
        );
    }

    public function test_the_choice_follows_the_reader_from_page_to_page(): void
    {
        // The rail's links are plain paths, so without the memory the filter
        // was lost on the first navigation away from the page that set it.
        $this->page('/?workspace=' . $this->beta)->assertOk();

        $this->page('/spaces')->assertRedirect('/spaces?workspace=' . $this->beta);
        $this->page('/focus')->assertRedirect('/focus?workspace=' . $this->beta);
        $this->page('/plan')->assertRedirect('/plan?workspace=' . $this->beta);

        $narrow = $this->page('/spaces?workspace=' . $this->beta)->assertOk();
        $names = array_column($narrow->inertiaProps('spaces'), 'name');
        $this->assertContains('Beta overdue board', $names);
        $this->assertNotContains('Alpha overdue board', $names);
    }

    public function test_all_workspaces_is_a_choice_and_is_what_clears_it(): void
    {
        $this->page('/spaces?workspace=' . $this->beta)->assertOk();

        // The pill is `?workspace=all`: a bare path would be filled straight back in.
        $this->page('/spaces?workspace=all')->assertRedirect('/spaces');

        $this->page('/spaces')->assertOk()
            ->assertSee('Alpha overdue board')->assertSee('Beta overdue board');

        // ⚠️ `/` IS INERTIA (work surfaces page 8) — see the docblock on
        // `test_home_shows_every_workspace_by_default_with_a_pill_per_workspace()`
        // for why the task titles are read off the prop rather than `assertSee`.
        $titles = array_column((array) $this->page('/')->assertOk()->inertiaProps('needsYou.rows'), 'title');
        $this->assertContains('Alpha overdue', $titles);
        $this->assertContains('Beta overdue', $titles);
    }

    public function test_the_redirect_keeps_the_page_s_own_state(): void
    {
        $this->page('/focus?workspace=' . $this->beta)->assertOk();

        // The search and the order on the spaces list, the day on Plan my day:
        // a redirect that dropped them would read as the page resetting.
        $this->page('/spaces?q=Beta')->assertRedirect('/spaces?q=Beta&workspace=' . $this->beta);
        $this->page('/plan?day=' . now()->format('Y-m-d'))
            ->assertRedirect('/plan?day=' . now()->format('Y-m-d') . '&workspace=' . $this->beta);
    }

    public function test_an_workspace_they_are_no_longer_in_is_forgotten_rather_than_followed(): void
    {
        // Nothing here may widen what is read: the remembered id is checked
        // against the membership list on every request.
        $response = $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->actingAs($this->person)
            ->withSession([
                'active_tenant_id' => $this->alpha,
                \App\Http\Middleware\RemembersWorkspaceLens::SESSION_KEY => 999999,
            ])
            ->get('/spaces');

        $response->assertOk()->assertSee('Alpha overdue board')->assertSee('Beta overdue board');
        $response->assertSessionMissing(\App\Http\Middleware\RemembersWorkspaceLens::SESSION_KEY);
    }

    public function test_the_new_board_dialog_opens_on_the_workspace_being_looked_at(): void
    {
        // A preselection in a picker, not a guard — the POST still validates
        // `tenant_id` against the membership list. Without it, creating a board
        // while looking at Beta offered Alpha, the default workspace.
        //
        // ⚠️ THE PICKER IS A PROP NOW, NOT A SERVER-RENDERED <select> (page 5,
        // 2026-09-06). It went from a browser-built menu, to a Blade `<select>`
        // marking one `selected`, to `createOptions.workspaceId` — which is
        // the same answer stated once rather than drawn. It rides an
        // `Inertia::optional()`, so it is asked for the way the dialog's own
        // open asks for it: a partial visit naming `createOptions`.
        $this->assertSame($this->beta, $this->workspaceTheDialogOpensOn('/spaces?workspace=' . $this->beta));

        $this->page('/spaces?workspace=all')->assertRedirect('/spaces');

        $this->assertSame($this->alpha, $this->workspaceTheDialogOpensOn('/spaces'));
    }

    /** The workspace `createOptions` preselects, fetched as the dialog fetches it. */
    private function workspaceTheDialogOpensOn(string $url): int
    {
        return (int) $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->withHeaders([
                'X-Inertia' => 'true',
                'X-Inertia-Partial-Component' => 'App/Spaces',
                'X-Inertia-Partial-Data' => 'createOptions',
                'X-Inertia-Version' => (new \App\Http\Middleware\HandleInertiaRequests())->version($this->app['request']),
            ])
            ->get($url)
            ->assertOk()
            ->json('props.createOptions.workspaceId');
    }
}
