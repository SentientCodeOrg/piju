<?php

namespace App\Services;

use App\Models\AppleGrant;
use App\Services\Auth\Social\AppleProvider;
use App\Support\Tenancy\Reporting;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantSpan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use RuntimeException;

/**
 * Ending an account: the person's own rows, everywhere they are.
 *
 * ⚠️ THE DANGEROUS FAILURE HERE RUNS WITH A **CORRECT** TENANT CONTEXT, and
 * AGENTS.md names it as the one operation where partial-but-plausible beats
 * failing. A purge built on `DELETE .. WHERE user_id = ?` — which is exactly
 * what it looks like when the only scope was ever "the whole database" — is
 * silently narrowed by row-level security to the ACTIVE tenant. Rows really are
 * deleted, so the count is non-zero and every blindness check passes. The
 * person is erased from the workspace whose admin pressed the button and
 * left intact in every other one. Nobody reports it: the only person who would
 * look is the one who asked to be forgotten.
 *
 * So the work goes through {@see TenantSpan}, which visits every tenant and
 * then proves, past every policy, that nothing survives.
 *
 * ⚠️ AND "EVERY TENANT" IS NOT THE MEMBERSHIP LIST. A row outlives the
 * membership that made it — being taken out of a workspace deletes the seat and
 * leaves the work — so the span is handed {@see tenantsHolding()} as well, and
 * the erasure goes wherever a column still names the person. The version that
 * spanned `tenant_users` alone was measured in production on 2026-09-04:
 * everything the account had made stayed put, and the 500 arrived after the
 * account row had already gone.
 *
 * ⚠️ EVERY WRITE IS ON THE APPLICATION CONNECTION, UNDER THE POLICIES. Not
 * `pgsql_provisioning`, which is granted `SELECT, INSERT, UPDATE` on these three
 * tables and deliberately no DELETE — its whole job is signup, "the first
 * membership and nothing else". A deletion is not signup, and widening that
 * role to reach one is how the narrowest role in the system stops being narrow.
 * `tenant_users` and `tenants` are both tenant-protected, so the context is
 * applied per tenant and the policy passes the row: the same shape
 * {@see WorkspaceDeletion::purge()} already proves out.
 *
 * ⚠️ THE PROOF READS OVER `pgsql_reporting`, because a leftover row in a tenant
 * the actor was never in is invisible to the connection that did the work.
 *
 * ⚠️ RUNNING THE WHOLE THING AS `BYPASSRLS` IS REJECTED ON PURPOSE, and
 * AGENTS.md says why: it would hide the entire erasure path from the isolation
 * suite, and a purge is exactly what that suite should be watching.
 */
final class AccountDeletion
{
    /**
     * Person-columns this class erases itself, rather than through the maps.
     *
     * ⚠️ PUBLIC BECAUSE `PurgeMapGuardTest` WALKS THE WHOLE SCHEMA and would
     * otherwise report these two tables as columns an erasure walks past —
     * which is the opposite of true, and the kind of noise that gets a guard
     * switched off. `invitations` is handled here rather than in the maps
     * because {@see eraseInvitations()} treats its two columns differently and
     * walks the TABLE's workspaces rather than the person's; `tenant_users` is
     * deleted inside the span, one workspace at a time, for the reason
     * {@see eraseRows()} gives.
     *
     * @var array<string, array<int, string>>
     */
    public const ERASED_HERE = [
        'tenant_users' => ['user_id'],
        'invitations' => ['created_by', 'accepted_by'],
    ];

    /**
     * Tables and columns confirmed present, resolved once per run.
     *
     * ⚠️ MEMOISED FOR THE REASON {@see TaskPurgeService::columnExists()} GIVES:
     * `Schema::hasColumn()` queries the information_schema on EVERY call, and
     * the two walks below ask about some forty tables and eighty-five columns
     * apiece. Unmemoised, one erasure spent several hundred round trips on the
     * catalogue before it deleted anything.
     *
     * @var array<string, bool>
     */
    private array $present = [];

    public function __construct(
        private readonly TaskPurgeService $purge,
        private readonly WorkspaceDeletion $workspaces,
    ) {
    }

    /**
     * Every column that names this person, table by table.
     *
     * ⚠️ ONE READING FOR THE THREE CALLERS. {@see prove()} refuses over these,
     * {@see tenantsHolding()} spans the workspaces they name, and
     * {@see \App\Console\Commands\EraseAccount} lists what survives — and a
     * copy of this merge in any one of them goes stale the first time
     * `ERASED_HERE` grows, in the direction that reports success.
     *
     * ⚠️ MERGED, NOT `+`. A table can be in the maps under one column and here
     * under another — `invitations` is in neither map and `tenant_users` is
     * only ever reached by the span — and `+` keeps the left-hand key whole,
     * so the union operator would silently drop the second column.
     *
     * @return array<string, array<int, string>>
     */
    public static function provenColumns(): array
    {
        $tables = TaskPurgeService::personColumns();

        foreach (self::ERASED_HERE + ['users' => ['id']] as $table => $columns) {
            $tables[$table] = array_values(array_unique(array_merge($tables[$table] ?? [], $columns)));
        }

        return $tables;
    }

    /**
     * Why this account may not be ended yet.
     *
     * ⚠️ THE LAST ADMIN OF AN WORKSPACE WITH PEOPLE IN IT IS THE ONE THAT
     * MATTERS. Every route that could appoint another admin carries
     * `tenant.admin`, so a workspace demoted to nobody cannot ever be
     * administered again — its plan cannot change, its roster cannot change,
     * and nobody can be invited or removed. The remedy is on the People page
     * and takes one press, so this refuses and says so rather than quietly
     * stranding a company.
     *
     * ⚠️ AN WORKSPACE WHERE THEY ARE THE ONLY PERSON IS NOT A BLOCKER. There
     * is nobody to strand, and the tenant goes with them — {@see erase()}.
     *
     * @param int $userId
     * @return array<int, string> Workspace names. Empty means "no objection".
     */
    public function blockers(int $userId): array
    {
        $rows = DB::connection(Reporting::CONNECTION)
            ->table('tenant_users as mine')
            ->join('tenants as t', 't.id', '=', 'mine.tenant_id')
            ->where('mine.user_id', $userId)
            ->where('mine.role', 'admin')
            ->whereNull('mine.suspended_at')
            // Another admin, who is not them and is not suspended.
            ->whereNotExists(function ($other) use ($userId): void {
                $other->selectRaw('1')
                    ->from('tenant_users as o')
                    ->whereColumn('o.tenant_id', 'mine.tenant_id')
                    ->where('o.role', 'admin')
                    ->where('o.user_id', '!=', $userId)
                    ->whereNull('o.suspended_at');
            })
            // ⚠️ AND SOMEBODY ELSE IS IN IT. A workspace of one is theirs
            // alone and goes with them; only a company with other people in it
            // can be stranded by this.
            ->whereExists(function ($anybody) use ($userId): void {
                $anybody->selectRaw('1')
                    ->from('tenant_users as a')
                    ->whereColumn('a.tenant_id', 'mine.tenant_id')
                    ->where('a.user_id', '!=', $userId);
            })
            ->orderBy('t.name')
            ->pluck('t.name');

        return $rows->map(static fn ($name): string => (string) $name)->all();
    }

    /**
     * End it: every row of theirs, in every workspace, then the account.
     *
     * ⚠️ IT DOES NOT CHECK {@see blockers()}, and the split is deliberate — the
     * same one {@see TaskPurgeService::purgeUser()} draws. This is what a caller
     * runs once it has decided; a service that refused half-way through would
     * leave the person half-deleted, which is the state this whole class exists
     * to avoid.
     *
     * ⚠️ THE ORDER IS LOAD-BEARING. The product's rows go first, per tenant,
     * while the memberships still exist — `TenantSpan` reads them to know which
     * tenants to visit, so removing them first would leave it nothing to span
     * and the erasure would report success having visited nothing. Then the
     * memberships, then the workspaces that were theirs alone, then the
     * account.
     *
     * @param int $userId
     * @return array{tenants: array<int, int>, workspaces_deleted: array<int, int>}
     */
    public function erase(int $userId): array
    {
        $mine = $this->soleTenantsOf($userId);
        // Read now: the proof runs after `users` has lost the row.
        $email = DB::table('users')->where('id', $userId)->value('email');
        // Read now too: `apple_grants` is swept with the rest of their rows.
        $grants = $this->has('apple_grants') ? AppleGrant::where('user_id', $userId)->get() : [];

        // ⚠️ ONE TRANSACTION ROUND THE ROWS, and `purgeUser()` says why: "NOT
        // WRAPPED IN A TRANSACTION HERE. `AdminUserService::deleteAdmin()`
        // already opens one and this runs inside it." Nothing opened one here,
        // so a deadlock or a refusal part-way left the person deleted in some
        // workspaces and intact in others — with no way to resume, because
        // the next run re-reads memberships that are now partly gone and
        // `TenantSpan` will not revisit what it already cleared.
        //
        // ⚠️ AND THE PROOF IS OUTSIDE IT, WHICH IS NOT A COMPROMISE BUT THE ONLY
        // ORDER THAT WORKS. The proof reads over `pgsql_reporting` — a separate
        // connection, and AGENTS.md is explicit that separate transactions
        // against one database cannot see each other's uncommitted rows. Run
        // inside, it reads the pre-transaction world and reports every row it
        // just deleted as a survivor. So the writes commit, and then the
        // tripwire fires: it still refuses to report success over a leftover,
        // which is the property that matters.
        $visited = DB::transaction(fn (): array => $this->eraseRows($userId));

        // ⚠️ SIGN IN WITH APPLE IS REVOKED ONCE THE ROWS HAVE COMMITTED, so a
        // rolled-back erasure leaves the person's Apple link intact. Best
        // effort — App Store 5.1.1(v) — and never a reason to keep the account.
        app(AppleProvider::class)->revoke($grants);

        // ⚠️ AFTER THE COMMIT FOR THE SAME REASON. {@see WorkspaceDeletion::purge()}
        // carries a proof of its own, over that same reporting connection, so
        // calling it inside the transaction fails on a row it has just removed.
        $deleted = [];

        foreach ($mine as $tenantId) {
            // ⚠️ THE ESTABLISHED PURGE, NOT A DELETE OF OUR OWN. It applies the
            // context, restores whatever was there, and proves past the
            // policies that the row is gone — a `DELETE 0` under the wrong
            // context is silent, and nobody is watching a workspace that
            // was on its way out.
            $this->workspaces->purge($tenantId);
            $deleted[] = $tenantId;
        }

        $this->prove($userId, is_string($email) ? $email : null);

        return ['tenants' => $visited, 'workspaces_deleted' => $deleted];
    }

    /**
     * Every row of theirs, in every workspace, and the account itself.
     *
     * @param int $userId
     * @return array<int, int> The tenants visited.
     */
    private function eraseRows(int $userId): array
    {
        // ⚠️ THROUGH `TenantSpan`, WHICH PROVES IT VISITED EVERY ONE. Neither
        // count nor absence of an error is evidence here: a delete narrowed to
        // the active tenant succeeds, reports rows, and leaves the rest.
        //
        // ⚠️ AND THE MEMBERSHIP GOES INSIDE THE VISIT, WITH THE CONTEXT ALREADY
        // ON IT. `tenant_users` is tenant-protected, so a single sweep after
        // the loop would be narrowed by the policy to whatever tenant the
        // session had ended up in — which is the exact failure this class is
        // built around, one table further along.
        //
        // ⚠️ AND THE LIST IS NOT THE MEMBERSHIPS. A row outlives the membership
        // that made it — {@see tenantsHolding()} — so the span is told about
        // every workspace still holding one, whether or not the person is
        // still in it.
        $visited = TenantSpan::forUser($userId, function (int $tenantId) use ($userId): void {
            $this->purge->purgeUser($userId);

            DB::table('tenant_users')
                ->where('tenant_id', $tenantId)
                ->where('user_id', $userId)
                ->delete();
        }, $this->tenantsHolding($userId));

        // ⚠️ AND ONE PASS WITH NO CONTEXT AT ALL, EVERY TIME. Half of
        // `TaskPurgeService::USER_OWNED_TABLES` is Category C — orgless,
        // unprotected, carrying no `tenant_id` — and those rows need no context
        // to reach. A person in NO workspace has nothing to span, so without
        // this pass their preferences, their day closes and their Google tokens
        // survive an erasure that reported success.
        //
        // ⚠️ IT IS NOT A SUBSTITUTE FOR THE SPAN AND NEVER WAS, which is what
        // the version this replaces believed: it ran only when the span had
        // visited nothing, on the reasoning that "most of that list is Category
        // C". Eight of those tables are `FORCE ROW LEVEL SECURITY`, so with the
        // context cleared their DELETE matches nothing, reports `DELETE 0`, and
        // says so to nobody.
        TenantContext::clear();
        $this->purge->purgeUser($userId);

        // ⚠️ OUTSIDE THE SPAN, BECAUSE A LINK OUTLIVES THE MEMBERSHIP THAT
        // MINTED IT. See {@see eraseInvitations()} for why the span is the
        // wrong list to walk here.
        $this->eraseInvitations($userId);

        TenantContext::clear();

        // `users` is unprotected — global identity, a person exists across
        // tenants by design — so this needs no context and gets none.
        DB::table('users')->where('id', $userId)->delete();

        return $visited;
    }

    /**
     * The links they minted, and the ones they took.
     *
     * ⚠️ A LIVE LINK MINTED BY A DELETED ACCOUNT IS A WAY INTO AN WORKSPACE
     * WITH NOBODY BEHIND IT. `invitations.created_by` is a bare `bigint` with
     * no foreign key — the product's habit, and the reason {@see TenantSpan}
     * exists at all — so nothing cascaded, and the table was named in neither
     * of {@see TaskPurgeService}'s two lists. The row stayed live for the rest
     * of its fourteen days and still admitted whoever held the token, with the
     * tenant role it carried. An admin looking at the People page sees a
     * pending invitation from a person who is gone and no reason to distrust
     * it.
     *
     * ⚠️ SO THE LIVE ONES GO AND THE SPENT ONES ARE SIGNED OFF. An accepted
     * invitation is the record of how somebody joined; deleting it would make
     * {@see Invitations::accept()} answer `invitation_unknown` where it means
     * `invitation_used`, and would erase a fact about a person who is not the
     * one being erased. Nulling is the honest third answer, the same one
     * `USER_NAMED_COLUMNS` gives to "who created this board" — and it is a
     * value the column could not hold before the migration that goes with this.
     *
     * ⚠️ IT WALKS THE TABLE'S OWN TENANTS, NOT THE PERSON'S MEMBERSHIPS, and
     * that is the whole reason it is not simply another line inside the span.
     * {@see WorkspaceRoster::remove()} takes somebody out of a workspace
     * without touching what they minted there, so a link can sit in a tenant
     * they no longer belong to — which the span, reading `tenant_users`, would
     * never visit. It would report success having never gone there, and then
     * {@see prove()} would throw over a row the erasure had had no chance to
     * reach, AFTER the writes had committed.
     *
     * ⚠️ THE LIST IS READ OVER `pgsql_reporting` AND THE WRITES ARE NOT. Only
     * that connection can see a row in a tenant the actor was never in; the
     * deletes and updates then run under the policies with the context applied
     * per tenant, the same shape the span uses, so nothing here is a purge
     * running as `BYPASSRLS`.
     *
     * @param int $userId
     * @return void
     */
    private function eraseInvitations(int $userId): void
    {
        foreach ($this->tenantsInvitedBy($userId) as $tenantId) {
            TenantContext::apply([$tenantId], $tenantId);

            DB::table('invitations')
                ->where('tenant_id', $tenantId)
                ->where('created_by', $userId)
                ->whereNull('accepted_at')
                ->delete();

            // ⚠️ AFTER THE DELETE, SO IT TOUCHES ONLY WHAT SURVIVED IT — the
            // same ordering `USER_NAMED_COLUMNS` keeps behind `USER_OWNED_TABLES`.
            DB::table('invitations')
                ->where('tenant_id', $tenantId)
                ->where('created_by', $userId)
                ->update(['created_by' => null]);

            DB::table('invitations')
                ->where('tenant_id', $tenantId)
                ->where('accepted_by', $userId)
                ->update(['accepted_by' => null]);
        }

        TenantContext::clear();
    }

    /**
     * Every workspace holding an invitation that names this person.
     *
     * ⚠️ OVER `pgsql_reporting`, like {@see soleTenantsOf()} and for the same
     * reason: the application connection would answer for the actor's own
     * workspaces and quietly leave out the ones this exists to reach.
     *
     * @param int $userId
     * @return array<int, int>
     */
    private function tenantsInvitedBy(int $userId): array
    {
        return DB::connection(Reporting::CONNECTION)
            ->table('invitations')
            ->where(function ($named) use ($userId): void {
                $named->where('created_by', $userId)->orWhere('accepted_by', $userId);
            })
            ->distinct()
            ->orderBy('tenant_id')
            ->pluck('tenant_id')
            ->map(static fn ($id): int => (int) $id)
            ->all();
    }

    /**
     * Every workspace still holding a row that names this person.
     *
     * ⚠️ THIS IS THE LIST THE ERASURE SPANS, AND THE MEMBERSHIPS ARE ONLY PART
     * OF IT. A membership can be taken away while everything the person made
     * under it stays — {@see \App\Services\WorkspaceRoster::remove()} deletes
     * the seat, the board access and the unspent links, and nothing else — so
     * a span built on `tenant_users` alone walks past the workspace holding
     * their entire body of work. That is what happened in production on
     * 2026-09-04, and {@see TenantSpan::forUser()} carries the measurement.
     *
     * ⚠️ OVER `pgsql_reporting`, WHICH IS THE ONLY ROLE THAT CAN ANSWER IT. The
     * application connection can see a row only in a workspace the actor is
     * already in — which is exactly the set this exists to look beyond.
     *
     * ⚠️ IT READS THE MAPS RATHER THAN A LIST OF ITS OWN. A second copy would
     * go stale the first time a table was added to
     * {@see TaskPurgeService::personColumns()}, and stale in the direction
     * that reports success.
     *
     * @param int $userId
     * @return array<int, int>
     */
    public function tenantsHolding(int $userId): array
    {
        $found = [];

        foreach (self::provenColumns() as $table => $columns) {
            // ⚠️ `tenants` IS ITS OWN WORKSPACE. It carries no `tenant_id`
            // because it IS the row the column points at everywhere else, so
            // asking for one skips the only table whose survival strands a
            // whole workspace pointing at nobody.
            $key = $table === 'tenants' ? 'id' : 'tenant_id';

            // Mid-deploy: the checkout lands before the migration runs.
            if (!$this->has($table) || !$this->has($table, $key)) {
                continue;
            }

            foreach ($columns as $column) {
                if (!$this->has($table, $column)) {
                    continue;
                }

                $ids = DB::connection(Reporting::CONNECTION)
                    ->table($table)
                    ->where($column, $userId)
                    ->distinct()
                    ->pluck($key);

                foreach ($ids as $id) {
                    $found[(int) $id] = true;
                }
            }
        }

        $email = DB::table('users')->where('id', $userId)->value('email');

        foreach (TaskPurgeService::USER_NAMED_PAYLOADS as $table => $column) {
            if ($this->has($table, $column)) {
                foreach (TaskPurgeService::namedInPayload(DB::connection(Reporting::CONNECTION)->table($table), $column, $userId, is_string($email) ? $email : null)
                    ->distinct()->pluck('tenant_id') as $id) {
                    $found[(int) $id] = true;
                }
            }
        }

        $ids = array_keys($found);
        sort($ids);

        return $ids;
    }

    /**
     * The workspaces this person is the only member of.
     *
     * ⚠️ READ BEFORE ANYTHING IS DELETED, because after the memberships go
     * there is nothing left to tell a tenant that was theirs from a tenant that
     * was somebody else's.
     *
     * @param int $userId
     * @return array<int, int>
     */
    private function soleTenantsOf(int $userId): array
    {
        return DB::connection(Reporting::CONNECTION)
            ->table('tenant_users as mine')
            ->where('mine.user_id', $userId)
            ->whereNotExists(function ($other) use ($userId): void {
                $other->selectRaw('1')
                    ->from('tenant_users as o')
                    ->whereColumn('o.tenant_id', 'mine.tenant_id')
                    ->where('o.user_id', '!=', $userId);
            })
            ->pluck('mine.tenant_id')
            ->map(static fn ($id): int => (int) $id)
            ->all();
    }

    /**
     * Nothing of theirs survives — read past every policy.
     *
     * ⚠️ OVER `pgsql_reporting`, WHICH IS THE WHOLE POINT. The connection that
     * did the work cannot see a leftover row in a tenant it was never in, so a
     * proof on that connection proves only that the work it did, it did.
     *
     * @param int $userId
     * @param string|null $email Read before `users` lost the row: the emailed-task payloads name them by it.
     * @return void
     */
    private function prove(int $userId, ?string $email = null): void
    {
        // ⚠️ EVERY TABLE THE PURGE TOUCHED, NOT JUST THE TWO THIS CLASS DELETES
        // ITSELF. AGENTS.md's rule is that erasure "then PROVES nothing of
        // theirs survives, reading past every policy", and `TenantSpan::erase()`
        // proves each table it was given. Proving two of twenty left a row in
        // `space_members` or `followers` — a table `purgeUser()` can skip in
        // silence, which is exactly what its `tableExists()`/`columnExists()`
        // guards are for mid-deploy — passing as a complete erasure.
        // ⚠️ COLUMNS PER TABLE, NOT ONE COLUMN PER TABLE. `invitations` names
        // the person twice — who minted the link and who took it — and a map
        // keyed by table holds only one of them, so proving `created_by` would
        // have passed a leftover `accepted_by` in silence.
        // ⚠️ AND THE NULLED COLUMNS TOO, NOT ONLY THE DELETED ROWS. A nulling
        // that did not happen leaves the person's id in `tasks.created_by`,
        // which is as much of a survival as a row is — and is what production
        // was left with on 2026-09-04: sixteen tasks, three sections and three
        // labels still signed by an account that no longer existed, none of
        // them visible to a proof that read `USER_OWNED_TABLES` alone.
        //
        // ⚠️ MERGED, NOT `+`. Two of the three tables below are already in the
        // maps under a DIFFERENT column — `tenant_users.suspended_by` names
        // whoever suspended somebody else — and `+` keeps the left-hand key
        // whole, so the union operator would have dropped `user_id` and stopped
        // proving the membership had gone.
        foreach (self::provenColumns() as $table => $columns) {
            // ⚠️ ABSENT TABLES ARE SKIPPED, THE SAME WAY THE PURGE SKIPS THEM.
            // A deploy checks the code out and THEN migrates, so a table this
            // list names can be missing for the length of one deploy — and a
            // proof that threw there would fail an erasure that had in fact
            // done everything there was to do.
            if (!$this->has($table)) {
                continue;
            }

            foreach ($columns as $column) {
                if (!$this->has($table, $column)) {
                    continue;
                }

                // ⚠️ `exists()` FIRST AND `count()` ONLY TO SAY HOW MANY. This
                // walks every table the purge touches on every erasure, and the
                // answer it wants is a yes or a no; the number is for the
                // sentence a human reads once, in the failure that stops the
                // run.
                $survives = DB::connection(Reporting::CONNECTION)
                    ->table($table)->where($column, $userId)->exists();

                if ($survives) {
                    $left = (int) DB::connection(Reporting::CONNECTION)
                        ->table($table)->where($column, $userId)->count();

                    throw new RuntimeException(
                        "Erasure incomplete: {$left} row(s) for user {$userId} "
                        . "remain in {$table} ({$column})."
                    );
                }
            }
        }

        // And the payloads that named them — `TaskPurgeService::USER_NAMED_PAYLOADS`.
        foreach (TaskPurgeService::USER_NAMED_PAYLOADS as $table => $column) {
            if ($this->has($table, $column) && TaskPurgeService::namedInPayload(
                DB::connection(Reporting::CONNECTION)->table($table), $column, $userId, $email
            )->exists()) {
                throw new RuntimeException("Erasure incomplete: user {$userId} is still named in {$table} ({$column}).");
            }
        }
    }

    /**
     * Whether a table, or a column of it, is there — asked at most once each.
     *
     * @param string $table
     * @param string|null $column
     * @return bool
     */
    private function has(string $table, ?string $column = null): bool
    {
        $key = $column === null ? $table : $table . '.' . $column;

        if (!isset($this->present[$key])) {
            $this->present[$key] = $column === null
                ? Schema::hasTable($table)
                : Schema::hasColumn($table, $column);
        }

        return $this->present[$key];
    }
}
