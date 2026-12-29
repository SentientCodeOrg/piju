<?php

namespace Tests\Tasks;

use App\Contracts\HostClock;
use App\Services\DueBucket;
use App\Services\DueLabel;
use App\Services\FocusPick;
use App\Services\TaskGrouping;
use Carbon\CarbonImmutable;
use Illuminate\Support\Carbon;
use DateTimeZone;
use PHPUnit\Framework\Attributes\DataProvider;
use ReflectionMethod;
use stdClass;
use Tests\TestCase;

/**
 * The day is required, not defaulted — and it is the reader's OWN day.
 *
 * ⚠️ THIS IS THE SAME SEAM `ReaderClockTest::testDueTodayAsksTheReadersOwnDate()`
 * CLOSES FOR `TaskDateWindow::apply()`, asked of the other three services that
 * had it: {@see DueLabel}, {@see DueBucket} and {@see TaskGrouping} each
 * answered "is this due today" from a `?Carbon $today = null` parameter that
 * fell back to `Carbon::now()` — the PROCESS clock — so a caller who forgot the
 * argument still got a label or a bucket back, cut against the server's
 * midnight rather than the reader's. A wrong answer that still returns rows is
 * the shape every bug in dev-docs/2026-09-02-pijuapp-time-zones.md had; the
 * fix, following that document's own rule, is that the default is GONE rather
 * than redirected — a caller who cannot name a day must not be handed the
 * machine's.
 *
 * ⚠️ AND MAKING IT REQUIRED IS WHAT BROKE IT, WHICH IS WHY THIS FILE IS NOW A
 * ZONE MATRIX. Handing those three a genuine `HostClock` midnight for the first
 * time put a zone-CARRYING instant on one side of every comparison and a
 * zone-naive `createFromFormat('!Y-m-d', …)` parse on the other. They had only
 * ever been correct because both sides were UTC-naive: with
 * `PIJU_TIMEZONE=Europe/Rome` in production every reader has a non-zero offset,
 * `DueBucket::TODAY` became unreachable, and a task due today rendered red
 * "overdue" for a New York reader and "Tomorrow" for an Auckland one.
 *
 * ⚠️ AN EARLIER VERSION OF THIS FILE COULD NOT SEE ANY OF THAT, and the reason
 * is worth keeping: its fake clock returned `new DateTimeZone('UTC')` and a
 * UTC `nowFor()` for every reader, unconditionally — the one input under which
 * all three services were correct. It separated its two readers by a MOMENT and
 * never by a ZONE, so every assertion in it would also have passed against the
 * pre-change code. `phpunit.xml` pins `PIJU_TIMEZONE=UTC` and no fixture sets
 * `users.timezone` (see `ReaderClockTest`'s own docblock at length), so a test
 * here that does not bind a zone-carrying clock proves nothing whatsoever.
 * {@see self::bindClock()} names a real zone per reader for exactly that
 * reason.
 *
 * ⚠️ TWO KINDS OF ASSERTION, BECAUSE ONE KIND CANNOT CATCH BOTH WAYS THIS CAN
 * REGRESS. The BEHAVIOURAL cases prove the answer is the reader's; the
 * STRUCTURAL one reflects over each signature and fails the moment a default
 * reappears, whether or not any assertion above happens to exercise it.
 */
final class ReaderDayRequiredTest extends TestCase
{
    /**
     * A clock that puts each reader in their own ZONE, on their own date.
     *
     * ⚠️ THE ZONE IS PART OF THE ANSWER AND IT USED NOT TO BE. A fake that
     * hands back UTC for everybody is not a fake of {@see \App\Support\Clock},
     * it is a fake of the one reader this product does not have — and it is
     * what let a whole class of bug through this file untouched. Each entry is
     * `[moment, zone]`, and the moment is read IN that zone.
     *
     * @param array<int, array{0: string, 1: string}> $byUser Reader id =>
     *        ['Y-m-d H:i:s', 'Area/City'].
     */
    private function bindClock(array $byUser): void
    {
        $this->app->bind(HostClock::class, fn (): HostClock => new class ($byUser) implements HostClock {
            /** @param array<int, array{0: string, 1: string}> $byUser */
            public function __construct(private readonly array $byUser)
            {
            }

            public function timezoneFor(int $userId): DateTimeZone
            {
                return new DateTimeZone($this->byUser[$userId][1]);
            }

            public function nowFor(int $userId): CarbonImmutable
            {
                return CarbonImmutable::parse($this->byUser[$userId][0], $this->timezoneFor($userId));
            }
        });
    }

    /**
     * Reader `$id`'s own midnight, exactly as a controller threads it.
     */
    private function today(int $id): Carbon
    {
        return Carbon::instance(app(HostClock::class)->nowFor($id))->startOfDay();
    }

    /**
     * A task-shaped plain object — {@see \Tests\Unit\Tasks\TaskGroupingTest::task()}'s
     * own minimal shape: this class reads properties and nothing else.
     */
    private function task(?string $dueDate): stdClass
    {
        $task = new stdClass();
        $task->id = 1;
        $task->due_date = $dueDate;
        $task->created_at = null;
        $task->updated_at = null;
        $task->completed_at = null;
        $task->priority = null;
        $task->assignee = null;
        $task->creator = null;
        $task->space = null;
        $task->labels = [];

        return $task;
    }

    // -------------------------------------------------- the zone matrix

    /**
     * Five zones spanning UTC−4 to UTC+14, each at three hours of their own
     * day: one where their date is a day AHEAD of UTC's, one where it is a day
     * BEHIND, and one in the middle.
     *
     * @return array<string, array{0: string, 1: string}>
     */
    public static function readerZoneProvider(): array
    {
        $cases = [];

        foreach (['UTC', 'Europe/Rome', 'America/New_York', 'Pacific/Auckland', 'Pacific/Kiritimati'] as $zone) {
            foreach (['00:30', '09:00', '23:30'] as $hour) {
                $cases["$zone at $hour"] = [$zone, "2026-09-15 $hour:00"];
            }
        }

        return $cases;
    }

    /**
     * ⚠️ THE ONE TEST THAT WOULD HAVE CAUGHT IT. A task due on the reader's own
     * day is due TODAY — in every zone, at every hour of that day, and whether
     * or not UTC happens to agree about what the date is.
     *
     * Before the fix this passed for UTC alone: Rome said "soon", New York said
     * "overdue", Auckland and Kiritimati said "soon" and "Tomorrow". Production
     * runs `PIJU_TIMEZONE=Europe/Rome`, so no reader anywhere had a zero offset
     * and `DueBucket::TODAY` could not be reached by anybody.
     */
    #[DataProvider('readerZoneProvider')]
    public function testADateOnTheReadersOwnDayIsTodayInEveryZone(string $zone, string $at): void
    {
        $this->bindClock([1 => [$at, $zone]]);

        $today = $this->today(1);
        $due = $today->format('Y-m-d');

        $this->assertSame(
            DueBucket::TODAY,
            DueBucket::for($due, $today),
            "a task due on a $zone reader's own day ($due, read at $at) was not in the TODAY bucket."
        );

        $this->assertSame(
            DueLabel::TODAY,
            DueLabel::classify($due, $today)['kind'],
            "a task due on a $zone reader's own day ($due, read at $at) was not classified as today."
        );

        $this->assertSame(__('app.when_today'), DueLabel::for($due, $today));
        $this->assertNull(DueLabel::lateBy($due, $today), "a task due on a $zone reader's own day was reported late.");
    }

    /**
     * ⚠️ THE SAME MATRIX EITHER SIDE OF THE READER'S OWN DAY, so the fix cannot
     * have been "call everything today". Yesterday is overdue by one and named;
     * tomorrow is soon and named; neither may depend on the reader's offset.
     */
    #[DataProvider('readerZoneProvider')]
    public function testTheDaysEitherSideOfTheReadersOwnAreTheirsToo(string $zone, string $at): void
    {
        $this->bindClock([1 => [$at, $zone]]);

        $today = $this->today(1);
        $yesterday = $today->copy()->subDay()->format('Y-m-d');
        $tomorrow = $today->copy()->addDay()->format('Y-m-d');

        $this->assertSame(DueBucket::OVERDUE, DueBucket::for($yesterday, $today), "$zone at $at");
        $this->assertSame(DueLabel::YESTERDAY, DueLabel::classify($yesterday, $today)['kind'], "$zone at $at");
        $this->assertSame(1, DueLabel::lateBy($yesterday, $today), "$zone at $at");

        $this->assertSame(DueBucket::SOON, DueBucket::for($tomorrow, $today), "$zone at $at");
        $this->assertSame(DueLabel::TOMORROW, DueLabel::classify($tomorrow, $today)['kind'], "$zone at $at");
        $this->assertNull(DueLabel::lateBy($tomorrow, $today), "$zone at $at");
    }

    /**
     * ⚠️ UTC+12 EXACTLY, WHICH IS WHERE `round()` CHANGES ITS MIND.
     * {@see DueLabel::classify()} takes whole days as
     * `round((parsed − today) / 86400)`, which quietly absorbed any offset
     * under twelve hours — so Rome and New York went on saying "Today" while
     * `DueBucket` beside them said "soon" and "overdue", and the two halves of
     * one chip disagreed with nothing on screen to say so.
     *
     * At twelve hours dead the quotient is 0.5 and PHP's `round()` goes AWAY
     * from zero: 1, "Tomorrow", for a task due today. That is Pacific/Auckland
     * in this half of the year, and with it Fiji, Chatham, Kamchatka,
     * Kiritimati, Samoa and Tonga.
     *
     * Pinned on its own rather than left to the matrix because it is the only
     * boundary in this file where the OLD code was wrong for an arithmetic
     * reason rather than an ordering one, and a future edit reaching for
     * `round()` again should fail here by name.
     */
    public function testDueLabelDoesNotRoundTheReadersDayIntoTomorrow(): void
    {
        $this->bindClock([1 => ['2026-09-15 09:00:00', 'Pacific/Auckland']]);

        $today = $this->today(1);

        $this->assertSame(
            12 * 3600,
            $today->getOffset(),
            'this case is only sharp at exactly UTC+12 — pick another date if Auckland has moved.'
        );

        $this->assertSame(DueLabel::TODAY, DueLabel::classify('2026-09-15', $today)['kind']);
        $this->assertSame(__('app.when_today'), DueLabel::for('2026-09-15', $today));
    }

    // ------------------------------------------------------- behavioural

    /**
     * ⚠️ ONE DUE DATE, TWO READERS, TWO WORDS. Reader 1 is still on the 6th
     * when this due date arrives — it is tomorrow, to them. Reader 2 is
     * already on the 7th — it is today, to them. `DueLabel::for()` must say
     * so differently for the two, which it can only do if it was handed each
     * reader's own day rather than one shared, process-wide answer.
     *
     * ⚠️ AND THEY ARE SEPARATED BY A ZONE, NOT ONLY A MOMENT. Both readers are
     * at the same instant here — 21:00 UTC on the 6th — and it is Sunday
     * evening in London and Monday morning in Auckland. A version of this that
     * put both on UTC and moved the clock instead never touched the half of the
     * question that was broken.
     */
    public function testDueLabelForSaysADifferentWordToEachReader(): void
    {
        $this->bindClock([
            1 => ['2026-09-06 22:00:00', 'Europe/London'],   // 21:00 UTC, still the 6th.
            2 => ['2026-09-07 09:00:00', 'Pacific/Auckland'], // 21:00 UTC, already the 7th.
        ]);

        $clock = app(HostClock::class);

        $this->assertSame(
            $clock->nowFor(1)->getTimestamp(),
            $clock->nowFor(2)->getTimestamp(),
            'the two readers are meant to be at ONE instant in two zones — that is the whole point of this case.'
        );

        $dueDate = '2026-09-07';
        $today1 = $this->today(1);
        $today2 = $this->today(2);

        $this->assertSame(DueLabel::TOMORROW, DueLabel::classify($dueDate, $today1)['kind']);
        $this->assertSame(DueLabel::TODAY, DueLabel::classify($dueDate, $today2)['kind']);

        $said1 = DueLabel::for($dueDate, $today1);
        $said2 = DueLabel::for($dueDate, $today2);

        $this->assertNotSame($said1, $said2, 'the same due date read the same way for two readers on either side of midnight.');
        $this->assertSame(__('app.when_tomorrow'), $said1);
        $this->assertSame(__('app.when_today'), $said2);
    }

    /**
     * ⚠️ `lateBy()` IS THE SHARPEST VERSION OF THE SAME QUESTION: one reader
     * has not reached this due date yet (not late), and the other reader's day
     * has already passed it (late by one). A shared, server-side answer cannot
     * be right for both.
     */
    public function testDueLabelLateByDisagreesAcrossTheBoundary(): void
    {
        $this->bindClock([
            1 => ['2026-09-06 23:00:00', 'Europe/Rome'],
            2 => ['2026-09-08 01:00:00', 'America/New_York'],
        ]);

        $dueDate = '2026-09-07';

        $this->assertNull(DueLabel::lateBy($dueDate, $this->today(1)), 'a due date the reader has not reached yet was reported late.');
        $this->assertSame(1, DueLabel::lateBy($dueDate, $this->today(2)));
    }

    /**
     * ⚠️ THE SAME BOUNDARY, ASKED OF `DueBucket`. Reader 1's today has not
     * reached the due date (it falls inside "soon"); reader 2's today IS the
     * due date ("today"). {@see \App\Services\HomeScreen::taskRows()} and
     * {@see \App\Services\FocusPick::rank()} both order a whole page by this.
     */
    public function testDueBucketForPlacesTheSameDateInDifferentBuckets(): void
    {
        $this->bindClock([
            1 => ['2026-09-06 23:00:00', 'Europe/Rome'],
            2 => ['2026-09-07 01:00:00', 'America/New_York'],
        ]);

        $dueDate = '2026-09-07';

        $this->assertSame(DueBucket::SOON, DueBucket::for($dueDate, $this->today(1)));
        $this->assertSame(DueBucket::TODAY, DueBucket::for($dueDate, $this->today(2)));
    }

    /**
     * `DueBucket::group()` — the same boundary, over a lane of rows rather
     * than one date, which is the shape {@see \App\Services\HomeScreen} and
     * `app.partials.board`/`app.partials.list` actually call.
     */
    public function testDueBucketGroupBucketsALaneDifferentlyPerReader(): void
    {
        $this->bindClock([
            1 => ['2026-09-06 23:00:00', 'Europe/Rome'],
            2 => ['2026-09-07 01:00:00', 'America/New_York'],
        ]);

        $items = [['due_date' => '2026-09-07']];

        $this->assertSame([DueBucket::SOON], array_keys(DueBucket::group($items, $this->today(1))));
        $this->assertSame([DueBucket::TODAY], array_keys(DueBucket::group($items, $this->today(2))));
    }

    /**
     * `TaskGrouping::group()`'s `due` grouping — the heading a board or a list
     * actually draws, over one task with one due date, bucketed differently
     * for two readers either side of midnight.
     */
    public function testTaskGroupingGroupsByDueDifferentlyPerReader(): void
    {
        $this->bindClock([
            1 => ['2026-09-06 23:00:00', 'Europe/Rome'],
            2 => ['2026-09-07 01:00:00', 'America/New_York'],
        ]);

        $tasks = [$this->task('2026-09-07')];

        $byReader1 = TaskGrouping::from('due')->group($tasks, $this->today(1));
        $byReader2 = TaskGrouping::from('due')->group($tasks, $this->today(2));

        $this->assertSame(DueBucket::SOON, $byReader1[0]['key']);
        $this->assertSame(DueBucket::TODAY, $byReader2[0]['key']);
    }

    /**
     * ⚠️ A DUE DATE IS NEVER PUT THROUGH A ZONE, WHICH IS THE OTHER HALF OF THE
     * RULE AND THE EASIER BUG TO WRITE. `due_date` is a `date` column: a task
     * due on the 3rd is due on the 3rd everywhere, and "converting" it into the
     * reader's zone would move it to the 2nd for every reader west of wherever
     * the conversion started — a worse defect than the one this file is about,
     * and one no amount of "TODAY works now" would notice.
     *
     * So: one due date, five zones, and the number of days between it and each
     * reader's own day is the same number for all of them.
     */
    public function testADueDateIsNotShiftedByTheReadersZone(): void
    {
        foreach (['UTC', 'Europe/Rome', 'America/New_York', 'Pacific/Auckland', 'Pacific/Kiritimati'] as $zone) {
            $this->bindClock([1 => ['2026-09-15 12:00:00', $zone]]);

            $today = $this->today(1);

            $this->assertSame('2026-09-15', $today->format('Y-m-d'), "a $zone reader is meant to be on the 15th.");

            // ⚠️ ON THE BUCKET BOUNDARY, NOT TWELVE OR FIFTEEN DAYS OFF IT.
            // The 3rd and the 30th below leave a due date safely inside its
            // bucket even after a one-day shift, which is decorative against
            // the exact defect this test's own name promises to catch: move
            // the due date and the bucket has to move with it, or the test
            // cannot tell "shifted" from "not". '2026-09-14' is today minus
            // one — the LAST day {@see DueBucket::for()} still calls
            // OVERDUE — so a one-day shift makes it TODAY. '2026-09-23' is
            // today plus `DueBucket::SOON_DAYS` (7) plus one — the FIRST day
            // it calls LATER, since the 22nd is still SOON — so a one-day
            // shift makes it SOON.
            $this->assertSame(DueBucket::OVERDUE, DueBucket::for('2026-09-14', $today), "the 14th moved for a $zone reader.");
            $this->assertSame(12, DueLabel::lateBy('2026-09-03', $today), "the 3rd is twelve days back, and was not for a $zone reader.");
            $this->assertSame(DueBucket::LATER, DueBucket::for('2026-09-23', $today), "the 23rd moved for a $zone reader.");
        }
    }

    // ------------------------------------------------------------ stamps

    /**
     * Readers whose own day is NOT the UTC day at the moment they look, each
     * with the hour of their local day to look at it.
     *
     * @return array<string, array{0: string, 1: string}>
     */
    public static function stampZoneProvider(): array
    {
        return [
            // 01:00 in Rome is 23:00 UTC the day before.
            'Europe/Rome just after midnight' => ['Europe/Rome', '2026-09-15 01:00:00'],
            // 01:00 in Auckland is 13:00 UTC the day before.
            'Pacific/Auckland just after midnight' => ['Pacific/Auckland', '2026-09-15 01:00:00'],
            // 23:30 in New York is 03:30 UTC the day after.
            'America/New_York just before midnight' => ['America/New_York', '2026-09-15 23:30:00'],
            // The zone the old fake pretended everybody was in.
            'UTC just after midnight' => ['UTC', '2026-09-15 01:00:00'],
        ];
    }

    /**
     * ⚠️ RULE ONE OF THIS WHOLE CHANGE, AND THE HALF THAT NEEDS THE READER'S
     * ZONE RATHER THAN ONLY THEIR DAY. `created_at`, `updated_at` and
     * `completed_at` are `timestamptz` — an instant — and which of a PERSON'S
     * days that instant fell on is a question about the person.
     * `TaskGrouping::dayOf()` read `format('Y-m-d')` straight off the stored
     * value, which is the UTC day and nobody else's, so a Rome reader at 01:00
     * found the task they raised thirty minutes earlier filed under "Last 7
     * days" — the YESTERDAY arm of `pastBucket()` was unreachable for any
     * non-zero offset, and TODAY held only what UTC agreed was today.
     *
     * Thirty minutes old is the sharpest form of it: there is no reading of
     * "recent" under which that row belongs anywhere but the first heading.
     */
    #[DataProvider('stampZoneProvider')]
    public function testAFreshStampIsTodayInTheReadersOwnZone(string $zone, string $at): void
    {
        $this->bindClock([1 => [$at, $zone]]);

        $now = Carbon::instance(app(HostClock::class)->nowFor(1));
        $today = $now->copy()->startOfDay();

        // What the column holds: the instant, in storage's own zone.
        $stamp = $now->copy()->subMinutes(30)->setTimezone('UTC');

        foreach (['created' => 'created_at', 'modified' => 'updated_at', 'completed' => 'completed_at'] as $key => $property) {
            // ⚠️ BOTH SHAPES, because {@see TaskGrouping::stampDayOf()} has to
            // read both: a cast hands back a Carbon and an undeclared cast
            // hands back the driver's string.
            foreach ([$stamp->copy(), $stamp->format('Y-m-d H:i:s')] as $value) {
                $task = $this->task(null);
                $task->{$property} = $value;

                $groups = TaskGrouping::from($key)->group([$task], $today);

                $this->assertSame(
                    TaskGrouping::TODAY,
                    $groups[0]['key'],
                    "a $zone reader's thirty-minute-old $property (stored as {$stamp->format('Y-m-d H:i:s')} UTC) was not filed under Today."
                );
            }
        }
    }

    /**
     * ⚠️ AND YESTERDAY IS REACHABLE AGAIN, which is the arm that had no
     * occupants at all for a reader with an offset. Twenty-three hours back
     * from 01:00 is 02:00 on the reader's previous day — theirs, yesterday, and
     * not a question UTC gets a vote on.
     */
    #[DataProvider('stampZoneProvider')]
    public function testYesterdaysStampIsYesterdayInTheReadersOwnZone(string $zone, string $at): void
    {
        $this->bindClock([1 => [$at, $zone]]);

        $now = Carbon::instance(app(HostClock::class)->nowFor(1));
        $today = $now->copy()->startOfDay();

        $task = $this->task(null);
        $task->created_at = $today->copy()->subDay()->addHours(2)->setTimezone('UTC');

        $groups = TaskGrouping::from('created')->group([$task], $today);

        $this->assertSame(TaskGrouping::YESTERDAY, $groups[0]['key'], "$zone at $at");
    }

    /**
     * ⚠️ AND THE SAME CLASS'S `created`/`modified`/`completed` GROUPINGS,
     * WHICH BUCKET A STORED INSTANT RATHER THAN A DEADLINE — `byStamp()`'s own
     * `?? Carbon::now()` was the second fallback this batch removed. One fixed
     * `created_at` reads as "Today" for a reader whose own day has not yet
     * turned over past it, and as "Yesterday" for a reader whose day already
     * has — the stamp does not move, only the reader's clock does.
     *
     * ⚠️ BOTH READERS USED TO BE BOUND TO 'UTC' HERE, which is exactly the
     * mistake this file's own class docblock warns against: two readers
     * separated by a MOMENT and never by a ZONE. `byStamp()` reads a stamp
     * through {@see \App\Services\TaskGrouping::stampDayOf()}, which converts
     * the instant into the READER'S zone before asking which day it fell on —
     * {@see \App\Services\TaskGrouping::dayOf()} is the other half of that
     * pair, and it does not convert at all. In UTC the two return the same
     * string for every stamp, so a version of this test bound to 'UTC' alone
     * passed whether `byStamp()` called `stampDayOf()` or the pre-fix
     * `dayOf()` — pinning only the removed `?? Carbon::now()` default, never
     * the conversion the docblock above actually claims to cover. Verified:
     * with both readers on 'UTC', reverting `byStamp()`'s
     * `self::stampDayOf($task->{$property} ?? null, $zone)` back to
     * `self::dayOf($task->{$property} ?? null)` left this test green.
     *
     * So one fixed stamp, two readers in REAL zones on opposite sides of it:
     * Kiritimati (UTC+14) is far enough ahead that 15:00 UTC on the 6th is
     * already 05:00 on the 7th, their own day — reachable only by converting
     * the stamp into their zone. New York (UTC-4) is behind it, so the same
     * stamp is still 11:00 on the 6th to them — one full day short of the 7th
     * their own clock has already turned over into.
     */
    public function testTaskGroupingGroupsByStampDifferentlyPerReader(): void
    {
        $this->bindClock([
            1 => ['2026-09-07 10:00:00', 'Pacific/Kiritimati'], // UTC+14: already the 7th, and the stamp reads as the 7th to them too.
            2 => ['2026-09-07 09:00:00', 'America/New_York'],   // UTC-4: already the 7th, but the stamp still reads as the 6th to them.
        ]);

        $tasks = [$this->task(null)];
        $tasks[0]->created_at = '2026-09-06 15:00:00'; // 15:00 UTC on the 6th — fixed, never moves.

        $byReader1 = TaskGrouping::from('created')->group($tasks, $this->today(1));
        $byReader2 = TaskGrouping::from('created')->group($tasks, $this->today(2));

        $this->assertSame(TaskGrouping::TODAY, $byReader1[0]['key']);
        $this->assertSame(TaskGrouping::YESTERDAY, $byReader2[0]['key']);
    }

    // -------------------------------------------------------- structural

    /**
     * ⚠️ THE REGRESSION SIGNAL FOR THE SEAM ITSELF, the same idea as
     * `ReaderClockTest::assertFileAsksHostClockNotTheProcess()`'s grep, asked
     * with reflection instead because these nine methods are called from
     * dozens of places and a grep over every caller would prove nothing a
     * missed call site could not slip past. If a future edit gives any of
     * these nine a `= null` default (or widens the type back to nullable) to
     * make some caller's life easier, this fails immediately — before the
     * default has a chance to be the server's day again, silently, for
     * whoever forgot to pass one.
     *
     * ⚠️ `DueLabel::classify()`, `FocusPick::rank()` AND `FocusPick::chooseFrom()`
     * WERE MISSING, and `git diff` is what found them: every one of the eleven
     * places this change turned a `?Carbon $today = null` (or `$now`) into a
     * required parameter is in this provider now, save the two `TaskGrouping`
     * privates ({@see \App\Services\TaskGrouping::byDue()} and
     * {@see \App\Services\TaskGrouping::byStamp()}) that only `group()` ever
     * calls and reflection over a private method a caller cannot reach proves
     * nothing a public one does not already. `chooseFrom()`'s day also moved
     * position — ahead of `$skipped`, the same reshuffle `TaskGrouping::group()`
     * went through — which is why its index below is 1, not the last slot.
     *
     * @return array<int, array{0: class-string, 1: string, 2: int}>
     */
    public static function requiredDayParameterProvider(): array
    {
        return [
            'DueLabel::for' => [DueLabel::class, 'for', 1],
            'DueLabel::lateBy' => [DueLabel::class, 'lateBy', 1],
            'DueLabel::forDate' => [DueLabel::class, 'forDate', 1],
            'DueLabel::classify' => [DueLabel::class, 'classify', 1],
            'DueBucket::for' => [DueBucket::class, 'for', 1],
            'DueBucket::group' => [DueBucket::class, 'group', 1],
            'TaskGrouping::group' => [TaskGrouping::class, 'group', 1],
            'FocusPick::rank' => [FocusPick::class, 'rank', 2],
            'FocusPick::chooseFrom' => [FocusPick::class, 'chooseFrom', 1],
        ];
    }

    /**
     * @param class-string $class
     */
    #[DataProvider('requiredDayParameterProvider')]
    public function testTheDayParameterIsRequiredAndNeverNullable(string $class, string $method, int $index): void
    {
        $parameters = (new ReflectionMethod($class, $method))->getParameters();

        $this->assertArrayHasKey(
            $index,
            $parameters,
            "$class::$method() no longer has a parameter at position $index — update this test's index alongside the signature."
        );

        $parameter = $parameters[$index];

        // ⚠️ NAME-CHECKED TOO, so a signature reshuffled around this test
        // (rather than genuinely losing the requirement) is caught here
        // rather than by a confusing failure two asserts down.
        $this->assertContains(
            $parameter->getName(),
            ['today', 'now'],
            "$class::$method()'s parameter at position $index is \${$parameter->getName()}, not the day parameter this test means to pin."
        );

        $this->assertFalse(
            $parameter->isOptional(),
            "$class::$method()'s day parameter must have no default — a caller that cannot name a day must not be handed one."
        );

        $this->assertFalse(
            $parameter->allowsNull(),
            "$class::$method()'s day parameter must not accept null either, or a caller could still silently skip the reader's day."
        );

        $type = $parameter->getType();

        $this->assertNotNull($type, "$class::$method()'s day parameter has no type at all.");
        $this->assertSame(
            Carbon::class,
            $type->getName(),
            "$class::$method()'s day parameter is not typed " . Carbon::class . "."
        );
    }
}
