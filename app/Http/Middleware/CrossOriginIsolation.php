<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Gives authenticated application documents the isolation SQLite's OPFS VFS
 * needs for its SharedArrayBuffer coordination.
 *
 * This is deliberately route-scoped instead of global: published spaces and
 * notes may render reader-supplied cross-origin images, which COEP would block
 * unless every remote origin opted into CORP/CORS.
 */
class CrossOriginIsolation
{
    /** @param Closure(Request): Response $next */
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        $response->headers->set('Cross-Origin-Opener-Policy', 'same-origin');
        $response->headers->set('Cross-Origin-Embedder-Policy', 'require-corp');

        return $response;
    }
}
