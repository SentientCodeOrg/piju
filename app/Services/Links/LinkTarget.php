<?php

namespace App\Services\Links;

use GuzzleHttp\Psr7\FnStream;
use GuzzleHttp\Psr7\Utils;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Psr\Http\Message\ResponseInterface;
use Throwable;

/**
 * One address {@see OutboundUrlGuard} has agreed to, and the IP it agreed to it
 * AT.
 *
 * ⚠️ THE IP IS PART OF THE PERMISSION. Checking a hostname and then handing the
 * hostname to a client is a check that a second DNS lookup can walk straight
 * past — the name resolves publicly for the guard and to 127.0.0.1 for the
 * fetch a millisecond later. Carrying the resolved address here is what lets
 * the fetch be pinned to the thing that was actually approved.
 *
 * @package App\Services\Links
 */
final class LinkTarget
{
    /**
     * @param string $url The normalised absolute URL.
     * @param string $host Hostname as it appears in the URL, lower-cased, IDN in ASCII.
     * @param string $ip The address the host resolved to, and the only one this may be fetched from.
     * @param int $port 80 or 443.
     */
    public function __construct(
        public readonly string $url,
        public readonly string $host,
        public readonly string $ip,
        public readonly int $port
    ) {
    }

    /**
     * The `host:port:ip` triple curl wants in order to skip its own lookup.
     *
     * @return string
     */
    public function curlResolve(): string
    {
        return $this->host . ':' . $this->port . ':' . $this->ip;
    }

    /**
     * GET this address over curl, pinned to the approved IP, and read at most
     * `$max + 1` bytes of the body (one more than the cap, so a caller can
     * tell "exactly the cap" from "more").
     *
     * ⚠️ NEVER `'stream' => true`. It swaps Guzzle to PHP's fopen wrapper, which
     * ignores `CURLOPT_RESOLVE` (the pin) and treats `timeout` as per-read, so
     * a server dripping a byte a second holds a worker for hours.
     *
     * ⚠️ A SHORT WRITE TO THE SINK IS WHAT STOPS CURL. A `progress` callback
     * that throws does not: PHP finishes the transfer first (measured: 25 s for
     * 10 MB). The sink counts DECODED bytes, so a gzip bomb stops at the cap too.
     *
     * @param PendingRequest $http Headers and timeouts; `timeout` is a total here.
     * @param resource|null $into Receive the body (cut at `$max + 1`) here instead of returning it, so a large one is never a PHP string.
     * @return array{0: Response, 1: string} The answer, and its body cut at `$max + 1` ('' with `$into`).
     * @throws Throwable Any transport failure other than the cap.
     */
    public function get(PendingRequest $http, int $max, $into = null): array
    {
        $sink = Utils::streamFor(Utils::tryFopen('php://temp', 'w+'));
        $full = false;
        $head = null;

        $capped = FnStream::decorate($sink, ['write' => static function (string $data) use ($sink, $max, &$full): int {
            $room = $max + 1 - (int) $sink->getSize();

            if (strlen($data) <= $room) {
                return $sink->write($data);
            }

            $sink->write(substr($data, 0, $room));
            $full = true;

            return 0;
        }]);

        try {
            $response = $http->withOptions([
                'allow_redirects' => false,
                'sink' => $capped,
                'on_headers' => static function (ResponseInterface $r) use (&$head): void {
                    $head = $r;
                },
                'curl' => [CURLOPT_RESOLVE => [$this->curlResolve()]],
            ])->get($this->url);
        } catch (Throwable $e) {
            // The abort above is curl error 23; the head and the sink hold the answer.
            if (!$full || $head === null) {
                throw $e;
            }

            $response = new Response($head);
        }

        if ($into !== null) {
            $sink->rewind();
            stream_copy_to_stream($sink->detach(), $into, $max + 1);

            return [$response, ''];
        }

        return [$response, substr($response->body(), 0, $max + 1)];
    }
}
