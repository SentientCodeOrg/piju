<?php

namespace Tests\Tasks;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\BoardPreference;
use App\Services\CalendarPreference;
use App\Services\CalendarWindow;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Tests\Concerns\BuildsTaskSchema;
use Tests\RefusesUnderRls;
use Tests\TestCase;

/**
 * "Make this everyone's default" is a WORKSPACE's default, set by that
 * workspace's admins: own row → workspace default → product-wide row 0 →
 * fallback, and `/mine` (tenant 0) skips the workspace level.
 */
final class WorkspaceDetailDefaultTest extends TestCase
{
    use BuildsTaskSchema;
    use RefusesUnderRls;

    private TaskSpaceService $spaces;
    private User $owner;
    private User $member;
    private int $spaceId;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $access = app(TaskAccessService::class);
        $access->flush();
        $this->spaces = new TaskSpaceService($access, new TaskNotifier($access));

        $this->owner = $this->tenantAdmin('ws-owner');
        $this->member = $this->admin('ws-member');
        $access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $access->flush();
    }

    public function test_a_workspace_admin_sets_the_board_default_for_their_workspace(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/preferences/board/default', ['space_id' => $this->spaceId, 'details' => ['labels']])
            ->assertStatus(200);

        $this->assertSame(['details' => ['labels']], (new BoardPreference())->resolve((int) $this->member->id, self::TENANT));
        $this->assertSame(['details' => ['labels']], (new BoardPreference())->forEveryone(self::TENANT));

        // No row of their own, and none product-wide.
        $this->assertSame(0, DB::table('board_preferences')->count());
    }

    public function test_a_workspace_admin_sets_the_calendar_default_for_their_workspace(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/preferences/calendar/default', ['space_id' => $this->spaceId, 'mode' => 'week', 'details' => ['labels']])
            ->assertStatus(200);

        $this->assertSame(
            ['mode' => 'week', 'details' => ['labels'], 'span' => CalendarWindow::DEFAULT_SPAN],
            (new CalendarPreference())->resolve((int) $this->member->id, null, null, self::TENANT)
        );
        $this->assertSame(0, DB::table('calendar_preferences')->count());
    }

    public function test_a_member_who_is_not_an_admin_is_refused(): void
    {
        $mine = (int) $this->spaces->create(['name' => 'Mine'], (int) $this->member->id)->id;

        foreach (['/preferences/board/default', '/preferences/calendar/default'] as $url) {
            $this->actingAs($this->member)
                ->postJson($url, ['space_id' => $mine, 'mode' => 'week', 'details' => ['labels']])
                ->assertStatus(403);
        }

        $this->assertSame(0, DB::table('workspace_detail_defaults')->count());
    }

    public function test_a_superadmin_alone_is_not_enough(): void
    {
        DB::table('users')->where('id', $this->member->id)->update(['is_superadmin' => true]);
        $mine = (int) $this->spaces->create(['name' => 'Mine'], (int) $this->member->id)->id;

        $this->actingAs(User::findOrFail($this->member->id))
            ->postJson('/preferences/board/default', ['space_id' => $mine, 'details' => ['labels']])
            ->assertStatus(403);
    }

    /**
     * ⚠️ THE TENANT IS THE SPACE'S, never the reader's. An admin of A cannot
     * reach B through B's space — 404 when they cannot see it, 403 when they
     * are only a member there.
     */
    public function test_an_admin_of_one_workspace_cannot_write_another(): void
    {
        $other = $this->secondWorkspace('Beta', $this->member);
        TenantContext::apply([self::TENANT, $other], $other);
        $theirs = (int) $this->spaces->create(['name' => 'Beta board'], (int) $this->member->id)->id;
        app(TaskAccessService::class)->flush();

        $this->actingAs($this->owner)
            ->postJson('/preferences/board/default', ['space_id' => $theirs, 'details' => ['labels']])
            ->assertStatus(404);

        // The member is Beta's admin and only a member of A: A's space is refused…
        $this->letMemberSee();
        $this->app['auth']->forgetGuards();
        $this->actingAs($this->member)
            ->postJson('/preferences/board/default', ['space_id' => $this->spaceId, 'details' => ['labels']])
            ->assertStatus(403);

        // …and Beta's own lands in Beta, not in A.
        $this->actingAs($this->member)
            ->postJson('/preferences/board/default', ['space_id' => $theirs, 'details' => ['priority']])
            ->assertStatus(200);

        TenantContext::apply([self::TENANT, $other], self::TENANT);
        $this->assertSame(
            [$other],
            DB::table('workspace_detail_defaults')->pluck('tenant_id')->map(fn ($id): int => (int) $id)->all()
        );
    }

    public function test_the_precedence_is_own_then_workspace_then_product_wide(): void
    {
        $boards = new BoardPreference();
        $reader = (int) $this->member->id;

        $this->assertSame(BoardPreference::FALLBACK_DETAILS, $boards->resolve($reader, self::TENANT)['details']);

        $boards->rememberForEveryone(['due']);
        $this->assertSame(['due'], $boards->resolve($reader, self::TENANT)['details']);

        TenantContext::actIn(self::TENANT);
        $boards->rememberForWorkspace(self::TENANT, ['labels']);
        $this->assertSame(['labels'], $boards->resolve($reader, self::TENANT)['details']);

        // `/mine` spans workspaces: no workspace level there.
        $this->assertSame(['due'], $boards->resolve($reader)['details']);

        $boards->remember($reader, ['priority']);
        $this->assertSame(['priority'], $boards->resolve($reader, self::TENANT)['details']);
    }

    public function test_the_calendar_falls_through_field_by_field(): void
    {
        $calendars = new CalendarPreference();
        $reader = (int) $this->member->id;

        $calendars->rememberForEveryone('year', ['assignee'], 5);
        TenantContext::actIn(self::TENANT);
        $calendars->rememberForWorkspace(self::TENANT, 'week', ['labels']);

        $this->assertSame(
            ['mode' => 'week', 'details' => ['labels'], 'span' => 5],
            $calendars->resolve($reader, null, null, self::TENANT)
        );
        $this->assertSame('year', $calendars->resolve($reader)['mode']);
    }

    /**
     * The Calendar tab off the calendar reads the mode its own click lands in —
     * the BOARD's workspace default, not the workspace the reader is in.
     */
    public function test_the_calendar_tab_reads_the_boards_own_workspace_default(): void
    {
        $beta = $this->secondWorkspace('Beta', $this->owner);
        TenantContext::apply([self::TENANT, $beta], $beta);
        $theirs = (int) $this->spaces->create(['name' => 'Beta board'], (int) $this->owner->id)->id;
        (new CalendarPreference())->rememberForWorkspace($beta, 'week', []);
        TenantContext::apply([self::TENANT, $beta], self::TENANT);
        app(TaskAccessService::class)->flush();

        foreach (['list', 'files', 'notes', 'activity'] as $view) {
            $tabs = $this->actingAs($this->owner)->get('/spaces/' . $theirs . '?view=' . $view)->assertOk()->inertiaProps()['tabs'];
            $calendar = collect($tabs['items'])->firstWhere('key', 'calendar');
            $this->assertSame(__('app.calendar_week'), $calendar['label'], "?view={$view} reads Beta's default");
            $this->assertSame('fas fa-calendar-week', $calendar['glyph']);
            $this->app['auth']->forgetGuards();
        }

        // The board in the reader's own workspace, with no default there, reads the product's.
        $home = collect($this->actingAs($this->owner)->get('/spaces/' . $this->spaceId . '?view=list')->inertiaProps()['tabs']['items'])->firstWhere('key', 'calendar');
        $this->assertSame(__('app.calendar_month'), $home['label']);
    }

    public function test_the_space_board_offers_the_button_to_a_workspace_admin_only(): void
    {
        $page = fn (User $who): array => $this->actingAs($who)
            ->get('/spaces/' . $this->spaceId . '?view=board')
            ->assertOk()
            ->inertiaProps();

        $this->letMemberSee();

        $asOwner = $page($this->owner);
        $this->assertTrue($asOwner['canSetDefault']);
        $this->assertSame($this->spaceId, $asOwner['boardChrome']['details']['everyone']['spaceId']);

        $this->app['auth']->forgetGuards();
        $asMember = $page($this->member);
        $this->assertFalse($asMember['canSetDefault']);
        $this->assertNull($asMember['boardChrome']['details']['everyone']);
    }

    public function test_the_device_reads_and_writes_the_workspace_default(): void
    {
        $token = ['Authorization' => 'Bearer ' . $this->owner->createToken('probe')->plainTextToken];

        $this->postJson('/api/v1/preferences/board-details/default', ['space_id' => $this->spaceId, 'details' => ['labels']],
            $token + ['X-Idempotency-Key' => 'ws-default-1'])
            ->assertStatus(200);

        Route::getRoutes()->getByName('api.v1.preferences.board-details.show')?->flushController();
        $this->app['auth']->forgetGuards();
        $answer = $this->getJson('/api/v1/preferences/board-details?space_id=' . $this->spaceId, $token)->assertStatus(200);

        // The owner has no row of their own, so the workspace default is theirs too.
        $this->assertSame(['labels'], $answer->json('details'));
        $this->assertSame($this->spaceId, $answer->json('everyone.spaceId'));
        $this->assertSame(__('app.save_for_everyone'), $answer->json('everyone.button'));

        // `/mine` asks with no space: no workspace default, no button.
        $this->app['auth']->forgetGuards();
        $mine = $this->getJson('/api/v1/preferences/board-details', $token)->assertStatus(200);
        $this->assertSame(BoardPreference::FALLBACK_DETAILS, $mine->json('details'));
        $this->assertNull($mine->json('everyone'));
    }

    private function letMemberSee(): void
    {
        $this->spaces->addMember(Space::findOrFail($this->spaceId), (int) $this->member->id, SpaceMember::ROLE_VIEWER, (int) $this->owner->id);
        app(TaskAccessService::class)->flush();
    }

    public function test_the_devices_everyone_block_speaks_the_readers_language(): void
    {
        DB::table('users')->where('id', $this->owner->id)->update(['language_preference' => 'it']);
        $token = ['Authorization' => 'Bearer ' . $this->owner->createToken('probe')->plainTextToken];

        $this->getJson('/api/v1/preferences/board-details?space_id=' . $this->spaceId, $token)
            ->assertStatus(200)
            ->assertJsonPath('everyone.button', trans('app.save_for_everyone', [], 'it'));
        $this->assertNotSame(trans('app.save_for_everyone', [], 'it'), trans('app.save_for_everyone', [], 'en'));
    }

    /**
     * ⚠️ A MODE SWITCH IS NOT A CHOICE OF DETAILS. Posting the details on
     * screen with it would pin the workspace default into the reader's own
     * row, and no later workspace default would reach them.
     */
    public function test_a_mode_switch_alone_leaves_the_workspace_default_reaching_the_reader(): void
    {
        $this->actingAs($this->member)->postJson('/preferences/calendar', ['mode' => 'week'])->assertStatus(200);

        TenantContext::actIn(self::TENANT);
        $calendars = new CalendarPreference();
        $calendars->rememberForWorkspace(self::TENANT, 'month', ['labels']);

        $this->assertSame(
            ['mode' => 'week', 'details' => ['labels'], 'span' => CalendarWindow::DEFAULT_SPAN],
            $calendars->resolve((int) $this->member->id, null, null, self::TENANT)
        );
    }

    public function test_a_mode_switch_keeps_the_readers_own_details(): void
    {
        (new CalendarPreference())->remember((int) $this->member->id, 'month', ['priority']);

        $this->actingAs($this->member)->postJson('/preferences/calendar', ['mode' => 'week'])->assertStatus(200);

        $this->assertSame(
            ['mode' => 'week', 'details' => ['priority'], 'span' => CalendarWindow::DEFAULT_SPAN],
            (new CalendarPreference())->resolve((int) $this->member->id, null, null, self::TENANT)
        );

        // And an explicit empty list is still an answer.
        $this->actingAs($this->member)->postJson('/preferences/calendar', ['mode' => 'week', 'details' => []])->assertStatus(200);
        $this->assertSame([], (new CalendarPreference())->resolve((int) $this->member->id, null, null, self::TENANT)['details']);
    }

    public function test_the_table_is_isolated_by_row_level_security(): void
    {
        TenantContext::actIn(self::TENANT);
        (new BoardPreference())->rememberForWorkspace(self::TENANT, ['labels']);

        $other = $this->secondWorkspace('Beta', $this->member);

        // Seen from Beta alone, A's row does not exist, and cannot be written.
        TenantContext::apply([$other], $other);
        $this->assertSame(0, DB::table('workspace_detail_defaults')->count());
        $this->assertDatabaseRefuses(fn () => DB::table('workspace_detail_defaults')->insert([
            'tenant_id' => self::TENANT, 'kind' => 'calendar', 'details' => '',
        ]), self::RLS_REFUSED);
    }
}
