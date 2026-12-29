<?php

namespace Tests\Unit\Tasks;

use App\Services\HabitPreferences;
use App\Services\HabitReward;
use PHPUnit\Framework\TestCase;

/**
 * What {@see HabitReward::format()} writes for a stash balance, recorded for
 * `packages/core/view/habits.ts`'s `formatBalance()`: the feed no longer sends
 * the label, so the apps format it and replay this file to prove they agree.
 *
 * ⚠️ CHECKED ON EVERY RUN, so the two cannot drift; written only when asked:
 *
 * ```bash
 * PIJU_WIRE_FIXTURES=packages/core/view/fixtures \
 *   php vendor/bin/phpunit tests/Unit/Tasks/HabitBalanceLabelFixtureTest.php
 * ```
 */
final class HabitBalanceLabelFixtureTest extends TestCase
{
    private const FILE = __DIR__.'/../../../packages/core/view/fixtures/habit-balance-labels.json';

    public function test_the_recorded_labels_are_what_the_server_writes(): void
    {
        $cases = [];
        // Every currency, and one the server does not know (it falls back to EUR).
        foreach ([...HabitPreferences::CURRENCIES, 'XYZ'] as $currency) {
            // Zero, a custom unit's credit, a thousands separator, a debt.
            foreach ([0, 25, 1234567, -40, -2500] as $balance) {
                $cases[] = ['balance' => $balance, 'currency' => $currency, 'label' => HabitReward::format($balance, $currency)];
            }
        }
        $json = json_encode($cases, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR)."\n";

        $dir = (string) getenv('PIJU_WIRE_FIXTURES');
        if ($dir !== '') {
            file_put_contents(rtrim($dir, '/').'/habit-balance-labels.json', $json);
        }

        $this->assertSame($json, (string) @file_get_contents(self::FILE), 'Re-record: PIJU_WIRE_FIXTURES=packages/core/view/fixtures php vendor/bin/phpunit '.basename(__FILE__));
    }
}
