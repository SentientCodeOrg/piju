<?php

namespace App\Services\System;

use Inertia\Ssr\BundleDetector;
use Inertia\Ssr\Gateway;
use Inertia\Ssr\HasHealthCheck;

/**
 * Whether the process that paints the sign-in host is still there.
 *
 * ⚠️ THE SAME SHAPE OF FAILURE {@see PushHealth} EXISTS FOR, ON A DIFFERENT
 * PROCESS. Everything else on /system/jobs answers "is the background half
 * running"; nothing on this box answers "is the server render running". A dead
 * or wedged Node process is invisible to Docker (no healthcheck on `piju-app`),
 * to Traefik (which routes by `Host()` alone) and to `/up` — and the pages it
 * serves keep working, because the gateway falls through to client rendering.
 * The whole of the symptom is a blank first frame on eight pages.
 * {@see \App\Listeners\LogSsrFailure} says a fault is happening; this says
 * whether it is happening NOW, which is the question somebody opening this
 * page has.
 *
 * ⚠️ THREE STATES, NOT TWO, AND THE THIRD IS THE ONE THAT MATTERS BETWEEN
 * DEPLOYS. `healthy` is null when nothing was asked — SSR switched off, or no
 * `bootstrap/ssr/*.js` on disk — because in both of those the gateway returns
 * before it dials and "unhealthy" would be a lie about a process nothing is
 * expecting to find. That is exactly the state this instance is in between the
 * commit that adds SSR and the two hand steps that build and start it (see
 * dev-docs/deployment.md), and reading it as a fault would train everybody to
 * ignore the card.
 *
 * ⚠️ AND "NO BUNDLE" ONLY MEANS "NOT ASKED" WHILE `ensure_bundle_exists` IS
 * TRUE. That short-circuit is the gateway's, not this class's: set the key
 * false (`config/inertia.php`) and `Gateway::dispatch()` DIALS on every guest
 * hit with no bundle on disk, paying the connect timeout and firing
 * `SsrRenderFailed` each time — while a card gated on the bundle alone would
 * report "Not asked" and say nothing is even being attempted. Both halves of
 * that sentence would be false, and the card exists precisely to be believed
 * when the failure is otherwise invisible.
 *
 * ⚠️ AND IT MUST NOT DIAL WHEN THERE IS NOTHING TO DIAL. A probe on every load
 * of this page, against a port nothing is listening on, is a wasted round trip
 * on the one screen you open when things are slow — and in the suite, where
 * `phpunit.xml` pins `INERTIA_SSR_ENABLED=false`, it would be a real socket
 * from a test that is supposed to touch nothing.
 *
 * ⚠️ NARROWED THROUGH `instanceof` RATHER THAN TYPE-HINTED, exactly as
 * {@see PushHealth} narrows its sender. The container binds the INTERFACE, and
 * a deployment that binds a gateway with no health check must make this card
 * say "no answer" rather than fail to resolve: a status screen that 500s tells
 * you less than the screen it replaced.
 *
 * @package App\Services\System
 */
final class SsrHealth
{
    /**
     * @return array{enabled: bool, bundle: bool, healthy: bool|null}
     */
    public function rows(): array
    {
        $enabled = (bool) config('inertia.ssr.enabled', true);
        // ⚠️ RESOLVED, NOT `new`ed, WHICH IS HOW `HttpGateway::bundleExists()`
        // asks the same question — and the only way a test can put "there is
        // no bundle" in front of this class. `BundleDetector::detect()` falls
        // back through six paths, one of which is the real
        // bootstrap/ssr/ssr.js, so on a machine that has ever built one there
        // is no configuration that makes it answer null.
        $bundle = app(BundleDetector::class)->detect() !== null;

        // The gateway's own short-circuit, read back rather than assumed:
        // it returns before dialling only when it is the one insisting on a
        // bundle. See the note above.
        $asks = $enabled && ($bundle || ! (bool) config('inertia.ssr.ensure_bundle_exists', true));

        return [
            'enabled' => $enabled,
            'bundle' => $bundle,
            'healthy' => $asks ? $this->answers() : null,
        ];
    }

    /**
     * Does something answer /health on the SSR port?
     *
     * @return bool|null Null when the gateway cannot be asked at all.
     */
    private function answers(): ?bool
    {
        $gateway = app(Gateway::class);

        return $gateway instanceof HasHealthCheck ? $gateway->isHealthy() : null;
    }
}
