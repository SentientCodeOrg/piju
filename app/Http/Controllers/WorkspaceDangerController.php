<?php

/**
 * The end of a workspace.
 *
 * ⚠️ THE BUTTON DOES NOT DELETE ANYTHING. All 34 tenant tables cascade from
 * `tenants`, so removing the row takes every board, task, comment, attachment
 * row, team and invitation with it in one statement, and nothing in this
 * product can put any of it back. So this writes a DATE:
 * {@see \App\Services\WorkspaceDeletion} carries the reasoning, a banner on
 * every page says when it goes, any admin can clear it, and
 * {@see \App\Console\Commands\PurgeWorkspaces} is the only code that ever
 * issues the DELETE.
 *
 * ⚠️ THE NAME HAS TO BE TYPED. Not a confirm() and not a checkbox: the only
 * confirmation worth having for something with no undo is one that cannot be
 * given by muscle memory, and it also proves the admin knows WHICH
 * workspace they are looking at — which matters here more than anywhere else
 * in the product, because this section can be pointed at any of the ones they
 * run.
 *
 * ⚠️ A PERSONAL WORKSPACE CANNOT BE DELETED. Every user has exactly one, it
 * holds their own board, and `personal_for_user_id` is unique — so there is no
 * making another. Deleting it would leave an account that cannot write anywhere
 * and cannot be repaired from any screen.
 *
 * ⚠️ EVERY ANSWER NAMES `/workspace`, NOT `/workspace/danger`. The latter is
 * `Route::redirect('/workspace/danger', '/workspace')` — a bare redirect that
 * DROPS the query string — so an admin who scheduled a deletion on a CHOSEN
 * workspace (`?workspace=`) landed back on the SESSION's after the second hop.
 * Pointing `settingsSaved()` at `/workspace?workspace=` directly skips that
 * redirect rather than fixing it, because the redirect route and the banner's
 * own `url('/workspace/danger')` link both still exist and are both about the
 * ACTIVE workspace — which is exactly what `/workspace` alone already means.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use App\Http\Controllers\Concerns\ManagesWorkspace;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Services\WorkspaceDeletion;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class WorkspaceDangerController extends Controller
{
    use AnswersSettingsPanel;
    use ManagesWorkspace;
    use ResolvesTaskAccess;

    public function __construct(private readonly WorkspaceDeletion $deletion)
    {
    }

    /**
     * POST /workspace/{tenant}/delete
     *
     * @param Request $request
     * @param int $tenant
     * @return RedirectResponse|JsonResponse
     */
    public function schedule(Request $request, int $tenant): RedirectResponse|JsonResponse
    {
        $this->assertAdminOf($tenant);

        $typed = trim((string) $request->validate([
            'confirm_name' => ['required', 'string', 'max:255'],
        ])['confirm_name']);

        $row = DB::table('tenants')->where('id', $tenant)->first(['name', 'personal_for_user_id']);

        if ($row === null) {
            abort(404);
        }

        if ($row->personal_for_user_id !== null) {
            return $this->refuse($request, $tenant, 'app.workspace_delete_personal');
        }

        // ⚠️ COMPARED EXACTLY, not folded and not trimmed of anything but the
        // outer whitespace a paste brings. This is the whole confirmation: a
        // check that accepts a near miss is one that accepts a misclick.
        if ($typed !== (string) $row->name) {
            return $this->refuse($request, $tenant, 'app.workspace_delete_name_mismatch');
        }

        $when = $this->deletion->schedule($tenant);

        $this->setFlashMessage(
            __('app.workspace_delete_scheduled', ['date' => $when->isoFormat('LL')]),
            'warning'
        );

        return $this->settingsSaved($request, '/workspace?workspace=' . $tenant);
    }

    /**
     * POST /workspace/{tenant}/delete/cancel
     *
     * ⚠️ ANY ADMIN, NOT ONLY THE ONE WHO PRESSED IT. The grace period exists to
     * be usable by whoever notices, and a workspace being wound up by
     * somebody who has since left is exactly the case it has to cover.
     *
     * @param Request $request
     * @param int $tenant
     * @return RedirectResponse|JsonResponse
     */
    public function cancel(Request $request, int $tenant): RedirectResponse|JsonResponse
    {
        $this->assertAdminOf($tenant);

        $this->deletion->cancel($tenant);
        $this->setFlashMessage(__('app.workspace_delete_cancelled'), 'success');

        return $this->settingsSaved($request, '/workspace?workspace=' . $tenant);
    }

    /**
     * Say no, and stay on the page.
     *
     * @param Request $request
     * @param int $tenant
     * @param string $key
     * @return RedirectResponse|JsonResponse
     */
    private function refuse(Request $request, int $tenant, string $key): RedirectResponse|JsonResponse
    {
        $this->setFlashMessage(__($key), 'error');

        return $this->settingsSaved($request, '/workspace?workspace=' . $tenant);
    }
}
