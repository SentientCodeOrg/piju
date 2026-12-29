<?php

namespace Tests\Unit\Tasks;

use App\Services\Links\LinkRefused;
use App\Services\Links\OutboundUrlGuard;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * What this instance will and will not go and fetch.
 *
 * ⚠️ THIS IS THE SECURITY TEST OF THE LINK-TITLE FEATURE. Every case below is
 * a request somebody could make by pasting a string into a task, and every
 * refusal is the difference between a title resolver and a probe into the
 * Docker network the app container sits on, the Tailscale addresses the host is
 * administered over, and the cloud metadata endpoint.
 *
 * ⚠️ DNS IS INJECTED, always. A test whose verdict depends on what a real name
 * resolves to this morning is a test that goes red for reasons that have
 * nothing to do with this code — and one that cannot assert the interesting
 * case at all, which is a name that resolves somewhere it should not.
 *
 * Run with:
 *   docker exec sentient-os-app php vendor/bin/phpunit tests/Unit/Tasks/OutboundUrlGuardTest.php
 */
final class OutboundUrlGuardTest extends TestCase
{
    /**
     * A guard whose DNS always answers with one ordinary public address.
     *
     * @param array<int, string> $addresses
     * @return OutboundUrlGuard
     */
    private function guard(array $addresses = ['93.184.216.34']): OutboundUrlGuard
    {
        return new OutboundUrlGuard(static fn (string $host): array => $addresses);
    }

    /**
     * @param string $url
     * @param string $reason
     * @return void
     */
    private function assertRefused(string $url, string $reason, ?OutboundUrlGuard $guard = null): void
    {
        try {
            ($guard ?? $this->guard())->allow($url);
        } catch (LinkRefused $refused) {
            $this->assertSame($reason, $refused->reason, $url . ' was refused for the wrong reason');

            return;
        }

        $this->fail($url . ' was allowed and should not have been');
    }

    public function testAnOrdinaryPublicPageIsAllowed(): void
    {
        $target = $this->guard()->allow('https://example.com/annual-report?year=2026');

        $this->assertSame('https://example.com/annual-report?year=2026', $target->url);
        $this->assertSame('example.com', $target->host);
        $this->assertSame('93.184.216.34', $target->ip);
        $this->assertSame(443, $target->port);
    }

    /**
     * ⚠️ THE PIN IS THE POINT. The fetch is told the address the check passed
     * on, so a second DNS lookup between the two cannot answer differently.
     */
    public function testTheApprovedAddressTravelsWithTheTarget(): void
    {
        $target = $this->guard()->allow('http://example.com/');

        $this->assertSame('example.com:80:93.184.216.34', $target->curlResolve());
    }

    /**
     * @return array<string, array{0: string}>
     */
    public static function foreignSchemes(): array
    {
        return [
            'file' => ['file:///etc/passwd'],
            'gopher' => ['gopher://example.com/'],
            'dict' => ['dict://example.com:2628/'],
            'ftp' => ['ftp://example.com/'],
            'javascript' => ['javascript:alert(1)'],
            'data' => ['data:text/html,<title>x</title>'],
            'no scheme' => ['example.com/page'],
            'empty' => [''],
        ];
    }

    #[DataProvider('foreignSchemes')]
    public function testOnlyHttpAndHttpsAreFetched(string $url): void
    {
        $this->assertRefused($url, LinkRefused::SCHEME);
    }

    /**
     * ⚠️ THE CLASSIC. Every parser reads `evil.test@` as userinfo; a person
     * reading the same string by eye reads it as the host.
     */
    public function testCredentialsInTheUrlAreRefused(): void
    {
        $this->assertRefused('https://example.com@127.0.0.1/', LinkRefused::CREDENTIALS);
        $this->assertRefused('https://:secret@example.com/', LinkRefused::CREDENTIALS);
    }

    /**
     * A port is how a title fetcher becomes a port scanner.
     */
    public function testOnlyWebPortsAreFetched(): void
    {
        $this->assertRefused('http://example.com:3306/', LinkRefused::PORT);
        $this->assertRefused('http://example.com:6379/', LinkRefused::PORT);
        $this->assertRefused('http://example.com:8080/', LinkRefused::PORT);

        $this->assertSame(80, $this->guard()->allow('http://example.com:80/')->port);
    }

    /**
     * @return array<string, array{0: string}>
     */
    public static function localNames(): array
    {
        return [
            'container name' => ['http://db/'],
            'another container' => ['http://sentient-os-app/'],
            'localhost' => ['http://localhost/'],
            'mdns' => ['http://printer.local/'],
            'internal' => ['http://wiki.internal/'],
            'home arpa' => ['http://nas.home.arpa/'],
            'dev tld' => ['http://sentient-os.test/'],
        ];
    }

    /**
     * ⚠️ A HOST WITH NO DOT IS A CONTAINER NAME. `db` is this application's
     * database, reachable from the app container and from nowhere else.
     */
    #[DataProvider('localNames')]
    public function testNamesThatOnlyMeanSomethingLocallyAreRefused(string $url): void
    {
        $this->assertRefused($url, LinkRefused::HOST);
    }

    /**
     * @return array<string, array{0: string}>
     */
    public static function privateAddresses(): array
    {
        return [
            'loopback' => ['127.0.0.1'],
            'loopback elsewhere in the block' => ['127.53.1.9'],
            'this network' => ['0.0.0.0'],
            'rfc1918 ten' => ['10.0.0.7'],
            'rfc1918 docker' => ['172.17.0.2'],
            'rfc1918 home' => ['192.168.1.1'],
            'cloud metadata' => ['169.254.169.254'],
            'tailscale cgnat' => ['100.64.0.1'],
            'benchmarking' => ['198.18.0.1'],
            'multicast' => ['224.0.0.1'],
            'broadcast' => ['255.255.255.255'],
            'v6 loopback' => ['::1'],
            'v6 unspecified' => ['::'],
            'v6 unique local' => ['fd00::1'],
            'v6 link local' => ['fe80::1'],
            'v6 multicast' => ['ff02::1'],
            'v4 mapped loopback' => ['::ffff:127.0.0.1'],
            'v4 mapped rfc1918' => ['::ffff:10.0.0.1'],
            'v4 mapped loopback, hex' => ['::ffff:7f00:1'],
            'v4 mapped metadata, hex' => ['::ffff:a9fe:a9fe'],
            'v4 mapped loopback, uncompressed' => ['0:0:0:0:0:ffff:7f00:1'],
            'v4 mapped, public payload' => ['::ffff:8.8.8.8'],
            'v4 compatible loopback' => ['::127.0.0.1'],
            'v4 compatible metadata, hex' => ['::a9fe:a9fe'],
            'v4 translated loopback' => ['::ffff:0:7f00:1'],
            'nat64 metadata' => ['64:ff9b::a9fe:a9fe'],
            'nat64 local use' => ['64:ff9b:1::7f00:1'],
            '6to4 loopback' => ['2002:7f00:1::1'],
            'teredo' => ['2001:0:4136:e378:8000:63bf:3fff:fdd2'],
        ];
    }

    /**
     * The address written straight into the URL.
     */
    #[DataProvider('privateAddresses')]
    public function testAPrivateAddressLiteralIsRefused(string $ip): void
    {
        $host = str_contains($ip, ':') ? '[' . $ip . ']' : $ip;

        $this->assertRefused('http://' . $host . '/', LinkRefused::PRIVATE_ADDRESS);
    }

    /**
     * ⚠️ AND THE SAME ADDRESS ARRIVED AT THROUGH A NAME, which is the case a
     * literal-only check misses entirely: a name whose owner points it at
     * 127.0.0.1 costs nothing to register.
     */
    #[DataProvider('privateAddresses')]
    public function testANameResolvingToAPrivateAddressIsRefused(string $ip): void
    {
        $this->assertRefused(
            'http://rebind.example.com/',
            LinkRefused::PRIVATE_ADDRESS,
            $this->guard([$ip])
        );
    }

    /**
     * ⚠️ EVERY ADDRESS, NOT THE FIRST. A name answering with one public address
     * and one private one has left the choice to whichever the resolver
     * happened to order first — which is a choice its owner makes, not us.
     */
    public function testANameWithOnePublicAndOnePrivateAddressIsRefused(): void
    {
        $this->assertRefused(
            'https://mixed.example.com/',
            LinkRefused::PRIVATE_ADDRESS,
            $this->guard(['93.184.216.34', '127.0.0.1'])
        );
    }

    public function testANameThatDoesNotResolveIsRefused(): void
    {
        $this->assertRefused('https://nowhere.example.com/', LinkRefused::UNRESOLVED, $this->guard([]));
    }

    /**
     * A v6-only host is ordinary and must still work.
     */
    public function testAPublicIpv6AddressIsAllowed(): void
    {
        $target = $this->guard(['2606:2800:220:1:248:1893:25c8:1946'])->allow('https://example.com/');

        $this->assertSame('2606:2800:220:1:248:1893:25c8:1946', $target->ip);
    }

    /**
     * ⚠️ THE CHOSEN ADDRESS IS PINNED INTO THE FETCH, and
     * `dns_get_record(DNS_A | DNS_AAAA)` promises no order — so a dual-stack
     * host whose AAAA sorted first was dialled over IPv6 from a container with
     * no IPv6 egress. curl fails, the paste comes back `unreachable`, and the
     * failure is cached for an hour: the reader who retries gets the same
     * nothing, and the same URL works the next day when the order differs.
     */
    public function testIpv4IsPreferredWhenAHostHasBoth(): void
    {
        $target = $this->guard(['2606:2800:220:1:248:1893:25c8:1946', '93.184.216.34'])
            ->allow('https://example.com/');

        $this->assertSame('93.184.216.34', $target->ip);
        $this->assertSame('example.com:443:93.184.216.34', $target->curlResolve());
    }

    /**
     * ⚠️ AND PREFERRING ONE FAMILY IS NOT AN EXCUSE TO STOP JUDGING THE OTHER.
     * A name answering with a public IPv4 and a private IPv6 is still a name
     * whose owner chose what a client would reach.
     */
    public function testAPublicV4BesideAPrivateV6IsStillRefused(): void
    {
        $this->assertRefused(
            'https://mixed.example.com/',
            LinkRefused::PRIVATE_ADDRESS,
            $this->guard(['93.184.216.34', 'fd00::1'])
        );
    }

    /**
     * ⚠️ `inspect()` IS NOT A WEAKER `allow()`. It answers the four rules that
     * need no network so a caller can NAME an address — to look in a cache
     * with — and it deliberately does not consult DNS. Nothing may be fetched
     * on the strength of it.
     */
    public function testInspectAnswersTheShapeRulesWithoutTouchingDns(): void
    {
        $guard = new OutboundUrlGuard(static function (string $host): array {
            throw new \LogicException('inspect() must not resolve anything');
        });

        $this->assertSame(
            ['url' => 'https://example.com/report', 'host' => 'example.com', 'port' => 443],
            $guard->inspect('https://EXAMPLE.com/report#part-2')
        );

        foreach (
            [
                'file:///etc/passwd' => LinkRefused::SCHEME,
                'https://example.com@127.0.0.1/' => LinkRefused::CREDENTIALS,
                'http://example.com:3306/' => LinkRefused::PORT,
                'http://db/' => LinkRefused::HOST,
            ] as $url => $reason
        ) {
            $this->assertRefused($url, $reason, $guard);
        }
    }

    /**
     * ⚠️ THE FRAGMENT IS DROPPED. It never travels — no client sends it — so
     * keeping it would only mean one cache entry per heading of one page.
     */
    public function testTheFragmentIsNotPartOfTheAddress(): void
    {
        $this->assertSame(
            'https://example.com/report',
            $this->guard()->allow('https://example.com/report#section-4')->url
        );
    }

    /**
     * A trailing dot and upper case are the same host, and a suffix list that
     * does not know it is a suffix list with a hole in it.
     */
    public function testTheHostIsNormalisedBeforeItIsJudged(): void
    {
        $this->assertSame('example.com', $this->guard()->allow('https://EXAMPLE.com./x')->host);
        $this->assertRefused('http://PRINTER.LOCAL./', LinkRefused::HOST);
    }

    /**
     * @return array<string, array{string}>
     */
    public static function hostsThatAreNotDnsNames(): array
    {
        return [
            'percent-encoded dot' => ['http://a%2eb.attacker.example/'],
            'percent-encoded letter' => ['http://%65xample.com/'],
            'percent-encoded slash' => ['http://a%2fb.example.com/'],
            'lone percent' => ['http://exa%mple.com/'],
            'ipv6 zone id' => ['http://[fe80::1%25eth0]/'],
            'backslash' => ['http://a\\b.example.com/'],
            'space' => ['http://a b.example.com/'],
            'tab' => ["http://a\tb.example.com/"],
            'leading underscore' => ['http://_a.example.com/'],
            'trailing underscore' => ['http://a_.example.com/'],
            'empty label' => ['http://a..example.com/'],
            'leading hyphen' => ['http://-a.example.com/'],
            'leading dot' => ['http://.example.com/'],
            'control byte' => ["http://a\x01b.example.com/"],
        ];
    }

    /**
     * ⚠️ THE NAME JUDGED MUST BE THE NAME DIALLED. libcurl may percent-decode a
     * host, miss the CURLOPT_RESOLVE pin and resolve it itself, so a host that
     * is not plain DNS letters never reaches the resolver at all.
     */
    #[DataProvider('hostsThatAreNotDnsNames')]
    public function testAHostThatIsNotPlainDnsLettersIsRefusedBeforeDns(string $url): void
    {
        $asked = false;
        $guard = new OutboundUrlGuard(static function (string $host) use (&$asked): array {
            $asked = true;

            return ['93.184.216.34'];
        });

        try {
            $guard->allow($url);
            $this->fail($url . ' was allowed');
        } catch (LinkRefused) {
            $this->assertFalse($asked, 'DNS was asked about ' . $url);
        }
    }

    public function testAnUnderscoreInsideALabelPasses(): void
    {
        $this->assertSame('my_host.example.com', $this->guard()->allow('https://my_host.example.com/')->host);
    }

    public function testAPunycodeHostStillPasses(): void
    {
        $this->assertSame('xn--mnchen-3ya.de', $this->guard()->allow('https://xn--mnchen-3ya.de/')->host);
    }
}
