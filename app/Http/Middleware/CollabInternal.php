<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * The collaboration server's door (plan dev-docs/2026-10-05-collaborative-editing-build-plan.md §5.2).
 *
 * ⚠️ NEITHER LOOPBACK NOR REMOTE_ADDR IS A GUARD: Apache answers both Node on 127.0.0.1 and
 * everything Traefik forwards. What tells them apart is that Traefik ALWAYS stamps a forwarded
 * header and Node never does — so any request carrying one is refused, before the secret is
 * even looked at, and the shared secret is checked in constant time. Unset means closed (503).
 */
final class CollabInternal
{
    private const FORWARDED = ['X-Forwarded-For', 'X-Forwarded-Host', 'X-Real-Ip', 'Forwarded'];

    public function handle(Request $request, Closure $next): Response
    {
        $secret = (string) config('collab.internal_secret');

        if ($secret === '') {
            abort(503, 'collab is not configured');
        }

        // A leaked ticket key (it is verified by the browser-facing door) must not open this one.
        abort_if(hash_equals($secret, (string) config('collab.ticket_secret')), 503, 'collab secrets must differ');

        foreach (self::FORWARDED as $header) {
            if ($request->headers->has($header)) {
                abort(403);
            }
        }

        if (!hash_equals($secret, (string) $request->header('X-Collab-Secret'))) {
            abort(403);
        }

        return $next($request);
    }
}
