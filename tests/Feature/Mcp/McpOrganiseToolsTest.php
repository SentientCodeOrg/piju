<?php

namespace Tests\Feature\Mcp;

use App\Models\Label;
use App\Models\Section;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\SpaceColours;
use App\Services\TaskAccessService;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The organise tools (labels, sections, get_space), over HTTP, as an agent would
 * call them. `dev-docs/2026-10-03-mcp-organise-tools.md` §3.
 *
 * @package Tests\Feature\Mcp
 */
final class McpOrganiseToolsTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private User $owner;
    private User $viewer;
    private User $commenter;
    private User $editor;
    private User $outsider;
    private int $space;
    private int $private;
    private int $theirs;
    private int $workspaceB;
    private User $b;
    /** @var array<string, int> Rows in the spaces this person cannot see. */
    private array $hidden = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));

        $this->owner = $this->admin('org-owner');
        $this->viewer = $this->admin('org-viewer');
        $this->commenter = $this->admin('org-commenter');
        $this->editor = $this->admin('org-editor');
        $this->outsider = $this->admin('org-outsider');
        $other = $this->admin('org-other');
        $b = $this->b = $this->admin('org-b');
        $this->workspaceB = $this->secondWorkspace('Beta', $b);
        DB::table('tenant_users')->where('tenant_id', self::TENANT)->where('user_id', (int) $b->id)->delete();

        TenantContext::apply(TenantContext::membershipsFor((int) $this->owner->id), self::TENANT);
        $this->access->flush();
        $this->space = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->private = (int) $this->spaces->create(['name' => 'Hidden'], (int) $other->id)->id;
        $this->hidden['privateSection'] = (int) $this->spaces->createSection(Space::find($this->private), 'Secret', (int) $other->id)->id;
        $this->hidden['privateLabel'] = (int) $this->spaces->createLabel(Space::find($this->private), 'Secret', null, (int) $other->id)->id;

        foreach ([[$this->viewer, SpaceMember::ROLE_VIEWER], [$this->commenter, SpaceMember::ROLE_COMMENTER], [$this->editor, SpaceMember::ROLE_EDITOR]] as [$user, $role]) {
            $this->spaces->addMember(Space::find($this->space), (int) $user->id, $role, (int) $this->owner->id);
        }

        TenantContext::apply(TenantContext::membershipsFor((int) $b->id), $this->workspaceB);
        $this->access->flush();
        $this->theirs = (int) $this->spaces->create(['name' => 'Theirs'], (int) $b->id)->id;
        $this->hidden['theirsSection'] = (int) $this->spaces->createSection(Space::find($this->theirs), 'Secret', (int) $b->id)->id;
        $this->hidden['theirsLabel'] = (int) $this->spaces->createLabel(Space::find($this->theirs), 'Secret', null, (int) $b->id)->id;
        $this->hidden['bShared'] = (int) $this->spaces->createLabel(null, 'Beta wide', null, (int) $b->id)->id;

        TenantContext::apply([self::TENANT], self::TENANT);
        $this->access->flush();
    }

    private function invoke(User $user, string $tool, array $arguments = [], array $abilities = [DeviceTokens::MCP]): TestResponse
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

    private function section(string $name, ?int $space = null): int
    {
        $id = (int) $this->spaces->createSection(Space::find($space ?? $this->space), $name, (int) $this->owner->id)->id;
        $this->access->flush();

        return $id;
    }

    private function label(string $name, ?int $space = null): int
    {
        $id = (int) $this->spaces->createLabel(Space::find($space ?? $this->space), $name, null, (int) $this->owner->id)->id;
        $this->access->flush();

        return $id;
    }

    // ------------------------------------------------------------------ labels

    public function test_create_and_update_a_label(): void
    {
        $made = $this->ok($this->owner, 'create_label', ['space_id' => $this->space, 'name' => 'Urgent', 'color' => '#ff0000']);
        $this->assertSame(['label_id', 'space_id', 'name', 'color'], array_keys($made));
        $this->assertStringStartsWith('mcp-', (string) Label::findOrFail($made['label_id'])->client_token);

        $this->assertStringContainsString('urgent', $this->refused($this->owner, 'create_label', ['space_id' => $this->space, 'name' => 'urgent']));
        $this->assertNotSame('', $this->refused($this->owner, 'create_label', ['space_id' => $this->space, 'name' => 'Odd', 'color' => 'red;position:fixed']));
        $this->assertNull(Label::where('name', 'Odd')->first());

        $this->ok($this->owner, 'update_label', ['label_id' => $made['label_id'], 'name' => 'Rush']);
        $label = Label::findOrFail($made['label_id']);
        $this->assertSame(['Rush', '#ff0000'], [$label->name, $label->color]);

        $this->ok($this->owner, 'update_label', ['label_id' => $made['label_id'], 'color' => null]);
        $label = Label::findOrFail($made['label_id']);
        $this->assertSame(['Rush', null], [$label->name, $label->color]);

        $this->assertNotSame('', $this->refused($this->owner, 'update_label', ['label_id' => $made['label_id'], 'color' => 'nope']));
        $this->assertSame(__('api.mcp_nothing_to_change'), $this->refused($this->owner, 'update_label', ['label_id' => $made['label_id']]));
    }

    public function test_shared_labels_need_a_workspace_admin_of_their_own_workspace(): void
    {
        $shared = (int) Label::create(['space_id' => null, 'name' => 'Everywhere', 'created_by' => (int) $this->owner->id, 'created_at' => now()])->id;
        $this->access->flush();

        $listed = collect($this->ok($this->owner, 'get_space', ['space_id' => $this->space])['labels'])->firstWhere('id', $shared);
        $this->assertTrue($listed['shared']);

        $this->assertStringContainsString('admin', $this->refused($this->owner, 'update_label', ['label_id' => $shared, 'name' => 'Nope']));
        $this->assertSame('Everywhere', Label::findOrFail($shared)->name);

        // An admin of workspace 1 who is only a member of Beta cannot rename Beta's shared label.
        $wanderer = $this->tenantAdmin('org-wanderer');
        DB::connection('pgsql_provisioning')->table('tenant_users')->insert(['tenant_id' => $this->workspaceB, 'user_id' => (int) $wanderer->id, 'role' => 'member', 'created_at' => now(), 'updated_at' => now()]);
        $bLabel = $this->hidden['bShared'];

        $this->assertStringContainsString('admin', $this->refused($wanderer, 'update_label', ['label_id' => $bLabel, 'name' => 'Hijacked']));
        $this->assertSame('Beta wide', DB::connection('pgsql_reporting')->table('labels')->where('id', $bLabel)->value('name'));

        $this->ok($wanderer, 'update_label', ['label_id' => $shared, 'name' => 'Anywhere']);
        $this->assertSame('Anywhere', Label::findOrFail($shared)->name);
    }

    // --------------------------------------------------------------- sections

    public function test_create_and_update_a_section(): void
    {
        $made = $this->ok($this->owner, 'create_section', ['space_id' => $this->space, 'name' => 'Doing', 'is_done_section' => false]);
        $this->assertSame(['section_id', 'space_id'], array_keys($made));
        $this->assertStringStartsWith('mcp-', (string) Section::findOrFail($made['section_id'])->client_token);

        $green = array_values(SpaceColours::CHOICES)[0];
        $answer = $this->ok($this->owner, 'update_section', [
            'section_id' => $made['section_id'], 'name' => 'Shipped', 'color' => $green, 'description' => 'Out the door', 'is_done_section' => true,
        ]);
        $this->assertSame(['section.rename', 'section.colour', 'section.description', 'section.done'], $answer['applied']);

        $section = Section::findOrFail($made['section_id']);
        $this->assertSame(['Shipped', $green, 'Out the door', true], [$section->name, $section->color, $section->description, (bool) $section->is_done_section]);

        $detail = collect($this->ok($this->owner, 'get_space', ['space_id' => $this->space])['sections'])->firstWhere('id', $made['section_id']);
        $this->assertSame(['id' => $made['section_id'], 'name' => 'Shipped', 'color' => $green, 'is_done_section' => true], $detail);

        $this->ok($this->owner, 'update_section', ['section_id' => $made['section_id'], 'color' => '', 'description' => null]);
        $section = Section::findOrFail($made['section_id']);
        $this->assertSame([null, null], [$section->color, $section->description]);
    }

    public function test_update_section_stops_at_a_refusal_and_names_what_was_applied(): void
    {
        $id = $this->section('Todo');

        $text = $this->refused($this->owner, 'update_section', ['section_id' => $id, 'name' => 'Renamed', 'color' => '#123456']);

        $this->assertStringContainsString(__('api.mcp_applied', ['applied' => 'section.rename']), $text);
        $section = Section::findOrFail($id);
        $this->assertSame(['Renamed', null], [$section->name, $section->color]);
        $this->assertSame(__('api.mcp_nothing_to_change'), $this->refused($this->owner, 'update_section', ['section_id' => $id]));
    }

    public function test_reorder_demands_the_whole_set_once_each(): void
    {
        $a = $this->section('A');
        $b = $this->section('B');
        $c = $this->section('C');
        $foreign = $this->hidden['privateSection'];
        $order = fn (): array => Section::where('space_id', $this->space)->ordered()->pluck('id')->map(fn ($i): int => (int) $i)->all();
        $before = $order();

        foreach ([[$a, $b], [$a, $b, $c, $c], [$a, $b, $foreign], [$a, $b, $c, $foreign]] as $ids) {
            $this->assertSame(__('api.mcp_sections_whole'), $this->refused($this->owner, 'reorder_sections', ['space_id' => $this->space, 'section_ids' => $ids]));
            $this->assertSame($before, $order());
        }

        $answer = $this->ok($this->owner, 'reorder_sections', ['space_id' => $this->space, 'section_ids' => [$c, $a, $b]]);
        $this->assertSame([$c, $a, $b], $answer['section_ids']);
        $this->assertSame([$c, $a, $b], $order());
    }

    // -------------------------------------------------------------- get_space

    public function test_get_space_lists_folders_as_a_tree_with_note_counts_and_caps_them(): void
    {
        $notes = app(TaskNoteService::class);
        $me = (int) $this->owner->id;
        $top = $notes->createFolder($this->space, 'Top', $me);
        $child = $notes->createFolder($this->space, 'Child', $me, (int) $top->id);
        $notes->createFolder($this->space, 'Grandchild', $me, (int) $child->id);
        $notes->create($this->space, ['title' => 'Filed', 'body' => 'x', 'folder_id' => (int) $child->id], $me);
        $notes->create($this->space, ['title' => 'Unfiled', 'body' => 'x'], $me);
        $this->access->flush();

        $folders = $this->ok($this->viewer, 'get_space', ['space_id' => $this->space])['folders'];

        $this->assertCount(1, $folders);
        $this->assertSame(['id' => (int) $top->id, 'name' => 'Top', 'notes' => 0], array_diff_key($folders[0], ['children' => 1]));
        $this->assertSame(1, $folders[0]['children'][0]['notes']);
        $this->assertSame('Grandchild', $folders[0]['children'][0]['children'][0]['name']);

        for ($i = 1; $i <= 100; $i++) {
            $notes->createFolder($this->space, "Shelf $i", $me);
        }
        $this->access->flush();

        $big = $this->ok($this->owner, 'get_space', ['space_id' => $this->space]);
        $this->assertTrue($big['truncated']);
        $this->assertLessThanOrEqual(100, $this->countFolders($big['folders']));
    }

    private function countFolders(array $nodes): int
    {
        return array_sum(array_map(fn (array $n): int => 1 + $this->countFolders($n['children']), $nodes));
    }

    // ---------------------------------------------------------------- access

    /** @return array<string, array{0: string, 1: array<string, mixed>}> */
    private function writes(int $space, int $section, int $label): array
    {
        return [
            'create_label' => ['create_label', ['space_id' => $space, 'name' => 'New']],
            'update_label' => ['update_label', ['label_id' => $label, 'name' => 'Changed']],
            'create_section' => ['create_section', ['space_id' => $space, 'name' => 'New']],
            'update_section' => ['update_section', ['section_id' => $section, 'name' => 'Changed']],
            'reorder_sections' => ['reorder_sections', ['space_id' => $space, 'section_ids' => DB::connection('pgsql_reporting')->table('sections')->where('space_id', $space)->pluck('id')->map(fn ($i): int => (int) $i)->all()]],
        ];
    }

    public function test_viewers_and_commenters_are_refused_with_the_role_sentence_and_nothing_changes(): void
    {
        $section = $this->section('Locked');
        $label = $this->label('Locked');
        $role = __('app.needs_role', ['role' => mb_strtolower(__('app.role_editor'))]);

        foreach ([$this->viewer, $this->commenter] as $user) {
            foreach ($this->writes($this->space, $section, $label) as [$tool, $args]) {
                $this->assertStringContainsString($role, $this->refused($user, $tool, $args), $tool);
            }
        }

        $this->assertSame('Locked', Section::findOrFail($section)->name);
        $this->assertSame('Locked', Label::findOrFail($label)->name);
        $this->assertNull(Label::where('name', 'New')->first());
        $this->assertNull(Section::where('name', 'New')->first());

        // An editor may do all five.
        // Rebuilt per tool: an earlier create adds a section the reorder must name.
        foreach (array_keys($this->writes($this->space, $section, $label)) as $key) {
            [$tool, $args] = $this->writes($this->space, $section, $label)[$key];
            $this->ok($this->editor, $tool, $args);
        }
    }

    public function test_a_private_space_and_another_workspace_are_not_found_for_every_tool(): void
    {
        [$hiddenSection, $hiddenLabel, $theirsSection, $theirsLabel] = [$this->hidden['privateSection'], $this->hidden['privateLabel'], $this->hidden['theirsSection'], $this->hidden['theirsLabel']];
        $missing = __('api.command_target_missing');

        foreach ([[$this->private, $hiddenSection, $hiddenLabel], [$this->theirs, $theirsSection, $theirsLabel]] as [$space, $section, $label]) {
            foreach ($this->writes($space, $section, $label) as [$tool, $args]) {
                $this->assertSame($missing, $this->refused($this->owner, $tool, $args), "$tool in $space");
            }

            $this->assertSame($missing, $this->refused($this->owner, 'get_space', ['space_id' => $space]));
        }

        foreach ([[$hiddenSection, 'sections'], [$theirsSection, 'sections'], [$hiddenLabel, 'labels'], [$theirsLabel, 'labels']] as [$id, $table]) {
            $this->assertSame('Secret', DB::connection('pgsql_reporting')->table($table)->where('id', $id)->value('name'));
        }
        $this->assertSame(0, DB::connection('pgsql_reporting')->table('labels')->whereIn('space_id', [$this->private, $this->theirs])->where('name', 'New')->count());
        $this->assertSame(0, DB::connection('pgsql_reporting')->table('sections')->whereIn('space_id', [$this->private, $this->theirs])->where('name', 'New')->count());
    }

    public function test_an_admin_token_cannot_call_the_organise_tools(): void
    {
        foreach (['create_label', 'update_label', 'create_section', 'update_section', 'reorder_sections'] as $tool) {
            $this->invoke($this->owner, $tool, [], [DeviceTokens::MCP, DeviceTokens::MCP_ADMIN])->assertJsonPath('error.code', -32602);
        }
    }

    // ----------------------------------------------------------------- spaces

    public function test_create_space_uses_the_named_workspace_or_the_default(): void
    {
        $made = $this->ok($this->owner, 'create_space', ['name' => 'Fresh', 'color' => '#aabbcc', 'icon_emoji' => '🎉']);
        $this->assertSame(['id', 'name', 'workspace_id', 'personal', 'can_edit'], array_keys($made));
        $this->assertSame(self::TENANT, $made['workspace_id']);
        $row = Space::findOrFail($made['id']);
        $this->assertSame((int) $this->owner->id, (int) $row->owner_user_id);
        $this->assertSame('#aabbcc', $row->color);
        $this->assertSame(Space::VISIBILITY_PRIVATE, $row->visibility);
        $this->assertSame('owner', SpaceMember::where('space_id', $made['id'])->where('user_id', $this->owner->id)->value('role'));

        // The second workspace, named: the owner belongs to both.
        DB::connection('pgsql_provisioning')->table('tenant_users')->insert(['tenant_id' => $this->workspaceB, 'user_id' => (int) $this->owner->id, 'role' => 'member']);
        $there = $this->ok($this->owner, 'create_space', ['name' => 'Over there', 'workspace_id' => $this->workspaceB]);
        $this->assertSame($this->workspaceB, $there['workspace_id']);
    }

    public function test_create_space_refuses_a_foreign_workspace_and_bad_fields_and_places_nothing(): void
    {
        $before = Space::count();
        $this->assertNotSame('', $this->refused($this->owner, 'create_space', ['name' => 'Nope', 'workspace_id' => $this->workspaceB]));

        foreach ([['color' => 'red;position:fixed'], ['icon' => 'x" onload="y'], ['icon_emoji' => 'ab'], ['name' => '']] as $bad) {
            $this->assertNotSame('', $this->refused($this->owner, 'create_space', $bad + ['name' => 'Odd']), json_encode($bad));
        }

        $this->assertSame($before, Space::count());
        $this->assertSame(0, DB::connection('pgsql_reporting')->table('spaces')->where('name', 'Nope')->count());
    }

    public function test_update_space_changes_what_it_is_given_and_the_owner_alone_may(): void
    {
        $saved = $this->ok($this->owner, 'update_space', ['space_id' => $this->space, 'name' => 'Gala 2', 'color' => '#112233']);
        $this->assertSame('Gala 2', $saved['name']);
        $row = Space::findOrFail($this->space);
        $this->assertSame('#112233', $row->color);

        $this->ok($this->owner, 'update_space', ['space_id' => $this->space, 'description' => 'Why']);
        $this->assertSame('Gala 2', Space::findOrFail($this->space)->name);

        $role = __('app.needs_role', ['role' => mb_strtolower(__('app.role_owner'))]);
        foreach ([$this->viewer, $this->commenter, $this->editor] as $user) {
            $text = $this->refused($user, 'update_space', ['space_id' => $this->space, 'name' => 'Hacked']);
            $this->assertNotSame(__('api.command_target_missing'), $text);
        }
        $this->assertSame('Gala 2', Space::findOrFail($this->space)->name);
        $this->assertNotSame('', $role);

        $personal = (int) $this->spaces->personalFor((int) $this->owner->id)->id;
        $this->assertNotSame('', $this->refused($this->owner, 'update_space', ['space_id' => $personal, 'name' => 'Renamed']));
        $this->assertNotSame('Renamed', Space::findOrFail($personal)->name);
    }

    public function test_update_space_never_drops_a_picture(): void
    {
        $disk = \Illuminate\Support\Facades\Storage::fake('local');
        // A path the photo store recognises (holds()), so forget() WOULD delete it.
        $path = 'space-icons/1-0123456789abcdef.jpg';
        $disk->put($path, 'x');
        $this->assertTrue((new \App\Services\Images\SquarePhotoStore(\App\Services\SpaceImage::DIRECTORY, 'app.space_image_failed'))->holds($path), 'the fixture must be deletable');
        DB::table('spaces')->where('id', $this->space)->update(['icon_path' => $path, 'icon_emoji' => null]);

        // Any value of either key is a face: text, empty string and null alike.
        foreach ([['icon' => 'fa-star'], ['icon_emoji' => '🎉'], ['icon' => ''], ['icon_emoji' => ''], ['icon' => null], ['icon_emoji' => null]] as $face) {
            $this->assertSame(__('api.mcp_space_has_picture'), $this->refused($this->owner, 'update_space', ['space_id' => $this->space, 'name' => 'Changed'] + $face), json_encode($face));
        }

        $row = Space::findOrFail($this->space);
        $this->assertSame($path, $row->icon_path);
        $this->assertNull($row->icon_emoji);
        $this->assertSame('Gala', $row->name, 'nothing is written when the face is refused');
        $disk->assertExists($path);

        // Name, description and colour are always accepted.
        $this->ok($this->owner, 'update_space', ['space_id' => $this->space, 'name' => 'Kept', 'color' => '', 'description' => '']);
        $this->assertSame($path, Space::findOrFail($this->space)->icon_path);
        $disk->assertExists($path);
    }

    public function test_empty_strings_are_stored_as_the_null_the_web_form_would_send(): void
    {
        $this->ok($this->owner, 'create_space', ['name' => 'Blank', 'color' => '', 'icon' => '', 'icon_emoji' => '', 'description' => '']);
        $row = Space::query()->where('name', 'Blank')->firstOrFail();
        $this->assertNull($row->color);
        $this->assertNull($row->icon);
        $this->assertNull($row->description);

        $label = $this->ok($this->owner, 'create_label', ['space_id' => $this->space, 'name' => 'Plain', 'color' => '']);
        $this->assertNull($label['color']);
        $this->assertNull(DB::table('labels')->where('id', $label['label_id'])->value('color'));
        $this->ok($this->owner, 'update_label', ['label_id' => $label['label_id'], 'color' => '#ff0000']);
        $this->ok($this->owner, 'update_label', ['label_id' => $label['label_id'], 'color' => '']);
        $this->assertNull(DB::table('labels')->where('id', $label['label_id'])->value('color'));

        $this->ok($this->owner, 'update_space', ['space_id' => $this->space, 'color' => '#112233']);
        $this->ok($this->owner, 'update_space', ['space_id' => $this->space, 'color' => '', 'description' => '']);
        $this->assertNull(Space::findOrFail($this->space)->color);
        $this->assertNull(Space::findOrFail($this->space)->description);
    }

    // ---------------------------------------------------------------- folders

    public function test_folders_nest_to_three_levels_and_refuse_cycles_and_foreign_parents(): void
    {
        $a = $this->ok($this->owner, 'create_folder', ['space_id' => $this->space, 'name' => 'A']);
        $this->assertSame(['folder_id', 'space_id', 'parent_id', 'name'], array_keys($a));
        $b = $this->ok($this->owner, 'create_folder', ['space_id' => $this->space, 'name' => 'B', 'parent_id' => $a['folder_id']]);
        $c = $this->ok($this->owner, 'create_folder', ['space_id' => $this->space, 'name' => 'C', 'parent_id' => $b['folder_id']]);
        $this->assertSame($b['folder_id'], $c['parent_id']);

        $this->assertNotSame('', $this->refused($this->owner, 'create_folder', ['space_id' => $this->space, 'name' => 'D', 'parent_id' => $c['folder_id']]));
        $this->assertNull(\App\Models\NoteFolder::where('name', 'D')->first());

        // Cycle: A under its own grandchild.
        $this->assertSame(__('app.folder_move_into_itself'), $this->refused($this->owner, 'update_folder', ['folder_id' => $a['folder_id'], 'parent_id' => $c['folder_id']]));
        $this->assertNull(\App\Models\NoteFolder::findOrFail($a['folder_id'])->parent_id);

        // Too deep: a second tree moved under C.
        $x = $this->ok($this->owner, 'create_folder', ['space_id' => $this->space, 'name' => 'X']);
        $this->assertNotSame('', $this->refused($this->owner, 'update_folder', ['folder_id' => $x['folder_id'], 'parent_id' => $c['folder_id']]));
        $this->assertNull(\App\Models\NoteFolder::findOrFail($x['folder_id'])->parent_id);

        // Another space's parent.
        $other = (int) $this->spaces->create(['name' => 'Elsewhere'], (int) $this->owner->id)->id;
        $this->access->flush();
        $elsewhere = $this->ok($this->owner, 'create_folder', ['space_id' => $other, 'name' => 'Else']);
        $this->assertNotSame('', $this->refused($this->owner, 'create_folder', ['space_id' => $this->space, 'name' => 'Y', 'parent_id' => $elsewhere['folder_id']]));
        $this->assertNotSame('', $this->refused($this->owner, 'update_folder', ['folder_id' => $x['folder_id'], 'parent_id' => $elsewhere['folder_id']]));
        $this->assertNull(\App\Models\NoteFolder::findOrFail($x['folder_id'])->parent_id);

        // Move and rename; null puts it back at the top.
        $moved = $this->ok($this->owner, 'update_folder', ['folder_id' => $x['folder_id'], 'parent_id' => $a['folder_id'], 'name' => 'X2']);
        $this->assertSame([$a['folder_id'], 'X2'], [$moved['parent_id'], $moved['name']]);
        $top = $this->ok($this->owner, 'update_folder', ['folder_id' => $x['folder_id'], 'parent_id' => null]);
        $this->assertNull($top['parent_id']);
        $this->assertNull(\App\Models\NoteFolder::findOrFail($x['folder_id'])->parent_id);
        $this->assertSame('X2', $top['name']);
    }

    public function test_a_refused_rename_leaves_no_move_behind(): void
    {
        $a = $this->ok($this->owner, 'create_folder', ['space_id' => $this->space, 'name' => 'A']);
        $b = $this->ok($this->owner, 'create_folder', ['space_id' => $this->space, 'name' => 'B']);
        $inA = $this->ok($this->owner, 'create_folder', ['space_id' => $this->space, 'name' => 'Same', 'parent_id' => $a['folder_id']]);
        $same = $this->ok($this->owner, 'create_folder', ['space_id' => $this->space, 'name' => 'Same2']);

        $this->refused($this->owner, 'update_folder', ['folder_id' => $same['folder_id'], 'parent_id' => $a['folder_id'], 'name' => 'Same']);
        $this->assertNull(\App\Models\NoteFolder::findOrFail($same['folder_id'])->parent_id);
        $this->assertSame('Same2', \App\Models\NoteFolder::findOrFail($same['folder_id'])->name);
        $this->assertNotNull($b);
        $this->assertNotNull($inA);
    }

    public function test_update_note_moves_a_note_between_folders_and_unfiles_it(): void
    {
        $notes = app(TaskNoteService::class);
        $me = (int) $this->owner->id;
        $f1 = (int) $notes->createFolder($this->space, 'One', $me)->id;
        $f2 = (int) $notes->createFolder($this->space, 'Two', $me)->id;
        $otherSpace = (int) $this->spaces->create(['name' => 'Elsewhere'], $me)->id;
        $foreign = (int) $notes->createFolder($otherSpace, 'Foreign', $me)->id;
        $note = $notes->create($this->space, ['title' => 'Move me', 'body' => 'x', 'folder_id' => $f1], $me);
        $this->access->flush();

        $this->ok($this->owner, 'update_note', ['note_id' => $note->id, 'folder_id' => $f2]);
        $this->assertSame($f2, (int) \App\Models\Note::findOrFail($note->id)->folder_id);

        $this->refused($this->owner, 'update_note', ['note_id' => $note->id, 'folder_id' => $foreign]);
        $this->assertSame($f2, (int) \App\Models\Note::findOrFail($note->id)->folder_id);

        $this->ok($this->owner, 'update_note', ['note_id' => $note->id, 'folder_id' => null]);
        $this->assertNull(\App\Models\Note::findOrFail($note->id)->folder_id);
    }

    // ----------------------------------------------------------------- access

    public function test_viewers_commenters_and_strangers_cannot_write_spaces_or_folders(): void
    {
        $folder = (int) app(TaskNoteService::class)->createFolder($this->space, 'Locked', (int) $this->owner->id)->id;
        $this->access->flush();
        $role = __('app.needs_role', ['role' => mb_strtolower(__('app.role_editor'))]);

        foreach ([$this->viewer, $this->commenter] as $user) {
            $this->assertStringContainsString($role, $this->refused($user, 'create_folder', ['space_id' => $this->space, 'name' => 'New']));
            $this->assertStringContainsString($role, $this->refused($user, 'update_folder', ['folder_id' => $folder, 'name' => 'Changed']));
        }

        $this->assertSame('Locked', \App\Models\NoteFolder::findOrFail($folder)->name);
        $this->assertNull(\App\Models\NoteFolder::where('name', 'New')->first());

        // An editor may touch folders, not the space.
        $this->ok($this->editor, 'update_folder', ['folder_id' => $folder, 'name' => 'By editor']);
        $this->assertNotSame('', $this->refused($this->editor, 'update_space', ['space_id' => $this->space, 'name' => 'Nope']));
        $this->assertSame('Gala', Space::findOrFail($this->space)->name);

        // Someone outside the space entirely, in the same workspace.
        $this->assertSame(__('api.command_target_missing'), $this->refused($this->outsider, 'update_space', ['space_id' => $this->space, 'name' => 'Nope']));
    }

    public function test_a_private_space_and_another_workspace_are_not_found_for_space_and_folder_writes(): void
    {
        $notes = app(TaskNoteService::class);
        $missing = __('api.command_target_missing');

        $otherId = (int) User::where('username', 'org-other')->value('id');
        $folders = [];
        TenantContext::apply(TenantContext::membershipsFor((int) $otherId), self::TENANT);
        $folders[$this->private] = (int) $notes->createFolder($this->private, 'Secret', (int) $otherId)->id;
        TenantContext::apply(TenantContext::membershipsFor((int) $this->b->id), $this->workspaceB);
        $folders[$this->theirs] = (int) $notes->createFolder($this->theirs, 'Secret', (int) $this->b->id)->id;
        TenantContext::apply([self::TENANT], self::TENANT);
        $this->access->flush();

        $note = $notes->create($this->space, ['title' => 'Mine', 'body' => 'x'], (int) $this->owner->id);
        $this->access->flush();

        foreach ($folders as $space => $folder) {
            $this->assertSame($missing, $this->refused($this->owner, 'update_space', ['space_id' => $space, 'name' => 'Hacked']), "update_space $space");
            $this->assertSame($missing, $this->refused($this->owner, 'create_folder', ['space_id' => $space, 'name' => 'New']), "create_folder $space");
            $this->assertSame($missing, $this->refused($this->owner, 'update_folder', ['folder_id' => $folder, 'name' => 'Hacked']), "update_folder $space");
            $this->assertNotSame('', $this->refused($this->owner, 'update_note', ['note_id' => $note->id, 'folder_id' => $folder]));
            $this->assertNull(\App\Models\Note::findOrFail($note->id)->folder_id);
            $this->assertSame('Secret', DB::connection('pgsql_reporting')->table('note_folders')->where('id', $folder)->value('name'));
        }

        $this->assertSame(0, DB::connection('pgsql_reporting')->table('spaces')->whereIn('id', [$this->private, $this->theirs])->where('name', 'Hacked')->count());
        $this->assertSame(0, DB::connection('pgsql_reporting')->table('note_folders')->whereIn('space_id', [$this->private, $this->theirs])->where('name', 'New')->count());
    }

    public function test_an_admin_token_cannot_call_the_space_and_folder_tools(): void
    {
        foreach (['create_space', 'update_space', 'create_folder', 'update_folder'] as $tool) {
            $this->invoke($this->owner, $tool, [], [DeviceTokens::MCP, DeviceTokens::MCP_ADMIN])->assertJsonPath('error.code', -32602);
        }
    }
}
