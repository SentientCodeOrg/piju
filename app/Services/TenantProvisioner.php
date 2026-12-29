<?php

namespace App\Services;

use App\Support\Locales;
use App\Support\Settings;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;

/**
 * Creates tenants and their first membership.
 *
 * ⚠️ THIS CANNOT USE THE REQUEST CONNECTION, and the reason is not obvious.
 * Two separate things block it:
 *
 *  1. The INSERT policy on `tenants` requires `id = app.tenant_id`. At signup
 *     there is no active tenant, and the id does not exist yet.
 *  2. Even with a permissive INSERT policy, `INSERT .. RETURNING` — which is
 *     what Eloquent emits on Postgres for `create()` and `insertGetId()` —
 *     ALSO applies the SELECT policy to the new row. The write succeeds and the
 *     read-back fails, reported as:
 *
 *         ERROR: new row violates row-level security policy for table "tenants"
 *
 *     which names the new row and sends you to the INSERT policy, where nothing
 *     is wrong. Measured 2026-09-01.
 *
 * So signup runs on a dedicated role holding BYPASSRLS and write access to
 * exactly three tables.
 */
final class TenantProvisioner
{
    private const CONNECTION = 'pgsql_provisioning';

    /**
     * Every user gets a personal tenant at signup — a nullable tenant elsewhere
     * would put a hole in every policy.
     */
    public function personalTenantFor(int $userId, string $name, ?string $reading = null): int
    {
        $id = $this->create($name, Plans::INDIVIDUAL, $userId, ownerId: null);
        $this->seedLanguage($id, $userId, $reading);

        return $id;
    }

    /**
     * A whole workspace, with whoever asked for it as its first admin.
     *
     * ⚠️ THE PLAN IS A PARAMETER AND UNKNOWN ONES THROW, rather than falling
     * back to a default. {@see Plans::limits()} answers the free plan's numbers
     * for anything it does not recognise — right for a READ, which has to put
     * something on screen, and wrong here: a typo would create a workspace
     * silently capped at one seat and no teams, which reads as the product
     * being broken rather than as the call being wrong. Same posture as
     * {@see Invitations::create()} takes about a role.
     *
     * @param string $name
     * @param int    $ownerId Becomes its admin. There is no workspace with nobody in it.
     * @param string $plan
     * @return int
     */
    public function workspace(string $name, int $ownerId, string $plan = Plans::MAX, ?string $reading = null): int
    {
        if (!Plans::exists($plan)) {
            throw new \InvalidArgumentException("Unknown plan {$plan}");
        }

        $id = $this->create($name, $plan, null, ownerId: $ownerId);
        $this->seedLanguage($id, $ownerId, $reading);

        return $id;
    }

    /**
     * The workspace an external identity provider signs people into,
     * created on the first arrival from it and found on every one after.
     *
     * ⚠️ FOUND BY `sso_provider`, NEVER BY NAME. Renaming a workspace in
     * the interface would otherwise start a second one on the next arrival, and
     * the two would be indistinguishable in every list.
     *
     * ⚠️ AND THIS READ HAS TO BE ON THE PROVISIONING CONNECTION. `tenants` is
     * policy-protected and nobody is signed in yet, so the same query on the
     * request connection returns no rows — which is not an error, and would
     * quietly create one workspace per sign-in.
     *
     * @param string $provider Provider slug.
     * @param string $name     Name to give it if it does not exist yet.
     * @param int    $ownerId  Who becomes its first admin on creation.
     * @return int
     */
    public function workspaceForProvider(string $provider, string $name, int $ownerId): int
    {
        $db = DB::connection(self::CONNECTION);

        $existing = $db->table('tenants')->where('sso_provider', $provider)->value('id');
        if ($existing !== null) {
            return (int) $existing;
        }

        $id = $this->workspace($name, $ownerId);
        $db->table('tenants')->where('id', $id)->update(['sso_provider' => $provider]);

        return $id;
    }

    /**
     * Whether somebody is already in a tenant.
     *
     * Same reason as above for the connection: the membership table is
     * protected, and an unauthenticated read of it finds nothing rather than
     * failing.
     *
     * @param int $tenantId
     * @param int $userId
     * @return bool
     */
    public function isMember(int $tenantId, int $userId): bool
    {
        return DB::connection(self::CONNECTION)
            ->table('tenant_users')
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->exists();
    }

    /**
     * ⚠️ THE LIMITS COME FROM {@see Plans}, NOT FROM THE CALL SITE. They were two
     * literals per method here and the same two numbers again in the screen that
     * offers a plan change — three places to keep in step, and the failure of
     * letting them drift is a workspace created on a plan it does not have
     * the allowance of. The catalogue is the one place a plan means something.
     */
    private function create(
        string $name,
        string $plan,
        ?int $personalForUserId,
        ?int $ownerId = null,
    ): int {
        $db = DB::connection(self::CONNECTION);
        $limits = Plans::limits($plan);

        return $db->transaction(function () use ($db, $name, $plan, $personalForUserId, $limits, $ownerId) {
            $id = $db->table('tenants')->insertGetId([
                'name' => $name,
                'plan' => $plan,
                'max_teams' => $limits['max_teams'],
                'max_admins' => $limits['max_admins'],
                'personal_for_user_id' => $personalForUserId,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            $owner = $ownerId ?? $personalForUserId;
            if ($owner !== null) {
                $db->table('tenant_users')->insert([
                    'tenant_id' => $id,
                    'user_id' => $owner,
                    'role' => 'admin',
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }

            return (int) $id;
        });
    }

    /**
     * Give a brand-new workspace the language its maker is reading in.
     *
     * ⚠️ THE MAKER'S LANGUAGE, NOT THE INSTALLATION'S. An admin who has set the
     * product to Italian is making an Italian company, and the alternative —
     * every workspace starting on `config('app.locale')` — means the first
     * person they invite arrives in English and has to find the setting for
     * themselves.
     *
     * ⚠️ READ OFF THE MAKER'S COLUMN, NOT OFF `app()->getLocale()`, and the
     * difference is ambient state. The application locale is process-wide and
     * anything may have moved it: `SetUserLocale` sets it per request, and the
     * three mailers and the digest each set it around their own render — so a
     * workspace created after one of those in the same worker would inherit
     * whatever language the last EMAIL went out in. The column is a fact about
     * the maker and nothing else can move it.
     *
     * ⚠️ AND NOBODY'S COLUMN IS THE COMMONEST CASE, at registration: the
     * account is seconds old and has chosen nothing. That is why `$reading` is
     * a PARAMETER — a caller that holds the request can say what language the
     * person is arriving in (their `Accept-Language`, or the switch on the
     * sign-in shell) without this method reaching for the ambient value the
     * paragraph above rules out. Left out, the answer is the installation's
     * default, exactly as it was before signup could tell.
     *
     * ⚠️ WHICH IS WHY IT IS `app.fallback_locale` AND NOT `app.locale`, and this
     * is the trap the first version walked into while claiming to have avoided
     * it. `Illuminate\Foundation\Application::setLocale()` does
     * `$this['config']->set('app.locale', $locale)` — so `config('app.locale')`
     * is not the installation's setting, it is the LAST language anything in
     * this process asked for. Reading it left the whole ambient-state bug in
     * place on the one path that always takes the fallback. `app.fallback_locale`
     * is written by the config file and by nothing else.
     *
     * ⚠️ IT CANNOT BE WRITTEN ON THE PROVISIONING CONNECTION. `piju_provisioning`
     * is granted `tenants`, `tenant_users`, `users` and `identities` and nothing
     * else, so a `settings` insert through it is a permission error rather than
     * a policy one — and this row is ordinary tenant data the application
     * connection is supposed to own.
     *
     * ⚠️ WHICH MEANS IT MAY NOT RUN UNTIL THE TENANT IS COMMITTED, and this is
     * the part that was wrong first time and passed every test that mattered.
     * `RegisterController::store()` and `SocialSignIn::createUserFor()` both wrap
     * this whole call in a provisioning transaction of their own, so
     * {@see create()}'s inner transaction is a SAVEPOINT rather than a commit —
     * and the `settings` insert, on a DIFFERENT Postgres session, cannot see a
     * `tenants` row nobody has committed. It failed the foreign key with 23503,
     * `Settings::set()` swallowed it in its `catch (Throwable)`, and
     * registration reported success while every account created that way got no
     * workspace language at all. Deferring to `afterCommit` is what makes the
     * two connections agree; the org-creation and SSO paths have no outer
     * transaction and write immediately.
     *
     * @param int $tenantId
     * @return void
     */
    private function seedLanguage(int $tenantId, ?int $ownerId, ?string $reading = null): void
    {
        $locale = $this->languageOf($ownerId, $reading);

        if (!Locales::isShipped($locale)) {
            return;
        }

        $db = DB::connection(self::CONNECTION);

        if ($db->transactionLevel() === 0) {
            $this->writeLanguage($tenantId, $locale);

            return;
        }

        // ⚠️ `afterCommit()` DOES NOT TAKE A CONNECTION, and that is the whole
        // hazard here. It hands the closure to `DatabaseTransactionsManager`,
        // whose `addCallback()` attaches it to `pendingTransactions->last()` —
        // the most recently BEGUN transaction on ANY connection. The guard
        // above only asked the provisioning one. If something opened a `pgsql`
        // transaction after the provisioning one and called us inside it, the
        // callback would fire on the wrong commit, the `tenants` row would
        // still be uncommitted, and the insert would fail the foreign key with
        // 23503 — silently, exactly as it did before the deferral was added.
        //
        // So we check rather than hope, and say so rather than mis-file: an
        // unwritten language is a setting an admin can fix on a screen, and a
        // wrong one written into somebody else's commit window is not.
        if (!$this->innermostTransactionIsOurs()) {
            report(new \RuntimeException(
                'Cannot defer the workspace language write for tenant ' . $tenantId
                . ': the innermost open transaction is not ' . self::CONNECTION . "'s, "
                . 'so afterCommit() would fire before the tenant row is committed.'
            ));

            return;
        }

        $db->afterCommit(fn () => $this->writeLanguage($tenantId, $locale));
    }

    /**
     * What language the person making this workspace reads in.
     *
     * ⚠️ ON THE PROVISIONING CONNECTION, which is granted `users` — and it has
     * to be, because this runs at signup where the request connection cannot
     * yet see a workspace the reader is not in.
     *
     * @param int|null    $ownerId
     * @param string|null $reading The language the request is being answered in,
     *                             when a request is what is asking. Never read
     *                             from ambient state here — see below.
     * @return string
     */
    private function languageOf(?int $ownerId, ?string $reading): string
    {
        $chosen = $ownerId === null ? null : DB::connection(self::CONNECTION)
            ->table('users')->where('id', $ownerId)->value('language_preference');

        if (is_string($chosen) && Locales::isShipped($chosen)) {
            return $chosen;
        }

        // ⚠️ THE CALLER'S ANSWER, AND NOTHING AMBIENT. At signup the column
        // above is always empty — the `users` row is one statement old — so
        // this branch is the commonest path there is, and until the language a
        // reader arrived in could be known it had to be the installation's
        // default. It can be known now (`Accept-Language`, or the switch on the
        // sign-in shell), and the registration paths pass it.
        //
        // ⚠️ IT IS A PARAMETER RATHER THAN `app()->getLocale()` FOR THE REASON
        // {@see \Tests\Feature\WorkspaceLanguageTest::test_a_maker_who_has_chosen_nothing_gets_the_installations_own()}
        // spells out: `Application::setLocale()` writes `config('app.locale')`,
        // and the mailers and the digest each set it around their own render —
        // so a worker that sent an Italian digest and then created a workspace
        // would seed it Italian. Only a caller holding a REQUEST knows what
        // language a person is reading in; asked from anywhere else, ambient
        // state is the last thing this process happened to want.
        if (is_string($reading) && Locales::isShipped($reading)) {
            return $reading;
        }

        return (string) config('app.fallback_locale');
    }

    /**
     * Is the innermost open transaction the provisioning connection's?
     *
     * ⚠️ ASKED OF THE MANAGER, because that is what `afterCommit()` asks. The
     * record it would attach to is `getPendingTransactions()->last()`, and
     * `DatabaseTransactionRecord` carries the connection NAME it was begun on.
     * Anything else and the callback fires on somebody else's commit.
     *
     * ⚠️ THROUGH THE CONTAINER, because `Connection::$transactionsManager` is
     * protected and has no getter — `db.transactions` is the one singleton both
     * it and this read from, bound by `DatabaseServiceProvider`. Unbound, there
     * is no manager to defer through and `afterCommit()` would throw.
     *
     * @return bool False also when the manager is unavailable and we therefore
     *         cannot defer at all — the caller reports and skips either way.
     */
    private function innermostTransactionIsOurs(): bool
    {
        if (!app()->bound('db.transactions')) {
            return false;
        }

        $last = app('db.transactions')->getPendingTransactions()->last();

        return $last !== null && $last->connection === self::CONNECTION;
    }

    /**
     * The `settings` write itself, inside the workspace it is about.
     *
     * ⚠️ WIDENING THE CONTEXT AND PUTTING IT BACK. `settings` takes its
     * `tenant_id` from the column DEFAULT and its INSERT policy is
     * `tenant_id = app.tenant_id`, so the write has to happen INSIDE the new
     * workspace — and `actIn()` refuses a tenant that is not in
     * `app.tenant_ids`, which this one cannot be: the context was written by
     * `SetTenantContext` before the workspace existed. So the membership list
     * gains it for the length of one statement.
     *
     * ⚠️ THE RESTORE IS IN A `finally` for the reason `Lens` states: a request
     * that threw here would otherwise carry on with somebody's membership list
     * one workspace too long, and `app.tenant_ids` is the entire blast radius.
     *
     * ⚠️ AND THE ACTIVE WORKSPACE IS PUT BACK TOO, not just the list. The create
     * deliberately does not move where the maker's next task lands, and
     * `TenantRole::isAdmin()` — which decides where the create redirects — asks
     * about the ACTIVE one.
     *
     * @param int $tenantId
     * @param string $locale
     * @return void
     */
    private function writeLanguage(int $tenantId, string $locale): void
    {
        $before = TenantContext::current();

        TenantContext::apply(
            array_values(array_unique([...$before['ids'], $tenantId])),
            $before['active'],
        );

        try {
            TenantContext::actIn($tenantId);

            // ⚠️ THE RETURN IS READ. `Settings::set()` answers false for a
            // refusal, a lost connection and a missing context alike — it
            // catches every Throwable — so ignoring it is how the last failure
            // on this path went unnoticed through a whole release.
            $wrote = Settings::set(Locales::SETTING, $locale);
        } finally {
            TenantContext::apply($before['ids'], $before['active']);
        }

        if ($wrote !== true) {
            report(new \RuntimeException(
                'Could not write the workspace language for tenant ' . $tenantId
                . '; it will fall back to the installation default until an admin sets it.'
            ));
        }
    }

    /** Add somebody to a tenant. A seat is a user in at least one team, not this. */
    public function addMember(int $tenantId, int $userId, string $role = 'member'): void
    {
        DB::connection(self::CONNECTION)->table('tenant_users')->insert([
            'tenant_id' => $tenantId,
            'user_id' => $userId,
            'role' => $role,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }
}
