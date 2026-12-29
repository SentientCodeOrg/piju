<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        // `tenants` is scoped by its own id — you see the tenants you belong to.
        Rls::protect('tenants', 'id');

        Rls::protect('tenant_users');
        Rls::protect('teams');
        Rls::protect('team_members');

        // The reporting role reads across tenants. Default privileges are
        // per-database, so they are granted here rather than in the container's
        // init script — otherwise the test database silently has none.
        $reporting = config('database.connections.pgsql_reporting.username');
        if ($reporting) {
            DB::statement("GRANT USAGE ON SCHEMA public TO {$reporting}");
            DB::statement("GRANT SELECT ON ALL TABLES IN SCHEMA public TO {$reporting}");
            DB::statement("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO {$reporting}");
        }

        // Signup writes tenants and the first membership, and nothing else.
        $provisioning = config('database.connections.pgsql_provisioning.username');
        if ($provisioning) {
            DB::statement("GRANT USAGE ON SCHEMA public TO {$provisioning}");
            DB::statement("GRANT SELECT, INSERT, UPDATE ON tenants, tenant_users, users TO {$provisioning}");
            DB::statement("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO {$provisioning}");
        }
    }

    public function down(): void
    {
        foreach (['tenants', 'tenant_users', 'teams', 'team_members'] as $table) {
            DB::statement("ALTER TABLE {$table} NO FORCE ROW LEVEL SECURITY");
            DB::statement("ALTER TABLE {$table} DISABLE ROW LEVEL SECURITY");
            foreach (['select', 'insert', 'update', 'delete'] as $verb) {
                DB::statement("DROP POLICY IF EXISTS {$table}_{$verb} ON {$table}");
            }
        }
    }
};
