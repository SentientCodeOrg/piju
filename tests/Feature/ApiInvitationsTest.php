<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\Invitations;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The bearer door onto the invitations addressed to the signed-in person —
 * `GET /api/v1/invitations` and the accept/decline pair — and the People
 * box's `api.*` twin, which must answer exactly as the web does.
 */
final class ApiInvitationsTest extends TestCase
{
    use BuildsTaskSchema;

    private const A = TestCase::TENANT;

    private User $boss;
    private User $invitee;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->boss = $this->prove($this->tenantAdmin('boss'));
        $this->invitee = $this->memberless('invitee');
    }

    private function as(User $user): array
    {
        $this->app['auth']->forgetGuards();

        return ['Authorization' => 'Bearer ' . $user->createToken('t', [DeviceTokens::READ, DeviceTokens::WRITE])->plainTextToken];
    }

    private function prove(User $user): User
    {
        DB::connection('pgsql_provisioning')->table('users')->where('id', $user->id)->update(['email_verified_at' => now()]);

        return User::findOrFail($user->id);
    }

    private function invite(string $email = 'invitee@example.test'): int
    {
        TenantContext::apply([self::A], self::A);
        app(Invitations::class)->create(self::A, (int) $this->boss->id, 'member', $email);

        return (int) DB::connection('pgsql_reporting')->table('invitations')->where('email', $email)->value('id');
    }

    public function test_the_list_is_empty_until_the_address_is_proven(): void
    {
        $this->invite();

        $this->getJson('/api/v1/invitations', $this->as($this->invitee))->assertOk()->assertJson(['invitations' => []]);

        $proven = $this->prove($this->invitee);

        $list = $this->getJson('/api/v1/invitations', $this->as($proven))->assertOk()->json('invitations');

        $this->assertCount(1, $list);
        $this->assertSame(self::A, $list[0]['tenant_id']);
        $this->assertSame('member', $list[0]['role']);
        $this->assertNotEmpty($list[0]['tenant_name']);
        $this->assertNotFalse(\DateTimeImmutable::createFromFormat(DATE_ATOM, $list[0]['expires_at']));
    }

    public function test_accepting_joins_and_answers_the_workspace(): void
    {
        $id = $this->invite();
        $proven = $this->prove($this->invitee);

        $this->postJson("/api/v1/invitations/{$id}/accept", [], $this->as($proven))
            ->assertOk()->assertJson(['tenant_id' => self::A]);

        $this->assertNotNull(
            DB::connection('pgsql_reporting')->table('tenant_users')
                ->where('tenant_id', self::A)->where('user_id', $proven->id)->value('role')
        );
    }

    public function test_declining_deletes_it(): void
    {
        $id = $this->invite();
        $proven = $this->prove($this->invitee);

        $this->postJson("/api/v1/invitations/{$id}/decline", [], $this->as($proven))
            ->assertOk()->assertJson(['declined' => true]);

        $this->assertFalse(DB::connection('pgsql_reporting')->table('invitations')->where('id', $id)->exists());
    }

    public function test_somebody_elses_id_is_refused_like_a_missing_one(): void
    {
        $id = $this->invite();
        $other = $this->prove($this->memberless('other'));

        $mine = $this->postJson("/api/v1/invitations/{$id}/decline", [], $this->as($other))->assertStatus(422);
        $missing = $this->postJson('/api/v1/invitations/999999/decline', [], $this->as($other))->assertStatus(422);

        $this->assertSame($missing->json(), $mine->json());
        $this->assertSame('invitation_unknown', $mine->json('reason'));
        $this->assertNotEmpty($mine->json('error'));
        $this->assertTrue(DB::connection('pgsql_reporting')->table('invitations')->where('id', $id)->exists());

        $this->postJson("/api/v1/invitations/{$id}/accept", [], $this->as($other))->assertStatus(422)
            ->assertJsonPath('reason', 'invitation_unknown');
    }

    public function test_an_unproven_address_cannot_decline(): void
    {
        $id = $this->invite();

        $this->postJson("/api/v1/invitations/{$id}/decline", [], $this->as($this->invitee))
            ->assertStatus(422)->assertJsonPath('reason', 'invitation_unknown');

        $this->assertTrue(DB::connection('pgsql_reporting')->table('invitations')->where('id', $id)->exists());
    }

    /** ⚠️ THE PEOPLE BOX ON `api.*` IS THE WEB'S CONTROLLER, and says the same. */
    public function test_the_api_add_invites_an_account_without_adding_or_naming_it(): void
    {
        $withAccount = $this->postJson(
            '/api/v1/workspace/' . self::A . '/people/add',
            ['person' => 'invitee@example.test', 'role' => 'member'],
            $this->as($this->boss)
        )->assertOk()->assertJsonPath('ok', true);

        $without = $this->postJson(
            '/api/v1/workspace/' . self::A . '/people/add',
            ['person' => 'nobody@example.test', 'role' => 'member'],
            $this->as($this->boss)
        )->assertOk()->assertJsonPath('ok', true);

        $this->assertNull(
            DB::connection('pgsql_reporting')->table('tenant_users')
                ->where('tenant_id', self::A)->where('user_id', $this->invitee->id)->value('role')
        );
        $this->assertSame(
            1,
            DB::connection('pgsql_reporting')->table('invitations')->where('email', 'invitee@example.test')->count()
        );
        $this->assertStringNotContainsString('Invitee', (string) $withAccount->getContent());
        $this->assertSame(
            str_replace('nobody@example.test', 'X', (string) $without->json('message')),
            str_replace('invitee@example.test', 'X', (string) $withAccount->json('message'))
        );

        $this->postJson(
            '/api/v1/workspace/' . self::A . '/people/add',
            ['person' => 'invitee', 'role' => 'member'],
            $this->as($this->boss)
        )->assertOk()->assertJsonPath('ok', false);
    }
}
