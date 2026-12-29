<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

/**
 * The pages people see when something is wrong.
 *
 * ⚠️ THE 404's WORDING IS A SECURITY PROPERTY, not decoration. Every controller
 * here answers an invisible row with 404 rather than 403 so that a refusal does
 * not confirm the row exists — and a page that then says "you do not have
 * permission" undoes exactly that. This file asserts the words.
 *
 * @package Tests\Feature
 */
class ErrorPagesTest extends TestCase
{
    /**
     * @return User
     */
    private function person(): User
    {
        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Me', 'email' => 'me@piju.test', 'password_hash' => Hash::make('irrelevant-but-long'),
            'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT, 'user_id' => $id, 'role' => 'admin',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    public function test_an_unknown_address_gets_the_products_own_404(): void
    {
        $response = $this->actingAs($this->person())->get('/no-such-page-here');

        $response->assertNotFound();
        $response->assertSee(__('errors.not_found_heading'));
        $response->assertSee('PiJu');
    }

    public function test_the_404_does_not_say_whether_the_thing_exists(): void
    {
        // ⚠️ THE POINT OF THE PAGE. "There is no such thing" and "there is, and
        // it is not yours" are answered with one sentence, because telling them
        // apart turns a 404 into a way of asking which spaces and tasks exist.
        $body = $this->actingAs($this->person())->get('/no-such-page-here')->getContent();

        foreach (['permission', 'not allowed', 'forbidden', 'Permesso', 'permiso'] as $leak) {
            $this->assertStringNotContainsStringIgnoringCase(
                $leak,
                $body,
                "The 404 page says \"{$leak}\", which distinguishes absence from refusal."
            );
        }
    }

    public function test_a_guest_hitting_an_unknown_address_is_not_shown_the_shell(): void
    {
        // The error layout deliberately extends nothing of the application's:
        // a page that rendered the signed-in shell would depend on the thing
        // that may have just failed.
        $body = $this->get('/no-such-page-here')->getContent();

        $this->assertStringNotContainsString('tasks-shell', $body);
        $this->assertStringNotContainsString('@vite', $body);
    }

    public function test_every_status_this_application_can_answer_has_a_page(): void
    {
        // ⚠️ A MISSING FILE IS SILENT: Laravel falls back to its own black
        // page, which is not wrong, only unbranded and in the wrong language.
        foreach ([403, 404, 419, 429, 500, 503] as $status) {
            $this->assertFileExists(
                resource_path("views/errors/{$status}.blade.php"),
                "No error page for {$status}."
            );
        }
    }

    public function test_each_page_renders_with_its_own_words(): void
    {
        $expected = [
            403 => 'forbidden_heading',
            404 => 'not_found_heading',
            419 => 'expired_heading',
            429 => 'too_many_heading',
            500 => 'server_heading',
            503 => 'maintenance_heading',
        ];

        foreach ($expected as $status => $key) {
            $html = view("errors.{$status}")->render();

            // ⚠️ THE HEADING AND THE CODE, so a page that extends the layout
            // but forgot its @section still fails. A blank card renders fine.
            $this->assertStringContainsString(__("errors.{$key}"), $html, "errors/{$status} has no heading.");
            $this->assertStringContainsString((string) $status, $html, "errors/{$status} does not show its code.");
        }
    }
}
