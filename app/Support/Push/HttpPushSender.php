<?php

namespace App\Support\Push;

use App\Contracts\PushResult;
use App\Contracts\PushSender;
use App\Models\PushDevice;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * What every HTTP push transport does around the part that differs.
 *
 * ⚠️ THE THREE-WAY VERDICT IS WHY THIS CLASS EXISTS, AND IT IS WHY IT IS ONE
 * CLASS. SENT, FAILED and UNREGISTERED are not three log levels: UNREGISTERED
 * makes {@see \App\Jobs\SendTaskPushNotification} DELETE the row, so the walk
 * from "the platform refused" to "this handset is gone" is the most
 * consequential branch in `app/Support/Push`, and it was written out twice.
 * Both copies had already been wrong in the same way — each carried a
 * configuration error in its dead list, so one mis-set environment variable
 * deleted a whole platform's registry — and each had to be found and fixed
 * separately.
 *
 * ⚠️ SO THE SUBCLASSES DECIDE WHAT A REFUSAL SAYS, NEVER WHAT IT MEANS. Apple
 * reads `reason` off the body and Google reads `error.details[].errorCode`;
 * that is a genuine difference and {@see refusal()} carries it. Which codes
 * are fatal to a token is {@see dead()}, a list per platform. But the ORDER —
 * dead first, then misconfigured, then the safe fallback — and the rule that
 * an unrecognised code answers FAILED live here, once. A driver added tomorrow
 * gets that shape whether or not its author knew it was a shape.
 *
 * ⚠️ AND THE SAFE SIDE IS FAILED, NOT UNREGISTERED. A retried live token costs
 * a duplicate notification; a deregistered live token costs every future one,
 * and there is nothing to retry against once the row is gone. Every path out of
 * here that is not an explicit `dead()` match answers FAILED.
 *
 * @package App\Support\Push
 */
abstract class HttpPushSender implements PushSender
{
    /**
     * ⚠️ `final`, BECAUSE THE ORDER IS THE CONTRACT. A driver that overrode
     * this could reorder the checks and reach UNREGISTERED from a status alone,
     * which is exactly the defect this class was extracted to make unreachable.
     *
     * @param PushDevice $device
     * @param string $title
     * @param string $body
     * @param array<string, mixed> $data
     * @return PushResult
     */
    final public function send(PushDevice $device, string $title, string $body, array $data = []): PushResult
    {
        $refused = $this->refuseBeforeSending($device);

        if ($refused !== null) {
            return $refused;
        }

        try {
            $response = $this->post($device, $title, $body, $data);
        } catch (Throwable $e) {
            // ⚠️ THE CLASS, NEVER THE MESSAGE. A registration token is the
            // address of somebody's handset, and APNs puts it in the request
            // URI — which Guzzle then puts in the exception message, so a
            // timeout wrote a live push address into `laravel.log`, a file
            // nothing purges but the one screen whose job is to empty it. The
            // class name is the diagnostic that matters (a timeout, a refused
            // connection and a TLS failure are different classes) and carries
            // no secret.
            Log::warning($this->driver() . ' send failed', [
                'device_id' => (int) $device->id,
                'error' => $e::class,
            ]);

            return PushResult::FAILED;
        }

        // A driver that could not even build a request — FCM with no access
        // token — has already said why in its own words.
        if ($response === null) {
            return PushResult::FAILED;
        }

        if ($response->successful()) {
            return PushResult::SENT;
        }

        $this->forgetCredential($response);

        $code = $this->refusal($response);

        if (in_array($code, $this->dead(), true)) {
            return PushResult::UNREGISTERED;
        }

        // ⚠️ LOUD, AND STILL NOT A DELETION. This is the shape where the
        // deployment is wrong and every handset answers identically, so it is
        // the one worth finding in a log — and the one where deleting would
        // destroy the registry the fix depends on.
        if ($this->misconfigured($response, $code)) {
            Log::error($this->driver() . ' is refusing every push for this configuration', $this->context($device, $response, $code));

            return PushResult::FAILED;
        }

        Log::warning($this->driver() . ' refused a push', $this->context($device, $response, $code));

        return PushResult::FAILED;
    }

    /**
     * What this transport is called, in a log line.
     *
     * @return string
     */
    abstract protected function driver(): string;

    /**
     * Send it, or answer null having logged why it could not be sent at all.
     *
     * @param PushDevice $device
     * @param string $title
     * @param string $body
     * @param array<string, mixed> $data
     * @return Response|null
     */
    abstract protected function post(PushDevice $device, string $title, string $body, array $data): ?Response;

    /**
     * The platform's own word for why it refused.
     *
     * @param Response $response
     * @return string Empty when the body carried none.
     */
    abstract protected function refusal(Response $response): string;

    /**
     * The refusals that mean this handset is gone, and only those.
     *
     * @return array<int, string>
     */
    abstract protected function dead(): array;

    /**
     * A reason to answer before anything is sent — a token that cannot go in a
     * URL, a credential that will not mint. Null to carry on.
     *
     * @param PushDevice $device
     * @return PushResult|null
     */
    protected function refuseBeforeSending(PushDevice $device): ?PushResult
    {
        return null;
    }

    /**
     * Drop a cached credential the platform has just rejected.
     *
     * @param Response $response
     * @return void
     */
    protected function forgetCredential(Response $response): void
    {
    }

    /**
     * Whether this refusal is about the deployment rather than the handset.
     *
     * @param Response $response
     * @param string $code
     * @return bool
     */
    protected function misconfigured(Response $response, string $code): bool
    {
        return false;
    }

    /**
     * What a refusal log line carries. Never the device token.
     *
     * @param PushDevice $device
     * @param Response $response
     * @param string $code
     * @return array<string, mixed>
     */
    protected function context(PushDevice $device, Response $response, string $code): array
    {
        return [
            'device_id' => (int) $device->id,
            'status' => $response->status(),
            'code' => $code,
        ];
    }
}
