<?php

/**
 * Dev Seeder
 *
 * Enough of a workspace to open the application in a browser: one admin,
 * one tenant, one space with sections and tasks in it.
 *
 * ⚠️ LOCAL ONLY, AND IT REFUSES RATHER THAN TRUSTS. It writes a known password
 * and a known email, so running it anywhere a real person could reach would be
 * handing out an account. `APP_ENV` is checked, and the check throws.
 *
 * ⚠️ IT WRITES THROUGH THE TENANT CONTEXT, NOT AROUND IT. Only the tenant and
 * its membership go through `pgsql_provisioning` (they must — a tenant cannot
 * be created by a connection that is already scoped to one). Everything after
 * that is written on the ordinary connection with the context applied, so the
 * rows land under the policies the application actually runs under. A seeder
 * that used the provisioning connection throughout would happily produce data
 * no page can read, and the first symptom would be an empty board.
 *
 * ⚠️ RE-RUNNABLE. It looks the admin up by email and stops if it is there, so a
 * second run is a no-op rather than a duplicate workspace. To start over,
 * `php artisan migrate:fresh --seed --seeder=Database\\Seeders\\DevSeeder`.
 *
 * Usage:
 *   php artisan db:seed --class=Database\\Seeders\\DevSeeder
 *
 * @package Database\Seeders
 */

namespace Database\Seeders;

use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use RuntimeException;

class DevSeeder extends Seeder
{
    private const EMAIL = 'dev@piju.test';
    private const PASSWORD = 'password';

    /**
     * @return void
     */
    public function run(): void
    {
        if (!app()->environment('local')) {
            throw new RuntimeException(
                'DevSeeder writes a known password and only runs with APP_ENV=local. Current: ' . app()->environment()
            );
        }

        $existing = DB::connection('pgsql_provisioning')
            ->table('users')
            ->where('email', self::EMAIL)
            ->value('id');

        if ($existing !== null) {
            $this->command?->info('DevSeeder: ' . self::EMAIL . ' already exists (id ' . $existing . '). Nothing to do.');

            return;
        }

        $userId = $this->admin();
        $tenantId = app(TenantProvisioner::class)->workspace('Piju Dev', $userId);

        // From here on, write as the application does.
        TenantContext::apply([$tenantId], $tenantId);

        $spaceId = $this->space($userId);
        $sections = $this->sections($spaceId, $userId);
        $tasks = $this->tasks($spaceId, $sections, $userId);

        $this->command?->info(sprintf(
            "DevSeeder: tenant %d, admin %d (%s / %s), space %d, %d sections, %d tasks.",
            $tenantId,
            $userId,
            self::EMAIL,
            self::PASSWORD,
            $spaceId,
            count($sections),
            $tasks
        ));
    }

    /**
     * ⚠️ `password_hash`, NOT `password`. Both columns exist -- the second is
     * Laravel's own and is never read, because User::getAuthPassword() returns
     * the first. Seeding `password` produces an account that looks complete and
     * cannot sign in.
     *
     * @return int
     */
    private function admin(): int
    {
        return (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Dev Admin',
            'full_name' => 'Dev Admin',
            'username' => 'dev',
            'email' => self::EMAIL,
            'password_hash' => Hash::make(self::PASSWORD),
            'is_active' => true,
            'is_superadmin' => true,
            'timezone' => 'Europe/Rome',
            'language_preference' => 'en',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /**
     * ⚠️ `tenant_id` IS NOT PASSED. The column defaults to
     * `current_setting('app.tenant_id')`, so the context set above is what fills
     * it -- naming it here would let a wrong context pass unnoticed.
     *
     * @param int $userId
     * @return int
     */
    private function space(int $userId): int
    {
        $spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Product',
            'description' => 'Everything the team is building.',
            'color' => '#4f46e5',
            'icon' => 'fa-rocket',
            'owner_user_id' => $userId,
            'visibility' => 'private',
            'created_at' => now(),
            'created_by' => $userId,
            'updated_at' => now(),
        ]);

        DB::table('space_members')->insert([
            'space_id' => $spaceId,
            'user_id' => $userId,
            'role' => \App\Models\SpaceMember::ROLE_OWNER,
            'created_by' => $userId,
            'created_at' => now(),
        ]);

        return $spaceId;
    }

    /**
     * @param int $spaceId
     * @param int $userId
     * @return array<int, int>
     */
    private function sections(int $spaceId, int $userId): array
    {
        $ids = [];

        foreach ([['To do', false], ['Doing', false], ['Done', true]] as $position => [$name, $isDone]) {
            $ids[] = (int) DB::table('sections')->insertGetId([
                'space_id' => $spaceId,
                'name' => $name,
                'rank' => $this->rank($position),
                'is_done_section' => $isDone,
                'created_at' => now(),
                'created_by' => $userId,
                'updated_at' => now(),
            ]);
        }

        return $ids;
    }

    /**
     * ⚠️ A TASK IS NOT IN A SPACE UNTIL `space_links` SAYS SO. The `space_id` on
     * the row is where it was born; the link row is where the card sits -- its
     * section, its rank, and whether that space is its home. A task written
     * without one exists, answers a query by id, and appears on no board.
     *
     * @param int $spaceId
     * @param array<int, int> $sections
     * @param int $userId
     * @return int How many were written.
     */
    private function tasks(int $spaceId, array $sections, int $userId): int
    {
        $rows = [
            ['Draft the launch checklist', 0, 'high', null],
            ['Write the seeder', 0, 'medium', null],
            ['Ship the Vite migration', 1, 'urgent', null],
            ['Retire window.t', 2, 'medium', 'done'],
            ['Decide on the sign-in story', 1, 'high', null],
            ['Measure the offline replay', 0, 'low', null],
        ];

        foreach ($rows as $position => [$title, $section, $priority, $state]) {
            $taskId = (int) DB::table('tasks')->insertGetId([
                'space_id' => $spaceId,
                'title' => $title,
                'type' => 'task',
                'priority' => $priority,
                'assigned_to' => $userId,
                'completed_at' => $state === 'done' ? now() : null,
                'completed_by' => $state === 'done' ? $userId : null,
                'created_at' => now(),
                'created_by' => $userId,
                'updated_at' => now(),
            ]);

            DB::table('space_links')->insert([
                'task_id' => $taskId,
                'space_id' => $spaceId,
                'section_id' => $sections[$section],
                'rank' => $this->rank($position),
                'is_home' => true,
                'is_listed' => true,
                'linked_at' => now(),
                'linked_by' => $userId,
            ]);
        }

        return count($rows);
    }

    /**
     * A rank that sorts by byte, the way the product's own ranks do.
     *
     * @param int $position
     * @return string
     */
    private function rank(int $position): string
    {
        return 'a' . str_pad((string) (($position + 1) * 8), 4, '0', STR_PAD_LEFT);
    }
}
