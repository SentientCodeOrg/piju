<?php

namespace App\Contracts;

use App\Models\PushDevice;

/**
 * Handing one notification to one device, on whatever transport that device's
 * platform speaks.
 *
 * ⚠️ A PORT WITH NO REAL DRIVER YET, AND THAT IS THE HONEST STATE. Sending to
 * Apple needs an APNs auth key, a team id and a bundle id; sending to Google
 * needs an FCM service account. None of those can be invented — they are
 * issued to whoever owns the developer accounts, and they belong in the
 * environment rather than in this repository. So everything up to this
 * interface is built and tested, and the transport behind it is
 * {@see \App\Support\LogPushSender} until somebody supplies credentials.
 *
 * ⚠️ THE SEAM IS HERE AND NOT INSIDE THE JOB ON PURPOSE. A job that spoke
 * HTTP to Apple directly could not be tested without either a network or a
 * mock of a library this application does not yet depend on. With the port,
 * {@see \App\Jobs\SendTaskPushNotification} is fully testable today — what it
 * decides, who it addresses, what it does when a device is rejected — and
 * gaining a real driver changes nothing about any of it.
 *
 * ⚠️ AND IT RETURNS A VERDICT RATHER THAN THROWING. A device token goes stale
 * on its own — the app is uninstalled, the OS reissues it — and both APNs and
 * FCM answer that with a distinct "this token is dead" response rather than a
 * transport failure. The two must not be conflated: a dead token should be
 * deregistered, a network failure should be retried. {@see PushResult} is how
 * a driver says which happened.
 *
 * @package App\Contracts
 */
interface PushSender
{
    /**
     * Deliver one notification to one device.
     *
     * @param PushDevice           $device  Who to reach, and on which platform.
     * @param string               $title   Short line the device shows.
     * @param string               $body    The sentence under it.
     * @param array<string, mixed> $data    Payload the app reads when opened —
     *                                      ids to navigate to, never secrets.
     * @return PushResult What happened, in terms the caller can act on.
     */
    public function send(PushDevice $device, string $title, string $body, array $data = []): PushResult;
}
