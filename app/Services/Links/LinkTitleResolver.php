<?php

namespace App\Services\Links;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * What a pasted address is called.
 *
 * Somebody pastes `https://example.org/annual-report` into a task and means
 * "the annual report", not that string of characters. This asks the page.
 *
 * ⚠️ SYNCHRONOUS, AND THAT IS A DECISION RATHER THAN A SHORTCUT. The queue on
 * these instances is the `database` driver behind supervisor; its latency is
 * fine for an email and useless for a paste, which needs an answer while the
 * caret is still in the box. So: short timeouts, a small read, and a failure
 * that costs the reader nothing — the URL simply stays as it was pasted.
 *
 * ⚠️ EVERY HOP IS GUARDED SEPARATELY. Redirects are followed by hand, with
 * `allow_redirects` off, because the alternative is asking an HTTP client to
 * enforce a security policy it does not have — `https://public.example/r` that
 * answers `302 Location: http://169.254.169.254/` is the whole attack, and a
 * client following it has already made the request before anything could look
 * at where it went. See {@see OutboundUrlGuard} for what "guarded" means here.
 *
 * @package App\Services\Links
 */
class LinkTitleResolver
{
    /**
     * Statuses that mean "look over there instead".
     */
    private const REDIRECTS = [301, 302, 303, 307, 308];

    /**
     * Refusals that are about THIS MOMENT rather than about the address.
     *
     * ⚠️ THESE MUST NOT BE REMEMBERED FOR LONG, and the first cut of this
     * remembered every refusal for an hour. Measured in production: one DNS
     * answer that arrived empty cached `unresolved` against a perfectly good
     * article, and every paste of that link for the next hour was told there
     * was no title — without the server ever asking again. Clearing the one key
     * by hand resolved it immediately.
     *
     * A resolver hiccup, a site that was down, a name that briefly pointed
     * somewhere else: all of them are worth a short pause so a dead link cannot
     * be hammered, and none of them is worth an hour of being wrong.
     */
    private const TRANSIENT = [
        LinkRefused::UNRESOLVED,
        LinkRefused::UNREACHABLE,
        LinkRefused::PRIVATE_ADDRESS,
    ];

    /**
     * @param OutboundUrlGuard $guard
     */
    public function __construct(private readonly OutboundUrlGuard $guard = new OutboundUrlGuard())
    {
    }

    /**
     * Whether this instance resolves pasted links at all.
     *
     * @return bool
     */
    public static function enabled(): bool
    {
        return (bool) config('tasks.link_titles.enabled', true);
    }

    /**
     * The title of the page at an address.
     *
     * @param string $raw What was pasted.
     * @return array{url: string, title: string, host: string}
     * @throws LinkRefused
     */
    public function resolve(string $raw): array
    {
        if (!self::enabled()) {
            throw new LinkRefused(LinkRefused::DISABLED);
        }

        // ⚠️ THE SHAPE RULES RUN BEFORE THE CACHE IS EVEN CONSULTED — scheme,
        // credentials, port, name — so a refusal never depends on whether
        // somebody asked for the same address an hour ago.
        //
        // ⚠️ THE ADDRESS RULE, WHICH NEEDS DNS, RUNS ONLY ON THE WAY TO A
        // FETCH. It is what makes fetching safe, and a cache hit fetches
        // nothing: the answer is a string this instance already holds. Paying
        // for a lookup to hand back a title we have is a lookup for nothing,
        // and on a slow resolver it is the whole latency of a paste that had an
        // answer waiting.
        $shape = $this->guard->inspect($raw);
        $key = $this->cacheKey($shape['url']);
        $cached = Cache::get($key);

        if (is_array($cached)) {
            // ⚠️ FAILURES ARE CACHED TOO, and for a shorter while. Without it,
            // a dead link pasted into a busy space is an outbound request per
            // paste, per reader, for ever.
            if (isset($cached['reason'])) {
                throw new LinkRefused((string) $cached['reason']);
            }

            // ⚠️ THE ADDRESS THAT WAS *ANSWERED*, not the one that was asked.
            // A shortlink resolves through redirects to somewhere else, and
            // fetch() reports where it ended up — so caching the title alone
            // meant the first paste of a shortlink stored the destination and
            // the second stored the shortlink. One action, two different links
            // in two tasks, and nothing on either to say why.
            return [
                'url' => (string) ($cached['url'] ?? $shape['url']),
                'title' => (string) ($cached['title'] ?? ''),
                'host' => (string) ($cached['host'] ?? $shape['host']),
            ];
        }

        try {
            $found = $this->fetch($this->guard->allow($raw));
        } catch (LinkRefused $refused) {
            Cache::put($key, ['reason' => $refused->reason], $this->refusalTtl($refused->reason));

            throw $refused;
        }

        Cache::put($key, $found, $this->hitTtl());

        return $found;
    }

    /**
     * Walk the redirects and read the page at the end of them.
     *
     * @param LinkTarget $target
     * @return array{url: string, title: string, host: string}
     * @throws LinkRefused
     */
    private function fetch(LinkTarget $target): array
    {
        $hops = (int) config('tasks.link_titles.max_redirects', 3);
        $at = $target;

        for ($hop = 0; $hop <= $hops; $hop++) {
            $response = $this->request($at);
            $status = $response['status'];

            if (in_array($status, self::REDIRECTS, true)) {
                $location = trim((string) ($response['location'] ?? ''));

                if ($location === '') {
                    throw new LinkRefused(LinkRefused::UNREACHABLE);
                }

                // Guarding the NEW address, from scratch, with no memory of the
                // old one's verdict.
                $at = $this->guard->allow($this->absolutise($at->url, $location));

                continue;
            }

            if ($status < 200 || $status >= 300) {
                throw new LinkRefused(LinkRefused::UNREACHABLE);
            }

            $type = strtolower((string) ($response['content_type'] ?? ''));

            if (!str_contains($type, 'text/html') && !str_contains($type, 'application/xhtml')) {
                // A PDF or an image has no `<title>`, and reading 64KB of one
                // to discover that is 64KB nobody needed.
                throw new LinkRefused(LinkRefused::NOT_HTML);
            }

            $title = HtmlTitle::from($response['body'], $type);

            if ($title === null) {
                throw new LinkRefused(LinkRefused::NO_TITLE);
            }

            return ['url' => $at->url, 'title' => $title, 'host' => $at->host];
        }

        throw new LinkRefused(LinkRefused::REDIRECTS);
    }

    /**
     * One request, capped at the first few kilobytes of the answer.
     *
     * ⚠️ THE BODY IS CUT AT A BYTE COUNT, AND CURL STOPS THERE
     * ({@see LinkTarget::get()}). A plain `get()` downloads whatever the far
     * end decides to send — a 4GB file served as `text/html` is a request that
     * ends in the container's memory limit rather than in a title.
     *
     * ⚠️ `CURLOPT_RESOLVE` PINS THE ADDRESS the guard approved, so the fetch
     * cannot make its own DNS query and get a different answer. It is belt and
     * braces: the guard already refuses a name that answers with any private
     * address, and this closes the window between that check and this
     * connection.
     *
     * @param LinkTarget $target
     * @return array{status: int, location: string|null, content_type: string|null, body: string}
     * @throws LinkRefused
     */
    protected function request(LinkTarget $target): array
    {
        $max = max(1024, (int) config('tasks.link_titles.max_bytes', 65536));

        try {
            [$response, $body] = $target->get(
                Http::withHeaders([
                    'Accept' => 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
                    'Accept-Language' => (string) config('app.locale', 'en') . ',en;q=0.8',
                    'User-Agent' => $this->userAgent(),
                ])
                    ->connectTimeout((int) config('tasks.link_titles.connect_timeout', 4))
                    ->timeout((int) config('tasks.link_titles.timeout', 6)),
                $max
            );
        } catch (Throwable $e) {
            // Connection refused, DNS failure at the socket, TLS mismatch,
            // timeout: all the same answer to the reader, which is "no title".
            throw new LinkRefused(LinkRefused::UNREACHABLE);
        }

        $body = substr($body, 0, $max);

        return [
            'status' => $response->status(),
            'location' => $response->header('Location') !== '' ? $response->header('Location') : null,
            'content_type' => $response->header('Content-Type') !== '' ? $response->header('Content-Type') : null,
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
        if (preg_match('#^[a-z][a-z0-9+.-]*://#i', $location) === 1) {
            return $location;
        }

        $parts = parse_url($base);

        if ($parts === false || !isset($parts['scheme'], $parts['host'])) {
            return $location;
        }

        $root = $parts['scheme'] . '://' . $parts['host']
            . (isset($parts['port']) ? ':' . (int) $parts['port'] : '');

        // ⚠️ A SCHEME-RELATIVE `//host/path` IS NOT A PATH. Treating it as one
        // would fetch `https://origin.example//host/path` and quietly lose the
        // redirect the far end asked for.
        if (str_starts_with($location, '//')) {
            return $parts['scheme'] . ':' . $location;
        }

        if (str_starts_with($location, '/')) {
            return $root . $location;
        }

        $path = (string) ($parts['path'] ?? '/');
        $directory = substr($path, 0, (int) strrpos($path, '/') + 1);

        return $root . ($directory === '' ? '/' : $directory) . $location;
    }

    /**
     * Who this instance says it is when it asks.
     *
     * Named rather than anonymous: a site owner reading their logs should be
     * able to see what made the request and why, and a spoofed browser string
     * would be a small lie told a few thousand times a year.
     *
     * @return string
     */
    private function userAgent(): string
    {
        return 'SentientOS-LinkTitle/1.0 (+' . (string) config('app.url', 'https://sentient-os.local') . ')';
    }

    /**
     * @param string $url
     * @return string
     */
    private function cacheKey(string $url): string
    {
        return 'app.link-title.' . hash('sha256', $url);
    }

    /**
     * @return int Seconds.
     */
    private function hitTtl(): int
    {
        return max(60, (int) config('tasks.link_titles.cache_hours', 168) * 3600);
    }

    /**
     * How long a refusal is worth remembering.
     *
     * ⚠️ TWO ANSWERS, because there are two kinds of refusal. A page that names
     * itself nothing, or answers with a PDF, is a fact about the page and will
     * still be true in an hour. A name that would not resolve, a host that
     * would not answer, an address that came back private: those are facts
     * about the moment, and remembering them is how one bad second becomes an
     * hour of telling everybody a good link has no title.
     *
     * @param string $reason
     * @return int Seconds.
     */
    private function refusalTtl(string $reason): int
    {
        if (in_array($reason, self::TRANSIENT, true)) {
            // Long enough that a dead link is not hammered by a room full of
            // people pasting it, short enough that trying again is a retry
            // rather than a wait.
            return max(10, (int) config('tasks.link_titles.retry_after_seconds', 60));
        }

        return $this->missTtl();
    }

    /**
     * @return int Seconds.
     */
    private function missTtl(): int
    {
        return max(60, (int) config('tasks.link_titles.miss_cache_minutes', 60) * 60);
    }
}
