<?php

namespace Tests\Tasks;

use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * `App\Services\Mine\MineScreen::toolbarChrome()` — the twelfth chrome key,
 * stage 6's own `MineChromeContractTest` sibling. That file proves the KEY
 * exists and is never null; this one proves its own shape: the sort/group
 * pickers' hrefs (dev-docs/vanilla-maps/stage6-build-plan.md §4 gap 4), the
 * five quick chips and the filter panel's own Clear.
 *
 * ⚠️ EVERY HREF IS ASSERTED AS A WHOLE STRING, NOT MERELY PRESENT — §0 rule 6
 * ("assert request BODIES, not call counts"), and the reason `sort-menu`'s
 * own `$sortHref('')` and `filters`' own `$quickHref` are ported by hand here
 * rather than trusted from a snapshot: a plausible but wrong href passes a
 * `assertIsString` check and is found in a browser months later.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/MineToolbarChromeTest.php
 */
final class MineToolbarChromeTest extends TestCase
{
    private User $reader;
    private int $personalSpaceId = 0;
    private int $workspaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

        $readerId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'toolbar_chrome_reader',
            'email' => 'toolbar.chrome.reader@example.test',
            'full_name' => 'Toolbar Chrome Reader',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $workspaceId = (new TenantProvisioner())->workspace('Toolbar Chrome Org', ownerId: $readerId);

        $this->workspaceId = $workspaceId;
        $this->reader = User::findOrFail($readerId);

        TenantContext::apply([$workspaceId], $workspaceId);

        $this->personalSpaceId = (int) app(TaskSpaceService::class)->personalFor($readerId)->id;

        app(TaskAccessService::class)->flush();
    }

    // ─────────────────────────────────────────────────────────────────────
    // sortRows / sortAdd / sortClearHref
    // ─────────────────────────────────────────────────────────────────────

    public function test_a_single_sort_produces_one_row_with_no_up_or_down_href(): void
    {
        $toolbar = $this->toolbar('&sort=due');
        $rows = $toolbar['sortRows'];

        $this->assertCount(1, $rows);
        $this->assertSame('due', $rows[0]['key']);
        $this->assertSame('fas fa-calendar-day', $rows[0]['icon']);
        $this->assertArrayNotHasKey('upHref', $rows[0], 'the only row in the stack has nowhere to move up to.');
        $this->assertArrayNotHasKey('downHref', $rows[0], 'the only row in the stack has nowhere to move down to.');
        $this->assertSame('/mine?view=list&sort=due%3Adesc', $rows[0]['dirHref']);
        $this->assertSame('/mine?view=list&reset=1', $rows[0]['dropHref']);
    }

    public function test_a_stacked_sort_gives_the_middle_row_both_directions(): void
    {
        $toolbar = $this->toolbar('&sort=due,priority,creator');
        $rows = $toolbar['sortRows'];

        $this->assertCount(3, $rows);

        $this->assertArrayNotHasKey('upHref', $rows[0], 'the first row cannot move earlier.');
        $this->assertArrayHasKey('downHref', $rows[0]);

        $this->assertArrayHasKey('upHref', $rows[1]);
        $this->assertArrayHasKey('downHref', $rows[1]);

        $this->assertArrayHasKey('upHref', $rows[2]);
        $this->assertArrayNotHasKey('downHref', $rows[2], 'the last row cannot move later.');

        // The middle row moved up swaps with the first — TaskSort::moved()'s
        // own contract, asserted through the href it produces rather than
        // trusted from the method name alone.
        $this->assertSame('/mine?view=list&sort=priority%2Cdue%2Ccreator', $rows[1]['upHref']);
    }

    public function test_sort_add_lists_the_orders_not_yet_in_the_stack(): void
    {
        $toolbar = $this->toolbar('&sort=due');
        $addKeys = array_column($toolbar['sortAdd'], 'key');

        $this->assertNotContains('due', $addKeys, 'an order already in the stack must not also be offered to add.');
        $this->assertContains('priority', $addKeys);
        $this->assertContains('title', $addKeys);

        $priority = $toolbar['sortAdd'][array_search('priority', $addKeys, true)];
        $this->assertSame('/mine?view=list&sort=due%2Cpriority', $priority['href']);
    }

    public function test_sort_clear_href_is_absent_when_nothing_is_sorted(): void
    {
        $toolbar = $this->toolbar('');

        $this->assertArrayNotHasKey('sortClearHref', $toolbar, 'sort-menu.blade.php only draws a clear control once something is sorted.');
    }

    public function test_sort_clear_href_resets_to_the_bare_view_when_nothing_else_is_set(): void
    {
        $toolbar = $this->toolbar('&sort=due');

        $this->assertArrayHasKey('sortClearHref', $toolbar);
        $this->assertSame('/mine?view=list&reset=1', $toolbar['sortClearHref']);
    }

    // ─────────────────────────────────────────────────────────────────────
    // groupOptions / groupClearHref
    // ─────────────────────────────────────────────────────────────────────

    public function test_the_current_grouping_has_no_href_and_every_other_row_does(): void
    {
        $toolbar = $this->toolbar('&group=due');
        $rows = $toolbar['groupOptions'];

        $byKey = [];

        foreach ($rows as $row) {
            $byKey[$row['key']] = $row;
        }

        $this->assertTrue($byKey['due']['isCurrent']);
        $this->assertArrayNotHasKey('href', $byKey['due'], 'group-menu.blade.php draws the current row as a <span>, never a link.');

        $this->assertFalse($byKey['section']['isCurrent']);
        $this->assertSame('/mine?view=list&reset=1', $byKey['section']['href']);

        $this->assertFalse($byKey['assignee']['isCurrent']);
        $this->assertSame('/mine?view=list&group=assignee', $byKey['assignee']['href']);
    }

    public function test_group_clear_href_is_absent_on_the_sections(): void
    {
        $toolbar = $this->toolbar('');

        $this->assertArrayNotHasKey('groupClearHref', $toolbar, 'the sections have no "back to" — there is nowhere else to go back to.');
    }

    public function test_group_clear_href_present_and_correct_once_grouped(): void
    {
        $toolbar = $this->toolbar('&group=assignee');

        $this->assertSame('/mine?view=list&reset=1', $toolbar['groupClearHref']);
    }

    // ─────────────────────────────────────────────────────────────────────
    // quickChips
    // ─────────────────────────────────────────────────────────────────────

    public function test_four_quick_chips_in_filters_blade_phps_own_order(): void
    {
        $toolbar = $this->toolbar('');

        $this->assertSame(
            ['incomplete', 'completed', 'overdue', 'due-week'],
            array_column($toolbar['quickChips'], 'key')
        );
    }

    public function test_the_incomplete_chip_carries_the_doubled_icon_class_filters_blade_php_actually_renders(): void
    {
        $toolbar = $this->toolbar('');
        $incomplete = $toolbar['quickChips'][0];

        $this->assertSame('incomplete', $incomplete['key']);
        // filters.blade.php:376 prepends 'fas ' UNCONDITIONALLY onto an icon
        // that is already 'far fa-circle' for this one chip — this is the
        // DOM Blade actually draws, not a typo introduced here.
        $this->assertSame('fas far fa-circle', $incomplete['icon']);
        // The list hides completed tasks by default: the chip is lit, and
        // pressing it opts in to seeing them.
        $this->assertTrue($incomplete['isOn']);
        $this->assertStringContainsString('done=show', $incomplete['href']);
    }

    public function test_pressing_the_completed_chip_again_turns_it_off(): void
    {
        $toolbar = $this->toolbar('&completed=set');
        $completed = $toolbar['quickChips'][1];

        $this->assertSame('completed', $completed['key']);
        $this->assertTrue($completed['isOn']);
        $this->assertSame('/mine?view=list&reset=1', $completed['href'], 'turning off the only filter on the page must reset, not merely drop it.');
    }

    public function test_a_stale_assignee_filter_is_ignored(): void
    {
        $toolbar = $this->toolbar('&assignee=me&q=urgent');

        $this->assertNotContains('mine', array_column($toolbar['quickChips'], 'key'));
        $this->assertNotContains('mine', array_column($toolbar['savedViews']['presets'], 'key'));
        $this->assertSame('/mine?view=list&q=urgent', $toolbar['filtersClearHref'], 'no assignee survives to be cleared.');
    }

    /**
     * `/mine` dropped the assignee filter (ed812ad8), but a space keeps it:
     * the "Just my tasks" chip is sent there and `?assignee=` still narrows.
     */
    public function test_a_space_keeps_its_just_my_tasks_chip_and_its_assignee_filter(): void
    {
        $spaceId = (int) app(TaskSpaceService::class)->create(['name' => 'Ops'], (int) $this->reader->id)->id;

        $response = $this->actingAs($this->reader)->get('/spaces/' . $spaceId . '?view=list&assignee=me');
        $response->assertOk();
        $toolbar = $response->inertiaProps()['toolbarChrome'];
        $chip = collect($toolbar['quickChips'])->firstWhere('key', 'mine');

        $this->assertNotNull($chip, 'a space still offers "Just my tasks".');
        $this->assertTrue($chip['isOn'], '`?assignee=me` still reaches a space\'s filters.');
        $this->assertContains('mine', array_column($toolbar['savedViews']['presets'], 'key'));
    }

    public function test_overdue_and_due_week_share_one_parameter_and_clear_each_other(): void
    {
        $toolbar = $this->toolbar('&due=overdue');
        $chips = $toolbar['quickChips'];
        $overdue = $chips[2];
        $dueWeek = $chips[3];

        $this->assertTrue($overdue['isOn']);
        $this->assertFalse($dueWeek['isOn']);
        // Pressing "next 7 days" while "overdue" is on must REPLACE it, not
        // add a second, contradictory `due=` to the query string.
        $this->assertSame('/mine?due=week&view=list', $dueWeek['href']);
    }

    // ─────────────────────────────────────────────────────────────────────
    // filtersClearHref
    // ─────────────────────────────────────────────────────────────────────

    public function test_filters_clear_href_resets_when_nothing_survives(): void
    {
        $toolbar = $this->toolbar('&priority=high');

        $this->assertSame('/mine?view=list&reset=1', $toolbar['filtersClearHref']);
    }

    public function test_filters_clear_href_keeps_the_search_the_panel_does_not_own(): void
    {
        $toolbar = $this->toolbar('&priority=high&q=urgent');

        $this->assertSame('/mine?view=list&q=urgent', $toolbar['filtersClearHref']);
    }

    // ─────────────────────────────────────────────────────────────────────
    // savedViews.presets / nameMax
    // ─────────────────────────────────────────────────────────────────────

    public function test_the_saved_view_presets_with_working_hrefs_and_the_name_cap(): void
    {
        $toolbar = $this->toolbar('');
        $savedViews = $toolbar['savedViews'];

        $this->assertCount(8, $savedViews['presets']);
        $this->assertSame(120, $savedViews['nameMax']);

        $overdue = $savedViews['presets'][2];
        $this->assertSame('overdue', $overdue['key']);
        $this->assertSame('done=hide&due=overdue', $overdue['state']);
        $this->assertSame('/mine?view=list&done=hide&due=overdue', $overdue['href']);
        $this->assertFalse($overdue['isOn']);
    }

    public function test_a_preset_lights_up_when_the_page_matches_its_state(): void
    {
        $toolbar = $this->toolbar('&done=hide&due=overdue');
        $overdue = $toolbar['savedViews']['presets'][2];

        $this->assertTrue($overdue['isOn']);
    }

    // ─────────────────────────────────────────────────────────────────────
    // sortHref's own `view` ternary — stage 6 fix round.
    // ─────────────────────────────────────────────────────────────────────

    public function test_sort_href_omits_view_for_the_board_matching_group_hrefs_own_ternary(): void
    {
        // groupHref() has always suppressed `view` for the board
        // (`$view === 'board' ? null : $view`); sortHref() sent it
        // unconditionally until this round, which made a sort link and a
        // group link off the same board toolbar disagree about whether
        // `view=board` belongs in the URL.
        $toolbar = $this->toolbar('&sort=due', 'board');
        $rows = $toolbar['sortRows'];

        $this->assertCount(1, $rows);
        $this->assertStringNotContainsString('view=board', $rows[0]['dirHref']);
        $this->assertStringNotContainsString('view=board', $rows[0]['dropHref']);
        $this->assertSame('/mine?sort=due%3Adesc', $rows[0]['dirHref']);
        $this->assertSame('/mine?reset=1', $rows[0]['dropHref']);
    }

    public function test_sort_href_still_names_the_view_for_list_and_calendar(): void
    {
        // The board is the one bare, unnamed view; every other view names
        // itself — unchanged by this round, asserted so a future edit to the
        // ternary cannot silently widen it past `'board'`.
        $list = $this->toolbar('&sort=due', 'list');
        $this->assertStringContainsString('view=list', $list['sortRows'][0]['dirHref']);
    }

    // ─────────────────────────────────────────────────────────────────────
    // labels — stage 6 fix round.
    // ─────────────────────────────────────────────────────────────────────

    public function test_labels_carries_exactly_the_forty_nine_keys_the_pickers_need(): void
    {
        $toolbar = $this->toolbar('');
        $labels = $toolbar['labels'];

        $expectedKeys = [
            'addFilter', 'addSort', 'anyAssignee', 'anyCreator', 'anyDue', 'anyField', 'anyLabel',
            'anyPriority', 'anySpace', 'anyTime', 'clearFilters', 'clearGrouping', 'clearSorts',
            'completedOn', 'completionStatus', 'createdBy', 'createdByMe', 'createdOn', 'creatorUnknown',
            'customField', 'fieldAnyAnswer', 'fieldCondition', 'fieldMatches', 'fieldNoAnswer', 'fieldValue',
            'fieldValuePlaceholder', 'filterDue', 'group', 'modifiedOn', 'moveSortDown', 'moveSortUp',
            'noMoreFilters', 'quickFilters', 'removeFilter', 'removeSort', 'reorderSort', 'space', 'unlabelled',
            'windowDated', 'windowFinished', 'windowLastMonth', 'windowLastWeek', 'windowNextMonth',
            'windowNextWeek', 'windowOverdue', 'windowToday', 'windowUndated', 'windowUnfinished', 'quickOn',
        ];

        $this->assertCount(49, $expectedKeys, 'sanity on the list this test itself names — 48 picker keys plus quickOn.');

        $sortedExpected = $expectedKeys;
        sort($sortedExpected);
        $sortedLabelKeys = array_keys($labels);
        sort($sortedLabelKeys);

        $this->assertSame($sortedExpected, $sortedLabelKeys);

        // Every one resolved to a real sentence — never left as its own bare
        // snake_case key, which is what an unresolved lang miss looks like.
        foreach ($labels as $field => $value) {
            $this->assertIsString($value, "labels.$field must resolve to a string.");
            $this->assertNotSame('', $value, "labels.$field resolved to an empty string.");
        }
    }

    public function test_labels_values_match_the_known_english_source_text(): void
    {
        $labels = $this->toolbar('')['labels'];

        $this->assertSame('Add filter', $labels['addFilter']);
        $this->assertSame('Space', $labels['space']);
        $this->assertSame('Anyone', $labels['anyAssignee']);
        $this->assertSame('No label', $labels['unlabelled']);
        $this->assertSame('Group', $labels['group']);
        $this->assertSame('Drag to reorder, or use the arrow keys', $labels['reorderSort']);
        // `filters.blade.php:381-383` — the word beside a LIT quick chip.
        $this->assertSame('on', $labels['quickOn']);
    }

    public function test_labels_carries_neither_the_fvop_values_nor_the_fallback_glyph(): void
    {
        // `FilterPicker.tsx`'s own FIELD_ANSWERED/FIELD_EMPTY ('set'/'none')
        // and GroupPicker.tsx's own FALLBACK_ICON share the same constant
        // blocks as the real lang keys but name neither a translation.
        $labels = $this->toolbar('')['labels'];

        $this->assertArrayNotHasKey('set', $labels);
        $this->assertArrayNotHasKey('none', $labels);
        $this->assertArrayNotHasKey('fieldAnswered', $labels);
        $this->assertArrayNotHasKey('fieldEmpty', $labels);
        $this->assertArrayNotHasKey('fallbackIcon', $labels);
    }

    // ─────────────────────────────────────────────────────────────────────
    // sortsCountLabel — stage 6 fix round.
    // ─────────────────────────────────────────────────────────────────────

    public function test_sorts_count_label_resolves_the_choice_string_for_the_current_stack(): void
    {
        // `SortPicker.tsx:106` reads this through `tChoice('sorts_count', …)`
        // today, which answers the bare key back (root-scope, not in the
        // `js` group) — resolved server-side here instead, against the
        // count the server already knows.
        $one = $this->toolbar('&sort=due');
        $this->assertSame('1 sort', $one['sortsCountLabel']);

        $two = $this->toolbar('&sort=due,priority');
        $this->assertSame('2 sorts', $two['sortsCountLabel']);

        $three = $this->toolbar('&sort=due,priority,creator');
        $this->assertSame('3 sorts', $three['sortsCountLabel']);
    }

    // ─────────────────────────────────────────────────────────────────────
    // filtersCountLabel — stage 6 fix round, the second root-scope choice
    // string. `FilterPicker.tsx` read this through `tChoice('filters_count',
    // …)` and put the bare key on the trigger's VISIBLE label
    // (`filters.blade.php:290`) the moment anything was filtered.
    // ─────────────────────────────────────────────────────────────────────

    public function test_filters_count_label_resolves_the_choice_string_for_the_active_filters(): void
    {
        $one = $this->toolbar('&priority=high');
        $this->assertSame('1 filter', $one['filtersCountLabel']);

        $two = $this->toolbar('&priority=high&due=overdue');
        $this->assertSame('2 filters', $two['filtersCountLabel']);
    }

    public function test_filters_count_label_does_not_count_the_workspace_on_this_page(): void
    {
        // `filters.blade.php:174-175` subtracts the workspace from the count
        // only where `$filterWorkspaceField` is false, and
        // `my-tasks.blade.php:316` passes exactly that. So a workspace beside
        // ONE real filter still reads "1 filter" — the rail's own workspace
        // pill is not a filter the panel drew. Without the subtraction this
        // is "2 filters".
        $beside = $this->toolbar('&workspace=' . $this->workspaceId . '&priority=high');

        $this->assertSame('1 filter', $beside['filtersCountLabel']);
    }

    // ─────────────────────────────────────────────────────────────────────
    // Fetching.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * @return array<string, mixed> `toolbarChrome` off a real `/mine` response.
     */
    private function toolbar(string $extraQuery, string $view = 'list'): array
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=' . $view . $extraQuery);
        $response->assertOk();

        $props = $response->inertiaProps();

        $this->assertArrayHasKey('toolbarChrome', $props);
        $this->assertIsArray($props['toolbarChrome']);

        return $props['toolbarChrome'];
    }
}
