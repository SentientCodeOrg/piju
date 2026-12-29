<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

class EnsurePaneTokenValid
{
    public function handle(Request $request, Closure $next): Response
    {
        if ($request->hasSession() && $request->session()->has('pane_device_token_id')) {
            $tokenId = (int) $request->session()->get('pane_device_token_id');
            $valid = DB::table('personal_access_tokens')->where('id', $tokenId)->exists();

            if (!$valid) {
                $request->session()->invalidate();
                abort(403, 'The device token for this pane session has been revoked.');
            }
        }

        return $next($request);
    }
}
