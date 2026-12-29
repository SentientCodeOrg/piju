<?php

namespace App\Services;

use App\Support\Tenancy\Workspaces;
use Illuminate\Http\Request;

/**
 * "Showing :name only." — `app.partials.workspace-lens` as data, shared.
 *
 * ⚠️ MOVED HERE FROM {@see ActivityScreen::lensNote()}, VERBATIM, BECAUSE
 * FOCUS IS THE SECOND PAGE TO NEED IT. `dev-docs/2026-09-06-pijuapp-work-surfaces.md`
 * §3.4's rule for a shared piece is that it is built by the first page that
 * needs it and moves to its own class the day a second one does — Activity
 * built the body inline because it was the only caller; Focus is not, so the
 * body lives here now and `ActivityScreen::lensNote()` delegates to it. Every
 * later crossed page reads this directly rather than reaching into a
 * presenter that has nothing else to do with its own screen.
 *
 * ⚠️ `?workspace=all`, NEVER A BARE PATH, for the reason
 * `RemembersWorkspaceLens` gives on itself: a bare path is what that
 * middleware fills the remembered workspace back into, so a clear link with
 * no `?workspace=` at all would land the reader right back where they asked
 * to leave.
 *
 * ⚠️ THE `app.mine` RESET BRANCH — added the day a caller needed it. The Blade
 * partial this was drawn from also sets `ViewState::RESET` on the clear link,
 * but only when `request()->route()->getName() === 'app.mine'` — My tasks
 * remembers its filters and a bare URL there is read as "remind me what I
 * had", which would bring the workspace straight back. So a reader who
 * presses the ✕ on `/mine?workspace=7` needs the mark to say gone AND the
 * list to stay unnarrowed — without this branch `RemembersWorkspaceLens`
 * reads the bare path as "remind me" and workspace 7 comes straight back.
 * (Notes moved off `/mine` to its own `/notes` page — dev-docs/2026-09-23-notes-page.md
 * — which is `app.notes`, not `app.mine`, and remembers nothing of its own,
 * so this branch has nothing to do there.)
 *
 * @package App\Services
 */
final class WorkspaceLensNote
{
    /**
     * @param Request $request
     * @param array<int, string> $drop Extra query keys to leave off the clear
     *        link beside `workspace` — Activity's own paging `cursor`, for
     *        instance. Focus drops nothing: the Blade partial it was drawn
     *        from dropped nothing on this page either.
     * @return array{text: string, clear: array{label: string, href: string}}|null
     */
    public static function for(Request $request, array $drop = []): ?array
    {
        $names = Workspaces::names();
        $asked = $request->query('workspace');
        $asked = is_string($asked) && ctype_digit($asked) ? (int) $asked : 0;
        $narrowed = isset($names[$asked]) ? $asked : null;

        if ($narrowed === null || !Workspaces::several($names)) {
            return null;
        }

        $queryLeft = $request->query();
        unset($queryLeft['workspace']);

        foreach ($drop as $key) {
            unset($queryLeft[$key]);
        }

        // ⚠️ ONLY ON THE PAGE THAT REMEMBERS — `workspace-lens.blade.php`'s own
        // guard, ported verbatim. My tasks is the one screen where a bare URL
        // means "remind me what I had" rather than "show me everything", so
        // clearing the workspace there has to say so explicitly or the
        // middleware fills the mark straight back in.
        $remembers = $request->route() !== null && $request->route()->getName() === 'app.mine';

        if ($remembers && !ViewState::isExplicit($queryLeft)) {
            $queryLeft[ViewState::RESET] = 1;
        }

        return [
            'text' => __('app.workspace_lens_narrowed', ['name' => $names[$narrowed]]),
            'clear' => [
                'label' => __('app.workspace_lens_clear'),
                'href' => '/' . ltrim($request->path(), '/') . '?' . http_build_query($queryLeft + ['workspace' => 'all']),
            ],
        ];
    }
}
