<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Laravel\Sanctum\PersonalAccessToken;
use Symfony\Component\HttpFoundation\Response;

/**
 * Stamps the calling app and its build on the device token it signed with.
 *
 * The desktop and phone transports send `X-Piju-Client: <app>/<version>`,
 * the phone adding the running OTA update's id after a space. Read AFTER the
 * request, so `auth:sanctum` has resolved the token whichever order the stack
 * sorts into; written only when something changed, so a sync poll costs no
 * write beyond the `last_used_at` Sanctum already makes.
 *
 * ⚠️ A HEADER THAT DOES NOT MATCH IS IGNORED, NOT STORED. It is caller-supplied
 * text shown on a superadmin screen; only the three app words and a short
 * version pass.
 */
class RecordAppClient
{
    public const HEADER = 'X-Piju-Client';

    public const PATTERN = '~^(desktop|ios|android)/([0-9A-Za-z.+-]{1,32})(?: ([0-9a-fA-F-]{36}))?$~';

    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        $header = $request->header(self::HEADER);
        if (!is_string($header) || !preg_match(self::PATTERN, $header, $m)) {
            return $response;
        }

        $token = $request->user()?->currentAccessToken();
        if (!$token instanceof PersonalAccessToken) {
            return $response;
        }

        $token->forceFill([
            'client_app' => $m[1],
            'client_version' => $m[2],
            'client_update' => isset($m[3]) ? strtolower($m[3]) : null,
        ]);

        if ($token->isDirty()) {
            $token->save();
        }

        return $response;
    }
}
