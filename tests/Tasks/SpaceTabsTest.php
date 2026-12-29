<?php

namespace SentientOS\Tests\Tasks;

use App\Models\SavedView;
use App\Models\Space;
use App\Models\User;
use App\Services\SpaceTabStrip;
use App\Services\SpaceTabs;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\ViewPreference;
use App\Services\ViewState;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;
use App\Support\SpacePath;

/**
 * Which screens a board offers.
 *
 * Every board showed the same seven tabs. This is the board's own setting —
 * the OWNER's, seen by everybody who reads it, unlike the view preference and
 * the saved views beside it, which are the reader's.
 *
 * The cases here are the ones that fail SILENTLY if they are got wrong:
 *
 *  - `?view=notes` is dispatched BEFORE the view is resolved, straight into
 *    NoteController, so a gate placed after that branch leaves a hidden tab
 *    reachable by anybody with the URL and nothing on screen says so;
 *  - a stored view preference pointing at a tab that has since been turned off
 *    must fall back to the board AND LEAVE THE ROW ALONE, or turning the tab
 *    back on lands the reader somewhere they never chose;
 *  - a saved view naming a hidden screen must stop claiming the bare URL and
 *    must still be there afterwards.
 *
 * @see \App\Services\SpaceTabs
 * @see dev-docs/2026-09-02-pijuapp-gantt-and-per-board-views.md
 */
final class SpaceTabsTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;

    private User $owner;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();

        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();

        $tasks->create($this->spaceId, [
            'title' => 'Book the venue',
            'start_date' => Carbon::today()->format('Y-m-d'),
            'due_date' => Carbon::today()->addDays(6)->format('Y-m-d'),
        ], (int) $this->owner->id);
    }

    // ------------------------------------------------------------ the service

    /**
     * ⚠️ NO ROWS IS NOT AN EMPTY BOARD. It is a board nobody has configured,
     * and that means everything — a new tab has to be visible the day it ships,
     * not once each owner has found a setting they do not know exists.
     */
    public function test_a_board_nobody_has_configured_offers_everything(): void
    {
        $this->assertSame(
            SpaceTabs::DEFAULTS,
            app(SpaceTabs::class)->forSpace($this->spaceId)
        );
    }

    /**
     * ⚠️ THE BOARD FLIP'S HALF OF {@see SpaceTabs::REACT_VIEWS}, ASSERTED
     * THROUGH ITS ONLY PRODUCTION READER. `board`, `list`, `calendar` and
     * `timeline` were the last four Blade views a board offered; they crossed
     * together, so every tab the switcher draws is now an Inertia destination
     * and {@see SpaceTabStrip::for()} must say so for every one of them.
     *
     * ⚠️ AND TOGETHER IS THE POINT, WHICH IS WHY THIS ASSERTS ALL SEVEN
     * RATHER THAN THE FOUR THAT MOVED. A single tab left `false` draws an
     * `<a href>` out of a React screen — a wasted teardown — and a single tab
     * turned `true` too early draws a `<Link>` onto a Blade 200, which
     * `@inertiajs/core` answers by opening `#inertia-error-dialog` instead of
     * falling back to a document load. Neither shows up in any markup
     * assertion.
     *
     * ⚠️ `?view=trash` STAYS OUT OF BOTH CONSTANTS. It has answered Inertia
     * since Phase 2 and has never been one of the switcher's tabs, so there is
     * no tab whose flag it could be — pinned here so widening `REACT_VIEWS`
     * towards `array_keys(CATALOGUE)` cannot quietly invent one.
     */
    public function test_every_tab_the_switcher_draws_answers_an_inertia_visit(): void
    {
        $strip = SpaceTabStrip::for(
            $this->spaceId,
            SpacePath::for($this->spaceId, 'Gala'),
            [],
            'board'
        );

        $this->assertSame(
            array_keys(SpaceTabs::CATALOGUE),
            array_column($strip['items'], 'key'),
            'a board nobody has configured draws all seven, in catalogue order'
        );

        foreach ($strip['items'] as $item) {
            $this->assertTrue(
                $item['inertia'],
                '?view=' . $item['key'] . ' must answer an Inertia visit now the board has crossed'
            );
        }

        $this->assertNotContains('trash', SpaceTabs::REACT_VIEWS);
        $this->assertArrayNotHasKey('trash', SpaceTabs::CATALOGUE);
    }

    /** Off the calendar the Calendar tab reads the reader's last-used mode; its dropdown adds `cal=`. */
    public function test_the_calendar_tab_reads_the_last_used_mode_off_the_calendar(): void
    {
        $this->actingAs($this->owner);
        app(\App\Services\CalendarPreference::class)->remember((int) $this->owner->id, 'week', null);
        $url = SpacePath::for($this->spaceId, 'Gala');
        $calendar = fn (string $current): array => collect(SpaceTabStrip::for($this->spaceId, $url, [], $current)['items'])->firstWhere('key', 'calendar');

        $off = $calendar('list');
        $this->assertSame(__('app.calendar_week'), $off['label']);
        $this->assertSame('fas fa-calendar-week', $off['glyph']);
        $this->assertStringNotContainsString('cal=', $off['href'], 'the tab lands in the stored mode by itself');
        $this->assertSame($off['href'] . '&cal=day', $off['modes'][4]['href']);

        $this->assertSame(__('app.calendar'), $calendar('calendar')['label'], 'on the calendar its host draws the mode');
    }

    public function test_the_floor_cannot_be_stored_however_it_is_asked_for(): void
    {
        app(SpaceTabs::class)->set($this->spaceId, ['board', 'list', 'calendar', 'notes']);

        $this->assertSame(['notes'], app(SpaceTabs::class)->forSpace($this->spaceId));

        // And nothing for the three reached the table, which is the part that
        // matters: a row for `board` would be a row somebody could delete.
        $this->assertSame(
            ['notes'],
            DB::table('space_tabs')->where('space_id', $this->spaceId)->pluck('tab')->all()
        );
    }

    /**
     * ⚠️ THE TOMBSTONE. Turning every optional tab off leaves no rows, and no
     * rows is what a board nobody has touched looks like — so without a marker
     * the board comes back with all four on and the setting reads as not
     * saving at all.
     */
    public function test_turning_everything_off_stays_off(): void
    {
        app(SpaceTabs::class)->set($this->spaceId, []);

        $this->assertSame([], app(SpaceTabs::class)->forSpace($this->spaceId));
        $this->assertSame(
            1,
            DB::table('space_tabs')->where('space_id', $this->spaceId)->count(),
            'Nothing was written, so the next read cannot tell this from an unconfigured board.'
        );
    }

    public function test_a_stored_tab_the_product_no_longer_draws_is_dropped(): void
    {
        app(SpaceTabs::class)->set($this->spaceId, ['notes']);

        DB::table('space_tabs')->insert([
            'space_id' => $this->spaceId,
            'tab' => 'burndown',
            'position' => 9,
        ]);

        $this->assertSame(['notes'], app(SpaceTabs::class)->forSpace($this->spaceId));
    }

    // -------------------------------------------------------------- the pages

    public function test_a_hidden_tab_leaves_the_switcher(): void
    {
        $withIt = $this->board();
        $this->assertStringContainsString('view=timeline', $withIt);

        app(SpaceTabs::class)->set($this->spaceId, ['notes', 'files', 'activity']);

        $this->assertStringNotContainsString('view=timeline', $this->board());
    }

    /**
     * ⚠️ A REDIRECT, NOT A 404. The link is valid and the board is real; "not
     * found" says the board is gone. Nor a silent fall-through, which reads as
     * the link being broken.
     */
    public function test_a_link_to_a_hidden_view_lands_on_the_board(): void
    {
        app(SpaceTabs::class)->set($this->spaceId, ['notes', 'files', 'activity']);

        $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=timeline')
            ->assertRedirect(SpacePath::for($this->spaceId, 'Gala'));
    }

    /**
     * ⚠️ THE ONE THAT FAILS SILENTLY. Notes, Files and the record are dispatched
     * into another controller ABOVE the view resolution, so a gate written one
     * branch too low hides the tab and leaves the page reachable.
     */
    public function test_the_three_errand_tabs_are_gated_above_their_own_branch(): void
    {
        app(SpaceTabs::class)->set($this->spaceId, ['timeline']);

        foreach (['notes', 'files', 'activity'] as $tab) {
            $this->actingAs($this->owner)
                ->get('/spaces/' . $this->spaceId . '?view=' . $tab)
                ->assertRedirect(SpacePath::for($this->spaceId, 'Gala'), "?view={$tab} is still reachable.");
        }
    }

    public function test_the_floor_is_reachable_whatever_is_stored(): void
    {
        app(SpaceTabs::class)->set($this->spaceId, []);

        foreach (['list', 'calendar'] as $view) {
            $this->actingAs($this->owner)
                ->get('/spaces/' . $this->spaceId . '?view=' . $view)
                ->assertStatus(200);
        }

        $this->actingAs($this->owner)->get('/spaces/' . $this->spaceId)->assertStatus(200);
    }

    // -------------------------------------------------------- the other seams

    /**
     * ⚠️ AND THE ROW IS LEFT ALONE. Turning the tab back on must put the reader
     * back where they were; "correcting" the stored view on read destroys the
     * only record of it, silently, on a request made to look at something else.
     */
    /**
     * ⚠️ CONVERTED FOR THE BOARD FLIP. `tasks-timeline-scroll`/`tasks-board`
     * were the Blade partials' own wrapper classes; the same fact is now the
     * top-level `view` prop {@see \App\Http\Controllers\SpaceController::show()}
     * resolves and sends unconditionally.
     */
    public function test_a_stored_preference_for_a_hidden_view_falls_back_without_being_rewritten(): void
    {
        app(ViewPreference::class)->remember((int) $this->owner->id, $this->spaceId, 'timeline');
        app(SpaceTabs::class)->set($this->spaceId, ['notes']);

        // A bare URL: the request names no view, so the preference is the whole
        // answer — and it must not answer with the hidden one.
        $props = $this->actingAs($this->owner)->get('/spaces/' . $this->spaceId)
            ->assertStatus(200)->inertiaProps();

        $this->assertSame('board', $props['view'], 'a preference naming a hidden view must fall back to the floor.');

        $this->assertSame(
            'timeline',
            DB::table('view_preferences')
                ->where('user_id', $this->owner->id)
                ->where('space_id', $this->spaceId)
                ->value('view'),
            'The stored preference was rewritten, so turning the tab back on has lost it.'
        );

        // Put it back, and the reader is where they left off.
        app(SpaceTabs::class)->set($this->spaceId, SpaceTabs::DEFAULTS);

        $this->assertSame(
            'timeline',
            $this->actingAs($this->owner)->get('/spaces/' . $this->spaceId)->assertStatus(200)->inertiaProps('view')
        );
    }

    /**
     * A starred saved view answers a bare board URL. Naming a hidden screen, it
     * must stop — and must still be there when the tab comes back.
     *
     * ⚠️ CONVERTED: `tasks-timeline-scroll` is `view` again (see the previous
     * test); `is-unavailable` was the picker row's own class, and the fact
     * behind it is `toolbarChrome.savedViews.rows[].unavailable` — kept `true`
     * with `href: null` rather than the row disappearing —
     * {@see \App\Services\Mine\MineScreen::savedViewsChrome()}'s own docblock
     * ("a saved view is work somebody did, and a setting being toggled is not
     * a reason to delete it").
     */
    public function test_a_saved_view_naming_a_hidden_screen_stops_claiming_the_bare_url(): void
    {
        SavedView::create([
            'space_id' => $this->spaceId,
            'user_id' => (int) $this->owner->id,
            'name' => 'The plan',
            'view' => 'timeline',
            'state' => ViewState::canonical([]),
            'is_default' => true,
        ]);

        $this->assertSame(
            'timeline',
            $this->actingAs($this->owner)->get('/spaces/' . $this->spaceId)->assertStatus(200)->inertiaProps('view')
        );

        app(SpaceTabs::class)->set($this->spaceId, ['notes']);

        $props = $this->actingAs($this->owner)->get('/spaces/' . $this->spaceId)
            ->assertStatus(200)->inertiaProps();

        $this->assertNotSame('timeline', $props['view'], 'the hidden view must stop claiming the bare URL.');

        // Still on file, and still in the picker — the row is work somebody
        // did, and a tab being toggled is not a reason to delete it.
        $this->assertSame(1, SavedView::query()->where('space_id', $this->spaceId)->count());

        $saved = collect($props['savedViews'])->firstWhere('name', 'The plan');
        $this->assertNotNull($saved, 'the row must still be offered in the picker.');

        $chrome = collect($props['toolbarChrome']['savedViews']['rows'])->firstWhere('id', $saved['id']);
        $this->assertNotNull($chrome);
        $this->assertTrue($chrome['unavailable']);
        $this->assertNull($chrome['href'], 'a row naming a hidden screen must not be a pressable link.');
    }

    // ------------------------------------------------------------ the endpoint

    public function test_only_an_owner_may_change_them(): void
    {
        $other = $this->admin('other', ['module_tasks_view', 'module_tasks_edit']);
        $this->spaces->addMember(
            Space::findOrFail($this->spaceId),
            (int) $other->id,
            'editor',
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->actingAs($other)
            ->postJson('/spaces/' . $this->spaceId . '/tabs', ['tabs' => ['notes']])
            ->assertStatus(403);

        $this->assertSame(SpaceTabs::DEFAULTS, app(SpaceTabs::class)->forSpace($this->spaceId));

        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/tabs', ['tabs' => ['notes']])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'tabs' => ['notes']]);
    }

    /**
     * ⚠️ NOT ON A PERSONAL BOARD, which is reachable at two paths — /mine and
     * /{id} — of which only the second consults this setting. A control that
     * worked down one and silently not the other is worse than none.
     */
    public function test_a_personal_board_has_no_tabs_to_set(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);
        $this->access->flush();

        $this->actingAs($this->owner)
            ->postJson('/spaces/' . (int) $personal->id . '/tabs', ['tabs' => ['notes']])
            ->assertStatus(403);
    }

    // ------------------------------------------------------------------ helpers

    private function board(array $query = []): string
    {
        $url = '/spaces/' . $this->spaceId . ($query === [] ? '' : '?' . http_build_query($query));

        return $this->actingAs($this->owner)->get($url)->assertStatus(200)->getContent();
    }
}
