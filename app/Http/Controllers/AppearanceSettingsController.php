<?php

/**
 * Appearance Settings Controller
 *
 * How dense, how bright and how still one admin's Tasks screens are.
 *
 * ⚠️ PERSONAL, LIKE GOALS AND FOCUS AND UNLIKE REMINDERS. Nothing here changes
 * what anybody else sees — it does not even change what this reader may see,
 * only how it is drawn — so nothing here is gated beyond `auth`, and certainly
 * not by `tenant.admin`. The reader is the session's admin; there is
 * deliberately no admin id in the path or in the payload.
 *
 * ⚠️ AND IT IS THE ONE TAB WHOSE ANSWER IS ON EVERY OTHER SCREEN. The classes
 * it stores are written onto the shell by a view composer, not by the four
 * controllers that draw a board — see AppServiceProvider::composeTaskAppearance().
 *
 * ⚠️ LANGUAGE IS NOT ONE OF THE ANSWERS HERE, AND USED TO BE. It was on this
 * tab and on the profile tab at once — two screens for one column — so it moved
 * to the profile tab, beside the time zone it is the other half of. Nothing on
 * this screen reads `Locales` any more; adding a picker back would be
 * reinstating the duplication, not filling a gap.
 *
 * ⚠️ REACT, THROUGH `AnswersSettingsPanel::settingsTab()` —
 * dev-docs/2026-09-05-react-settings-dialog.md §3.3/§3.4/§5 (batch 4). `show()`
 * answers two shapes off one explicit `$props` array — never the
 * `AppearancePreference::forAdmin()` array whole. The vanilla modal's old
 * `?panel=1` Blade fragment is gone with the flip. `update()`/`reset()` are
 * untouched beyond `shellAnswer()` (below): `settingsSaved()` already answers
 * a plain form POST with a redirect and a `fetch` POST (dialog or this tab's
 * own React container, both send `X-Tasks-Panel`) with JSON. `theme()` — the
 * account-menu row — is untouched.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Requests\AppearanceSettingsRequest;
use App\Services\AppearancePreference;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Response as InertiaResponse;

class AppearanceSettingsController extends Controller
{
    use AnswersSettingsPanel;
    use ResolvesTaskAccess;

    /**
     * GET /tasks/account/appearance
     *
     * ⚠️ `$props` IS AN EXPLICIT ARRAY, NEVER `$appearance->forAdmin()` WHOLE —
     * dev-docs/2026-09-05-react-settings-dialog.md §3.4: that array is safe
     * today (it names no hidden column) but the rule this batch follows is
     * "a controller shapes the payload field by field", not "this particular
     * array happens to be safe to hand over".
     *
     * @param Request $request
     * @param AppearancePreference $appearance
     * @return InertiaResponse|JsonResponse
     */
    public function show(Request $request, AppearancePreference $appearance): InertiaResponse|JsonResponse
    {
        $answers = $appearance->forAdmin($this->adminId());
        $defaultAccent = AppearancePreference::defaultAccent();

        $themes = array_map(
            static fn (string $theme): array => ['value' => $theme, 'label' => __('app.appearance_theme_' . $theme)],
            AppearancePreference::THEMES
        );

        $densities = array_map(
            static fn (string $density): array => ['value' => $density, 'label' => __('app.appearance_density_' . $density)],
            AppearancePreference::DENSITIES
        );

        $textSizes = array_map(
            static fn (string $size): array => ['value' => $size, 'label' => __('app.appearance_text_size_' . $size)],
            AppearancePreference::TEXT_SIZES
        );

        $accents = [];
        foreach (\App\Support\Theme::accents() as $name => $entry) {
            $label = __('app.appearance_accent_' . $name);

            // ⚠️ THE DEFAULT IS MARKED IN THE LABEL ITSELF, NOT BY A SEPARATE
            // TAG ELEMENT — `resources/js/ui/system/Choice.tsx` (shared, not
            // this batch's own) draws one line of text per option and has no
            // slot for the Blade's `<span class="tasks-accent-tag">`. `isDefault`
            // still travels, for a future swatch control to use instead.
            if ($name === $defaultAccent) {
                $label .= ' · ' . __('app.appearance_accent_default');
            }

            $accents[] = [
                'value' => $name,
                'label' => $label,
                'hex' => (string) ($entry['light']['accent'] ?? ''),
                'isDefault' => $name === $defaultAccent,
            ];
        }

        $defaultPostitColour = AppearancePreference::defaultPostitColour();
        $postits = [];
        foreach (AppearancePreference::postitColours() as $name) {
            $label = __('app.postit_colour_' . $name);

            if ($name === $defaultPostitColour) {
                $label .= ' · ' . __('app.appearance_accent_default');
            }

            $tokenName = $name === 'yellow' ? 'note-paper-bar' : 'postit-' . $name . '-paper-bar';

            $postits[] = [
                'value' => $name,
                'label' => $label,
                'hex' => (string) \App\Support\Theme::tokens()[$tokenName],
                'isDefault' => $name === $defaultPostitColour,
            ];
        }

        $props = [
            'values' => [
                'theme' => $answers['theme'],
                'accent' => $answers['accent'],
                'density' => $answers['density'],
                'mute_colours' => $answers['mute_colours'],
                'reduce_motion' => $answers['reduce_motion'],
                'high_contrast' => $answers['high_contrast'],
                'postit_colour' => $answers['postit_colour'],
                'text_size' => $answers['text_size'],
                'pure_black' => $answers['pure_black'],
            ],
            'chosen' => $answers['chosen'],
            'defaultAccent' => $defaultAccent,
            'themes' => $themes,
            'accents' => $accents,
            'postits' => $postits,
            'densities' => $densities,
            'textSizes' => $textSizes,
            'labels' => [
                'dateline' => __('app.appearance_dateline'),
                'themeHeading' => __('app.appearance_theme'),
                'themeHint' => __('app.appearance_theme_hint', ['app' => config('app.name')]),
                'accentHeading' => __('app.appearance_accent'),
                'accentHint' => __('app.appearance_accent_hint'),
                'densityHeading' => __('app.appearance_density'),
                'densityHint' => __('app.appearance_density_hint'),
                'colourHeading' => __('app.appearance_colour'),
                'muteLabel' => __('app.appearance_mute_label'),
                'muteHint' => __('app.appearance_mute_hint'),
                'muteKept' => __('app.appearance_mute_kept'),
                'contrastLabel' => __('app.appearance_contrast_label'),
                'contrastHint' => __('app.appearance_contrast_hint'),
                'blackLabel' => __('app.appearance_black_label'),
                'blackHint' => __('app.appearance_black_hint'),
                'textSizeHeading' => __('app.appearance_text_size'),
                'textSizeHint' => __('app.appearance_text_size_hint'),
                'postitHeading' => __('app.appearance_postit'),
                'postitHint' => __('app.appearance_postit_hint'),
                'motionHeading' => __('app.appearance_motion'),
                'motionLabel' => __('app.appearance_motion_label'),
                'motionHint' => __('app.appearance_motion_hint'),
                'motionOs' => __('app.appearance_motion_os'),
                'chosenNote' => __('app.appearance_chosen_note'),
                'defaultNote' => __('app.appearance_default_note', ['app' => config('app.name')]),
                'save' => __('app.appearance_save'),
                'resetButton' => __('app.appearance_reset_button'),
            ],
        ];

        $flash = $this->getFlashMessage();

        $props['title'] = __('app.appearance');
        $props['url'] = $request->getPathInfo();
        $props['bodyClass'] = 'tasks-page';
        $props['flash'] = $flash === null ? null : [
            'message' => (string) $flash['message'],
            'type' => $flash['type'] === 'error' ? 'danger' : (string) $flash['type'],
        ];

        return $this->settingsTab($request, 'Account/Appearance', $props);
    }

    /**
     * POST /tasks/account/appearance
     *
     * ⚠️ THE RETURN IS READ, the rule every sibling states: the service catches
     * its own exception and answers false, and a controller that ignored it
     * would flash "saved" over a write that never happened — then redraw the
     * old answers underneath the notice.
     *
     * ⚠️ AND IT MATTERS MOST FOR `reduce_motion`. A reader who has just asked
     * for the animation to stop, been told it saved, and then watches the next
     * page animate has been told something false about the one setting they
     * turned on for a reason.
     *
     * @param AppearanceSettingsRequest $request
     * @param AppearancePreference $appearance
     * @return RedirectResponse|JsonResponse
     */
    public function update(AppearanceSettingsRequest $request, AppearancePreference $appearance): RedirectResponse|JsonResponse
    {
        // ⚠️ `postit_colour` ALONE FALLS BACK TO WHAT IS ALREADY HELD, the
        // same partial-write shape `Api\AppearanceController::update()` gives
        // every field — see the request's own rule for why this one is not
        // `required` like `theme`/`accent`.
        $held = $appearance->forAdmin($this->adminId());

        $saved = $appearance->remember(
            $this->adminId(),
            $request->density(),
            $request->mutesColours(),
            $request->reducesMotion(),
            $request->theme(),
            $request->accent(),
            $request->highContrast(),
            $request->postitColour() ?? $held['postit_colour'],
            $request->textSize() ?? $held['text_size'],
            $request->pureBlack() ?? $held['pure_black']
        );

        $this->setFlashMessage(
            $saved ? __('app.appearance_saved') : __('app.appearance_failed'),
            $saved ? 'success' : 'error'
        );

        return $this->settingsSaved($request, '/account/appearance', $this->shellAnswer($appearance));
    }

    /**
     * POST /account/appearance/theme
     *
     * The Theme row in the avatar menu: System · Light · Dark, flipped from
     * any page without opening a dialog.
     *
     * ⚠️ ONE ANSWER IN, FIVE ANSWERS WRITTEN. `remember()` takes the whole set
     * every time — its docblock says why: a partial write would have to invent
     * whatever it was not given — and a menu row knows one thing. So the other
     * four are read back first and go in unchanged: the density, the two
     * switches and the accent survive a theme flip exactly as they were.
     * `AccountMenuTest` holds this.
     *
     * ⚠️ VALIDATED AGAINST THE LIST THE MENU DRAWS FROM, the rule every
     * appearance control follows. A value off the list goes back to the page
     * with the error bag (a 422 to anything that asked for JSON) and nothing is
     * stored — `normalize()` would have quietly rewritten it as "system", which
     * is a reader's choice changed rather than refused.
     *
     * ⚠️ BACK WHERE IT CAME FROM, like `/account/language` — the note on
     * {@see ProfileController::language()} is why `back()` is safe here. The
     * page that answers redraws with the new `data-theme` on `<html>`, and that
     * IS the confirmation: no flash, because the page on the way back is
     * whatever the reader was on, which is rarely a screen that draws one, and
     * a flash left behind surfaces minutes later above an unrelated tab. A
     * write that did not land goes back with the error bag instead, which the
     * next request consumes whatever it is — the return is still read, as
     * `update()` above insists it must be.
     *
     * @param Request $request
     * @param AppearancePreference $appearance
     * @return RedirectResponse
     */
    public function theme(Request $request, AppearancePreference $appearance): RedirectResponse
    {
        $invalid = __('app.appearance_theme_invalid');

        $request->validate(
            ['theme' => ['required', 'string', 'in:' . implode(',', AppearancePreference::THEMES)]],
            ['theme.required' => $invalid, 'theme.string' => $invalid, 'theme.in' => $invalid]
        );

        $current = $appearance->forAdmin($this->adminId());

        $saved = $appearance->remember(
            $this->adminId(),
            $current['density'],
            $current['mute_colours'],
            $current['reduce_motion'],
            (string) $request->input('theme'),
            $current['accent'],
            $current['high_contrast'],
            $current['postit_colour'],
            $current['text_size'],
            $current['pure_black']
        );

        if (!$saved) {
            return redirect()->back()->withErrors(['theme' => __('app.appearance_failed')]);
        }

        return redirect()->back();
    }

    /**
     * What the shell should be wearing now.
     *
     * ⚠️ THE SAVE HAS TO CARRY IT, because the modal never reloads. Every other
     * tab stores something the NEXT page render reads; this one stores three
     * classes that a view composer writes onto the layout — and the settings
     * modal answers a write with JSON and redraws one panel. Without this, a
     * reader turned the animation off, was told it saved, and watched the page
     * go on animating until they navigated. That is the feature not working in
     * its main path.
     *
     * ⚠️ AND IT SENDS THE MANAGED SET AS WELL AS THE ANSWER. The browser has to
     * take OFF whatever it put on last time, and a list of classes to remove
     * that lived in the script would be a second copy of
     * {@see AppearancePreference::CLASSES} free to drift from the first.
     *
     * ⚠️ `managed` IS A SPACE-SEPARATED STRING, NOT AN ARRAY —
     * dev-docs/2026-09-05-react-settings-dialog.md's own reconciliation note
     * (batch 4): `SettingsAnswer.shell` (`resources/js/web/settings/
     * useSettingsForm.ts`) is typed `Record<string, string | null>`, and
     * `resources/js/web/settings/answers.ts`'s `dressShellClasses()` reads
     * `shell.managed`/`.classes` by splitting on whitespace, the way `classes`
     * (`AppearancePreference::bodyClasses()`) already arrived. The vanilla
     * `dressShell()` sent `managed` as a JSON array; this is the one place
     * that shape changes.
     *
     * @param AppearancePreference $appearance
     * @return array<string, mixed>
     */
    private function shellAnswer(AppearancePreference $appearance): array
    {
        // ⚠️ ONE READ, AND THE DOCBLOCK ABOVE IS WHY. It says to use the
        // instance the action already has rather than resolving another for
        // something already in hand — and then asked it the same question three
        // times, once per key. The cache made that cheap and the shape wrong.
        $answers = $appearance->forAdmin($this->adminId());

        return [
            'shell' => [
                'classes' => AppearancePreference::bodyClasses($answers),
                'managed' => implode(' ', AppearancePreference::CLASSES),

                // ⚠️ THE THEME RIDES ALONG BUT IS NOT A CLASS. It goes on
                // `<html>` as `data-theme`, and null means "take the attribute
                // off and let `prefers-color-scheme` answer again" — which is a
                // different instruction from "set it to system", and the reason
                // this is a separate key rather than a fourth class.
                'theme' => AppearancePreference::themeAttribute($answers),
                'accent' => AppearancePreference::accentAttribute($answers),

                // ⚠️ SAME SHAPE AS `theme` ABOVE: `null` means "take the
                // attribute off", never "set it to standard".
                'contrast' => AppearancePreference::contrastAttribute($answers),

                // ⚠️ SAME SHAPE AGAIN: `null` means "default", never "small".
                'textSize' => AppearancePreference::textSizeAttribute($answers),

                // ⚠️ `true` OR `null`, NEVER A STRING — see `blackAttribute()`'s
                // own docblock. `null` means "take the attribute off".
                'black' => AppearancePreference::blackAttribute($answers),
            ],
        ];
    }

    /**
     * POST /tasks/account/appearance/reset
     *
     * ⚠️ ITS OWN ROUTE RATHER THAN A SENTINEL IN THE FORM, the rule
     * {@see GoalSettingsController::reset()} states: "put me back on the
     * product's own look" is a different act from "store these three answers".
     *
     * @param Request $request
     * @param AppearancePreference $appearance
     * @return RedirectResponse|JsonResponse
     */
    public function reset(Request $request, AppearancePreference $appearance): RedirectResponse|JsonResponse
    {
        $forgotten = $appearance->forget($this->adminId());

        $this->setFlashMessage(
            $forgotten ? __('app.appearance_reset') : __('app.appearance_failed'),
            $forgotten ? 'success' : 'error'
        );

        return $this->settingsSaved($request, '/account/appearance', $this->shellAnswer($appearance));
    }
}
