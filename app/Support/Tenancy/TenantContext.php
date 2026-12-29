<?php

namespace App\Support\Tenancy;

use Illuminate\Support\Facades\DB;
use InvalidArgumentException;
use RuntimeException;
use Throwable;

/**
 * The one place `app.tenant_ids` is written.
 *
 * ⚠️ MEMBERSHIP IS READ FROM THE DATABASE, NEVER FROM THE REQUEST. Postgres
 * believes this variable absolutely: set it to a tenant you do not belong to
 * and that tenant's rows come back. It is the entire blast radius of the
 * isolation model, so it gets one code path and a test proving a forged value
 * is ignored.
 *
 * ⚠️ SESSION SCOPE, NOT `SET LOCAL` — AND THE REASON IS A TRAP.
 * `SET LOCAL` (and `set_config(..., true)`) is a NO-OP OUTSIDE A TRANSACTION:
 *
 *     WARNING:  SET LOCAL can only be used in transaction blocks
 *
 * A web request is not in a transaction, but `RefreshDatabase` puts every test
 * in one. So the transaction-local form passes the entire suite and then shows
 * an EMPTY APPLICATION in production, because nothing was ever set. Session
 * scope works in both.
 *
 * The cost of session scope is that the value outlives the request on a reused
 * connection — and PHP-FPM reuses one. {@see apply()} and {@see clear()} are
 * therefore called UNCONDITIONALLY on every request by
 * {@see \App\Http\Middleware\SetTenantContext}, so a stale value is always
 * overwritten rather than inherited. If a transaction-mode pooler is ever
 * added, this needs revisiting together with the pooler's reset behaviour.
 */
final class TenantContext
{
    /**
     * What this process last WROTE to the connection.
     *
     * ⚠️ A CACHE OF OUR OWN WRITES, NOT A CACHE OF THE DATABASE. Every value
     * `app.tenant_ids` and `app.tenant_id` can hold is put there by one of the
     * three methods below, so this is the same fact rather than a copy of it —
     * and {@see current()} still reads Postgres, so anything that wants the
     * truth asks for it.
     *
     * It exists because {@see actIn()} is now called on every task and space
     * resolution — the two controller seams, the API's two, and once per task
     * inside a bulk apply — and its common case is "already the right
     * workspace, do nothing". Answering that from a round trip made the
     * cheapest possible outcome the most expensive part of it.
     *
     * ⚠️ RESET ON EVERY apply() AND clear(), which `SetTenantContext` calls
     * unconditionally on every request, so a reused PHP-FPM worker cannot
     * carry one person's answer into the next person's request.
     *
     * @var array{ids: array<int,int>, active: int}|null
     */
    private static ?array $written = null;

    /**
     * The active workspace as {@see apply()} set it — the one the request
     * ARRIVED acting in, before any row moved the connection.
     *
     * ⚠️ WHAT EVERY ROUTE MIDDLEWARE ANSWERED ABOUT. `tenant.admin` runs
     * before the controller and asks about the active workspace at that
     * moment, which is this. A view is drawn AFTER the controller's
     * {@see actIn()}, so a gate in a view that asked {@see active()} was
     * asking about the row on screen and offering links whose destination
     * would answer for the session's workspace — a 403 behind a link drawn
     * precisely to avoid one. {@see applied()} is the view's way of asking
     * the middleware's question.
     */
    private static int $applied = 0;

    /**
     * ⚠️ AND `app.user_id`, WHICH IS NOT A THIRD WAY TO SCOPE A READ. No policy
     * asks it and none may: isolation is the membership list, and a per-user
     * clause in a tenant policy would be a second answer to a question that has
     * one. It exists for exactly one reader — the pin trigger, which has to know
     * whether the workspace a row is LEAVING is the mover's own personal one,
     * and cannot ask PHP. See {@see Rls::definePinFunction()}.
     *
     * ⚠️ OMITTING IT IS FAIL-CLOSED, deliberately. A caller that applies a
     * context without naming a person — the scheduler, a console sweep, a
     * publication rendering as its publisher — leaves it `0`, and `0` matches no
     * `personal_for_user_id`, so the pin stays absolute for them. That is the
     * right default for every path that is not a signed-in person acting.
     *
     * @param array<int,int> $memberships Tenants this user belongs to.
     * @param int|null       $active      The one they are acting in.
     * @param int|null       $userId      Who they are, for the pin trigger alone.
     */
    public static function apply(array $memberships, ?int $active = null, ?int $userId = null): void
    {
        $memberships = array_values(array_unique(array_map('intval', $memberships)));
        $active = (int) ($active ?? ($memberships[0] ?? 0));

        if ($active !== 0 && !in_array($active, $memberships, true)) {
            throw new InvalidArgumentException(
                "Active tenant {$active} is not among this user's memberships."
            );
        }

        // set_config() takes bindings; string interpolation into SET does not.
        DB::statement("SELECT set_config('app.tenant_ids', ?, false)", [implode(',', $memberships)]);
        DB::statement("SELECT set_config('app.tenant_id', ?, false)", [(string) $active]);
        DB::statement("SELECT set_config('app.user_id', ?, false)", [(string) ((int) $userId)]);

        self::$written = ['ids' => $memberships, 'active' => $active];
        self::$applied = $active;

        // ⚠️ THE ROLE CACHE GOES WITH IT. Whoever this request is about, it is
        // not whoever the last one on this worker was — and TenantRole memoises
        // by (tenant, user), which survives a change of person on its own.
        TenantRole::forget();
    }

    /**
     * Act inside the workspace the row being worked on belongs to.
     *
     * ⚠️ THIS IS WHAT MAKES A SECOND WORKSPACE WRITABLE, and it is a
     * narrower change than relaxing the policies. Reads span every membership,
     * so somebody in three workspaces SEES all three; every write is checked
     * against the ACTIVE one alone, so two of the three answered `42501 new row
     * violates row-level security policy` — a 500 under a tick box that springs
     * back. The session cannot know which workspace a request is about. The
     * row can, and the row is resolved before anything is written to it.
     *
     * ⚠️ IT IS NOT ENOUGH TO RELAX THE UPDATE POLICY, and that is the reason
     * this exists instead. Completing a task is one UPDATE and then two
     * INSERTs — the activity row and the bell row — and NOTHING in this
     * application passes `tenant_id` on a write: all 224 raw builder calls take
     * it from the column DEFAULT, which is the active tenant. Widen the UPDATE
     * check alone and finishing another workspace's task succeeds while
     * filing its history and its notification under THIS one. A loud refusal
     * would have become a silent mis-filing, which is the worse of the two.
     * Moving the active tenant moves the default with it, so the parent and
     * every child it writes land in one workspace by construction.
     *
     * ⚠️ THE MEMBERSHIP LIST IS NOT WIDENED, ONLY THE POINTER INTO IT. This
     * refuses a tenant that is not already in `app.tenant_ids` — which is read
     * from `tenant_users` and never from the request — so the most this can do
     * is move somebody between workspaces they are already in. A row whose
     * tenant is outside that list was unreadable in the first place.
     *
     * @param int $tenantId The tenant of the row about to be worked on.
     * @return void
     */
    public static function actIn(int $tenantId): void
    {
        $context = self::$written ?? self::current();

        if ($tenantId === 0 || $tenantId === $context['active']) {
            return;
        }

        if (!in_array($tenantId, $context['ids'], true)) {
            return;
        }

        DB::statement("SELECT set_config('app.tenant_id', ?, false)", [(string) $tenantId]);

        self::$written = ['ids' => $context['ids'], 'active' => $tenantId];
    }

    /**
     * The workspace writes land in right now.
     *
     * Answered from what this process last wrote — the same fact the
     * connection holds, without the round trip — so a cache that depends on
     * the active workspace can be keyed by it cheaply. {@see actIn()} moves
     * it per row, which is exactly why such a cache cannot be keyed by the
     * request.
     *
     * @return int 0 when nobody is signed in.
     */
    public static function active(): int
    {
        return (self::$written ?? self::current())['active'];
    }

    /**
     * The workspace the request arrived acting in — the session's, as
     * {@see apply()} set it — unmoved by any {@see actIn()} since.
     *
     * @return int 0 when nobody is signed in.
     */
    public static function applied(): int
    {
        return self::$applied;
    }

    /** A request with no authenticated user must see nothing, not whatever was left over. */
    public static function clear(): void
    {
        DB::statement("SELECT set_config('app.tenant_ids', '', false)");
        DB::statement("SELECT set_config('app.tenant_id', '0', false)");
        DB::statement("SELECT set_config('app.user_id', '0', false)");

        self::$written = ['ids' => [], 'active' => 0];
        self::$applied = 0;

        TenantRole::forget();
    }

    /** @return array{ids: array<int,int>, active: int} What the connection currently believes. */
    public static function current(): array
    {
        $row = DB::selectOne(
            "SELECT coalesce(current_setting('app.tenant_ids', true), '') AS ids,
                    coalesce(current_setting('app.tenant_id',  true), '0') AS active"
        );

        return [
            'ids' => $row->ids === '' ? [] : array_map('intval', explode(',', $row->ids)),
            'active' => (int) $row->active,
        ];
    }

    /**
     * Everything {@see restore()} needs to put a context back as it was.
     *
     * ⚠️ NOT JUST {@see current()}. Re-applying ids and active alone writes
     * `app.user_id = 0`, so the pin trigger fails closed on the caller's next
     * move, and makes {@see applied()} answer with wherever `actIn()` had
     * moved to rather than where the request arrived.
     *
     * @return array{ids: array<int,int>, active: int, applied: int, user: int}
     */
    public static function snapshot(): array
    {
        $user = DB::selectOne("SELECT coalesce(nullif(current_setting('app.user_id', true), ''), '0') AS id");

        return self::current() + ['applied' => self::$applied, 'user' => (int) $user->id];
    }

    /** @param array{ids: array<int,int>, active: int, applied: int, user: int} $snapshot From {@see snapshot()}. */
    public static function restore(array $snapshot): void
    {
        if ($snapshot['ids'] === []) {
            self::clear();

            return;
        }

        $applied = in_array($snapshot['applied'], $snapshot['ids'], true) ? $snapshot['applied'] : null;

        self::apply($snapshot['ids'], $applied, $snapshot['user']);
        self::actIn($snapshot['active']);
    }

    /**
     * Run one piece of work inside every workspace in turn.
     *
     * ⚠️ THE LOOP THAT HAS TO BE WRITTEN THE SAME WAY EVERY TIME. There is no
     * context outside a request, so anything that touches tenant data from a
     * command, a job or a migration has to set one — per workspace, because
     * a write lands in the ACTIVE one. Getting it wrong does not fail: under
     * `FORCE ROW LEVEL SECURITY` every statement matches nothing, the run
     * reports success, and the work silently did not happen. A data migration
     * shipped exactly that.
     *
     * ⚠️ AND THE CONTEXT IS RESTORED, NOT CLEARED. Under `schedule:run` the two
     * are the same act; `Artisan::call()` from a test or a request runs in the
     * CALLER's process, where an unconditional clear destroys the context they
     * were working in and every read afterwards sees an empty database.
     *
     * ⚠️ AND IT REFUSES TO GUESS WHEN IT CANNOT ASK. The tenant list needs a
     * role that reads across workspaces, and an instance whose reporting
     * credentials are unset cannot produce one — which is not the same fact as
     * "there are no workspaces", though both would leave this loop doing
     * nothing. The first throws; the second returns. Swallowing the difference
     * is how the silent no-op comes back.
     *
     * ⚠️ THE WHOLE ROW IS HANDED OVER, NOT THE ID. Six commands print the
     * workspace's NAME as they sweep it — `— Acme Ltd` — and a loop that
     * answered with an id would make each of them fetch the row again, over a
     * connection they would have to know to use. It is one `select *` either
     * way.
     *
     * @param callable $work Given the tenant row, inside that tenant's context.
     * @return int How many workspaces it ran in.
     * @throws RuntimeException When the tenant list cannot be read at all.
     */
    public static function eachTenant(callable $work): int
    {
        try {
            $tenants = DB::connection(self::READER)
                ->table('tenants')
                ->orderBy('id')
                ->get();
        } catch (Throwable $e) {
            throw new RuntimeException(
                'Cannot list workspaces over the `' . self::READER . '` connection, so this '
                . 'work cannot be done in any of them. Configure DB_REPORTING_USERNAME and '
                . 'DB_REPORTING_PASSWORD. (' . $e->getMessage() . ')',
                0,
                $e
            );
        }

        if ($tenants->isEmpty()) {
            return 0;
        }

        $restore = self::snapshot();

        try {
            foreach ($tenants as $tenant) {
                self::apply([(int) $tenant->id], (int) $tenant->id);
                $work($tenant);
            }
        } finally {
            self::restore($restore);
        }

        return $tenants->count();
    }

    /**
     * The one connection that reads across workspaces.
     *
     * `piju_app` cannot list them — that is the whole point of it — and the
     * provisioning role is granted `tenants` but is the signup path's, not a
     * reader's.
     */
    private const READER = 'pgsql_reporting';

    /**
     * Memberships, from `tenant_users`.
     *
     * Read over the reporting connection because `tenant_users` is itself
     * tenant-scoped: querying it through the application role before a context
     * exists returns nothing, which would make every user a member of nothing.
     *
     * ⚠️ AND A SUSPENDED MEMBERSHIP IS NOT ONE. This `whereNull` is the WHOLE
     * enforcement of suspension, and it is here rather than on any screen for
     * the reason AGENTS.md gives about isolation generally: a suspended person
     * is simply not in the list Postgres is handed, so every policy in the
     * database refuses that workspace's rows to them without one page,
     * controller or service having to remember to ask. The alternative — a
     * check somewhere in the access service — is a check that exists in one
     * place and is needed in two hundred.
     *
     * ⚠️ THE ROW IS STILL THERE, which is what makes unsuspending exact. Their
     * teams, their roles and their board grants are untouched, so lifting a
     * suspension puts somebody back precisely where they were rather than
     * approximately. It also means they still hold their SEAT — a seat is
     * counted off `team_members` — which the roster says out loud.
     *
     * ⚠️ AND THE ROSTER DELIBERATELY DOES NOT USE THIS. `WorkspaceRoster::of()`
     * reads `tenant_users` directly, so an admin can SEE the person they
     * suspended and lift it again. A screen that hid them would be a state with
     * no way out of it.
     *
     * @return array<int,int>
     */
    public static function membershipsFor(int $userId): array
    {
        return DB::connection('pgsql_reporting')
            ->table('tenant_users')
            ->where('user_id', $userId)
            ->whereNull('suspended_at')
            ->orderBy('tenant_id')
            ->pluck('tenant_id')
            ->map('intval')
            ->all();
    }
}
