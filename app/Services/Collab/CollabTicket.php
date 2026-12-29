<?php

namespace App\Services\Collab;

use RuntimeException;

/**
 * A room ticket: `base64url(json) . '.' . base64url(hmac_sha256(json))`.
 *
 * Claims: `u` user, `t` tenant, `d` room (`note.{id}` | `task.{id}`), `r` `rw`|`ro`,
 * `s` the client schema ({@see SCHEMA}), `e` expiry (unix seconds). Node verifies
 * the same bytes with the same key (`collab/src/ticket.ts`) and refuses another `s`.
 */
final class CollabTicket
{
    /**
     * `PROSE_SCHEMA` in `resources/js/web/proseEditor/schema.ts`; `CollabTicketTest`
     * reads that file and fails the build when the two disagree.
     */
    public const SCHEMA = 1;

    /** @return array{ticket: string, expires_at: int} */
    public static function mint(int $user, int $tenant, string $doc, bool $readOnly, ?int $ttl = null): array
    {
        $exp = time() + ($ttl ?? (int) config('collab.ticket_ttl'));
        $json = json_encode(['u' => $user, 't' => $tenant, 'd' => $doc, 'r' => $readOnly ? 'ro' : 'rw', 's' => self::SCHEMA, 'e' => $exp], JSON_THROW_ON_ERROR);

        return ['ticket' => self::b64($json) . '.' . self::b64(hash_hmac('sha256', $json, self::key(), true)), 'expires_at' => $exp];
    }

    /** @return array{u: int, t: int, d: string, r: string, s: int, e: int}|null */
    public static function verify(string $ticket): ?array
    {
        [$body, $mac] = array_pad(explode('.', $ticket, 2), 2, '');
        $json = base64_decode(strtr($body, '-_', '+/'), true);

        if ($json === false || !hash_equals(hash_hmac('sha256', $json, self::key(), true), (string) base64_decode(strtr($mac, '-_', '+/'), true))) {
            return null;
        }

        $claims = json_decode($json, true);

        return is_array($claims) && ($claims['e'] ?? 0) > time() ? $claims : null;
    }

    private static function key(): string
    {
        return (string) config('collab.ticket_secret') ?: throw new RuntimeException('COLLAB_TICKET_SECRET is not set');
    }

    private static function b64(string $raw): string
    {
        return rtrim(strtr(base64_encode($raw), '+/', '-_'), '=');
    }
}
