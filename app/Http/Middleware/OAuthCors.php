<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * CORS for browser-based MCP clients, on the four OAuth paths and nowhere else.
 *
 * ⚠️ PREPENDED TO THE GLOBAL STACK, BECAUSE THE FRAMEWORK'S `HandleCors` ANSWERS
 * EVERY `api/*` PREFLIGHT ITSELF against `config/cors.php`'s Tauri-only origins
 * — so a middleware behind it never sees the OPTIONS.
 *
 * ⚠️ `*` AND NEVER CREDENTIALS. Nothing on these paths reads a cookie.
 */
final class OAuthCors
{
    public function handle(Request $request, Closure $next): Response
    {
        if (!$request->is('.well-known/oauth-*', 'api/oauth/*')) {
            return $next($request);
        }

        $response = $request->isMethod('OPTIONS')
            ? response('{}', 200, ['Content-Type' => 'application/json'])
                ->withHeaders([
                    'Access-Control-Allow-Methods' => 'GET, POST, OPTIONS',
                    'Access-Control-Allow-Headers' => 'Content-Type, Authorization, MCP-Protocol-Version',
                    'Access-Control-Max-Age' => '600',
                ])
            : $next($request);

        $response->headers->set('Access-Control-Allow-Origin', '*');

        return $response;
    }
}
