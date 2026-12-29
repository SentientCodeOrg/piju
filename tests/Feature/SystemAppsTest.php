<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * /system/apps/{desktop,mobile}, the Apps table on /system/users/{id}, and
 * the `X-Piju-Client` header that feeds both.
 */
class SystemAppsTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 961, 'name' => 'Root', 'email' => 'root@apps.test', 'password' => 'x', 'is_superadmin' => true, 'full_name' => 'Root'],
            ['id' => 962, 'name' => 'Person', 'email' => 'person@apps.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Pat Person'],
        ]);
    }

    public function test_an_app_names_itself_on_its_token_and_a_bad_header_is_ignored(): void
    {
        $token = User::find(962)->createToken('Pat’s iPhone');
        $id = $token->accessToken->id;
        $ota = '0b0a9f0e-1c2d-4e5f-8a9b-0c1d2e3f4a5b';

        $this->withToken($token->plainTextToken)->withHeader('X-Piju-Client', "ios/1.0.0 {$ota}")
            ->getJson('/api/user')->assertOk();

        $row = DB::table('personal_access_tokens')->where('id', $id)->first();
        $this->assertSame(['ios', '1.0.0', $ota], [$row->client_app, $row->client_version, $row->client_update]);

        $this->withToken($token->plainTextToken)->withHeader('X-Piju-Client', '<script>/1')
            ->getJson('/api/user')->assertOk();

        $this->assertSame('ios', DB::table('personal_access_tokens')->where('id', $id)->value('client_app'));
    }

    public function test_the_pages_are_superadmin_only(): void
    {
        $this->actingAs(User::find(962))->get('/system/apps/desktop')->assertStatus(403);
        $this->actingAs(User::find(961))->get('/system/apps/desktop')->assertOk();
        $this->actingAs(User::find(961))->get('/system/apps/tablet')->assertNotFound();
    }

    public function test_each_tab_lists_its_own_apps_with_version_and_last_access(): void
    {
        $this->stamp($this->token('PiJu Desktop'), 'desktop', '0.1.9', now()->subDay());
        $this->stamp($this->token('Pat’s iPhone'), 'ios', '1.0.0', now()->subDays(10));
        $this->stamp($this->token('Pat’s Pixel'), 'android', '1.0.0', now()->subDays(40));
        $this->token('A script'); // no app ever named itself on it

        $desktop = $this->props($this->actingAs(User::find(961))->get('/system/apps/desktop'));
        $this->assertSame(['PiJu Desktop'], array_column($desktop['installs'], 'device'));
        $this->assertSame('0.1.9', $desktop['installs'][0]['version']);
        $this->assertSame('/system/users/962', $desktop['installs'][0]['href']);
        $this->assertFalse($desktop['showApp']);

        $mobile = $this->props($this->actingAs(User::find(961))->get('/system/apps/mobile'));
        $this->assertSame(['Pat’s iPhone', 'Pat’s Pixel'], array_column($mobile['installs'], 'device'));
        $this->assertSame(['2', '0', '1', '1', '1'], array_column($mobile['cards'], 'value'));
        $this->assertCount(2, $mobile['versions']);
    }

    public function test_an_ota_update_is_shown_with_its_date(): void
    {
        DB::table('ota_updates')->insert([
            'update_id' => '0b0a9f0e-1c2d-4e5f-8a9b-0c1d2e3f4a5b', 'kind' => 'update', 'platform' => 'ios',
            'runtime_version' => str_repeat('a', 40), 'commit_time' => '2026-09-30 10:00:00+00',
            'body' => '{}', 'signature' => 'x', 'keyid' => 'main',
        ]);
        $id = $this->token('Pat’s iPhone');
        $this->stamp($id, 'ios', '1.0.0', now());
        DB::table('personal_access_tokens')->where('id', $id)->update(['client_update' => '0b0a9f0e-1c2d-4e5f-8a9b-0c1d2e3f4a5b']);

        $mobile = $this->props($this->actingAs(User::find(961))->get('/system/apps/mobile'));

        $this->assertStringStartsWith('1.0.0 · update of ', $mobile['installs'][0]['version']);
    }

    public function test_the_person_page_lists_their_apps(): void
    {
        $this->stamp($this->token('PiJu Desktop'), 'desktop', '0.1.9', now());

        $props = $this->props($this->actingAs(User::find(961))->get('/system/users/962'), 'System/User');

        $this->assertSame('Desktop', $props['person']['apps'][0]['app']);
        $this->assertSame('0.1.9', $props['person']['apps'][0]['version']);
        $this->assertNotSame('—', $props['person']['apps'][0]['lastUsed']);
    }

    private function token(string $name): int
    {
        return (int) User::find(962)->createToken($name)->accessToken->id;
    }

    private function stamp(int $id, string $app, string $version, $lastUsed): void
    {
        DB::table('personal_access_tokens')->where('id', $id)
            ->update(['client_app' => $app, 'client_version' => $version, 'last_used_at' => $lastUsed]);
    }

    private function props(TestResponse $response, string $component = 'System/Apps'): array
    {
        $props = [];

        $response->assertInertia(function (AssertableInertia $page) use (&$props, $component): void {
            $page->component($component);
            $props = $page->toArray()['props'];
        });

        return $props;
    }
}
