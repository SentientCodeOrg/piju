<?php

namespace App\Listeners;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Inertia\Ssr\SsrRenderFailed;

/**
 * Say something when the server render stops working.
 *
 * ⚠️ NOTHING ELSE WOULD. `HttpGateway::handleSsrFailure()` fires
 * {@see SsrRenderFailed} and returns null; `inertia.ssr.throw_on_error` is
 * false; the root view then prints the ordinary script-and-div pair and the
 * page client-renders. `docker-compose.prod.yml` has no healthcheck on
 * `piju-app` and Traefik routes it by `Host()` alone, so a dead or wedged Node
 * process inside a healthy container is invisible to Docker, to Traefik and to
 * `/up`. Without this listener the entire failure is one blank frame on eight
 * pages, for as long as nobody happens to look.
 *
 * ⚠️ IT MUST NOT LOG THE PAGE, AND THE EVENT CARRIES IT. `$event->page` is
 * every resolved prop of the request that failed — on these screens that is an
 * email address, a workspace name somebody else typed, a `status` sentence and
 * whatever a later batch adds. Six fields cross into the log and no seventh:
 * the type, the message, the browser API the runtime named, the source
 * location, and the component and url, both read through the event's own
 * accessors rather than by indexing `page` here.
 *
 * ⚠️ RATE-LIMITED TO ONE LINE A MINUTE, BECAUSE THE FAILURE IS PER REQUEST. A
 * wedged process fails every hit on the sign-in host; unbounded, the first
 * thing an SSR outage would break is the log it is reported in. `Cache::add()`
 * is the atomic form — it writes only when the key is absent and answers
 * whether it did — so two workers failing in the same second produce one line
 * rather than two. The consequence is deliberate: the log says a fault is
 * happening, never how often. {@see \App\Services\System\SsrHealth} on
 * /system/jobs is what answers "is it still happening now".
 *
 * ⚠️ REGISTERED BY DISCOVERY, LIKE {@see RecordLastSignIn} BESIDE IT. Laravel
 * scans `app/Listeners` for a typed `handle()`; there is no provider line to
 * add and none to forget.
 *
 * @package App\Listeners
 */
final class LogSsrFailure
{
    /** The cache key that holds the minute down. */
    public const RATE_KEY = 'ssr.failed.logged';

    /** Seconds between two log lines about the same outage. */
    public const RATE_SECONDS = 60;

    /**
     * @param SsrRenderFailed $event
     * @return void
     */
    public function handle(SsrRenderFailed $event): void
    {
        if (!Cache::add(self::RATE_KEY, true, self::RATE_SECONDS)) {
            return;
        }

        Log::error('The SSR process did not render a page', [
            'type' => $event->type->value,
            'error' => $event->error,
            'browserApi' => $event->browserApi,
            'sourceLocation' => $event->sourceLocation,
            'component' => $event->component(),
            'url' => $event->url(),
        ]);
    }
}
