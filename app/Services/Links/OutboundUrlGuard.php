<?php

namespace App\Services\Links;

/**
 * Whether this instance may fetch an address a member of staff pasted.
 *
 * ⚠️ THIS CLASS IS THE WHOLE SECURITY BOUNDARY OF THE LINK-TITLE FEATURE, and
 * the thing it defends against is not exotic. The app container shares a Docker
 * network with the database, with the other two instances' containers and with
 * Traefik; the host sits on Tailscale, whose addresses are 100.64.0.0/10. An
 * unguarded "fetch what the user pasted" hands every signed-in member of staff
 * a probe into all of that — and CSRF is beside the point here, because the
 * person doing the pasting is signed in and posting from our own origin. The
 * check that refuses a cross-site POST refuses nothing at all to them.
 *
 * Five separate rules, each of which has been the whole bug in somebody's
 * link-preview feature:
 *
 *   1. **Scheme.** `http`/`https` only. `file://`, `gopher://`, `dict://` and
 *      friends read the disk or speak protocols curl will happily emit.
 *   2. **No credentials.** `https://evil.test@127.0.0.1/` is read as a userinfo
 *      section by every parser and as a hostname by roughly half of everything
 *      that looks at it by eye.
 *   3. **Port.** 80 and 443. A port is how a fetcher becomes a port scanner
 *      that reports back through timing.
 *   4. **Name.** A host with no dot is a container name (`db`, `app`, `redis`);
 *      `.local`, `.internal`, `.home.arpa` and `localhost` are reserved for
 *      exactly what must not be reached.
 *   5. **Address.** EVERY address the name resolves to must be public — not the
 *      first one, every one. A name answering with one public and one private
 *      address is a name whose owner chose which one the client would pick.
 *
 * ⚠️ AND THE ANSWER IS PINNED. {@see LinkTarget} carries the address the check
 * passed on, so the fetch cannot resolve the name a second time and get a
 * different answer — the DNS-rebinding case, where the check and the connection
 * disagree because the attacker controls the TTL.
 *
 * ⚠️ THE RESOLVER IS INJECTED so the rules above can be tested without DNS and
 * without the network. Nothing in the tests should depend on what
 * `example.com` happens to resolve to this morning.
 *
 * @package App\Services\Links
 */
final class OutboundUrlGuard
{
    /**
     * Ports the web is served on. Anything else is somebody looking around.
     */
    private const PORTS = [80, 443];

    /**
     * Host names that are reserved, by RFC or by convention, for the local
     * network — checked as suffixes, so `printer.local` is caught too.
     */
    private const LOCAL_SUFFIXES = [
        '.local', '.localhost', '.internal', '.intranet', '.lan', '.home',
        '.home.arpa', '.corp', '.private', '.test', '.example', '.invalid',
    ];

    /**
     * IPv4 ranges that are not the public internet.
     *
     * ⚠️ 100.64.0.0/10 IS NOT DECORATION. It is carrier-grade NAT space, and it
     * is what Tailscale hands out — the network this app's own production host
     * is administered over. PHP's `FILTER_FLAG_NO_PRIV_RANGE` does not know
     * about it, which is exactly why this list exists instead of that flag.
     *
     * @var array<int, string>
     */
    private const BLOCKED_V4 = [
        '0.0.0.0/8',          // "this network"
        '10.0.0.0/8',         // private
        '100.64.0.0/10',      // CGNAT — Tailscale
        '127.0.0.0/8',        // loopback
        '169.254.0.0/16',     // link-local, and the cloud metadata endpoint
        '172.16.0.0/12',      // private — Docker's default pool
        '192.0.0.0/24',       // IETF protocol assignments
        '192.0.2.0/24',       // TEST-NET-1
        '192.88.99.0/24',     // 6to4 relay anycast
        '192.168.0.0/16',     // private
        '198.18.0.0/15',      // benchmarking
        '198.51.100.0/24',    // TEST-NET-2
        '203.0.113.0/24',     // TEST-NET-3
        '224.0.0.0/4',        // multicast
        '240.0.0.0/4',        // reserved, and 255.255.255.255 with it
    ];

    /**
     * IPv6 ranges that are not the public internet.
     *
     * ⚠️ EVERY RANGE THAT CARRIES AN IPv4 ADDRESS INSIDE IT IS REFUSED WHOLE,
     * public payload or not. `::ffff:7f00:1`, `0:0:0:0:0:ffff:7f00:1` and
     * `::ffff:127.0.0.1` are one address in three spellings; unwrapping only
     * the dotted one let the other two reach loopback and 169.254.169.254.
     * {@see inRange()} compares packed bytes, so a list entry catches every
     * spelling — and no public host publishes an AAAA in these ranges, so
     * refusing the public payloads too costs nothing and leaves no unwrap to
     * get wrong. Already here before that fix: NAT64, 6to4, Teredo.
     *
     * @var array<int, string>
     */
    private const BLOCKED_V6 = [
        '::/128',             // unspecified
        '::1/128',            // loopback
        '::/96',              // IPv4-compatible (deprecated)
        '::ffff:0:0/96',      // IPv4-mapped
        '::ffff:0:0:0/96',    // IPv4-translated (SIIT)
        '64:ff9b::/96',       // NAT64
        '64:ff9b:1::/48',     // NAT64, local use
        '100::/64',           // discard-only
        '2001::/32',          // Teredo
        '2001:db8::/32',      // documentation
        '2002::/16',          // 6to4
        'fc00::/7',           // unique local
        'fe80::/10',          // link-local
        'ff00::/8',           // multicast
    ];

    /**
     * @var callable(string): array<int, string> Hostname to every address it has.
     */
    private $resolver;

    /**
     * @param callable(string): array<int, string>|null $resolver Injected in tests. Defaults to DNS.
     */
    public function __construct(?callable $resolver = null)
    {
        $this->resolver = $resolver ?? [self::class, 'systemResolve'];
    }

    /**
     * Decide on one address, all five rules, DNS included.
     *
     * @param string $raw What was pasted, or what a redirect pointed at.
     * @return LinkTarget The address, and the IP it may be fetched from.
     * @throws LinkRefused With the reason, so the caller can say which rule bit.
     */
    public function allow(string $raw): LinkTarget
    {
        $shape = $this->inspect($raw);

        return new LinkTarget(
            $shape['url'],
            $shape['host'],
            $this->publicAddressOf($shape['host']),
            $shape['port']
        );
    }

    /**
     * The four rules that need no network: scheme, credentials, port, name.
     *
     * ⚠️ SEPARATE SO A CALLER CAN NAME AN ADDRESS WITHOUT DIALLING DNS, and the
     * only caller that wants that is {@see LinkTitleResolver}, which needs a
     * normalised URL to look in its cache with. A title it already has costs no
     * outbound request at all, so paying for a lookup to find that out is a
     * lookup for nothing — and on a slow resolver it is the whole latency of a
     * paste that had an answer waiting.
     *
     * ⚠️ IT IS NOT A WEAKER `allow()`. Nothing may be FETCHED on the strength
     * of this: the address rule — every address the name resolves to must be
     * public — is the one that stops the Docker network and the Tailscale range
     * being reachable, and it lives in `allow()` alone. A caller that fetches
     * what this returned has an SSRF.
     *
     * @param string $raw
     * @return array{url: string, host: string, port: int}
     * @throws LinkRefused
     */
    public function inspect(string $raw): array
    {
        $url = trim($raw);

        if ($url === '' || mb_strlen($url) > 2048) {
            throw new LinkRefused(LinkRefused::SCHEME);
        }

        // ⚠️ CONTROL BYTES BEFORE parse_url, which rewrites each one to `_`:
        // `a<TAB>b.example.com` would otherwise reach the host rule as the
        // valid-looking `a_b.example.com`. No real address carries one.
        if (preg_match('/[\x00-\x1f\x7f]/', $url) === 1) {
            throw new LinkRefused(LinkRefused::SCHEME);
        }

        $parts = parse_url($url);

        if ($parts === false || !isset($parts['scheme'], $parts['host'])) {
            throw new LinkRefused(LinkRefused::SCHEME);
        }

        $scheme = strtolower((string) $parts['scheme']);

        if ($scheme !== 'http' && $scheme !== 'https') {
            throw new LinkRefused(LinkRefused::SCHEME);
        }

        // ⚠️ BOTH HALVES. A URL with only a password and no user still parses
        // into `pass`, and is still an address written to be misread.
        if (isset($parts['user']) || isset($parts['pass'])) {
            throw new LinkRefused(LinkRefused::CREDENTIALS);
        }

        $port = isset($parts['port']) ? (int) $parts['port'] : ($scheme === 'https' ? 443 : 80);

        if (!in_array($port, self::PORTS, true)) {
            throw new LinkRefused(LinkRefused::PORT);
        }

        $host = $this->normaliseHost((string) $parts['host']);

        return [
            'url' => $this->rebuild($scheme, $host, $parts),
            'host' => $host,
            'port' => $port,
        ];
    }

    /**
     * Lower-case, trailing dot off, IDN in ASCII, and refused outright if the
     * name is one that only means something inside a private network.
     *
     * @param string $raw
     * @return string
     * @throws LinkRefused
     */
    private function normaliseHost(string $raw): string
    {
        $host = strtolower(rtrim(trim($raw, '[]'), '.'));

        if ($host === '') {
            throw new LinkRefused(LinkRefused::HOST);
        }

        // ⚠️ ASCII BEFORE ANY COMPARISON. `münchen.de` and `xn--mnchen-3ya.de`
        // are the same host, and a suffix list that only knows one of the two
        // spellings is a suffix list with a hole in it.
        if (function_exists('idn_to_ascii') && preg_match('/[^\x20-\x7f]/', $host) === 1) {
            $ascii = idn_to_ascii($host, IDNA_DEFAULT, INTL_IDNA_VARIANT_UTS46);

            if ($ascii === false) {
                throw new LinkRefused(LinkRefused::HOST);
            }

            $host = $ascii;
        }

        if ($this->isIpLiteral($host)) {
            return $host;
        }

        // ⚠️ ONLY DNS LETTERS FROM HERE ON. `a%2eb.example` is one name to the
        // resolver below and, once libcurl percent-decodes it, `a.b.example` to
        // the fetch — which then misses the CURLOPT_RESOLVE pin and does its own
        // lookup. `%`, `\`, `@`, whitespace and control bytes are refused for
        // the same reason: the name judged must be the name dialled. `_` is
        // allowed INSIDE a label (real hostnames carry it and curl dials it
        // literally); like `-`, never as a label's first or last character.
        if (preg_match('/^[a-z0-9](?:[a-z0-9_-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9_-]{0,61}[a-z0-9])?)*$/D', $host) !== 1) {
            throw new LinkRefused(LinkRefused::HOST);
        }

        // ⚠️ A HOST WITH NO DOT IS A CONTAINER NAME. `db`, `app`, `redis`,
        // `mailhog` — every one of them resolves inside this network and none
        // of them is anywhere on the internet.
        if (!str_contains($host, '.')) {
            throw new LinkRefused(LinkRefused::HOST);
        }

        foreach (self::LOCAL_SUFFIXES as $suffix) {
            if (str_ends_with($host, $suffix)) {
                throw new LinkRefused(LinkRefused::HOST);
            }
        }

        return $host;
    }

    /**
     * The address this host may be fetched from — refusing unless EVERY address
     * it answers with is public.
     *
     * @param string $host
     * @return string
     * @throws LinkRefused
     */
    private function publicAddressOf(string $host): string
    {
        if ($this->isIpLiteral($host)) {
            $this->assertPublic($host);

            return $host;
        }

        $addresses = array_values(array_filter(
            array_map('strval', ($this->resolver)($host)),
            static fn (string $ip): bool => filter_var($ip, FILTER_VALIDATE_IP) !== false
        ));

        if ($addresses === []) {
            throw new LinkRefused(LinkRefused::UNRESOLVED);
        }

        // ⚠️ ALL OF THEM. Judging only the address about to be dialled would
        // let a name answer with a public address and a private one and leave
        // the choice to whichever of the two the resolver happened to order
        // first — which is a choice its owner makes, not us.
        foreach ($addresses as $ip) {
            $this->assertPublic($ip);
        }

        // ⚠️ AND IPv4 IS PREFERRED, because this address is PINNED into the
        // fetch and `dns_get_record(DNS_A | DNS_AAAA)` promises no order. A
        // dual-stack host whose AAAA happened to sort first was dialled over
        // IPv6 from a container that has no IPv6 egress: curl fails, the paste
        // comes back `unreachable`, and the failure is cached for an hour — so
        // the reader who retries gets the same nothing, and the same URL works
        // the next day when the order differs. Where both families are on the
        // public internet, the one this network can certainly route wins.
        foreach ($addresses as $ip) {
            if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false) {
                return $ip;
            }
        }

        return $addresses[0];
    }

    /**
     * @param string $ip
     * @return void
     * @throws LinkRefused
     */
    private function assertPublic(string $ip): void
    {
        if (!$this->isPublic($ip)) {
            throw new LinkRefused(LinkRefused::PRIVATE_ADDRESS);
        }
    }

    /**
     * Whether an address is on the public internet.
     *
     * @param string $ip
     * @return bool
     */
    public function isPublic(string $ip): bool
    {
        $address = strtolower(trim($ip, '[]'));

        if (filter_var($address, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false) {
            return !$this->inAnyRange($address, self::BLOCKED_V4);
        }

        if (filter_var($address, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6) === false) {
            return false;
        }

        return !$this->inAnyRange($address, self::BLOCKED_V6);
    }

    /**
     * @param string $ip
     * @param array<int, string> $ranges
     * @return bool
     */
    private function inAnyRange(string $ip, array $ranges): bool
    {
        foreach ($ranges as $range) {
            if ($this->inRange($ip, $range)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Whether an address falls inside a CIDR block.
     *
     * Compared as packed bytes rather than as integers: an IPv6 address does
     * not fit in one, and `ip2long` on a 32-bit build silently signs the
     * result.
     *
     * @param string $ip
     * @param string $cidr
     * @return bool
     */
    private function inRange(string $ip, string $cidr): bool
    {
        [$subnet, $bits] = explode('/', $cidr, 2);

        $address = @inet_pton($ip);
        $network = @inet_pton($subnet);

        if ($address === false || $network === false || strlen($address) !== strlen($network)) {
            return false;
        }

        $prefix = (int) $bits;
        $whole = intdiv($prefix, 8);
        $spare = $prefix % 8;

        if ($whole > 0 && substr($address, 0, $whole) !== substr($network, 0, $whole)) {
            return false;
        }

        if ($spare === 0) {
            return true;
        }

        $mask = ~((1 << (8 - $spare)) - 1) & 0xff;

        return (ord($address[$whole]) & $mask) === (ord($network[$whole]) & $mask);
    }

    /**
     * @param string $host
     * @return bool
     */
    private function isIpLiteral(string $host): bool
    {
        return filter_var($host, FILTER_VALIDATE_IP) !== false;
    }

    /**
     * The URL again, with the host normalised and the fragment dropped.
     *
     * ⚠️ THE FRAGMENT NEVER TRAVELS ANYWAY — no browser sends it and no server
     * sees it — so keeping it would only mean the cache holds one entry per
     * heading of the same page.
     *
     * @param string $scheme
     * @param string $host
     * @param array<string, mixed> $parts
     * @return string
     */
    private function rebuild(string $scheme, string $host, array $parts): string
    {
        $authority = $host;

        if (str_contains($host, ':')) {
            // An IPv6 literal goes back inside its brackets.
            $authority = '[' . $host . ']';
        }

        if (isset($parts['port'])) {
            $authority .= ':' . (int) $parts['port'];
        }

        $url = $scheme . '://' . $authority . ($parts['path'] ?? '');

        if (isset($parts['query']) && $parts['query'] !== '') {
            $url .= '?' . $parts['query'];
        }

        return $url;
    }

    /**
     * Every address DNS has for a host, A and AAAA alike.
     *
     * @param string $host
     * @return array<int, string>
     */
    public static function systemResolve(string $host): array
    {
        $records = @dns_get_record($host, DNS_A | DNS_AAAA);

        if ($records === false) {
            return [];
        }

        $addresses = [];

        foreach ($records as $record) {
            if (isset($record['ip'])) {
                $addresses[] = (string) $record['ip'];
            } elseif (isset($record['ipv6'])) {
                $addresses[] = (string) $record['ipv6'];
            }
        }

        return $addresses;
    }
}
