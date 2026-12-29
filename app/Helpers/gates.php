<?php

/**
 * The five gate globals the Blade layer calls.
 *
 * ⚠️ THEY WERE MISSING, AND MISSING MEANT `false` RATHER THAN AN ERROR. Every
 * call site is written `function_exists('canEditApp') && canEditApp(...)`
 * — a guard that exists so a partial can render outside the host application —
 * so their absence was not a fatal but a silent, permanent no. The quick-add
 * button never drew. The personal space vanished from the sidebar, the mobile
 * bar and the settings modal. Nothing errored, nothing logged, and no test
 * failed, because the tests assert what a page renders and the page rendered
 * consistently without them.
 *
 * A branch that never fires, where not-firing is a legitimate designed answer:
 * see dev-docs/proposals/2026-09-01-pijuapp-defects-nothing-observes.md, kind C.
 *
 * ⚠️ PRESENTATION, NEVER THE CONTROL. Each of these decides whether an
 * affordance is OFFERED. The route behind it keeps its own middleware, and
 * {@see \App\Services\TaskAccessService} decides per space regardless of what
 * a menu drew. A wrong answer here hides or reveals a link; it does not grant
 * anything.
 */

use App\Services\Ai\AiSettings;
use App\Services\TaskAccessService;
use App\Support\Tenancy\TenantRole;
use Illuminate\Support\Facades\Auth;

if (!function_exists('isSuperadminUser')) {
    /**
     * Whether the caller is platform staff.
     *
     * ⚠️ NOT THE TENANT ROLE, and the distinction is the whole point: a tenant
     * admin runs one workspace's settings and is a free seat, so treating
     * that role as this one would make free admin accounts worth farming. This
     * is `users.is_superadmin`, exactly what
     * {@see \App\Http\Middleware\EnsureSuperadmin} reads — so the nav entry and
     * the gate on its destination cannot disagree, which is the only way a
     * presentation helper like this earns its keep.
     *
     * @return bool
     */
    function isSuperadminUser(): bool
    {
        return (bool) (Auth::user()->is_superadmin ?? false);
    }
}

if (!function_exists('isTenantAdmin')) {
    /**
     * Whether the caller runs the workspace the request arrived in.
     *
     * ⚠️ A GLOBAL BECAUSE THE NAVIGATION FILTER CANNOT RESOLVE A SERVICE.
     * {@see \App\Services\ModuleNavigation} is pure PHP with no container — the
     * reason `isSuperadminUser()` above is a global too — so the gate reaches
     * it as a callable, and every caller wraps it in the same
     * `function_exists(...)` guard the other three carry.
     *
     * ⚠️ THE SAME FACT ITS ROUTE'S MIDDLEWARE READS, AT THE SAME MOMENT.
     * {@see \App\Http\Middleware\EnsureTenantAdmin} asks
     * {@see \App\Support\Tenancy\TenantRole::isAdminOfSession()} — the
     * workspace the request arrived in — and so does this, so the link and
     * the gate on its destination cannot disagree. It used to ask
     * `TenantRole::isAdmin()`, which follows `TenantContext::actIn()`: drawn
     * on a board in workspace B it answered for B while the link it gated
     * landed in the session's A, which is the 403 it exists to prevent.
     *
     * @return bool
     */
    function isTenantAdmin(): bool
    {
        return TenantRole::isAdminOfSession();
    }
}

if (!function_exists('canEditApp')) {
    /**
     * Whether the caller may write in this application.
     *
     * ⚠️ IT TOOK A MODULE KEY UNTIL NOW, AND THERE WAS ONLY EVER ONE VALID
     * VALUE. Upstream this asked about one of twenty modules an instance might
     * or might not have bought, so every call site named `module_tasks` and
     * this function's first act was to refuse every other name. An argument
     * with one legal value is not a question — it is somewhere to make a typo
     * that answers a permanent, silent no.
     *
     * ⚠️ SILENT IS THE WORD THAT MATTERS. Every call site is written
     * `function_exists('canEditApp') && canEditApp()`, a guard that lets a
     * partial render outside a host application — so a wrong answer here is
     * not an error, it is a button that never draws. That is what
     * AppGateHelpersTest's first assertion is for.
     *
     * @return bool
     */
    function canEditApp(): bool
    {
        $id = (int) (Auth::id() ?? 0);

        return $id > 0 && app(TaskAccessService::class)->canEditApp($id);
    }
}

if (!function_exists('aiAssistOffered')) {
    /**
     * Whether this workspace has AI assist set up and switched on.
     *
     * ⚠️ ONE HELPER SO THE BUTTON AND THE WINDOW CANNOT DISAGREE. "Plan with
     * AI" is drawn in a page's masthead and its panel is included from the
     * module LAYOUT, two files apart — a button whose panel was not rendered is
     * a control that does nothing, and a panel with no way in is markup on
     * every page in the product. Both ask this.
     *
     * ⚠️ `isUsable()`, WHICH IS THE 403 AND NOT THE CAP. Being at the monthly
     * cap is a 429 the reader should MEET rather than be quietly denied the
     * button for — the same order {@see \App\Contracts\HostAi} states at
     * length, and the reason `TaskAiController` asks `configured()` before its
     * free refusals.
     *
     * ⚠️ IT FAILS CLOSED. `Settings` reads through a per-request cache, so this
     * costs one query per page at most; anything that throws on the way answers
     * no, which draws no button — the rule the app-sidebar's edit-only rail
     * items already follow.
     *
     * @return bool
     */
    function aiAssistOffered(): bool
    {
        try {
            return AiSettings::forModule('tasks')->isUsable();
        } catch (Throwable $e) {
            return false;
        }
    }
}

if (!function_exists('canViewApp')) {
    /**
     * Whether the caller may see this application at all.
     *
     * Took a module key until now, and refused every name but one — see the
     * note on canEditApp().
     *
     * @return bool
     */
    function canViewApp(): bool
    {
        $id = (int) (Auth::id() ?? 0);

        return $id > 0 && app(TaskAccessService::class)->canViewApp($id);
    }
}
