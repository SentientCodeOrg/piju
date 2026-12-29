<?php

namespace App\Services\System;

use App\Contracts\PushSender;
use App\Services\Api\PushDevices;
use App\Support\Push\PlatformPushSender;
use Illuminate\Support\Facades\DB;

/**
 * Whether a notification this product sends can actually reach a phone.
 *
 * ⚠️ THIS IS THE SHARPEST CASE OF THE SHAPE `/system/jobs` EXISTS FOR, and it
 * was the one the page did not draw. With no credentials configured,
 * {@see PlatformPushSender} falls back to {@see \App\Support\Push\LogPushSender},
 * which answers SENT to everything: the job completes, the queue is empty, the
 * scheduler is green, `failed_jobs` is empty, and nobody's phone rings. Every
 * signal this page already had says the background half of the product is
 * healthy, because from the queue's point of view it is.
 *
 * `PlatformPushSender::configured()` was written for this screen — its docblock
 * says so — and nothing called it, so the answer existed and had nowhere to be
 * read. Measured on production 2026-09-05: none of `APNS_PRIVATE_KEY`,
 * `APNS_TOPIC` or `FCM_PROJECT_ID` was set, so every push had been going to the
 * log since the feature shipped.
 *
 * ⚠️ AND THE COUNT OF HANDSETS IS WHAT MAKES IT A FINDING RATHER THAN A FACT.
 * "APNs is not configured" on an instance nobody has paired a phone with is a
 * setting somebody has not reached yet; the same line beside forty registered
 * devices is forty people who believe they are being notified. The page needs
 * both numbers to tell those apart.
 *
 * ⚠️ `push_devices` IS UNPROTECTED, so this counts on the ordinary connection
 * rather than over `pgsql_reporting`. It is Category C in
 * {@see \App\Support\Tenancy\Rls::UNPROTECTED} — a device belongs to a person,
 * who spans workspaces — which is exactly why a superadmin, who is a member of
 * none of them, can see the rows at all.
 *
 * @package App\Services\System
 */
final class PushHealth
{
    public function __construct(private readonly PushSender $sender)
    {
    }

    /**
     * One row per platform, plus the totals the page leads with.
     *
     * @return array{
     *     platforms: array<int, array{platform: string, configured: bool, devices: int}>,
     *     configured: int,
     *     devices: int,
     *     unreachable: int
     * }
     */
    public function rows(): array
    {
        // ⚠️ NARROWED THROUGH `instanceof` RATHER THAN TYPE-HINTED. The
        // container binds the INTERFACE, and a deployment that binds something
        // else — a test double, a future single-platform driver — must make
        // this page say "no answer" rather than fail to resolve. A status
        // screen that 500s tells you less than the screen it replaced.
        $configured = $this->sender instanceof PlatformPushSender
            ? $this->sender->configured()
            : [];

        $byPlatform = DB::table('push_devices')
            ->selectRaw('platform, count(*) as total')
            ->groupBy('platform')
            ->pluck('total', 'platform')
            ->all();

        $platforms = [];
        $devices = 0;
        $unreachable = 0;

        foreach (PushDevices::PLATFORMS as $platform) {
            $count = (int) ($byPlatform[$platform] ?? 0);
            $isConfigured = in_array($platform, $configured, true);

            $platforms[] = [
                'platform' => $platform,
                'configured' => $isConfigured,
                'devices' => $count,
            ];

            $devices += $count;

            if (!$isConfigured) {
                $unreachable += $count;
            }
        }

        return [
            'platforms' => $platforms,
            'configured' => count($configured),
            'devices' => $devices,
            'unreachable' => $unreachable,
        ];
    }
}
