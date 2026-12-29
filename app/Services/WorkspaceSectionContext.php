<?php

namespace App\Services;

use App\Support\Tenancy\Plans;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantRole;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Which workspace the Collaboration section is about — asked by everything
 * that draws that section, from one place, so the answers cannot disagree.
 *
 * ⚠️ THE SECTION'S SUBJECT IS NOT THE SESSION'S WORKSPACE, which is the whole
 * reason this exists. Every read in `/workspace/*` carries `?workspace=`, and
 * four different things have to append it to the same links: the strip
 * (`app/workspace/nav.blade.php`), the section's sidebar
 * (`components/section-sidebar.blade.php`), the picker inside both
 * (`app/workspace/picker.blade.php`) and — since the section began crossing to
 * React — {@see \App\Services\Chrome::section()}. Each had, or would have had,
 * its own copy of the rule.
 *
 * ⚠️ AND IT ASKS {@see TenantContext::applied()}, NEVER {@see TenantContext::active()}.
 * This is the trap the class is shaped around. `Chrome::props()` is built by
 * `HandleInertiaRequests::share()`'s closure, which resolves AFTER the
 * controller — and `AiSettingsController::show()` and
 * `ReminderSettingsController::show()` both call `TenantContext::actIn($chosen)`
 * before they return. Asked `active()` at that point, this would decide the
 * chosen workspace IS the session's, compute `query` as `''`, and draw every
 * sidebar row and every strip tab without `?workspace=` — one click in the
 * column jumping back to the session's workspace while the picker still named
 * the other. That is precisely the bug
 * `SectionLayoutTest::test_the_sidebar_and_the_strip_keep_the_chosen_workspace_on_every_neighbour`
 * was written to pin, and on the Inertia host the Blade fix — "read everything
 * before `actIn()`" — cannot reach, because the chrome is resolved for us.
 * `applied()` is "the workspace the request ARRIVED acting in, unmoved by any
 * `actIn()` since": it makes this correct whenever it runs.
 *
 * ⚠️ AND IT DOES NOT CALL `workspacesOf()`. That method carries a plan and a
 * usage pair per row, which costs two `PlanUsage` aggregates — for a picker
 * that draws a name. The section's sidebar and its strip both draw one, on
 * every page of the section, so the aggregate would be paid twice per request
 * for nothing.
 *
 * ⚠️ ANSWERED ONCE PER REQUEST, on the request itself rather than in a static.
 * Three call sites ask on a Blade page — the sidebar, the sidebar's picker and
 * the strip's picker — and a static memo would carry one test's tenant context
 * into the next test in the same process.
 */
final class WorkspaceSectionContext
{
    /** Where the answer for this request is kept. */
    private const MEMO = 'piju.workspace_section_context';

    /**
     * The one page in the section that is about a workspace which does not
     * exist yet, and the only path on which id 0 means anything.
     */
    public const PROVISIONAL_PATH = '/workspace/new';

    /**
     * @param Request $request
     * @return array{chosen: int, provisional: bool, personal: bool, plan: string, query: string, options: list<array{id: int, name: string, admin: bool, active: bool}>}
     */
    public static function forRequest(Request $request): array
    {
        $memo = $request->attributes->get(self::MEMO);

        if (is_array($memo)) {
            /** @var array{chosen: int, provisional: bool, personal: bool, plan: string, query: string, options: list<array{id: int, name: string, admin: bool, active: bool}>} $memo */
            return $memo;
        }

        $answer = self::resolve($request);
        $request->attributes->set(self::MEMO, $answer);

        return $answer;
    }

    /**
     * `?workspace=N` when the page is about a workspace other than the one the
     * request arrived in, and nothing when it is that one — the rule every tab,
     * every sidebar row and every write URL in the section applies.
     *
     * ⚠️ ID 0 NEVER TRAVELS. It is the workspace being made, and
     * `chosenWorkspace()` checks the asked-for id against `app.tenant_ids`:
     * a link carrying `?workspace=0` does not fail, it quietly answers about a
     * different company.
     *
     * @param int $chosen
     * @return string
     */
    public static function queryFor(int $chosen): string
    {
        return ($chosen !== 0 && $chosen !== TenantContext::applied())
            ? '?workspace=' . $chosen
            : '';
    }

    /**
     * @param Request $request
     * @return array{chosen: int, provisional: bool, personal: bool, plan: string, query: string, options: list<array{id: int, name: string, admin: bool, active: bool}>}
     */
    private static function resolve(Request $request): array
    {
        $context = TenantContext::current();
        $applied = TenantContext::applied();
        $provisional = self::pathOf($request) === self::PROVISIONAL_PATH;

        $asked = $request->query('workspace');
        $asked = is_string($asked) && ctype_digit($asked) ? (int) $asked : 0;

        // ⚠️ AN ID OUTSIDE THE LIST IS NOT AN ERROR. It is a link somebody kept
        // after leaving a workspace, or after being suspended from one, and
        // answering it with their own is both correct and the only thing they
        // could act on. `app.tenant_ids` is written once per request out of
        // `tenant_users`, so the most a link can name is a membership.
        $chosen = $provisional
            ? 0
            : (in_array($asked, $context['ids'], true) ? $asked : $applied);

        $options = self::options($context['ids'], $applied);

        if ($provisional) {
            // ⚠️ APPENDED RATHER THAN SORTED IN. The list is ordered by name,
            // and a provisional row named "Unnamed workspace" would land in the
            // middle of it — where it reads as one of the reader's own. Last is
            // where the thing being made belongs.
            $options[] = [
                'id' => 0,
                'name' => (string) __('app.workspace_unnamed'),
                'admin' => true,
                'active' => false,
            ];
        }

        $row = $chosen === 0 ? null : DB::table('tenants')->where('id', $chosen)->first(['plan', 'personal_for_user_id']);

        return [
            'chosen' => $chosen,
            'provisional' => $provisional,
            'personal' => $row !== null && $row->personal_for_user_id !== null,
            'plan' => (string) ($row->plan ?? Plans::INDIVIDUAL),
            'query' => self::queryFor($chosen),
            'options' => $options,
        ];
    }

    /**
     * Every workspace this reader belongs to, by name — the picker's rows and
     * nothing more.
     *
     * @param array<int, int> $ids
     * @param int $applied
     * @return list<array{id: int, name: string, admin: bool, active: bool}>
     */
    private static function options(array $ids, int $applied): array
    {
        if ($ids === []) {
            return [];
        }

        // ⚠️ ASKED THROUGH TenantRole rather than with a `pluck` of our own —
        // it memoises per (tenant, user) and it casts both sides of the lookup.
        // Postgres hands `bigint` back as a STRING through PDO, so a map keyed
        // on it can miss every integer lookup and report the whole list as
        // members: a picker that names every workspace "— you are a member".
        $adminOf = TenantRole::adminTenantIds();

        return DB::table('tenants')
            ->whereIn('id', $ids)
            ->orderBy('name')
            ->orderBy('id')
            ->get(['id', 'name'])
            ->map(static fn (object $row): array => [
                'id' => (int) $row->id,
                'name' => (string) $row->name,
                'admin' => in_array((int) $row->id, $adminOf, true),
                'active' => (int) $row->id === $applied,
            ])
            ->values()
            ->all();
    }

    /**
     * The request's path, normalised the way {@see \App\Services\Chrome::isReact()}
     * normalises one: a trailing slash must not be the single thing that turns
     * the create page into an ordinary one.
     *
     * @param Request $request
     * @return string
     */
    private static function pathOf(Request $request): string
    {
        $path = rtrim((string) $request->getPathInfo(), '/');

        return $path === '' ? '/' : $path;
    }
}
