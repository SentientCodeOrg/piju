<?php

namespace App\Support\Tenancy;

/**
 * A page-level narrowing to one workspace — a filter, never a guard.
 *
 * ⚠️ PRESENTATION ONLY. Row-level security decides what a person may read;
 * this decides what one page SHOWS out of that, the way `?workspace=` on a list
 * does. It exists because the Home page is built from a dozen reads that all
 * go through the `visibleTo()` scopes, and every one of those asks
 * `TaskAccessService::visibleSpaceIds()` for the set of boards — so narrowing
 * that set narrows the whole page in one place, rather than threading a
 * tenant through twelve service methods.
 *
 * ⚠️ REQUEST-SCOPED AND CLEARED IN A `finally`. It is a static, so a test
 * process would carry it between tests, and a worker would carry it into
 * the next request, if anything set it without unsetting it.
 */
final class Lens
{
    private static ?int $tenant = null;

    public static function narrow(?int $tenantId): void
    {
        self::$tenant = $tenantId !== null && $tenantId > 0 ? $tenantId : null;
    }

    public static function current(): ?int
    {
        return self::$tenant;
    }

    public static function clear(): void
    {
        self::$tenant = null;
    }
}
