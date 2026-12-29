<?php

/**
 * Link Title Controller (API)
 *
 * The device counterpart of {@see \App\Http\Controllers\LinkTitleController}:
 * answering "what is this page called" for an address a desktop or phone
 * asks about, behind the same {@see \App\Services\Links\OutboundUrlGuard}
 * and the same {@see \App\Services\Links\LinkTitleResolver}. No new fetch
 * code lives here — this is wiring, not a second implementation.
 *
 * ⚠️ IT READS NOTHING OF THIS INSTANCE, same as the web route: no task, no
 * workspace, no id. `auth:sanctum` is the whole of the gate — a bearer token
 * or a session may both ask, and there is nothing to scope further.
 *
 * @package App\Http\Controllers\Api
 */

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\LinkTitleRequest;
use App\Services\Links\LinkRefused;
use App\Services\Links\LinkTitleResolver;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\RateLimiter;

class LinkTitleController extends Controller
{
    /**
     * Resolve one address to the title of the page it points at.
     *
     * POST /api/v1/links/title
     *
     * ⚠️ A REFUSAL BY THE GUARD IS STILL `{title: null, url: null}`, NOT AN
     * ERROR STATUS — a private address, a dead link, a page with no title,
     * are ordinary outcomes of asking about somebody else's URL, not failures
     * of this request. The rate limit is the one exception, answered 429.
     *
     * ⚠️ `url` IS THE ADDRESS THAT ANSWERED, NOT THE ONE ASKED — the web
     * route's own `found['url']`, unchanged through {@see LinkTitleResolver}.
     * A shortlink resolves through redirects to somewhere else, and a caller
     * that held onto the address it pasted rather than the one that answered
     * would attach the wrong link to what it just filed.
     *
     * @param LinkTitleRequest $request
     * @param LinkTitleResolver $resolver
     * @return JsonResponse
     */
    public function resolve(LinkTitleRequest $request, LinkTitleResolver $resolver): JsonResponse
    {
        if (!$this->withinRateLimit()) {
            return response()->json(['title' => null, 'url' => null], 429);
        }

        try {
            $found = $resolver->resolve((string) $request->validated('url'));
        } catch (LinkRefused) {
            return response()->json(['title' => null, 'url' => null]);
        }

        return response()->json(['title' => $found['title'], 'url' => $found['url']]);
    }

    /**
     * Whether this caller may make another outbound request this minute.
     *
     * ⚠️ SAME BOUND, SAME KEY SPACE AS THE WEB ROUTE'S OWN LIMITER — see
     * {@see \App\Http\Controllers\LinkTitleController::withinRateLimit()}.
     * Keyed separately (`api-` prefix) so a busy desktop client and a busy
     * browser tab for the same person do not share one budget.
     *
     * @return bool
     */
    private function withinRateLimit(): bool
    {
        $key = 'api-link-title:' . (int) Auth::id();
        $perMinute = max(1, (int) config('tasks.link_titles.per_minute', 30));

        if (RateLimiter::tooManyAttempts($key, $perMinute)) {
            return false;
        }

        RateLimiter::hit($key, 60);

        return true;
    }
}
