<?php

namespace SentientOS\Tests\Tasks;

use App\Contracts\HostClock;
use App\Models\Task;
use App\Services\Mine\TaskWireRow;
use App\Services\QuietHours;
use App\Services\SpaceFilters;
use App\Services\TaskWeekCloseService;
use App\Support\Clock;
use Carbon\CarbonImmutable;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use DateTimeZone;
use InvalidArgumentException;
use Tests\TestCase;

/**
 * Whose "today" the product means, when it means today.
 *
 * ⚠️ THIS IS NO LONGER ONLY A SEAM TEST. {@see Clock} answered with
 * `config('app.timezone')` for everybody while this was Sentient OS's module;
 * here it reads `users.timezone` first and falls back to `piju.timezone`, so
 * two readers on one board really can be on two dates — which is what the last
 * two cases pin. The first two remain seam tests: they prove the question is
 * ASKED of somebody, rather than answered by a bare `Carbon::now()`.
 *
 * ⚠️ SO IT IS A REGRESSION TEST FOR A SEAM, NOT FOR A FEATURE. If a later edit
 * puts `Carbon::now()` back into either call path, everything else stays green
 * and this file goes red — which is the only signal there would be.
 *
 * ⚠️ AND BOTH KNOWN GAPS ARE NOW CLOSED, so this file no longer records any.
 * {@see \App\Services\DayAgenda::forDay()} and
 * {@see \App\Services\TaskDateWindow::apply()} were both reader-relative and
 * both on the instance clock; each now takes the day as an argument and each
 * has a caller that knows whose it is. The last two cases guard them, and
 * differently on purpose — see each.
 */
final class ReaderClockTest extends TestCase
{
    /**
     * A clock that puts each reader on their own date.
     *
     * @param array<int, string> $byUser Reader id => 'Y-m-d H:i:s'.
     * @return void
     */
    private function bindClock(array $byUser): void
    {
        $this->app->bind(HostClock::class, fn (): HostClock => new class ($byUser) implements HostClock {
            /** @param array<int, string> $byUser */
            public function __construct(private readonly array $byUser)
            {
            }

            public function timezoneFor(int $userId): DateTimeZone
            {
                return new DateTimeZone('UTC');
            }

            public function nowFor(int $userId): CarbonImmutable
            {
                return CarbonImmutable::parse($this->byUser[$userId], 'UTC');
            }
        });
    }

    /**
     * The same fake, for the cases where the reader's ZONE is the point rather
     * than only the instant.
     *
     * ⚠️ {@see self::bindClock()} ANSWERS IN UTC, DELIBERATELY — its callers
     * express "still Sunday where they are" by choosing the instant, and the
     * zone never reaches the assertion. A window over a `timestamptz` column
     * is the one question where it does: the boundary bound into the query is
     * the reader's midnight converted to UTC, which is only a conversion at all
     * when the reader is somewhere.
     *
     * @param string $at
     * @param string $zone
     * @return void
     */
    private function bindZonedClock(string $at, string $zone): void
    {
        $this->app->bind(HostClock::class, fn (): HostClock => new class ($at, $zone) implements HostClock {
            public function __construct(private readonly string $at, private readonly string $zone)
            {
            }

            public function timezoneFor(int $userId): DateTimeZone
            {
                return new DateTimeZone($this->zone);
            }

            public function nowFor(int $userId): CarbonImmutable
            {
                return CarbonImmutable::parse($this->at, $this->zone);
            }
        });
    }

    /**
     * ⚠️ TWO READERS, ONE MONDAY, TWO ANSWERS. Closing a week is refused before
     * that week has been lived; whether it has been is a question about the
     * reader's date, and these two are on either side of the boundary.
     */
    public function testWhichWeekIsInReachFollowsTheReadersOwnDate(): void
    {
        $this->bindClock([
            // Still the week before: 2026-09-07 has not started for them.
            1 => '2026-09-06 23:00:00',
            // Already inside it.
            2 => '2026-09-07 01:00:00',
        ]);

        $service = app(TaskWeekCloseService::class);

        try {
            $service->close(1, '2026-09-07', null);
            $this->fail('A week the reader has not reached was accepted.');
        } catch (InvalidArgumentException $e) {
            $this->assertNotSame('', $e->getMessage());
        }

        // ⚠️ THE SECOND READER GETS PAST THE REACH CHECK, which is all this
        // asserts — what happens after it is the week-close schema's business
        // and is covered by PlannerWeekCloseTest. Reaching a different failure
        // is the proof that the refusal above was about the date.
        try {
            $service->close(2, '2026-09-07', null);
            $this->assertTrue(true);
        } catch (InvalidArgumentException $e) {
            $this->fail('The same Monday was refused to a reader already in it: ' . $e->getMessage());
        } catch (\Throwable $e) {
            $this->assertStringNotContainsString('week_close_err_window', $e->getMessage());
        }
    }

    /**
     * Quiet hours are the reader's evening, so they are measured on their clock.
     */
    public function testQuietHoursAreMeasuredOnTheReadersClock(): void
    {
        $window = QuietHours::parse(['from' => '22:00', 'to' => '08:00']);

        $this->assertNotNull($window, 'The fixture window did not parse.');

        $inside = QuietHours::releaseAt($window, CarbonImmutable::parse('2026-09-07 23:30:00', 'UTC'));
        $outside = QuietHours::releaseAt($window, CarbonImmutable::parse('2026-09-07 12:00:00', 'UTC'));

        $this->assertNotNull($inside, 'A notification at 23:30 was not held.');
        $this->assertNull($outside, 'A notification at midday was held.');
    }

    /**
     * A reader who has said nothing gets the PRODUCT's default, not the
     * storage zone.
     *
     * ⚠️ `piju.timezone`, NOT `app.timezone`, and the difference is the reason
     * this test changed. `app.timezone` has to stay UTC — it is the zone
     * Eloquent writes timestamps in, and the `pgsql` connection sets none of
     * its own, so Postgres reads them in Etc/UTC and the two agree only there.
     * Reading them back for a human is a separate question with a separate
     * answer, which is what this key is.
     */
    public function testAReaderWhoHasNotSaidGetsTheProductDefault(): void
    {
        config(['piju.timezone' => 'Europe/Rome']);

        // A fresh instance per assertion: the zone is memoised per reader.
        $clock = new Clock();

        $this->assertSame('Europe/Rome', $clock->timezoneFor(1)->getName());
        $this->assertSame(
            $clock->timezoneFor(1)->getName(),
            (new Clock())->timezoneFor(2)->getName(),
            'Two readers with no zone of their own answered differently.'
        );

        config(['piju.timezone' => 'UTC']);

        $this->assertSame('UTC', (new Clock())->timezoneFor(1)->getName());
    }

    /**
     * The one helper every view draws a stored instant through.
     *
     * ⚠️ THE FAILURE IT REPLACES DID NOT LOOK LIKE ONE. A Blade writing
     * `{{ $row->updated_at->format('d/m/Y H:i') }}` formats an Eloquent-cast
     * Carbon, and Eloquent casts in `app.timezone` — the STORAGE zone. So the
     * page printed a UTC clock next to dates other code drew on the reader's,
     * and both looked like times.
     *
     * ⚠️ AND IT MUST NOT TOUCH A CALENDAR DATE, which is the other half of the
     * rule and the more dangerous one: a task due on the 3rd is due on the 3rd
     * everywhere, and converting one moves it to the 2nd for anybody west of
     * the reading zone. The rule is the column — `timestamptz` yes, `date`
     * never — so this asserts the instant case only, which is all the helper is
     * ever given.
     */
    public function testAStoredInstantIsDrawnOnTheReadersClock(): void
    {
        config(['piju.timezone' => 'UTC']);

        // Midnight UTC: every assertion below is on the far side of a date
        // boundary, so a conversion that silently did nothing would show.
        $stored = '2026-03-04 00:30:00';

        $this->assertSame('4 Mar 2026, 12:30 AM', inReaderZone($stored));

        config(['piju.timezone' => 'Pacific/Auckland']);

        // +13:00 in March — the same instant, the next afternoon.
        $this->assertSame('4 Mar 2026, 1:30 PM', inReaderZone($stored));

        $this->assertSame('04/03/2026', inReaderZone($stored, 'd/m/Y'));
        $this->assertSame('', inReaderZone(null), 'A null stamp drew something.');
    }

    /**
     * ⚠️ AND A READER WHO HAS SAID OVERRIDES IT. This is the half that did not
     * exist in Sentient OS, where the clock was the instance's for everybody;
     * `users.timezone` is written from the profile page and is the only thing
     * on this path a person controls.
     */
    public function testTheReadersOwnZoneWinsOverTheDefault(): void
    {
        config(['piju.timezone' => 'UTC']);

        $userId = (int) DB::table('users')->insertGetId([
            'username' => 'clockreader',
            'email' => 'clockreader@example.test',
            'full_name' => 'Clock Reader',
            'timezone' => 'Pacific/Auckland',
        ]);

        $this->assertSame('Pacific/Auckland', (new Clock())->timezoneFor($userId)->getName());
    }

    /**
     * ⚠️ "DUE TODAY" IS THE READER'S TODAY, and these two are on either side of
     * midnight — the same shape as the week-close case at the top of this file,
     * because it is the same question asked of a different surface.
     * `TaskDateWindow::apply()` defaulted to `Carbon::today()`, so a reader in
     * Auckland asking for today's work was answered with the server's day.
     *
     * ⚠️ THE ASSERTION IS ON THE BOUND DATE, NOT ON ROWS, and that is what makes
     * it cheap and exact. `whereDate()` binds the `Y-m-d` string this class
     * chose, so the query says out loud which day it means without a fixture,
     * without a board and without a single row having to exist. A row-counting
     * version would need two tasks a day apart and would then be a test of the
     * seeding.
     *
     * ⚠️ AND IT ASSERTS THE OTHER DATE IS ABSENT, because the filter that is
     * broken is not the one that binds nothing — it is the one that binds
     * somebody else's Tuesday.
     */
    public function testDueTodayAsksTheReadersOwnDate(): void
    {
        $this->bindClock([
            // Still Sunday where they are.
            1 => '2026-09-06 23:00:00',
            // Already Monday where they are.
            2 => '2026-09-07 01:00:00',
        ]);

        $sunday = $this->boundDates(1);
        $monday = $this->boundDates(2);

        $this->assertContains('2026-09-06', $sunday);
        $this->assertNotContains('2026-09-07', $sunday);

        $this->assertContains('2026-09-07', $monday);
        $this->assertNotContains('2026-09-06', $monday);
    }

    /**
     * ⚠️ AND `?created=today` IS A DIFFERENT QUESTION, BECAUSE THE COLUMN IS.
     * `due_date` is a `date` and has no zone to be wrong about; `created_at`,
     * `updated_at` and `completed_at` are `timestamptz`, and `whereDate()`
     * compiles to `column::date`, which Postgres resolves in the SESSION's zone
     * — UTC, since `config/database.php` sets no `timezone` on the connection.
     * Binding the reader's local day against that truncation compared two
     * clocks: for a reader in Auckland at 09:00 local, "created today" began at
     * noon, so nothing they had made that morning was in it and the tail was
     * tomorrow's.
     *
     * ⚠️ THE ASSERTION IS ON THE COMPILED SQL AS WELL AS THE BINDINGS, and it
     * has to be. The neighbour above can read the bound date alone because the
     * date IS the whole predicate; here the right day was bound against the
     * wrong truncation, so bindings-only was exactly the test that passed while
     * the defect shipped. What makes the answer right is that the column is
     * compared to INSTANTS and never cast to a date.
     *
     * @return void
     */
    public function testCreatedTodayIsBoundAsInstantsInTheReadersDay(): void
    {
        // 00:00 on the 7th in Auckland (UTC+12 in September) is 12:00 on the
        // 6th in UTC, which is where the reader's day actually begins.
        $this->bindZonedClock('2026-09-07 09:00:00', 'Pacific/Auckland');

        $query = SpaceFilters::from(['created' => 'today'])
            ->apply(Task::query(), 1)
            ->getQuery();

        $sql = $query->toSql();

        $this->assertStringNotContainsString(
            '::date',
            $sql,
            'a timestamptz column must not be truncated to a date: that truncation happens in the session zone'
        );

        $bindings = array_map(static fn ($value): string => (string) $value, $query->getBindings());

        $this->assertContains('2026-09-06 12:00:00', $bindings, 'the reader\'s day must start at their own midnight');
        $this->assertContains('2026-09-07 12:00:00', $bindings, 'and end at the next one');
    }

    /**
     * ⚠️ AND `?due=today` KEEPS THE TRUNCATION, because `due_date` is a `date`.
     * A date column has no zone, so `::date` is exactly right for it — the fix
     * above must not be applied to all four columns alike.
     *
     * @return void
     */
    public function testDueTodayStillComparesDates(): void
    {
        $this->bindZonedClock('2026-09-07 09:00:00', 'Pacific/Auckland');

        $sql = SpaceFilters::from(['due' => 'today'])
            ->apply(Task::query(), 1)
            ->getQuery()
            ->toSql();

        $this->assertStringContainsString('::date', $sql);
    }

    /**
     * What a `?due=today` board query binds, for one reader.
     *
     * @param int $userId
     * @return array<int, mixed>
     */
    private function boundDates(int $userId): array
    {
        return SpaceFilters::from(['due' => 'today'])
            ->apply(Task::query(), $userId)
            ->getQuery()
            ->getBindings();
    }

    /**
     * ⚠️ THE AGENDA ASKS RATHER THAN READS, and this is the only shape of test
     * that can say so. The two layout classes are pure, so there is no seam to
     * bind a fake clock into: what went wrong before was a `Carbon::now()`
     * INSIDE them, four of them, each answering with the server's zone a
     * question the page had already answered with the reader's — and the
     * symptom was a fold or a "now" line an hour or two out on a screen that
     * rendered perfectly.
     *
     * ⚠️ SO IT IS A GREP, DELIBERATELY. Nothing about a rendered agenda tells
     * the two clocks apart while the suite runs in UTC with no reader zone set,
     * which is exactly the configuration `phpunit.xml` pins — a behavioural test
     * would be green with the bug back in. {@see EveryViteEntryExistsTest} is
     * the same posture for the same reason.
     *
     * ⚠️ THE TWO PARTIALS THIS LIST USED TO NAME ARE DELETED — REVISED.
     * `resources/views/app/partials/agenda.blade.php` and
     * `agenda-days.blade.php` went with every other Blade view `/mine`
     * rendered; `MyTasksController::mine()` answers Inertia unconditionally
     * now (see {@see MyTasksController::rendersReact()}'s own docblock). The
     * RULE this test pins outlives that: "nothing that draws an agenda may
     * read the process clock" is not a fact about Blade, and dropping the
     * two dead paths without adding what replaced them would leave the
     * React agenda — where an agenda is drawn TODAY —
     * covered NOT AT ALL, a silent hole this test's own green would have
     * hidden. `resources/js/web/app/mine/AgendaHost.tsx` (the host that
     * builds the grid's `nowMinutes`/`isToday` from the wire) and
     * `resources/js/web/app/mine/useMineAgendaNow.ts` (the now-line's own
     * ticker) are that surface now, checked below by
     * {@see self::assertReactAgendaFileAsksTheWireNotTheAmbientClock()} —
     * see that method's own docblock for why it is not simply this method's
     * `assertFileAsksHostClockNotTheProcess()` pointed at two new paths.
     */
    public function testNothingInTheAgendaReadsTheProcessClock(): void
    {
        $files = [
            base_path('app/Services/DayAgenda.php'),
            base_path('app/Services/MultiDayAgenda.php'),
            // ⚠️ NOT AN AGENDA FILE, and here for the same reason. Its
            // `Carbon::today()` default is gone and nothing in it may grow
            // another; the case above proves the DAY is the reader's, this one
            // proves nobody quietly restored a fallback for callers who cannot
            // say. `SpaceFilters` is deliberately NOT on this list — it is the
            // caller, and asking `HostClock::nowFor()` is the fix.
            base_path('app/Services/TaskDateWindow.php'),
        ];

        foreach ($files as $file) {
            $this->assertFileAsksHostClockNotTheProcess($file);
        }

        // ⚠️ `Carbon::now()`'S OWN SPELLING DOES NOT EXIST HERE — these are
        // TypeScript, and the equivalent read is the browser's own ambient
        // clock (`new Date()`, `Date.now()`) rather than a value the wire
        // handed down. See the method's own docblock for what it allows and
        // why.
        // ⚠️ THE EXEMPTION MOVED HOUSE IN ROUND 3, AND THE GUARD CAUGHT IT.
        // `mineAgendaPlanFor()` left this file for
        // `resources/js/web/app/mine/agendaPlan.ts` when `/plan` was given the
        // same "Plan time…" row `/mine` has — so this call's exemption named a
        // function that was no longer here, and the assertion below refused it
        // rather than passing over a name that excludes nothing. Re-pointing it
        // is not a formality: had the exemption simply been deleted, the
        // function's `new Date()` would have gone on living in a file NOTHING
        // on this list reads, which is the hole this whole method exists to
        // refuse.
        //
        // This file is left with NO exemption at all, because it now carries no
        // ambient clock read of any kind — the structural grid values this test
        // guards (`nowMinutes`/`isToday`) are built inside `AgendaHost()` from
        // `page.agenda`/`page.daysAgenda`, the wire, and always were.
        $this->assertReactAgendaFileAsksTheWireNotTheAmbientClock(
            base_path('resources/js/web/app/mine/AgendaHost.tsx'),
            []
        );

        $this->assertReactAgendaFileAsksTheWireNotTheAmbientClock(
            base_path('resources/js/web/app/mine/agendaPlan.ts'),
            // `mineAgendaPlanFor()`'s own `new Date()` — not a structural
            // "which day is today" read at all, and not new: `agenda.js:2417-2421`'s
            // own comment, ported verbatim into this function, is "the wall
            // clock matters only on TODAY", for planning a NEW block from a
            // "Plan time…" press at the moment it is pressed. The DAY the
            // block lands on is still read off the column on screen — this
            // function's own closing line states it ("THE DAY ON SCREEN, not
            // `new Date()`") — never off this clock read. Excluding only this
            // one named function leaves every other line in the file, which
            // both hosts now share, checked.
            ['mineAgendaPlanFor']
        );

        // ⚠️ AND THE SEAM ITSELF, WITH NO EXEMPTION. `web/planFor.ts` is the
        // registry `web/menu/row.ts` reads a planner out of at press time; it
        // holds no clock today and has no business growing one, since a
        // registry that consulted a clock would be answering a question only
        // the screen that registered can answer.
        $this->assertReactAgendaFileAsksTheWireNotTheAmbientClock(
            base_path('resources/js/web/planFor.ts'),
            []
        );

        $this->assertReactAgendaFileAsksTheWireNotTheAmbientClock(
            base_path('resources/js/web/app/mine/useMineAgendaNow.ts'),
            // Both `new Date()` reads in this file are the now-LINE's own
            // ticker — `tickMineAgendaNowLines()` (the position, once a
            // minute) and `useMineAgendaNow()`'s own `schedule()` closure
            // (timing the NEXT tick to the minute boundary). Neither is the
            // structural bug this test guards against: a ticking clock is a
            // genuinely client-side fact with no "server zone" to get wrong
            // in the first place — the browser's own `Date` IS the reader's
            // clock, which is the opposite of the original defect (the
            // SERVER answering with ITS zone instead of asking whose day it
            // was). This file's own top docblock states the design
            // ("THE NOW-LINE IS DOM-ONLY, ON PURPOSE"); excluding these two
            // by name rather than the whole file still leaves every OTHER
            // line here — the day/window comparisons this ticker reads off
            // the DOM, never off a clock of its own — checked.
            ['tickMineAgendaNowLines', 'useMineAgendaNow']
        );
    }

    /**
     * The React equivalent of {@see self::assertFileAsksHostClockNotTheProcess()}
     * — same GREP posture (a behavioural test cannot tell the two clocks
     * apart while the suite runs in UTC with no reader zone set), a
     * different alphabet: `Carbon::now()`/`today()` has no TypeScript
     * spelling, so the pattern this method bans is the browser's own ambient
     * clock, `new Date()`/`Date.now()`.
     *
     * ⚠️ NOT A BLANKET FILE BAN, UNLIKE THE PHP VERSION — REVISED, on
     * purpose, and the reason this is a second method rather than a second
     * call to the first. Every PHP file `testNothingInTheAgendaReadsTheProcessClock()`
     * names has NO legitimate reason to read the process clock anywhere in
     * it; that is not true of `AgendaHost.tsx` or `useMineAgendaNow.ts` —
     * each carries a `new Date()` read that is the reader's own device
     * clock consulted for a genuinely client-side "right now" (planning a
     * block at the moment a button is pressed; a ticking indicator's own
     * position) and NOT a stand-in for the reader's day, which is what the
     * rule this method still enforces actually forbids. Banning those two
     * outright would not be re-pointing the rule at its subject — it would
     * be asserting something FALSE about code that already does the right
     * thing, which the file's own rules refuse exactly as much as a rule
     * that cannot fail.
     *
     * ⚠️ THE EXCLUSION IS BY FUNCTION NAME, NOT BY LINE NUMBER. A line
     * number silently stops checking anything the moment an unrelated edit
     * shifts it; a function's own body is found by this file's own
     * convention instead — CONFIRMED (`grep -n '^function \|^export
     * function '` against both files): every top-level function or hook
     * starts at column 0, so the span between one such declaration and the
     * next is that declaration's whole body, with no brace-depth parser
     * needed (and no risk of a `{`/`}` inside a string, a regex or JSX
     * miscounting one). A function renamed without updating `$allowed`
     * here stops being excluded and this assertion starts checking its
     * (still legitimate) clock read again — a loud failure pointing
     * straight at the rename, not a silent gap.
     *
     * @param string $file
     * @param array<int, string> $allowed Top-level function/hook names whose
     *        own bodies are exempt from the ban below.
     */
    private function assertReactAgendaFileAsksTheWireNotTheAmbientClock(string $file, array $allowed): void
    {
        $body = (string) file_get_contents($file);
        $lines = preg_split('/\R/', $body) ?: [];

        $starts = [];

        foreach ($lines as $number => $line) {
            if (preg_match('/^(export\s+)?function\s+(\w+)\s*\(/', $line, $matches) === 1) {
                $starts[] = ['line' => $number, 'name' => $matches[2]];
            }
        }

        $this->assertNotEmpty(
            $starts,
            basename($file) . ' carries no top-level function declaration at all — the exclusion list below '
                . 'would silently exempt nothing, or everything; either way this assertion would be proving '
                . 'nothing about the file.'
        );

        $exempt = [];

        foreach ($starts as $index => $start) {
            if (!in_array($start['name'], $allowed, true)) {
                continue;
            }

            $end = $starts[$index + 1]['line'] ?? count($lines);

            for ($line = $start['line']; $line < $end; $line++) {
                $exempt[$line] = true;
            }
        }

        // Every name this method was asked to exempt must have matched a
        // real declaration — an exemption that never fires is silent, not
        // safe, and a renamed function is exactly how that happens.
        $found = array_column($starts, 'name');

        foreach ($allowed as $name) {
            $this->assertContains(
                $name,
                $found,
                basename($file) . " carries no top-level function/hook named '{$name}' — the exemption naming "
                    . 'it is stale (renamed or removed) and is no longer excluding anything.'
            );
        }

        foreach ($lines as $number => $line) {
            if (isset($exempt[$number])) {
                continue;
            }

            // ⚠️ THE CALL, NOT THE WORD — same rule as
            // {@see self::assertFileAsksHostClockNotTheProcess()}: this file
            // talks about `new Date()` in its own comments, saying why it
            // does not make one outside the exempt functions above, so the
            // pattern has to miss a line that is prose. `//` and `/*`/`*`
            // (a block or docblock line) and `{/*`/`*/}` (a JSX comment)
            // are this codebase's three spellings of "this line is prose".
            if (preg_match('#^\s*(//|/\*|\*|\{/\*|\*/\})#', $line) === 1) {
                continue;
            }

            $this->assertDoesNotMatchRegularExpression(
                '/\bnew\s+Date\s*\(|\bDate\.now\s*\(/',
                $line,
                basename($file) . ' line ' . ($number + 1) . ' reads the browser\'s ambient clock outside '
                    . implode('/', $allowed) . "(); the agenda's own \"today\"/\"now\" must come from the wire "
                    . '(HostClock, server-side), never be recomputed client-side.'
            );
        }
    }

    /**
     * dev-docs/2026-09-09-pijuapp-my-tasks.md's follow-up round: `/mine`'s
     * wire row is the same question — "is this late" — on a newer surface.
     * `TaskWireRow::overdue` exists precisely so a future client never has to
     * ask its own browser clock; the answer has to come from the payload,
     * computed once, on the READER's day, via `$readerToday`
     * ({@see MineWire::rowContext()}). A `Carbon::today()`/`Carbon::now()`
     * slipped into either file would silently put the server's day back on
     * the wire, past every test that only checks shapes and byte counts —
     * the same blind spot {@see self::testNothingInTheAgendaReadsTheProcessClock()}
     * already guards elsewhere, extended here rather than duplicated.
     */
    public function testNothingInMineWireOrItsWireRowReadsTheProcessClock(): void
    {
        $this->assertFileAsksHostClockNotTheProcess(base_path('app/Services/MineWire.php'));
        $this->assertFileAsksHostClockNotTheProcess(base_path('app/Services/Mine/TaskWireRow.php'));
    }

    /**
     * `TaskFieldService::forTask()` takes `$today` from its caller now — the
     * same shape `display()` right beside it already has — and must never go
     * back to resolving one itself. It used to call `readerToday()` once,
     * the only call in the whole class, on the theory that it is handed a
     * Task and nothing about a reader; both of its callers
     * (`TaskController::detailPayload()` and `TaskController::field()`) hold
     * one already, and asking again here is precisely the shape
     * `readerToday()`'s own docblock names as the defect to avoid.
     *
     * ⚠️ NOT OBSERVABLE BEHAVIOURALLY, so this is not a behavioural test.
     * `readerToday()` and a threaded `$today` resolve through the SAME
     * `HostClock` for the SAME signed-in reader, so a suite run in UTC with
     * no reader zone set — which is the fixed configuration `phpunit.xml`
     * pins — would render identically either way. The contract this pins is
     * shape, not output: `forTask()` must take the day rather than ask for
     * it, the same reasoning {@see self::testNothingInTheAgendaReadsTheProcessClock()}
     * gives for why that test is a grep too.
     */
    public function testTaskFieldServiceForTaskDoesNotResolveItsOwnReaderDay(): void
    {
        $body = (string) file_get_contents(base_path('app/Services/TaskFieldService.php'));

        foreach (preg_split('/\R/', $body) ?: [] as $number => $line) {
            // Same comment shapes {@see self::assertFileAsksHostClockNotTheProcess()}
            // skips, and for the same reason: this class's own docblocks talk
            // about `readerToday()` at length, explaining why `forTask()` no
            // longer calls it.
            if (preg_match('/^\s*(\*|\/\/|\{\{--)/', $line) === 1) {
                continue;
            }

            $this->assertDoesNotMatchRegularExpression(
                '/\breaderToday\s*\(/',
                $line,
                'TaskFieldService.php line ' . ($number + 1) . ' calls readerToday() —'
                    . ' forTask() must take $today from its caller instead of'
                    . ' resolving one itself.'
            );
        }
    }

    /**
     * Shared by both grep tests above — see
     * {@see self::testNothingInTheAgendaReadsTheProcessClock()}'s own
     * docblock for why this has to be a grep rather than a behavioural
     * assertion: nothing about a rendered page, or a wire payload built with
     * the suite's own UTC, no-reader-zone configuration, tells the two clocks
     * apart, which is exactly the configuration under which a regression here
     * would still be green.
     *
     * @param string $file
     * @return void
     */
    private function assertFileAsksHostClockNotTheProcess(string $file): void
    {
        $body = (string) file_get_contents($file);

        // ⚠️ THE CALL, NOT THE WORD. Every one of these files talks about
        // `Carbon::now()` in its own comments, saying why it does not make
        // one — so the pattern has to miss a line that is prose. A comment
        // opens with `*`, `//` or `{{--`; a call does not.
        foreach (preg_split('/\R/', $body) ?: [] as $number => $line) {
            if (preg_match('/^\s*(\*|\/\/|\{\{--)/', $line) === 1) {
                continue;
            }

            // ⚠️ EVERY SPELLING OF "ASK THE PROCESS WHAT TIME IT IS", not
            // just the two that happened to be here when this was written.
            // The pattern matched `Carbon::now()` and the `now()` helper,
            // and the file that first joined this list and was NOT an
            // agenda — `TaskDateWindow` — had never used either: the line it
            // lost was `($today ?? Carbon::today())`, which this guard would
            // have watched somebody restore without a word. `CarbonImmutable`
            // is on it because that is what `HostClock` deals in, so it is
            // the natural thing to reach for while writing exactly the bug
            // this catches.
            $this->assertDoesNotMatchRegularExpression(
                '/\bCarbon(?:Immutable)?::(?:now|today)\s*\('
                . '|\bDate::(?:now|today)\s*\('
                . '|\bnow\s*\(\s*\)'
                . '|\btoday\s*\(\s*\)'
                . '|->isToday\s*\(/',
                $line,
                basename($file) . ' line ' . ($number + 1)
                    . ' reads the process clock; it must be handed the'
                    . ' reader\'s, from HostClock.'
            );
        }
    }

    /**
     * `TaskWireRow::overdue` must ask the SAME question
     * {@see \App\Models\Task::isOverdue()} does, of the
     * READER's own day, never `Carbon::today()` — the server's day, and the
     * STORAGE zone's, per AGENTS.md's rule.
     *
     * ⚠️ THE PROCESS CLOCK IS PINNED THROUGHOUT AND NEVER MOVES, and the two
     * assertions below hand the row a reader whose day is a full day away
     * from it, in OPPOSITE directions — so a row that silently fell back to
     * `Carbon::today()` would get BOTH assertions backwards, not just fail to
     * change, which is what makes this a regression test for the clock and
     * not merely for the arithmetic. Same shape as the Sydney/UTC example
     * this test answers: a reader whose own day has already moved past a
     * `due_date` the server's day has not reached yet must see it as late,
     * and a reader whose own day has not reached a `due_date` the server's
     * day already has must NOT.
     */
    public function testTheWireRowsOverdueFlagAsksTheReadersDayNotTheServers(): void
    {
        Carbon::setTestNow('2026-09-09 12:00:00');

        try {
            $task = new Task();
            $task->due_date = '2026-09-09';
            $task->completed_at = null;
            // Avoids a lazy load of an empty relation on an unsaved model —
            // TaskOverdueTest's own reason for booting the app rather than
            // living in tests/Unit does not extend to needing a real row.
            $task->setRelation('labels', collect());

            // The reader's day is AHEAD of the server's (the server still
            // reads 2026-09-09 throughout): due "today" for the server, but
            // already yesterday's work for the reader — overdue to them.
            $ahead = TaskWireRow::fromTask(
                $task,
                true,
                1,
                null,
                Carbon::parse('2026-09-10')->startOfDay()
            )->toArray();
            $this->assertTrue(
                $ahead['overdue'] ?? false,
                'a reader a day ahead of the server did not see a task due the server\'s "today" as overdue.'
            );

            $task2 = new Task();
            $task2->due_date = '2026-09-08';
            $task2->completed_at = null;
            $task2->setRelation('labels', collect());

            // The reader's day is BEHIND the server's: due date is the
            // server's "yesterday" (already overdue by Carbon::today()), but
            // still the reader's own "today" — not overdue to them yet.
            $behind = TaskWireRow::fromTask(
                $task2,
                true,
                1,
                null,
                Carbon::parse('2026-09-08')->startOfDay()
            )->toArray();
            $this->assertArrayNotHasKey(
                'overdue',
                $behind,
                'a reader a day behind the server saw a task due their own "today" as already overdue.'
            );

            // ⚠️ AND WITH NO READER DAY AT ALL, IT FAILS CLOSED — never
            // falling back to the process clock to guess. $task2 is due
            // 2026-09-08, unambiguously overdue by ANY clock this test binds
            // elsewhere, which is what makes a silent `Carbon::today()`
            // fallback here indistinguishable from the correct answer unless
            // this case exists on its own.
            $noClock = TaskWireRow::fromTask($task2, true, 1, null, null)->toArray();
            $this->assertArrayNotHasKey(
                'overdue',
                $noClock,
                'with no reader day to ask, the row must not guess overdue from the process clock.'
            );

            // ⚠️ AND A ZONE-CARRYING DAY, WHICH EVERY CASE ABOVE IS BLIND TO.
            // The three readers above are `Carbon::parse('Y-m-d')` — midnight
            // in the PROCESS zone, zone-NAIVE — and `due_date` is naive too,
            // so `$due->lt($readerToday)` compared like with like and was
            // right by accident. Production never passes one of those:
            // `MineWire::rowContext()` hands over `$readerNow->copy()
            // ->startOfDay()`, built from `HostClock::nowFor()` and therefore
            // carrying the reader's OFFSET. Against a naive `due_date` that
            // is a mixed-operand comparison, and it shipped `overdue: true`
            // for every task due TODAY to every reader west of UTC — a red
            // chip under text reading "Today", on /mine and every React
            // board. This file's own guard above never moved, because the
            // days it binds have no zone to disagree about.
            foreach (['America/Los_Angeles', 'America/New_York', 'Europe/Rome', 'Pacific/Auckland'] as $zone) {
                $dueToday = new Task();
                $dueToday->due_date = '2026-09-09';
                $dueToday->completed_at = null;
                $dueToday->setRelation('labels', collect());

                $row = TaskWireRow::fromTask(
                    $dueToday,
                    true,
                    1,
                    null,
                    Carbon::parse('2026-09-09 09:00', $zone)->startOfDay()
                )->toArray();

                $this->assertArrayNotHasKey(
                    'overdue',
                    $row,
                    "a $zone reader's row was wired overdue for work due on their own day."
                );
            }
        } finally {
            Carbon::setTestNow();
        }
    }
}
