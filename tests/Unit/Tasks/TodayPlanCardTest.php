<?php

namespace Tests\Unit\Tasks;

use App\Services\GoogleEventChip;
use App\Services\SubscribedEventChip;
use App\Services\TimeBlockChip;
use App\Services\TodayPlanCard;
use PHPUnit\Framework\TestCase;

/**
 * The Home "Today" card's pure shaping: merge, sort, cap, next-up, the
 * now-line — with no container and no database, the same split
 * {@see \Tests\Unit\Tasks\HomeCardPreferenceTest} makes for its own class.
 *
 * Every row below is built BY HAND in the exact shape
 * {@see TimeBlockChip::from()}/{@see GoogleEventChip::from()}/
 * {@see SubscribedEventChip::from()} already produce — this class reads that
 * shape, it does not build it, so a fixture here needs no model and no
 * database behind it.
 *
 * Run with:
 *   docker exec sentient-os-app php vendor/bin/phpunit tests/Unit/Tasks/TodayPlanCardTest.php
 */
final class TodayPlanCardTest extends TestCase
{
    /**
     * @param string $title
     * @param string $time `H:i`.
     * @param int|null $minutes
     * @param bool $done
     * @param string|null $openUrl
     * @return array<string, mixed>
     */
    private function blockChip(
        string $title,
        string $time,
        ?int $minutes = 30,
        bool $done = false,
        ?string $openUrl = null
    ): array {
        return [
            'id' => null,
            'block_id' => 1,
            'title' => $title,
            'type' => TimeBlockChip::TYPE,
            'done' => $done,
            'url' => null,
            'open_url' => $openUrl,
            'time' => $time,
            'minutes' => $minutes,
        ];
    }

    /**
     * @param string $title
     * @param string|null $time `H:i`, or null for an all-day chip.
     * @param int|null $minutes
     * @param string|null $url
     * @param string $type {@see GoogleEventChip::TYPE} or {@see SubscribedEventChip::TYPE}.
     * @param string|null $eventId Google's own event id. Null is a SUBSCRIBED
     *        `.ics` meeting, which publishes none — {@see SubscribedEventChip}.
     * @param bool $hidden Whether the reader has told the calendar to draw it
     *        faintly.
     * @return array<string, mixed>
     */
    private function meetingChip(
        string $title,
        ?string $time,
        ?int $minutes = 30,
        ?string $url = null,
        string $type = GoogleEventChip::TYPE,
        ?string $eventId = null,
        bool $hidden = false
    ): array {
        return [
            'id' => null,
            'title' => $title,
            'type' => $type,
            'done' => false,
            'url' => $url,
            'time' => $time,
            'minutes' => $minutes,
            'event_id' => $eventId,
            'event_hidden' => $hidden,
        ];
    }

    /**
     * @param string $title
     * @param string $time `H:i`.
     * @param int|null $minutes
     * @param string $url
     * @return array{title: string, time: string, minutes: ?int, url: string}
     */
    private function taskRow(string $title, string $time, ?int $minutes, string $url = '/t'): array
    {
        return ['title' => $title, 'time' => $time, 'minutes' => $minutes, 'url' => $url];
    }

    // -------------------------------------------------------- the identity

    /**
     * ⚠️ EVERY ROW CARRIES THE WHOLE IDENTITY SET, most of it null on any given
     * row. The partial reads two of them to decide which attributes a row
     * wears, and a shape whose keys came and went by source would make that
     * Blade a chain of `isset()`s over three different arrays.
     *
     * ⚠️ AND THE SET IS LISTED, NOT COUNTED. This said "all seven" while the
     * list beside it held seven and the shape held nine — the count is the part
     * that ages, exactly as it did in TodayPlanCard's own docblock.
     */
    public function testEveryRowCarriesTheWholeIdentityShapeWhateverItsSource(): void
    {
        $built = TodayPlanCard::build(
            [$this->blockChip('Deep work', '09:00')],
            [$this->meetingChip('Standup', '10:00')],
            [$this->taskRow('Send invoice', '11:00', 30)],
            0
        );

        foreach ($built['rows'] as $row) {
            $identity = [
                'taskId', 'canEdit', 'taskType', 'blockId', 'openUrl', 'focusUrl',
                'blockTask', 'blockTaskDo', 'blockRepeat', 'repeats',
            ];

            foreach ($identity as $key) {
                $this->assertArrayHasKey($key, $row, $row['title']);
            }
        }
    }

    /**
     * ⚠️ THE TASK'S OWN ID, ITS OWN KIND AND THE CONTROLLER'S OWN ANSWER about
     * who may change it — the three facts web/menu/row.ts's `stateOf()` reads off
     * a row. `taskType` is NOT the 'task' the card calls the row for its kind
     * class: an approval is answered, not ticked, and `itemsFor()` forks on it.
     */
    public function testATaskRowCarriesItsIdItsKindAndItsEditAnswer(): void
    {
        $built = TodayPlanCard::build([], [], [[
            'id' => 41,
            'title' => 'Sign it off',
            'time' => '11:00',
            'minutes' => 30,
            'url' => '/items/41/open',
            'can_edit' => true,
            'type' => 'approval',
        ]], 0);

        $row = $built['rows'][0];

        $this->assertSame(41, $row['taskId']);
        $this->assertTrue($row['canEdit']);
        $this->assertSame('approval', $row['taskType']);
        // The card's own kind is still 'task' — that is what drives the class
        // list, and a due-timed task deliberately gets no kind class at all.
        $this->assertSame('task', $row['type']);
        // A task row is never a block.
        $this->assertNull($row['blockId']);
        $this->assertNull($row['focusUrl']);
    }

    /**
     * ⚠️ ABSENT IS NOT EDITABLE. A row whose id the controller's lookup does
     * not hold answers false — `stateOf()`'s own posture towards an element
     * that declares nothing, and the reason `data-can-edit="0"` is written
     * rather than omitted.
     */
    public function testATaskRowWithNoEditAnswerIsNotEditable(): void
    {
        $built = TodayPlanCard::build([], [], [
            ['id' => 7, 'title' => 'Unknown', 'time' => '11:00', 'minutes' => 30, 'url' => '/t'],
        ], 0);

        $this->assertFalse($built['rows'][0]['canEdit']);
        $this->assertSame('task', $built['rows'][0]['taskType']);
    }

    /**
     * ⚠️ `block_id` AND BOTH URLS, AND NEVER A TASK ID. Four scripts bind
     * `data-task-id` and a block must be inert to all of them; the two URLs
     * come out of one visibility answer in TimeBlockReader, so a block that has
     * lost the words has lost both ways in at once.
     */
    public function testABlockRowCarriesItsBlockIdAndBothServerUrls(): void
    {
        $chip = $this->blockChip('Deep work', '09:00', 60, false, '/items/7/open');
        $chip['focus_url'] = '/focus?task=7';

        $built = TodayPlanCard::build([$chip], [], [], 0);
        $row = $built['rows'][0];

        $this->assertSame(1, $row['blockId']);
        $this->assertSame('/items/7/open', $row['openUrl']);
        $this->assertSame('/focus?task=7', $row['focusUrl']);
        $this->assertNull($row['taskId']);
        $this->assertFalse($row['canEdit']);
    }

    /**
     * ⚠️ `blockTask` AND `taskId` ARE NOT THE SAME KEY TWICE — phase 9c. The
     * partial draws the second as `data-task-id`, which hands a row to the
     * drawer's click handler, the drag engines and resort.js; the first it
     * draws as `data-block-task`, which exactly two files read and only ever
     * for a PEEK. A block row carries the second and never the first, and that
     * is what keeps it inert while still being able to say what it is about.
     */
    public function testABlockRowNamesItsTaskUnderItsOwnKeyAndNeverAsATaskId(): void
    {
        $chip = $this->blockChip('Deep work', '09:00', 60, false, '/items/7/open');
        $chip['focus_url'] = '/focus?task=7';
        $chip['block_task'] = 7;

        $row = TodayPlanCard::build([$chip], [], [], 0)['rows'][0];

        $this->assertSame(7, $row['blockTask']);
        $this->assertNull($row['taskId']);
    }

    /**
     * ⚠️ AND WHETHER THAT TASK CAN BE FINISHED FROM THE ROW, which is NARROWER
     * than naming it. The card asks the database nothing: TimeBlockReader
     * resolved "still open, and editable by this reader" and the chip states
     * it, so a row can carry the id, peek at the task, and still draw no "Mark
     * done and complete".
     */
    public function testABlockRowCarriesWhetherItsTaskCanBeCompleted(): void
    {
        $chip = $this->blockChip('Deep work', '09:00', 60, false, '/items/7/open');
        $chip['block_task'] = 7;
        $chip['block_task_do'] = true;

        $row = TodayPlanCard::build([$chip], [], [], 0)['rows'][0];

        $this->assertTrue($row['blockTaskDo']);
    }

    /**
     * ⚠️ FALSE WHERE THE CHIP DID NOT SAY, AND THE ID IS STILL THERE. A reader
     * may plan an hour against work on a board they can only watch; the peek
     * survives, the row that would finish it does not.
     */
    public function testABlockRowIsNotCompletableUnlessTheChipSaidSo(): void
    {
        $chip = $this->blockChip('Deep work', '09:00', 60, false, '/items/7/open');
        $chip['block_task'] = 7;

        $row = TodayPlanCard::build([$chip], [], [], 0)['rows'][0];

        $this->assertSame(7, $row['blockTask']);
        $this->assertFalse($row['blockTaskDo']);
    }

    /**
     * A bare block, and a block whose task the reader has lost sight of: the
     * identity stays — it is still theirs to tick and to remove — and both URLs
     * go, which is what makes the menu drop those two rows.
     */
    public function testABareBlockRowKeepsItsIdentityAndLosesBothUrls(): void
    {
        $built = TodayPlanCard::build([$this->blockChip('Lunch', '13:00')], [], [], 0);
        $row = $built['rows'][0];

        $this->assertSame(1, $row['blockId']);
        $this->assertNull($row['openUrl']);
        $this->assertNull($row['focusUrl']);
        // ⚠️ AND NO TASK TO PEEK AT, which is the same one answer said a third
        // time: nowhere to go, nothing to look at, no words of its own to lose.
        $this->assertNull($row['blockTask']);
        // And nothing to finish, which is the fourth and narrowest of them.
        $this->assertFalse($row['blockTaskDo']);
    }

    /**
     * ⚠️ A MEETING IS NEITHER A TASK NOR AN HOUR THIS READER SET ASIDE, and it
     * carries neither identity. It cannot be completed, timed, planned, dragged
     * or sorted, and every one of those would compile if it wore `taskId` or
     * `blockId`.
     *
     * ⚠️ IT DOES CARRY AN IDENTITY OF ITS OWN NOW, which it did not while the
     * row was a link straight out to Google. `eventId` is GOOGLE's event id —
     * never `google_events.id`, which the sync rebuilds every run — and it is
     * what the panel opens on and what the ⋯ routes on.
     */
    public function testAMeetingRowCarriesItsOwnIdentityAndNeitherOfTheOtherTwo(): void
    {
        $built = TodayPlanCard::build(
            [],
            [$this->meetingChip(
                'Standup',
                '10:00',
                30,
                'https://meet.example.test/x',
                GoogleEventChip::TYPE,
                'evt-standup'
            )],
            [],
            0
        );
        $row = $built['rows'][0];

        $this->assertNull($row['taskId']);
        $this->assertNull($row['blockId']);
        $this->assertNull($row['openUrl']);
        $this->assertNull($row['focusUrl']);
        $this->assertNull($row['blockTask']);
        $this->assertFalse($row['blockTaskDo']);
        $this->assertFalse($row['canEdit']);
        $this->assertSame('', $row['taskType']);

        $this->assertSame('evt-standup', $row['eventId']);
        $this->assertFalse($row['eventHidden']);
        // It still names somewhere to go, which is a different question from
        // being an anchor: the partial draws this as `data-event-url` and the
        // menu's "Open in Google Calendar" row is what follows it.
        $this->assertSame('https://meet.example.test/x', $row['url']);
    }

    /**
     * ⚠️ FAINT, NOT ABSENT, AND THE CARD HAS TO SAY IT TOO. One meeting quiet
     * on the calendar and loud on the front page would be two answers to one
     * question — and dropping the row would make a card called Today answer
     * "what is my afternoon?" with a lie.
     */
    public function testAHiddenMeetingIsStillARowAndSaysItIsHidden(): void
    {
        $built = TodayPlanCard::build(
            [],
            [$this->meetingChip('Standup', '10:00', 30, null, GoogleEventChip::TYPE, 'evt-standup', true)],
            [],
            0
        );

        $this->assertCount(1, $built['rows']);
        $this->assertTrue($built['rows'][0]['eventHidden']);
        $this->assertSame('evt-standup', $built['rows'][0]['eventId']);
    }

    /**
     * ⚠️ A SUBSCRIBED `.ics` MEETING CARRIES NOTHING, and that is the whole
     * reason the key is read off the chip rather than assumed from the row
     * being a meeting. An `.ics` feed publishes no per-event address and no id
     * this product could ask its own cache about, so there is no panel to open
     * and no endpoint behind any menu row — and the partial draws it exactly as
     * it always did.
     */
    public function testASubscribedMeetingHasNoEventIdentity(): void
    {
        $built = TodayPlanCard::build(
            [],
            [$this->meetingChip('Bin day', '07:00', 15, null, SubscribedEventChip::TYPE)],
            [],
            0
        );

        $this->assertNull($built['rows'][0]['eventId']);
        $this->assertFalse($built['rows'][0]['eventHidden']);
    }

    // ---------------------------------------------------------------- sort

    public function testRowsSortByStartMinuteAcrossAllThreeSources(): void
    {
        $built = TodayPlanCard::build(
            [$this->blockChip('Block at 14', '14:00')],
            [$this->meetingChip('Meeting at 09', '09:00')],
            [$this->taskRow('Task at 11', '11:00', 30)],
            0
        );

        $this->assertSame(
            ['Meeting at 09', 'Task at 11', 'Block at 14'],
            array_column($built['rows'], 'title')
        );
    }

    public function testEqualStartMinutesTieBreakOnTitle(): void
    {
        $built = TodayPlanCard::build(
            [$this->blockChip('Zebra', '09:00')],
            [$this->meetingChip('Alpha', '09:00')],
            [],
            0
        );

        $this->assertSame(['Alpha', 'Zebra'], array_column($built['rows'], 'title'));
    }

    // ------------------------------------------------------ timed-only filter

    public function testAnAllDayMeetingIsExcluded(): void
    {
        $built = TodayPlanCard::build(
            [],
            [$this->meetingChip('Public holiday', null)],
            [],
            0
        );

        $this->assertSame([], $built['rows']);
        $this->assertSame(0, $built['total']);
    }

    public function testTimedMeetingsAndTasksSurviveTheFilter(): void
    {
        $built = TodayPlanCard::build(
            [],
            [$this->meetingChip('Standup', '09:00')],
            [$this->taskRow('Send invoice', '10:00', 15)],
            0
        );

        $this->assertCount(2, $built['rows']);
    }

    // ------------------------------------------------------------- done flag

    public function testADoneBlockCarriesTheFlagAndAMeetingNeverDoes(): void
    {
        $built = TodayPlanCard::build(
            [$this->blockChip('Ticked', '09:00', 30, true)],
            [$this->meetingChip('Standup', '10:00')],
            [],
            0
        );

        $byTitle = array_column($built['rows'], 'done', 'title');

        $this->assertTrue($byTitle['Ticked']);
        $this->assertFalse($byTitle['Standup']);
    }

    // ---------------------------------------------------------------- urls

    public function testABlockRowUsesOpenUrlNotUrl(): void
    {
        $built = TodayPlanCard::build(
            [$this->blockChip('Write the report', '09:00', 30, false, '/items/9/open')],
            [],
            [],
            0
        );

        $this->assertSame('/items/9/open', $built['rows'][0]['url']);
    }

    public function testABareBlockAndAFreeBusyMeetingCarryNoUrl(): void
    {
        $built = TodayPlanCard::build(
            [$this->blockChip('Lunch', '12:00')],
            [$this->meetingChip('Busy', '13:00', 30, null, SubscribedEventChip::TYPE)],
            [],
            0
        );

        $this->assertNull($built['rows'][0]['url']);
        $this->assertNull($built['rows'][1]['url']);
    }

    // -------------------------------------------- an undeclared length defaults

    public function testAnUndeclaredLengthUsesTheAgendasDefault(): void
    {
        $built = TodayPlanCard::build(
            [$this->blockChip('No stated length', '09:00', null)],
            [],
            [],
            0
        );

        $this->assertSame(\App\Services\DayAgenda::DEFAULT_MINUTES, $built['rows'][0]['minutes']);
        $this->assertSame(540 + \App\Services\DayAgenda::DEFAULT_MINUTES, $built['rows'][0]['endMinutes']);
    }

    // ---------------------------------------------------- next-up boundary

    public function testNowExactlyAtARowsStartIsUpcoming(): void
    {
        // 09:00-10:00, now = 09:00 exactly (540 minutes).
        $built = TodayPlanCard::build([$this->blockChip('Row', '09:00', 60)], [], [], 540);

        $this->assertSame(0, $built['nextUpIndex']);
    }

    public function testNowExactlyAtARowsEndHasAlreadyPassed(): void
    {
        // 09:00-10:00, now = 10:00 exactly (600 minutes): the row has fully
        // elapsed and is not the next one up.
        $built = TodayPlanCard::build([$this->blockChip('Row', '09:00', 60)], [], [], 600);

        $this->assertNull($built['nextUpIndex']);
    }

    public function testOneMinuteBeforeARowsEndItIsStillUpcoming(): void
    {
        $built = TodayPlanCard::build([$this->blockChip('Row', '09:00', 60)], [], [], 599);

        $this->assertSame(0, $built['nextUpIndex']);
    }

    public function testTheFirstRowNotYetPassedIsNextUp(): void
    {
        $built = TodayPlanCard::build(
            [
                $this->blockChip('Early, over by now', '08:00', 30),
                $this->blockChip('Also over', '08:30', 30),
                $this->blockChip('Still ahead', '10:00', 30),
            ],
            [],
            [],
            // 09:30 — both morning blocks have ended, the third has not started.
            570
        );

        $this->assertSame(2, $built['nextUpIndex']);
        $this->assertSame('Still ahead', $built['rows'][2]['title']);
    }

    // ------------------------------------------------------------ now-line

    public function testTheNowLineSitsAtTheSameIndexAsNextUp(): void
    {
        $built = TodayPlanCard::build(
            // 08:00-08:30 has ended by 08:40; 10:00-10:30 has not started.
            [$this->blockChip('Past', '08:00', 30), $this->blockChip('Ahead', '10:00', 30)],
            [],
            [],
            520
        );

        $this->assertSame($built['nextUpIndex'], $built['nowLineIndex']);
        $this->assertSame(1, $built['nowLineIndex']);
    }

    public function testTheNowLineIsOmittedWhenEveryRowHasPassed(): void
    {
        $built = TodayPlanCard::build(
            [$this->blockChip('Done for the day', '08:00', 30)],
            [],
            [],
            // 09:00 — after the one row's 08:30 end.
            540
        );

        $this->assertNull($built['nowLineIndex']);
    }

    public function testTheNowLineIsOmittedWhenThereAreNoRowsAtAll(): void
    {
        $built = TodayPlanCard::build([], [], [], 540);

        $this->assertNull($built['nowLineIndex']);
        $this->assertSame([], $built['rows']);
    }

    public function testTheNowLineCanSitAboveEveryRowWhenNothingHasStarted(): void
    {
        $built = TodayPlanCard::build(
            [$this->blockChip('Not started yet', '09:00', 30)],
            [],
            [],
            // 07:00 — well before the one row's start.
            420
        );

        $this->assertSame(0, $built['nowLineIndex']);
    }

    // --------------------------------------------------------- cap + overflow

    public function testARowPastTheCapIsCountedNotDrawn(): void
    {
        $blocks = [];

        for ($i = 0; $i < TodayPlanCard::ROW_CAP + 3; $i++) {
            $blocks[] = $this->blockChip('Block ' . $i, sprintf('%02d:00', 6 + $i), 30);
        }

        $built = TodayPlanCard::build($blocks, [], [], 0);

        $this->assertCount(TodayPlanCard::ROW_CAP, $built['rows']);
        $this->assertSame(TodayPlanCard::ROW_CAP + 3, $built['total']);
        $this->assertSame(3, $built['overflow']);
    }

    public function testACardThatFitsHasNoOverflow(): void
    {
        $built = TodayPlanCard::build([$this->blockChip('One row', '09:00')], [], [], 0);

        $this->assertSame(0, $built['overflow']);
        $this->assertSame(1, $built['total']);
        $this->assertFalse($built['overflowUpcoming']);
    }

    // ------------------------------------------------- next-up past the cap

    /**
     * ⚠️ THE BUG AN ADVERSARIAL REVIEW CAUGHT. The first draft searched only
     * the post-cap slice for the next-up row: eight already-finished rows
     * shown plus an unfinished ninth pushed into the overflow reported
     * `nextUpIndex`/`nowLineIndex` both null — nothing emphasised, no
     * now-line — which read as "your whole day is over" to a reader who
     * still had a 19:00 row waiting one press away in the planner.
     */
    public function testNextUpPastTheCapSetsOverflowUpcomingInsteadOfGoingSilent(): void
    {
        $blocks = [];

        // Eight finished rows, 06:00 through 13:00 — all past by 14:00.
        for ($i = 0; $i < TodayPlanCard::ROW_CAP; $i++) {
            $blocks[] = $this->blockChip('Morning ' . $i, sprintf('%02d:00', 6 + $i), 30);
        }

        // A ninth, unfinished, in the overflow.
        $blocks[] = $this->blockChip('Evening review', '19:00', 30);

        // 14:00 — every shown row has ended; 19:00 has not started.
        $built = TodayPlanCard::build($blocks, [], [], 14 * 60);

        $this->assertCount(TodayPlanCard::ROW_CAP, $built['rows']);
        $this->assertSame(1, $built['overflow']);
        $this->assertNull($built['nextUpIndex']);
        $this->assertNull($built['nowLineIndex']);
        $this->assertTrue($built['overflowUpcoming']);
    }

    /**
     * ⚠️ THE OTHER SIDE OF THE SAME BOUNDARY. When the next-up row is the
     * LAST SHOWN one — index 7, exactly at the cap's edge, not past it —
     * this is the ordinary case: shown, emphasised, now-line above it, and
     * `overflowUpcoming` stays false even though the card is otherwise
     * indistinguishable in shape from the test above (eight shown, one
     * overflow).
     */
    public function testNextUpExactlyAtTheLastShownRowIsTheOrdinaryCase(): void
    {
        $blocks = [];

        // Seven finished rows, 06:00 through 12:00.
        for ($i = 0; $i < TodayPlanCard::ROW_CAP - 1; $i++) {
            $blocks[] = $this->blockChip('Morning ' . $i, sprintf('%02d:00', 6 + $i), 30);
        }

        // The eighth (index 7, the last SHOWN row): unfinished.
        $blocks[] = $this->blockChip('Still ahead', '13:00', 30);

        // A ninth, also unfinished, but past the cap — proves the search
        // stops at the FIRST unfinished row, not the last one in the array.
        $blocks[] = $this->blockChip('Further out', '19:00', 30);

        // 12:30 — the seven morning rows have ended; 13:00 has not started.
        $built = TodayPlanCard::build($blocks, [], [], (12 * 60) + 30);

        $this->assertCount(TodayPlanCard::ROW_CAP, $built['rows']);
        $this->assertSame(1, $built['overflow']);
        $this->assertSame(TodayPlanCard::ROW_CAP - 1, $built['nextUpIndex']);
        $this->assertSame('Still ahead', $built['rows'][TodayPlanCard::ROW_CAP - 1]['title']);
        $this->assertSame($built['nextUpIndex'], $built['nowLineIndex']);
        $this->assertFalse($built['overflowUpcoming']);
    }

    /**
     * ⚠️ overflowUpcoming IS NOT "overflow > 0" — a card can have both
     * overflow AND a shown next-up row at once, which is the common case
     * for a reader mid-morning with more planned than the card can show.
     */
    public function testOverflowUpcomingStaysFalseWhenNextUpIsStillShown(): void
    {
        $blocks = [];

        for ($i = 0; $i < TodayPlanCard::ROW_CAP + 2; $i++) {
            $blocks[] = $this->blockChip('Block ' . $i, sprintf('%02d:00', 6 + $i), 30);
        }

        // Before anything has started: every row, shown or not, is upcoming.
        $built = TodayPlanCard::build($blocks, [], [], 0);

        $this->assertSame(2, $built['overflow']);
        $this->assertSame(0, $built['nextUpIndex']);
        $this->assertFalse($built['overflowUpcoming']);
    }

    // ------------------------------------------------------- the ↻, phase A2

    /**
     * ⚠️ THE ROW CARRIES THE RULE, AND `repeats` IS DERIVED FROM IT HERE. Two
     * keys saying one fact are two keys free to disagree, and the one that
     * disagrees draws a ↻ over a row whose ⋯ offers nothing to press — which is
     * precisely the state A1 refused to ship when it left the badge off
     * altogether.
     */
    public function testABlockRowCarriesTheSeriesItBelongsTo(): void
    {
        $chip = $this->blockChip('Deep work', '09:00');
        $chip['recurrence'] = [
            'id' => 4,
            'frequency' => 'weekly',
            'interval' => 1,
            'weekdays' => '1,3',
            'ends_on' => null,
        ];

        $row = TodayPlanCard::build([$chip], [], [], 0)['rows'][0];

        $this->assertTrue($row['repeats']);
        $this->assertSame(4, $row['blockRepeat']['id']);
        $this->assertSame($row['blockRepeat'] !== null, $row['repeats']);
    }

    /**
     * ⚠️ EVERY ROW CARRIES BOTH KEYS, null/false where they do not apply — the
     * card's own rule for its identity keys, so the partial reads them without a
     * chain of `isset()`s over three different shapes. A meeting and a task can
     * never repeat as far as THIS card is concerned: a task's own recurrence is
     * a different fact about a different table, drawn as `data-repeats` on its
     * board card and its list row.
     */
    public function testEveryOtherRowStatesTheSeriesKeysAsAbsent(): void
    {
        $built = TodayPlanCard::build(
            [$this->blockChip('Lunch', '12:00')],
            [$this->meetingChip('Stand-up', '09:00')],
            [['id' => 5, 'title' => 'Report', 'time' => '15:00', 'minutes' => 30, 'url' => '/x', 'can_edit' => true, 'type' => 'task']],
            0
        );

        foreach ($built['rows'] as $row) {
            $this->assertArrayHasKey('repeats', $row);
            $this->assertArrayHasKey('blockRepeat', $row);
            $this->assertFalse($row['repeats']);
            $this->assertNull($row['blockRepeat']);
        }
    }
}
