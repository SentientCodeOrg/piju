<?php

namespace Tests\Unit\Tasks;

use App\Services\ReactionEmoji;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * What may be stored in `task_comment_reactions.emoji`.
 *
 * ⚠️ THIS CLASS IS THE ONLY GATE. `CommentReactionRequest` has one rule and it
 * delegates here, so anything this accepts is drawn as a reaction chip in
 * everybody's thread, with a count and a hover naming who "reacted with" it.
 *
 * ⚠️ AND IT SHIPPED ACCEPTING `5`, `#` AND `*`. The keycap base sat in the same
 * alternation as the pictographs and inherited its zero-or-more quantifier, so
 * a bare ASCII character matched. That is the row of refusals below with no
 * emoji in it, and it is why the keycap is now a branch of its own.
 *
 * Plain PHPUnit: the class is pure, it boots no container and touches no
 * database.
 */
final class ReactionEmojiTest extends TestCase
{
    /**
     * @return array<string, array{0: string}>
     */
    public static function accepted(): array
    {
        return [
            'a plain pictograph' => ["\u{1F44D}"],
            'one with a skin tone' => ["\u{1F44D}\u{1F3FD}"],
            'one asking for the coloured form' => ["\u{2764}\u{FE0F}"],
            'the same one without it' => ["\u{2764}"],
            'a ZWJ sequence' => ["\u{1F469}\u{200D}\u{1F4BB}"],
            'a family, the longest thing Unicode composes' =>
                ["\u{1F468}\u{200D}\u{1F469}\u{200D}\u{1F467}\u{200D}\u{1F466}"],
            'a flag, which is two regional indicators' => ["\u{1F1EE}\u{1F1F9}"],
            'a keycap with its variation selector' => ["9\u{FE0F}\u{20E3}"],
            'a keycap without one' => ["9\u{20E3}"],
            'a dingbat' => ["\u{2705}"],
        ];
    }

    /**
     * @return array<string, array{0: string}>
     */
    public static function refused(): array
    {
        return [
            // ⚠️ THE FOUR THE SHIPPED PATTERN LET THROUGH.
            'a bare digit' => ['5'],
            'a bare zero' => ['0'],
            'a bare hash' => ['#'],
            'a bare asterisk' => ['*'],

            'nothing at all' => [''],
            'a space' => [' '],
            'a letter' => ['a'],
            'a word' => ['ok'],
            'a sentence' => ['looks good to me'],
            'markup' => ['<script>alert(1)</script>'],
            'a URL' => ['https://example.test/x'],
            // Two emoji is not one emoji: the column holds a single reaction,
            // and a chip drawn from two would be a chip nobody can press twice
            // in the same place.
            'two pictographs' => ["\u{1F44D}\u{1F44C}"],
            // A keycap belongs on a digit, hash or asterisk and on nothing else.
            'a keycap on a pictograph' => ["\u{1F44D}\u{20E3}"],
            // Longer than the column, so storing it would mean MySQL truncating
            // one reaction into a different one.
            'more bytes than the column holds' => [
                "\u{1F468}\u{200D}\u{1F469}\u{200D}\u{1F467}\u{200D}\u{1F466}\u{1F468}\u{200D}\u{1F469}",
            ],
        ];
    }

    /**
     * @param string $emoji
     */
    #[DataProvider('accepted')]
    public function testItAcceptsOneEmoji(string $emoji): void
    {
        $this->assertTrue(ReactionEmoji::isOne($emoji), json_encode($emoji));
    }

    /**
     * @param string $emoji
     */
    #[DataProvider('refused')]
    public function testItRefusesEverythingElse(string $emoji): void
    {
        $this->assertFalse(ReactionEmoji::isOne($emoji), json_encode($emoji));
    }

    /**
     * ⚠️ THE PICKER AND THE GATE ARE ONE VOCABULARY, and nothing else says so.
     * task-drawer.js draws its "Add reaction" grid from `TasksRichEditor.EMOJI`
     * in web/rich/editor.ts, and every character in it is posted straight to the
     * endpoint this class guards — so a face added to that grid that this
     * refuses is a button which silently fails for every reader.
     *
     * ⚠️ THE LIST LIVES IN `packages/core/prose/emoji.ts` NOW, one list for the
     * web's grid and the phone's picker; web/rich/editor.ts re-exports it. So
     * that is the file read here — and the re-export is asserted too, or the
     * web could grow a second copy this test never sees.
     */
    public function testEveryEmojiThePickerOffersIsAccepted(): void
    {
        $editor = (string) file_get_contents(__DIR__ . '/../../../resources/js/web/rich/editor.ts');

        $this->assertMatchesRegularExpression(
            "/import \\{ EMOJI \\} from '@piju\\/core\\/prose\\/emoji';/",
            $editor,
            'web/rich/editor.ts no longer takes EMOJI from packages/core/prose/emoji.ts.'
        );

        $source = file_get_contents(__DIR__ . '/../../../packages/core/prose/emoji.ts');

        $this->assertIsString($source);
        $this->assertSame(
            1,
            preg_match('/export const EMOJI = \[(.*?)\];/s', (string) $source, $block),
            'packages/core/prose/emoji.ts no longer declares `export const EMOJI = [...]`; this test can no longer read the grid.'
        );

        // The file writes them as `'👍'` — surrogate pairs in single
        // quotes, which is JavaScript's escape syntax and not PHP's, so they
        // are decoded through JSON rather than by evaluating the string.
        //
        // ⚠️ AND THE ESCAPES ARE WHY THIS STILL WORKS AFTER THE PORT. The
        // module is TypeScript now, and a translation that spelt the grid as
        // literal characters would leave the pattern below matching nothing —
        // this test would fail on its own "no escapes found" assertion rather
        // than on the vocabulary it guards. The escape form is the contract
        // between these two files; `web/rich/editor.ts` says so where the
        // array is declared.
        $this->assertSame(
            1,
            preg_match_all("/'((?:\\\\u[0-9A-Fa-f]{4})+)'/", $block[1], $found) > 0 ? 1 : 0,
            'No \\uXXXX escapes found in the EMOJI array.'
        );

        $decoded = array_map(
            static fn (string $escaped): string => (string) json_decode('"' . $escaped . '"'),
            $found[1]
        );

        $this->assertGreaterThan(20, count($decoded), 'The picker grid came back suspiciously short.');
        $this->assertSame(array_values(array_unique($decoded)), $decoded, 'The picker grid offers a face twice.');

        $rejected = array_values(array_filter(
            $decoded,
            static fn (string $emoji): bool => !ReactionEmoji::isOne($emoji)
        ));

        $this->assertSame(
            [],
            $rejected,
            'The picker offers characters the server would refuse: ' . json_encode($rejected)
        );
    }

    /**
     * ⚠️ FIX BATCH V3 — THE REACT COMMENT THREAD SHIPPED A FIXED 👍 WHERE
     * THIS SAME GRID BELONGED. `TaskSurface.tsx` (`resources/js/web/app/task/
     * TaskSurface.tsx`) now reads `window.TasksRichEditor.EMOJI` — the exact
     * array {@see testEveryEmojiThePickerOffersIsAccepted} already checks —
     * through the `richEditor()` seam `resources/js/web/seams.ts` already
     * exposes, in its own `readReactionPalette()`. That makes the test above
     * cover the React screen TOO, but only as long as this wiring survives:
     * a rewrite that hand-lists the 48 characters in TypeScript instead would
     * still pass every assertion above (they only ever read web/rich/editor.ts)
     * while shipping the exact defect this whole class exists to catch, one
     * file over. This is the wiring half of that guarantee; the next test is
     * the "nobody typed a second copy" half.
     *
     * RED-MAKING EDIT: replace `readReactionPalette()`'s body with a literal
     * array of faces (or delete the function and inline one at the call
     * site) — the wiring this asserts would be gone, silently, exactly the
     * way the React picker drifted from web/rich/editor.ts in the first place.
     */
    public function testTheReactSurfaceReadsThePaletteThroughTheRichEditorSeamRatherThanACopy(): void
    {
        // The read moved into `drawerHost.ts` (0e47d177) so the desktop drawer
        // shares it: TaskSurface hands it the `richEditor()` seam, and
        // `reactionPaletteOf()` reads that seam's own `EMOJI`.
        $surface = file_get_contents(__DIR__ . '/../../../resources/js/web/app/task/TaskSurface.tsx');
        $host = file_get_contents(__DIR__ . '/../../../resources/js/web/app/task/drawerHost.ts');

        $this->assertIsString($surface);
        $this->assertIsString($host);

        $this->assertMatchesRegularExpression(
            '/useReactionPalette\([^)]*\brichEditor\)/',
            (string) $surface,
            'TaskSurface.tsx no longer hands the richEditor() seam to useReactionPalette() — '
            . 'confirm the reaction picker still reads web/rich/editor.ts\'s own EMOJI array.'
        );
        $this->assertMatchesRegularExpression(
            '/function reactionPaletteOf[\s\S]{0,300}editor\?\.EMOJI\b/',
            (string) $host,
            'drawerHost.ts reactionPaletteOf() no longer reads the seam\'s EMOJI — '
            . 'if the faces now come from somewhere else, confirm it is still web/rich/editor.ts\'s own array.'
        );
    }

    /**
     * ⚠️ FIX BATCH V3 — THE OTHER HALF: NEITHER TIER A FILE MAY HAND-LIST THE
     * GRID EITHER. `CommentThread.tsx` and `ReactionPicker.tsx` (`resources/
     * js/ui/app/task/`) take the palette as a prop and draw whatever they are
     * handed — they must never declare their own vocabulary, because a
     * second list drifts from web/rich/editor.ts in total silence, which is this
     * whole class's reason to exist. `task-drawer.js`'s own three-item
     * `QUICK_REACTIONS` is a SEPARATE, independently hard-coded vocabulary
     * these two files are allowed to mirror (see `CommentThread.tsx`'s own
     * top docblock) — the 8-face ceiling below leaves room for exactly that
     * trio (plus a handful of test-only literals elsewhere in the tree) while
     * still catching anything resembling the 48-face grid.
     *
     * RED-MAKING EDIT: paste `web/rich/editor.ts`'s own 48 characters into
     * `QUICK_REACTIONS`, or into a new constant either file reads instead of
     * its `reactionPalette`/`emoji` prop — the count below jumps past the
     * ceiling and this goes red.
     */
    public function testNeitherReactCommentComponentHandListsASecondCopyOfThePalette(): void
    {
        $ceiling = 8;

        foreach ([
            'CommentThread.tsx' => __DIR__ . '/../../../packages/ui/components/app/task/CommentThread.tsx',
            'ReactionPicker.tsx' => __DIR__ . '/../../../packages/ui/components/app/task/ReactionPicker.tsx',
        ] as $name => $path) {
            $this->assertFileExists($path, "$name is expected to exist — this batch's own leaf.");

            $source = (string) file_get_contents($path);

            // Every standalone emoji written as a quoted string literal —
            // comments included, since a hand-typed copy is exactly as much
            // a defect inside a docblock's own code sample as it is in real
            // code. A pasted 48-face grid shows up here as dozens of hits;
            // `QUICK_REACTIONS` and its handful of mentions in prose do not.
            preg_match_all(
                '/\'((?:[\x{1F000}-\x{1FFFF}\x{2600}-\x{27BF}\x{2190}-\x{21FF}\x{2B00}-\x{2BFF}]\x{FE0F}?)+)\'/u',
                $source,
                $found
            );

            $this->assertLessThanOrEqual(
                $ceiling,
                count($found[1]),
                "$name hand-lists " . count($found[1]) . ' emoji literals — the picker\'s '
                . '48-face grid must come from web/rich/editor.ts at runtime (a prop, never a '
                . 'literal here).'
            );
        }
    }
}
