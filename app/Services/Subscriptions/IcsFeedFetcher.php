<?php

namespace App\Services\Subscriptions;

use App\Services\Links\LinkRefused;
use App\Services\Links\LinkTarget;
use App\Services\Links\OutboundUrlGuard;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * Fetch the iCalendar document at an address a member of staff pasted.
 *
 * ⚠️ THIS FETCHES A URL A USER CHOSE, FROM INSIDE THE DOCKER NETWORK, ON A
 * SCHEDULE. That is the whole risk of the feature, and it is not a new one:
 * {@see OutboundUrlGuard} was written for the link-title path and defends
 * exactly this — scheme, credentials, port, reserved names, and every address a
 * name resolves to. It is reused here rather than reimplemented, and the
 * resolved IP it approves is pinned into the request with `CURLOPT_RESOLVE` so
 * a second DNS answer cannot walk past the check.
 *
 * ⚠️ AND IT IS WORSE HERE THAN THERE, WHICH IS WHY THE GUARD IS RE-RUN ON EVERY
 * SYNC. A link title is fetched once, when somebody pastes it, with a person
 * watching. A subscription is fetched every fifteen minutes for ever, by the
 * scheduler, with nobody watching — so an address that was public when it was
 * added and points at 10.0.0.5 today must be refused today.
 *
 * @package App\Services\Subscriptions
 */
final class IcsFeedFetcher
{
    /** Statuses that mean "somewhere else". */
    private const REDIRECTS = [301, 302, 303, 307, 308];

    /**
     * @param OutboundUrlGuard $guard
     */
    public function __construct(private readonly OutboundUrlGuard $guard = new OutboundUrlGuard())
    {
    }

    /**
     * `webcal://` made fetchable.
     *
     * ⚠️ NOT A PROTOCOL ANY SERVER SPEAKS. It is a hint to the desktop that a
     * link should be handed to the calendar application, and every provider
     * that offers one serves the same path over https. Apple and Google both
     * hand out `webcal://` by default, so refusing it would refuse the address
     * most readers will actually paste.
     *
     * ⚠️ AND IT RUNS BEFORE THE GUARD, NEVER AFTER. The guard's first rule is
     * the scheme; rewriting after it would be rewriting something already
     * approved.
     *
     * @param string $raw
     * @return string
     */
    public static function normalise(string $raw): string
    {
        $raw = trim($raw);

        if (stripos($raw, 'webcal://') === 0) {
            return 'https://' . substr($raw, strlen('webcal://'));
        }

        return $raw;
    }

    /**
     * The document, or the news that it has not changed.
     *
     * @param string $rawUrl
     * @param string|null $etag What the last fetch was told to quote back.
     * @param string|null $lastModified The other half of the same bargain.
     * @return array{status: int, body: string, etag: string|null, last_modified: string|null}
     * @throws LinkRefused On anything the guard or the network refuses.
     * @throws IcsTooLarge When the document is bigger than the cap.
     */
    public function fetch(string $rawUrl, ?string $etag = null, ?string $lastModified = null): array
    {
        $hops = (int) config('tasks.subscriptions.max_redirects', 3);
        $at = $this->guard->allow(self::normalise($rawUrl));

        for ($hop = 0; $hop <= $hops; $hop++) {
            $response = $this->request($at, $hop === 0 ? $etag : null, $hop === 0 ? $lastModified : null);

            if (in_array($response['status'], self::REDIRECTS, true)) {
                $location = trim((string) ($response['location'] ?? ''));

                if ($location === '') {
                    throw new LinkRefused(LinkRefused::UNREACHABLE);
                }

                // ⚠️ THE NEW ADDRESS IS GUARDED FROM SCRATCH, with no memory of
                // the old one's verdict. A public host redirecting to
                // 127.0.0.1 is the oldest trick there is.
                $at = $this->guard->allow($this->absolutise($at->url, $location));

                continue;
            }

            // ⚠️ 304 IS A SUCCESS AND CARRIES NO BODY. It is the answer to
            // nearly every poll of a calendar nobody has touched, and treating
            // it as a failure would mean recording an error every quarter hour
            // for a subscription that is working perfectly.
            if ($response['status'] === 304) {
                return [
                    'status' => 304,
                    'body' => '',
                    'etag' => $etag,
                    'last_modified' => $lastModified,
                ];
            }

            if ($response['status'] < 200 || $response['status'] >= 300) {
                throw new LinkRefused(LinkRefused::UNREACHABLE);
            }

            return [
                // The real status, not a flattened 200: a caller that wants to
                // tell 200 from 203 can, and nothing here has to pretend.
                'status' => $response['status'],
                'body' => $response['body'],
                'etag' => $response['etag'],
                'last_modified' => $response['last_modified'],
            ];
        }

        throw new LinkRefused(LinkRefused::REDIRECTS);
    }

    /**
     * One request, capped at a byte count.
     *
     * ⚠️ THE BODY IS CAPPED AS IT ARRIVES. A buffered read downloads whatever
     * the far end decides to send, and this runs unattended — a calendar served
     * as a gigabyte of text is a scheduled command that ends in the container's
     * memory limit rather than in an error anybody sees.
     *
     * ⚠️ NO `Accept` NARROWER THAN THIS. Several providers serve a calendar as
     * `text/plain`, or as `application/octet-stream`, and one large one omits
     * the header entirely — so the content type is NOT used to refuse a body.
     * What decides whether this is a calendar is whether it parses.
     *
     * @param LinkTarget $target
     * @param string|null $etag
     * @param string|null $lastModified
     * @return array{status: int, location: string|null, etag: string|null, last_modified: string|null, body: string}
     * @throws LinkRefused On anything the network refuses.
     * @throws IcsTooLarge When the document is bigger than the cap.
     */
    private function request(LinkTarget $target, ?string $etag, ?string $lastModified): array
    {
        $max = max(4096, (int) config('tasks.subscriptions.max_bytes', 2097152));

        $headers = [
            'Accept' => 'text/calendar,text/plain;q=0.9,*/*;q=0.5',
            'User-Agent' => $this->userAgent(),
        ];

        // ⚠️ WHAT MAKES A POLL FREE. A calendar that has not changed answers
        // 304 with no body, which is the common case for a subscription checked
        // ninety-six times a day.
        if (is_string($etag) && $etag !== '') {
            $headers['If-None-Match'] = $etag;
        }

        if (is_string($lastModified) && $lastModified !== '') {
            $headers['If-Modified-Since'] = $lastModified;
        }

        // ⚠️ THROUGH {@see LinkTarget::get()}, NEVER `'stream' => true`. That
        // option swaps Guzzle to PHP's fopen wrapper, which drops the
        // `CURLOPT_RESOLVE` pin and makes `timeout` per-read; `get()` keeps
        // curl, a total timeout, and a sink that stops reading at the cap.
        try {
            [$response, $body] = $target->get(
                Http::withHeaders($headers)
                    ->connectTimeout((int) config('tasks.subscriptions.connect_timeout', 5))
                    ->timeout((int) config('tasks.subscriptions.timeout', 20)),
                $max
            );
        } catch (Throwable $e) {
            throw new LinkRefused(LinkRefused::UNREACHABLE);
        }

        $status = $response->status();

        // ⚠️ ANY 2xx THAT CARRIES A BODY, not only 200. `fetch()` accepts the
        // whole 2xx range as success, so guarding this read on `=== 200` meant a
        // provider (or a proxy in front of one) answering 203 handed back an
        // empty string, which the parser then reported as "that address answered
        // with nothing" — a permanent-looking error against a working feed.
        if ($status < 200 || $status >= 300) {
            $body = '';
        }

        // ⚠️ A CUT DOCUMENT IS AN ERROR, NOT A SHORTER CALENDAR. Left silent,
        // sabre's forgiving reader either throws — which reads as "your
        // provider sent something broken" rather than "we stopped reading" — or
        // parses the complete VEVENTs in the prefix and stores a partial year
        // that looks whole. `get()` reads one byte past the cap so "more" shows.
        if (strlen($body) > $max) {
            throw new IcsTooLarge(sprintf(
                'That calendar is larger than this instance will read (%d KB).',
                (int) ($max / 1024)
            ));
        }

        return [
            'status' => $status,
            'location' => $response->header('Location') !== '' ? $response->header('Location') : null,
            'etag' => $response->header('ETag') !== '' ? $response->header('ETag') : null,
            'last_modified' => $response->header('Last-Modified') !== '' ? $response->header('Last-Modified') : null,
            'body' => $body,
        ];
    }

    /**
     * A relative `Location` made absolute against the address it came from.
     *
     * @param string $base
     * @param string $location
     * @return string
     */
    private function absolutise(string $base, string $location): string
    {
        if (preg_match('#^https?://#i', $location) === 1) {
            return $location;
        }

        $parts = parse_url($base);

        if (!is_array($parts) || !isset($parts['scheme'], $parts['host'])) {
            return $location;
        }

        $root = $parts['scheme'] . '://' . $parts['host']
            . (isset($parts['port']) ? ':' . $parts['port'] : '');

        if (str_starts_with($location, '/')) {
            return $root . $location;
        }

        $path = (string) ($parts['path'] ?? '/');

        return $root . substr($path, 0, (int) strrpos($path, '/') + 1) . $location;
    }

    /**
     * How this instance introduces itself.
     *
     * ⚠️ IT SAYS WHO IT IS. A provider rate-limiting an anonymous poller has no
     * way to tell us; one that can see a product name and a host can.
     *
     * @return string
     */
    private function userAgent(): string
    {
        $host = (string) (parse_url((string) config('app.url', ''), PHP_URL_HOST) ?: 'sentient-os');

        return 'SentientOS-Tasks/1.0 (+https://' . $host . ')';
    }
}
