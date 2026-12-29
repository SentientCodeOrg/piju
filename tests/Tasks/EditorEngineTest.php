<?php

namespace Tests\Tasks;

use App\Http\Middleware\HandleInertiaRequests;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\EditorEngine;
use App\Services\SystemAudit;
use App\Support\SystemSettings;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The editor's two switches (collaborative-editing plan D8, §6): `piju:editor`
 * round-trips and records itself, the reader's engine reaches the layout's meta
 * and `/v1/live`, and a switch changes the Inertia version.
 */
final class EditorEngineTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        // ⚠️ A STATIC MEMO NOTHING ELSE RESETS between tests.
        SystemSettings::clearCache();
    }

    protected function tearDown(): void
    {
        SystemSettings::clearCache();
        parent::tearDown();
    }

    private function person(string $name, bool $superadmin = false): User
    {
        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => $name, 'full_name' => $name, 'email' => $name . '@piju.test',
            'is_superadmin' => $superadmin, 'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT, 'user_id' => $id, 'role' => 'admin',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    /** @return list<array<string, mixed>> */
    private function audit(): array
    {
        return DB::table(SystemAudit::TABLE)->where('action', SystemAudit::EDITOR_SWITCHED)->orderBy('id')->get()
            ->map(fn ($row) => ['actor' => $row->actor_user_id, 'details' => json_decode((string) $row->details, true)])
            ->all();
    }

    public function test_the_layout_says_rich_off_by_default(): void
    {
        $this->actingAs($this->person('reader', true))->get('/account/profile')->assertOk()
            ->assertSee('<meta name="piju-editor" content="rich off">', false);
    }

    public function test_the_switch_round_trips_and_records_each_change_once(): void
    {
        $this->artisan('piju:editor')->expectsOutput('engine=rich collab=off phone=off')->assertSuccessful();
        $this->assertSame([], $this->audit(), 'Reading the switches is not an act.');

        $this->artisan('piju:editor', ['--engine' => 'prose:superadmins'])->assertSuccessful();
        $this->artisan('piju:editor', ['--collab' => 'superadmins'])->assertSuccessful();
        $this->artisan('piju:editor', ['--collab' => 'superadmins'])->assertSuccessful();

        $this->assertSame('prose:superadmins', EditorEngine::engine());
        $this->assertSame('superadmins', EditorEngine::collab());
        // assertEquals: jsonb keeps its own key order.
        $this->assertEquals([
            ['actor' => null, 'details' => ['command' => 'piju:editor', 'before' => ['engine' => 'rich', 'collab' => 'off', 'phone' => 'off'], 'after' => ['engine' => 'prose:superadmins', 'collab' => 'off', 'phone' => 'off']]],
            ['actor' => null, 'details' => ['command' => 'piju:editor', 'before' => ['engine' => 'prose:superadmins', 'collab' => 'off', 'phone' => 'off'], 'after' => ['engine' => 'prose:superadmins', 'collab' => 'superadmins', 'phone' => 'off']]],
        ], $this->audit());

        // The kill switch, in one call, judged together.
        $this->artisan('piju:editor', ['--engine' => 'rich', '--collab' => 'off'])->assertSuccessful();
        $this->assertSame('rich,off', EditorEngine::stamp());
        $this->assertCount(3, $this->audit());
    }

    public function test_the_old_editor_is_refused_while_rooms_may_be_open(): void
    {
        $this->artisan('piju:editor', ['--engine' => 'prose', '--collab' => 'on'])->assertSuccessful();
        $this->artisan('piju:editor', ['--engine' => 'rich'])->assertFailed();
        $this->artisan('piju:editor', ['--engine' => 'fancy'])->assertFailed();
        $this->artisan('piju:editor', ['--collab' => 'sometimes'])->assertFailed();

        $this->assertSame('prose,on', EditorEngine::stamp());
        $this->assertCount(1, $this->audit());
    }

    public function test_each_reader_gets_their_cohort(): void
    {
        $admin = $this->person('admin', true);
        $reader = $this->person('reader');

        $this->artisan('piju:editor', ['--engine' => 'prose:superadmins', '--collab' => 'superadmins'])->assertSuccessful();
        $this->assertSame('prose on', EditorEngine::meta($admin));
        $this->assertSame('rich off', EditorEngine::meta($reader));
        $this->assertSame('rich off', EditorEngine::meta(null));

        // Outside the cohort a prose reader may still be granted a room stored lately (§5.8): asked, not skipped.
        $this->artisan('piju:editor', ['--engine' => 'prose'])->assertSuccessful();
        $this->assertSame('prose on', EditorEngine::meta($reader));


        $this->actingAs($admin)->get('/account/profile')->assertOk()
            ->assertSee('<meta name="piju-editor" content="prose on">', false);

        // Off is the one word a client skips the ticket on.
        $this->artisan('piju:editor', ['--collab' => 'off'])->assertSuccessful();
        $this->assertSame('prose off', EditorEngine::meta($reader));
        $this->assertSame('prose off', EditorEngine::meta($admin));
    }

    public function test_the_phone_switch_defaults_off_and_follows_meta_when_granted(): void
    {
        $admin = $this->person('admin', true);
        $reader = $this->person('reader');

        $this->artisan('piju:editor', ['--engine' => 'prose', '--collab' => 'on'])->assertSuccessful();

        // Default off: the web is already `prose on`, the phone is still the old page.
        $this->assertSame('off', EditorEngine::phoneSetting());
        $this->assertSame('prose on', EditorEngine::meta($admin));
        $this->assertSame('rich off', EditorEngine::phone($admin));
        $this->assertSame('rich off', EditorEngine::phone($reader));

        $this->artisan('piju:editor', ['--phone' => 'superadmins'])->assertSuccessful();
        $this->assertSame('prose on', EditorEngine::phone($admin));
        $this->assertSame('rich off', EditorEngine::phone($reader));
        $this->assertSame('rich off', EditorEngine::phone(null));

        $this->artisan('piju:editor', ['--phone' => 'on'])->assertSuccessful();
        $this->assertSame('prose on', EditorEngine::phone($reader));

        // `on` follows meta: collab off on the web is `prose off` on the phone too.
        $this->artisan('piju:editor', ['--collab' => 'off'])->assertSuccessful();
        $this->assertSame('prose off', EditorEngine::phone($reader));

        $this->artisan('piju:editor', ['--phone' => 'sometimes'])->assertFailed();
        $this->assertSame('on', EditorEngine::phoneSetting());
    }

    public function test_the_phone_switch_records_itself_and_leaves_the_inertia_stamp_alone(): void
    {
        $this->artisan('piju:editor', ['--engine' => 'prose', '--collab' => 'on'])->assertSuccessful();
        $stamp = EditorEngine::stamp();

        $this->artisan('piju:editor', ['--phone' => 'superadmins'])->assertSuccessful();
        $this->artisan('piju:editor', ['--phone' => 'superadmins'])->assertSuccessful();

        $this->assertSame($stamp, EditorEngine::stamp(), 'The web\'s Inertia version must not move for a phone switch.');
        $audit = $this->audit();
        $this->assertCount(2, $audit, 'The engine/collab call and one phone change; the repeat records nothing.');
        $this->assertEquals([
            'command' => 'piju:editor',
            'before' => ['engine' => 'prose', 'collab' => 'on', 'phone' => 'off'],
            'after' => ['engine' => 'prose', 'collab' => 'on', 'phone' => 'superadmins'],
        ], $audit[1]['details']);
    }

    public function test_live_answers_the_phone_string_apart_from_the_web_one(): void
    {
        $admin = $this->person('admin', true);
        $reader = $this->person('reader');
        $this->artisan('piju:editor', ['--engine' => 'prose', '--collab' => 'on'])->assertSuccessful();

        // forgetGuards: the sanctum guard keeps the first request's user across calls in one test.
        $as = function (User $u) {
            $this->app['auth']->forgetGuards();

            return $this->getJson('/api/v1/live', ['Authorization' => 'Bearer ' . $u->createToken('t', [DeviceTokens::READ])->plainTextToken]);
        };

        $as($admin)->assertOk()->assertJsonPath('editor', 'prose on')->assertJsonPath('phone', 'rich off');

        $this->artisan('piju:editor', ['--phone' => 'superadmins'])->assertSuccessful();
        $as($admin)->assertOk()->assertJsonPath('editor', 'prose on')->assertJsonPath('phone', 'prose on');
        $as($reader)->assertOk()->assertJsonPath('phone', 'rich off');
    }

    public function test_the_desktop_reads_the_same_string_from_live(): void
    {
        $admin = $this->person('admin', true);
        $token = $admin->createToken('t', [DeviceTokens::READ])->plainTextToken;

        $this->artisan('piju:editor', ['--engine' => 'prose:superadmins'])->assertSuccessful();

        $this->getJson('/api/v1/live', ['Authorization' => 'Bearer ' . $token])->assertOk()->assertJsonPath('editor', 'prose off');
    }

    public function test_a_switch_changes_the_inertia_version(): void
    {
        $public = sys_get_temp_dir() . '/piju-editor-engine-' . getmypid();
        @mkdir($public . '/build', 0777, true);
        file_put_contents($public . '/build/manifest.json', '{}');
        $this->app->usePublicPath($public);

        try {
            $version = fn (): ?string => app(HandleInertiaRequests::class)->version(Request::create('/'));
            $before = $version();

            $this->artisan('piju:editor', ['--engine' => 'prose:superadmins'])->assertSuccessful();

            $this->assertNotNull($before);
            $this->assertNotSame($before, $version());
            $this->assertStringStartsWith(md5('{}') . '|', (string) $version());
        } finally {
            @unlink($public . '/build/manifest.json');
            @rmdir($public . '/build');
            @rmdir($public);
        }
    }
}
