<?php

namespace App\Services;

use App\Services\AppearancePreference;

/**
 * The post-it's own vocabulary — the ten `__()` calls
 * `resources/views/app/partials/note-postit.blade.php` used to make for
 * itself, now that the panel is built in the browser by
 * `resources/js/web/notePostIt/chrome.ts`.
 *
 * ⚠️ SIX OF THE TEN CANNOT BE REACHED BY THE BROWSER'S TRANSLATOR AT ALL.
 * `app.postit_rename`, `app.note_title_placeholder`, `app.note_title`,
 * `app.postit_body_placeholder`, `app.note_body` and `app.note_read_only` sit
 * at ROOT level in `lang/{locale}/app.php`, while `php artisan lang:js` only
 * ever emits the `js` group (`:4004+`) and `resources/js/web/t.ts` answers a
 * miss WITH THE KEY and takes no fallback argument. Asked for in the browser,
 * every one of them would render as its own name — on screen, in a
 * placeholder, in an `aria-label`, in every locale including English. Two of
 * the six are a placeholder and an accessible name, which no screenshot sweep
 * and no test in this repository can see.
 *
 * ⚠️ AND THE OTHER FOUR ARE PROPS TOO, WHICH IS THE SHARPER HALF.
 * `app.note_open`, `app.postit_shade`, `app.postit_unshade` and
 * `app.postit_close` exist in BOTH groups, with identical values in all three
 * locales today and nothing keeping the pairs in step. The shade button is the
 * one that proves it: the panel used to be DRAWN from the root copy of
 * `app.postit_shade` (Blade `:143`) and RELABELLED from the `js` copy by the
 * script — two copies of one string on one control. There is one builder now,
 * so both words ride as props and the divergence has nowhere to happen.
 *
 * ⚠️ `app.postit_failed` IS NOT HERE, AND THAT IS NOT AN OVERSIGHT. It is the
 * flash raised when the `/card` fetch FAILED, so there is no response to carry
 * it; it stays a `js`-group key the browser resolves for itself. Same for the
 * three words live-save reports a save with.
 *
 * ⚠️ ONE BUNDLE PER RESPONSE — {@see RichEditorChrome}'s own shape and its own
 * reason. `NoteController::card()` answers for exactly one note, so this rides
 * once beside it.
 *
 * @package App\Services
 */
final class NotePostItChrome
{
    /**
     * Every word the panel is drawn with, keyed as
     * `resources/js/web/notePostIt/chrome.ts`'s `NotePostItLabels` names them.
     *
     * ⚠️ A NAME ONLY ONE SIDE HAS RENDERS AS THE WORD "undefined", and `tsc`
     * cannot see it: the TypeScript side checks itself against its own
     * interface, which is a mirror of this method rather than a reading of it.
     * {@see \Tests\Feature\NotePostItLabelsAgreeTest} is what keeps the two
     * honest, and it asserts the WORDS as well as the names — a key renamed in
     * `lang/en/app.php` alone would otherwise put `app.postit_close` in a
     * tooltip and pass every translation test in the tree.
     *
     * @param string $defaultColourName The reader's own appearance default —
     *        `AppearancePreference::defaultPostitColour()` where there is no
     *        reader in context, which is what `build-shared-ui.php` passes.
     * @return array<string, mixed>
     */
    public static function labels(string $defaultColourName = 'yellow'): array
    {
        $colourNames = [];

        foreach (AppearancePreference::postitColours() as $name) {
            $colourNames[$name] = __('app.postit_colour_' . $name);
        }

        // ⚠️ FLATTENED, NOT A NESTED MAP. Every OTHER value this method
        // returns is a string — `NotePostItLabelsAgreeTest::
        // test_each_label_carries_the_word_and_not_the_key` asserts the WORD
        // of each key against a literal, and a `Record<string, string>` here
        // threw "Array to string conversion" the moment that test tried to
        // `sprintf()` one into its failure message. Six flat keys, one per
        // colour, are six words like any other rather than a shape unique to
        // this one control.
        return [
            // The bar's heading, and the field it opens into.
            'rename' => __('app.postit_rename'),
            'titlePlaceholder' => __('app.note_title_placeholder'),
            'titleLabel' => __('app.note_title'),

            // The bar's three controls. `unshade` is never rendered on a fresh
            // panel — it is the word the shade button takes once it has been
            // pressed, which the builder now owns both halves of.
            'open' => __('app.note_open'),
            'shade' => __('app.postit_shade'),
            'unshade' => __('app.postit_unshade'),
            'close' => __('app.postit_close'),

            // The prose, whichever of the two panels it is drawn in.
            'bodyPlaceholder' => __('app.postit_body_placeholder'),
            'bodyLabel' => __('app.note_body'),
            'readOnly' => __('app.note_read_only'),

            // The colour picker, for a writer only — `chrome.ts` builds no
            // control at all without `canWrite`, so a viewer's bundle carries
            // these unused rather than branching the shape in two.
            'colourButton' => __('app.postit_colour'),
            'colourYellow' => $colourNames['yellow'],
            'colourPink' => $colourNames['pink'],
            'colourBlue' => $colourNames['blue'],
            'colourGreen' => $colourNames['green'],
            'colourOrange' => $colourNames['orange'],
            'colourLilac' => $colourNames['lilac'],
            'colourDefault' => __('app.postit_colour_default', [
                'name' => $colourNames[$defaultColourName] ?? $colourNames['yellow'],
            ]),
        ];
    }
}
