<?php

namespace Tests\Feature;

use Tests\UnitTestCase;

/**
 * The task panel's act row holds the top of the sheet while the task scrolls
 * under it — and every half of that lives in a different file, which is why
 * this test reads both.
 *
 * ⚠️ THE STICKY HALF CANNOT BE WRITTEN IN THE COMPONENT. `@piju/ui`'s
 * StyleSheet refuses `position: sticky` (Tier A has to mean something on React
 * Native too), so `TaskDetailView` marks the row with `dataSet` and
 * `task-panel.css` pins it. Rename either side alone and the row silently goes
 * back to scrolling away — no test fails, nothing throws, and the defect is
 * only visible to somebody who opens a long task and drags.
 *
 * ⚠️ AND EVERY DECLARATION IN THAT RULE IS `!important` FOR ONE REASON:
 * react-native-web writes the component's styles as an INLINE `style`
 * attribute, which outranks any plain stylesheet declaration. The z-index is
 * the one that was actually reported: without the flag the band stayed at the
 * row's own inline `z-index: 0`, the sections below rest at 0 as well and come
 * later in document order, so they painted straight through it — the user,
 * twice: *"the content immediately covers it"*, *"still not solved"*.
 */
class TaskPanelActionRowStaysPutTest extends UnitTestCase
{
    private function panelCss(): string
    {
        return (string) file_get_contents(dirname(__DIR__, 2) . '/resources/css/task-panel.css');
    }

    private function detailView(): string
    {
        return (string) file_get_contents(dirname(__DIR__, 2) . '/packages/ui/components/app/task/TaskDetailView.tsx');
    }

    private function stickyRule(): string
    {
        $this->assertSame(
            1,
            preg_match(
                '/\.piju-task-panel-scroll \[data-task-action-row\] \{(?<body>[^}]*)\}/',
                $this->panelCss(),
                $rule
            ),
            'nothing in task-panel.css pins the act row any more'
        );

        return $rule['body'];
    }

    /**
     * ⚠️ THE TWO FILES HAVE TO AGREE ON THE ATTRIBUTE. A `data-testid` would
     * work in the browser too, which is exactly why the row carries a hook of
     * its own: styling a test id makes renaming the test id a visual
     * regression nobody would look for.
     */
    public function test_the_component_marks_the_row_with_the_hook_the_sheet_pins(): void
    {
        $this->assertStringContainsString(
            "dataSet={{ taskActionRow: '' }}",
            $this->detailView(),
            'TaskDetailView no longer emits the data-task-action-row the sheet selects'
        );
    }

    public function test_the_row_is_pinned_by_the_sheet(): void
    {
        $rule = $this->stickyRule();

        // ⚠️ FLAGGED, because react-native-web's inline `position: relative`
        // outranks a plain stylesheet declaration.
        $this->assertMatchesRegularExpression('/position:\s*sticky\s*!important/', $rule);
        $this->assertMatchesRegularExpression('/top:\s*0\s*!important/', $rule);
    }

    /**
     * ⚠️ AND THE STACKING IS THE COMPONENT'S, NOT THE SHEET'S. The band has to
     * clear the sections passing under it — a later sibling at the same resting
     * z paints through it — but forcing the number from CSS also clamps
     * `sectionAbove`'s 30, and this row hosts four popovers. That is the
     * *"cropped below the content"* defect: a `header` lifted to 30 for the
     * same popovers is a later sibling, so it won against a clamped band.
     */
    public function test_the_sheet_does_not_clamp_the_lift_the_row_needs(): void
    {
        $this->assertDoesNotMatchRegularExpression(
            '/z-index:[^;]*!important/',
            $this->stickyRule(),
            'a forced z-index here clamps sectionAbove and crops the row\'s own popovers'
        );

        // The resting lift lives inline, where `sectionAbove` can beat it.
        $this->assertSame(1, preg_match('/\n    actionRow: \{(?<body>.*?)\n    \},\n/s', $this->detailView(), $style));
        $this->assertSame(1, preg_match('/zIndex:\s*(?<value>\d+),/', $style['body'], $z));
        $this->assertGreaterThan(0, (int) $z['value'], 'the band must clear the sections resting at 0');
        $this->assertLessThan(30, (int) $z['value'], 'at sectionAbove\'s own 30 the band would cover a popover below it');
    }

    /**
     * ⚠️ NOTHING OUTSIDE THE ROW MAY MATCH THE ROW'S OWN LIFT. All four of its
     * popovers used to mount inside `header`, because the row did; pinned, the
     * row is the header's EARLIER sibling, so a header raised to the same 30
     * wins on document order and paints over them.
     */
    public function test_the_header_does_not_lift_for_the_rows_own_popovers(): void
    {
        $this->assertSame(
            1,
            preg_match('/styles\.header,(?<body>.*?)\n        \]}/s', $this->detailView(), $header),
            'the header\'s own style array is no longer shaped the way this test reads it'
        );

        // Comments in that block still NAME these four, so only the conditions count.
        $conditions = preg_replace('#//[^\n]*#', '', $header['body']);

        foreach (['more', 'access', 'people', 'decision'] as $popover) {
            $this->assertStringNotContainsString(
                sprintf("openPopover === '%s'", $popover),
                (string) $conditions,
                sprintf('the header lifts for %s, which mounts in the action row, and crops it', $popover)
            );
        }
    }

    /**
     * ⚠️ THE GAP UNDER THE ROW IS PAID IN PADDING, NOT MARGIN, and only
     * because the row pins: a margin is transparent, so while the title ran
     * under the band those 9.6px showed the sheet's own `--surface` with the
     * moving text cut off at its edge — *"a small white gap between the action
     * row and the title"*. The sum is asserted against the component's own two
     * numbers so that changing the spacing there fails here rather than
     * quietly reopening the gap.
     */
    public function test_the_band_is_opaque_all_the_way_down_to_the_title(): void
    {
        $rule = $this->stickyRule();

        $this->assertMatchesRegularExpression('/margin-bottom:\s*0\s*!important/', $rule);

        // ⚠️ THE ROW'S OWN BLOCK, NOT THE FIRST MATCH IN THE FILE — a bare
        // `paddingBottom:` scan found another band's 8.8 and this test passed
        // on the wrong two numbers the first time it was run.
        $this->assertSame(
            1,
            preg_match('/\n    actionRow: \{(?<body>.*?)\n    \},\n/s', $this->detailView(), $style),
            'styles.actionRow is gone or no longer declared at that indent'
        );
        $view = $style['body'];

        $this->assertSame(1, preg_match('/paddingBottom:\s*(?<value>[\d.]+),/', $view, $padding));
        $this->assertSame(1, preg_match('/marginBottom:\s*(?<value>[\d.]+),/', $view, $margin));
        $expected = (float) $padding['value'] + (float) $margin['value'];

        $this->assertSame(1, preg_match('/padding-bottom:\s*(?<value>[\d.]+)px\s*!important/', $rule, $paid));
        $this->assertSame(
            $expected,
            (float) $paid['value'],
            'the pinned band no longer reaches the title, or the distance to it moved'
        );
    }

    /**
     * ⚠️ `none`, NOT `contain`. Both stop the scroll chaining out to the page
     * behind; only `none` turns off the rubber-band at the ends. The sticky
     * band travels with a bounce and the place/close pair — absolute against
     * the BOX, outside this scroller — cannot, so the two came apart by
     * however far the drag pulled: *"the row moves while the 2 buttons on the
     * right keep the sticky position"*.
     */
    public function test_dragging_past_either_end_cannot_move_the_band(): void
    {
        $this->assertSame(
            1,
            preg_match('/\.piju-task-panel-scroll \{(?<body>[^}]*)\}/', $this->panelCss(), $scroller)
        );

        $this->assertMatchesRegularExpression('/overscroll-behavior:\s*none/', $scroller['body']);
        $this->assertMatchesRegularExpression('/overflow-y:\s*auto/', $scroller['body']);
    }

    /**
     * ⚠️ AND THE BOX ITSELF MUST NOT SCROLL. Two nested scrollers is what the
     * first attempt at this actually shipped: the box scrolled, so the sticky
     * row and the chrome absolute against the box both left the top together.
     */
    public function test_only_one_thing_in_the_panel_scrolls(): void
    {
        $this->assertSame(
            1,
            preg_match('/\.piju-task-panel-box \{(?<body>[^}]*)\}/', $this->panelCss(), $box)
        );

        $this->assertMatchesRegularExpression('/overflow:\s*hidden/', $box['body']);
        $this->assertDoesNotMatchRegularExpression('/overflow-y:\s*auto/', $box['body']);
    }
}
