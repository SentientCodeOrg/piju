<?php

namespace Tests\Feature;

use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class RegionalLanguagePreferenceTest extends TestCase
{
    public function test_provencal_preferences_fit_and_rollback_never_truncates_them(): void
    {
        $connection = DB::connection('pgsql_provisioning');
        $id = $connection->table('users')->insertGetId([
            'name' => 'Regional reader', 'email' => 'regional@piju.test',
            'language_preference' => 'oc-provenc',
            'created_at' => now(), 'updated_at' => now(),
        ]);
        $this->assertSame('oc-provenc', $connection->table('users')->where('id', $id)->value('language_preference'));

        $migration = require base_path('database/migrations/2026_10_04_120000_language_preferences_accept_regional_variants.php');
        try {
            $migration->down();
            $this->fail('Rollback must refuse to truncate a longer language preference.');
        } catch (QueryException $exception) {
            $this->assertSame('22001', $exception->errorInfo[0]);
        } finally {
            $migration->up();
        }
        $this->assertSame('oc-provenc', $connection->table('users')->where('id', $id)->value('language_preference'));
    }
}
