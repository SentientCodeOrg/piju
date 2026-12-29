<?php

/**
 * Ending your own account.
 *
 * ⚠️ IT IS THE ONE CONTROL IN THIS PRODUCT A PERSON CAN AIM AT THEMSELVES WITH
 * NO UNDO, and it is the counterpart of {@see WorkspaceDangerController}. That
 * one ends a company and gives seven days to change your mind, because an admin
 * pressing it is deciding for other people. This one is a person deciding for
 * themselves, and a grace period on it is a week in which a request to be
 * forgotten has not been honoured.
 *
 * ⚠️ CONFIRMED BY TYPING THE ADDRESS, not by ticking a box. The same rule the
 * workspace dialog states: a checkbox beside a red button is pressed by
 * whoever was going to press the red button anyway.
 *
 * ⚠️ AND IT ANSWERS THE SETTINGS DIALOG IN ITS OWN LANGUAGE. This form is drawn
 * on the Account tab, which the rail opens as a DIALOG — its capture
 * listener (`resources/js/web/settings/capture.ts`) intercepts any href
 * carrying `/account` — so the submit is caught by that
 * dialog's own handler and fetched, expecting JSON. A bare `redirect()` is a
 * 302 the fetch follows to HTML, `response.json()` throws, and the catch
 * substitutes `{ok: response.ok}`: a MISTYPED ADDRESS was reported as a
 * success, on the one control in this product with no undo. Every write on
 * that bar goes through `settingsSaved()` for exactly this reason.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use App\Services\AccountDeletion;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

class AccountDangerController extends Controller
{
    use AnswersSettingsPanel;

    public function __construct(private readonly AccountDeletion $accounts)
    {
    }

    /**
     * POST /account/delete
     *
     * @param Request $request
     * @return RedirectResponse|JsonResponse
     */
    public function destroy(Request $request): RedirectResponse|JsonResponse
    {
        $user = Auth::user();
        $userId = (int) $user->id;

        // ⚠️ THE ADDRESS IS COMPARED CASE-INSENSITIVELY AND TRIMMED, because a
        // person typing their own address with a capital has confirmed exactly
        // as deliberately as one who did not.
        $typed = mb_strtolower(trim((string) $request->input('email', '')));

        if ($typed !== mb_strtolower(trim((string) $user->email))) {
            return $this->refuse($request, __('profile.delete_account_mismatch'));
        }

        // ⚠️ ASKED BEFORE ANYTHING IS TOUCHED. A workspace whose only admin
        // is leaving cannot ever be administered again — every route that would
        // appoint another carries `tenant.admin` — so this refuses and names
        // them. The remedy is one press on the People page.
        $blockers = $this->accounts->blockers($userId);

        if ($blockers !== []) {
            return $this->refuse(
                $request,
                __('profile.delete_account_last_admin', ['names' => implode(', ', $blockers)])
            );
        }

        $this->accounts->erase($userId);

        // ⚠️ SIGNED OUT AFTER THE ROWS ARE GONE, NOT BEFORE. The erasure reads
        // the memberships to know which workspaces to visit and needs the
        // request's own context to still be standing; and a session invalidated
        // first would leave a half-deleted account nobody is signed into.
        Auth::logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        // ⚠️ `reload`, NOT A REDIRECT, WHEN THE DIALOG ASKED. The pane cannot
        // redraw itself — the tab it would re-fetch belongs to an account that
        // no longer exists, and the session it would fetch with is gone — so
        // the answer is the one instruction the settings dialog honours by
        // navigating. The flash cannot travel: the session was just
        // invalidated, so the message goes in the JSON.
        if ($this->wantsSettingsPanel($request)) {
            return response()->json([
                'ok' => true,
                'status' => 'success',
                'message' => __('profile.delete_account_done'),
                'reload' => '/',
            ]);
        }

        return redirect('/')->with('status', __('profile.delete_account_done'));
    }

    /**
     * Say no, in whichever language the caller asked in.
     *
     * ⚠️ THE ERROR BAG IS STILL FILLED FOR THE FULL-PAGE PATH, because the
     * profile body renders `$errors` at its top and that is where a reader who
     * pressed this outside the dialog is sent back to — and the React screen
     * draws the same bag, arriving as Inertia's shared `errors` prop.
     *
     * ⚠️ AND THE PANEL'S ANSWER NOW CARRIES THE SAME BAG UNDER `errors`, which
     * it did not — dev-docs/2026-09-05-react-settings-dialog.md §3.3. The
     * message alone reaches a toast; the confirm panel's typed-address field
     * is what a reader is looking at when they mistype, and
     * `useSettingsForm` draws a field error from `errors.<field>` or from
     * nothing. `ok:false` and the 422 both stay: the dialog has read the
     * verdict off `ok` since AccountDeletionTest pinned it, and a refusal is
     * not a save that happened.
     *
     * @param Request $request
     * @param string $why
     * @return RedirectResponse|JsonResponse
     */
    private function refuse(Request $request, string $why): RedirectResponse|JsonResponse
    {
        if ($this->wantsSettingsPanel($request)) {
            return response()->json([
                'ok' => false,
                'status' => 'danger',
                'message' => $why,
                'errors' => ['email' => [$why]],
            ], 422);
        }

        return back()->withErrors(['email' => $why]);
    }
}
