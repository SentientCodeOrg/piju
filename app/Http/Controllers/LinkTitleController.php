<?php

/**
 * Link Title Controller
 *
 * Answering "what is this page called" for an address somebody just pasted.
 *
 * ⚠️ A POST, AND NOT BECAUSE IT WRITES. `PreventRequestForgery` covers a POST
 * and exempts a GET outright (`isReading()`), so a GET that causes the server to
 * do something is a one-click CSRF nothing looks at — and this one causes an
 * outbound request. Every route in the Tasks group follows the same rule.
 *
 * ⚠️ VIEW ACCESS, NOT `,edit`, for the same reason the Markdown preview takes
 * view access: the box this serves is not only the task composer. It is also
 * the comment editor, which somebody with view-and-comment rights uses all day,
 * and refusing them a link title would refuse them the feature entirely.
 *
 * ⚠️ IT READS NOTHING OF THIS INSTANCE. No task, no space, no id — the request
 * carries an address and the answer is a string. There is nothing here to scope
 * to a space, which is why it takes none.
 *
 * The one thing it does do is make this instance talk to a stranger, so the two
 * bounds that matter are the guard
 * ({@see \App\Services\Links\OutboundUrlGuard}, which decides what may be
 * fetched at all) and the rate limit below (which decides how often).
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Requests\LinkTitleRequest;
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
     * POST /tasks/links/title
     *
     * ⚠️ A REFUSAL IS A 200 WITH `success: false`, not an error status. Pasting
     * an intranet address, a PDF, or a host that is down is an ordinary thing
     * to do and the browser's response to all three is the same: leave the
     * paste exactly as it was typed. A 4xx would put a failure in the console
     * of every page where somebody pasted a link to a file, which is most of
     * them. The rate limit IS a 429, because that one the caller should slow
     * down for.
     *
     * @param LinkTitleRequest $request
     * @param LinkTitleResolver $resolver
     * @return JsonResponse
     */
    public function resolve(LinkTitleRequest $request, LinkTitleResolver $resolver): JsonResponse
    {
        // ⚠️ WHETHER THE FEATURE IS ON IS THE RESOLVER'S QUESTION, and it is
        // asked there — `resolve()` opens by throwing LinkRefused::DISABLED,
        // which the catch below turns into the same answer this used to build
        // by hand. Two copies of one condition is one copy to forget the day it
        // grows a second clause.
        if (!$this->withinRateLimit()) {
            return response()->json([
                'success' => false,
                'reason' => 'rate_limit',
            ], 429);
        }

        try {
            $found = $resolver->resolve((string) $request->validated('url'));
        } catch (LinkRefused $refused) {
            return $this->refused($refused->reason);
        }

        return response()->json([
            'success' => true,
            'url' => $found['url'],
            'title' => $found['title'],
            'host' => $found['host'],
        ]);
    }

    /**
     * Whether this admin may make another outbound request this minute.
     *
     * ⚠️ PER ADMIN, and the number is a sanity bound rather than a product
     * rule: nobody pastes thirty links a minute by hand. What it stops is a
     * page left open with a script in it, and the far end noticing that this
     * instance can be made to knock on doors.
     *
     * @return bool
     */
    private function withinRateLimit(): bool
    {
        // The route is inside the `auth` group, so there is always an id.
        $key = 'tasks-link-title:' . (int) Auth::id();
        $perMinute = max(1, (int) config('tasks.link_titles.per_minute', 30));

        if (RateLimiter::tooManyAttempts($key, $perMinute)) {
            return false;
        }

        RateLimiter::hit($key, 60);

        return true;
    }

    /**
     * @param string $reason One of the LinkRefused constants.
     * @return JsonResponse
     */
    private function refused(string $reason): JsonResponse
    {
        return response()->json([
            'success' => false,
            'reason' => $reason,
        ]);
    }
}
