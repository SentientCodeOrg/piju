<?php

namespace Tests\Feature;

use App\Services\Api\SyncCursor;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/**
 * `SyncCursor` is the opaque `?cursor=` for `GET /api/v1/tasks/sync`.
 *
 * Extends `Tests\TestCase` for consistency with the rest of the suite even
 * though this class touches no table — `SyncCursor` is a pure value object,
 * nothing here calls the database. `TestCase::setUp()` still runs its usual
 * migrate/truncate/seed cycle regardless, since that happens unconditionally
 * for every fixture in this suite, not opted into per test.
 *
 * Run with:
 *   DB_DATABASE=piju_test_7e php artisan test tests/Feature/SyncCursorTest.php
 */
final class SyncCursorTest extends TestCase
{
    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function testACursorRoundTripsThroughEncodeAndDecode(): void
    {
        // Frozen so the cursor's own issuedAt is "now" as far as decode()'s
        // retention check is concerned — this test is about the round trip,
        // not retention, and the real wall clock would otherwise make a
        // fixed 2026-01-03 timestamp older than the 90-day default the
        // moment this file is read back a few months from now.
        Carbon::setTestNow(Carbon::parse('2026-01-03T00:00:00Z'));

        $cursor = new SyncCursor(
            1,
            [10, 20, 30],
            [
                // Two ids at the same timestamp — proves the round trip
                // really does carry a LIST, not merely a single id wrapped
                // in one, which a one-element list would leave unproven.
                'task' => ['2026-01-01T00:00:00Z', [42, 43]],
                'space' => ['2026-01-02T03:04:05Z', [7]],
            ],
            '2026-01-03T00:00:00Z'
        );

        $decoded = SyncCursor::decode($cursor->encode(), 1, 90);

        $this->assertNotNull($decoded);
        $this->assertSame(1, $decoded->tenantId);
        $this->assertSame([10, 20, 30], $decoded->spaceIds);
        $this->assertSame(
            [
                'task' => ['2026-01-01T00:00:00Z', [42, 43]],
                'space' => ['2026-01-02T03:04:05Z', [7]],
            ],
            $decoded->marks
        );
        $this->assertSame('2026-01-03T00:00:00Z', $decoded->issuedAt);
    }

    public function testMarkForReturnsNullForAResourceTheCursorHasNeverCarried(): void
    {
        $cursor = new SyncCursor(1, [10], ['task' => ['2026-01-01T00:00:00Z', [42]]], '2026-01-01T00:00:00Z');

        // The known resource still resolves — proves the null below is
        // "never seen this key", not the method being broken outright.
        $this->assertSame(['2026-01-01T00:00:00Z', [42]], $cursor->markFor('task'));
        $this->assertNull($cursor->markFor('space'));
    }

    public function testAdvancedReturnsANewObjectAndLeavesTheOriginalUntouched(): void
    {
        $original = new SyncCursor(
            1,
            [1, 2],
            ['task' => ['2026-01-01T00:00:00Z', [1]]],
            '2026-01-01T00:00:00Z'
        );

        $next = $original->advanced(
            ['task' => ['2026-01-02T00:00:00Z', [2]]],
            [3, 4],
            '2026-01-02T00:00:00Z'
        );

        $this->assertNotSame($original, $next);

        // The original's readonly properties must read exactly as constructed —
        // advanced() building a sibling must not reach back and mutate them.
        $this->assertSame(1, $original->tenantId);
        $this->assertSame([1, 2], $original->spaceIds);
        $this->assertSame(['task' => ['2026-01-01T00:00:00Z', [1]]], $original->marks);
        $this->assertSame('2026-01-01T00:00:00Z', $original->issuedAt);

        $this->assertSame(1, $next->tenantId);
        $this->assertSame([3, 4], $next->spaceIds);
        $this->assertSame(['task' => ['2026-01-02T00:00:00Z', [2]]], $next->marks);
        $this->assertSame('2026-01-02T00:00:00Z', $next->issuedAt);
    }

    public function testUnusableInputAllDecodeToNull(): void
    {
        $missingEveryKey = json_encode((object) []);
        $this->assertNotFalse($missingEveryKey);

        $cases = [
            'nothing sent' => null,
            'empty string' => '',
            'not base64 at all' => 'not-base64!!',
            'base64 of a non-JSON string' => self::base64Url('not json'),
            'base64 of a JSON scalar' => self::base64Url('"a string"'),
            'base64 of a JSON list' => self::base64Url('[1,2,3]'),
            'base64 of a JSON object missing every key' => self::base64Url($missingEveryKey),
        ];

        foreach ($cases as $label => $raw) {
            $this->assertNull(SyncCursor::decode($raw, 1, 90), "expected null for: {$label}");
        }
    }

    public function testWronglyTypedSpaceIdsOrMarksDecodeToNull(): void
    {
        // Frozen to the cursor's own issuedAt so the null asserted below can
        // only be the type violation this test names — not the real clock
        // making a fixed 2026-01-01 timestamp fall outside retention.
        Carbon::setTestNow(Carbon::parse('2026-01-01T00:00:00Z'));

        $base = new SyncCursor(1, [10], ['task' => ['2026-01-01T00:00:00Z', [1]]], '2026-01-01T00:00:00Z');

        $withStringSpaceId = self::mutatePayload($base->encode(), function (array $payload): array {
            $payload['s'] = [10, 'not-an-int'];

            return $payload;
        });

        $withBareStringMark = self::mutatePayload($base->encode(), function (array $payload): array {
            $payload['m'] = ['task' => 'not-a-pair'];

            return $payload;
        });

        $this->assertNull(SyncCursor::decode($withStringSpaceId, 1, 90));
        $this->assertNull(SyncCursor::decode($withBareStringMark, 1, 90));
    }

    /**
     * ⚠️ THE OLD, PRE-DEFECT-B SHAPE, TREATED AS CORRUPTION. Before defect B's
     * fix, a mark's second element was a bare `int` — `[timestamp, id]`, not
     * `[timestamp, ids]`. `SyncCursor::VERSION` staying at 1 (nothing has
     * shipped, no client holds a cursor) means the version check alone does
     * not guard this — `hasValidShape()`'s `is_array($mark[1])` check is what
     * actually refuses an old-shaped mark rather than misreading its bare int
     * as something else.
     */
    public function testAMarkWithABareIntWhereTheIdsListBelongsDecodesToNull(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-01-01T00:00:00Z'));

        $base = new SyncCursor(1, [10], ['task' => ['2026-01-01T00:00:00Z', [1]]], '2026-01-01T00:00:00Z');

        $withBareIntMark = self::mutatePayload($base->encode(), function (array $payload): array {
            $payload['m'] = ['task' => ['2026-01-01T00:00:00Z', 1]];

            return $payload;
        });

        $this->assertNull(SyncCursor::decode($withBareIntMark, 1, 90));
    }

    /**
     * A non-int id smuggled into an otherwise well-shaped ids list — the
     * same class of corruption `testWronglyTypedSpaceIdsOrMarksDecodeToNull()`
     * checks for the space-ids list, applied to the list a mark now carries.
     */
    public function testAMarkWhoseIdsListContainsAStringDecodesToNull(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-01-01T00:00:00Z'));

        $base = new SyncCursor(1, [10], ['task' => ['2026-01-01T00:00:00Z', [1]]], '2026-01-01T00:00:00Z');

        $withStringInIdsList = self::mutatePayload($base->encode(), function (array $payload): array {
            $payload['m'] = ['task' => ['2026-01-01T00:00:00Z', [1, 'two']]];

            return $payload;
        });

        $this->assertNull(SyncCursor::decode($withStringInIdsList, 1, 90));
    }

    public function testAVersionMismatchedCursorDecodesToNull(): void
    {
        // Frozen to the cursor's own issuedAt so the "still decodes fine"
        // sanity check below is not itself at the mercy of the real clock.
        Carbon::setTestNow(Carbon::parse('2026-01-01T00:00:00Z'));

        $cursor = new SyncCursor(1, [10], ['task' => ['2026-01-01T00:00:00Z', [1]]], '2026-01-01T00:00:00Z');
        $encoded = $cursor->encode();

        $mismatched = self::mutatePayload($encoded, function (array $payload): array {
            $payload['v'] = SyncCursor::VERSION + 1;

            return $payload;
        });

        $this->assertNull(SyncCursor::decode($mismatched, 1, 90));

        // Sanity check the mutation is the only thing that changed — the
        // untouched original still decodes, so the null above is really
        // about the version and not some unrelated slip in mutatePayload().
        $this->assertNotNull(SyncCursor::decode($encoded, 1, 90));
    }

    public function testACursorIssuedForOneTenantDecodesToNullForAnother(): void
    {
        // Frozen to the cursor's own issuedAt so the "decodes fine for
        // tenant 1" sanity check below cannot itself be defeated by
        // retention as the real clock moves on.
        Carbon::setTestNow(Carbon::parse('2026-01-01T00:00:00Z'));

        $cursor = new SyncCursor(1, [10], ['task' => ['2026-01-01T00:00:00Z', [1]]], '2026-01-01T00:00:00Z');
        $encoded = $cursor->encode();

        $this->assertNull(SyncCursor::decode($encoded, 2, 90));

        // Proven fine for its own tenant in the same test, so the null above
        // cannot be explained by everything decoding to null regardless.
        $this->assertNotNull(SyncCursor::decode($encoded, 1, 90));
    }

    public function testACursorOlderThanTheRetentionWindowDecodesToNull(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-08-31T12:00:00Z'));

        $issued91DaysAgo = new SyncCursor(
            1,
            [10],
            ['task' => ['2026-01-01T00:00:00Z', [1]]],
            Carbon::now()->subDays(91)->toIso8601String()
        );
        $issued89DaysAgo = new SyncCursor(
            1,
            [10],
            ['task' => ['2026-01-01T00:00:00Z', [1]]],
            Carbon::now()->subDays(89)->toIso8601String()
        );

        $this->assertNull(SyncCursor::decode($issued91DaysAgo->encode(), 1, 90));
        $this->assertNotNull(SyncCursor::decode($issued89DaysAgo->encode(), 1, 90));
    }

    /**
     * base64url-encodes a raw string the same way `SyncCursor::encode()`
     * does, so a test can hand `decode()` hostile payloads without going
     * through a real cursor at all.
     *
     * @param string $raw
     * @return string
     */
    private static function base64Url(string $raw): string
    {
        return rtrim(strtr(base64_encode($raw), '+/', '-_'), '=');
    }

    /**
     * Decodes a real cursor's own output, lets the caller change one field
     * of the underlying payload, and re-encodes it the same way `SyncCursor`
     * does.
     *
     * ⚠️ DELIBERATELY NOT A HAND-WRITTEN JSON STRING. A literal here would
     * stop tracking `SyncCursor::encode()`'s actual key names and shape, so
     * this test would keep passing after a rename that broke the real
     * format. Round-tripping through a genuine `encode()` output is what
     * keeps it honest.
     *
     * @param string   $encoded a real cursor's `encode()` output
     * @param callable $mutate  array<string, mixed> => array<string, mixed>
     * @return string
     */
    private static function mutatePayload(string $encoded, callable $mutate): string
    {
        $padded = $encoded . str_repeat('=', (4 - strlen($encoded) % 4) % 4);
        $json = base64_decode(strtr($padded, '-_', '+/'), true);

        if ($json === false) {
            throw new \RuntimeException('mutatePayload() was handed something encode() never produces.');
        }

        $payload = json_decode($json, true, 512, JSON_THROW_ON_ERROR);
        $payload = $mutate($payload);

        return self::base64Url(json_encode($payload, JSON_THROW_ON_ERROR));
    }
}
