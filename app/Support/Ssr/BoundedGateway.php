<?php

namespace App\Support\Ssr;

use Exception;
use Illuminate\Http\Client\StrayRequestException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Vite;
use Inertia\Ssr\HttpGateway;
use Inertia\Ssr\Response;
use Inertia\Ssr\SsrException;

/**
 * The SSR round trip, with a clock on it.
 *
 * ⚠️ THIS CLASS IS WHAT MAKES "DEGRADED, NEVER BROKEN" TRUE, AND WITHOUT IT
 * THIS PHASE CAN TAKE THE WHOLE SITE DOWN FROM A PAGE THAT IS SUPPOSED TO
 * DEGRADE. A *dead* SSR process costs a millisecond: the connection is refused
 * at once, {@see HttpGateway::dispatch()} catches it and the page
 * client-renders. A *wedged* one — a starved event loop, a render loop, the
 * box swapping — still `accept()`s and then never answers, and the library's
 * call is a bare `Http::post($url, $page)` with Laravel's 30 SECOND default
 * and no config key to change it. Every hit on /login would hold a PHP worker
 * for thirty seconds out of a pool `web.piju.app` shares — one container, one
 * Apache — so the sign-in page would take the application host down with it.
 *
 * ⚠️ ONE SECOND TO CONNECT, TWO IN TOTAL. The process is on 127.0.0.1 inside
 * this container, so a connect that has not happened in a second is not going
 * to; and a render that has not finished in two is worse than no render, since
 * the fall-through paints the same page from the client.
 *
 * ⚠️ IT COPIES THE LIBRARY'S METHOD, WHICH IS THE COST AND IS DELIBERATE.
 * `HttpGateway::dispatch()` builds the URL, decides the hot/production branch,
 * classifies the failure and fires the event around ONE line — the `Http::post`
 * — and offers no seam to change that line alone. So the body below is
 * `vendor/inertiajs/inertia-laravel/src/Ssr/HttpGateway.php`'s
 * (v3.3.3), with the client call and nothing else changed.
 * {@see \Tests\Feature\TheSsrGatewayIsBoundedTest} pins both the binding and
 * the two timeouts, so a package bump that rewrites the original is a red test
 * pointing at this file rather than a silent divergence.
 *
 * ⚠️ AND `isHealthy()` IS BOUNDED FOR A SHARPER REASON THAN `dispatch()`.
 * `App\Services\System\SsrHealth` calls it from /system/jobs — the page a
 * superadmin opens *because* something is wedged. Unbounded, the one screen
 * that could report the fault would hang for thirty seconds first.
 *
 * @package App\Support\Ssr
 */
class BoundedGateway extends HttpGateway
{
    /** Seconds to establish the connection. */
    public const CONNECT_TIMEOUT = 1;

    /** Seconds for the whole round trip, connection included. */
    public const TOTAL_TIMEOUT = 2;

    /**
     * Dispatch the Inertia page to the SSR engine over a bounded HTTP call.
     *
     * @param array<string, mixed> $page
     * @param Request|null $request
     * @return Response|null
     */
    public function dispatch(array $page, ?Request $request = null): ?Response
    {
        if (!$this->ssrIsEnabled($request ?? request())) {
            return null;
        }

        $isHot = Vite::isRunningHot();

        // ⚠️ NOT REACHED WHEN `bootstrap/ssr` IS EMPTY, WHICH IS WHY A FAILED
        // SSR BUILD IS SILENT. Nothing below runs, nothing is logged, and the
        // page client-renders. See config/inertia.php's own note on
        // `ensure_bundle_exists` and the deploy hook's aside-and-swap.
        if (!$isHot && $this->shouldEnsureBundleExists() && !$this->bundleExists()) {
            return null;
        }

        $url = $isHot
            ? $this->getHotUrl('/__inertia_ssr')
            : $this->getProductionUrl('/render');

        try {
            // The one changed line. Everything around it is the library's.
            $response = Http::connectTimeout(self::CONNECT_TIMEOUT)
                ->timeout(self::TOTAL_TIMEOUT)
                ->post($url, $page);

            if ($response->failed()) {
                $this->handleSsrFailure($page, $response->json());

                return null;
            }

            if (!$data = $response->json()) {
                return null;
            }

            return new Response(
                implode("\n", $data['head'] ?? []),
                $data['body'] ?? ''
            );
        } catch (Exception $e) {
            // ⚠️ A STRAY REQUEST OR A CONFIGURED THROW IS RE-THROWN, NOT
            // SWALLOWED. `Http::preventStrayRequests()` in a test and
            // `inertia.ssr.throw_on_error` in an E2E run both exist to be
            // loud, and catching them here would be this class quietly
            // undoing them.
            if ($e instanceof StrayRequestException || $e instanceof SsrException) {
                throw $e;
            }

            $this->handleSsrFailure($page, [
                'error' => $e->getMessage(),
                'type' => 'connection',
            ]);

            return null;
        }
    }

    /**
     * Is something answering /health on the SSR port?
     *
     * @return bool
     */
    public function isHealthy(): bool
    {
        try {
            return Http::connectTimeout(self::CONNECT_TIMEOUT)
                ->timeout(self::TOTAL_TIMEOUT)
                ->get($this->getProductionUrl('/health'))
                ->successful();
        } catch (Exception $e) {
            if ($e instanceof StrayRequestException) {
                throw $e;
            }

            return false;
        }
    }
}
