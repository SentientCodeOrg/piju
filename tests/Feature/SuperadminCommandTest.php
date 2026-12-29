<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The only way the superadmin flag is set: a shell on the server.
 *
 * ⚠️ WHAT IS PINNED IS THE ABSENCE AS MUCH AS THE COMMAND. There is no
 * request that writes `is_superadmin` — RegisterTest holds that — so a
 * customer can neither reach the system section nor grant themselves the way
 * in. This proves the one path that does exist works and cannot leave the
 * deployment with nobody.
 */
class SuperadminCommandTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 71, 'name' => 'Root', 'email' => 'root@example.test', 'password' => 'x', 'is_superadmin' => true],
            ['id' => 72, 'name' => 'Person', 'email' => 'person@example.test', 'password' => 'x', 'is_superadmin' => false],
        ]);
    }

    public function test_grant_opens_the_system_section_to_them(): void
    {
        $this->artisan('piju:superadmin', ['action' => 'grant', 'email' => 'person@example.test'])
            ->assertSuccessful();

        $this->assertTrue((bool) User::find(72)->is_superadmin);

        $this->actingAs(User::find(72))->get('/system/usage')->assertOk();
    }

    public function test_revoke_closes_it(): void
    {
        $this->artisan('piju:superadmin', ['action' => 'grant', 'email' => 'person@example.test'])->assertSuccessful();
        $this->artisan('piju:superadmin', ['action' => 'revoke', 'email' => 'person@example.test'])->assertSuccessful();

        $this->assertFalse((bool) User::find(72)->is_superadmin);
        $this->actingAs(User::find(72))->get('/system/usage')->assertStatus(403);
    }

    /** ⚠️ THE LAST ONE STAYS. A deployment with no superadmin has a section nobody can open. */
    public function test_the_only_superadmin_cannot_be_revoked(): void
    {
        $this->artisan('piju:superadmin', ['action' => 'revoke', 'email' => 'root@example.test'])
            ->assertFailed();

        $this->assertTrue((bool) User::find(71)->is_superadmin);
    }

    public function test_an_unknown_address_is_refused(): void
    {
        $this->artisan('piju:superadmin', ['action' => 'grant', 'email' => 'nobody@example.test'])
            ->assertFailed();
    }

    public function test_list_names_who_holds_it(): void
    {
        $this->artisan('piju:superadmin', ['action' => 'list'])
            ->expectsOutputToContain('root@example.test')
            ->doesntExpectOutputToContain('person@example.test')
            ->assertSuccessful();
    }
}
