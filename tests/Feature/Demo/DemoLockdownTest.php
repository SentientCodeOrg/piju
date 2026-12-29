<?php

namespace Tests\Feature\Demo;

use App\Http\Middleware\IdempotentWrite;
use App\Http\Middleware\RefuseInDemo;
use App\Models\User;
use App\Support\Demo;
use Illuminate\Routing\Route;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Route as Routes;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * The shared demo account's route lockdown.
 *
 * ⚠️ THIS TEST IS THE GUARD. `RefuseInDemo` is a deny-list, so a route nobody
 * classified is open to the demo. {@see self::test_every_mutating_web_route_is_classified()}
 * fails the build for any non-GET `web` route behind `auth` that is in neither
 * `RefuseInDemo::MAP` nor ALLOWED below -- with no pre-filter on the path, the
 * verb's family or the controller's name. Adding a route means deciding here.
 * (`storage.local.upload` carries no middleware and needs a signed URL nothing
 * in `app/` mints, so it is out of scope.)
 *
 * ⚠️ AN ALLOWED ENTRY IS A CLAIM THAT THE METHOD DOES NOT UPLOAD, FETCH A URL,
 * MAIL ANOTHER PERSON, PUBLISH, SPEND ON AI, OR CHANGE WHO THE ACCOUNT IS.
 * Each group's reason says which of those it was read for.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=lockdown php vendor/bin/phpunit tests/Feature/Demo/DemoLockdownTest.php
 */
final class DemoLockdownTest extends TestCase
{
    private const NAMESPACE = 'App\\Http\\Controllers\\';

    /**
     * Group reason => `Controller@method` (relative to App\Http\Controllers), the
     * action name of a closure route being `POST <uri>`.
     */
    private const ALLOWED = [
        'Superadmin-only (EnsureSuperadmin); the demo is never granted, only from a shell' => [
            'SystemBugReportsController@archive',
            'SystemBugReportsController@destroy',
            'SystemBugReportsController@resolve',
            'SystemJobsController@forget',
            'SystemJobsController@retry',
            'SystemLogController@purge',
            'SystemMailboxController@save',
            'SystemNonprofitsController@grant',
            'SystemNonprofitsController@refuse',
            'SystemSpacesController@trash',
            'SystemUsersController@destroy',
            'SystemUsersController@recovery',
            'SystemUsersController@suspend',
            'SystemWorkspacesController@cancel',
            'SystemWorkspacesController@schedule',
        ],
        'Sign-out; and the two consent pages, which sign the demo out in the controller (P1b)' => [
            'Auth\\AppSignInController@decide',
            'Auth\\McpAuthorizeController@decide',
            'Auth\\SessionController@destroy',
        ],
        'Mails the visitor only; the mail listener drops it' => [
            'Auth\\EmailConfirmationController@resend',
        ],
        'Redirect only; the real route it lands on is guarded' => [
            'Illuminate\\Routing\\RedirectController',
            'POST {space}/{tail}',
        ],
        'Withdraws an invitation; a demo workspace has none and nothing is sent' => [
            'InvitationController@revoke',
        ],
        'Own preferences and settings: session language, default workspace, notification, goal, focus, habit, appearance, compose, reminders' => [
            'AppearanceSettingsController@reset',
            'AppearanceSettingsController@theme',
            'AppearanceSettingsController@update',
            'ComposeSettingsController@reset',
            'ComposeSettingsController@update',
            'FocusSettingsController@reset',
            'FocusSettingsController@update',
            'GoalSettingsController@reset',
            'GoalSettingsController@update',
            'HabitSettingsController@update',
            'NotificationSettingsController@update',
            'PreferenceController@board',
            'PreferenceController@boardDefault',
            'PreferenceController@boardLanes',
            'PreferenceController@calendar',
            'PreferenceController@calendarArrange',
            'PreferenceController@calendarDefault',
            'PreferenceController@columns',
            'PreferenceController@rail',
            'PreferenceController@remember',
            'PreferenceController@taskHistory',
            'PreferenceController@viewState',
            'ProfileController@chooseWorkspace',
            'ProfileController@language',
            'ReminderSettingsController@update',
        ],
        'Workspace rename and mark removal: the reset restores both; no upload, no mail' => [
            'WorkspaceController@removeImage',
            'WorkspaceController@update',
        ],
        'Plan, Focus, habits and the day/week close: own data, nothing outbound' => [
            'DayCloseController@close',
            'DayCloseController@priority',
            'DayCloseController@tomorrow',
            'HabitsController@archive',
            'HabitsController@checkin',
            'HabitsController@note',
            'HabitsController@pause',
            'HabitsController@reorder',
            'HabitsController@restore',
            'HabitsController@skip',
            'HabitsController@store',
            'HabitsController@uncheck',
            'HabitsController@update',
            'TimeBlockController@complete',
            'TimeBlockController@destroy',
            'TimeBlockController@move',
            'TimeBlockController@resize',
            'TimeBlockController@store',
            'TimeBlockRecurrenceController@destroy',
            'TimeBlockRecurrenceController@store',
            'TimeBlockRecurrenceController@update',
            'WeekCloseController@close',
            'WeekCloseController@held',
            'WeekCloseController@intentions',
        ],
        'Home layout, saved views, My Tasks placement: own preferences' => [
            'HomeController@addSpaceCard',
            'HomeController@arrange',
            'HomeController@arrangeLinks',
            'HomeController@dismissChecklist',
            'HomeController@resetHome',
            'HomeController@resetHomeLinks',
            'HomeController@shiftOverdue',
            'HomeController@swipes',
            'HomeController@tour', // writes nothing for the demo: Tour::claim()
            'HomeController@usage',
            'MineItemController@flags',
            'MineItemController@labels',
            'MineItemController@place',
            'SavedViewController@destroy',
            'SavedViewController@destroyMine',
            'SavedViewController@store',
            'SavedViewController@storeMine',
            'SavedViewController@update',
            'SavedViewController@updateMine',
        ],
        'Tasks, comments, trash, attachments removal: workspace data; any notification mail is dropped' => [
            'AttachmentController@destroy',
            'CommentController@destroy',
            'CommentController@pin',
            'CommentController@react',
            'CommentController@store',
            'CommentController@update',
            'TaskController@addFollower',
            'TaskController@approve',
            'TaskController@assign',
            'TaskController@bulk',
            'TaskController@checkDescriptionBox',
            'TaskController@complete',
            'TaskController@convert',
            'TaskController@createLabel',
            'TaskController@deleteTime',
            'TaskController@dependOn',
            'TaskController@destroy',
            'TaskController@discardTimer',
            'TaskController@duplicate',
            'TaskController@field',
            'TaskController@follow',
            'TaskController@followUp',
            'TaskController@homeSpace',
            'TaskController@labels',
            'TaskController@linkSpace',
            'TaskController@logTime',
            'TaskController@merge',
            'TaskController@move',
            'TaskController@moveToSpace',
            'TaskController@pauseTimer',
            'TaskController@recurrence',
            'TaskController@reminders',
            'TaskController@removeFollower',
            'TaskController@reopen',
            'TaskController@reparent',
            'TaskController@resumeTimer',
            'TaskController@schedule',
            'TaskController@startTimer',
            'TaskController@stopTimer',
            'TaskController@store',
            'TaskController@storePersonal',
            'TaskController@toSpace',
            'TaskController@transfer',
            'TaskController@undependOn',
            'TaskController@unlinkSpace',
            'TaskController@update',
            'TrashController@bulk',
            'TrashController@empty',
            'TrashController@purge',
            'TrashController@purgeNote',
            'TrashController@restore',
            'TrashController@restoreNote',
        ],
        'Spaces, sections, labels, fields, members, teams: roster by existing user id within the workspace, no invitation' => [
            'SpaceController@archive',
            'SpaceController@destroy',
            'SpaceController@duplicate',
            'SpaceController@forgetVisits',
            'SpaceController@pin',
            'SpaceController@removeIcon',
            'SpaceController@reorderPins',
            'SpaceController@restore',
            'SpaceController@saveTemplate',
            'SpaceController@store',
            'SpaceController@update',
            'SpaceController@visibility',
            'SpaceController@visit',
            'SpaceSettingsController@addMember',
            'SpaceSettingsController@addTemplateField',
            'SpaceSettingsController@createField',
            'SpaceSettingsController@createLabel',
            'SpaceSettingsController@createSection',
            'SpaceSettingsController@deleteField',
            'SpaceSettingsController@deleteLabel',
            'SpaceSettingsController@deleteSection',
            'SpaceSettingsController@duplicateSection',
            'SpaceSettingsController@grantTeam',
            'SpaceSettingsController@removeMember',
            'SpaceSettingsController@reorderFields',
            'SpaceSettingsController@reorderSections',
            'SpaceSettingsController@revokeTeam',
            'SpaceSettingsController@setSectionColour',
            'SpaceSettingsController@setSectionDescription',
            'SpaceSettingsController@setSectionLimit',
            'SpaceSettingsController@tabs',
            'SpaceSettingsController@updateField',
            'SpaceSettingsController@updateLabel',
            'SpaceSettingsController@updateSection',
            'SpaceTemplateController@destroy',
            'SpaceTemplateController@update',
            'TeamController@addMember',
            'TeamController@archive',
            'TeamController@destroy',
            'TeamController@removeMember',
            'TeamController@restore',
            'TeamController@store',
            'TeamController@update',
        ],
        'Notes, versions, templates, live-editing tickets and presence: workspace data' => [
            'CollabTicketController@note',
            'CollabTicketController@task',
            'NoteController@destroy',
            'NoteController@destroyFolder',
            'NoteController@fromTask',
            'NoteController@labels',
            'NoteController@move',
            'NoteController@pin',
            'NoteController@renameFolder',
            'NoteController@reorder',
            'NoteController@reorderFolders',
            'NoteController@store',
            'NoteController@storeFolder',
            'NoteController@toTask',
            'NoteController@update',
            'NotePresenceController@ping',
            'NoteTemplateController@destroy',
            'NoteTemplateController@store',
            'NoteTemplateController@update',
            'NoteVersionController@restore',
        ],
        'Markdown preview: renders text, fetches nothing' => [
            'MarkdownController@preview',
        ],
    ];

    /**
     * Group reason => the GET actions the demo may open. Same rules as ALLOWED:
     * a claim that the page leaks nothing of another visitor (sessions, devices,
     * IPs, audit, the person's own activity beyond this shared workspace) and
     * writes nothing outside the reset's reach.
     */
    private const ALLOWED_GET = [
        'Superadmin-only (EnsureSuperadmin); the demo is never granted' => [
            'AiUsageController@show', 'SystemAppsController@show', 'SystemAuditController@show',
            'SystemBugReportsController@attachment', 'SystemBugReportsController@show', 'SystemBugReportsController@showOne',
            'SystemJobsController@show', 'SystemLogController@show', 'SystemMailboxController@show',
            'SystemNonprofitsController@proof', 'SystemNonprofitsController@show', 'SystemOverviewController@show',
            'SystemSpacesController@show', 'SystemUsersController@person', 'SystemUsersController@show',
            'SystemWorkspacesController@show', 'SystemWorkspacesController@workspace',
            'UsageController@show', 'UsageController@workspaces',
        ],
        'Sign-in consent pages: they sign the demo out in the controller' => [
            'Auth\\AppSignInController@confirm',
            'Auth\\McpAuthorizeController@confirm',
        ],
        'Redirects only; the page they land on is classified' => [
            'Illuminate\\Routing\\RedirectController',
        ],
        'Reads of the demo workspace, which every visitor shares by design: tasks, spaces, notes, search, plan, activity, stats, trash, attachments' => [
            'ActivityController@index', 'ActivityController@unseen',
            'AttachmentController@download', 'AttachmentController@markdown', 'AttachmentController@preview',
            'DayCloseController@facts', 'FocusController@show', 'HabitsController@show',
            'HomeController@show', 'HomeController@stale', 'MentionNameController@show', 'MyTasksController@mine',
            'NoteController@card', 'NoteController@download', 'NoteController@downloadFolder', 'NoteController@index',
            'NoteController@day', 'NoteController@linkOptions', 'NoteController@open', 'NoteController@spaceOptions', 'NoteController@today',
            'NoteTemplateController@index',
            'NoteVersionController@index', 'NoteVersionController@show',
            'PlannerController@head', 'PlannerController@show', 'PlannerController@slot',
            'SearchController@facets', 'SearchController@index', 'SearchController@results',
            'SpaceController@assignable', 'SpaceController@createOptions', 'SpaceController@index', 'SpaceController@labels',
            'SpaceController@quickAdd', 'SpaceController@quickAddBoards', 'SpaceController@quickAddSuggestions', 'SpaceController@show', 'SpaceController@showIcon',
            'SpaceController@visits', 'SpaceSettingsController@mine', 'SpaceSettingsController@show',
            'SpaceTemplateController@index', 'StatsController@show',
            'TaskController@accessPanel', 'TaskController@deletePreview', 'TaskController@dependencyOptions',
            'TaskController@history', 'TaskController@mergeOptions', 'TaskController@mergePreview', 'TaskController@open', 'TaskController@page',
            'TaskController@parentOptions', 'TaskController@show', 'TaskController@spaceOptions',
            'TeamController@index', 'TrashController@index', 'WeekCloseController@facts',
            'WorkspaceController@blank', 'WorkspaceController@show', 'WorkspaceController@showImage',
            'WorkspacePaymentsController@show', 'WorkspacePeopleController@show', 'ReminderSettingsController@show',
            'AiSettingsController@show',
            'GET {space}', 'GET {space}/{tail}',
        ],
        'Own settings pages and the guide: preferences only, no session, device or address of anyone' => [
            'AppearanceSettingsController@show', 'ComposeSettingsController@show', 'FocusSettingsController@show',
            'GoalSettingsController@show', 'HabitSettingsController@show', 'NotificationSettingsController@show',
            'GuideController@show', 'ProfileController@show', 'ProfileController@avatar', 'GET profile',
        ],
        'Export of the shared workspace: its tasks and notes, no session or device rows (the personal export IS refused)' => [
            'ExportController@workspace',
        ],
    ];

    protected function setUp(): void
    {
        parent::setUp();

        config(['piju.demo' => ['email' => 'demo@piju.test', 'password' => 'piju-demo']]);
    }

    private function person(string $email): User
    {
        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Reader', 'full_name' => 'Reader', 'email' => $email,
            'password_hash' => Hash::make('a-long-enough-password'),
            'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT, 'user_id' => $id, 'role' => 'admin',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    private function actionName(Route $route): string
    {
        $name = $route->getActionName();

        return $name === 'Closure' ? 'POST ' . $route->uri() : str_replace(self::NAMESPACE, '', ltrim($name, '\\'));
    }

    public function test_every_map_entry_names_a_real_method_and_a_registered_route(): void
    {
        $routed = [];
        foreach (Routes::getRoutes() as $route) {
            $routed[$route->getControllerClass() ?? ''][] = $route->getActionMethod();
        }

        foreach (RefuseInDemo::MAP as $class => $methods) {
            $this->assertTrue(class_exists($class), "$class does not exist");
            $this->assertArrayHasKey($class, $routed, "$class has no registered route");

            foreach ($methods === '*' ? [] : $methods as $method) {
                $this->assertTrue(method_exists($class, $method), "$class::$method does not exist");
                $this->assertContains($method, $routed[$class], "$class::$method is on no route");
            }
        }
    }

    public function test_every_mutating_web_route_is_classified(): void
    {
        $allowed = array_merge(...array_values(self::ALLOWED));
        $seen = [];
        $unclassified = [];

        foreach (Routes::getRoutes() as $route) {
            $middleware = array_filter($route->gatherMiddleware(), 'is_string');
            $mutates = array_diff($route->methods(), ['GET', 'HEAD', 'OPTIONS']) !== [];
            $authed = array_filter($middleware, fn (string $m) => $m === 'auth' || str_starts_with($m, 'auth:')) !== [];

            if (!in_array('web', $middleware, true) || !$mutates || !$authed) {
                continue;
            }

            $name = $this->actionName($route);
            $seen[$name] = true;

            if (!RefuseInDemo::refuses($route) && !in_array($name, $allowed, true)) {
                $unclassified[] = implode('|', $route->methods()) . ' ' . $route->uri() . '  =>  ' . $name;
            }
        }

        $this->assertSame([], $unclassified, "Classify these in RefuseInDemo::MAP or ALLOWED:\n" . implode("\n", $unclassified));
        $this->assertSame([], array_values(array_diff($allowed, array_keys($seen))), 'ALLOWED names an action no route has any more');
    }

    public function test_every_get_web_route_is_classified(): void
    {
        $allowed = array_merge(...array_values(self::ALLOWED_GET));
        $seen = [];
        $unclassified = [];

        foreach (Routes::getRoutes() as $route) {
            $middleware = array_filter($route->gatherMiddleware(), 'is_string');
            $authed = array_filter($middleware, fn (string $m) => $m === 'auth' || str_starts_with($m, 'auth:')) !== [];

            if (!in_array('web', $middleware, true) || !in_array('GET', $route->methods(), true) || !$authed) {
                continue;
            }

            $name = $route->getActionName() === 'Closure' ? 'GET ' . $route->uri() : $this->actionName($route);
            $seen[$name] = true;

            if (!RefuseInDemo::refuses($route) && !in_array($name, $allowed, true)) {
                $unclassified[] = $route->uri() . '  =>  ' . $name;
            }
        }

        $this->assertSame([], $unclassified, "A GET can leak or have effects. Classify in RefuseInDemo::MAP or ALLOWED_GET:\n" . implode("\n", $unclassified));
        $this->assertSame([], array_values(array_diff($allowed, array_keys($seen))), 'ALLOWED_GET names an action no route has any more');
    }

    public function test_the_personal_export_does_not_hand_the_demo_other_visitors_sessions(): void
    {
        $demo = $this->person('demo@piju.test');
        DB::table('sessions')->insert([
            'id' => 'other-visitor-session', 'user_id' => $demo->id, 'ip_address' => '203.0.113.77',
            'user_agent' => 'OtherVisitorBrowser/1.0', 'payload' => 'x', 'last_activity' => time(),
        ]);

        $res = $this->actingAs($demo)->get('/export/personal');
        $res->assertRedirect('/');
        $res->assertSessionHasErrors('demo');
        $this->assertStringNotContainsString('203.0.113.77', (string) $res->getContent());
    }

    /** @return array<string, array{0: string, 1: string}> */
    public static function refused(): array
    {
        return [
            'profile' => ['POST', 'account/profile'],
            'publish' => ['POST', 'spaces/1/publish'],
            'upload' => ['POST', 'items/1/attachments'],
            'note duplicate' => ['POST', 'notes/1/duplicate'],
            'new workspace' => ['POST', 'workspace/new'],
            'workspace language' => ['POST', 'workspace/language'],
            'ai' => ['POST', 'plan/suggest'],
            'security page' => ['GET', 'account/security'],
            'email page' => ['GET', 'account/email'],
        ];
    }

    #[DataProvider('refused')]
    public function test_the_demo_is_refused_and_a_real_reader_is_not(string $verb, string $uri): void
    {
        $call = fn (User $u) => $this->actingAs($u)->from('/account/profile')->call($verb, '/' . $uri);

        $demo = $call($this->person('demo@piju.test'));
        $demo->assertRedirect($verb === 'GET' ? '/' : '/account/profile');
        $demo->assertSessionHasErrors('demo');
        $this->assertSame(Demo::refusal(), session('flash.message'));

        $this->flushSession();
        $real = $call($this->person('real@piju.test'));
        $real->assertSessionDoesntHaveErrors('demo');
        $this->assertNotSame(Demo::refusal(), session('flash.message'));
    }

    public function test_a_json_refusal_is_a_string_error_that_the_idempotency_layer_forgets(): void
    {
        $this->actingAs($this->person('demo@piju.test'))
            ->postJson('/account/profile', ['name' => 'x'])
            ->assertStatus(403)
            ->assertExactJson(['success' => false, 'error' => Demo::refusal(), 'code' => 'demo_refused'])
            ->assertHeader(IdempotentWrite::RELEASE_HEADER, '1');
    }

    public function test_the_email_page_mints_nothing_for_the_demo(): void
    {
        $demo = $this->person('demo@piju.test');
        $before = DB::table('mail_tokens')->count();

        $this->actingAs($demo)->get('/account/email')->assertRedirect('/');

        $this->assertSame($before, DB::table('mail_tokens')->count());
    }

    public function test_a_family_member_is_refused_too(): void
    {
        $this->actingAs($this->person('demo+sam@piju.test'))
            ->postJson('/account/profile')
            ->assertStatus(403);
    }

    public function test_nothing_is_refused_when_the_demo_is_off(): void
    {
        config(['piju.demo' => ['email' => null, 'password' => null]]);

        $this->actingAs($this->person('demo@piju.test'))
            ->postJson('/account/profile', ['name' => 'x'])
            ->assertJsonMissing(['code' => 'demo_refused']);
    }
}
