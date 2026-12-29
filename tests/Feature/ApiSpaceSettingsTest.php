<?php

namespace Tests\Feature;

use App\Http\Middleware\IdempotentWrite;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\DefaultWorkspace;
use App\Support\Tenancy\TenantContext;
use App\Services\SpaceImage;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * A5 of dev-docs/2026-09-24-desktop-settings-and-language.md: a board's
 * Settings and masthead at `/api/v1/spaces/{space}/…`, the row deciding the
 * workspace (`findSpaceOr404()` → `actIn()`), the role checked in the service.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=a5 php vendor/bin/phpunit tests/Feature/ApiSpaceSettingsTest.php
 */
final class ApiSpaceSettingsTest extends TestCase
{
    use BuildsTaskSchema;

    private const A = TestCase::TENANT;

    private int $b;

    /** Member of A (default), admin of B, owner of the board in B. */
    private User $owner;

    /** Member of B, a viewer on the board. */
    private User $viewer;

    /** Member of B, not on the (private) board. */
    private User $colleague;

    /** Member of A only. */
    private User $stranger;

    private int $space;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->owner = $this->admin('owner');
        $this->viewer = $this->admin('viewer');
        $this->colleague = $this->admin('colleague');
        $this->stranger = $this->admin('stranger');

        $this->b = $this->secondWorkspace('Beta', $this->owner);
        DefaultWorkspace::set((int) $this->owner->id, self::A);
        $this->join($this->viewer, $this->b);
        $this->join($this->colleague, $this->b);

        $access = app(TaskAccessService::class);
        $spaces = new TaskSpaceService($access, new TaskNotifier($access));
        TenantContext::apply(TenantContext::membershipsFor((int) $this->owner->id), $this->b);
        $access->flush();

        $board = $spaces->create(['name' => 'Gala'], (int) $this->owner->id);
        $this->space = (int) $board->id;
        $spaces->addMember($board, (int) $this->viewer->id, 'viewer', (int) $this->owner->id);
        $access->flush();
    }

    protected function tearDown(): void
    {
        Storage::disk('local')->deleteDirectory(SpaceImage::DIRECTORY);

        parent::tearDown();
    }

    private function join(User $user, int $tenant): void
    {
        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => $tenant, 'user_id' => (int) $user->id, 'role' => 'member',
            'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    /** @param list<string> $abilities */
    private function as(User $user, array $abilities = [DeviceTokens::READ, DeviceTokens::WRITE], array $extra = []): array
    {
        $this->app['auth']->forgetGuards();
        app(TaskAccessService::class)->flush();

        return ['Authorization' => 'Bearer ' . $user->createToken('t', $abilities)->plainTextToken] + $extra;
    }

    private function db(): \Illuminate\Database\Connection
    {
        return DB::connection('pgsql_reporting');
    }

    private function useDatabaseSessions(): void
    {
        config(['session.driver' => 'database']);
        $this->app['session']->forgetDrivers();
    }

    // ------------------------------------------------------------- tenancy

    public function test_desktop_spaces_directory_uses_the_same_visible_rows_as_web(): void
    {
        $this->getJson('/api/v1/spaces')->assertUnauthorized();

        $owner = $this->getJson('/api/v1/spaces', $this->as($this->owner, [DeviceTokens::READ]))
            ->assertOk();
        $this->assertContains($this->space, array_column($owner->json('spaces'), 'id'));
        $owner->assertJsonPath('sort', 'name');

        $narrowed = $this->getJson('/api/v1/spaces?workspace=' . self::A, $this->as($this->owner, [DeviceTokens::READ]))
            ->assertOk();
        $this->assertNotContains($this->space, array_column($narrowed->json('spaces'), 'id'));

        $stranger = $this->getJson('/api/v1/spaces', $this->as($this->stranger, [DeviceTokens::READ]))
            ->assertOk();
        $this->assertNotContains($this->space, array_column($stranger->json('spaces'), 'id'));
    }

    public function test_desktop_can_fetch_create_options_and_create_in_a_chosen_workspace(): void
    {
        $headers = $this->as($this->owner);
        $template = (int) $this->postJson("/api/v1/spaces/{$this->space}/template", [
            'name' => 'Gala kit', 'parts' => ['sections'],
        ], $headers)->assertOk()->json('id');
        $this->getJson('/api/v1/spaces/create-options?tenant_id='.$this->b, $headers)
            ->assertOk()->assertJsonPath('workspaceId', $this->b)
            ->assertJsonPath('templates.0.id', $template);
        $this->getJson('/api/v1/spaces/create-options?tenant_id=999999', $headers)
            ->assertOk()->assertJsonMissing(['workspaceId' => 999999]);

        $created = $this->postJson('/api/v1/spaces', [
            'name' => 'Desktop board', 'visibility' => 'private', 'tenant_id' => $this->b,
            'template_id' => $template,
        ], $headers)->assertOk();
        $id = (int) $created->json('space_id');
        $this->assertSame($this->b, (int) $this->db()->table('spaces')->where('id', $id)->value('tenant_id'));
    }

    public function test_desktop_file_cabinet_requires_access_to_its_space(): void
    {
        $path = "/api/v1/spaces/{$this->space}/files";
        $this->getJson($path)->assertUnauthorized();
        $this->getJson($path, $this->as($this->owner, [DeviceTokens::READ]))
            ->assertOk()->assertJsonStructure(['files', 'pickers', 'labels', 'empty']);
        $this->getJson($path, $this->as($this->stranger, [DeviceTokens::READ]))->assertNotFound();
    }

    public function test_a_member_of_b_whose_default_is_a_writes_to_bs_board(): void
    {
        $s = $this->space;
        $h = $this->as($this->owner);

        $this->getJson("/api/v1/spaces/{$s}/settings", $h)->assertOk()
            ->assertJsonPath('space.id', $s)
            ->assertJsonPath('canManage', true);

        $label = (int) $this->postJson("/api/v1/spaces/{$s}/labels", ['name' => 'Urgent', 'color' => '#aa0000'], $h)
            ->assertOk()->json('label_id');
        $this->assertSame($this->b, (int) $this->db()->table('labels')->where('id', $label)->value('tenant_id'));

        $field = (int) $this->postJson("/api/v1/spaces/{$s}/fields", ['name' => 'Budget', 'type' => 'number'], $h)
            ->assertOk()->json('field_id');
        $this->assertSame($this->b, (int) $this->db()->table('field_definitions')->where('space_id', $s)->value('tenant_id'));

        $this->postJson("/api/v1/labels/{$label}/update", ['name' => 'Later', 'color' => '#00aa00'], $h)->assertOk();
        $this->postJson("/api/v1/spaces/{$s}/tabs", ['tabs' => ['notes']], $h)->assertOk()->assertJsonPath('tabs', ['notes']);
        $this->postJson("/api/v1/spaces/{$s}/update", ['name' => 'Gala 2', 'color' => '#667eea'], $h)->assertOk();
        $this->postJson("/api/v1/spaces/{$s}/visibility", ['visibility' => 'team'], $h)->assertOk();
        $this->postJson("/api/v1/spaces/{$s}/members", ['admin_id' => $this->colleague->id, 'role' => 'editor'], $h)->assertOk();

        $this->assertSame('Later', $this->db()->table('labels')->where('id', $label)->value('name'));
        $this->assertSame('Gala 2', $this->db()->table('spaces')->where('id', $s)->value('name'));
        $this->assertSame('editor', $this->db()->table('space_members')
            ->where('space_id', $s)->where('user_id', $this->colleague->id)->value('role'));

        $this->postJson("/api/v1/fields/{$field}/delete", [], $h)->assertOk();
        $this->postJson("/api/v1/labels/{$label}/delete", [], $h)->assertOk();
        $this->assertFalse($this->db()->table('labels')->where('id', $label)->exists());
    }

    public function test_a_member_of_a_only_and_a_colleague_off_the_board_get_404(): void
    {
        $s = $this->space;
        $label = (int) $this->postJson("/api/v1/spaces/{$s}/labels", ['name' => 'Mine'], $this->as($this->owner))->json('label_id');

        foreach ([$this->stranger, $this->colleague] as $who) {
            $h = $this->as($who);

            foreach (['settings', 'mast', 'access', 'icon'] as $read) {
                $this->getJson("/api/v1/spaces/{$s}/{$read}", $h)->assertNotFound();
            }

            $this->postJson("/api/v1/spaces/{$s}/labels", ['name' => 'Theirs'], $h)->assertNotFound();
            $this->postJson("/api/v1/labels/{$label}/update", ['name' => 'Theirs'], $h)->assertNotFound();
            $this->postJson("/api/v1/spaces/{$s}/update", ['name' => 'Theirs'], $h)->assertNotFound();
            $this->postJson("/api/v1/spaces/{$s}/publish", ['view' => 'board'], $h)->assertNotFound();
            $this->postJson("/api/v1/spaces/{$s}/members", ['admin_id' => $who->id, 'role' => 'owner'], $h)->assertNotFound();
        }

        $this->assertSame('Gala', $this->db()->table('spaces')->where('id', $s)->value('name'));
        $this->assertSame('Mine', $this->db()->table('labels')->where('id', $label)->value('name'));
        $this->assertFalse($this->db()->table('published_spaces')->where('space_id', $s)->exists());
    }

    public function test_a_viewer_reads_and_cannot_write_where_the_web_forbids(): void
    {
        $s = $this->space;
        $label = (int) $this->postJson("/api/v1/spaces/{$s}/labels", ['name' => 'Mine'], $this->as($this->owner))->json('label_id');
        $h = $this->as($this->viewer);

        $this->getJson("/api/v1/spaces/{$s}/settings", $h)->assertOk()
            ->assertJsonPath('canEdit', false)
            ->assertJsonPath('publication', null);
        $this->getJson("/api/v1/spaces/{$s}/access", $h)->assertOk()->assertJsonPath('canManage', false);

        $this->postJson("/api/v1/spaces/{$s}/labels", ['name' => 'Nope'], $h)->assertForbidden();
        $this->postJson("/api/v1/labels/{$label}/update", ['name' => 'Nope'], $h)->assertForbidden();
        $this->postJson("/api/v1/spaces/{$s}/fields", ['name' => 'Nope'], $h)->assertForbidden();
        $this->postJson("/api/v1/spaces/{$s}/tabs", ['tabs' => []], $h)->assertForbidden();
        $this->postJson("/api/v1/spaces/{$s}/update", ['name' => 'Nope'], $h)->assertForbidden();
        $this->postJson("/api/v1/spaces/{$s}/publish", ['view' => 'board'], $h)->assertForbidden();
        $this->postJson("/api/v1/spaces/{$s}/members", ['admin_id' => $this->viewer->id, 'role' => 'owner'], $h)->assertForbidden();
        $this->postJson("/api/v1/spaces/{$s}/archive", [], $h)->assertForbidden();

        $this->assertSame('Gala', $this->db()->table('spaces')->where('id', $s)->value('name'));
        $this->assertSame(1, $this->db()->table('labels')->where('space_id', $s)->count());
        $this->assertSame('viewer', $this->db()->table('space_members')
            ->where('space_id', $s)->where('user_id', $this->viewer->id)->value('role'));
    }

    /** A workspace-wide label (no board) in B. */
    private function orgWideLabelInB(): int
    {
        TenantContext::apply(TenantContext::membershipsFor((int) $this->owner->id), $this->b);
        $label = (int) DB::table('labels')->insertGetId(['name' => 'Everywhere', 'created_at' => now()]);
        TenantContext::apply(TenantContext::membershipsFor((int) $this->owner->id), self::A);

        return $label;
    }

    public function test_an_org_wide_label_follows_its_row(): void
    {
        $label = $this->orgWideLabelInB();

        // Admin of B, acting by default in A (where they are a plain member).
        $this->postJson("/api/v1/labels/{$label}/update", ['name' => 'Renamed'], $this->as($this->owner))->assertOk();
        $this->assertSame('Renamed', $this->db()->table('labels')->where('id', $label)->value('name'));

        $this->postJson("/api/v1/labels/{$label}/delete", [], $this->as($this->owner))->assertOk();
        $this->assertFalse($this->db()->table('labels')->where('id', $label)->exists());
    }

    /**
     * ⚠️ ADMIN OF A, PLAIN MEMBER OF B: the gate asks about the LABEL's
     * workspace, never the one the request is acting in — over the API and
     * over a web session sitting in A.
     */
    public function test_an_admin_of_a_who_is_only_a_member_of_b_cannot_shape_bs_org_wide_label(): void
    {
        $label = $this->orgWideLabelInB();
        $dual = $this->tenantAdmin('dual');
        $this->join($dual, $this->b);

        $this->postJson("/api/v1/labels/{$label}/update", ['name' => 'Hijacked'], $this->as($dual))->assertNotFound();
        $this->postJson("/api/v1/labels/{$label}/delete", [], $this->as($dual))->assertNotFound();

        $this->app['auth']->forgetGuards();
        app(TaskAccessService::class)->flush();
        $this->actingAs($dual)->withSession(['active_tenant_id' => self::A])
            ->postJson("/labels/{$label}/update", ['name' => 'Hijacked'])->assertNotFound();
        $this->actingAs($dual)->withSession(['active_tenant_id' => self::A])
            ->postJson("/labels/{$label}/delete")->assertNotFound();

        $this->assertSame('Everywhere', $this->db()->table('labels')->where('id', $label)->value('name'));
    }

    public function test_an_owner_cannot_add_somebody_from_another_workspace(): void
    {
        $this->postJson("/api/v1/spaces/{$this->space}/members", ['admin_id' => $this->stranger->id, 'role' => 'editor'], $this->as($this->owner))
            ->assertStatus(422);
        $this->assertFalse($this->db()->table('space_members')
            ->where('space_id', $this->space)->where('user_id', $this->stranger->id)->exists());
    }

    public function test_a_board_in_the_bin_is_404(): void
    {
        $s = $this->space;
        $this->postJson("/api/v1/spaces/{$s}/delete", [], $this->as($this->owner))->assertOk();

        $h = $this->as($this->owner);
        foreach (['settings', 'mast', 'access'] as $read) {
            $this->getJson("/api/v1/spaces/{$s}/{$read}", $h)->assertNotFound();
        }
        $this->postJson("/api/v1/spaces/{$s}/labels", ['name' => 'Late'], $h)->assertNotFound();
        $this->postJson("/api/v1/spaces/{$s}/restore", [], $h)->assertNotFound();
    }

    // ----------------------------------------------------------- abilities

    public function test_read_can_get_and_cannot_write(): void
    {
        $s = $this->space;
        $read = $this->as($this->owner, [DeviceTokens::READ]);

        $this->getJson("/api/v1/spaces/{$s}/settings", $read)->assertOk();
        $this->getJson("/api/v1/spaces/{$s}/mast", $read)->assertOk()
            ->assertJsonPath('mast.spaceId', $s)
            ->assertJsonStructure(['identityCatalogue' => ['colours', 'icons', 'emoji', 'picture']]);
        $this->getJson("/api/v1/spaces/{$s}/access", $read)->assertOk()
            ->assertJsonPath('members.0.id', (int) $this->owner->id);

        foreach (['labels' => ['name' => 'x'], 'update' => ['name' => 'x'], 'publish' => ['view' => 'board'], 'archive' => []] as $act => $body) {
            $this->postJson("/api/v1/spaces/{$s}/{$act}", $body, $read)->assertForbidden();
        }

        $this->assertSame('Gala', $this->db()->table('spaces')->where('id', $s)->value('name'));
        $this->assertNull($this->db()->table('spaces')->where('id', $s)->value('archived_at'));
        $this->assertFalse($this->db()->table('labels')->where('space_id', $s)->exists());
    }

    public function test_writes_answer_json_and_write_no_session(): void
    {
        $this->useDatabaseSessions();
        $before = DB::table('sessions')->count();
        $s = $this->space;
        $h = $this->as($this->owner);

        $this->postJson("/api/v1/spaces/{$s}/fields/template", ['template' => 'status'], $h)->assertOk()->assertJson(['success' => true]);
        $this->postJson("/api/v1/spaces/{$s}/publish", ['view' => 'board'], $h)->assertOk()->assertJson(['success' => true]);
        $this->postJson("/api/v1/spaces/{$s}/publish/delete", [], $h)->assertOk()->assertJson(['success' => true]);
        $this->postJson("/api/v1/spaces/{$s}/template", ['name' => 'Gala kit', 'parts' => ['sections']], $h)->assertOk()->assertJson(['success' => true]);
        $copy = (int) $this->postJson("/api/v1/spaces/{$s}/duplicate", ['name' => 'Gala copy', 'parts' => ['sections']], $h)
            ->assertOk()->json('space_id');
        $this->postJson("/api/v1/spaces/{$s}/archive", [], $h)->assertOk()->assertJson(['success' => true]);
        $this->postJson("/api/v1/spaces/{$s}/restore", [], $h)->assertOk()->assertJson(['success' => true]);
        $this->postJson("/api/v1/spaces/{$copy}/delete", [], $h)->assertOk()->assertJson(['success' => true]);

        $this->assertSame($before, DB::table('sessions')->count());
        $this->assertSame($this->b, (int) $this->db()->table('spaces')->where('id', $copy)->value('tenant_id'));
        $this->assertSame($this->b, (int) $this->db()->table('space_templates')->where('name', 'Gala kit')->value('tenant_id'));
        $this->assertNull($this->db()->table('spaces')->where('id', $s)->value('archived_at'));
    }

    // -------------------------------------------------------------- secrets

    public function test_no_get_carries_the_published_address(): void
    {
        $s = $this->space;
        $url = (string) $this->postJson("/api/v1/spaces/{$s}/publish", ['view' => 'board', 'title' => 'Public gala'], $this->as($this->owner))
            ->assertOk()
            ->assertHeader(IdempotentWrite::UNRETAIN_HEADER, '1')
            ->json('publication.url');
        $token = (string) $this->db()->table('published_spaces')->where('space_id', $s)->value('token');
        $this->assertStringContainsString('/p/', $url);
        $this->assertNotSame('', $token);

        $h = $this->as($this->owner, [DeviceTokens::READ]);
        $settings = $this->getJson("/api/v1/spaces/{$s}/settings", $h)->assertOk()
            ->assertJsonPath('publication.title', 'Public gala');
        $this->assertArrayNotHasKey('url', $settings->json('publication'));

        foreach (['settings', 'mast', 'access'] as $read) {
            $body = $this->getJson("/api/v1/spaces/{$s}/{$read}", $h)->assertOk()->getContent();
            $this->assertStringNotContainsString($token, (string) $body, $read);
            $this->assertStringNotContainsString('/p/', (string) $body, $read);
        }

        $this->postJson("/api/v1/spaces/{$s}/publish/regenerate", [], $this->as($this->owner))
            ->assertOk()
            ->assertHeader(IdempotentWrite::UNRETAIN_HEADER, '1');
    }

    public function test_the_owner_reads_the_existing_address_and_nothing_retains_it(): void
    {
        $s = $this->space;
        $path = "/api/v1/spaces/{$s}/publication";

        $this->getJson($path, $this->as($this->owner))->assertOk()->assertJsonPath('publication', null);

        $url = (string) $this->postJson("/api/v1/spaces/{$s}/publish", ['view' => 'board'], $this->as($this->owner))->json('publication.url');
        $read = $this->getJson($path, $this->as($this->owner, extra: ['X-Idempotency-Key' => 's6a-read-key-0001']))
            ->assertOk()
            ->assertJsonPath('publication.url', $url);
        $this->assertStringContainsString('no-store', (string) $read->headers->get('Cache-Control'));
        $this->assertFalse(DB::table('request_idempotency')->where('key', 's6a-read-key-0001')->exists());

        $this->postJson("/api/v1/spaces/{$s}/publish/delete", [], $this->as($this->owner))->assertOk();
        $this->getJson($path, $this->as($this->owner))->assertOk()->assertJsonPath('publication', null);
    }

    public function test_the_publication_read_is_the_owners_and_a_write_token_s(): void
    {
        $s = $this->space;
        $path = "/api/v1/spaces/{$s}/publication";
        $this->postJson("/api/v1/spaces/{$s}/publish", ['view' => 'board'], $this->as($this->owner))->assertOk();

        $this->getJson($path, $this->as($this->owner, [DeviceTokens::READ]))->assertForbidden();
        $this->getJson($path, $this->as($this->viewer))->assertForbidden();
        $this->postJson("/api/v1/spaces/{$s}/members", ['admin_id' => $this->colleague->id, 'role' => 'editor'], $this->as($this->owner))->assertOk();
        $this->getJson($path, $this->as($this->colleague))->assertForbidden();
        // Another workspace's board.
        $this->getJson($path, $this->as($this->stranger))->assertNotFound();
    }

    public function test_a_personal_board_has_no_publication_to_read(): void
    {
        $s = $this->space;
        TenantContext::apply(TenantContext::membershipsFor((int) $this->owner->id), $this->b);
        DB::table('spaces')->where('id', $s)->update(['personal_user_id' => $this->owner->id]);

        $this->getJson("/api/v1/spaces/{$s}/publication", $this->as($this->owner))
            ->assertUnprocessable()
            ->assertJsonPath('error', __('app.publish_not_personal'));
    }

    public function test_a_published_address_is_not_kept_by_the_idempotency_store(): void
    {
        $headers = $this->as($this->owner, extra: ['X-Idempotency-Key' => 'a5-publish-key-0001']);
        $path = "/api/v1/spaces/{$this->space}/publish";

        $this->postJson($path, ['view' => 'board'], $headers)->assertOk();
        $stored = (string) DB::table('request_idempotency')->where('key', 'a5-publish-key-0001')->value('response');
        $this->assertStringNotContainsString('/p/', $stored);

        $this->app['auth']->forgetGuards();
        $replay = $this->postJson($path, ['view' => 'board'], $headers)
            ->assertOk()
            ->assertHeader(IdempotentWrite::REPLAY_HEADER, '1')
            ->assertJson([IdempotentWrite::UNRETAINED => true]);
        $this->assertNull($replay->json('publication'));
    }

    public function test_an_editor_may_not_publish(): void
    {
        $this->postJson("/api/v1/spaces/{$this->space}/members", ['admin_id' => $this->colleague->id, 'role' => 'editor'], $this->as($this->owner))
            ->assertOk();

        $h = $this->as($this->colleague);
        $this->getJson("/api/v1/spaces/{$this->space}/settings", $h)->assertOk()->assertJsonPath('publication', null);
        $this->postJson("/api/v1/spaces/{$this->space}/publish", ['view' => 'board'], $h)->assertForbidden();
        $this->assertFalse($this->db()->table('published_spaces')->where('space_id', $this->space)->exists());
    }

    public function test_an_editor_may_not_delete_duplicate_archive_or_restore(): void
    {
        $s = $this->space;
        $this->postJson("/api/v1/spaces/{$s}/members", ['admin_id' => $this->colleague->id, 'role' => 'editor'], $this->as($this->owner))
            ->assertOk();
        $spaces = fn (): int => $this->db()->table('spaces')->where('tenant_id', $this->b)->count();
        $before = $spaces();

        $h = $this->as($this->colleague);
        $this->postJson("/api/v1/spaces/{$s}/delete", [], $h)->assertForbidden();
        $this->postJson("/api/v1/spaces/{$s}/duplicate", ['name' => 'Copy'], $h)->assertForbidden();
        $this->postJson("/api/v1/spaces/{$s}/archive", [], $h)->assertForbidden();

        $this->postJson("/api/v1/spaces/{$s}/archive", [], $this->as($this->owner))->assertOk();
        $this->postJson("/api/v1/spaces/{$s}/restore", [], $this->as($this->colleague))->assertForbidden();

        $this->assertSame($before, $spaces());
        $this->assertNotNull($this->db()->table('spaces')->where('id', $s)->value('archived_at'));
        $this->assertNull($this->db()->table('spaces')->where('id', $s)->value('deleted_at'));
    }

    public function test_the_roster_offers_its_pickers_to_a_manager_only(): void
    {
        $s = $this->space;

        $this->getJson("/api/v1/spaces/{$s}/access", $this->as($this->owner))->assertOk()
            ->assertJsonFragment(['id' => (int) $this->colleague->id]);
        $viewer = $this->getJson("/api/v1/spaces/{$s}/access", $this->as($this->viewer))->assertOk();
        $this->assertSame([], $viewer->json('assignable'));
        $this->assertSame([], $viewer->json('grantableTeams'));
    }

    public function test_the_picture_is_uploaded_and_fetched_with_a_bearer_token(): void
    {
        $s = $this->space;

        $this->post("/api/v1/spaces/{$s}/icon", ['icon' => UploadedFile::fake()->image('logo.png', 64, 64)], $this->as($this->owner) + ['Accept' => 'application/json'])
            ->assertOk();
        $this->get("/api/v1/spaces/{$s}/icon", $this->as($this->owner, [DeviceTokens::READ]))->assertOk();
        $this->get("/api/v1/spaces/{$s}/icon", $this->as($this->colleague, [DeviceTokens::READ]))->assertNotFound();
    }

    // ---------------------------------------------------------------- misc

    public function test_browser_only_acts_are_not_mounted(): void
    {
        $s = $this->space;
        $h = $this->as($this->owner);

        foreach ([
            '/api/v1/mine/settings',
            "/api/v1/spaces/{$s}/pin",
            "/api/v1/spaces/{$s}/views",
            "/api/v1/spaces/{$s}/sections/reorder",
            "/api/v1/spaces/{$s}/trash",
        ] as $path) {
            $this->postJson($path, [], $h)->assertNotFound();
            $this->getJson($path, $h)->assertNotFound();
        }
    }

    public function test_the_expensive_writes_carry_their_own_throttle(): void
    {
        foreach ([
            'api.v1.spaces.delete' => 'throttle:10,1,space-destroy',
            'api.v1.spaces.duplicate' => 'throttle:10,1,space-duplicate',
            'api.v1.spaces.icon.store' => 'throttle:10,1,space-icon',
        ] as $name => $throttle) {
            $this->assertContains($throttle, \Illuminate\Support\Facades\Route::getRoutes()->getByName($name)->gatherMiddleware(), $name);
        }
    }

    public function test_unauthenticated_is_refused(): void
    {
        $s = $this->space;

        $this->getJson("/api/v1/spaces/{$s}/settings")->assertUnauthorized();
        $this->getJson("/api/v1/spaces/{$s}/access")->assertUnauthorized();
        $this->postJson("/api/v1/spaces/{$s}/labels", ['name' => 'x'])->assertUnauthorized();
        $this->postJson("/api/v1/spaces/{$s}/publish", ['view' => 'board'])->assertUnauthorized();
    }
}
