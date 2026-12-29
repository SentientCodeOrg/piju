<?php

/**
 * Public Calendar Feed Controller
 *
 * The one Tasks endpoint with no session, because the caller is a calendar
 * client and calendar clients cannot log in. The token in the path is the whole
 * credential — see the migration for why it is stored in clear and why a row is
 * revoked rather than a password rotated.
 *
 * ⚠️ NOTHING HERE DECIDES ACCESS AND NOTHING HERE WRITES TASK DATA.
 * {@see TaskCalendarFeedService::resolve()} re-asks the module gate for the
 * admin the token names, and every row it reads goes through
 * `Task::visibleTo()`. This controller turns the answer into bytes.
 *
 * ⚠️ GET ONLY, AND IT IS THE ONE SHAPE THAT IS SAFE HERE. This path is
 * credentialed by the token in its URL and the CSRF check exempts a GET, so a
 * state-changing route reachable with that URL alone would be actionable by
 * anybody holding it; the single write this path makes is
 * `last_used_at`, which is a fact about the fetch itself and cannot be aimed at
 * anything.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Services\TaskCalendarFeedService;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Throwable;

class PublicCalendarFeedController extends Controller
{
    /**
     * GET /tasks/feed/{token}.ics
     *
     * @param Request $request
     * @param string $token
     * @param TaskCalendarFeedService $feeds
     * @return Response
     */
    public function show(Request $request, string $token, TaskCalendarFeedService $feeds): Response
    {
        $feed = $feeds->resolve($token);

        // ⚠️ ONE ANSWER FOR EVERY REFUSAL: no such token, a revoked one, an
        // admin who has lost the module, a space they were removed from. A
        // distinct status for any of them tells whoever holds a dead address
        // WHY it died, which is the one thing they should not learn from here.
        if ($feed === null) {
            return new Response('Not found', 404, ['Content-Type' => 'text/plain; charset=utf-8']);
        }

        $base = rtrim(getFullUrl('/'), '/');
        $host = (string) (parse_url($base, PHP_URL_HOST) ?: 'app.invalid');

        // ⚠️ THE VALIDATOR IS COMPUTED BEFORE ANYTHING IS RENDERED, and that is
        // the point of it. A calendar client polls hourly, per subscriber, for
        // ever, and the common answer is "nothing has changed" — an ETag hashed
        // from the finished document would mean paying for the whole query and
        // the whole render to say so. This is one aggregate.
        try {
            $etag = '"' . $feeds->version($feed) . '"';
        } catch (Throwable $e) {
            error_log('tasks feed: version failed: ' . $e->getMessage());

            return new Response('Temporarily unavailable', 500, [
                'Content-Type' => 'text/plain; charset=utf-8',
            ]);
        }

        $headers = self::headers($etag);

        // Recorded before the early return: on a 304 the subscriber DID fetch,
        // and only the bytes were spared. The write itself is throttled inside
        // the service.
        $feeds->markUsed($feed);

        if (self::matchesEtag($request->headers->get('If-None-Match'), $etag)) {
            // ⚠️ NO ENTITY HEADERS ON A 304 (RFC 9110 §15.4.5): a Content-Type
            // or Content-Disposition here describes a body that is not being
            // sent, and some intermediaries cache the pair.
            return new Response('', 304, [
                'Cache-Control' => $headers['Cache-Control'],
                'ETag' => $etag,
                'X-Robots-Tag' => $headers['X-Robots-Tag'],
            ]);
        }

        try {
            $ics = $feeds->render($feed, $host, $base);
        } catch (Throwable $e) {
            // ⚠️ A 500 IS THE RIGHT ANSWER AND A 404 WOULD NOT BE. Several
            // clients unsubscribe a calendar that 404s; a transient database
            // failure must not silently detach every subscriber from a feed
            // that will be fine in a minute.
            error_log('tasks feed: render failed: ' . $e->getMessage());

            return new Response('Temporarily unavailable', 500, [
                'Content-Type' => 'text/plain; charset=utf-8',
            ]);
        }

        return new Response($ics, 200, $headers);
    }

    /**
     * The headers a served calendar carries.
     *
     * @param string $etag The quoted validator.
     * @return array<string, string>
     */
    private static function headers(string $etag): array
    {
        return [
            'Content-Type' => 'text/calendar; charset=utf-8',
            // `inline`, not `attachment`: this is a subscription, and an
            // attachment disposition makes a browser DOWNLOAD the address
            // somebody pasted in to check it rather than show it.
            'Content-Disposition' => 'inline; filename="app.ics"',
            'Cache-Control' => 'private, max-age=300',
            'ETag' => $etag,
            // The URL is a bearer credential. It should never be in an index,
            // and a crawler that finds one in a shared document must not
            // publish the contents of somebody's week.
            'X-Robots-Tag' => 'noindex, nofollow, noarchive',
        ];
    }

    /**
     * Whether an If-None-Match header names this ETag.
     *
     * ⚠️ A LIST, AND `W/` IS PART OF IT. The header may carry several tags and
     * several clients (and every reverse proxy in front of one) weaken a tag on
     * the way back — a strict string comparison against the raw header misses
     * both, and quietly turns every conditional request into a full document.
     *
     * @param string|null $header
     * @param string $etag The quoted, strong tag.
     * @return bool
     */
    private static function matchesEtag(?string $header, string $etag): bool
    {
        if ($header === null || $header === '') {
            return false;
        }

        foreach (explode(',', $header) as $candidate) {
            $candidate = trim($candidate);

            if ($candidate === '*') {
                return true;
            }

            if (str_starts_with($candidate, 'W/')) {
                $candidate = substr($candidate, 2);
            }

            if ($candidate === $etag) {
                return true;
            }
        }

        return false;
    }
}
