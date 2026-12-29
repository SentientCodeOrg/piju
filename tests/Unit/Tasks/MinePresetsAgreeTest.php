<?php

namespace Tests\Unit\Tasks;

use App\Services\TaskSavedViewService;
use App\Services\ViewState;
use PHPUnit\Framework\TestCase;

/**
 * `TaskSavedViewService::PRESETS` against `packages/core/view/presets.ts`: desktop
 * and phone read the TS list, the web reads the PHP one, and they must offer the
 * same rows in the same order.
 *
 * States are compared CANONICALLY (sorted by key): the picker lights a row by
 * string-comparing the canonical state, so the PHP spelling is the sorted one.
 */
final class MinePresetsAgreeTest extends TestCase
{
    public function test_the_ts_list_offers_the_php_rows_in_order(): void
    {
        $source = (string) file_get_contents(dirname(__DIR__, 3) . '/packages/core/view/presets.ts');
        $this->assertSame(1, preg_match('/export const PRESETS[^=]*=\s*\[(.*?)\n\];/s', $source, $block), 'presets.ts no longer declares PRESETS in the shape this test reads.');

        $found = preg_match_all(
            "/\{ key: '([^']+)', nameKey: '([^']+)', icon: '([^']+)', state: '([^']*)', only: (null|'mine'|'board') \}/",
            $block[1],
            $rows,
            PREG_SET_ORDER
        );
        $this->assertSame(count(TaskSavedViewService::PRESETS), $found, 'a presets.ts row is not one object per line in the documented shape');

        $canonical = static fn (string $state): string => ViewState::canonical(ViewState::parameters($state));

        foreach (TaskSavedViewService::PRESETS as $at => $php) {
            [, $key, $nameKey, $icon, $state, $only] = $rows[$at];

            $this->assertSame($php['key'], $key, "row {$at} key");
            $this->assertSame($php['nameKey'], $nameKey, "{$key} nameKey");
            $this->assertSame($php['icon'], $icon, "{$key} icon");
            $this->assertSame($canonical($php['state']), $canonical($state), "{$key} state");
            $this->assertSame($php['only'], $only === 'null' ? null : trim($only, "'"), "{$key} only");
        }
    }

    public function test_the_board_and_mine_lists_split_on_only(): void
    {
        $keys = fn (string $where): array => array_column(TaskSavedViewService::presetsFor($where), 'key');

        $this->assertContains('waiting', $keys('board'));
        $this->assertNotContains('waiting', $keys('mine'));
        $this->assertContains('mine', $keys('board'));
        $this->assertNotContains('mine', $keys('mine'));
        $this->assertContains('pinned', $keys('mine'));
        $this->assertNotContains('held', $keys('board'));
    }
}
