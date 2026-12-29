<?php

namespace Tests\Feature;

use Tests\TestCase;

/**
 * The root is the application, and it is behind the door.
 *
 * ⚠️ THIS REPLACES THE STARTER KIT'S ExampleTest, which asked `/` for a 200.
 * That was true of Laravel's welcome page and is false of what stands there
 * now: `/` is Home, the product's own front page, and a stranger must not see
 * one. Deleting the test would have left the move unpinned; asserting the
 * REFUSAL pins the half that matters.
 *
 * ⚠️ AND IT PINS THAT THE PAGES LEFT `/tasks`. Every inner page moved to the
 * root — `/mine`, `/focus`, `/1` — so the old prefix must 404 rather than
 * quietly still work from a stale route cache. A test that only checked the new
 * URLs would pass just as well with both sets live.
 */
class RootIsTheApplicationTest extends TestCase
{
    public function test_a_stranger_at_the_root_is_sent_to_sign_in(): void
    {
        $this->get('/')->assertRedirect(route('login'));
    }

    public function test_the_signed_in_reader_gets_home_at_the_root(): void
    {
        $this->actingAs($this->anAdmin())->get('/')->assertStatus(200);
    }

    /**
     * ⚠️ THE PREMISE, and without it the assertions below are satisfied by an
     * application with no routes at all.
     */
    public function test_the_inner_pages_answer_at_the_root(): void
    {
        $reader = $this->anAdmin();

        foreach (['/mine', '/spaces', '/focus', '/stats', '/habits', '/trash', '/activity'] as $path) {
            $this->actingAs($reader)->get($path)->assertStatus(200, $path . ' should be a page');
        }
    }

    public function test_nothing_answers_under_the_old_prefix_any_more(): void
    {
        $reader = $this->anAdmin();

        foreach (['/tasks', '/tasks/mine', '/tasks/spaces', '/tasks/focus'] as $path) {
            $this->actingAs($reader)->get($path)->assertStatus(404, $path . ' should be gone');
        }
    }

    /**
     * The seeded-style admin every case here signs in as.
     *
     * @return \App\Models\User
     */
    private function anAdmin(): \App\Models\User
    {
        $id = \Illuminate\Support\Facades\DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Root Reader',
            'email' => 'root-reader@example.test',
            'password_hash' => bcrypt('x'),
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        \Illuminate\Support\Facades\DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'admin',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return \App\Models\User::findOrFail($id);
    }
}
