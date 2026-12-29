<?php

namespace Tests\Unit\Tasks;

use App\Services\CalendarSpans;
use PHPUnit\Framework\TestCase;

/**
 * Work that lasts more than one day, laid across the grid as a bar.
 *
 * ⚠️ THE RULE THIS FILE EXISTS FOR: a bar keeps the SAME LANE in every cell it
 * crosses. Seven grid cells are seven separate boxes, so a bar is really seven
 * segments — and the moment one cell draws its second bar in the first lane,
 * because the first bar is not in that cell, the strip breaks into steps. The
 * spacers are what stop that, and they are invisible, which is why they are
 * checked here rather than by looking at a screen.
 *
 * Pure — no container, so it runs under the plain PHPUnit harness.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/CalendarSpansTest.php
 */
final class CalendarSpansTest extends TestCase
{
    /**
     * A fortnight of days beginning on a Monday, as the grid hands them over.
     *
     * @return array<int, string>
     */
    private function fortnight(): array
    {
        $days = [];

        for ($day = 3; $day <= 16; $day++) {
            $days[] = sprintf('2026-08-%02d', $day);
        }

        return $days;
    }

    /**
     * @param array<string, mixed> $extra
     * @return array<string, mixed>
     */
    private function chip(int $id, ?string $start, ?string $due, array $extra = []): array
    {
        return $extra + [
            'id' => $id,
            'title' => 'Task ' . $id,
            'start' => $start,
            'due' => $due,
            'time' => null,
            'minutes' => null,
        ];
    }

    public function testATaskOnOneDayStaysAChipAndNeverBecomesABar(): void
    {
        $plan = CalendarSpans::plan([
            $this->chip(1, null, '2026-08-05'),
            // A start ON the due date is still one day's work.
            $this->chip(2, '2026-08-06', '2026-08-06'),
        ], $this->fortnight());

        $this->assertSame([1, 2], array_map(
            static fn (array $chips): int => (int) $chips[0]['id'],
            array_values($plan['byDate'])
        ));
        $this->assertSame([], $plan['rows']);
        $this->assertSame([], $plan['covering']);
    }

    public function testABarLeavesTheDayBucketsAndCoversEveryDayItCrosses(): void
    {
        $plan = CalendarSpans::plan([$this->chip(7, '2026-08-04', '2026-08-06')], $this->fortnight());

        $this->assertSame([], $plan['byDate'], 'A bar drawn across three cells must not also be listed under its due date.');
        $this->assertSame(
            ['2026-08-04', '2026-08-05', '2026-08-06'],
            array_keys($plan['covering'])
        );
    }

    public function testABarIsDrawnOnceByTheCellItStartsInAndReachesAcrossTheRest(): void
    {
        $plan = CalendarSpans::plan([$this->chip(7, '2026-08-04', '2026-08-06')], $this->fortnight());

        $opening = $plan['rows']['2026-08-04'][0];

        $this->assertSame(3, $opening['cells'], 'A bar is one element as wide as its run; seven boxes cannot share a title.');
        $this->assertTrue($opening['starts']);
        $this->assertTrue($opening['ends']);

        // ⚠️ The days it reaches across draw a spacer in its lane — one that
        // NAMES the bar, because on a phone the week stacks into one column and
        // that spacer is the only drawing of this task on those days.
        foreach (['2026-08-05', '2026-08-06'] as $covered) {
            $this->assertTrue($plan['rows'][$covered][0]['continues']);
            $this->assertSame(7, (int) $plan['rows'][$covered][0]['chip']['id']);
            $this->assertArrayNotHasKey('cells', $plan['rows'][$covered][0], 'A spacer is not a bar: nothing about it is drawn wide.');
        }
    }

    /**
     * ⚠️ THE HEART OF IT.
     */
    public function testALaneIsHeldOpenByASpacerWhereTheBarAboveIsAbsent(): void
    {
        $plan = CalendarSpans::plan([
            $this->chip(1, '2026-08-03', '2026-08-05'),
            $this->chip(2, '2026-08-04', '2026-08-07'),
        ], $this->fortnight());

        // Monday holds only the first bar.
        $this->assertCount(1, $plan['rows']['2026-08-03']);

        // Tuesday opens the second bar, under the first, which is crossing it.
        $this->assertTrue($plan['rows']['2026-08-04'][0]['continues']);
        $this->assertSame(2, (int) $plan['rows']['2026-08-04'][1]['chip']['id']);

        // ⚠️ AND THURSDAY, where the first bar has ended: its lane is STILL
        // drawn — as an EMPTY spacer, because nothing crosses this day in it —
        // or the second bar steps up into the first's line.
        $this->assertNull($plan['rows']['2026-08-06'][0]);
        $this->assertTrue($plan['rows']['2026-08-06'][1]['continues']);
        $this->assertCount(2, $plan['rows']['2026-08-06']);
    }

    public function testALaneIsReusedOnceItIsFree(): void
    {
        $plan = CalendarSpans::plan([
            $this->chip(1, '2026-08-03', '2026-08-04'),
            $this->chip(2, '2026-08-06', '2026-08-08'),
        ], $this->fortnight());

        $this->assertCount(1, $plan['rows']['2026-08-06'], 'Two bars that never overlap share one lane and cost one line.');
        $this->assertSame(2, (int) $plan['rows']['2026-08-06'][0]['chip']['id']);
        $this->assertSame(3, $plan['rows']['2026-08-06'][0]['cells']);
    }

    public function testABarSaysItsNameAgainOnTheRowItContinuesInto(): void
    {
        $plan = CalendarSpans::plan([$this->chip(7, '2026-08-07', '2026-08-11')], $this->fortnight());

        // ⚠️ TWO ELEMENTS, ONE PER ROW. A row is where a bar can be one box;
        // across the fold it has to start again, which is also the only place
        // its name can be read a second time.
        $friday = $plan['rows']['2026-08-07'][0];
        $monday = $plan['rows']['2026-08-10'][0];

        $this->assertSame(3, $friday['cells'], 'Friday to Sunday closes the first row.');
        $this->assertTrue($friday['starts']);
        $this->assertFalse($friday['ends'], 'A bar cut by the fold has no end here — which is also what squares it off.');

        $this->assertSame(2, $monday['cells']);
        $this->assertFalse($monday['starts'], 'Monday is not where the task starts, so there is no edge to drag there.');
        $this->assertTrue($monday['ends']);
    }

    public function testABarClippedByTheWindowOpensAtTheEdgeAndOffersNoGripThere(): void
    {
        $plan = CalendarSpans::plan([$this->chip(7, '2026-07-28', '2026-08-04')], $this->fortnight());

        $this->assertArrayNotHasKey('2026-07-28', $plan['rows']);
        $this->assertSame(2, $plan['rows']['2026-08-03'][0]['cells']);
        $this->assertFalse($plan['rows']['2026-08-03'][0]['starts']);
        $this->assertTrue($plan['rows']['2026-08-03'][0]['ends']);
    }

    public function testABarOutsideTheWindowIsNotDrawnAtAll(): void
    {
        $plan = CalendarSpans::plan([$this->chip(7, '2026-09-01', '2026-09-04')], $this->fortnight());

        $this->assertSame([], $plan['rows']);
        $this->assertSame([], $plan['covering']);
    }

    /**
     * ⚠️ The clock belongs to the day the work is DUE.
     */
    public function testOnlyTheLastDayOfABarKeepsItsTime(): void
    {
        $plan = CalendarSpans::plan(
            [$this->chip(7, '2026-08-04', '2026-08-06', ['time' => '14:30', 'minutes' => 45])],
            $this->fortnight()
        );

        $this->assertNull($plan['covering']['2026-08-04'][0]['time']);
        $this->assertNull($plan['covering']['2026-08-05'][0]['minutes']);
        $this->assertSame('14:30', $plan['covering']['2026-08-06'][0]['time']);
        $this->assertSame(45, $plan['covering']['2026-08-06'][0]['minutes']);
    }

    public function testTheAgendaReadsBarsAheadOfTheDaysOwnChips(): void
    {
        $plan = CalendarSpans::plan([
            $this->chip(1, '2026-08-04', '2026-08-06'),
            $this->chip(2, null, '2026-08-05'),
        ], $this->fortnight());

        $merged = CalendarSpans::onDay($plan['byDate']['2026-08-05'], $plan['covering']['2026-08-05']);

        $this->assertSame([1, 2], array_map(
            static fn (array $chip): int => (int) $chip['id'],
            $merged
        ));
    }

    public function testAWindowWithNoDaysIsAnswerableRatherThanFatal(): void
    {
        $plan = CalendarSpans::plan([$this->chip(1, '2026-08-04', '2026-08-06')], []);

        $this->assertSame([], $plan['rows']);
        $this->assertSame([], $plan['byDate'], 'A bar is a bar whether or not there is a grid to draw it on.');
    }

    // ── listed(): the Agenda list's days.

    public function testAListedBarAppearsOnceOnMaxOfItsStartAndTheFirstDay(): void
    {
        $days = $this->fortnight(); // 3 – 16 August
        $before = $this->chip(1, '2026-07-28', '2026-08-06');
        $inside = $this->chip(2, '2026-08-10', '2026-08-12');
        $plan = CalendarSpans::plan([$before, $inside, $this->chip(3, null, '2026-08-09')], $days);

        $listed = CalendarSpans::listed($plan['byDate'], $plan['covering'], $days);

        $ids = static fn (string $day): array => array_column($listed[$day] ?? [], 'id');

        $this->assertSame([1], $ids('2026-08-03'), 'begun before the window: once, on its first day.');
        $this->assertSame([], $ids('2026-08-04'));
        $this->assertSame([], $ids('2026-08-06'), 'and not again where it ends.');
        $this->assertSame([2], $ids('2026-08-10'), 'begun inside: on its start only.');
        $this->assertSame([], $ids('2026-08-11'));
        $this->assertSame([3], $ids('2026-08-09'), 'a one-day chip stays on its day.');
    }

    public function testAListedDayWithNothingIsAbsent(): void
    {
        $days = $this->fortnight();
        $plan = CalendarSpans::plan([$this->chip(1, null, '2026-08-05')], $days);

        $this->assertSame(['2026-08-05'], array_keys(CalendarSpans::listed($plan['byDate'], $plan['covering'], $days)));
        $this->assertSame([], CalendarSpans::listed([], [], $days));
    }
}
