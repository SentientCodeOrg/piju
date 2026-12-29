<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Gives an empty-bodied response its status text as a body.
 *
 * ⚠️ PRODUCTION'S TRAEFIK BUFFERING MIDDLEWARE CANNOT READ A RESPONSE WITH NO
 * BODY and answers its own plain-text 500 instead (the same trap
 * `HandleInertiaRequests` works around for a location 409). The MCP transport
 * answers every notification with a bare 202 and GET/DELETE with a bare 405, so
 * without this a client's `notifications/initialized` — sent right after the
 * handshake — reads as a server error and the connection fails.
 */
final class NoEmptyBody
{
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        if ($response->getContent() === '') {
            $response->setContent(Response::$statusTexts[$response->getStatusCode()] ?? 'OK');
        }

        return $response;
    }
}
