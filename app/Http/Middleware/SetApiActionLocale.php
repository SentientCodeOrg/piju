<?php

namespace App\Http\Middleware;

use App\Support\Locales;
use App\Support\Tenancy\DefaultWorkspace;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

/**
 * Sets the locale for the eight `/api/v1/tasks/{task}/…` action routes that
 * compose a sentence into their JSON answer — a duplicate's `copy_of` title,
 * a follow-up's title and body, `personal_space`, and an error message.
 *
 * ⚠️ THE `api` GROUP CARRIES NO `SetUserLocale`, ONLY `SetApiTenantContext`
 * (see `RequireConfirmedEmailForApi::localeFor()`'s own docblock) — so
 * without this every one of those sentences comes back in `APP_LOCALE`
 * regardless of who is asking. `SetUserLocale` itself is not reusable here:
 * it reads a session-kept language switch and a workspace-scoped
 * `Auth::user()` lookup that assume the `web` cookie guard, neither of which
 * a bearer-token request carries.
 *
 * ⚠️ SAME RULE, SAME ORDER AS `RequireConfirmedEmailForApi::localeFor()` —
 * `Locales::forPerson($user->language_preference, DefaultWorkspace::for($id))`
 * — because it answers the same question ("what language for this account,
 * off the request connection") for the same kind of caller. Not factored into
 * a shared helper: that method is `private` on a class about a different
 * concern, and duplicating one line here is smaller than exporting it.
 *
 * ⚠️ `Auth::guard('sanctum')`, NOT `Auth::user()` — `auth:sanctum` runs ahead
 * of this on every one of these routes and calls `Auth::shouldUse('sanctum')`
 * the moment it passes, so the two agree in practice; the explicit guard is
 * what keeps this correct if that route middleware is ever reordered, the
 * same caution `SetApiTenantContext` takes.
 */
class SetApiActionLocale
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = Auth::guard('sanctum')->user();

        if ($user !== null) {
            $userId = (int) $user->getAuthIdentifier();

            app()->setLocale(Locales::forPerson($user->language_preference, DefaultWorkspace::for($userId)));
        }

        return $next($request);
    }
}
