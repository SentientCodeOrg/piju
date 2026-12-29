<?php

namespace SentientOS\Tests\Unit\Tasks;

use App\Services\TimelineWindow;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\TestCase;

/**
 * Where a timeline's bars land.
 *
 * Pure geometry, so the cases that are painful to reproduce in a browser can be
 * asked directly. The ones worth having are all failures of honesty:
 *
 *  - a task with only a due date has a MOMENT, not a duration — drawing it from
 *    the window's edge would invent a start nobody chose;
 *  - a bar that begins before the window is clipped, never dropped, or the task
 *    disappears from a chart of its own project;
 *  - a mistyped year must not become sixty-five thousand grid columns.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/TimelineWindowTest.php
 */
final class TimelineWindowTest extends TestCase
{
    private function today(): Carbon
    {
        return Carbon::parse('2026-03-10');
    }

    public function test_the_window_spans_the_work_with_a_margin(): void
    {
        $window = TimelineWindow::from(
            [['start' => '2026-03-10', 'due' => '2026-03-20']],
            $this->today()
        );

        $this->assertSame('2026-03-07', $window['start']->format('Y-m-d'));
        $this->assertSame('2026-03-23', $window['end']->format('Y-m-d'));
        $this->assertSame('day', $window['unit']);
        $this->assertSame(17, $window['columns']);
    }

    /**
     * An empty grid with a today marker reads as "no scheduled work"; a blank
     * panel reads as broken.
     */
    public function test_a_space_with_no_dates_still_shows_today(): void
    {
        $window = TimelineWindow::from([['start' => null, 'due' => null]], $this->today());

        $this->assertSame('2026-02-24', $window['start']->format('Y-m-d'));
        $this->assertSame('2026-03-24', $window['end']->format('Y-m-d'));
        $this->assertNotNull(TimelineWindow::todayColumn($window, $this->today()));
    }

    /**
     * ⚠️ A year drawn a day at a time is ten thousand pixels of mostly-empty
     * grid.
     */
    public function test_a_long_range_switches_to_weekly_columns(): void
    {
        $window = TimelineWindow::from(
            [['start' => '2026-01-01', 'due' => '2026-12-31']],
            $this->today()
        );

        $this->assertSame('week', $window['unit']);
        $this->assertLessThan(60, $window['columns']);
    }

    /**
     * ⚠️ 2206 instead of 2026 is one keystroke, and an unclamped window would
     * hang the browser rendering it.
     */
    public function test_an_absurd_date_is_clamped_rather_than_rendered(): void
    {
        $window = TimelineWindow::from(
            [['start' => '2026-03-10', 'due' => '2206-03-10']],
            $this->today()
        );

        $this->assertSame(TimelineWindow::MAX_DAYS + 1, $window['days']);
    }

    public function test_a_bar_spans_from_its_start_to_its_due_date(): void
    {
        $window = TimelineWindow::from(
            [['start' => '2026-03-10', 'due' => '2026-03-20']],
            $this->today()
        );

        // Column 1 is the row's label, so the first day of the window is 2.
        // The work starts three days in.
        $bar = TimelineWindow::bar('2026-03-10', '2026-03-20', $window);

        $this->assertSame(5, $bar['column']);
        $this->assertSame(11, $bar['span']);
    }

    /**
     * ⚠️ A task with only a deadline has a moment, not a duration.
     */
    public function test_one_date_is_a_one_day_bar(): void
    {
        $window = TimelineWindow::from(
            [['start' => null, 'due' => '2026-03-15']],
            $this->today()
        );

        $this->assertSame(1, TimelineWindow::bar(null, '2026-03-15', $window)['span']);
        $this->assertSame(1, TimelineWindow::bar('2026-03-15', null, $window)['span']);
    }

    public function test_a_task_with_no_dates_has_no_bar(): void
    {
        $window = TimelineWindow::from([['start' => '2026-03-10', 'due' => '2026-03-20']], $this->today());

        $this->assertNull(TimelineWindow::bar(null, null, $window));
    }

    /**
     * ⚠️ Clipped, not dropped. Hiding the row would lose the task from a chart
     * of its own project.
     */
    public function test_a_bar_reaching_past_the_window_is_clipped_to_it(): void
    {
        $window = TimelineWindow::from([['start' => '2026-03-10', 'due' => '2026-03-20']], $this->today());

        $bar = TimelineWindow::bar('2020-01-01', '2026-03-12', $window);

        $this->assertSame(2, $bar['column']);
        $this->assertSame(6, $bar['span']);
    }

    public function test_a_bar_entirely_outside_the_window_is_not_drawn(): void
    {
        $window = TimelineWindow::from([['start' => '2026-03-10', 'due' => '2026-03-20']], $this->today());

        $this->assertNull(TimelineWindow::bar('2019-01-01', '2019-02-01', $window));
    }

    /**
     * ⚠️ The form refuses it, but old rows and direct writes exist, and a bar
     * running right-to-left reads as a bug in the chart rather than the data.
     */
    public function test_a_start_after_its_due_date_is_not_drawn_backwards(): void
    {
        $window = TimelineWindow::from([['start' => '2026-03-01', 'due' => '2026-03-20']], $this->today());

        $bar = TimelineWindow::bar('2026-03-18', '2026-03-05', $window);

        $this->assertSame(1, $bar['span']);
    }

    public function test_today_is_placed_only_when_it_is_in_view(): void
    {
        $window = TimelineWindow::from([['start' => '2026-03-10', 'due' => '2026-03-20']], $this->today());

        $this->assertSame(5, TimelineWindow::todayColumn($window, $this->today()));
        $this->assertNull(TimelineWindow::todayColumn($window, Carbon::parse('2027-01-01')));
    }

    public function test_the_header_has_one_cell_per_column(): void
    {
        $window = TimelineWindow::from([['start' => '2026-03-10', 'due' => '2026-03-20']], $this->today());
        $columns = TimelineWindow::columns($window);

        $this->assertCount($window['columns'], $columns);
        $this->assertSame('2026-03-07', $columns[0]['date']->format('Y-m-d'));

        // 2026-03-07 is a Saturday.
        $this->assertTrue($columns[0]['is_weekend']);
    }

    /**
     * A week-wide column is never "the weekend", and shading it as one would be
     * shading five working days.
     */
    public function test_weekly_columns_are_never_marked_as_weekends(): void
    {
        $window = TimelineWindow::from([['start' => '2026-01-01', 'due' => '2026-12-31']], $this->today());

        foreach (TimelineWindow::columns($window) as $column) {
            $this->assertFalse($column['is_weekend']);
        }
    }

    public function test_rubbish_dates_are_ignored_rather_than_fatal(): void
    {
        $window = TimelineWindow::from(
            [['start' => 'yesterday', 'due' => '10/03/2026'], ['start' => null, 'due' => '2026-03-15']],
            $this->today()
        );

        $this->assertSame('2026-03-12', $window['start']->format('Y-m-d'));
        $this->assertNull(TimelineWindow::bar('nonsense', null, $window));
    }

    // ── The zoom ladder, which the browser climbs without asking.

    /**
     * ⚠️ THE MIDDLE RUNG IS THE CHART THIS PRODUCT HAS ALWAYS DRAWN. Thirty
     * pixels a day and forty-six a week were written inline in the view before
     * there was a zoom at all — so a reader who never touches the control, and
     * a page whose JavaScript never ran, must be given exactly what they were
     * given before. This is what makes the feature additive rather than a
     * redesign of every timeline in the product.
     */
    public function test_the_natural_step_is_the_width_the_chart_was_drawn_at(): void
    {
        $this->assertSame(30, TimelineWindow::zoomWidth('day', TimelineWindow::ZOOM_DEFAULT));
        $this->assertSame(46, TimelineWindow::zoomWidth('week', TimelineWindow::ZOOM_DEFAULT));
    }

    /**
     * ⚠️ CLAMPED, NOT WRAPPED. A step out of range is a stored preference from
     * a build with a longer ladder, or an attribute somebody typed; the honest
     * answer is the nearest width this build knows. A modulo would hand back
     * the FAR end, which is the one answer that looks like a bug rather than a
     * limit — asking for one step wider than the widest would redraw the chart
     * at its narrowest.
     */
    public function test_a_step_outside_the_ladder_lands_on_the_nearest_rung(): void
    {
        $this->assertSame(14, TimelineWindow::zoomWidth('day', -4));
        $this->assertSame(64, TimelineWindow::zoomWidth('day', 99));
        $this->assertSame(26, TimelineWindow::zoomWidth('week', -1));
        $this->assertSame(92, TimelineWindow::zoomWidth('week', 7));
    }

    /**
     * A unit nobody has heard of is a day. `from()` only ever writes one of two
     * words, so this is about a caller that built a window by hand — and the
     * honest fallback is the one every chart starts as.
     */
    public function test_an_unknown_unit_reads_as_days(): void
    {
        $this->assertSame(
            TimelineWindow::zoomWidth('day', 0),
            TimelineWindow::zoomWidth('fortnight', 0)
        );
    }

    /**
     * ⚠️ TWO LADDERS, BECAUSE A WEEK COLUMN IS NOT A WIDE DAY. A day column
     * carries "Sun" over "23" and a week column carries "23/08", so the two
     * have different floors before their label stops fitting — which is the
     * whole reason gantt.css hides the weekday at the bottom two steps and
     * leaves a week's label alone at every one of them.
     */
    public function test_a_week_column_never_shrinks_as_far_as_a_day(): void
    {
        foreach (array_keys(TimelineWindow::ZOOM_STEPS['day']) as $step) {
            $this->assertGreaterThan(
                TimelineWindow::zoomWidth('day', $step),
                TimelineWindow::zoomWidth('week', $step),
                "A week column is not wider than a day at step {$step}."
            );
        }
    }

    /**
     * The rungs only ever climb. A ladder out of order would make the two
     * buttons disagree with themselves — "wider" would sometimes narrow.
     */
    public function test_every_ladder_only_ever_widens(): void
    {
        foreach (TimelineWindow::ZOOM_STEPS as $unit => $ladder) {
            $sorted = $ladder;
            sort($sorted);

            $this->assertSame($sorted, $ladder, "The {$unit} ladder is out of order.");
            $this->assertSame(count($ladder), count(array_unique($ladder)));
        }
    }
}
