<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

/**
 * Platform staff only.
 *
 * ⚠️ NOT THE TENANT ROLE, AND THE DISTINCTION IS THE WHOLE POINT. A tenant
 * admin runs one workspace's settings and billing and is a FREE SEAT — they
 * are billed only once they join a team — so letting that role open anything
 * beyond their own workspace would make free admin accounts worth farming.
 * This gates the handful of routes that belong to whoever operates the product,
 * and `users.is_superadmin` is the flag for exactly that.
 *
 * It confers no access to a SPACE either: {@see \App\Support\Directory::isSuperuser()}
 * returns false unconditionally, so a superadmin sees a board only if somebody
 * granted it to them.
 */
class EnsureSuperadmin
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = Auth::user();

        abort_unless($user !== null && (bool) ($user->is_superadmin ?? false), 403);

        return $next($request);
    }
}
