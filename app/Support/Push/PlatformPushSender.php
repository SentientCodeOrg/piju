<?php

namespace App\Support\Push;

use App\Contracts\PushResult;
use App\Contracts\PushSender;
use App\Models\PushDevice;
use App\Services\Api\PushDevices;

/**
 * One {@see PushSender} per platform, chosen by the device's own column.
 *
 * ⚠️ THE JOB ASKS FOR ONE SENDER AND THE REGISTRY HOLDS TWO PLATFORMS, which is
 * the whole of what this class is for. `SendTaskPushNotification` resolves the
 * port once and loops over a person's handsets — that is deliberate, so the
 * access check and the task lookup happen once per person — and those handsets
 * can be an iPhone and an Android tablet. Branching inside the job would put
 * the transport back where the port exists to keep it out of.
 *
 * ⚠️ AN UNCONFIGURED PLATFORM FALLS BACK RATHER THAN THROWING. Credentials are
 * per platform and arrive one at a time: an instance with an APNs key and no
 * Firebase project is the ordinary state for weeks, and every Android
 * registration in it would otherwise be a `BindingResolutionException` from
 * inside a queued job — a failed job nobody reads. The fallback is
 * {@see \App\Support\LogPushSender}, whose whole argument is that a driver
 * which plainly does nothing is legible where a missing binding is not.
 *
 * ⚠️ AND A PLATFORM NOBODY HAS HEARD OF FALLS BACK TOO. `push_devices.platform`
 * is validated on the way in against {@see PushDevices::PLATFORMS}, so this
 * cannot happen from a request — it can happen from a row written before a
 * platform was retired, and a `null` handler there would be a fatal in a job
 * rather than a line in a log.
 *
 * @package App\Support\Push
 */
final class PlatformPushSender implements PushSender
{
    /**
     * @param array<string, PushSender> $drivers Keyed by {@see PushDevices::PLATFORMS}.
     * @param PushSender $fallback What answers for a platform with no driver.
     */
    public function __construct(
        private readonly array $drivers,
        private readonly PushSender $fallback
    ) {
    }

    /**
     * @param PushDevice $device
     * @param string $title
     * @param string $body
     * @param array<string, mixed> $data
     * @return PushResult
     */
    public function send(PushDevice $device, string $title, string $body, array $data = []): PushResult
    {
        $driver = $this->drivers[(string) $device->platform] ?? $this->fallback;

        return $driver->send($device, $title, $body, $data);
    }

    /**
     * Whether any real transport is configured at all.
     *
     * ⚠️ FOR A STATUS SCREEN, NOT FOR A BRANCH IN THE SEND PATH. `/system/jobs`
     * exists because the background half of this product fails silently, and
     * "push is logging rather than sending" is exactly that shape: every
     * notification succeeds, nobody's phone rings, and the healthy screen and
     * the broken screen are the same screen.
     *
     * @return array<int, string> The platforms with a real driver behind them.
     */
    public function configured(): array
    {
        return array_keys($this->drivers);
    }
}
