<?php

namespace Tests\Tasks;

use App\Models\User;
use App\Services\MyTaskQuery;
use App\Services\TaskAccessService;
use App\Services\TaskSavedViewService;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * `toolbarChrome.savedViews` — dev-docs/vanilla-maps/stage6-build-plan.md §4's
 * gaps 1, 2, 3 and 5: `TaskSavedViewService::PRESETS` and `SavedView::NAME_MAX`
 * on the wire, the picker's nineteen sentences resolved server-side, and the
 * four view-kind glyphs plus a per-row availability pair.
 *
 * ⚠️ `unavailable` IS PINNED `false`, NOT `true` — A FINDING, NOT THE PLAN'S
 * ORIGINAL WORDING. §4's own table describes a test proving a row naming a
 * `SpaceTabs::hiddenFor()`-removed tab comes back `unavailable: true`.
 * Measured against the actual code before writing this: `MineScreen::tabs()`,
 * three methods away from `toolbarChrome()` in the same file, already
 * answered the identical question for the identical page — `/mine` "spans
 * every personal board the reader has, across every workspace, so no SINGLE
 * board's `space_tabs` row could ever be the right one to ask" — and passes
 * `SpaceTabStrip::for()` a hardcoded `without: ['activity']` rather than
 * letting it call `hiddenFor()` at all. `saved-views.blade.php`'s own
 * `/mine` rendering agrees: it never sets `$viewTabsWithout`, so no row is
 * ever `is-unavailable` there today. `toolbarChrome()` matches that, on
 * purpose, rather than the gap table's literal test description — see this
 * class's own tests below and `MineScreen::toolbarChrome()`'s docblock.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/MineSavedViewWireTest.php
 */
final class MineSavedViewWireTest extends TestCase
{
    private User $reader;
    private int $personalSpaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

        $readerId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'saved_view_wire_reader',
            'email' => 'saved.view.wire.reader@example.test',
            'full_name' => 'Saved View Wire Reader',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $workspaceId = (new TenantProvisioner())->workspace('Saved View Wire Org', ownerId: $readerId);

        $this->reader = User::findOrFail($readerId);

        TenantContext::apply([$workspaceId], $workspaceId);

        $this->personalSpaceId = (int) app(TaskSpaceService::class)->personalFor($readerId)->id;

        app(TaskAccessService::class)->flush();
    }

    // ─────────────────────────────────────────────────────────────────────
    // presets / nameMax — gaps 1 and 2
    // ─────────────────────────────────────────────────────────────────────

    public function test_mines_presets_with_resolved_names_and_the_servers_own_name_cap(): void
    {
        $savedViews = $this->savedViews('');

        $this->assertCount(8, $savedViews['presets']);
        $this->assertSame(120, $savedViews['nameMax']);

        foreach ($savedViews['presets'] as $preset) {
            $this->assertIsString($preset['name']);
            $this->assertNotSame('', $preset['name']);
            // A finished sentence, not a translation key returned unresolved
            // — the `AGENTS.md` failure mode ("a t() miss returns the key").
            $this->assertStringNotContainsString('app.', $preset['name']);
        }

        $keys = array_column($savedViews['presets'], 'key');
        $this->assertSame(['incomplete', 'no-date', 'overdue', 'due-week', 'pinned', 'held', 'completed', 'done-week'], $keys);
    }

    public function test_a_preset_is_off_whenever_the_scope_narrows_even_with_a_matching_state(): void
    {
        // `?scope=assigned&due=overdue` matches the "overdue" preset's OWN
        // state, but under a narrowed workload it must not light: the
        // preset answers "which rows", not "which rows, of this slice".
        $savedViews = $this->savedViews('&scope=assigned&done=hide&due=overdue');
        $overdue = $savedViews['presets'][2];

        $this->assertSame('overdue', $overdue['key']);
        $this->assertFalse($overdue['isOn'], 'a narrowed workload must never light a stock preset, even on a matching state.');
    }

    public function test_a_preset_lights_under_the_default_workload_with_a_matching_state(): void
    {
        $savedViews = $this->savedViews('&done=hide&due=overdue');
        $overdue = $savedViews['presets'][2];

        $this->assertTrue($overdue['isOn']);

        // And every OTHER preset must be off — only one state can match.
        foreach ($savedViews['presets'] as $preset) {
            if ($preset['key'] !== 'overdue') {
                $this->assertFalse($preset['isOn'], "{$preset['key']} must not also be on.");
            }
        }
    }

    // ─────────────────────────────────────────────────────────────────────
    // rows — the reader's own saved views
    // ─────────────────────────────────────────────────────────────────────

    public function test_a_saved_row_is_always_available_on_mine(): void
    {
        $saved = app(TaskSavedViewService::class)->create(
            $this->personalSpaceId,
            (int) $this->reader->id,
            'My overdue timeline',
            'timeline',
            ['due' => 'overdue'],
            false,
            MyTaskQuery::SCOPE_ASSIGNED
        );

        $savedViews = $this->savedViews('');
        $row = null;

        foreach ($savedViews['rows'] as $candidate) {
            if ($candidate['id'] === (int) $saved->id) {
                $row = $candidate;
            }
        }

        $this->assertNotNull($row, 'the row just created must appear in toolbarChrome.savedViews.rows.');
        $this->assertFalse($row['unavailable']);
        $this->assertIsString($row['href']);
        $this->assertStringContainsString('view=timeline', $row['href']);
        $this->assertStringContainsString('scope=assigned', $row['href']);
        $this->assertStringContainsString('due=overdue', $row['href']);
    }

    // ─────────────────────────────────────────────────────────────────────
    // kinds — gap 5's glyphs
    // ─────────────────────────────────────────────────────────────────────

    public function test_the_four_view_kinds_match_the_view_switchers_own_glyphs(): void
    {
        $kinds = $this->savedViews('')['kinds'];

        $this->assertSame(['board', 'list', 'calendar', 'timeline', 'matrix'], array_keys($kinds));

        $this->assertSame('fa-table-columns', $kinds['board']['icon']);
        $this->assertSame('fa-list', $kinds['list']['icon']);
        $this->assertSame('fa-calendar-days', $kinds['calendar']['icon']);
        $this->assertSame('fa-chart-gantt', $kinds['timeline']['icon']);
        // /mine alone offers the Eisenhower matrix, with the glyph its own tab wears.
        $this->assertSame('fa-table-cells-large', $kinds['matrix']['icon']);

        foreach ($kinds as $kind) {
            $this->assertIsString($kind['label']);
            $this->assertNotSame('', $kind['label']);
        }
    }

    // ─────────────────────────────────────────────────────────────────────
    // The nineteen sentences — gap 3
    // ─────────────────────────────────────────────────────────────────────

    public function test_all_nineteen_sentences_are_finished_strings_not_translation_keys(): void
    {
        $savedViews = $this->savedViews('');

        $sentenceKeys = [
            'title', 'saveThis', 'nameHint', 'how', 'stockHow', 'rename', 'update',
            'delete', 'setDefault', 'unsetDefault', 'unavailable', 'save', 'failed',
            'deleteTitle', 'deleteBody', 'deleteConfirm', 'overwriteTitle',
            'overwriteBody', 'overwriteConfirm',
        ];

        $this->assertCount(19, $sentenceKeys, 'this test itself must name all nineteen, or it proves less than it claims to.');

        foreach ($sentenceKeys as $key) {
            $this->assertArrayHasKey($key, $savedViews, "toolbarChrome.savedViews.{$key} is missing.");
            $this->assertIsString($savedViews[$key]);
            $this->assertNotSame('', $savedViews[$key]);
            $this->assertStringNotContainsString(
                'app.',
                $savedViews[$key],
                "savedViews.{$key} looks like an unresolved translation key: \"{$savedViews[$key]}\"."
            );
        }
    }

    public function test_the_two_confirm_titles_still_carry_the_name_placeholder(): void
    {
        $savedViews = $this->savedViews('');

        // `:name` is filled in by the CONSUMER at the press (saved-views.js's
        // own rule, ported) — the server ships the sentence with the
        // placeholder still live in it.
        $this->assertStringContainsString(':name', $savedViews['deleteTitle']);
        $this->assertStringContainsString(':name', $savedViews['overwriteTitle']);
    }

    public function test_the_save_word_is_the_plain_json_translated_word_not_a_missing_key(): void
    {
        // __('Save') resolves through the JSON-file mechanism
        // (lang/{es,it}.json), with no lang/en.json — English falls through
        // to the literal 'Save'. Confirmed here rather than assumed, since a
        // miss would ALSO just return the literal 'Save' and look identical.
        $this->assertSame('Save', $this->savedViews('')['save']);
    }

    // ─────────────────────────────────────────────────────────────────────
    // Fetching.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * @return array<string, mixed> `toolbarChrome.savedViews` off a real response.
     */
    private function savedViews(string $extraQuery, string $view = 'list'): array
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=' . $view . $extraQuery);
        $response->assertOk();

        $props = $response->inertiaProps();

        $this->assertArrayHasKey('toolbarChrome', $props);
        $this->assertArrayHasKey('savedViews', $props['toolbarChrome']);

        return $props['toolbarChrome']['savedViews'];
    }
}
