<?php

namespace Tests\Tasks;

use App\Models\Section;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\TaskAccessDenied;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskRuleViolation;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Duplicating a board's vocabulary (and optionally its roster).
 *
 * @see \App\Services\TaskSpaceService::duplicate()
 * @see dev-docs/2026-09-21-space-duplicate-and-templates.md
 */
final class SpaceDuplicateTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;

    private User $owner;
    private Space $source;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));

        $this->owner = $this->admin('dup-owner');
        $this->access->flush();

        $this->source = $this->spaces->create([
            'name' => 'Marketing',
            'color' => '#112233',
            'icon' => 'fas fa-bullhorn',
            'icon_emoji' => '🚀',
        ], (int) $this->owner->id);
        $this->access->flush();
    }

    public function test_duplicate_copies_structure_colour_and_icon_not_tasks(): void
    {
        $this->spaces->createSection($this->source, 'Prep', (int) $this->owner->id);
        $this->spaces->createLabel($this->source, 'Urgent', '#ef4444', (int) $this->owner->id);

        $result = $this->spaces->duplicate($this->source, [], (int) $this->owner->id);
        $copy = $result['space'];

        $this->assertNotSame((int) $this->source->id, (int) $copy->id);
        $this->assertSame(__('app.copy_of', ['title' => 'Marketing']), (string) $copy->name);
        $this->assertSame('#112233', $copy->color);
        $this->assertSame('fas fa-bullhorn', $copy->icon);
        $this->assertSame('🚀', $copy->icon_emoji);
        $this->assertSame(Space::VISIBILITY_PRIVATE, $copy->visibility);

        $this->assertSame(1, Section::where('space_id', $copy->id)->count());
        $this->assertSame(
            1,
            DB::table('labels')->where('space_id', $copy->id)->where('name', 'Urgent')->count()
        );
        $this->assertSame(
            0,
            DB::table('tasks')->where('space_id', $copy->id)->count()
        );
        $this->assertSame(['teams' => [], 'members' => []], $result['skipped']);
    }

    public function test_parts_subset_skips_other_vocabulary(): void
    {
        $this->spaces->createSection($this->source, 'Prep', (int) $this->owner->id);
        $this->spaces->createLabel($this->source, 'Urgent', '#ef4444', (int) $this->owner->id);

        $copy = $this->spaces->duplicate(
            $this->source,
            ['parts' => ['sections'], 'name' => 'Just sections'],
            (int) $this->owner->id
        )['space'];

        $this->assertSame('Just sections', (string) $copy->name);
        $this->assertSame(1, Section::where('space_id', $copy->id)->count());
        $this->assertSame(0, DB::table('labels')->where('space_id', $copy->id)->count());
    }

    public function test_copy_access_adds_members_and_teams_remapping_owners(): void
    {
        $colleague = $this->admin('dup-colleague');
        $otherOwner = $this->admin('dup-co-owner');
        $this->access->flush();

        $this->spaces->addMember(
            $this->source,
            (int) $colleague->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->spaces->addMember(
            $this->source,
            (int) $otherOwner->id,
            SpaceMember::ROLE_OWNER,
            (int) $this->owner->id
        );

        $teamId = (int) DB::table('teams')->insertGetId([
            'name' => 'Eng',
            'created_by' => (int) $this->owner->id,
            'created_at' => now(),
        ]);
        $this->spaces->grantTeam($this->source, $teamId, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);

        $result = $this->spaces->duplicate(
            $this->source,
            ['copy_access' => true, 'parts' => []],
            (int) $this->owner->id
        );
        $copy = $result['space'];

        $this->assertSame(
            SpaceMember::ROLE_OWNER,
            DB::table('space_members')
                ->where('space_id', $copy->id)
                ->where('user_id', (int) $this->owner->id)
                ->value('role')
        );
        $this->assertSame(
            SpaceMember::ROLE_VIEWER,
            DB::table('space_members')
                ->where('space_id', $copy->id)
                ->where('user_id', (int) $colleague->id)
                ->value('role')
        );
        $this->assertSame(
            SpaceMember::ROLE_EDITOR,
            DB::table('space_members')
                ->where('space_id', $copy->id)
                ->where('user_id', (int) $otherOwner->id)
                ->value('role'),
            'Source owners land as editors; actor stays the sole owner.'
        );
        $this->assertSame(
            1,
            DB::table('space_teams')->where('space_id', $copy->id)->where('team_id', $teamId)->count()
        );
        $this->assertSame(['teams' => [], 'members' => []], $result['skipped']);
    }

    public function test_personal_space_refuses_duplicate(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);

        $this->expectException(TaskRuleViolation::class);
        $this->spaces->duplicate($personal, [], (int) $this->owner->id);
    }

    public function test_non_owner_refuses_duplicate(): void
    {
        $editor = $this->admin('dup-editor');
        $this->access->flush();
        $this->spaces->addMember(
            $this->source,
            (int) $editor->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );

        $this->expectException(TaskAccessDenied::class);
        $this->spaces->duplicate($this->source, [], (int) $editor->id);
    }
}
