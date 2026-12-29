<?php

namespace App\Support;

use App\Contracts\PushResult;
use App\Contracts\PushSender;
use App\Models\PushDevice;
use Illuminate\Support\Facades\Log;

/**
 * The default {@see PushSender}: writes the notification to the log and
 * reports success.
 *
 * ⚠️ THIS IS A PLACEHOLDER AND IT SAYS SO IN EVERY LINE IT WRITES. There is no
 * APNs or FCM driver yet because there are no credentials yet — see
 * {@see PushSender}'s docblock. Binding a logging driver rather than leaving
 * the interface unbound is deliberate: an unbound port throws
 * `BindingResolutionException` from inside a queued job, where it becomes a
 * failed job nobody reads, and this application has already been bitten once
 * by exactly that shape — `GoogleFontManifest` arrived unbound and every call
 * threw into a catch written for a different failure, so a missing binding and
 * a missing font looked identical from outside. A driver that plainly does
 * nothing is legible; a binding that is absent is not.
 *
 * ⚠️ IT RETURNS `SENT`, WHICH IS A LIE OF THE USEFUL KIND. Returning `FAILED`
 * would make every push job retry and then land in `failed_jobs`, filling it
 * with noise about a transport nobody has configured; returning
 * `UNREGISTERED` would make the caller DELETE the device registration, so
 * pairing a phone would silently unpair it. `SENT` is the only answer that
 * leaves the system in the state a real driver would leave it in, which is
 * what a placeholder should do.
 *
 * ⚠️ AND IT LOGS THE TITLE BUT NEVER THE DEVICE TOKEN. A registration token is
 * the address of somebody's handset; a log file is read by more people than
 * the database is, and copied to more places. The device's own id is enough to
 * find the row.
 *
 * @package App\Support
 */
final class LogPushSender implements PushSender
{
    /**
     * @param PushDevice           $device
     * @param string               $title
     * @param string               $body
     * @param array<string, mixed> $data
     * @return PushResult Always {@see PushResult::SENT} — see the class docblock.
     */
    public function send(PushDevice $device, string $title, string $body, array $data = []): PushResult
    {
        Log::info('push (no transport configured — logged only)', [
            'device_id' => (int) $device->id,
            'platform' => (string) $device->platform,
            'user_id' => (int) $device->user_id,
            'title' => $title,
            'body' => $body,
            'data' => $data,
        ]);

        return PushResult::SENT;
    }
}
