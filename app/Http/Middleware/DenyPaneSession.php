<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class DenyPaneSession
{
    public function handle(Request $request, Closure $next): Response
    {
        if ($request->hasSession() && $request->session()->get('pane_session', false)) {
            abort(403, 'This surface is not available in the desktop pane.');
        }

        return $next($request);
    }
}
