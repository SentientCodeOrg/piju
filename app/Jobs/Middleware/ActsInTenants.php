<?php

namespace App\Jobs\Middleware;

use App\Services\TaskAccessService;
use App\Support\Tenancy\TenantContext;
use Closure;

/**
 * Give a queued job the tenant context a request would have had.
 *
 * ⚠️ A JOB HAS NO REQUEST, SO NO `SetTenantContext`, SO NO `app.tenant_ids`.
 * Under `FORCE ROW LEVEL SECURITY` every read inside it matched nothing and
 * nothing errored: `TaskAccessService::canView()` answered false for every
 * recipient, and every task email and push from 2026-09-01 was dropped as
 * "recipient can no longer read the space" — logged at info, marked DONE.
 * The same blindness {@see \App\Console\TenantAwareCommand} exists for.
 *
 * ⚠️ RESTORED, NOT CLEARED — {@see TenantContext::snapshot()} — for the reason
 * {@see TenantContext::eachTenant()} gives: the worker keeps one connection
 * across jobs, so the context must not outlive the job — but a `sync` dispatch
 * runs in the CALLER's process, where a bare clear() would blind the rest of
 * that request.
 */
final class ActsInTenants
{
    /**
     * @param array<int,int> $tenantIds
     */
    private function __construct(
        private array $tenantIds,
        private ?int $active,
        private ?int $userId
    ) {
    }

    /** Everything this person may read — memberships from `tenant_users`, as a request gets. */
    public static function forUser(int $userId): self
    {
        return new self(TenantContext::membershipsFor($userId), null, $userId);
    }

    /** One workspace, for a job about a row rather than a person — as {@see TenantContext::eachTenant()} does. */
    public static function forTenant(int $tenantId): self
    {
        return new self([$tenantId], $tenantId, null);
    }

    public function handle(object $job, Closure $next): mixed
    {
        $restore = TenantContext::snapshot();

        TenantContext::apply($this->tenantIds, $this->active, $this->userId);
        $this->flushAccess();

        try {
            return $next($job);
        } finally {
            TenantContext::restore($restore);
            $this->flushAccess();
        }
    }

    /**
     * ⚠️ THE ROSTERS OUTLIVE THE JOB WITHOUT THIS. `HostDirectory` is a
     * singleton that memoises each workspace's people, and a worker lives for
     * an hour: somebody invited after the first job would be refused every
     * notification until the restart. `SetTenantContext` flushes for the same
     * reason on every request; `TaskAccessService::flush()` reaches the
     * directory too.
     */
    private function flushAccess(): void
    {
        app(TaskAccessService::class)->flush();
    }
}
