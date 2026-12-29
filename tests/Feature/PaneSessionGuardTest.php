<?php

namespace Tests\Feature;

use App\Http\Middleware\DenyPaneSession;
use Illuminate\Support\Facades\Route;
use Tests\TestCase;

class PaneSessionGuardTest extends TestCase
{
    public function test_every_sensitive_administration_route_carries_deny_pane_session_middleware(): void
    {
        $unprotected = [];

        foreach (Route::getRoutes() as $route) {
            $uri = $route->uri();

            $isSensitive = str_starts_with($uri, 'system/')
                || $uri === 'system'
                || str_starts_with($uri, 'account/security')
                || (str_starts_with($uri, 'account/') && str_contains($uri, 'password'))
                || $uri === 'account/delete';

            if (!$isSensitive) {
                continue;
            }

            $middleware = $route->gatherMiddleware();
            $hasDeny = in_array(DenyPaneSession::class, $middleware, true)
                || in_array('deny_pane', $middleware, true);

            if (!$hasDeny) {
                $unprotected[] = implode('|', $route->methods()) . ' ' . $uri;
            }
        }

        $this->assertSame(
            [],
            $unprotected,
            'Sensitive administration route(s) lack DenyPaneSession middleware: ' . implode(', ', $unprotected)
        );
    }
}
