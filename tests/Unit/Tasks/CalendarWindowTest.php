<?php

namespace Tests\Unit\Tasks;

use App\Services\CalendarWindow;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\TestCase;

/**
 * The stretch of days a calendar screen shows.
 *
 * Two things are worth pinning here. The first is that every shape a URL can
 * arrive in lands on a window: `?week=` reaches this from a bookmark and from
 * somebody's address bar, and a calendar that 500s on its own query string is
 * worse than one that ignores it.
 *
 * ⚠️ The second is that EVERY query this class emits names the mode. Without
 * that, stepping a month while the reader's saved mode is the week resolves
 * back to a week on the next page — the URL loses the argument with the stored
 * preference, and the link the reader just clicked is silently overruled.
 *
 * Pure — no container, so it runs under the plain PHPUnit harness.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/CalendarWindowTest.php
 */
final class CalendarWindowTest extends TestCase
{
    /** @var string The locale the rest of the suite is running in. */
    private string $locale = 'en';

    protected function setUp(): void
    {
        parent::setUp();

        // A Tuesday, so a week normalising to its Monday is a visible move.
        Carbon::setTestNow('2026-08-18 12:00:00');

        // ⚠️ The month and day names come from Carbon's locale, which is
        // process-wide and which the suite runs Italian. Pinning it is what
        // keeps the label assertions from passing alone and failing in a full
        // run — what is under test here is the SHAPE of the label.
        $this->locale = Carbon::getLocale();
        Carbon::setLocale('en');
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        Carbon::setLocale($this->locale);
        parent::tearDown();
    }

    public function testAMonthDrawsWholeWeeksAroundIt(): void
    {
        $window = CalendarWindow::from('month', '2026-08', null);

        $this->assertFalse($window->isWeek());
        // August 2026 starts on a Saturday and ends on a Monday, so the grid
        // opens on 27 July, closes on 6 September, and needs all six rows.
        $this->assertSame('2026-07-27', $window->gridStart->format('Y-m-d'));
        $this->assertSame('2026-09-06', $window->gridEnd->format('Y-m-d'));
        $this->assertCount(42, $window->days());
    }

    public function testAWeekIsSevenDaysFromItsMonday(): void
    {
        $window = CalendarWindow::from('week', null, '2026-08-20');

        $this->assertTrue($window->isWeek());
        // Any day of the week is accepted and normalised: a link built from
        // "today" is a Thursday six days out of seven.
        $this->assertSame('2026-08-17', $window->gridStart->format('Y-m-d'));
        $this->assertSame('2026-08-23', $window->gridEnd->format('Y-m-d'));
        $this->assertCount(7, $window->days());
    }

    public function testAWeekWithNoDateIsTheOneContainingToday(): void
    {
        $window = CalendarWindow::from('week', null, null);

        $this->assertSame('2026-08-17', $window->gridStart->format('Y-m-d'));
    }

    /**
     * ⚠️ Every one of these is well-shaped enough to look like an answer.
     */
    public function testAQueryThatIsNotADateIsIgnoredRatherThanFatal(): void
    {
        foreach (['yesterday', '2026-02-31', '2026-8-1', ['a'], 17, ''] as $raw) {
            $window = CalendarWindow::from('week', null, $raw);

            $this->assertSame(
                '2026-08-17',
                $window->gridStart->format('Y-m-d'),
                'A week fell over on ' . json_encode($raw)
            );
        }
    }

    public function testAnUnknownModeIsTheMonth(): void
    {
        foreach (['fortnight', '', null, ['week']] as $raw) {
            $this->assertTrue(CalendarWindow::from($raw, '2026-08', null)->isMonth());
        }
    }

    /**
     * The agenda: one date, and nothing around it.
     */
    public function testADayIsExactlyItself(): void
    {
        $window = CalendarWindow::from('day', null, null, '2026-08-20');

        $this->assertTrue($window->isDay());
        $this->assertFalse($window->isWeek());
        $this->assertFalse($window->isMonth());

        $days = $window->days();

        $this->assertCount(1, $days);
        $this->assertSame('2026-08-20', $days[0]->format('Y-m-d'));
        $this->assertFalse($window->isOutside($days[0]));
    }

    /**
     * ⚠️ THE SAME RULE THE WEEK FOLLOWS. `?day=2026-02-30` parses in PHP and
     * comes back as 2 March, so the pattern alone is not the check.
     */
    public function testAnUnreadableDayIsToday(): void
    {
        foreach (['yesterday', '2026-8-1', '2026-02-30', '', null, ['2026-08-20']] as $raw) {
            $window = CalendarWindow::from('day', null, null, $raw);

            $this->assertSame('2026-08-18', $window->anchor->format('Y-m-d'));
        }
    }

    /**
     * A day steps by a day, and says so in the query — the rule every other
     * window here follows, for the reason the class docblock gives.
     */
    public function testADayStepsByOneDayAndNamesItsMode(): void
    {
        $window = CalendarWindow::from('day', null, null, '2026-08-01');

        $this->assertSame('cal=day&day=2026-07-31', $window->previous());
        $this->assertSame('cal=day&day=2026-08-02', $window->next());
        $this->assertSame('cal=day', $window->current());
    }

    /**
     * ⚠️ TODAY WHEN TODAY IS ON SCREEN. Somebody reading this week who asks for
     * the agenda means today's, not Monday's; a window today is not in has no
     * such answer and opens where it starts.
     */
    public function testTheAgendaNarrowsOntoTodayWhenTodayIsInTheWindow(): void
    {
        // Today is Tuesday 18 August 2026.
        $thisMonth = CalendarWindow::from('month', '2026-08', null);
        $thisWeek = CalendarWindow::from('week', null, '2026-08-20');

        $this->assertSame('cal=day&day=2026-08-18', $thisMonth->switchTo('day'));
        $this->assertSame('cal=day&day=2026-08-18', $thisWeek->switchTo('day'));

        // ⚠️ THE 1st, NOT THE MONDAY THE GRID OPENS ON. A month's first cell is
        // usually in the month before, and answering "27 July" to somebody who
        // asked for a day in November is answering a different question.
        $another = CalendarWindow::from('month', '2026-11', null);

        $this->assertSame('cal=day&day=2026-11-01', $another->switchTo('day'));

        $anotherWeek = CalendarWindow::from('week', null, '2026-09-09');

        $this->assertSame('cal=day&day=2026-09-07', $anotherWeek->switchTo('day'));
    }

    /**
     * ⚠️ AN ACTIVE TAB IS STILL A LINK — the week's rule, applied to the day:
     * a reader three days ahead who clicks the tab already lit must stay there.
     */
    public function testTheDayTabAlreadyLitPointsWhereTheReaderAlreadyIs(): void
    {
        $ahead = CalendarWindow::from('day', null, null, '2026-09-10');

        $this->assertSame('cal=day&day=2026-09-10', $ahead->switchTo('day'));
        // And leaving lands on the week and the month that day is in, never on
        // today's.
        $this->assertSame('cal=week&week=2026-09-07', $ahead->switchTo('week'));
        $this->assertSame('cal=month&month=2026-09', $ahead->switchTo('month'));
    }

    /**
     * The link a week cell hangs off its day number.
     */
    public function testADayQueryCanBeBuiltForAnyDate(): void
    {
        $this->assertSame(
            'cal=day&day=2026-08-20',
            CalendarWindow::dayQueryFor(Carbon::parse('2026-08-20'))
        );
    }

    /**
     * A month's grid opens and closes in the months either side of it; those
     * days are drawn and are not what the reader asked for. A week is exactly
     * its seven days, so nothing in it is outside.
     */
    public function testOnlyAMonthHasDaysDrawnButNotAskedFor(): void
    {
        $month = CalendarWindow::from('month', '2026-08', null);

        $this->assertTrue($month->isOutside(Carbon::parse('2026-07-31')));
        $this->assertFalse($month->isOutside(Carbon::parse('2026-08-01')));
        // The same month a year out is still outside.
        $this->assertTrue($month->isOutside(Carbon::parse('2027-08-01')));

        $week = CalendarWindow::from('week', null, '2026-08-20');

        foreach ($week->days() as $day) {
            $this->assertFalse($week->isOutside($day));
        }

        // ⚠️ AND THE AGENDA HAS NONE EITHER, which the old `!isWeek()` idiom
        // would have got wrong the moment a day's anchor and its cell were not
        // in the same month — they always are, so the bug would never have
        // shown here and would have shown in the stylesheet instead.
        $agenda = CalendarWindow::from('day', null, null, '2026-08-20');

        $this->assertFalse($agenda->isOutside($agenda->days()[0]));
    }

    /**
     * ⚠️ THE ONE THAT MATTERS. A bare `?month=` steps the window and leaves the
     * mode to the stored preference, which then answers with a week.
     */
    public function testEveryQueryNamesItsMode(): void
    {
        $month = CalendarWindow::from('month', '2026-08', null);

        $this->assertSame('cal=month&month=2026-07', $month->previous());
        $this->assertSame('cal=month&month=2026-09', $month->next());
        $this->assertSame('cal=month', $month->current());

        $week = CalendarWindow::from('week', null, '2026-08-20');

        $this->assertSame('cal=week&week=2026-08-10', $week->previous());
        $this->assertSame('cal=week&week=2026-08-24', $week->next());
        $this->assertSame('cal=week', $week->current());
    }

    /**
     * Landing on the 1st of a month somebody is already living in would be a
     * step backwards they did not ask for.
     */
    public function testSwitchingToTheWeekKeepsTodayWhenTodayIsInTheMonthOnScreen(): void
    {
        $thisMonth = CalendarWindow::from('month', '2026-08', null);

        $this->assertSame('cal=week&week=2026-08-17', $thisMonth->switchTo('week'));

        $another = CalendarWindow::from('month', '2026-11', null);

        $this->assertSame('cal=week&week=2026-10-26', $another->switchTo('week'));
        $this->assertSame('cal=month&month=2026-11', $another->switchTo('month'));
    }

    /**
     * ⚠️ AN ACTIVE TAB IS STILL A LINK. The week tab used to answer with the
     * week containing today whatever week was on screen, so a reader three
     * weeks ahead who clicked the tab already lit lost their place.
     */
    public function testTheTabAlreadyLitPointsWhereTheReaderAlreadyIs(): void
    {
        $ahead = CalendarWindow::from('week', null, '2026-09-07');

        $this->assertSame('cal=week&week=2026-09-07', $ahead->switchTo('week'));
        // And leaving for the month lands on the month that week is in, not on
        // today's.
        $this->assertSame('cal=month&month=2026-09', $ahead->switchTo('month'));

        $thisWeek = CalendarWindow::from('week', null, null);

        $this->assertSame('cal=week&week=2026-08-17', $thisWeek->switchTo('week'));
    }

    /**
     * ⚠️ THE MODE DECIDES THE UNIT, and the bar draws "this month" / "this
     * week" against this — a reader on the last week of this month is in this
     * month and NOT in this week, so a week window has to answer for its own
     * seven days or the button vanishes exactly where it is useful.
     */
    public function testAWindowKnowsWhetherTodayIsInIt(): void
    {
        // Today is Tuesday 18 August 2026.
        $this->assertTrue(CalendarWindow::from('month', '2026-08', null)->isCurrent());
        $this->assertFalse(CalendarWindow::from('month', '2026-09', null)->isCurrent());
        // Same month, wrong year: a month number alone is not an answer.
        $this->assertFalse(CalendarWindow::from('month', '2025-08', null)->isCurrent());

        $this->assertTrue(CalendarWindow::from('week', null, '2026-08-20')->isCurrent());
        $this->assertFalse(CalendarWindow::from('week', null, '2026-08-27')->isCurrent());

        // A week inside this month is still not this week.
        $this->assertFalse(CalendarWindow::from('week', null, '2026-08-31')->isCurrent());

        // A day is current only for itself.
        $this->assertTrue(CalendarWindow::from('day', null, null, '2026-08-18')->isCurrent());
        $this->assertFalse(CalendarWindow::from('day', null, null, '2026-08-19')->isCurrent());
        // A day inside this week, and inside this month, is still not today.
        $this->assertFalse(CalendarWindow::from('day', null, null, '2026-08-20')->isCurrent());

        // And a window nobody gave a date to is today's, in every mode.
        $this->assertTrue(CalendarWindow::from('month', null, null)->isCurrent());
        $this->assertTrue(CalendarWindow::from('week', null, null)->isCurrent());
        $this->assertTrue(CalendarWindow::from('day', null, null, null)->isCurrent());
    }

    public function testTheLabelSaysWhatIsOnScreen(): void
    {
        $this->assertSame('August 2026', CalendarWindow::from('month', '2026-08', null)->label());
        $this->assertSame('17 Aug – 23 Aug 2026', CalendarWindow::from('week', null, '2026-08-20')->label());
        // A week that straddles two years says both.
        $this->assertSame(
            '28 Dec 2026 – 3 Jan 2027',
            CalendarWindow::from('week', null, '2026-12-31')->label()
        );
        // ⚠️ THE WEEKDAY IS THE POINT of the agenda's label: it is the only
        // place on that screen that says which day is on it.
        $this->assertSame(
            'Thursday 20 August 2026',
            CalendarWindow::from('day', null, null, '2026-08-20')->label()
        );

        // Four digits, and no locale in it — see label().
        $this->assertSame('2026', CalendarWindow::from('year', null, null, null, '2026')->label());
    }

    public function testAYearRunsJanuaryToDecemberWithNoPadding(): void
    {
        $window = CalendarWindow::from('year', null, null, null, '2026');
        $days = $window->days();

        $this->assertTrue($window->isYear());
        $this->assertFalse($window->isMonth());
        $this->assertFalse($window->isWeek());
        $this->assertFalse($window->isDay());

        // ⚠️ 365 AND NOT 371. A month pads to whole weeks; a year must not, or
        // the last days of the year before would be counted into this one.
        $this->assertCount(365, $days);
        $this->assertSame('2026-01-01', $days[0]->format('Y-m-d'));
        $this->assertSame('2026-12-31', $days[364]->format('Y-m-d'));

        // 2024 is a leap year and gets its 29 February.
        $this->assertCount(366, CalendarWindow::from('year', null, null, null, '2024')->days());

        // No day of a year is "outside" it — only a month has such days.
        foreach ([$days[0], $days[200], $days[364]] as $day) {
            $this->assertFalse($window->isOutside($day));
        }
    }

    public function testAnUnreadableYearIsThisYear(): void
    {
        foreach (['', 'nonsense', '26', '10000', '2026-01', ['2026'], null, 2026] as $raw) {
            $this->assertSame(
                '2026-01-01',
                CalendarWindow::from('year', null, null, null, $raw)->anchor->format('Y-m-d'),
                'A year that cannot be read is this year, not an error.'
            );
        }
    }

    public function testAYearStepsByYearsAndKnowsWhenItIsThisOne(): void
    {
        $window = CalendarWindow::from('year', null, null, null, '2026');

        $this->assertSame('cal=year&year=2025', $window->previous());
        $this->assertSame('cal=year&year=2027', $window->next());
        $this->assertSame('cal=year', $window->current());
        $this->assertTrue($window->isCurrent());

        $this->assertFalse(CalendarWindow::from('year', null, null, null, '2027')->isCurrent());
        // A day in this year is not this year: the mode decides the unit.
        $this->assertTrue(CalendarWindow::from('year', null, null, null, null)->isCurrent());
    }

    public function testSwitchingOutOfAYearNarrowsOntoTodayWhenTodayIsInIt(): void
    {
        $thisYear = CalendarWindow::from('year', null, null, null, '2026');

        // Today is 18 August 2026, in the week beginning Monday the 17th.
        $this->assertSame('cal=month&month=2026-08', $thisYear->switchTo('month'));
        $this->assertSame('cal=week&week=2026-08-17', $thisYear->switchTo('week'));
        $this->assertSame('cal=day&day=2026-08-18', $thisYear->switchTo('day'));

        // A year today is not in has no such answer and opens on its January.
        $other = CalendarWindow::from('year', null, null, null, '2028');

        $this->assertSame('cal=month&month=2028-01', $other->switchTo('month'));
        $this->assertSame('cal=week&week=2027-12-27', $other->switchTo('week'));
        $this->assertSame('cal=day&day=2028-01-01', $other->switchTo('day'));
    }

    public function testSwitchingIntoAYearKeepsTheYearTheReaderIsOn(): void
    {
        $this->assertSame(
            'cal=year&year=2027',
            CalendarWindow::from('month', '2027-11', null)->switchTo('year')
        );
        $this->assertSame(
            'cal=year&year=2029',
            CalendarWindow::from('week', null, '2029-03-14')->switchTo('year')
        );
        $this->assertSame(
            'cal=year&year=2024',
            CalendarWindow::from('day', null, null, '2024-06-30')->switchTo('year')
        );

        // ⚠️ THE ENTRY ALREADY LIT IS NOT A TRIP HOME. Somebody three years out
        // who presses it stays three years out — the same rule the week and the
        // day keep.
        $this->assertSame(
            'cal=year&year=2029',
            CalendarWindow::from('year', null, null, null, '2029')->switchTo('year')
        );
    }

    /**
     * ⚠️ The month's own behaviour must not have moved when the year learnt to
     * narrow onto today: switchTo() used to test the anchor's MONTH, and the
     * new test is isCurrent().
     */
    public function testSwitchingBetweenTheOlderModesIsUnchanged(): void
    {
        // This month narrows onto today; another month onto its own first week.
        $this->assertSame(
            'cal=week&week=2026-08-17',
            CalendarWindow::from('month', '2026-08', null)->switchTo('week')
        );
        // The Monday of the week the 1st falls in — 1 October 2026 is a
        // Thursday — because weekQuery() normalises whatever it is handed.
        $this->assertSame(
            'cal=week&week=2026-09-28',
            CalendarWindow::from('month', '2026-10', null)->switchTo('week')
        );
        $this->assertSame(
            'cal=month&month=2026-10',
            CalendarWindow::from('month', '2026-10', null)->switchTo('month')
        );
        $this->assertSame(
            'cal=month&month=2029-03',
            CalendarWindow::from('week', null, '2029-03-14')->switchTo('month')
        );
    }

    public function testAYearIsAValidStoredMode(): void
    {
        // ⚠️ CalendarPreference validates every stored and requested mode
        // against this list; a mode the window understands and the list does
        // not is one a reader can reach and never keep.
        $this->assertContains(CalendarWindow::MODE_YEAR, CalendarWindow::MODES);
        // Widest first, and the picker is drawn in this order. `days` sits
        // between the week and the day because at its default it is narrower
        // than one and wider than the other.
        // `schedule` (the Agenda list) is appended LAST: a list is not a width.
        $this->assertSame(['year', 'month', 'week', 'days', 'day', 'schedule'], CalendarWindow::MODES);
    }

    // ── The Agenda list: one calendar month, drawn as rows.

    public function testTheAgendaListIsOneMonthWithNoPadding(): void
    {
        $window = CalendarWindow::from('schedule', '2026-09', null);

        $this->assertTrue($window->isSchedule());
        $this->assertSame('2026-09-01', $window->gridStart->format('Y-m-d'));
        $this->assertSame('2026-09-30', $window->gridEnd->format('Y-m-d'));
        $this->assertCount(30, $window->days());
        $this->assertFalse($window->isOutside($window->gridEnd));
        $this->assertSame('September 2026', $window->label());
    }

    public function testTheAgendaListStepsAMonthAcrossAYearEnd(): void
    {
        $this->assertSame('cal=schedule&month=2027-01', CalendarWindow::from('schedule', '2026-12', null)->next());
        $this->assertSame('cal=schedule&month=2025-12', CalendarWindow::from('schedule', '2026-01', null)->previous());
        $this->assertSame('cal=schedule&month=2026-09', CalendarWindow::from('schedule', '2026-10', null)->previous());
        $this->assertSame('cal=schedule', CalendarWindow::from('schedule', '2026-10', null)->current());
    }

    public function testSwitchingToTheAgendaListKeepsThePlaceTheModeCan(): void
    {
        // Today is Tuesday 18 August 2026.
        $this->assertSame('cal=schedule&month=2026-08', CalendarWindow::from('week', null, '2026-08-20')->switchTo('schedule'));
        $this->assertSame('cal=schedule&month=2026-08', CalendarWindow::from('month', '2026-08', null)->switchTo('schedule'));
        // A day in the past opens ITS month, not today's.
        $this->assertSame('cal=schedule&month=2026-03', CalendarWindow::from('day', null, null, '2026-03-14')->switchTo('schedule'));
        $this->assertSame('cal=schedule&month=2026-11', CalendarWindow::from('schedule', '2026-11', null)->switchTo('schedule'));
        // And back: the current list narrows onto today, another one onto its 1st.
        $this->assertSame('cal=day&day=2026-08-18', CalendarWindow::from('schedule', '2026-08', null)->switchTo('day'));
        $this->assertSame('cal=day&day=2026-11-01', CalendarWindow::from('schedule', '2026-11', null)->switchTo('day'));
        $this->assertSame('cal=month&month=2026-11', CalendarWindow::from('schedule', '2026-11', null)->switchTo('month'));
    }

    public function testLeavingTheAgendaListLandsWhereTheMonthWouldHaveLanded(): void
    {
        foreach (['2026-08', '2026-11'] as $month) {
            $list = CalendarWindow::from('schedule', $month, null);
            $grid = CalendarWindow::from('month', $month, null);

            foreach (['week', 'days', 'year'] as $mode) {
                $this->assertSame($grid->switchTo($mode), $list->switchTo($mode), "schedule {$month} -> {$mode}");
            }
        }
    }

    public function testTheAgendaListOpensFromAYearAndFromDays(): void
    {
        // Today is Tuesday 18 August 2026: this year narrows onto this month,
        // another year onto its January.
        $this->assertSame('cal=schedule&month=2026-08', CalendarWindow::from('year', null, null, null, '2026')->switchTo('schedule'));
        $this->assertSame('cal=schedule&month=2025-01', CalendarWindow::from('year', null, null, null, '2025')->switchTo('schedule'));
        $this->assertSame('cal=schedule&month=2026-08', CalendarWindow::from('days', null, null, '2026-08-20', null, 3)->switchTo('schedule'));
        $this->assertSame('cal=schedule&month=2026-03', CalendarWindow::from('days', null, null, '2026-03-14', null, 3)->switchTo('schedule'));
    }

    public function testTheAgendaListFallsBackToThisMonthOnAMonthItCannotRead(): void
    {
        foreach (['garbage', '2026-13', '2026-00', null] as $raw) {
            $window = CalendarWindow::from('schedule', $raw, null);

            $this->assertSame('2026-08-01', $window->gridStart->format('Y-m-d'), var_export($raw, true));
            $this->assertTrue($window->isCurrent());
        }

        $this->assertFalse(CalendarWindow::from('schedule', '2026-09', null)->isCurrent());
    }

    // ── A short run of days against one clock, whose width the reader sets.

    public function testAMultiDayWindowIsItsSpanStartingOnTheDayNamed(): void
    {
        $window = CalendarWindow::from('days', null, null, '2026-03-04', null, 3);

        $this->assertTrue($window->isDays());
        $this->assertSame(3, $window->span);
        $this->assertSame('2026-03-04', $window->gridStart->format('Y-m-d'));
        // ⚠️ `span - 1` PAST THE FIRST. Three days from Wednesday end on
        // Friday, and `gridEnd` is the last cell drawn.
        $this->assertSame('2026-03-06', $window->gridEnd->format('Y-m-d'));
        $this->assertCount(3, $window->days());
    }

    public function testTheSpanIsClampedAndNeverThrows(): void
    {
        $this->assertSame(
            CalendarWindow::MIN_SPAN,
            CalendarWindow::from('days', null, null, '2026-03-04', null, 1)->span
        );
        $this->assertSame(
            CalendarWindow::MAX_SPAN,
            CalendarWindow::from('days', null, null, '2026-03-04', null, 900)->span
        );
        // ⚠️ UNREADABLE IS THE DEFAULT, not the floor: somebody who said
        // nothing legible said nothing.
        $this->assertSame(
            CalendarWindow::DEFAULT_SPAN,
            CalendarWindow::from('days', null, null, '2026-03-04', null, 'abc')->span
        );
        $this->assertSame(
            CalendarWindow::DEFAULT_SPAN,
            CalendarWindow::from('days', null, null, '2026-03-04', null, ['x'])->span
        );
    }

    public function testTheStepperWalksAWholeMultiDayWindow(): void
    {
        $window = CalendarWindow::from('days', null, null, '2026-03-04', null, 3);

        $this->assertSame('cal=days&day=2026-03-01&span=3', $window->previous());
        $this->assertSame('cal=days&day=2026-03-07&span=3', $window->next());
        // ⚠️ AND "these days" NAMES THE WIDTH. `cal=days` alone would answer
        // with the product's three for a reader looking at five.
        $this->assertSame('cal=days&span=3', $window->current());
    }

    public function testWideningMovesTheWidthAndNotTheAnchor(): void
    {
        $window = CalendarWindow::from('days', null, null, '2026-03-04', null, 3);

        $this->assertSame('cal=days&day=2026-03-04&span=4', $window->widened(1));
        $this->assertSame('cal=days&day=2026-03-04&span=2', $window->widened(-1));
        // Total at both ends: a link back to where it already is, so a stale
        // URL is harmless and the view alone decides whether to draw the
        // button.
        $this->assertSame(
            'cal=days&day=2026-03-04&span=' . CalendarWindow::MIN_SPAN,
            CalendarWindow::from('days', null, null, '2026-03-04', null, CalendarWindow::MIN_SPAN)->widened(-1)
        );
        $this->assertSame(
            'cal=days&day=2026-03-04&span=' . CalendarWindow::MAX_SPAN,
            CalendarWindow::from('days', null, null, '2026-03-04', null, CalendarWindow::MAX_SPAN)->widened(1)
        );
    }

    public function testAMultiDayWindowIsCurrentWhenTodayIsOneOfItsColumns(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-03-05 09:00:00'));

        $this->assertTrue(
            CalendarWindow::from('days', null, null, '2026-03-04', null, 3)->isCurrent()
        );
        $this->assertFalse(
            CalendarWindow::from('days', null, null, '2026-03-06', null, 3)->isCurrent()
        );

        Carbon::setTestNow();
    }

    public function testSwitchingIntoTheMultiDayWindowKeepsTodayWhenTodayIsOnScreen(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-03-05 09:00:00'));

        // A month the reader is living in offers the days starting now.
        $this->assertSame(
            'cal=days&day=2026-03-05&span=3',
            CalendarWindow::from('month', '2026-03', null, null, null, 3)->switchTo('days')
        );
        // One they are not opens where that month does.
        $this->assertSame(
            'cal=days&day=2026-07-01&span=3',
            CalendarWindow::from('month', '2026-07', null, null, null, 3)->switchTo('days')
        );
        // ⚠️ ALREADY THERE IS A NO-OP that keeps the reader's place — the rule
        // every other mode's entry keeps.
        $this->assertSame(
            'cal=days&day=2026-09-14&span=5',
            CalendarWindow::from('days', null, null, '2026-09-14', null, 5)->switchTo('days')
        );

        Carbon::setTestNow();
    }

    public function testTheWidthTravelsWithTheReaderThroughEveryMode(): void
    {
        // ⚠️ THE SPAN IS THE READER'S, NOT THE MODE'S. It is resolved from
        // their preference row before this class is asked anything, so a month
        // window can say how wide the multi-day one it is offering will be.
        $this->assertSame(
            5,
            CalendarWindow::from('month', '2026-03', null, null, null, 5)->span
        );
        $this->assertSame(
            'cal=days&day=2026-03-01&span=5',
            CalendarWindow::from('month', '2026-03', null, null, null, 5)->switchTo('days')
        );
    }

    public function testAMultiDayWindowLabelsItselfAsARange(): void
    {
        $window = CalendarWindow::from('days', null, null, '2026-03-04', null, 3);

        $this->assertStringContainsString('4', $window->label());
        $this->assertStringContainsString('6', $window->label());
    }
}
