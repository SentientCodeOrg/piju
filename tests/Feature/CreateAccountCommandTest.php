<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

/**
 * The command that makes the first account, before registration exists.
 *
 * @package Tests\Feature
 */
class CreateAccountCommandTest extends TestCase
{
    private const PASSWORD = 'a-long-enough-password';

    public function test_it_creates_an_account_that_can_sign_in(): void
    {
        $this->artisan('piju:create-account', [
            'email' => 'first@piju.test',
            '--password' => self::PASSWORD,
            '--name' => 'First Person',
        ])->assertSuccessful();

        $user = User::where('email', 'first@piju.test')->firstOrFail();

        $this->assertSame('First Person', $user->full_name);
        $this->assertTrue($user->is_active);

        // ⚠️ `password_hash`, NOT `password`. Both columns exist — the second is
        // the framework's and is nullable here — and writing the wrong one
        // creates an account that looks complete and can never sign in.
        $this->assertTrue(Hash::check(self::PASSWORD, $user->password_hash));

        $this->post('/login', ['email' => 'first@piju.test', 'password' => self::PASSWORD]);
        $this->assertAuthenticatedAs($user);
    }

    public function test_it_gives_them_a_personal_workspace(): void
    {
        $this->artisan('piju:create-account', [
            'email' => 'first@piju.test',
            '--password' => self::PASSWORD,
        ])->assertSuccessful();

        $user = User::where('email', 'first@piju.test')->firstOrFail();

        $this->assertTrue(
            DB::connection('pgsql_provisioning')->table('tenants')
                ->where('personal_for_user_id', $user->id)->exists(),
            'No personal workspace was created, so every policy has a hole for this person.'
        );
    }

    public function test_it_refuses_an_address_that_already_has_an_account(): void
    {
        $this->artisan('piju:create-account', ['email' => 'first@piju.test', '--password' => self::PASSWORD]);

        $this->artisan('piju:create-account', ['email' => 'first@piju.test', '--password' => self::PASSWORD])
            ->assertFailed();

        $this->assertSame(1, User::where('email', 'first@piju.test')->count());
    }

    public function test_it_refuses_a_short_password(): void
    {
        $this->artisan('piju:create-account', ['email' => 'first@piju.test', '--password' => 'short'])
            ->assertFailed();

        $this->assertSame(0, User::where('email', 'first@piju.test')->count());
    }

    public function test_inactive_accounts_cannot_sign_in(): void
    {
        $this->artisan('piju:create-account', [
            'email' => 'off@piju.test',
            '--password' => self::PASSWORD,
            '--inactive' => true,
        ])->assertSuccessful();

        $this->post('/login', ['email' => 'off@piju.test', 'password' => self::PASSWORD]);
        $this->assertGuest();
    }
}
