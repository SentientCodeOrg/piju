<?php

namespace App\Services;

/**
 * The block-repeat editor's own vocabulary — the nine `__()` calls
 * `resources/views/app/partials/block-repeat.blade.php` used to make, now
 * that its chrome is drawn in the browser by
 * `resources/js/ui/app/BlockRepeatDialog.tsx`. {@see RichEditorChrome} is
 * this class's own precedent; read its docblock first, this one states only
 * where the reasoning differs.
 *
 * ⚠️ THAT PARTIAL IS DELETED, AND THIS CLASS IS WHERE ITS `__()` CALLS LIVE
 * NOW. Phase 8 part 2b round 4a took the markup and `resources/js/app/
 * block-repeat.js` together on 2026-09-17;
 * `App\Services\Chrome::dialogs()` puts the bundle below on the shared
 * `chrome` prop of every non-guest Inertia page, and
 * `resources/js/web/chrome/Shell.tsx` hands it to `BlockRepeatDialogHost`.
 * `TimeBlockRecurrenceEndpointsTest::test_the_repeat_editor_reuses_the_
 * existing_repeat_words()` used to read those four `__()` literals out of the
 * Blade and reads them out of THIS file instead — so the rule it guards ("the
 * editor reuses the task picker's own `repeat_*` words rather than opening a
 * second vocabulary") is still enforced against a real source, not against a
 * service compared to itself.
 *
 * ⚠️ FOUR OF THE NINE ARE ROOT-ONLY, AND `PijuT`/`t()` CANNOT REACH THEM. I
 * checked in PHP: `repeat_every`, `repeat_on_days`, `repeat_ends_on` and
 * `repeat_ends_never` sit at ROOT level in `lang/{locale}/app.php` alone —
 * `php artisan lang:js` only ever projects the `js` group into
 * `resources/js/lang/{locale}.js`, so a browser call `t('repeat_every')`
 * would render the literal key, in every locale, on the interval field's own
 * label. This is AGENTS.md's own house rule: a screen whose sentences cannot
 * change before the server speaks again gets them from its controller as
 * props.
 *
 * ⚠️ THE OTHER FIVE — `repeat`, `repeat_daily`, `repeat_weekly`,
 * `repeat_monthly`, `repeat_yearly` — EXIST IN BOTH GROUPS AND TAKE THE PROP
 * ANYWAY, RATHER THAN READING FROM `js`. Each of the five has a root copy AND
 * a `js`-group copy, and the two agree word for word in all three locales
 * today. {@see RichEditorChrome}'s own docblock settled this exact mixed
 * case for `note_postit`, the one key of ITS forty that also lives in both
 * groups: "the two copies agree today and nothing keeps them in step", so it
 * takes the prop like the other thirty-nine rather than trusting the pair to
 * stay in step on their own. Nine labels from one source beats
 * four-from-a-prop-and-five-from-`t()` — a dialog whose frequency names came
 * from `t()` while its date field's label came from a prop would be two
 * sources of truth for one panel, agreeing by coincidence rather than by
 * construction.
 *
 * ⚠️ MOVING THE FOUR ROOT-ONLY KEYS INTO THE `js` GROUP WAS REFUSED. It would
 * ship four more strings to every page in the product, including every page
 * with no block-repeat editor on it, and it would still leave the OTHER five
 * needing exactly this same prop treatment anyway — they cannot be pulled out
 * of the `js` group, because other call sites already read them from there.
 * Nine labels from `BlockRepeatChrome::labels()` costs the pages that
 * actually draw this editor nothing extra, and costs every other page
 * nothing at all.
 *
 * ⚠️ AND THE DRIVER'S OWN STRINGS ARE NOT HERE AND MUST NOT BE —
 * {@see ScheduleChrome}'s own split, restated for this editor.
 * `time_block_recur_new_title`, `time_block_recur_new_body`,
 * `time_block_recur_edit_title`, `time_block_recur_edit_body`,
 * `time_block_recur_err_ends_past` and `prompt_go` are all composed AFTER a
 * press — which act opened the window, whether the save was refused — and
 * they already live in the `js` group, read through `t()` by
 * `resources/js/web/chrome/BlockRepeatDialogHost.tsx`. Only the field names,
 * which do not change once the page has rendered, belong in this bundle.
 *
 * ⚠️ ONE BUNDLE, NOT ONE PER SURFACE. The editor opens from three places — a
 * chip on the day agenda, a row on Home's "Today" card, a chip on the
 * planner's clock — and all three draw the identical nine words. So the
 * wiring sends this bundle once, on the SHARED chrome prop
 * ({@see Chrome::dialogs()}) rather than from the three screens: unlike
 * {@see RichEditorChrome} and {@see ScheduleChrome}, whose screens each send
 * their own, this editor's opener (`resources/js/web/menu/row.ts`) is on
 * every page in the product, so a per-screen prop is the one the third
 * surface forgets — and forgets silently, because that menu gates its editor
 * rows on the seam existing and simply draws none.
 *
 * @package App\Services
 */
final class BlockRepeatChrome
{
    /**
     * Every word the editor is drawn with, keyed as
     * `resources/js/ui/app/blockRepeatSpec.ts`'s `BlockRepeatLabels` names
     * them.
     *
     * @return array<string, string>
     */
    public static function labels(): array
    {
        return [
            // The frequency `<select>`'s own label and its four options, in
            // `RecurrenceRule::FREQUENCIES`'s order. All five exist in BOTH
            // lang groups — see this class's own docblock.
            'repeat' => __('app.repeat'),
            'repeatDaily' => __('app.repeat_daily'),
            'repeatWeekly' => __('app.repeat_weekly'),
            'repeatMonthly' => __('app.repeat_monthly'),
            'repeatYearly' => __('app.repeat_yearly'),

            // ⚠️ THE FOUR ROOT-ONLY KEYS — see this class's own docblock.
            'repeatEvery' => __('app.repeat_every'),
            'repeatOnDays' => __('app.repeat_on_days'),
            'repeatEndsOn' => __('app.repeat_ends_on'),
            'repeatEndsNever' => __('app.repeat_ends_never'),
        ];
    }
}
