<?php

namespace Tests\Unit\Tasks;

use App\Services\FocusPick;
use App\Services\FocusTimerPreferences;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\TestCase;

/**
 * Records what {@see FocusPick} answers, for the phone's port
 * (`packages/core/view/focus.ts`, C2) to replay.
 *
 * ⚠️ SAME ARRANGEMENT AS {@see \Tests\Unit\Tasks\CaptureOverdueShiftFixtureTest},
 * and for the same reason (D3): a port checked against hand-written
 * expectations is checked against what somebody BELIEVED `FocusPick` does.
 * Generating the fixture from the class itself is what catches a rank bug —
 * a null priority landing above low, a `today+7` case sorted into `later` —
 * before a phone ever runs it.
 *
 * ⚠️ `order` IS THE FULL RANKING, `chosen`/`wrapped` ARE ONE `chooseFrom()`
 * CALL. `order` is built here from the same {@see FocusPick::rank()} plus the
 * id tie-break {@see FocusPick::chooseFrom()} itself sorts by — not a second
 * algorithm, the same one read out fully instead of stopped at the first
 * unskipped row. `chosen`/`wrapped` are `chooseFrom()`'s own answer for the
 * case's `skipped` list, so a case that also wants to prove the full order
 * still exercises the real entry point core calls.
 *
 * ⚠️ IT SKIPS UNLESS ASKED, so it costs the suite one skipped test and never
 * writes into a sibling checkout during an ordinary run.
 *
 * ```bash
 * PIJU_WIRE_FIXTURES=packages/core/view/fixtures \
 *   php vendor/bin/phpunit tests/Unit/Tasks/CaptureFocusPickFixtureTest.php
 * ```
 */
final class CaptureFocusPickFixtureTest extends TestCase
{
    /**
     * One ranking case: candidate tasks, the reader's today, and a skip list.
     *
     * @return array<string, array{tasks: array<int, array{id: int, due_date: string|null, priority: string|null}>, today: string, skipped: array<int, int>}>
     */
    private function cases(): array
    {
        return [
            'overdue beats today beats soon beats later beats undated' => [
                'tasks' => [
                    ['id' => 1, 'due_date' => '2026-09-30', 'priority' => null],
                    ['id' => 2, 'due_date' => null, 'priority' => 'urgent'],
                    ['id' => 3, 'due_date' => '2026-09-24', 'priority' => null],
                    ['id' => 4, 'due_date' => '2026-09-22', 'priority' => null],
                    ['id' => 5, 'due_date' => '2026-09-20', 'priority' => null],
                ],
                'today' => '2026-09-23',
                'skipped' => [],
            ],
            'today+7 is soon, today+8 is later' => [
                'tasks' => [
                    ['id' => 1, 'due_date' => '2026-09-30', 'priority' => null], // today+7
                    ['id' => 2, 'due_date' => '2026-10-01', 'priority' => null], // today+8
                ],
                'today' => '2026-09-23',
                'skipped' => [],
            ],
            'a bad date is undated' => [
                'tasks' => [
                    ['id' => 1, 'due_date' => '2026-13-45', 'priority' => 'urgent'],
                    ['id' => 2, 'due_date' => '2026-09-23', 'priority' => null],
                ],
                'today' => '2026-09-23',
                'skipped' => [],
            ],
            'no date at all is undated too' => [
                'tasks' => [
                    ['id' => 1, 'due_date' => null, 'priority' => 'urgent'],
                    ['id' => 2, 'due_date' => '2026-09-23', 'priority' => null],
                ],
                'today' => '2026-09-23',
                'skipped' => [],
            ],
            'priority breaks a tie inside the same due bucket' => [
                'tasks' => [
                    ['id' => 1, 'due_date' => '2026-09-25', 'priority' => 'low'],
                    ['id' => 2, 'due_date' => '2026-09-25', 'priority' => 'urgent'],
                    ['id' => 3, 'due_date' => '2026-09-25', 'priority' => 'medium'],
                    ['id' => 4, 'due_date' => '2026-09-25', 'priority' => 'high'],
                ],
                'today' => '2026-09-23',
                'skipped' => [],
            ],
            'a null priority ranks below low, not as medium' => [
                'tasks' => [
                    ['id' => 1, 'due_date' => '2026-09-25', 'priority' => 'low'],
                    ['id' => 2, 'due_date' => '2026-09-25', 'priority' => null],
                ],
                'today' => '2026-09-23',
                'skipped' => [],
            ],
            'an unknown priority string ranks below low too' => [
                'tasks' => [
                    ['id' => 1, 'due_date' => '2026-09-25', 'priority' => 'low'],
                    ['id' => 2, 'due_date' => '2026-09-25', 'priority' => 'bogus'],
                ],
                'today' => '2026-09-23',
                'skipped' => [],
            ],
            'a tie on everything but id sorts by id ascending' => [
                'tasks' => [
                    ['id' => 9, 'due_date' => '2026-09-25', 'priority' => 'high'],
                    ['id' => 2, 'due_date' => '2026-09-25', 'priority' => 'high'],
                    ['id' => 5, 'due_date' => '2026-09-25', 'priority' => 'high'],
                ],
                'today' => '2026-09-23',
                'skipped' => [],
            ],
            'skip past everything wraps to the top-ranked task again' => [
                'tasks' => [
                    ['id' => 1, 'due_date' => '2026-09-20', 'priority' => null],
                    ['id' => 2, 'due_date' => '2026-09-21', 'priority' => null],
                    ['id' => 3, 'due_date' => '2026-09-22', 'priority' => null],
                ],
                'today' => '2026-09-23',
                'skipped' => [1, 2, 3],
            ],
            'a skip list past twenty candidates still wraps correctly' => [
                'tasks' => array_map(
                    static fn (int $id): array => [
                        'id' => $id,
                        'due_date' => sprintf('2026-09-%02d', 1 + ($id % 28)),
                        'priority' => null,
                    ],
                    range(1, 25)
                ),
                'today' => '2026-09-23',
                'skipped' => range(1, 25),
            ],
            'no candidates at all answers null and unwrapped' => [
                'tasks' => [],
                'today' => '2026-09-23',
                'skipped' => [],
            ],
        ];
    }

    public function test_it_records_what_the_pick_answers(): void
    {
        $dir = (string) env('PIJU_WIRE_FIXTURES', '');

        if ($dir === '') {
            $this->markTestSkipped('Set PIJU_WIRE_FIXTURES to record the fixture.');
        }

        $cases = [];

        foreach ($this->cases() as $name => $case) {
            $today = Carbon::createFromFormat('!Y-m-d', $case['today']);
            $objects = array_map(
                static fn (array $t): object => (object) $t,
                $case['tasks']
            );

            $order = $this->fullOrder($case['tasks'], $today);
            $chosen = FocusPick::chooseFrom($objects, $today, $case['skipped']);

            $cases[] = [
                'name' => $name,
                'tasks' => $case['tasks'],
                'today' => $case['today'],
                'skipped' => $case['skipped'],
                'order' => $order,
                'chosen' => $chosen['task'] === null ? null : (int) $chosen['task']->id,
                'wrapped' => $chosen['wrapped'],
            ];
        }

        if (!is_dir($dir)) {
            mkdir($dir, 0755, true);
        }

        $body = json_encode([
            'generated_by' => 'App\\Services\\FocusPick, piju',
            'regenerate' => 'PIJU_WIRE_FIXTURES=packages/core/view/fixtures '
                . 'php vendor/bin/phpunit tests/Unit/Tasks/CaptureFocusPickFixtureTest.php',
            // ⚠️ THE CLAMPS TRAVEL WITH THE RANKING, so core's Settings form
            // pins its min/max against the same numbers `FocusTimerPreferences`
            // clamps to server-side, and the two cannot drift apart silently.
            'clamps' => [
                'min_minutes' => FocusTimerPreferences::MIN_MINUTES,
                'max_minutes' => FocusTimerPreferences::MAX_MINUTES,
                'min_break' => FocusTimerPreferences::MIN_BREAK,
                'max_break' => FocusTimerPreferences::MAX_BREAK,
            ],
            'max_skipped' => FocusPick::MAX_SKIPPED,
            'cases' => $cases,
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";

        $this->assertNotFalse(file_put_contents($dir . '/focus-pick.json', $body));
    }

    /**
     * The whole candidate set ranked, ignoring `$skipped` — the same
     * {@see FocusPick::rank()} plus id tie-break {@see FocusPick::chooseFrom()}
     * sorts by, read out in full rather than stopped at the first unskipped row.
     *
     * @param array<int, array{id: int, due_date: string|null, priority: string|null}> $tasks
     * @param Carbon $today
     * @return array<int, int> Ids, ranked.
     */
    private function fullOrder(array $tasks, Carbon $today): array
    {
        $ranked = array_map(
            static fn (array $task): array => [
                'id' => $task['id'],
                'sort' => array_merge(
                    FocusPick::rank($task['due_date'], $task['priority'], $today),
                    [$task['id']]
                ),
            ],
            $tasks
        );

        usort($ranked, static fn (array $a, array $b): int => $a['sort'] <=> $b['sort']);

        return array_map(static fn (array $row): int => $row['id'], $ranked);
    }
}
