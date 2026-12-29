<?php

namespace Tests\Feature;

use PHPUnit\Framework\TestCase;

/**
 * A React screen's seam is checked against the module on the other side of it.
 *
 * ⚠️ THIS GUARDS A BUG THAT SHIPPED, AND THE REASON IT SHIPPED IS THE POINT.
 * `resources/js/web/seams.ts` declared `TasksConfirm.ask()` as taking an
 * `onConfirm` callback and a `danger` flag. The real `confirm-dialog.js` reads
 * neither — it resolves a `Promise<boolean>` and reads `tone`. So the dialog
 * opened, the reader pressed "Delete permanently", the dialog closed, and
 * nothing happened: no request, no message, no error. Every destructive act on
 * the bin was dead from the day the screen crossed, while Restore worked
 * because it asks no question.
 *
 * ⚠️ AND NOTHING COULD CATCH IT, WHICH IS WHY THIS TEST IS A FILE READER RATHER
 * THAN A UNIT TEST. TypeScript checked the screen against the seam, and the
 * seam was the thing that was wrong. The screen's own tests stubbed the seam to
 * the shape the seam had invented, so they agreed with it. Both halves of the
 * product were internally consistent and disagreed with each other, and the
 * only artefact that knew the truth was a 245-line classic script that
 * TypeScript cannot see and vitest does not load.
 *
 * ⚠️ IT CHECKS THE KEYS AND NOT THE TYPES, deliberately. A `settings.x` grep
 * over the module is a crude reading of its contract and it is the strongest
 * one available across a language boundary — but it is exactly the reading that
 * catches the failure that actually happens, which is a name invented at the
 * call site. `danger` is not in the module and `tone` is.
 *
 * ⚠️ NO CONTAINER. Extends PHPUnit's TestCase: this reads files.
 *
 * @package Tests\Feature
 */
class TheSeamsMatchTheirModulesTest extends TestCase
{
    /** The seam file, and the vanilla module each global it reaches for lives in. */
    private const SEAMS = __DIR__ . '/../../resources/js/web/seams.ts';

    /**
     * ⚠️ THE REACT HOST NOW, NOT `app/confirm-dialog.js` — Phase 8 deleted that
     * module. The check is the same one and it still has a job: this file reads
     * the options off `pending`, and a key the seam sends that this file never
     * reads is still a question that draws without the sentence it was given.
     */
    private const DIALOG = __DIR__ . '/../../resources/js/web/chrome/ConfirmDialogHost.tsx';

    /** Where `ask()`'s promise is actually made, since the host only draws. */
    private const DIALOG_STORE = __DIR__ . '/../../resources/js/web/chrome/confirmStore.ts';

    /**
     * ⚠️ `flashStore.ts` NOW, NOT `app/flash.js` — Phase 8 seam #2 deleted
     * that module. `set`/`say` are still two separate names on the object
     * this file publishes, so the check below still has a job: a deploy
     * where the seam calls one that the module never learned to answer is
     * exactly the invisible failure this test exists to catch, whichever
     * file happens to define the answering half.
     */
    private const FLASH = __DIR__ . '/../../resources/js/web/chrome/flashStore.ts';

    /**
     * The option names `ConfirmDialogHost.tsx` reads off the request it is given.
     *
     * @return array<int, string>
     */
    private function optionsTheDialogReads(): array
    {
        preg_match_all('/pending\.([a-zA-Z]+)/', (string) file_get_contents(self::DIALOG), $found);

        $names = array_values(array_unique($found[1]));
        sort($names);

        return $names;
    }

    /**
     * The option names `confirmThen` declares it may send.
     *
     * ⚠️ READ OFF THE `ConfirmDialog` INTERFACE, which is the seam's written
     * claim about the other side. That is the thing that was wrong, so that is
     * the thing to check.
     *
     * @return array<int, string>
     */
    private function optionsTheSeamSends(): array
    {
        $source = (string) file_get_contents(self::SEAMS);

        $from = strpos($source, 'interface ConfirmDialog');
        $this->assertNotFalse($from, 'seams.ts no longer declares a ConfirmDialog interface');

        $body = substr($source, $from, (int) strpos($source, '}', (int) strpos($source, '}', $from) + 1) - $from);

        preg_match_all('/^\s{4}([a-zA-Z]+)\??:/m', $body, $found);

        $names = array_values(array_unique($found[1]));
        sort($names);

        return $names;
    }

    /**
     * ⚠️ THE PREMISE. Both greps finding nothing would make every check below
     * pass over two empty lists.
     */
    public function test_there_is_a_contract_on_both_sides_to_compare(): void
    {
        $this->assertNotSame([], $this->optionsTheDialogReads(), 'ConfirmDialogHost.tsx reads no options at all');
        $this->assertNotSame([], $this->optionsTheSeamSends(), 'the ConfirmDialog interface declares no options');
    }

    public function test_the_seam_sends_no_option_the_dialog_has_never_heard_of(): void
    {
        $invented = array_diff($this->optionsTheSeamSends(), $this->optionsTheDialogReads());

        $this->assertSame(
            [],
            array_values($invented),
            "resources/js/web/seams.ts declares options ConfirmDialogHost.tsx does not read.\n"
                . "An option it does not read is an option it ignores, silently:\n  "
                . implode(', ', $invented)
        );
    }

    /**
     * ⚠️ `tone` IS NOT DECORATION AND THE TEST SAYS SO. The dialog paints the
     * agreeing button brick from it AND decides which button takes the focus —
     * on a destructive question the way OUT is focused, so a held Return does
     * not fall on the button that bins something. Sent as `danger`, the flag
     * was ignored, the button came up in the product's green, and the focus sat
     * on the delete.
     *
     * @return void
     */
    public function test_the_seam_speaks_of_tone_rather_than_of_danger(): void
    {
        $source = (string) file_get_contents(self::SEAMS);

        $this->assertStringContainsString(
            "tone: 'danger'",
            $source,
            'seams.ts must map its own danger flag onto the dialog own `tone`'
        );

        $this->assertStringContainsString(
            'pending.tone',
            (string) file_get_contents(self::DIALOG),
            'ConfirmDialogHost stopped reading `tone`; seams.ts is now sending a key it ignores'
        );
    }

    /**
     * ⚠️ AND `ask()` STILL RETURNS THE ANSWER RATHER THAN TAKING A CALLBACK.
     * The whole defect was a seam that believed otherwise, so the belief is
     * pinned: `confirmStore.ts`'s `askConfirm()` must still resolve a promise,
     * and `seams.ts` must still read it.
     *
     * @return void
     */
    public function test_the_answer_is_a_promise_the_seam_reads(): void
    {
        $dialog = (string) file_get_contents(self::DIALOG);

        $this->assertMatchesRegularExpression(
            '/new Promise(<[^>]+>)?\(/',
            (string) file_get_contents(self::DIALOG_STORE),
            'askConfirm() stopped returning a promise; seams.ts reads one'
        );
        $this->assertStringNotContainsString(
            'pending.onConfirm',
            $dialog,
            'the dialog grew a callback; seams.ts should use it rather than the promise'
        );

        $this->assertMatchesRegularExpression(
            '/asked\.then\(|\.ask\([^)]*\)[\s\S]{0,200}\.then\(/',
            (string) file_get_contents(self::SEAMS),
            'seams.ts must read the promise ask() returns, or the reader agreeing does nothing'
        );
    }

    /**
     * ⚠️ THE FLASH SEAM HAS THE SAME SHAPE OF RISK. `set()` stores a sentence
     * for the NEXT document load and `say()` prints into the page on screen;
     * an Inertia screen has no next load, so calling the wrong one is invisible
     * rather than broken. Both must exist on the module the seam reaches for.
     *
     * @return void
     */
    public function test_the_flash_seam_names_two_functions_that_both_exist(): void
    {
        $flash = (string) file_get_contents(self::FLASH);

        $this->assertMatchesRegularExpression(
            '/\bset:\s*queueFlashForNextLoad\b/',
            $flash,
            'flashStore.ts no longer publishes set() on the window.TasksFlash shim'
        );
        $this->assertMatchesRegularExpression(
            '/\bsay:\s*\(/',
            $flash,
            'flashStore.ts no longer publishes say() on the window.TasksFlash shim, which is the deleted '
            .'app/flash.js object\'s stand-in for the vanilla modules — a half of it that quietly '
            .'goes missing is a sentence a reader never sees'
        );
    }
}
