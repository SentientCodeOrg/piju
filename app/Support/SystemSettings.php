<?php

namespace App\Support;

use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Key/value settings that belong to the product, not to a workspace.
 *
 * The sibling of {@see Settings}, which is tenant-scoped and answers for the
 * workspace the connection is acting in. This one answers the same for
 * everybody and for every process — a request in any workspace, a console
 * command with no workspace at all — because the table behind it is not
 * under row-level security (see `Rls::UNPROTECTED` for the reasoning).
 *
 * ⚠️ FOR THE PRODUCT'S OWN FACTS ONLY. Anything a workspace could want set
 * differently from its neighbour belongs in {@see Settings}. Today that leaves
 * one thing here: the tasks mailbox and the poller's bookkeeping on it.
 */
final class SystemSettings
{
    /** @var array<string, string|null> */
    private static array $cache = [];

    public static function get(string $key, mixed $default = null): mixed
    {
        if (array_key_exists($key, self::$cache)) {
            return self::$cache[$key] ?? $default;
        }

        try {
            $value = DB::table('system_settings')->where('setting_key', $key)->value('setting_value');
        } catch (Throwable) {
            return $default;                       // no table yet: behave like Settings does
        }

        self::$cache[$key] = $value;

        return $value ?? $default;
    }

    public static function set(string $key, string $value): bool
    {
        try {
            DB::table('system_settings')->updateOrInsert(
                ['setting_key' => $key],
                ['setting_value' => $value, 'updated_at' => now()],
            );
        } catch (Throwable) {
            return false;
        }

        self::$cache[$key] = $value;

        return true;
    }

    /** Drop the memo — between tests, and after a write made elsewhere. */
    public static function clearCache(): void
    {
        self::$cache = [];
    }
}
