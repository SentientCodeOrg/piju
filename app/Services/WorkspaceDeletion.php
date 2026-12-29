<?php

namespace App\Services;

use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Winding a workspace up, and the week in which that can be taken back.
 *
 * ⚠️ THE BUTTON DOES NOT DELETE. Every one of the 34 tenant tables carries
 * `ON DELETE CASCADE` from `tenants`, so removing the row takes every board,
 * task, comment, attachment row, team and invitation with it in one statement —
 * and nothing anywhere in this product can put any of it back. So pressing
 * "Delete this workspace" writes a DATE, the workspace carries on working
 * exactly as it did, a banner says when it goes, and any of its admins can
 * clear it. {@see \App\Console\Commands\PurgeWorkspaces} is the only code
 * that ever issues the DELETE.
 *
 * ⚠️ AND IT IS NOT A SOFT DELETE. Nothing filters on `delete_after`, no policy
 * reads it and no list hides a row because of it. A workspace that half
 * works is a state nobody can reason about — people would keep filing work into
 * it and it would keep looking fine. It is either fully here or it is gone.
 *
 * ⚠️ THE DELETE ITSELF IS FILTERED BY ROW-LEVEL SECURITY, which AGENTS.md names
 * as its own trap: `DELETE FROM tenants` with no context deletes nothing and
 * reports `DELETE 0` while the rows sit there. So {@see purge()} sets the
 * context to the one workspace first and then PROVES the row is gone, past
 * the cache and through a fresh read.
 */
final class WorkspaceDeletion
{
    /** How long an admin has to change their mind. */
    public const GRACE_DAYS = 7;

    /**
     * What this process has already looked up, keyed by tenant.
     *
     * The banner asks on every page load; the answer is one indexed row and is
     * the same for the whole request.
     *
     * @var array<int, Carbon|null>
     */
    private static array $memo = [];

    /**
     * Start the clock.
     *
     * @param int $tenantId
     * @return Carbon When it may be purged.
     */
    public function schedule(int $tenantId): Carbon
    {
        $when = Carbon::now()->addDays(self::GRACE_DAYS);

        TenantContext::actIn($tenantId);

        DB::table('tenants')->where('id', $tenantId)->update([
            'delete_after' => $when,
            'updated_at' => now(),
        ]);

        unset(self::$memo[$tenantId]);

        return $when;
    }

    /** Take it back. Any admin of the workspace may, at any point before the purge. */
    public function cancel(int $tenantId): void
    {
        TenantContext::actIn($tenantId);

        DB::table('tenants')->where('id', $tenantId)->update([
            'delete_after' => null,
            'updated_at' => now(),
        ]);

        unset(self::$memo[$tenantId]);
    }

    /**
     * When this workspace is due to go, if it is.
     *
     * @param int $tenantId
     * @return Carbon|null
     */
    public function dueFor(int $tenantId): ?Carbon
    {
        if ($tenantId === 0) {
            return null;
        }

        if (array_key_exists($tenantId, self::$memo)) {
            return self::$memo[$tenantId];
        }

        $value = DB::table('tenants')->where('id', $tenantId)->value('delete_after');

        return self::$memo[$tenantId] = $value === null ? null : Carbon::parse($value);
    }

    /**
     * Every workspace whose deadline has passed.
     *
     * ⚠️ OVER `pgsql_reporting`, WHICH IS THE ONLY ROLE THAT CAN SEE THEM ALL.
     * There is no request and therefore no context, so the same query on the
     * application connection returns nothing — and nothing is not an error, it
     * is a purge that reports "0 workspaces" for ever. The rule
     * {@see TenantContext::eachTenant()} states at length.
     *
     * @param Carbon|null $now
     * @return array<int, object> `id`, `name` and `delete_after`.
     */
    public function due(?Carbon $now = null): array
    {
        return DB::connection('pgsql_reporting')
            ->table('tenants')
            ->whereNotNull('delete_after')
            ->where('delete_after', '<=', $now ?? Carbon::now())
            ->orderBy('id')
            ->get(['id', 'name', 'delete_after'])
            ->all();
    }

    /**
     * Actually remove one workspace, and prove it is gone.
     *
     * ⚠️ THE CONTEXT IS SET TO THIS WORKSPACE ALONE, and that is not
     * bookkeeping. `tenants` is protected on its own `id`, so the DELETE policy
     * is `USING (id = ANY (app.tenant_ids))`: with no context the statement
     * matches nothing, succeeds, and reports `DELETE 0` — a purge that ran
     * cleanly and did nothing, which is the exact failure AGENTS.md warns about
     * for erasure.
     *
     * ⚠️ THE CASCADE IS NOT FILTERED, and it is worth stating because the rest
     * of this file is about statements that are. Postgres applies referential
     * actions with row security off, so the 34 child tables are cleared in full
     * rather than narrowed to whatever the context could see — which is the
     * behaviour this depends on and the reason a partial purge is not a thing
     * that can happen here.
     *
     * @param int $tenantId
     * @return bool Whether the row went.
     * @throws \RuntimeException When the row survives the statement.
     */
    public function purge(int $tenantId): bool
    {
        $restore = TenantContext::current();

        try {
            TenantContext::apply([$tenantId], $tenantId);

            $deleted = DB::table('tenants')->where('id', $tenantId)->delete();
        } finally {
            $restore['ids'] === []
                ? TenantContext::clear()
                : TenantContext::apply($restore['ids'], $restore['active']);
        }

        unset(self::$memo[$tenantId]);

        // ⚠️ PROVED PAST THE POLICIES, the posture `TenantSpan::erase()` takes
        // about the same class of work. A `DELETE 0` is silent, and a purge
        // that reports success over a row still sitting there would be
        // discovered by nobody: the workspace was on its way out, so nobody
        // is watching for it.
        $survives = DB::connection('pgsql_reporting')
            ->table('tenants')
            ->where('id', $tenantId)
            ->exists();

        if ($survives) {
            throw new \RuntimeException(
                "Workspace {$tenantId} survived its purge. The DELETE reported {$deleted} row(s); "
                . 'the row is still readable over the reporting connection.'
            );
        }

        return $deleted > 0;
    }

    /** Drop what this process looked up. For tests, and for a command sweeping many. */
    public static function forget(): void
    {
        self::$memo = [];
    }
}
