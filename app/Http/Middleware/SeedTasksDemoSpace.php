<?php

namespace App\Http\Middleware;

use App\Services\TaskDemoSpaceService;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Throwable;

/**
 * Gives an admin their demo board the first time they open the product.
 *
 * ⚠️ HERE RATHER THAN AT THE PERMISSION SCREEN. Seeding when `module_tasks` is
 * granted would miss every superadmin — they never hold a grant — and would put
 * a write into a controller that knows nothing about this product. Seeding on
 * arrival covers everybody who actually turns up, and nobody who does not:
 * an admin who never opens Tasks never gets a board.
 *
 * ⚠️ IT WRITES ON A GET, which this product otherwise forbids. The same argument
 * as the personal space (`/tasks/mine`): what a crafted link can make somebody
 * do is own one private board of their own, once, idempotently — and the
 * alternative is that the product's first screen is empty for everybody.
 *
 * ⚠️ PAGES ONLY. The drawer, the autocompletes and every poll on these screens
 * are GETs too; running the check on each of them would be a query per XHR to
 * answer a question that cannot have changed since the page loaded.
 *
 * ⚠️ IT NEVER FAILS THE REQUEST. `ensureFor()` swallows its own errors, and
 * this swallows anything left — a demo board is worth nothing at the price of
 * the page the reader asked for.
 *
 * Registered on the Tasks route group AFTER `auth`, so it only ever runs for
 * somebody already signed in.
 *
 * @package App\Http\Middleware
 */
class SeedTasksDemoSpace
{
    /**
     * Handle an incoming request.
     *
     * @param Request $request
     * @param Closure $next
     * @return mixed
     */
    public function handle(Request $request, Closure $next)
    {
        if ($this->shouldSeed($request)) {
            try {
                app(TaskDemoSpaceService::class)->ensureFor((int) Auth::id());
            } catch (Throwable $e) {
                // Deliberately silent: the service logs its own failures, and
                // anything that escapes it is still not this page's problem.
            }
        }

        return $next($request);
    }

    /**
     * Whether this request is somebody arriving at a Tasks page.
     *
     * @param Request $request
     * @return bool
     */
    private function shouldSeed(Request $request): bool
    {
        return Auth::check()
            && $request->isMethod('GET')
            && !$request->expectsJson()
            && !$request->ajax();
    }
}
