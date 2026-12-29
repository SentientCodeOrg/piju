<?php

namespace App\Http\Controllers\Concerns;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;

/**
 * Two answers from one settings controller: the page, and the JSON the React
 * settings dialog draws.
 *
 * ⚠️ THE PAGE IS STILL THE DEFAULT, and every rail item, tab and form action
 * still points at it. This trait only recognises the flag our own script adds
 * — a reader whose JavaScript never ran gets exactly the screens that were
 * here before, which is why the dialog could be added without a fallback of
 * its own. The rule the space panel states, applied module-wide.
 *
 * ⚠️ THE BLADE-FRAGMENT HALF IS GONE. `settingsScreen()` used to pick a
 * body-partial template for `?panel=1`; the vanilla settings modal that read
 * those fragments was deleted with `settings-modal.js`, and `TeamController`
 * — its last caller — answers `Inertia::render('App/Workspace/Teams')` since
 * work surfaces page 14 crossed the Collaboration section. What survives is
 * the same payload rule in {@see settingsTab()}: the controller builds ONE
 * payload for both shapes, so a tab cannot show one thing in the dialog and
 * another on the page. An unknown or absent `?panel` is the page, never a
 * 404: the parameter is a hint from our script about how the answer will be
 * used, not a route.
 *
 * ⚠️ A WRITE FROM THE MODAL MUST NOT REDIRECT. `fetch` follows a 302 silently,
 * so a controller that answered one would hand the script a whole settings
 * PAGE as the result of a save — and, worse, that GET consumes the flash on
 * the way past, leaving nothing to tell the reader whether the write landed.
 * `settingsSaved()` reads the flash itself and answers it as JSON instead.
 *
 * @package App\Http\Controllers\Concerns
 */
trait AnswersSettingsPanel
{
    /** The header our script sends on a write, and the query it sends on a read. */
    public const PANEL_HEADER = 'X-Tasks-Panel';

    /**
     * Whether this request came from the settings modal.
     *
     * Read and write ask differently for the same reason they always do: a GET
     * carries it in the query so the fragment URL is a URL somebody can paste
     * into a browser and see, and a POST carries it in a header so the flag is
     * never mistaken for a field the form submitted.
     *
     * @param Request $request
     * @return bool
     */
    protected function wantsSettingsPanel(Request $request): bool
    {
        return $request->hasHeader(self::PANEL_HEADER)
            || (string) $request->query('panel') === '1';
    }

    /**
     * Which of two answers a settings tab's own GET gives, for the React
     * dialog's transport.
     *
     * ⚠️ TWO BRANCHES ONLY, NOW BOTH FLIPS HAVE LANDED —
     * dev-docs/2026-09-05-react-settings-dialog.md §3.3. The `?panel=1`
     * Blade-fragment branch and its `$body`/`$blade` parameters went with the
     * vanilla settings modal that was their only caller; `settingsScreen()`,
     * the helper that picked between the two templates, went with
     * `TeamController`'s last call to it at work surfaces page 14.
     * `PANEL_HEADER` is the dialog's own transport; a request that does not
     * send it is a plain page visit and gets the Inertia page, never a 404 —
     * the "unknown flag is the page" rule this trait's own docblock states.
     *
     * @param Request $request
     * @param string $component The Inertia component under `resources/js/web/screens`.
     * @param array<string, mixed> $props The payload the JSON and Inertia answers share.
     * @return InertiaResponse|JsonResponse
     */
    protected function settingsTab(
        Request $request,
        string $component,
        array $props
    ): InertiaResponse|JsonResponse {
        if ($request->hasHeader(self::PANEL_HEADER) || $request->routeIs('api.*')) {
            return response()->json($props);
        }

        return Inertia::render($component, $props);
    }

    /**
     * The answer to a write: JSON for the modal, the redirect for the page.
     *
     * ⚠️ THE FLASH IS READ HERE, which CLEARS it — deliberately, and only on
     * the modal's branch. The page's redirect leaves it in the session for the
     * GET that follows to draw, exactly as before; the modal has no such GET,
     * so a flash left behind would surface minutes later above an unrelated
     * screen.
     *
     * ⚠️ A PATH OR A WHOLE REDIRECT, because two of these tabs go back to a
     * URL they build themselves — `?section=google` is which of the calendar
     * tab's three panels to open, and putting it through `buildUrl()` here
     * would mean this trait knowing about it. A caller with an answer already
     * hands it over; everybody else names a path.
     *
     * ⚠️ `$extra` IS HOW A TAB SAYS WHICH PANEL THE ANSWER BELONGS TO. The page
     * branch already carries that in the redirect it was handed —
     * `?section=subscribe` — and the JSON branch used to throw it away, so a
     * save made from the calendar modal came back with no way to tell the
     * script which of the three panels to redraw. Anything a caller puts here
     * is merged into the answer; nothing here interprets it.
     *
     * @param Request $request
     * @param string|RedirectResponse $page Where the page would have gone.
     * @param array<string, mixed> $extra Merged into the panel's JSON answer.
     * @return RedirectResponse|JsonResponse
     */
    protected function settingsSaved(
        Request $request,
        string|RedirectResponse $page,
        array $extra = []
    ): RedirectResponse|JsonResponse {
        // ⚠️ `api.*` IS ANSWERED JSON AND NEVER TOUCHES THE SESSION: the
        // verdict is the one `setFlashMessage()` left on `request()` — read
        // there, not off `$request`: a FormRequest is a copy with its own bag.
        $api = $request->routeIs('api.*');

        if (!$api && !$this->wantsSettingsPanel($request)) {
            return is_string($page) ? redirect($this->buildUrl($page)) : $page;
        }

        $flash = $api ? request()->attributes->get('flash') : $this->getFlashMessage();
        $type = $flash['type'] ?? 'success';

        return response()->json($extra + [
            // ⚠️ THE FLASH TYPE IS THE VERDICT, because it is the only thing
            // these controllers record about how the write went — each one
            // already chooses 'error' over 'success' from its service's return
            // value. A second source of truth here would be a second thing to
            // keep in step.
            'ok' => $type !== 'error',
            'message' => $flash['message'] ?? null,
            // 'error' is this codebase's flash word; 'danger' is UIkit's
            // notification status. The screens translate it at the point of
            // drawing and so does this.
            'status' => $type === 'error' ? 'danger' : $type,
        ]);
    }
}
