<?php

namespace App\Contracts;

/**
 * What happened when a {@see PushSender} tried to reach one device.
 *
 * ⚠️ THREE OUTCOMES, NOT TWO, AND THE THIRD IS THE ONE THAT MATTERS. "Sent"
 * and "failed" would collapse two failures that call for opposite responses:
 * a network or service failure should be RETRIED, and a token the platform
 * has told us is dead should be DEREGISTERED and never retried. Conflating
 * them either loses notifications (dropping retryable failures) or keeps a
 * dead row forever, retrying it on every notification for the life of the
 * account — which is how a push integration quietly becomes its own load
 * generator.
 *
 * Both APNs and FCM report the distinction explicitly: APNs answers 410 with
 * `Unregistered`, FCM answers `UNREGISTERED` / `InvalidRegistration`. A driver
 * that cannot tell them apart should return {@see FAILED}, which is the safe
 * side — a retried live token costs a duplicate notification, a deregistered
 * live token costs every future one.
 *
 * @package App\Contracts
 */
enum PushResult
{
    /** The platform accepted it. */
    case SENT;

    /**
     * The platform says this token is dead — the app was uninstalled, or the
     * OS reissued the token. The caller deregisters the device.
     */
    case UNREGISTERED;

    /**
     * Something else went wrong: a timeout, a 5xx, a malformed response. The
     * caller retries, and the device stays registered.
     */
    case FAILED;
}
