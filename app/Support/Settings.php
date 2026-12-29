<?php

namespace App\Support;

use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Key-value settings, per tenant.
 *
 * Replaces Sentient OS's `SentientOS\Core\Config`, keeping its exact API so the
 * moved code needed no call-site changes — `get`, `set`, `getMultiple`,
 * `prime`, `clearCache`.
 *
 * ⚠️ THESE ARE TENANT-SCOPED, WHICH THE ORIGINAL WAS NOT. A mailbox, a Google
 * connection and an AI cap all belong to one workspace, and the cap is a
 * billing lever. So the table carries a `tenant_id` and a policy, and a console
 * command reading settings needs a tenant context like anything else — see
 * {@see \App\Console\TenantAwareCommand}.
 *
 * ⚠️ THE CACHE IS PER TENANT TOO. Keying it on the setting alone would serve one
 * workspace's mailbox password to the next request in another.
 *
 * ⚠️ AND SO IS EVERY QUERY, WHICH IS NOT THE SAME THING AND WAS MISSED. The
 * comment above guarded the PHP cache and left the SQL unguarded, on the belief
 * that row-level security narrows a read to the active workspace. IT DOES
 * NOT. The SELECT policy is `tenant_id = ANY (app.tenant_ids)` — the caller's
 * whole membership list — because a person in two workspaces is meant to see
 * both workspaces' spaces in one place. Reads SPAN; only writes land in the
 * active tenant.
 *
 * So `where('setting_key', $key)` matched a row per workspace and `value()`
 * returned whichever Postgres happened to yield first. For an admin in two
 * workspaces that is a NON-DETERMINISTIC answer to "what is this
 * workspace's IMAP password / API key / spending cap" — the same input
 * serving a different workspace's secret on different requests, with no
 * error and no log line. `set()` was always correct: a write carries tenant_id
 * because it has to.
 *
 * Every read below therefore names the tenant itself. With no context the
 * active tenant is 0, which matches nothing and yields the caller's default —
 * the right failure, and the one a command gets before it enters eachTenant().
 */
final class Settings
{
    /** @var array<string, array<string, string|null>> tenant => key => value */
    private static array $cache = [];

    private static function tenant(): string
    {
        try {
            return (string) DB::selectOne(
                "SELECT coalesce(current_setting('app.tenant_id', true), '0') AS t"
            )->t;
        } catch (Throwable) {
            return '0';
        }
    }

    /** @param array<int,string> $keys */
    public static function prime(array $keys): void
    {
        $tenant = self::tenant();
        $rows = DB::table('settings')
            ->where('tenant_id', $tenant)
            ->whereIn('setting_key', $keys)
            ->pluck('setting_value', 'setting_key');

        foreach ($keys as $key) {
            self::$cache[$tenant][$key] = $rows[$key] ?? null;
        }
    }

    public static function get(string $key, mixed $default = null): mixed
    {
        $tenant = self::tenant();

        if (array_key_exists($key, self::$cache[$tenant] ?? [])) {
            return self::$cache[$tenant][$key] ?? $default;
        }

        try {
            $value = DB::table('settings')
                ->where('tenant_id', $tenant)
                ->where('setting_key', $key)
                ->value('setting_value');
        } catch (Throwable) {
            return $default;                       // no table yet: behave like the original
        }

        self::$cache[$tenant][$key] = $value;

        return $value ?? $default;
    }

    public static function set(string $key, string $value): bool
    {
        $tenant = (int) self::tenant();

        if ($tenant === 0) {
            return false;                          // no context: refuse rather than write nowhere
        }

        try {
            DB::table('settings')->updateOrInsert(
                ['tenant_id' => $tenant, 'setting_key' => $key],
                ['setting_value' => $value, 'updated_at' => now()],
            );
        } catch (Throwable) {
            return false;
        }

        self::$cache[(string) $tenant][$key] = $value;

        return true;
    }

    /**
     * @param  array<string, mixed> $keysWithDefaults
     * @return array<string, mixed>
     */
    public static function getMultiple(array $keysWithDefaults): array
    {
        self::prime(array_keys($keysWithDefaults));

        $out = [];
        foreach ($keysWithDefaults as $key => $default) {
            $out[$key] = self::get($key, $default);
        }

        return $out;
    }

    public static function clearCache(): void
    {
        self::$cache = [];
    }

    public static function isUsable(): bool
    {
        try {
            DB::table('settings')->limit(1)->exists();

            return true;
        } catch (Throwable) {
            return false;
        }
    }
}
