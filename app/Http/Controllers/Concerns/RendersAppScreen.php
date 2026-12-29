<?php

namespace App\Http\Controllers\Concerns;

use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;

/**
 * What every crossed `/…` work-surface's `Inertia::render()` call needs, said
 * once — the twin of {@see RendersSystemScreen}, one page over.
 *
 * ⚠️ THE SAME FOUR PROPS, for the same reasons that trait's own docblock gives
 * in full: `title` and `bodyClass` are what a Blade page's `@extends`/
 * `@section` used to say, `url` is read by `resources/js/web/chrome/
 * useChrome.ts` so the rail is corrected after a visit that never re-renders
 * it, and `flash` reads `Controller::getFlashMessage()` — `error` as
 * `danger`, never as itself — because a value shared on every visit would
 * reach screens with no redirect to read it after. Read that trait rather
 * than have this one repeat it.
 *
 * ⚠️ AND ONE MORE: `appShell`, WHICH THE SYSTEM TWIN NEVER SENDS AND WHICH IS
 * `true` FOR ALL BUT ONE SCREEN — see the argument at the foot of this block. `resources/views/inertia.blade.php` reads it off the page's own
 * props — there is one root view for every screen, so a Blade page's
 * `@extends(..., ['moduleApp' => true])` has no file here to say it in — and
 * passes it on as `moduleApp` to the layout, which is the work-surface opt-in:
 * no footer, one viewport, the geometry a `/system` screen does not draw.
 * `resources/js/web/chrome/Shell.tsx` reads the same prop straight off
 * `usePage().props` to toggle the body's `app` class and hide the footer a
 * second time, client-side, after an Inertia visit that swapped the page
 * without re-running this view. A `/system` screen sends neither `appShell`
 * nor the class it stands for — that section chrome is fixed, not a
 * work-surface — which is the entire reason this is a second trait and not a
 * parameter added to the first.
 *
 * ⚠️ AND IT IS AN ARGUMENT NOW, DEFAULTING TO `true`, WHICH DOES NOT REOPEN
 * THAT. The `/system` twin stays a separate trait because its whole CHROME is
 * different — a fixed section rail, its own sidebar. What this argument admits
 * is a third case the paragraph above had no example of when it was written: a
 * screen on the ORDINARY app chrome that is not a work surface. `App/Join` is
 * the first, and it is one because `app/join.blade.php` was: that view passed
 * no `moduleApp` at all, so it drew the padded, scrolling page frame and the
 * footer, and porting it through a hard-coded `true` silently took both away —
 * `body.app .app-page` drops the 32px gutter and both the layout and
 * `Shell.tsx` hide the footer. Measured, not guessed: the content column moved
 * 32px left and 64px wider, and the footer stopped being drawn.
 */
trait RendersAppScreen
{
    /**
     * @param Request $request
     * @param string $component The Inertia component under `resources/js/web/screens/`.
     * @param string $title
     * @param array<string, mixed> $props The screen's own data.
     * @param bool $appShell Whether this screen is a WORK SURFACE. See below.
     * @return InertiaResponse
     */
    protected function appScreen(
        Request $request,
        string $component,
        string $title,
        array $props,
        bool $appShell = true
    ): InertiaResponse {
        $flash = $this->getFlashMessage();

        return Inertia::render($component, $props + [
            'title' => $title,
            'url' => $request->getPathInfo(),
            'bodyClass' => 'tasks-page',
            'flash' => $flash === null ? null : [
                'message' => (string) $flash['message'],
                'type' => $flash['type'] === 'error' ? 'danger' : (string) $flash['type'],
            ],
            'appShell' => $appShell,
        ]);
    }
}
