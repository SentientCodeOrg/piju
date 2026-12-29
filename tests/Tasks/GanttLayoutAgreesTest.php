<?php

namespace Tests\Tasks;

use App\Services\CriticalPath;
use App\Services\GanttLinks;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * The Gantt's two layout algorithms, and the fixture that keeps their two
 * implementations honest.
 *
 * ⚠️ THIS TEST EXISTS BECAUSE A SECOND IMPLEMENTATION WAS DELIBERATELY
 * COMMISSIONED. dev-docs/2026-09-09-pijuapp-my-tasks.md §6.5, decision 1
 * (taken with the user 2026-09-11): `/mine`'s timeline computes its arrows
 * and its critical path in Tier A from raw ingredients rather than receiving
 * them pre-drawn, because the wire then does not grow and recomputing on a
 * zoom step is free. "The cost the user accepted is a second implementation
 * that can drift from the PHP, so that cost is paid down in the same commit:
 * an agreement test runs both over shared fixtures and fails if they
 * disagree." {@see IconsMatchTheMarkTest} and {@see TranslationsAgreeTest}
 * are the precedent.
 *
 * ⚠️ THE FIXTURE IS THE DELIVERABLE, NOT THIS FILE. Every expected value in
 * `tests/fixtures/gantt-layout-cases.json` was produced by RUNNING the two
 * services — never written by hand, which would pin somebody's reading of the
 * code rather than the code. This half asserts the PHP still answers what the
 * fixture records, so the fixture goes stale the moment the PHP changes; the
 * three vitest files listed in the fixture's own `read_by` assert the
 * TypeScript against the same rows. Either side moving fails its own suite,
 * which is the whole point.
 *
 * ⚠️ SO A FAILURE HERE IS NOT "FIX THE TEST". It is one of two things: the
 * PHP changed on purpose, in which case regenerate the fixture and let the
 * vitest side fail until the TypeScript follows; or it changed by accident,
 * in which case the accident is the finding.
 *
 * ⚠️ NO CONTAINER. PHPUnit's own TestCase: both services are pure — "rows in,
 * ids out" — and booting the framework to answer arithmetic would be the
 * container per case for nothing. The rule {@see \Tests\UnitTestCase} states,
 * and the one {@see \SentientOS\Tests\Unit\Tasks\GanttLinksTest} beside it
 * already follows.
 */
class GanttLayoutAgreesTest extends TestCase
{
    private const FIXTURE = __DIR__.'/../fixtures/gantt-layout-cases.json';

    /** @return array<string, mixed> */
    private static function fixture(): array
    {
        $raw = file_get_contents(self::FIXTURE);

        if ($raw === false) {
            throw new \RuntimeException('tests/fixtures/gantt-layout-cases.json could not be read.');
        }

        return json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
    }

    /**
     * The fixture's one non-literal shorthand, expanded.
     *
     * ⚠️ THE SAME SIX LINES LIVE IN EACH VITEST FILE, and that is not the
     * duplication this test exists to stop. Five thousand identical links
     * written out is a fixture nobody can read; an expander that disagreed
     * with the other side's would produce DIFFERENT inputs, and the expected
     * values below — which came from this side — would then not match the
     * other side's answer. A divergent expander fails, it does not hide.
     *
     * @param array<string, mixed> $case
     * @return array{0: array<int, array{start: ?string, due: ?string}>, 1: array<int, array{blocker: int, blocked: int}>}
     */
    private function expand(array $case): array
    {
        $bars = [];

        foreach ($case['bars'] as $id => $bar) {
            $bars[(int) $id] = ['start' => $bar['start'] ?? null, 'due' => $bar['due'] ?? null];
        }

        $links = $case['links'];
        $repeat = $case['repeat'] ?? null;

        if ($repeat !== null) {
            for ($i = 0; $i < $repeat['times']; $i++) {
                $blocker = $repeat['blocker']['id'] + ($i * $repeat['step']);
                $blocked = $repeat['blocked']['id'] + ($i * $repeat['step']);

                $bars[$blocker] = ['start' => $repeat['blocker']['start'], 'due' => $repeat['blocker']['due']];
                $bars[$blocked] = ['start' => $repeat['blocked']['start'], 'due' => $repeat['blocked']['due']];
                $links[] = ['blocker' => $blocker, 'blocked' => $blocked];
            }
        }

        return [$bars, $links];
    }

    /**
     * The bars in the order the walk sees them.
     *
     * ⚠️ THE ORDER IS AN INPUT, WHICH THE PHP NEVER HAD TO SAY OUT LOUD.
     * `timeline.blade.php:359-367` builds `$ganttBars` in chart ROW order, and
     * `CriticalPath::of()` walks that array — so a tie in end dates is broken
     * by however the rows happened to be laid out. A JavaScript object cannot
     * carry that: it enumerates integer-like keys ascending whatever order
     * they went in. So the fixture states the order explicitly where it
     * matters, and ascending id is what both sides do when it does not. Two
     * cases in the fixture are the identical bars and link in the two orders,
     * with two different answers.
     *
     * @param array<int, array{start: ?string, due: ?string}> $bars
     * @param array<int, int>|null $order
     * @return array<int, array{start: ?string, due: ?string}>
     */
    private function ordered(array $bars, ?array $order): array
    {
        if ($order === null) {
            ksort($bars);

            return $bars;
        }

        $walked = [];

        foreach ($order as $id) {
            if (array_key_exists($id, $bars)) {
                $walked[$id] = $bars[$id];
            }
        }

        return $walked;
    }

    /** @return array<string, array{0: array<string, mixed>}> */
    public static function layoutCases(): array
    {
        $named = [];

        foreach (self::fixture()['cases'] as $case) {
            $named[$case['name']] = [$case];
        }

        return $named;
    }

    /**
     * ⚠️ THE PREMISE. A fixture that lost its cases would make every check
     * below pass, and an agreement test that agrees about nothing is worse
     * than none — it reports green over exactly the drift it was built to
     * catch.
     */
    public function test_there_are_cases_to_agree_about(): void
    {
        $cases = self::fixture()['cases'];

        $this->assertGreaterThanOrEqual(20, count($cases), 'The fixture has lost cases.');

        $withArrows = array_filter($cases, static fn (array $c): bool => $c['expect']['arrows'] !== []);
        $withMore = array_filter($cases, static fn (array $c): bool => $c['expect']['more'] !== []);
        $withPath = array_filter($cases, static fn (array $c): bool => $c['expect']['critical']['links'] !== []);

        $this->assertNotEmpty($withArrows, 'No case draws an arrow.');
        $this->assertNotEmpty($withMore, 'No case counts an off-chart edge.');
        $this->assertNotEmpty($withPath, 'No case puts a link on the critical path.');
    }

    /**
     * ⚠️ THE CEILINGS ARE PART OF THE AGREEMENT AND THE CASES CANNOT PROVE
     * THEM ALONE. A case sitting at MAX_ARROWS is generated FROM the constant,
     * so halving the constant on both sides would move the case with it and
     * still pass. The numbers are therefore stated in the fixture and read
     * back here — and by the TypeScript, against its own two constants.
     */
    public function test_the_two_ceilings_are_the_numbers_the_fixture_was_built_against(): void
    {
        $constants = self::fixture()['constants'];

        $this->assertSame(GanttLinks::MAX_ARROWS, $constants['MAX_ARROWS'], 'GanttLinks::MAX_ARROWS moved without the fixture.');
        $this->assertSame(CriticalPath::MAX_EDGES, $constants['MAX_EDGES'], 'CriticalPath::MAX_EDGES moved without the fixture.');
    }

    /**
     * ⚠️ THE DAY ARITHMETIC IS SHARED AND HAS TO BE PINNED SEPARATELY. Both
     * ports read a `Y-m-d` as a UTC day count — `CriticalPath::day()` here,
     * `mineSpanDayNumber()` (out of `spanRules.ts`, the module
     * `spanDrag.ts`'s calendar engine also writes with) there — and the two
     * are a SUBTRACTION apart from being the same function. The cases above
     * can only see this through a marked task; here it is read directly, over
     * the epoch, a leap day, a year boundary, a month and a day the regex
     * admits and the calendar does not, and four strings that are not dates.
     *
     * ⚠️ REFLECTION, BECAUSE THE METHOD IS PRIVATE AND SHOULD STAY THAT WAY.
     * What is being held still is its ANSWER, which the whole chart's geometry
     * rests on; making it public to test it would be widening a surface to
     * suit a test.
     */
    public function test_the_shared_day_arithmetic_still_answers_what_the_fixture_recorded(): void
    {
        $day = new \ReflectionMethod(CriticalPath::class, 'day');
        $days = self::fixture()['day_numbers'];

        $this->assertNotEmpty($days['agree'], 'The fixture records no day numbers.');

        foreach (array_merge($days['agree'], $days['disagree']) as $iso => $expected) {
            $this->assertSame(
                $expected,
                $day->invoke(null, (string) $iso),
                sprintf('CriticalPath::day(%s) moved without the fixture.', var_export($iso, true))
            );
        }
    }

    /**
     * ⚠️ THE OTHER HALF HAS TO STILL BE READING IT. A fixture only holds two
     * implementations together for as long as both open it; a rename or a
     * deleted import on the browser side would leave this file passing alone,
     * which is the same green-over-drift the test exists to refuse.
     */
    public function test_the_browser_side_still_reads_this_fixture(): void
    {
        $root = dirname(__DIR__, 2);

        foreach (self::fixture()['read_by'] as $relative) {
            $path = $root.'/'.$relative;

            $this->assertFileExists($path, $relative.' is named by the fixture and is not there.');

            if ($path === realpath(self::FIXTURE)) {
                continue;
            }

            $this->assertStringContainsString(
                'gantt-layout-cases.json',
                (string) file_get_contents($path),
                $relative.' no longer names the fixture it is supposed to be checked against.'
            );
        }
    }

    /**
     * @param array<string, mixed> $case
     */
    #[DataProvider('layoutCases')]
    public function test_the_php_still_answers_what_the_fixture_recorded(array $case): void
    {
        [$bars, $links] = $this->expand($case);
        $walked = $this->ordered($bars, $case['order'] ?? null);

        $plan = GanttLinks::plan($walked, $links);
        $path = CriticalPath::of($walked, $links);

        $this->assertSame(
            $case['expect']['arrows'],
            array_values($plan['arrows']),
            'GanttLinks::plan() drew different arrows: '.$case['why']
        );

        $more = [];

        foreach ($plan['more'] as $id => $count) {
            $more[] = ['id' => (int) $id, 'count' => (int) $count];
        }

        $this->assertSame(
            $case['expect']['more'],
            $more,
            'GanttLinks::plan() counted different off-chart edges (or in a different order — it ksorts): '.$case['why']
        );

        $tasks = array_map('intval', array_keys($path['tasks']));
        sort($tasks);

        $this->assertSame(
            $case['expect']['critical']['tasks'],
            $tasks,
            'CriticalPath::of() marked different tasks: '.$case['why']
        );

        $edges = array_keys($path['links']);
        sort($edges, SORT_STRING);

        $this->assertSame(
            $case['expect']['critical']['links'],
            $edges,
            'CriticalPath::of() marked different links: '.$case['why']
        );
    }
}
