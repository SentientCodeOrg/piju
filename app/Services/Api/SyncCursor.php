<?php

namespace App\Services\Api;

use Illuminate\Support\Carbon;
use JsonException;

/**
 * The opaque cursor `GET /api/v1/tasks/sync` hands the client and reads back
 * on the next call.
 *
 * ⚠️ OPAQUE BY CONTRACT, NOT BY OBSCURITY. {@see encode()} is base64url, not
 * encryption — it holds only ids the reader already has, nothing here is
 * secret, and nothing is signed. The reason to encode at all is that a
 * client must never parse a cursor or construct one by hand: the shape is
 * the server's to change, gated by {@see VERSION}, and a client that read
 * the marks would couple itself to a format it has no way to be updated to
 * follow. {@see decode()} is the other half of that promise — it is the only
 * thing allowed to know the shape, and it must survive a client that ignored
 * the contract and handed back garbage anyway.
 *
 * @package App\Services\Api
 */
final class SyncCursor
{
    /**
     * ⚠️ BUMP THIS WHENEVER THE MARK FORMAT CHANGES. A cursor's shape is only
     * safe to change if an old one decoding against the new code is refused
     * rather than misread — see {@see decode()}'s version check for why a
     * shape mismatch cannot be told apart from corruption any other way.
     */
    public const VERSION = 1;

    /**
     * @param int              $tenantId the workspace this cursor was issued for
     * @param array<int, int>  $spaceIds spaces visible to the reader when it was issued
     * @param array<string, array{0: string, 1: array<int, int>}> $marks resource name =>
     *                         [updated_at of the newest delivered row as ISO-8601, ids of
     *                         every delivered row bearing exactly that timestamp]
     * @param string           $issuedAt ISO-8601
     */
    public function __construct(
        public readonly int $tenantId,
        public readonly array $spaceIds,
        public readonly array $marks,
        public readonly string $issuedAt
    ) {
    }

    /**
     * The mark for one resource, or null when this cursor has never carried
     * it — a first sync of that resource for an otherwise-continuing reader.
     *
     * @param string $resource
     * @return array{0: string, 1: array<int, int>}|null
     */
    public function markFor(string $resource): ?array
    {
        return $this->marks[$resource] ?? null;
    }

    /**
     * Same cursor, moved on: a new immutable snapshot for the tenant this one
     * was issued for.
     *
     * `$marks` and `$spaceIds` REPLACE the old values, they do not merge with
     * them — the feed service already read the previous cursor through
     * {@see markFor()} and computed the full next state per resource, so
     * merging here as well would silently keep a mark the caller meant to
     * drop (a resource that left the sync set, a space the reader can no
     * longer see).
     *
     * @param array<string, array{0: string, 1: array<int, int>}> $marks the full next mark
     *                                                 set, not a delta
     * @param array<int, int>                         $spaceIds spaces visible to the reader now
     * @param string                                  $issuedAt ISO-8601
     * @return self
     */
    public function advanced(array $marks, array $spaceIds, string $issuedAt): self
    {
        return new self($this->tenantId, $spaceIds, $marks, $issuedAt);
    }

    /**
     * The string the client gets back and will hand in as `?cursor=` next
     * time.
     *
     * @return string
     */
    public function encode(): string
    {
        $payload = [
            'v' => self::VERSION,
            't' => $this->tenantId,
            's' => $this->spaceIds,
            'm' => $this->marks,
            'i' => $this->issuedAt,
        ];

        // The five keys above are all scalars, arrays of ints, or arrays of
        // [string, list<int>] pairs — nothing here can produce a resource
        // json_encode refuses, so THROW_ON_ERROR is a safety net for a future
        // field, not a path this method expects to take.
        return self::base64UrlEncode(json_encode($payload, JSON_THROW_ON_ERROR));
    }

    /**
     * The cursor a client presented, or NULL when it must not be used. Never
     * throws — a client's cursor is untrusted input by definition, and every
     * one of the four reasons below is a routine event, not an error.
     *
     * @param string|null $raw           what arrived on the query string
     * @param int         $tenantId      the workspace the request is acting in NOW
     * @param int         $retentionDays how long a hard delete is still recoverable as a tombstone
     * @return self|null
     */
    public static function decode(?string $raw, int $tenantId, int $retentionDays): ?self
    {
        // ⚠️ REASON 1 OF 4 — NOTHING SENT, OR IT DOES NOT DECODE, OR IT IS NOT
        // THE EXPECTED SHAPE. Covers a first sync (no cursor exists yet) and a
        // corrupted or hand-built string alike. Neither is an error: answering
        // in full is always correct here, just more expensive than a real
        // incremental answer would have been.
        if ($raw === null || $raw === '') {
            return null;
        }

        $json = self::base64UrlDecode($raw);

        if ($json === false) {
            return null;
        }

        try {
            $decoded = json_decode($json, true, 512, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            return null;
        }

        if (!self::hasValidShape($decoded)) {
            return null;
        }

        // ⚠️ REASON 2 OF 4 — VERSION MISMATCH. An app-store build can sit on a
        // device for months and cannot be patched by a server deploy, so a
        // cursor minted under an older shape must be retired cleanly rather
        // than misread against the current one. Bumping VERSION is how a
        // future change to the mark format stays safe to ship.
        if ($decoded['v'] !== self::VERSION) {
            return null;
        }

        // ⚠️ REASON 3 OF 4 — THE TENANT DIFFERS, AND THIS ONE HAS TEETH. The
        // caller chooses the workspace per request via X-Tenant-Id (see
        // SetApiTenantContext), so the SAME device legitimately syncs two
        // workspaces with two different cursors. A cursor is a set of
        // marks and a space list belonging to ONE of them; read against the
        // other it would filter out rows the reader has never seen there and
        // hand back a partial answer that LOOKS complete. This is the same
        // class of mistake as scoping a client_token to the wrong tenant.
        if ($decoded['t'] !== $tenantId) {
            return null;
        }

        try {
            $issuedAt = Carbon::parse($decoded['i']);
        } catch (\Throwable) {
            // 'i' passed the shape check (it is a string) but is not a date
            // this cursor could have issued — the same "corrupted string"
            // case as reason 1, just caught one layer deeper.
            return null;
        }

        // ⚠️ REASON 4 OF 4 — OLDER THAN THE RETENTION WINDOW. Deleted tasks are
        // soft-deleted and stand as tombstones until `tasks:purge-deleted`
        // HARD deletes them after config('tasks.purge_retention_days') days —
        // after that the row is gone with nothing left to tombstone. A cursor
        // older than that window may have missed a delete it can now never be
        // told about, so it cannot be trusted to answer incrementally: the
        // client would keep a task the reader believes still exists.
        if ($issuedAt->diffInDays(Carbon::now()) > $retentionDays) {
            return null;
        }

        /** @var array<int, int> $spaceIds */
        $spaceIds = $decoded['s'];
        /** @var array<string, array{0: string, 1: array<int, int>}> $marks */
        $marks = $decoded['m'];

        return new self((int) $decoded['t'], $spaceIds, $marks, $decoded['i']);
    }

    /**
     * Whether a decoded JSON value has every field `decode()` needs, with the
     * type each one must have — checked field by field rather than trusting
     * `is_array()` alone, because a JSON scalar, a JSON list, and an object
     * missing keys all satisfy weaker checks and must not reach the version,
     * tenant or retention comparisons below with the wrong shape underneath.
     *
     * @param mixed $decoded
     * @return bool
     */
    private static function hasValidShape(mixed $decoded): bool
    {
        if (!is_array($decoded)) {
            // Catches a JSON scalar ("a string") and a JSON `null` alike —
            // json_decode(..., true) never turns either into an array.
            return false;
        }

        if (
            !array_key_exists('v', $decoded)
            || !array_key_exists('t', $decoded)
            || !array_key_exists('s', $decoded)
            || !array_key_exists('m', $decoded)
            || !array_key_exists('i', $decoded)
        ) {
            // Also catches a JSON list ([1, 2, 3]) — its keys are 0, 1, 2,
            // none of which is 'v', so it fails here without needing a
            // separate "is this a list" check.
            return false;
        }

        if (!is_int($decoded['v']) || !is_int($decoded['t']) || !is_string($decoded['i'])) {
            return false;
        }

        if (!is_array($decoded['s'])) {
            return false;
        }

        foreach ($decoded['s'] as $spaceId) {
            if (!is_int($spaceId)) {
                // A space id smuggled in as a string is not a shape this
                // cursor ever produced — treat it the same as corruption.
                return false;
            }
        }

        if (!is_array($decoded['m'])) {
            return false;
        }

        foreach ($decoded['m'] as $resource => $mark) {
            if (!is_string($resource)) {
                return false;
            }

            // A mark must be exactly the [updated_at, ids] pair this class
            // writes — a bare string, an object, or a pair with the wrong
            // element types all mean the client is not holding a mark this
            // server ever issued. ⚠️ `$mark[1]` USED TO BE A BARE `int` (the
            // pre-defect-B shape) — checking `is_array()` here is what makes
            // an old-format cursor decode to null instead of being misread as
            // an ids list, which is exactly what VERSION exists to force but
            // is worth re-stating at the one call site that would otherwise
            // silently accept the old shape.
            if (
                !is_array($mark)
                || count($mark) !== 2
                || !array_key_exists(0, $mark)
                || !array_key_exists(1, $mark)
                || !is_string($mark[0])
                || !is_array($mark[1])
                || !array_is_list($mark[1])
            ) {
                return false;
            }

            foreach ($mark[1] as $id) {
                if (!is_int($id)) {
                    // One non-int id (a string smuggled in, for instance)
                    // taints the whole mark — same reasoning as the space-id
                    // loop above, applied to the ids a mark carries.
                    return false;
                }
            }
        }

        return true;
    }

    /**
     * @param string $data
     * @return string
     */
    private static function base64UrlEncode(string $data): string
    {
        return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
    }

    /**
     * @param string $data
     * @return string|false false when `$data` is not valid base64url
     */
    private static function base64UrlDecode(string $data): string|false
    {
        $padded = $data . str_repeat('=', (4 - strlen($data) % 4) % 4);

        // Strict mode is load-bearing: without it, base64_decode() silently
        // skips characters outside the alphabet instead of refusing the
        // input, so 'not-base64!!' would decode to *something* rather than
        // failing here.
        return base64_decode(strtr($padded, '-_', '+/'), true);
    }
}
