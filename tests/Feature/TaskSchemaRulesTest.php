<?php

namespace Tests\Feature;

use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\RefusesUnderRls;
use Tests\TestCase;

/**
 * The rules the baseline was authored to hold, asserted against the database
 * rather than trusted from the migration. Each of these was a real defect
 * somewhere upstream.
 */
class TaskSchemaRulesTest extends TestCase
{
    use RefusesUnderRls;

    public function test_no_naive_timestamps_survive(): void
    {
        $naive = DB::select(
            "SELECT table_name, column_name FROM information_schema.columns
              WHERE table_schema = 'public' AND data_type = 'timestamp without time zone'
              ORDER BY 1, 2"
        );

        // Framework-owned tables are left as the framework writes them: Sanctum
        // and the queue read these columns, and a divergence here buys nothing.
        $frameworkOwned = ['failed_jobs', 'password_reset_tokens', 'personal_access_tokens'];

        $ours = array_values(array_filter(
            $naive,
            static fn ($c) => ! in_array($c->table_name, $frameworkOwned, true)
        ));

        $this->assertSame(
            [],
            array_map(static fn ($c) => "{$c->table_name}.{$c->column_name}", $ours),
            'a multi-tenant product spans time zones; use timestampTz / timestampsTz'
        );
    }

    public function test_json_columns_are_jsonb(): void
    {
        $plain = DB::select(
            "SELECT table_name, column_name FROM information_schema.columns
              WHERE table_schema = 'public' AND data_type = 'json' ORDER BY 1, 2"
        );

        $this->assertSame([], $plain);
    }

    public function test_every_rank_column_is_not_null(): void
    {
        $nullable = DB::select(
            "SELECT table_name FROM information_schema.columns
              WHERE table_schema = 'public' AND column_name = 'rank' AND is_nullable = 'YES'
              ORDER BY 1"
        );

        $this->assertSame(
            [],
            $nullable,
            'Postgres sorts NULL last ascending where MySQL and sqlite sort it first, and the '
            . 'ordering code documents relying on first'
        );
    }

    public function test_client_token_uniques_are_global_and_never_tenant_scoped(): void
    {
        $rows = DB::select(
            "SELECT t.relname AS table_name, i.relname AS index_name,
                    array_to_string(array_agg(a.attname ORDER BY a.attnum), ',') AS cols
               FROM pg_index x
               JOIN pg_class t ON t.oid = x.indrelid
               JOIN pg_class i ON i.oid = x.indexrelid
               JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY (x.indkey)
              WHERE x.indisunique AND t.relnamespace = 'public'::regnamespace
              GROUP BY 1, 2 HAVING array_to_string(array_agg(a.attname ORDER BY a.attnum), ',') LIKE '%client_token%'
              ORDER BY 1"
        );

        $this->assertNotEmpty($rows, 'no client_token uniques found — this would pass vacuously');

        foreach ($rows as $row) {
            $this->assertStringNotContainsString(
                'tenant_id',
                $row->cols,
                "{$row->table_name}.{$row->index_name} is tenant-scoped. The active tenant is exactly "
                . 'what changed while an offline write sat in the queue, so this turns an idempotent '
                . 'replay into a double write.'
            );
        }
    }

    /** The V1 invariant: a link row lives in the same tenant as the task it joins. */
    public function test_a_link_cannot_join_a_task_in_another_tenant(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 7, 'name' => 'A', 'email' => 'a@example.test', 'password' => 'x'],
        ]);
        $p = new TenantProvisioner();
        $a = $p->workspace('Org A', ownerId: 7);
        $b = $p->workspace('Org B', ownerId: 7);

        TenantContext::apply([$a, $b], $a);
        $spaceA = DB::table('spaces')->insertGetId([
            'tenant_id' => $a, 'name' => 'A space', 'visibility' => 'private', 'created_at' => now(),
        ]);
        $taskA = DB::table('tasks')->insertGetId([
            'tenant_id' => $a, 'space_id' => $spaceA, 'title' => 'A task',
            'priority' => 'medium', 'created_at' => now(), 'updated_at' => now(),
        ]);

        // Same tenant: allowed.
        DB::table('space_links')->insert([
            'tenant_id' => $a, 'task_id' => $taskA, 'space_id' => $spaceA,
            'rank' => 'a0', 'is_home' => true, 'linked_at' => now(),
        ]);

        // Org B trying to link org A's task — refused by the composite key, not
        // by a service check. 23503 is foreign_key_violation.
        TenantContext::apply([$a, $b], $b);
        $spaceB = DB::table('spaces')->insertGetId([
            'tenant_id' => $b, 'name' => 'B space', 'visibility' => 'private', 'created_at' => now(),
        ]);

        $this->assertDatabaseRefuses(
            fn () => DB::table('space_links')->insert([
                'tenant_id' => $b, 'task_id' => $taskA, 'space_id' => $spaceB,
                'rank' => 'a0', 'is_home' => false, 'linked_at' => now(),
            ]),
            '23503'
        );
    }

    /**
     * ⚠️ ASSERTS THE COLLATION IS SET, not that no column lacks one — because
     * "no column has the wrong collation" passes for free on an empty result.
     */
    public function test_every_rank_column_sorts_by_byte_not_by_locale(): void
    {
        $rows = DB::select(
            "SELECT table_name, coalesce(collation_name, 'default') AS collation
               FROM information_schema.columns
              WHERE table_schema = 'public' AND column_name = 'rank'
              ORDER BY 1"
        );

        $this->assertNotEmpty($rows, 'no rank columns found — the guard would pass vacuously');

        foreach ($rows as $row) {
            $this->assertSame(
                'C',
                $row->collation,
                "{$row->table_name}.rank sorts by locale. PostgreSQL's default ignores "
                . "punctuation on the first pass; PHP's strcmp() and JavaScript's `<` do not. "
                . 'The server and the browser would disagree about the order of a board.'
            );
        }
    }

    /** The disagreement itself, so the reason survives the rule. */
    public function test_the_default_collation_really_does_disagree_with_strcmp(): void
    {
        $sample = ['a1', 'A1', 'a-1', 'a_1', 'a11', 'a9'];

        $byLocale = DB::selectOne(
            "SELECT string_agg(v, ',' ORDER BY v) AS s
               FROM (VALUES ('a1'),('A1'),('a-1'),('a_1'),('a11'),('a9')) t(v)"
        )->s;
        $byByte = DB::selectOne(
            "SELECT string_agg(v, ',' ORDER BY v COLLATE \"C\") AS s
               FROM (VALUES ('a1'),('A1'),('a-1'),('a_1'),('a11'),('a9')) t(v)"
        )->s;

        usort($sample, 'strcmp');

        $this->assertNotSame($byLocale, $byByte, 'if these ever agree, this rule is obsolete');
        $this->assertSame(implode(',', $sample), $byByte, 'byte order is what strcmp() does');
    }
}
