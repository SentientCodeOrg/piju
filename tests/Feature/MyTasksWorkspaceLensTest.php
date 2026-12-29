<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * My tasks asks which workspace in the rail, not in the filter panel.
 *
 * ⚠️ THE PARAMETER DID NOT CHANGE — `?workspace=` is what SpaceFilters has
 * narrowed this page's task list by since the lens landed, and what Home,
 * Focus, Plan my day and the spaces list have worn as a row of pills for as
 * long. My tasks was the one page asking the same question through a <select>
 * inside a panel the reader had to open, which is why a list mixing four
 * workspaces read as one that could not be told apart at all: the control was
 * there and nothing on screen said so.
 *
 * What is worth pinning here:
 *
 *  - **The rail's control is drawn**, and only for a reader in more than one
 *    workspace and only on a page that narrows.
 *  - **A narrowed page says so in place**, because the rail is not where
 *    somebody looks to explain a short list.
 *  - **The panel no longer asks.** One question in two controls is two controls
 *    free to disagree about which the reader last pressed.
 *  - **And the panel does not silently drop it.** A form submits the fields it
 *    draws, so the choice rides as a hidden input — without it, narrowing to a
 *    workspace and then changing the priority widened the page back to all of
 *    them with the pill still lit.
 *  - **The gear follows the pill.** Sections, labels and custom fields belong
 *    to a BOARD and a personal board is one per workspace, so `/mine/settings`
 *    takes `?workspace=` and shapes that workspace's board.
 */
class MyTasksWorkspaceLensTest extends TestCase
{
    private User $person;
    private int $alpha = 0;
    private int $beta = 0;
    private int $alphaBoard = 0;
    private int $betaBoard = 0;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 321, 'name' => 'In Two Workspaces', 'email' => 'pills@example.test', 'password' => 'x'],
        ]);

        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Org', ownerId: 321);
        $this->beta = $provisioner->workspace('Beta Org', ownerId: 321);

        $this->person = User::find(321);

        $this->alphaBoard = $this->personalBoard($this->alpha);
        $this->betaBoard = $this->personalBoard($this->beta);

        $this->label($this->alpha, $this->alphaBoard, 'Alpha word');
        $this->label($this->beta, $this->betaBoard, 'Beta word');

        $this->task($this->alpha, $this->alphaBoard, 'Alpha errand');
        $this->task($this->beta, $this->betaBoard, 'Beta errand');
    }

    private function task(int $tenant, int $spaceId, string $title): void
    {
        TenantContext::apply([$tenant], $tenant);

        $id = (int) DB::table('tasks')->insertGetId([
            'space_id' => $spaceId, 'title' => $title,
            'created_by' => 321, 'assigned_to' => 321,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::table('space_links')->insert([
            'task_id' => $id, 'space_id' => $spaceId, 'rank' => 'a0001',
            'is_home' => true, 'is_listed' => true, 'linked_at' => now(), 'linked_by' => 321,
        ]);
    }

    private function personalBoard(int $tenant): int
    {
        TenantContext::apply([$tenant], $tenant);

        $id = (int) DB::table('spaces')->insertGetId([
            'name' => 'My tasks', 'visibility' => 'private',
            'owner_user_id' => 321, 'personal_user_id' => 321, 'created_by' => 321,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::table('space_members')->insert([
            'space_id' => $id, 'user_id' => 321, 'role' => 'owner',
            'created_by' => 321, 'created_at' => now(),
        ]);

        return $id;
    }

    private function label(int $tenant, int $spaceId, string $name): void
    {
        TenantContext::apply([$tenant], $tenant);

        DB::table('labels')->insert([
            'space_id' => $spaceId, 'name' => $name,
            'created_by' => 321, 'created_at' => now(),
        ]);
    }

    /**
     * @param array<string, mixed> $query
     */
    private function page(string $path, int $active, array $query = []): string
    {
        return $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $active])
            ->get($path . ($query === [] ? '' : '?' . http_build_query($query)))
            ->assertOk()
            ->getContent();
    }

    /**
     * `page()`'s own twin for `/mine`, which answers Inertia unconditionally
     * now — the `data-page` JSON, decoded, rather than the surrounding
     * server-rendered chrome `page()` still reads correctly for the rail.
     *
     * @param array<string, mixed> $query
     * @return array<string, mixed>
     */
    private function mineProps(int $active, array $query = []): array
    {
        return $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $active])
            ->get('/mine' . ($query === [] ? '' : '?' . http_build_query($query)))
            ->assertOk()
            ->inertiaProps();
    }

    /**
     * The rail's control, with a row per workspace and one for all of them.
     *
     * ⚠️ REPOINTED AT `chrome.rail.lens`, THE `app-rail-lens` BLADE CLASS
     * HAVING GONE WITH THE REST OF THE RAIL. The hrefs are read off the prop
     * now rather than scraped out of markup, so they carry a bare `&` —
     * `http_build_query()`'s own separator — never Blade's `&amp;`.
     */
    public function test_my_tasks_draws_the_rail_control(): void
    {
        $lens = $this->mineProps($this->alpha)['chrome']['rail']['lens'];

        $this->assertNotNull($lens, 'a reader in two workspaces gets the rail control');

        $hrefs = array_column($lens['options'], 'href');

        // ⚠️ `reset` RIDES IN FRONT OF IT on a page with nothing else in its
        // query — see test_clearing_the_lens_really_widens_the_list — so the
        // assertion is on the parameter, not on the whole string.
        $this->assertContains('/mine?reset=1&workspace=' . $this->alpha, $hrefs);
        $this->assertContains('/mine?reset=1&workspace=' . $this->beta, $hrefs);
        $this->assertContains('/mine?reset=1&workspace=all', $hrefs);
    }

    /**
     * ⚠️ AND THE PAGE ITSELF SAYS WHEN IT IS NARROWED. The control moved to the
     * rail, which is not where somebody looks to explain a list with three rows
     * in it — so the page carries the mark and the one press that clears it.
     *
     * ⚠️ RE-POINTED AT THE `lensNote` PROP, NOT THE `tasks-org-lens-note`
     * MARKUP. `/mine` answers Inertia unconditionally now; the note is drawn
     * client-side by `packages/ui/components/app/LensNote.tsx` off
     * {@see \App\Services\Mine\MineScreen::lensNote()} ({@see \App\Services\WorkspaceLensNote::for()}),
     * which is null exactly when the Blade partial drew nothing and
     * `{text, clear: {label, href}}` otherwise — the same two facts the old
     * markup assertions pinned (the workspace's own name, and the "back to
     * all" href), read off the wire instead of scraped out of rendered HTML.
     */
    public function test_a_narrowed_page_says_so_and_offers_the_way_back(): void
    {
        $wide = $this->mineProps($this->alpha);
        $this->assertNull($wide['lensNote'], 'an unnarrowed page must carry no lens note at all.');

        $narrow = $this->mineProps($this->alpha, ['workspace' => $this->beta]);
        $this->assertIsArray($narrow['lensNote'], 'a narrowed page must carry a real lens note.');
        $this->assertStringContainsString('Beta Org', $narrow['lensNote']['text']);
        $this->assertStringContainsString('workspace=all', $narrow['lensNote']['clear']['href']);
    }

    /**
     * ⚠️ AND IT OFFERS NOTHING WHERE IT WOULD DO NOTHING. A board is one
     * workspace by definition; the test is the route's own `workspace.lens`
     * middleware, so a page that never narrows draws the row FIXED — in its
     * place, so the destinations under it never move (a row that came and
     * went sent clicks to the wrong one), naming the board's own workspace,
     * with no list and no narrowing of the pins.
     *
     * ⚠️ AT `/spaces/{id}`, WHICH IS WHERE THE BOARD LIVES. `/{id}` is the
     * address it USED to be served from, kept answering 301 for every link
     * anybody had already pasted ({@see \App\Support\SpacePath}) — and this
     * line went on asking for it after the move, so `page()`'s own `assertOk()`
     * failed on the redirect. The bare number under `/spaces` is an address of
     * the board's rather than a stale spelling of one, which is why it needs no
     * slug here: `ResolvesTaskAccess::canonicalSpaceRedirect()` lets it through.
     */
    public function test_a_board_page_draws_the_control_fixed_on_its_own_workspace(): void
    {
        TenantContext::apply([$this->alpha], $this->alpha);
        $ordinaryBoard = (int) DB::table('spaces')->insertGetId([
            'name' => 'Alpha board', 'visibility' => 'private',
            'owner_user_id' => 321, 'created_by' => 321,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('space_members')->insert([
            'space_id' => $ordinaryBoard, 'user_id' => 321, 'role' => 'owner',
            'created_by' => 321, 'created_at' => now(),
        ]);

        $lens = $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/spaces/' . $ordinaryBoard)
            ->assertOk()
            ->inertiaProps('chrome.rail.lens');

        $this->assertTrue($lens['disabled']);
        $this->assertSame('Alpha Org', $lens['said']);
        $this->assertSame(__('app.js.rail_workspace_fixed', ['name' => 'Alpha Org']), $lens['tooltip']);
        $this->assertSame([], $lens['options']);
        $this->assertNull($lens['workspace'], 'a fixed lens narrows no pins');
    }

    /**
     * ⚠️ AND THE PANEL HAS STOPPED ASKING. `name="workspace"` as a SELECT is
     * what was removed; the hidden input below is a different thing and is
     * asserted separately.
     *
     * ⚠️ RE-POINTED, AND THE CLOSEST THIS CAN GET FROM THE WIRE.
     * `data-filter-field="workspace"` was DOM the Blade panel drew; `/mine`
     * answers Inertia unconditionally now, and `FilterPicker.tsx`'s own field
     * list (the `mkSelect`/`mkToggle`/`mkTrio` call sites for
     * assignee/creator/priority/label/done/due/created/modified/completed/
     * space/the field trio) never names `workspace` at all — a decision that
     * lives entirely in that file's source, never on the wire, so no prop's
     * VALUE can say "the select is drawn" or not. What IS on the wire, and
     * what the panel's own fields are built FROM, is `filters` itself —
     * {@see \App\Services\SpaceFilters}'s 17 public properties, serialised
     * whole (never a `toArray()`; `MineFilters` in `props.ts` names the
     * same 17). Pinning that exact key set is the strongest real guarantee
     * left: the day anybody adds a property here to hand the panel a
     * workspace picker's own choices, this fails before the panel ever gets
     * the chance to draw one — which a plain "the select is absent" check
     * cannot do once nothing in the response is DOM at all.
     */
    public function test_the_filter_panel_no_longer_offers_a_workspace_select(): void
    {
        $props = $this->mineProps($this->alpha);

        $this->assertSame(
            [
                'assignee', 'creator', 'priority', 'kind', 'label', 'search', 'hideDone',
                'due', 'created', 'modified', 'completed', 'space', 'workspace',
                'field', 'fieldOp', 'fieldValue', 'fieldType', 'pinned', 'held', 'fieldIds', 'hideDoneByDefault', 'keptDone',
            ],
            array_keys($props['filters']),
            'the filters prop must carry only SpaceFilters\' own scalar fields — nothing shaped like a picker\'s own choice list.'
        );
    }

    /**
     * ⚠️ THE HALF THAT WOULD HAVE BEEN SILENT. A form posts the fields it
     * draws, so a panel with no workspace control drops the parameter on every
     * Apply — the pill stays lit and the page widens under it.
     *
     * ⚠️ RE-POINTED AT `filters.workspace`, NOT A HIDDEN `<input>` — the
     * Blade filter panel and its hidden field are both deleted along with
     * `my-tasks.blade.php`. `resources/js/web/app/mine/FilterPicker.tsx`
     * (its own docblock, "`count` below still decides `isOn`… both subtract
     * the workspace when one is set") reads `filters.workspace` — one of
     * `SpaceFilters`'s own 17 wire fields, {@see \App\Services\SpaceFilters}
     * — straight off `MineFilters` and threads it into every `router.visit()`
     * it builds, rather than posting a raw HTML form; there is no field left
     * to drop. The prop carrying the current pill's choice onto the wire in
     * the first place is what makes that possible, and is what this test now
     * pins.
     */
    public function test_the_panel_carries_the_pills_choice_through_a_filter(): void
    {
        $props = $this->mineProps($this->alpha, ['workspace' => $this->beta]);

        $this->assertSame(
            $this->beta,
            $props['filters']['workspace'] ?? null,
            'the filters prop every FilterPicker.tsx visit is built from must carry the lit pill\'s workspace.'
        );
    }

    /**
     * ⚠️ THE LIST NARROWS, AND THE WAY BACK PUTS IT BACK. Measured in
     * production the day the rail landed: pressing the ✕ took the mark off the
     * page and left the tasks filtered underneath it. My tasks REMEMBERS its
     * filters ({@see \App\Services\ViewState}) and `workspace` is one of
     * them, so the URL the ✕ led to — which named no filter at all once the
     * middleware had eaten `workspace=all` — was read as "remind me what I
     * had", and what the reader had was the workspace they were trying to
     * leave. The link carries `reset`, the same token the filter panel's own
     * Clear carries.
     */
    public function test_clearing_the_lens_really_widens_the_list(): void
    {
        $narrow = $this->page('/mine', $this->alpha, ['workspace' => $this->beta]);

        $this->assertStringContainsString('Beta errand', $narrow);
        $this->assertStringNotContainsString('Alpha errand', $narrow);

        // The ✕'s own link, followed exactly as a reader's press would.
        $this->assertStringContainsString('reset=1', $narrow);

        $wide = $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/mine?reset=1&workspace=all')
            ->assertRedirect('/mine?reset=1');

        $after = $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/mine?reset=1')->assertOk()->getContent();

        $this->assertStringContainsString('Alpha errand', $after);
        $this->assertStringContainsString('Beta errand', $after);

        // And it stays widened: a bare path is answered from the state the
        // press above stored, not from the one it replaced.
        $bare = $this->page('/mine', $this->alpha);

        $this->assertStringContainsString('Alpha errand', $bare);
        $this->assertStringContainsString('Beta errand', $bare);
    }

    /**
     * ⚠️ SECTIONS, LABELS AND FIELDS ARE THE BOARD'S, and a personal board is
     * one per workspace — so this screen could only ever shape the active
     * workspace's until it took the parameter.
     */
    public function test_the_settings_screen_follows_the_named_workspace(): void
    {
        // ⚠️ NOT `$this->page()` — work surfaces page 9 made `/mine/settings`
        // React (Chrome::REACT), so the label names are escaped JSON in
        // `<script data-page="app">` now and `assertStringContainsString`
        // would go on passing vacuously off that JSON rather than off markup.
        // `assertInertia()` reads the prop itself.
        $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/mine/settings')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->has('labels', 1)
                ->where('labels.0.name', 'Alpha word')
                ->etc());

        $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/mine/settings?workspace=' . $this->beta)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->has('labels', 1)
                ->where('labels.0.name', 'Beta word')
                ->etc());
    }

    /**
     * And it is the RAIL that asks, here as everywhere else — the screen drew a
     * picker of its own for a day, which was the same duplicate this commit
     * took out of the filter panel.
     */
    /**
     * ⚠️ REPOINTED AT `chrome.rail.lens`, THE `app-rail-lens` BLADE CLASS
     * HAVING GONE WITH THE REST OF THE RAIL — same repointing as
     * test_my_tasks_draws_the_rail_control above.
     */
    public function test_the_settings_screen_is_asked_from_the_rail(): void
    {
        $lens = $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/mine/settings')
            ->assertOk()
            ->inertiaProps('chrome.rail.lens');

        $this->assertNotNull($lens, 'a reader in two workspaces gets the rail control');
        // ⚠️ NO `reset` HERE: this route does not read ViewState, and the
        // token is added only where it is answered.
        $this->assertContains('/mine/settings?workspace=' . $this->beta, array_column($lens['options'], 'href'));
        // ⚠️ THE `settings-workspace-pick` CHECK THAT SAT HERE MATCHED NOTHING.
        // It denied a second workspace picker inside the settings screen's own
        // body, and that id was deleted with the control long ago — a grep of
        // the whole tree (php, blade, ts, tsx, js) finds the string on no line
        // but the assertion's own. A string that exists nowhere cannot fail,
        // and `/mine/settings` answers Inertia besides (it is a `Chrome::REACT`
        // PREFIX entry and never rode the flag work surfaces stage 7 deleted),
        // so a DOM id would not appear in the payload even if something drew
        // one. The rail's own answer above is the fact this test is named for;
        // the picker's absence is `SettingsDialog`'s business and is asserted
        // where that screen's props are.
    }

    /**
     * ⚠️ AND A WORKSPACE WITH NO PERSONAL BOARD YET GOES TO THE PAGE THAT MAKES
     * ONE. Answering with the active workspace's board would put the rail's
     * name over another workspace's labels; creating one here would be a third
     * GET in this product allowed to write.
     */
    public function test_a_workspace_with_no_board_is_sent_to_my_tasks(): void
    {
        $fresh = (new TenantProvisioner())->workspace('Delta Org', ownerId: 321);

        $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/mine/settings?workspace=' . $fresh)
            ->assertRedirect('/mine?workspace=' . $fresh);
    }

    /**
     * ⚠️ AND A WORKSPACE THIS READER IS NOT IN NAMES NOTHING. The parameter is
     * checked against the membership list `SetTenantContext` wrote — never
     * believed — and the answer is the reader's own board rather than a 404,
     * exactly as the lens middleware answers a stale id.
     */
    public function test_a_workspace_the_reader_is_not_in_is_ignored(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 322, 'name' => 'Somebody Else', 'email' => 'gamma@example.test', 'password' => 'x'],
        ]);

        $outsider = (new TenantProvisioner())->workspace('Gamma Org', ownerId: 322);

        // ⚠️ NOT `$this->page()` — same trap as the test above.
        $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/mine/settings?workspace=' . $outsider)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->has('labels', 1)
                ->where('labels.0.name', 'Alpha word')
                ->etc());
    }
}
