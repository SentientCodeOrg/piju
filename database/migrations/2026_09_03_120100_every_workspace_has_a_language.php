<?php

/**
 * Give every workspace that predates the setting a language of its own.
 *
 * ⚠️ WITHOUT THIS THE SCREEN LIES. `TenantProvisioner::seedLanguage()` gives a
 * NEW workspace a language; every workspace made before it existed has no
 * `settings.locale` row, and the picker on Collaboration › General falls back
 * to `app()->getLocale()` to decide what to preselect — the READER's language.
 * An Italian-reading admin opens the page and sees "Italiano" chosen, while a
 * colleague who has chosen nothing is served the installation's default. The
 * page reports a setting nobody stored, and the two answers disagree with no
 * way to see it.
 *
 * ⚠️ THE VALUE IS `app.fallback_locale`, NOT `app.locale`. The second is
 * mutable — `Application::setLocale()` writes it, and `SetUserLocale` calls
 * that on every request — so reading it from a console process would seed
 * whatever language happened to be set last. The fallback is what the config
 * file says and nothing moves it. It is also, exactly, the language these
 * workspaces have been serving all along: it is where `SetUserLocale` landed
 * for anybody who had chosen nothing.
 *
 * ⚠️ SO THIS CHANGES NOTHING ON SCREEN, deliberately. It writes down the answer
 * the product was already giving, so that the answer has somewhere to be read
 * from and something to be changed from. A migration that picked a different
 * language would silently re-language every existing workspace.
 *
 * ⚠️ AND IT RUNS PER WORKSPACE, because `settings` is protected: a console
 * process sets no `app.tenant_ids`, and under `FORCE ROW LEVEL SECURITY` both
 * the SELECT and the INSERT here would match nothing and report success.
 */

use App\Support\Locales;
use App\Support\Tenancy\TenantContext;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('settings')) {
            return;
        }

        $locale = (string) config('app.fallback_locale');

        // A locale the tree does not carry would be written and then ignored by
        // every reader of it — worse than no row, because the page would show
        // it as the workspace's choice.
        if (!Locales::isShipped($locale)) {
            return;
        }

        TenantContext::eachTenant(function ($tenant) use ($locale): void {
            // ⚠️ NOT `updateOrInsert`. A workspace that has ALREADY chosen — one
            // created after the feature shipped, or one an admin has set — must
            // keep its answer; this migration is only filling in the ones that
            // never had the chance.
            $already = DB::table('settings')
                ->where('tenant_id', $tenant->id)
                ->where('setting_key', Locales::SETTING)
                ->exists();

            if ($already) {
                return;
            }

            // `tenant_id` comes from the column DEFAULT, which follows the
            // active workspace `eachTenant()` has just moved to — the rule
            // AGENTS.md states for every write in this application.
            DB::table('settings')->insert([
                'setting_key' => Locales::SETTING,
                'setting_value' => $locale,
                'updated_at' => now(),
            ]);
        });
    }

    /**
     * ⚠️ IRREVERSIBLE ON PURPOSE. Rolling back cannot tell a row this migration
     * wrote from one an admin chose in the meantime, and deleting the second
     * kind would throw away a real decision to undo a backfill that changed
     * nothing anybody could see.
     */
    public function down(): void
    {
    }
};
