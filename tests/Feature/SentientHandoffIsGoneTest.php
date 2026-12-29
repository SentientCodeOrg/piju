<?php

namespace Tests\Feature;

use App\Models\Identity;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The sign-in handed over from a Sentient OS instance was removed on
 * 2026-11-19, when the two products were decoupled.
 *
 * ⚠️ THE ROWS IT WROTE ARE STILL THERE — `identities` under `4l1`,
 * `ripa-network` and `redefine-food`, `sso_handoffs`, `tenants.sso_provider` —
 * so what is pinned here is that nothing answers at the old address and that a
 * leftover row is never drawn as a way in.
 */
class SentientHandoffIsGoneTest extends TestCase
{
    private function person(): User
    {
        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Was Staff', 'full_name' => 'Was Staff', 'email' => 'staff@piju.test',
            'password_hash' => Hash::make('a-long-enough-password'),
            'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT, 'user_id' => $id, 'role' => 'admin',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    public function test_the_old_callback_is_an_ordinary_404(): void
    {
        foreach (['4l1', 'ripa-network', 'redefine-food'] as $provider) {
            $this->get("/sso/{$provider}/callback?token=v1.e30.AAAA")->assertNotFound();
            $this->post("/sso/{$provider}/callback", ['decision' => 'allow'])->assertNotFound();
        }

        $this->assertGuest();
    }

    public function test_the_old_link_start_is_an_ordinary_404(): void
    {
        $this->actingAs($this->person())->post('/sso/ripa-network/link')->assertNotFound();
    }

    public function test_a_leftover_identity_is_not_drawn_as_a_linked_account(): void
    {
        $person = $this->person();
        Identity::create(['user_id' => $person->id, 'provider' => 'ripa-network', 'subject' => '2']);
        Identity::create(['user_id' => $person->id, 'provider' => 'google', 'subject' => 'sub-1']);

        $this->actingAs($person)->get('/account/security')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->has('identities', 1)
                ->where('identities.0.label', 'Google')
                ->missing('linkable'));
    }
}
