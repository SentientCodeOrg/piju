<?php

namespace App\Support\Tenancy;

use App\Services\TaskAccessService;
use Closure;
use Illuminate\Support\Facades\DB;

/**
 * Run a read as one workspace, over the reporting role.
 *
 * ⚠️ FOR THE SYSTEM SECTION AND NOTHING ELSE. A superadmin's own connection
 * reads the workspaces they belong to — a page built on it would describe
 * the reader's memberships and call it the product. `piju_reporting` reads
 * every tenant and cannot write, which is the exact shape of a report about
 * a workspace the reader is not in.
 *
 * ⚠️ HOW IT WORKS, BECAUSE IT IS A TRICK. Every query in a report goes through
 * the default connection and asks `app.tenant_id` for which workspace it
 * is about (`TaskUsageReport::tenant()`, `Directory::tenant()`, `Settings`).
 * For the length of the closure the DEFAULT connection is the reporting one,
 * with those two variables set on it to the workspace asked for — so the
 * same code that answers "this workspace" for a member answers it for any
 * workspace here, and every `WHERE tenant_id = …` the report already
 * carries is what narrows it. Restored in a `finally`, so nothing after the
 * closure runs on a role that cannot write.
 *
 * ⚠️ A WRITE INSIDE THE CLOSURE FAILS LOUDLY, by construction: the role has no
 * INSERT, UPDATE or DELETE. That is the guarantee, not a convention.
 *
 * ⚠️ AND EVERY MEMO IS DROPPED ON THE WAY IN AND ON THE WAY OUT, which is the
 * half of the trick that was missing. Moving the default connection moves what
 * the queries SEE; it does not move what the request has already ANSWERED and
 * kept. {@see \App\Services\TaskAccessService} is scoped to the request and
 * memoises the roster — keyed by {@see TenantContext::active()}, which reads
 * what this process last WROTE to the `pgsql` connection and therefore does not
 * move when the closure does. So the second workspace reported in one
 * process was served the FIRST one's roster under a key that had not changed:
 * `/system/usage?workspace=<beta>` drew Beta in the masthead, Beta in the
 * picker, and Alpha's people in the table — with Beta's own admins missing,
 * because the page's people list is that roster plus whoever has a trace on
 * Beta's boards, and a workspace with no boards has only the roster.
 *
 * Flushing on the way OUT matters as much: the roster resolved in here is about
 * a workspace the reader is very likely not in, and it must not be the
 * answer to "who are my colleagues" for the rest of the request.
 *
 * ⚠️ THE `workspaces()` LIST THAT LIVED HERE IS NOW
 * {@see \App\Services\WorkspacePicker}, and the move was not tidying. It
 * was `SELECT name FROM tenants ORDER BY name` with no bound, drawn as one
 * `<option>` per row — and a tenant is created by every REGISTRATION, not by
 * every customer, so that list grew with the user table. The picker filters by
 * tier, searches, and caps what it offers.
 *
 * @template T
 * @param int $tenantId The workspace the read is about.
 * @param Closure(): T $read
 * @return T
 */
final class Reporting
{
    public const CONNECTION = 'pgsql_reporting';

    public static function asWorkspace(int $tenantId, Closure $read): mixed
    {
        $was = DB::getDefaultConnection();
        $reporting = DB::connection(self::CONNECTION);

        // Nothing memoised out there is about the workspace asked for here.
        app(TaskAccessService::class)->flush();

        // Both variables: the report narrows on the active one, and any read
        // that spans memberships (there are none on this role, but the code
        // asks) sees exactly this workspace.
        $reporting->statement("SELECT set_config('app.tenant_ids', ?, false)", [(string) $tenantId]);
        $reporting->statement("SELECT set_config('app.tenant_id', ?, false)", [(string) $tenantId]);

        DB::setDefaultConnection(self::CONNECTION);

        try {
            return $read();
        } finally {
            DB::setDefaultConnection($was);
            $reporting->statement("SELECT set_config('app.tenant_ids', '', false)");
            $reporting->statement("SELECT set_config('app.tenant_id', '0', false)");

            // And nothing answered in there is about the reader's own.
            app(TaskAccessService::class)->flush();
        }
    }
}
