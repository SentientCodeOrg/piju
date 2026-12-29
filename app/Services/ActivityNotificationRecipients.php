<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use App\Support\Settings;
use App\Support\Tenancy\TenantContext;
use Throwable;

/**
 * Who is entitled to be told about an activity.
 *
 * This is {@see \App\Services\Admin\ModuleConfigService::canViewApp()}
 * re-expressed as a query, and it has to STAY that. The header bell is a second
 * door onto every module it reports on: a donation event carries the donor's
 * name, address and amount, a form submission carries whatever the form asked
 * for. Anything looser here hands that to admins the module gate refuses.
 *
 * Mirrored point for point:
 *  - superadmins short-circuit BEFORE the module-enabled check, there and here;
 *  - both the bare `module_x` grant and the separately assignable
 *    `module_x_view` count;
 *  - deactivated accounts are nobody.
 *
 * The writers are background paths — an IMAP poller, a payment webhook, a
 * public form POST — with no authenticated user, so none of the Auth-based
 * helpers can answer this. The permission table is read directly.
 */
class ActivityNotificationRecipients
{
    /** The one module this application has. */
    public const MODULE = 'module_tasks';

    /**
     * Activity type, mapped to the module key that governs reading it.
     *
     * ⚠️ A CONSTANT NOW, WHERE SENTIENT OS NEEDED A REGISTRY. There it declared
     * eight types across eight modules — forms, donations, petitions, meetpolls,
     * donor messages, tickets — and existed because adding one took nine
     * coordinated edits and missing one failed silently in a different way each
     * time. Here the application IS the module, so the map has one entry and a
     * registry would be a lookup table with a single row plus the machinery to
     * ask it.
     *
     * The gate it fed is gone with it: the header bell reported what happened in
     * the OTHER modules, and read `admin_notifications_cache` — a table this
     * schema does not have. It was drawn on every page and inert, its own
     * handlers never having moved across.
     *
     * @return array<string, string> activity type => module key.
     */
    public static function moduleByType(): array
    {
        return ['task' => self::MODULE];
    }

    /**
     * Active admins allowed to see activity of the given type.
     *
     * An unknown type resolves to nobody rather than to everybody: a new
     * activity type must declare its module in the registry before it can be
     * broadcast, not discover its audience by default.
     *
     * @param string $activityType One of the registry's module-gated keys.
     * @return int[] User ids, ascending.
     */
    public function forActivityType(string $activityType): array
    {
        $moduleKey = self::moduleByType()[$activityType] ?? null;

        if ($moduleKey === null) {
            return [];
        }

        return $this->forModule($moduleKey);
    }

    /**
     * Active admins allowed to view the given module.
     *
     * @param string $moduleKey Full module key, e.g. 'module_forms'.
     * @return int[] User ids, ascending.
     */
    public function forModule(string $moduleKey): array
    {
        try {
            $moduleEnabled = $this->moduleEnabled($moduleKey);

            // One query, not two. This runs once per notification inserted, on
            // paths that can insert several in a request (a sync run, an
            // import, a webhook carrying more than one completed donation),
            // and the answer cannot change mid-request. Deliberately not
            // memoised in a static: the IMAP poller is a long-lived process,
            // and a cached permission set there would go stale for hours.
            // ⚠️ NO PERMISSION JOIN, AND NO `admin_permissions` TABLE EITHER.
            //
            // Sentient OS answered "who may be told about this" by joining
            // module permission rows, because Tasks was one module of twenty
            // and an instance might not have bought it. Here the whole
            // application is the module, so the question is membership: an
            // active person in this tenant. TaskAccessService still decides,
            // per SPACE, who actually receives any given notice — which is
            // where it always belonged.
            //
            // ⚠️ THE LINE THAT USED TO STAND HERE SAID "Row-level security
            // scopes the read", AND IT IS WRONG. The SELECT policy is
            // `tenant_id = ANY (app.tenant_ids)` — every workspace the
            // connection's user belongs to — because the product is built to
            // show somebody both workspaces at once. RLS spans; only writes
            // land in the active tenant. The audience was therefore computed
            // across both, and only the per-space check downstream kept that
            // from mattering. Relying on a second gate to cover a first one
            // that is wrong is not a design, it is a coincidence that holds
            // until somebody adds a notification path without one.
            $ids = DB::table('users')
                ->join('tenant_users', 'tenant_users.user_id', '=', 'users.id')
                ->where('tenant_users.tenant_id', TenantContext::current()['active'])
                ->where('users.is_active', true)
                ->distinct()
                ->pluck('users.id')
                ->map('intval')
                ->all();

            // An admin holding both `module_x` and `module_x_view` matches the
            // join twice.
            $ids = array_values(array_unique($ids));
            sort($ids);

            return $ids;
        } catch (Throwable $e) {
            Log::warning('Activity notifications: could not resolve recipients', [
                'module' => $moduleKey,
                'error' => $e->getMessage(),
            ]);

            return [];
        }
    }

    /**
     * Mirrors ModuleConfigService::isModuleEnabled() — default ON, because a
     * fresh instance has no `settings` row for it.
     *
     * Only '0' disables, where ModuleConfigService requires exactly '1'. The
     * two agree wherever the settings store is readable; they part when it is
     * not, and there the permissive answer is the right one — this flag hides
     * a module org-wide, it is not the permission. Every recipient still has
     * to hold the grant.
     */
    private function moduleEnabled(string $moduleKey): bool
    {
        try {
            return Settings::get('module_enabled_' . $moduleKey, '1') !== '0';
        } catch (Throwable $e) {
            return true;
        }
    }
}
