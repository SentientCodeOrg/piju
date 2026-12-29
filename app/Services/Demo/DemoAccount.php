<?php

namespace App\Services\Demo;

use App\Models\User;
use App\Services\AccountDeletion;
use App\Services\Collab\CollabDocs;
use App\Services\Ordering\TextFold;
use App\Services\TaskAccessService;
use App\Services\TaskDemoSpaceService;
use App\Services\TaskPurgeService;
use App\Services\TenantProvisioner;
use App\Services\WorkspaceDeletion;
use App\Support\Demo;
use App\Support\Locales;
use App\Support\Settings;
use App\Support\SystemSettings;
use App\Support\Tenancy\Reporting;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * The reset of the shared demo account: wipe everything it holds, reseed it.
 *
 * ⚠️ EVERY STEP IS IDEMPOTENT AND THE ORDER IS THE SAFETY. The door is locked
 * first (`is_active = false`) and opened last, so a run that throws anywhere
 * leaves the demo locked — the sign-in box says it is resetting — and the next
 * run starts again from step 1.
 *
 * ⚠️ IT DELETES ONLY WORKSPACES WHOSE EVERY MEMBER IS THE DEMO FAMILY, and
 * refuses the whole run, deleting nothing, otherwise. See {@see family()}.
 *
 * dev-docs/2026-10-08-onboarding-guide-and-demo-account.md §D5
 *
 * @package App\Services\Demo
 */
final class DemoAccount
{
    /** Orgless tables that cascade from `users`, which stays — so no purge map holds them. */
    private const SECURITY_TABLES = ['two_factor_settings', 'two_factor_codes', 'passkeys', 'known_devices', 'identities'];

    /** `system_settings` key holding the demo's user id, so a run with the demo off still knows whom to lock. */
    public const RECORDED = 'demo.user_id';

    public function __construct(
        private readonly TenantProvisioner $provisioner,
        private readonly WorkspaceDeletion $deletion,
        private readonly TaskPurgeService $purge,
        private readonly AccountDeletion $accounts,
        private readonly CollabDocs $collab,
        private readonly DemoContent $content,
    ) {
    }

    /**
     * Run the whole reset.
     *
     * @return array{removed: array<int, int>, team: int, personal: int, seeded: array<string, int>}
     * @throws RuntimeException On a refusal (nothing deleted) or a failed proof (demo left locked).
     */
    public function reset(): array
    {
        try {
            // 1 · Find the family, and refuse before touching anything.
            [$family, $tenants] = $this->family();
            $demoId = $family['demo'];
            $ids = array_values($family);
            SystemSettings::set(self::RECORDED, (string) $demoId)
                || throw new RuntimeException('could not record the demo id; nothing was deleted.');

            // 2 · Lock the door first.
            $this->lock($demoId, $ids);

            // 3 · Every demo workspace, each in its own context.
            foreach ($tenants as $tenantId) {
                $this->wipe($tenantId);
            }

            // 4 · Orgless leftovers.
            // ⚠️ CLEARED, OR IT ALSO PURGES INSIDE WHATEVER TENANT IS STILL
            // APPLIED. `purgeUser()` deletes in whatever context it is handed.
            TenantContext::clear();

            foreach ($ids as $id) {
                $this->purge->purgeUser($id);
            }

            foreach (self::SECURITY_TABLES as $table) {
                DB::table($table)->whereIn('user_id', $ids)->delete();
            }

            // 5 · Prove it, over the reader no policy narrows.
            $this->prove($ids, $tenants);

            // 6 · The users row, back to new. `is_active` stays false until step 9.
            DB::table('users')->where('id', $demoId)->update([
                'name' => 'Demo',
                'full_name' => 'Demo',
                'password_hash' => Hash::make((string) config('piju.demo.password')),
                'email_verified_at' => now(),
                'created_at' => now(),
                'updated_at' => now(),
                'timezone' => Demo::TIMEZONE,
                'language_preference' => null,
                'avatar_path' => null,
                'is_superadmin' => false,
                'last_login_at' => null,
            ]);

            // 7 · Provision.
            $personal = $this->provisioner->personalTenantFor($demoId, 'Demo');
            $team = $this->provisioner->workspace('Northwind Studio', $demoId);

            foreach (array_keys(Demo::MEMBERS) as $key) {
                $this->provisioner->addMember($team, $family[$key]);
            }

            // ⚠️ THE WORKSPACE LOCALE OUTRANKS THE VISITOR. `seedLanguage()`
            // wrote one on each, and `SetUserLocale` reads it before the
            // session switch and `Accept-Language` — so with it left in place
            // every visitor would read English. Unset, each reads their own.
            foreach ([$personal, $team] as $tenantId) {
                TenantContext::apply([$tenantId], $tenantId);
                DB::table('settings')->where('setting_key', Locales::SETTING)->delete();
            }
            Settings::clearCache();

            // 8 · Seed. Dates come from the demo's own clock, which step 6 set.
            TenantContext::apply([$personal, $team], $team, $demoId);
            $seeded = $this->content->seed($demoId, $family, $team, $personal);

            // 9 · Open the door, last.
            $this->open($demoId, $personal, $team);
            $seeded['tutorial boards'] = 1;

            return ['removed' => $tenants, 'team' => $team, 'personal' => $personal, 'seeded' => $seeded];
        } finally {
            TenantContext::clear();
        }
    }

    /**
     * The demo, its colleagues, and every workspace any of them is in.
     *
     * ⚠️ ABORT, DELETING NOTHING, IF A WORKSPACE HOLDS SOMEBODY ELSE, OR IF A
     * FAMILY ROW CARRIES A NAME THE RESET DID NOT GIVE IT. The first is the only
     * way a reset could delete a real workspace; the guards elsewhere make it
     * unreachable and this makes it impossible. The second is a real person who
     * registered the address before the guard shipped.
     *
     * @return array{0: array<string, int>, 1: array<int, int>} Key ('demo' or a MEMBERS key) => id; tenant ids.
     */
    private function family(): array
    {
        $expected = [(string) Demo::email() => ['demo', 'Demo']];
        foreach (Demo::MEMBERS as $key => $name) {
            $expected[(string) Demo::memberEmail($key)] = [$key, $name];
        }

        $local = strstr((string) Demo::email(), '@', true);
        $rows = DB::connection('pgsql_provisioning')->table('users')
            ->whereRaw(TextFold::sql('email') . ' like ?', [TextFold::fold($local) . '%'])
            ->get(['id', 'email', 'name'])
            ->filter(fn ($row): bool => Demo::isAddress($row->email));

        $family = [];
        foreach ($rows as $row) {
            [$key, $name] = $expected[strtolower($row->email)] ?? [null, null];

            if ($key === null || $row->name !== $name) {
                throw new RuntimeException(sprintf(
                    'refusing: %s (#%d) is named "%s", not a name the reset gave it. Nothing was deleted.',
                    $row->email, $row->id, $row->name
                ));
            }

            $family[$key] = (int) $row->id;
        }

        $tenants = $family === [] ? [] : DB::connection(Reporting::CONNECTION)->table('tenant_users')
            ->whereIn('user_id', array_values($family))
            ->distinct()->orderBy('tenant_id')->pluck('tenant_id')->map('intval')->all();

        $strangers = $tenants === [] ? [] : DB::connection(Reporting::CONNECTION)->table('tenant_users')
            ->whereIn('tenant_id', $tenants)
            ->whereNotIn('user_id', array_values($family))
            ->distinct()->pluck('tenant_id')->map('intval')->all();

        if ($strangers !== []) {
            throw new RuntimeException(
                'refusing: workspace(s) #' . implode(', #', $strangers)
                . ' hold somebody outside the demo family. Nothing was deleted.'
            );
        }

        // Only now, with every refusal behind us, create whoever is missing.
        foreach ($expected as $email => [$key, $name]) {
            $family[$key] ??= (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
                'name' => $name,
                'full_name' => $name,
                'email' => $email,
                // The colleagues' password is never stored or shown: nobody signs in as them.
                'password_hash' => Hash::make($key === 'demo' ? (string) config('piju.demo.password') : Str::random(64)),
                'is_active' => $key !== 'demo',
                'timezone' => Demo::TIMEZONE,
                'email_verified_at' => now(),
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        return [$family, $tenants];
    }

    /**
     * The demo is off: lock the account the last reset recorded.
     *
     * ⚠️ OFF MEANS LOCKED, NEVER UNGUARDED. With `piju.demo` unset (or the
     * password missing) `Demo::is()` answers false, so every guard is down —
     * while the row is still active with the password the sign-in page has been
     * publishing. The config no longer names the address, so the id comes from
     * `system_settings` (unprotected, written at step 1 of every reset). Only
     * the demo: the colleagues' passwords were never shown. The schedule keeps
     * calling this, so a lost env locks within 30 minutes; re-enabling it, the
     * next reset opens the door again.
     *
     * @return int|null The locked id, or null when no reset has ever recorded one.
     */
    public function lockRecorded(): ?int
    {
        $id = (int) SystemSettings::get(self::RECORDED);
        if ($id === 0) {
            return null;
        }

        $this->lock($id, [$id]);

        return $id;
    }

    /**
     * Step 2: nobody can be in the demo while it is being reset.
     *
     * ⚠️ THE LOCK IS `is_active`, AND IT GOES FIRST. Every session and remember
     * cookie resolves to nobody on its next request (`ActiveUserProvider`) and
     * `LoginRequest` refuses new sign-ins. The deletes below are housekeeping.
     *
     * @param int $demoId
     * @param array<int, int> $ids
     */
    private function lock(int $demoId, array $ids): void
    {
        DB::table('users')->where('id', $demoId)->update([
            'is_active' => false,
            'remember_token' => Str::random(60),
        ]);

        DB::table('sessions')->whereIn('user_id', $ids)->delete();
        DB::table('personal_access_tokens')
            ->where('tokenable_type', (new User())->getMorphClass())
            ->whereIn('tokenable_id', $ids)
            ->delete();
    }

    /**
     * Step 3: one demo workspace, its live editors closed and its files reclaimed.
     *
     * @param int $tenantId
     */
    private function wipe(int $tenantId): void
    {
        TenantContext::apply([$tenantId], $tenantId);

        // `withTrashed` by construction: the raw table holds the binned rows too.
        $tasks = DB::table('tasks')->pluck('id')->map('intval')->all();
        $notes = DB::table('notes')->pluck('id')->map('intval')->all();

        // Best effort; outside a transaction `afterCommit` runs at once.
        $this->collab->end('task', $tasks);
        $this->collab->end('note', $notes);

        TenantContext::clear();
        $this->deletion->purge($tenantId);

        // ⚠️ THE CASCADE TAKES THE ROWS, NOT THE BYTES. Uploads are refused in
        // the demo, so this is the belt.
        $disk = Storage::disk('local');
        foreach ($tasks as $id) {
            $disk->deleteDirectory('tasks/' . $id);
        }
        foreach ($notes as $id) {
            $disk->deleteDirectory('notes/' . $id);
        }
    }

    /**
     * Step 5: nothing of the old demo survives.
     *
     * ⚠️ THE WORKSPACES THIS RUN REMOVED, NOT EVERY ONE NAMING THE DEMO. A row
     * the demo left in somebody else's workspace is theirs, and this reset never
     * touches it — so asking for none at all would lock the demo for ever over
     * a row it has no business deleting.
     *
     * ⚠️ AND THE ORGLESS TABLES BY COUNT. `tenantsHolding()` skips every table
     * without a `tenant_id`, which is exactly where `purgeUser()` worked.
     *
     * ⚠️ BUT NOT `sessions`. A sign-in in flight when step 2 ran still writes
     * its row afterwards, and proving it gone would keep the demo locked for 30
     * minutes. Deleting again first only narrows that race; leaving it out
     * closes it, and nothing is lost: step 2 already signed everybody out, and
     * the late row is a visitor arriving, who would sign in to the new demo anyway.
     *
     * @param array<int, int> $ids
     * @param array<int, int> $tenants
     */
    private function prove(array $ids, array $tenants): void
    {
        $tables = array_diff_key(TaskPurgeService::USER_OWNED_TABLES, ['sessions' => true])
            + array_fill_keys(self::SECURITY_TABLES, 'user_id');

        foreach ($ids as $id) {
            $left = array_intersect($this->accounts->tenantsHolding($id), $tenants);

            if ($left !== []) {
                throw new RuntimeException("user {$id} is still named in removed workspace(s) #" . implode(', #', $left) . '.');
            }

            foreach ($tables as $table => $column) {
                if (!Schema::hasTable($table) || Schema::hasColumn($table, 'tenant_id')) {
                    continue;
                }

                $count = DB::connection(Reporting::CONNECTION)->table($table)->where($column, $id)->count();

                if ($count > 0) {
                    throw new RuntimeException("{$count} row(s) for user {$id} survive in {$table}.");
                }
            }
        }
    }

    /**
     * Step 9: open the door, then give the demo its tutorial board.
     *
     * ⚠️ THE TUTORIAL BOARD NEEDS THE DOOR OPEN. `ensureFor()` asks
     * `canEditApp()`, and the directory counts only ACTIVE accounts — so seeded
     * while locked it silently makes nothing. Everything else is already in
     * place; a board that still fails to appear closes the door again.
     *
     * @param int $demoId
     * @param int $personal
     * @param int $team
     */
    private function open(int $demoId, int $personal, int $team): void
    {
        DB::table('users')->where('id', $demoId)->update(['is_active' => true]);

        // ⚠️ THE MEMOS GO FIRST. The directory, the access cache and the
        // preferences store each remember answers from before the lock lifted
        // — or from the last run, in a process that runs more than one.
        app()->forgetScopedInstances();
        app(TaskAccessService::class)->flush();

        TenantContext::apply([$personal, $team], $team, $demoId);
        app(TaskDemoSpaceService::class)->ensureFor($demoId);

        if (!DB::table('spaces')->where('demo_user_id', $demoId)->exists()) {
            DB::table('users')->where('id', $demoId)->update(['is_active' => false]);

            throw new RuntimeException('the tutorial board was not seeded (see the log); the demo stays locked.');
        }
    }
}
