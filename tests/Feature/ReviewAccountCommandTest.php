<?php

namespace Tests\Feature;

use App\Models\Note;
use App\Models\User;
use App\Services\Auth\EmailConfirmations;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The App Review demo account: it signs in, and its work is readable under its
 * own context — a row written around the policies would count zero here.
 *
 * @package Tests\Feature
 */
class ReviewAccountCommandTest extends TestCase
{
    private const PASSWORD = 'a-long-enough-password';

    public function test_it_creates_a_filled_account_that_can_sign_in(): void
    {
        $this->artisan('piju:review-account', ['email' => 'review@piju.test', '--password' => self::PASSWORD])
            ->assertSuccessful();

        $user = User::where('email', 'review@piju.test')->firstOrFail();
        $tenantId = (int) DB::connection('pgsql_provisioning')->table('tenant_users')->where('user_id', $user->id)->value('tenant_id');
        TenantContext::apply([$tenantId], $tenantId, (int) $user->id);

        $this->assertSame(9, DB::table('space_links')->count());
        $this->assertSame(1, DB::table('tasks')->whereNotNull('completed_at')->count());
        $this->assertSame(1, Note::count());
        $this->assertSame(2, DB::table('habits')->where('user_id', $user->id)->count());

        // A review can outlast the days an unconfirmed account is given.
        $this->travel(60)->days();
        $this->assertFalse(app(EmailConfirmations::class)->past($user));

        $this->post('/login', ['email' => 'review@piju.test', 'password' => self::PASSWORD]);
        $this->assertAuthenticatedAs($user);
    }

    public function test_it_refuses_an_address_that_already_has_an_account(): void
    {
        $this->artisan('piju:review-account', ['email' => 'review@piju.test', '--password' => self::PASSWORD]);

        $this->artisan('piju:review-account', ['email' => 'review@piju.test', '--password' => self::PASSWORD])
            ->assertFailed();
    }
}
