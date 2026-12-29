<?php

namespace Tests\Tasks;

use App\Services\TaskBulkService;
use PHPUnit\Framework\TestCase;

/**
 * The bulk cap the browser mirrors, and the server that owns it.
 *
 * ⚠️ THIS EXISTS BECAUSE THE BROWSER DID NOT KNOW THE LIMIT WAS THERE.
 * `TaskBulkService::apply()` refuses the whole call past `MAX` and applies
 * nothing — it throws before it reads a single row. `bulk-actions.js` had no
 * matching number until 2026-09-09, so "Select all" on a list of more than two
 * hundred ticked every one of them, lit every act in the bar, and the first
 * press came back refused with nothing changed.
 *
 * The browser's copy is a MIRROR, not a second opinion: a cap the reader meets
 * while choosing is a limit, one they meet after choosing is a wasted act, and
 * the only way the two stay the same number is a test that reads both.
 *
 * ⚠️ THE MIRROR MOVED, AND SO DID THIS FILE'S OWN READ — `resources/js/app/bulk-actions.js`
 * is deleted along with the rest of the vanilla `/mine` stack (`config('tasks.react_mine')`
 * and `my-tasks.blade.php` went the same day). The RULE did not go with it:
 * `resources/js/web/app/mine/useMineSelection.ts` is its React successor —
 * `export const MAX_AT_ONCE = 200;` (`:63`), with its own top docblock
 * naming `TaskBulkService::MAX` by class and line — so this test now reads
 * that file instead of asserting against a script that cannot exist.
 */
class MyTasksBulkCapTest extends TestCase
{
    /** Where the browser keeps its copy. */
    private const SCRIPT = __DIR__.'/../../resources/js/web/app/mine/useMineSelection.ts';

    public function test_the_browser_mirrors_the_services_own_cap(): void
    {
        $source = file_get_contents(self::SCRIPT);

        $this->assertIsString($source, 'useMineSelection.ts could not be read.');
        $this->assertSame(
            1,
            preg_match('/export const MAX_AT_ONCE = (\d+);/', $source, $found),
            'useMineSelection.ts no longer declares MAX_AT_ONCE — the cap the reader meets while choosing.'
        );

        $this->assertSame(
            TaskBulkService::MAX,
            (int) $found[1],
            'useMineSelection.ts and TaskBulkService disagree about how many tasks one act may carry. '
            .'The service is the owner; the browser copy has to follow it.'
        );
    }

    public function test_the_cap_is_a_real_limit_and_not_a_formality(): void
    {
        // A number the reader can reach by hand on one screen, or the mirror
        // above is guarding a constant that never bites.
        $this->assertGreaterThan(0, TaskBulkService::MAX);
        $this->assertLessThan(5000, TaskBulkService::MAX, 'A cap at the display ceiling would refuse nothing.');
    }
}
