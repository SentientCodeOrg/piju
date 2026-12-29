<?php

namespace Tests\Tasks;

use App\Models\Note;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\DataExport;
use App\Services\NoteTemplateService;
use App\Services\TaskAccessService;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskPurgeService;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Phase T of dev-docs/2026-10-02-notes-bigger-items.md (D3): workspace note
 * templates, manage by creator or admin, synced whole behind a sig.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/NoteTemplatesTest.php
 */
final class NoteTemplatesTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;

    private User $owner;
    private User $editor;
    private User $viewer;
    private User $boss;
    private Note $note;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));

        $this->owner = $this->admin('owner');
        $this->editor = $this->admin('editor');
        $this->viewer = $this->admin('viewer');
        $this->boss = $this->tenantAdmin('boss');
        $this->access->flush();

        $space = $spaces->create(['name' => 'Ops'], (int) $this->owner->id);
        $spaces->addMember($space, (int) $this->editor->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $spaces->addMember($space, (int) $this->viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->owner->id);
        $this->access->flush();

        $this->note = app(TaskNoteService::class)->create((int) $space->id, ['title' => 'Standup', 'body' => "## Done\n\n- [ ] "], (int) $this->owner->id);
    }

    private function as(User $user, string $method, string $uri, array $data = [], bool $api = false): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        $response = $api
            ? $this->json($method, '/api' . $uri, $data, ['Authorization' => 'Bearer ' . $user->createToken('probe')->plainTextToken])
            : $this->actingAs($user)->json($method, $uri, $data);

        TenantContext::apply([self::TENANT], self::TENANT);

        return $response;
    }

    private function save(User $who, string $name = 'Daily', bool $api = false): TestResponse
    {
        return $this->as($who, 'POST', ($api ? '/v1' : '') . '/notes/templates', ['note_id' => $this->note->id, 'name' => $name], $api);
    }

    public function test_an_editor_saves_the_title_and_body_as_they_are_and_a_viewer_cannot(): void
    {
        foreach ([false, true] as $api) {
            $id = (int) $this->save($this->editor, 'Daily' . (int) $api, $api)->assertOk()->json('id');
            $row = DB::table('note_templates')->where('id', $id)->first();
            $this->assertSame(['Standup', "## Done\n\n- [ ] ", self::TENANT, (int) $this->editor->id], [$row->title, $row->body, (int) $row->tenant_id, (int) $row->created_by]);

            $this->save($this->viewer, 'Nope', $api)->assertStatus(403);
        }

        $this->assertSame(2, DB::table('note_templates')->count());
    }

    public function test_the_list_is_per_workspace_and_says_who_may_manage(): void
    {
        $this->save($this->editor, 'Beta')->assertOk();
        $this->save($this->owner, 'Alpha')->assertOk();

        $other = $this->secondWorkspace('Elsewhere', $this->editor);
        TenantContext::actIn($other);
        DB::table('note_templates')->insert(['tenant_id' => $other, 'name' => 'Theirs', 'title' => 't', 'body' => 'b', 'created_by' => $this->editor->id, 'updated_by' => $this->editor->id, 'created_at' => now(), 'updated_at' => now()]);
        TenantContext::apply([self::TENANT], self::TENANT);

        $mine = $this->as($this->editor, 'GET', '/notes/templates?tenant_id=' . self::TENANT)->assertOk()->json('templates');
        $this->assertSame(['Alpha', 'Beta'], array_column($mine, 'name'));
        $this->assertSame([false, true], array_column($mine, 'viewer_can_manage'));
        $this->assertSame([true, true], array_column($this->as($this->boss, 'GET', '/v1/notes/templates', [], true)->assertOk()->json('templates'), 'viewer_can_manage'));

        $this->assertSame(['Theirs'], array_column($this->as($this->editor, 'GET', '/notes/templates?tenant_id=' . $other)->assertOk()->json('templates'), 'name'));
    }

    public function test_rename_and_delete_are_the_creator_or_a_workspace_admin(): void
    {
        $id = (int) $this->save($this->editor)->assertOk()->json('id');

        $this->as($this->owner, 'POST', '/notes/templates/' . $id . '/update', ['name' => 'Mine now'])->assertStatus(422)
            ->assertJsonPath('error', __('app.template_cannot_manage'));
        $this->app->setLocale('it');
        $this->assertSame('Solo chi ha creato il modello o un amministratore dello spazio di lavoro può modificarlo.', \App\Services\TaskRuleViolation::cannotManageTemplate()->getMessage());
        $this->app->setLocale('en');
        $this->as($this->owner, 'POST', '/v1/notes/templates/' . $id . '/delete', [], true)->assertStatus(422);
        $this->as($this->editor, 'POST', '/notes/templates/' . $id . '/update', ['name' => 'Weekly'])->assertOk();
        $this->as($this->boss, 'POST', '/v1/notes/templates/' . $id . '/update', ['name' => 'Monthly'], true)->assertOk();
        $this->assertSame('Monthly', DB::table('note_templates')->where('id', $id)->value('name'));
        $this->assertSame((int) $this->boss->id, (int) DB::table('note_templates')->where('id', $id)->value('updated_by'));

        $this->as($this->boss, 'POST', '/notes/templates/' . $id . '/delete')->assertOk();
        $this->assertSame(0, DB::table('note_templates')->count());
    }

    public function test_the_creator_edits_title_and_body_a_stranger_cannot_and_the_sig_follows_the_body(): void
    {
        $id = (int) $this->save($this->editor)->assertOk()->json('id');
        $url = '/notes/templates/' . $id . '/update';
        $sig = fn (): string => app(NoteTemplateService::class)->signature(self::TENANT, (int) $this->editor->id);
        $before = $sig();

        $this->as($this->editor, 'POST', $url, ['title' => 'Weekly', 'body' => "- [ ] one"])->assertOk();
        $row = DB::table('note_templates')->where('id', $id)->first();
        $this->assertSame(['Daily', 'Weekly', "- [ ] one"], [$row->name, $row->title, $row->body]);
        $this->assertNotSame($before, $sig());

        $mid = $sig();
        $this->as($this->editor, 'POST', $url, ['body' => "- [ ] two"])->assertOk();
        $this->assertNotSame($mid, $sig());

        $this->as($this->editor, 'POST', $url, ['title' => null, 'body' => ''])->assertOk();
        $row = DB::table('note_templates')->where('id', $id)->first();
        $this->assertSame(['', ''], [$row->title, $row->body]);

        $this->as($this->editor, 'POST', $url, ['body' => '**bold**'])->assertOk();
        $rich = $this->as($this->editor, 'GET', '/notes/templates?tenant_id=' . self::TENANT . '&rich=1')->assertOk()->json();
        $this->assertStringContainsString('<strong>bold</strong>', $rich['templates'][0]['html']);
        $this->assertNotEmpty($rich['rich']['labels']);
        $this->as($this->editor, 'POST', $url, ['body' => ''])->assertOk();

        $this->as($this->editor, 'POST', $url, [])->assertStatus(422);
        $this->as($this->owner, 'POST', $url, ['body' => 'mine'])->assertStatus(422);
        $this->assertSame('', DB::table('note_templates')->where('id', $id)->value('body'));
    }

    public function test_a_member_of_another_workspace_sees_and_touches_nothing(): void
    {
        $id = (int) $this->save($this->editor)->assertOk()->json('id');

        $stranger = $this->memberless('stranger');
        (new \App\Services\TenantProvisioner())->workspace('Theirs', (int) $stranger->id);
        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertSame([], $this->as($stranger, 'GET', '/notes/templates?tenant_id=' . self::TENANT)->assertOk()->json('templates'));
        $this->as($stranger, 'POST', '/notes/templates/' . $id . '/update', ['name' => 'Gotcha'])->assertNotFound();
        $this->as($stranger, 'POST', '/notes/templates/' . $id . '/delete')->assertNotFound();
        $this->as($stranger, 'POST', '/notes/templates', ['note_id' => $this->note->id, 'name' => 'Steal'])->assertNotFound();
        $this->assertSame(1, DB::table('note_templates')->count());
    }

    public function test_the_feed_sends_the_whole_set_only_to_a_client_whose_sig_differs(): void
    {
        $id = (int) $this->save($this->editor)->assertOk()->json('id');

        $this->assertArrayNotHasKey('note_templates', $this->as($this->editor, 'GET', '/v1/tasks/sync', [], true)->assertOk()->json());

        $first = $this->as($this->editor, 'GET', '/v1/tasks/sync?note_templates_sig=0', [], true)->assertOk()->json();
        $this->assertSame([['id' => $id, 'name' => 'Daily', 'title' => 'Standup', 'body' => "## Done\n\n- [ ] ", 'viewer_can_manage' => true]], $first['note_templates']);

        $echoed = $this->as($this->editor, 'GET', '/v1/tasks/sync?note_templates_sig=' . urlencode($first['note_templates_sig']), [], true)->assertOk()->json();
        $this->assertArrayNotHasKey('note_templates', $echoed);
        $this->assertArrayNotHasKey('note_templates_sig', $echoed);

        // A rename in the same second still moves the sig.
        $this->as($this->editor, 'POST', '/notes/templates/' . $id . '/update', ['name' => 'Renamed'])->assertOk();
        $after = $this->as($this->editor, 'GET', '/v1/tasks/sync?note_templates_sig=' . urlencode($first['note_templates_sig']), [], true)->assertOk()->json();
        $this->assertSame(['Renamed'], array_column($after['note_templates'], 'name'));
    }

    public function test_the_hundred_and_first_is_refused(): void
    {
        $now = now();
        DB::table('note_templates')->insert(array_map(fn (int $n): array => [
            'tenant_id' => self::TENANT, 'name' => 'T' . $n, 'title' => 't', 'body' => 'b',
            'created_by' => $this->editor->id, 'updated_by' => $this->editor->id, 'created_at' => $now, 'updated_at' => $now,
        ], range(1, NoteTemplateService::LIMIT)));

        $this->save($this->editor)->assertStatus(422)->assertJsonPath('error', 'A workspace can keep 100 note templates.');
        $this->assertSame(NoteTemplateService::LIMIT, DB::table('note_templates')->count());
    }

    public function test_erasure_nulls_both_people_and_the_export_carries_them(): void
    {
        $id = (int) $this->save($this->editor)->assertOk()->json('id');

        $this->assertCount(1, app(DataExport::class)->workspace(self::TENANT)['tables']['note_templates']);

        TenantContext::apply([self::TENANT], self::TENANT);
        app(TaskPurgeService::class)->purgeUser((int) $this->editor->id);
        TenantContext::apply([self::TENANT], self::TENANT);

        $row = DB::table('note_templates')->where('id', $id)->first();
        $this->assertNull($row->created_by);
        $this->assertNull($row->updated_by);
    }

    public function test_the_notes_screen_offers_every_writable_workspace_each_landing_on_its_own_board(): void
    {
        $other = $this->secondWorkspace('Beta', $this->owner);
        TenantContext::actIn($other);
        $board = (new TaskSpaceService($this->access, new TaskNotifier($this->access)))->create(['name' => 'Beta board'], (int) $this->owner->id);
        TenantContext::apply([self::TENANT], self::TENANT);

        $this->app['auth']->forgetGuards();
        $this->actingAs($this->owner)->get('/notes')->assertInertia(fn (AssertableInertia $page) => $page
            ->where('noteTemplates', function ($targets) use ($other, $board): bool {
                $byTenant = collect($targets)->keyBy('tenantId');

                return $byTenant->count() === 2
                    && str_ends_with((string) $byTenant[self::TENANT]['createUrl'], '/notes')
                    && $byTenant[$other]['createUrl'] === \App\Support\SpacePath::for((int) $board->id) . '/notes';
            }));
    }
}
