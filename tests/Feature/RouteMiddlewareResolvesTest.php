<?php

namespace Tests\Feature;

use Illuminate\Routing\Router;
use Tests\TestCase;

/**
 * Every middleware a route names can actually be resolved.
 *
 * ⚠️ AN UNREGISTERED ALIAS IS NOT IGNORED, AND IT DOES NOT FAIL AT BOOT. Laravel
 * resolves a middleware string when the route is MATCHED: an alias nothing
 * registered falls through to being treated as a class name, and the request
 * dies with `Target class [idempotent] does not exist.` So the cost lands on
 * whoever hits that one route, in production, and `route:list` shows it as
 * perfectly healthy in the meantime.
 *
 * ⚠️ WHICH IS EXACTLY WHAT THE PORT SHIPPED. `routes/app.php` puts
 * `idempotent` on /complete and /reopen — the two writes on the offline
 * outbox's allowlist — and the move brought the routes and
 * {@see \App\Http\Middleware\IdempotentWrite} across while leaving the alias
 * behind in Sentient OS's bootstrap. No test caught it because no test POSTs to
 * those two routes over HTTP; they are all driven through the service.
 *
 * This asks the router instead of asking a request, so it covers every route
 * rather than the ones a fixture happens to exercise.
 */
class RouteMiddlewareResolvesTest extends TestCase
{
    public function test_every_middleware_named_by_a_route_resolves(): void
    {
        /** @var Router $router */
        $router = app('router');

        $aliases = $router->getMiddleware();
        $groups = $router->getMiddlewareGroups();

        $unresolved = [];
        $checked = 0;

        foreach ($router->getRoutes() as $route) {
            foreach ($route->gatherMiddleware() as $middleware) {
                // A closure is already the thing itself.
                if (!is_string($middleware)) {
                    continue;
                }

                // `permission:tasks.edit` — the parameters are the middleware's
                // business, the name in front of the colon is ours.
                $name = explode(':', $middleware, 2)[0];
                $checked++;

                if (isset($aliases[$name]) || isset($groups[$name]) || class_exists($name)) {
                    continue;
                }

                $unresolved[$route->uri() . ' [' . implode(',', $route->methods()) . ']'] = $name;
            }
        }

        $this->assertGreaterThan(0, $checked, 'no middleware was examined — the guard would pass vacuously');

        $this->assertSame(
            [],
            $unresolved,
            "These routes name a middleware that is neither a registered alias, a group, nor a class.\n"
            . "Each one throws the moment somebody reaches it:\n  "
            . implode("\n  ", array_map(
                static fn ($name, $route) => $route . ' → ' . $name,
                $unresolved,
                array_keys($unresolved)
            ))
        );
    }
}
