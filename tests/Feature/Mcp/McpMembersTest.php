<?php

namespace Tests\Feature\Mcp;

use App\Contracts\HostMailer;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\InvitationMail;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The members tools (`list_members`, `share_space`, `invite_to_workspace`) over HTTP, as an
 * agent would call them. `dev-docs/2026-10-03-mcp-organise-tools.md` §3, O12–O15.
 *
 * @package Tests\Feature\Mcp
 */
final class McpMembersTest extends TestCase
{
    use BuildsTaskSchema;

    private const PEOPLE = [DeviceTokens::MCP, DeviceTokens::MCP_PEOPLE];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    /** Admin of the workspace and owner of the space. */
    private User $owner;
    private User $member;
    private User $viewer;
    private User $editor;
    /** Admin here, plain member of Beta. */
    private User $dual;
    private int $space;
    private int $private;
    private int $beta;
    /** @var array<int, array<string, mixed>> */
    private array $sent = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));

        $this->owner = $this->tenantAdmin('mm-owner');
        $this->member = $this->admin('mm-member');
        $this->viewer = $this->admin('mm-viewer');
        $this->editor = $this->admin('mm-editor');
        $this->dual = $this->tenantAdmin('mm-dual');
        // The admins who invite have proven their address.
        DB::table('users')->whereIn('id', [(int) $this->owner->id, (int) $this->dual->id])->update(['email_verified_at' => now()]);
        $other = $this->admin('mm-other');
        $b = $this->admin('mm-b');
        $this->beta = $this->secondWorkspace('Beta', $b);
        DB::table('tenant_users')->where('tenant_id', self::TENANT)->where('user_id', (int) $b->id)->delete();
        DB::connection('pgsql_provisioning')->table('tenant_users')->insert(['tenant_id' => $this->beta, 'user_id' => (int) $this->dual->id, 'role' => 'member', 'created_at' => now(), 'updated_at' => now()]);

        TenantContext::apply(TenantContext::membershipsFor((int) $this->owner->id), self::TENANT);
        $this->access->flush();
        $this->space = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->private = (int) $this->spaces->create(['name' => 'Hidden'], (int) $other->id)->id;
        $this->spaces->addMember(Space::find($this->space), (int) $this->viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->owner->id);
        $this->spaces->addMember(Space::find($this->space), (int) $this->editor->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        TenantContext::apply([self::TENANT], self::TENANT);
        $this->access->flush();

        $this->spyMail();
    }

    private function spyMail(bool $answer = true): void
    {
        $this->sent = [];
        $sink = &$this->sent;

        $this->app->instance(HostMailer::class, new class ($sink, $answer) implements HostMailer {
            public function __construct(private array &$sink, private bool $answer)
            {
            }

            public function send(string $to, string $subject, string $htmlBody, ?string $toName = null, ?string $altBody = null, ?string $fromName = null): bool
            {
                $this->sink[] = ['to' => $to, 'html' => $htmlBody, 'alt' => $altBody];

                return $this->answer;
            }
        });
    }

    private function invoke(User $user, string $tool, array $arguments = [], array $abilities = self::PEOPLE): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return $this->postJson('/api/mcp', [
            'jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call',
            'params' => ['name' => $tool, 'arguments' => (object) $arguments],
        ], ['Authorization' => 'Bearer ' . $user->createToken('agent', $abilities)->plainTextToken]);
    }

    /** @return array<string, mixed> */
    private function ok(User $user, string $tool, array $arguments = []): array
    {
        $response = $this->invoke($user, $tool, $arguments)->assertOk();
        $this->assertFalse((bool) $response->json('result.isError'), (string) $response->json('result.content.0.text'));

        return $response->json('result.structuredContent');
    }

    private function refused(User $user, string $tool, array $arguments = []): string
    {
        $response = $this->invoke($user, $tool, $arguments)->assertOk();
        $this->assertTrue((bool) $response->json('result.isError'), (string) $response->json('result.content.0.text'));

        return (string) $response->json('result.content.0.text');
    }

    private function roleOf(User $user, ?int $space = null): ?string
    {
        $role = DB::table('space_members')->where('space_id', $space ?? $this->space)->where('user_id', (int) $user->id)->value('role');

        return $role === null ? null : (string) $role;
    }

    private function invitations(): int
    {
        return DB::connection('pgsql_provisioning')->table('invitations')->count();
    }

    // ------------------------------------------------------------ list_members

    public function test_a_viewer_reads_the_space_roster_and_nothing_more(): void
    {
        $roster = $this->ok($this->viewer, 'list_members', ['space_id' => $this->space]);

        $this->assertSame(['space_id', 'members', 'teams', 'visibility', 'can_manage'], array_keys($roster));
        $this->assertFalse($roster['can_manage']);
        $roles = array_column($roster['members'], 'role', 'id');
        $this->assertSame(SpaceMember::ROLE_OWNER, $roles[(int) $this->owner->id]);
        $this->assertSame(SpaceMember::ROLE_VIEWER, $roles[(int) $this->viewer->id]);

        foreach ($roster['members'] as $row) {
            $this->assertSame(['id', 'name', 'role'], array_keys($row));
        }
    }

    public function test_a_private_space_in_the_same_workspace_and_a_bad_scope_are_refused(): void
    {
        $missing = __('api.command_target_missing');

        $this->assertSame($missing, $this->refused($this->member, 'list_members', ['space_id' => $this->private]));
        $this->assertSame(__('api.mcp_target_scope'), $this->refused($this->owner, 'list_members', []));
        $this->assertSame(__('api.mcp_target_scope'), $this->refused($this->owner, 'list_members', ['space_id' => $this->space, 'workspace_id' => self::TENANT]));
    }

    public function test_the_workspace_roster_is_for_its_admins_only(): void
    {
        $this->assertSame(__('api.mcp_needs_workspace_admin'), $this->refused($this->member, 'list_members', ['workspace_id' => self::TENANT]));
        // Admin here, but only a member of Beta: the other workspace's roster stays shut.
        $this->assertSame(__('api.mcp_needs_workspace_admin'), $this->refused($this->dual, 'list_members', ['workspace_id' => $this->beta]));
        // A workspace the person is not in at all reads as not found.
        $this->assertSame(__('api.command_target_missing'), $this->refused($this->member, 'list_members', ['workspace_id' => 9999]));

        $this->ok($this->owner, 'invite_to_workspace', ['workspace_id' => self::TENANT, 'email' => 'new@example.test', 'send' => true]);
        $roster = $this->ok($this->owner, 'list_members', ['workspace_id' => self::TENANT]);

        $this->assertSame(['workspace_id', 'members', 'pending', 'truncated'], array_keys($roster));
        $this->assertContains('mm-member@example.test', array_column($roster['members'], 'email'));
        $this->assertSame(['id', 'name', 'email', 'role', 'suspended'], array_keys($roster['members'][0]));
        $this->assertSame([['email' => 'new@example.test', 'role' => 'member']], array_map(fn (array $p): array => ['email' => $p['email'], 'role' => $p['role']], $roster['pending']));
        $this->assertSame(['email', 'role', 'expires_at'], array_keys($roster['pending'][0]));
    }

    // ------------------------------------------------------------ share_space

    public function test_share_adds_a_workspace_member_and_raises_a_role_up_to_editor(): void
    {
        $this->ok($this->owner, 'share_space', ['space_id' => $this->space, 'user_id' => (int) $this->member->id, 'role' => 'viewer']);
        $this->assertSame('viewer', $this->roleOf($this->member));

        $this->ok($this->owner, 'share_space', ['space_id' => $this->space, 'user_id' => (int) $this->member->id, 'role' => 'editor']);
        $this->assertSame('editor', $this->roleOf($this->member));

        // Equal role: a no-op success.
        $this->assertSame(['space_id' => $this->space, 'user_id' => (int) $this->member->id, 'role' => 'editor'], $this->ok($this->owner, 'share_space', ['space_id' => $this->space, 'user_id' => (int) $this->member->id, 'role' => 'editor']));
    }

    public function test_share_never_makes_an_owner_never_lowers_and_never_touches_an_owner(): void
    {
        $this->refused($this->owner, 'share_space', ['space_id' => $this->space, 'user_id' => (int) $this->member->id, 'role' => 'owner']);
        $this->refused($this->owner, 'share_space', ['space_id' => $this->space, 'user_id' => (int) $this->member->id, 'role' => 'admin']);
        $this->assertNull($this->roleOf($this->member));

        // editor -> viewer is a lowering.
        $this->assertSame(__('api.mcp_role_not_raise'), $this->refused($this->owner, 'share_space', ['space_id' => $this->space, 'user_id' => (int) $this->editor->id, 'role' => 'viewer']));
        $this->assertSame('editor', $this->roleOf($this->editor));

        // owner -> editor is a lowering too: the owner is above the ladder.
        $this->assertSame(__('api.mcp_role_not_raise'), $this->refused($this->owner, 'share_space', ['space_id' => $this->space, 'user_id' => (int) $this->owner->id, 'role' => 'editor']));
        $this->assertSame('owner', $this->roleOf($this->owner));
    }

    public function test_share_reads_the_current_role_under_a_row_lock_inside_the_write_transaction(): void
    {
        $log = [];
        DB::listen(function ($q) use (&$log): void {
            if (str_contains($q->sql, 'space_members')) {
                $log[] = [strtolower($q->sql), DB::transactionLevel()];
            }
        });

        $this->ok($this->owner, 'share_space', ['space_id' => $this->space, 'user_id' => (int) $this->member->id, 'role' => 'viewer']);

        $read = array_keys(array_filter($log, fn (array $l): bool => str_contains($l[0], 'for update')));
        $write = array_keys(array_filter($log, fn (array $l): bool => preg_match('/^(insert|update)/', $l[0]) === 1));
        $this->assertNotEmpty($read, 'the role is read FOR UPDATE');
        $this->assertNotEmpty($write);
        $this->assertLessThan(min($write), min($read), 'the locked read comes before the write');
        $this->assertGreaterThan(0, $log[min($read)][1], 'the lock is taken inside a transaction');
        $this->assertGreaterThan(0, $log[min($write)][1], 'the write is in the same transaction');
    }

    public function test_share_needs_the_owner_a_member_of_the_workspace_and_a_visible_non_personal_space(): void
    {
        // A non-owner caller: the service's own sentence.
        $this->assertNotSame(__('api.command_target_missing'), $this->refused($this->editor, 'share_space', ['space_id' => $this->space, 'user_id' => (int) $this->member->id, 'role' => 'viewer']));
        $this->assertNull($this->roleOf($this->member));

        // A space the caller cannot see, same workspace: not found.
        $this->assertSame(__('api.command_target_missing'), $this->refused($this->owner, 'share_space', ['space_id' => $this->private, 'user_id' => (int) $this->member->id, 'role' => 'viewer']));

        // Somebody outside the workspace (a Beta-only person).
        $stranger = $this->memberless('mm-stranger');
        $this->assertSame(__('app.member_other_workspace'), $this->refused($this->owner, 'share_space', ['space_id' => $this->space, 'user_id' => (int) $stranger->id, 'role' => 'viewer']));
        $this->assertNull($this->roleOf($stranger));

        // A personal space is nobody else's.
        TenantContext::apply(TenantContext::membershipsFor((int) $this->owner->id), self::TENANT);
        $personal = (int) $this->spaces->personalFor((int) $this->owner->id)->id;
        TenantContext::apply([self::TENANT], self::TENANT);
        $this->access->flush();
        $this->refused($this->owner, 'share_space', ['space_id' => $personal, 'user_id' => (int) $this->member->id, 'role' => 'viewer']);
        $this->assertNull($this->roleOf($this->member, $personal));
    }

    // ------------------------------------------------------------ invite_to_workspace

    public function test_invite_needs_send_to_be_the_boolean_true(): void
    {
        foreach ([[], ['send' => false], ['send' => 'true'], ['send' => 1]] as $extra) {
            $this->assertSame(__('api.mcp_invite_send'), $this->refused($this->owner, 'invite_to_workspace', ['workspace_id' => self::TENANT, 'email' => 'a@example.test'] + $extra));
        }

        $this->assertSame(0, $this->invitations());
        $this->assertSame([], $this->sent);
    }

    public function test_invite_is_always_a_member_and_never_returns_the_link(): void
    {
        $answer = $this->ok($this->owner, 'invite_to_workspace', ['workspace_id' => self::TENANT, 'email' => 'Fresh@Example.test', 'send' => true, 'role' => 'admin']);

        $this->assertSame(['email' => 'Fresh@Example.test', 'sent' => true], $answer);
        $this->assertStringNotContainsString('/join/', json_encode($answer));
        $row = DB::connection('pgsql_provisioning')->table('invitations')->first();
        $this->assertSame('member', $row->role);
        $this->assertSame('fresh@example.test', $row->email);
        $this->assertCount(1, $this->sent);
        $this->assertSame('fresh@example.test', $this->sent[0]['to']);
        $this->assertStringContainsString('/join/', $this->sent[0]['alt']);
    }

    public function test_invite_refuses_a_bad_address_a_non_admin_and_a_stranger_workspace(): void
    {
        $this->refused($this->owner, 'invite_to_workspace', ['workspace_id' => self::TENANT, 'email' => 'not-an-address', 'send' => true]);
        $this->assertSame(__('api.mcp_needs_workspace_admin'), $this->refused($this->member, 'invite_to_workspace', ['workspace_id' => self::TENANT, 'email' => 'a@example.test', 'send' => true]));
        $this->assertSame(__('api.mcp_needs_workspace_admin'), $this->refused($this->dual, 'invite_to_workspace', ['workspace_id' => $this->beta, 'email' => 'a@example.test', 'send' => true]));
        $this->assertSame(__('api.command_target_missing'), $this->refused($this->owner, 'invite_to_workspace', ['workspace_id' => 9999, 'email' => 'a@example.test', 'send' => true]));

        $this->assertSame(0, $this->invitations());
        $this->assertSame([], $this->sent);
    }

    public function test_invite_refuses_an_existing_member_and_a_second_pending_one(): void
    {
        $this->assertSame(__('profile.invite_already_member'), $this->refused($this->owner, 'invite_to_workspace', ['workspace_id' => self::TENANT, 'email' => 'mm-member@example.test', 'send' => true]));

        $this->ok($this->owner, 'invite_to_workspace', ['workspace_id' => self::TENANT, 'email' => 'twice@example.test', 'send' => true]);
        $this->refused($this->owner, 'invite_to_workspace', ['workspace_id' => self::TENANT, 'email' => 'twice@example.test', 'send' => true]);
        $this->assertSame(1, $this->invitations());
    }

    public function test_a_transport_that_refuses_answers_not_sent_with_the_note(): void
    {
        $this->spyMail(false);
        $answer = $this->ok($this->owner, 'invite_to_workspace', ['workspace_id' => self::TENANT, 'email' => 'bounce@example.test', 'send' => true]);

        $this->assertFalse($answer['sent']);
        $this->assertSame(__('api.mcp_invite_not_sent'), $answer['note']);
        $this->assertSame(1, $this->invitations());
    }

    public function test_the_agents_own_limit_is_ten_an_hour_and_leaves_the_web_its_share(): void
    {
        RateLimiter::clear('mcp-invite:' . $this->owner->id);
        RateLimiter::clear('invitation-mail:' . $this->owner->id);

        for ($i = 0; $i < 10; $i++) {
            $this->ok($this->owner, 'invite_to_workspace', ['workspace_id' => self::TENANT, 'email' => "n$i@example.test", 'send' => true]);
        }

        $this->assertSame(__('api.mcp_invite_rate'), $this->refused($this->owner, 'invite_to_workspace', ['workspace_id' => self::TENANT, 'email' => 'n10@example.test', 'send' => true]));
        $this->assertSame(10, $this->invitations());
        // The refused eleventh spent nothing of the shared mail budget; the web still has the rest.
        $this->assertSame(10, RateLimiter::attempts('invitation-mail:' . $this->owner->id));

        for ($i = 0; $i < 20; $i++) {
            $this->assertTrue(InvitationMail::allow((int) $this->owner->id));
        }
        $this->assertFalse(InvitationMail::allow((int) $this->owner->id));
    }

    public function test_the_shared_mail_budget_refuses_the_agent_before_creating_and_spends_none_of_its_own(): void
    {
        RateLimiter::clear('mcp-invite:' . $this->owner->id);
        RateLimiter::clear('invitation-mail:' . $this->owner->id);

        for ($i = 0; $i < InvitationMail::PER_HOUR; $i++) {
            InvitationMail::allow((int) $this->owner->id);
        }

        $this->assertSame(__('api.mcp_invite_rate'), $this->refused($this->owner, 'invite_to_workspace', ['workspace_id' => self::TENANT, 'email' => 'late@example.test', 'send' => true]));
        $this->assertSame(0, $this->invitations());
        $this->assertSame(0, RateLimiter::attempts('mcp-invite:' . $this->owner->id));
    }

    public function test_the_web_still_mints_and_mails_through_the_moved_limit(): void
    {
        RateLimiter::clear('invitation-mail:' . $this->owner->id);

        $this->actingAs($this->owner)
            ->post('/workspace/' . self::TENANT . '/people/add', ['person' => 'web@example.test', 'role' => 'member'])
            ->assertSessionHas('invitation_url');

        $this->assertCount(1, $this->sent);
        $this->assertSame(1, RateLimiter::attempts('invitation-mail:' . $this->owner->id));
    }

    // ------------------------------------------------------------ the ability

    public function test_without_mcp_people_the_two_tools_do_not_exist(): void
    {
        foreach ([['share_space', ['space_id' => $this->space, 'user_id' => (int) $this->member->id, 'role' => 'viewer']], ['invite_to_workspace', ['workspace_id' => self::TENANT, 'email' => 'a@example.test', 'send' => true]]] as [$tool, $args]) {
            $this->invoke($this->owner, $tool, $args, [DeviceTokens::MCP])->assertJsonPath('error.code', -32602);
        }

        $this->assertNull($this->roleOf($this->member));
        $this->assertSame(0, $this->invitations());
        // list_members needs no extra ability.
        $this->ok($this->owner, 'list_members', ['space_id' => $this->space]);
    }

    public function test_an_admin_token_never_sees_the_people_tools(): void
    {
        $this->owner->forceFill(['is_superadmin' => true])->save();

        foreach (['list_members', 'share_space', 'invite_to_workspace'] as $tool) {
            $this->invoke($this->owner, $tool, [], [DeviceTokens::MCP, DeviceTokens::MCP_ADMIN])->assertJsonPath('error.code', -32602);
        }
    }

    public function test_run_rechecks_the_ability_when_the_list_was_skipped(): void
    {
        $user = $this->owner;
        $user->withAccessToken($user->createToken('agent', [DeviceTokens::MCP])->accessToken);
        $this->actingAs($user);
        $request = new \Laravel\Mcp\Request(['space_id' => $this->space, 'user_id' => (int) $this->member->id, 'role' => 'viewer']);

        $answer = (new \App\Mcp\Tools\ShareSpace())->handle($request);

        $this->assertTrue($answer->isError());
        $this->assertNull($this->roleOf($this->member));
    }
}
