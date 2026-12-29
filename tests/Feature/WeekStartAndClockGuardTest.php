<?php

namespace Tests\Feature;

use Tests\Concerns\ReadsSourceWithoutComments;
use Tests\TestCase;

/**
 * §8 of dev-docs/2026-09-25-week-start-and-time-format.md — the PHP half.
 *
 * ⚠️ SHAPE. Exemptions are `path => [expected hit count, reason]`. A new hit
 * in an exempt file fails, and so does a count that DROPS — the stale
 * exemption goes, the same rule {@see ServerTranslationsExistTest} and every
 * other counted guard in this tree keeps. Every exemption below names either
 * a plan decision (D6/D10/D12/D13, or §4's "stay 24h" list) or a mechanical
 * necessity (a default parameter preserving today's behaviour, an
 * intermediate value immediately handed to `Formatter`, the class that IS
 * the implementation).
 *
 * ⚠️ TWO KINDS OF MISS, both against real files: week start — a bare
 * `startOfWeek()`/`endOfWeek()`, a `MONDAY`/`SUNDAY`/`SATURDAY` constant,
 * `isoWeekday()`, `dayOfWeekIso`, `format('N')`; clock — `H:i` as any string
 * argument (`format`, `translatedFormat`, `inReaderZone`, `createFromFormat`,
 * …) and `sprintf('%02d:%02d'`. Skipped as storage/wire shapes so they are
 * never hits: `Y-m-d H:i`, `Y-m-d\TH:i`, `H:i:s`, `!H:i`, `date_format:H:i`
 * (a *substring* skip — `'Y-m-d H:i:s'` is exempt because both `'Y-m-d H:i'`
 * and `'H:i:s'` cover it, not because the whole string is listed verbatim).
 *
 * ⚠️ ACCEPTANCE lives in {@see WeekStartAndClockGuardDetectorTest}, on
 * synthetic snippets rather than by mutating real files in place — the same
 * proof (every mutation is reported, the skip list still lets storage/wire
 * shapes through) as a permanent regression rather than a one-time manual
 * check.
 *
 * Run with:
 *   php vendor/bin/phpunit tests/Feature/WeekStartAndClockGuardTest.php
 */
class WeekStartAndClockGuardTest extends TestCase
{
    use ReadsSourceWithoutComments;

    /** @return array<string, string> */
    public static function skippedShapes(): array
    {
        return ['Y-m-d H:i', 'Y-m-d\\TH:i', 'H:i:s', '!H:i', 'date_format:H:i'];
    }

    /**
     * A week-start hit on one line — a bare `startOfWeek()`/`endOfWeek()`, a
     * day-of-week constant/method that is not the counted default/ISO usage,
     * or `format('N')`.
     */
    public static function weekStartHits(string $line): bool
    {
        // `startOfWeek(<anything>)` is a hit even WITH an argument, unless that
        // argument is the explicit `Carbon::MONDAY`/`CarbonInterface::MONDAY`
        // constant — the one shape an exempted D13 site is allowed to write.
        if (preg_match('/->startOfWeek\s*\(([^)]*)\)/', $line, $m)) {
            $arg = $m[1] ?? '';
            if (trim($arg) === '' || !preg_match('/(Carbon|CarbonInterface)::MONDAY\b/', $arg)) {
                return true;
            }
        }

        return (bool) preg_match('/->endOfWeek\s*\(\s*\)/', $line)
            || (bool) preg_match('/::(MONDAY|SUNDAY|SATURDAY)\b/', $line)
            || (bool) preg_match('/->isoWeekday\s*\(/', $line)
            || (bool) preg_match('/->dayOfWeekIso\b/', $line)
            || (bool) preg_match('/->dayOfWeek\b/', $line)
            || (bool) preg_match('/->format\(\s*[\'"]N[\'"]\s*\)/', $line);
    }

    /**
     * A clock hit on one line — an `H:i` string argument that survives the
     * skip list, or `sprintf('%02d:%02d'`.
     */
    public static function clockHits(string $line): bool
    {
        if (preg_match('/sprintf\(\s*[\'"]%0?2?d:%02d/', $line)) {
            return true;
        }

        if (preg_match('/substr\(\s*[^,]+,\s*11\s*,\s*5\s*\)/', $line)) {
            return true;
        }

        if (preg_match('/->(?:format|translatedFormat)\(\s*[\'"](?:G:i|g:i|h:i)[\'"]/', $line)) {
            return true;
        }

        if (preg_match('/isoFormat\(\s*[\'"](?:HH:mm|H:mm)[\'"]/', $line)) {
            return true;
        }

        if (!preg_match_all(
            '/\'((?:[^\'\\\\]|\\\\.)*)\'|"((?:[^"\\\\]|\\\\.)*)"/',
            $line,
            $strings,
            PREG_SET_ORDER
        )) {
            return false;
        }

        foreach ($strings as $string) {
            $content = ($string[1] ?? '') !== '' ? $string[1] : ($string[2] ?? '');
            $stripped = str_replace(self::skippedShapes(), '', $content);

            if (str_contains($stripped, 'H:i')) {
                return true;
            }
        }

        return false;
    }

    /**
     * @return array<int, string>
     */
    private function lines(string $path): array
    {
        return explode("\n", $this->withoutComments($path));
    }

    /**
     * @return array<string, int> path (relative to the repo root) => hit count
     */
    private function scan(): array
    {
        $root = dirname(__DIR__, 2);
        $hits = [];

        foreach (['app', 'resources/views'] as $directory) {
            foreach ($this->phpFilesUnder($root . '/' . $directory) as $path) {
                $count = 0;

                foreach ($this->lines($path) as $line) {
                    if (self::weekStartHits($line)) {
                        $count++;
                    }
                    if (self::clockHits($line)) {
                        $count++;
                    }
                }

                if ($count > 0) {
                    $hits[str_replace($root . '/', '', $path)] = $count;
                }
            }
        }

        return $hits;
    }

    public function test_the_scan_finds_something_so_its_matcher_is_proved_live(): void
    {
        $this->assertNotSame([], $this->scan(), 'the guard found nothing at all, which means its matcher is broken, not that the tree is clean.');
    }

    public function test_every_week_start_and_clock_site_is_accounted_for(): void
    {
        // ⚠️ EVERY EXEMPTION NAMES WHY, so a reviewer never has to re-derive
        // it from the file. See this class's own docblock for what "a hit"
        // and "the skip list" mean.
        $exemptions = [
            'app/Helpers/functions.php' => [
                6,
                "5 are parseDateFlexible()'s own accepted INPUT formats (never a display "
                    . "label, always 24h so the parser is unambiguous) and 1 is inReaderZone()'s "
                    . "new default-format branch, whose raw 'H:i' is handed straight to "
                    . 'Formatter::clock() rather than ever printed itself (P3, "the inReaderZone() '
                    . 'default change").',
            ],
            'app/Http/Controllers/AiUsageController.php' => [
                1,
                'the raw H:i intermediate is handed straight to Formatter::clock(); the printed '
                    . 'label is this reader\'s own (plan §4).',
            ],
            'app/Http/Controllers/Concerns/ReadsWeekCloseFacts.php' => [
                1,
                'closedLine()\'s raw H:i intermediate is handed straight to Formatter::clock() '
                    . '— no second zone conversion, the docblock there says why.',
            ],
            'app/Http/Controllers/DayCloseController.php' => [
                1,
                'sprintf builds a STORED start_time (TaskTimeBlockService write), never a '
                    . 'displayed label — plan §4\'s storage exemption.',
            ],
            'app/Http/Controllers/PlannerController.php' => [
                1,
                "format('N') >= 5 is weekday numbering, not a week start — the plan's own "
                    . 'exemption note for this exact line.',
            ],
            'app/Http/Controllers/ProfileController.php' => [
                1,
                'timezoneInEffect\'s raw H:i intermediate is handed straight to Formatter::clock().',
            ],
            'app/Services/ActivityScreen.php' => [
                2,
                'bundles()\'s two substr($at/$line[\'at\'], 11, 5) calls are the FALLBACK only, '
                    . "used when an older \$bundle/\$line has no 'label' key yet — the primary path "
                    . "is TaskActivityFeed's own already-clock-formatted label; the docblock right "
                    . 'above each call names this exact reasoning (plan §4).',
            ],
            'app/Services/Ai/TaskDayPlanPrompts.php' => [1, 'AI prompts stay 24h — plan §4.'],
            'app/Services/Ai/TaskDayPlanner.php' => [1, 'AI prompts stay 24h — plan §4.'],
            'app/Services/CalendarWindow.php' => [
                8,
                'Carbon::MONDAY as the DEFAULT parameter value (constructor, from(), monday()) — 3 '
                    . "hits, preserving every existing caller's grid unchanged (plan D6/D10) — PLUS 5 "
                    . "startOfWeek(\$firstDay) call sites (:258 the month grid, :336 an anchor's own "
                    . "week, :340 the fallback anchor, :497 isThisWeek(), :806 the week query string) "
                    . "that deliberately pass the READER's own first day through — the whole point of "
                    . 'this class following the reader (plan §3 \'Follow the reader\'), not a Monday '
                    . 'left hard-coded.',
            ],
            'app/Services/CalendarYear.php' => [
                3,
                'Carbon::MONDAY as build()\'s default parameter value (1 hit, same reason as '
                    . 'CalendarWindow) PLUS 2 startOfWeek($firstDay) sites (:98 the leading pad count, '
                    . ':246 the known-Monday fixture anchor) that thread the reader\'s own first day '
                    . 'through, same reason as CalendarWindow\'s 5.',
            ],
            'app/Services/HabitReminderService.php' => [
                1,
                'sprintf builds an internal scheduling comparison (isDueAt()), never a displayed '
                    . 'label.',
            ],
            'app/Services/HabitSchedule.php' => [
                2,
                "isoWeekKey() and the weekday match both use ISO-8601 numbering — D13, habits stay "
                    . 'ISO Monday.',
            ],
            'app/Services/HabitService.php' => [
                1,
                'weekStrip stays ISO Monday, explicitly — D13, "pass weekStart(today, 1) explicitly".',
            ],
            'app/Services/HomeScreen.php' => [
                3,
                'the summary meeting time is a raw H:i intermediate handed straight to '
                    . "Formatter::clock() for this reader's own clock; workWindow()'s sprintf builds "
                    . 'the wire H:i Tier A parses back into minutes (plan §4/D7). mondayOffset() is '
                    . 'the "Reschedule late → Next Monday" start, literally Monday like the phone\'s '
                    . 'own `monday` option in packages/core/view/home.ts.',
            ],
            'app/Services/JournalFacts.php' => [
                1,
                'sprintf builds the HH:MM WIRE value of a block\'s end (JournalFacts is one '
                    . 'shape with core\'s view/journal.ts, which keeps HH:MM for maths); '
                    . 'JournalHeader draws every time through clockLabel() in the reader\'s clock.',
            ],
            'app/Services/Mine/TaskWireRow.php' => [
                1,
                'dueTime is the wire shape Tier A formats itself (plan §4/D7: stored and wire '
                    . 'values stay H:i).',
            ],
            'app/Services/OverviewDigest.php' => [
                1,
                '"done this week" stays ISO Monday, explicitly — D13, must agree with Plan and '
                    . 'the week close.',
            ],
            'app/Services/PlannerWeek.php' => [
                1,
                'mondayOf() steps back by ISO-8601 numbering — the week-close ledger\'s own key.',
            ],
            'app/Services/QuietHours.php' => [1, 'stays 24h — plan §4\'s explicit list names this line.'],
            'app/Services/RecurrenceRule.php' => [
                1,
                'recurrence on a stored, shared rule — the plan\'s own "must NOT follow" list names '
                    . 'this line.',
            ],
            'app/Services/TaskStatsReport.php' => [
                3,
                'Explicit Carbon::MONDAY/Carbon::SUNDAY — the whole report stays ISO Monday now '
                    . '(owner decision reverting plan §3\'s earlier "bars only" carve-out): '
                    . 'counted()\'s $weekStart, weekly()\'s bucketing and screenBars()\'s range label '
                    . 'all read the same explicit boundary the weekly goal and streak already did '
                    . '(D13).',
            ],
            'app/Services/TaskTimeBlockRecurrenceService.php' => [
                1,
                'recurrence on a stored, shared rule — the plan\'s own "must NOT follow" list names '
                    . 'this line.',
            ],
            'app/Services/TaskTimeBlockService.php' => [2, 'storage — plan §4\'s explicit list.'],
            'app/Services/TaskWeekCloseService.php' => [
                1,
                'the ledger refuses any key that is not an ISO Monday — the same ISO-8601 check '
                    . "PlannerWeek::mondayOf() makes.",
            ],
            'app/Services/TodayPlanCard.php' => [
                1,
                "'time' is kept raw for Tier A to parse back into minutes (D10); 'label' beside it "
                    . 'is this reader\'s own clock.',
            ],
            'app/Support/Formatter.php' => [
                4,
                'this class IS the implementation clock()/clockOf()/hour()/hourWith() draw from — '
                    . 'the fixture test proves it against tests/fixtures/clock-labels.json. (4th hit: '
                    . "hour()'s 12h sprintf('%d:%02d %s', ...) branch, drawing the label itself.)",
            ],
            'resources/views/public/board/calendar.blade.php' => [
                2,
                'a published board has no reader to ask and the edge caches the page — D12, Monday '
                    . 'always.',
            ],
        ];

        $seen = $this->scan();

        $expected = [];
        foreach ($exemptions as $path => [$count, $reason]) {
            $expected[$path] = $count;
        }

        $this->assertSame(
            $expected,
            $seen,
            "A path is new, missing, or its count moved. Diff the two arrays above: a NEW path needs "
                . 'an exemption with a reason (or a real fix); a count that DROPPED means the stale '
                . 'exemption should be deleted, not lowered.'
        );
    }
}
