<?php

namespace Tests\Feature;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\Mine\LegacyPersonalBoards;
use App\Services\Ordering\Rank;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The one-time sweep of per-workspace personal boards, with legacy state seeded.
 *
 * ⚠️ THIS TEST EXISTS BECAUSE THE MIGRATION COULD NOT FAIL WITHOUT IT. Its body
 * only runs where a legacy board exists, and no test database has one, so the
 * first version passed CI while being unable to execute a single statement on a
 * real installation. Everything below writes the legacy shape by hand — a
 * personal board sitting in a COMPANY workspace — and then runs the sweep over
 * it.
 */
final class MineVocabularyMigrationTest extends TestCase
{
    private int $userId;
    private int $colleagueId;
    private int $personalTenantId;
    private int $companyId;
    private int $legacyBoardId;
    private Space $sharedBoard;

    protected function setUp(): void
    {
        parent::setUp();

        $this->userId = $this->makeUser('legacy_owner');
        $this->colleagueId = $this->makeUser('legacy_colleague');

        $provisioner = new TenantProvisioner();
        $this->personalTenantId = $provisioner->personalTenantFor($this->userId, 'Legacy Personal');
        $this->companyId = $provisioner->workspace('Legacy Company', ownerId: $this->userId);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => $this->companyId,
            'user_id' => $this->colleagueId,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        TenantContext::apply(
            [$this->personalTenantId, $this->companyId],
            $this->companyId,
            $this->userId
        );

        $this->sharedBoard = app(TaskSpaceService::class)->create(['name' => 'Shared Board'], $this->userId);

        // ⚠️ THE LEGACY SHAPE, WRITTEN BY HAND. `TaskSpaceService::personalFor()`
        // now anchors to the personal tenant, so it can no longer produce the
        // thing this migration exists to clean up.
        $this->legacyBoardId = (int) DB::table('spaces')->insertGetId([
            'tenant_id' => $this->companyId,
            'name' => 'My Tasks',
            'visibility' => Space::VISIBILITY_PRIVATE,
            'owner_user_id' => $this->userId,
            'personal_user_id' => $this->userId,
            'icon' => 'fas fa-user',
            'created_by' => $this->userId,
            'updated_at' => now(),
            'created_at' => now(),
        ]);

        DB::table('space_members')->insert([
            'tenant_id' => $this->companyId,
            'space_id' => $this->legacyBoardId,
            'user_id' => $this->userId,
            'role' => SpaceMember::ROLE_OWNER,
            'created_by' => $this->userId,
            'created_at' => now(),
        ]);
    }

    private function makeUser(string $prefix): int
    {
        return (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => $prefix . '_' . bin2hex(random_bytes(4)),
            'email' => $prefix . '.' . bin2hex(random_bytes(4)) . '@example.test',
            'full_name' => 'Legacy Tester',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /**
     * ⚠️ SEEDING THE PERSONAL WORKSPACE MEANS ACTING IN IT. Writes are checked
     * against the ACTIVE tenant alone, so a row seeded for the personal board
     * while the session is in the company answers `42501 new row violates
     * row-level security policy`. The fixtures here straddle two workspaces on
     * purpose, which is the whole shape the sweep exists to reconcile.
     *
     * @template T
     * @param callable(): T $write
     * @return T
     */
    private function inTenant(int $tenantId, callable $write)
    {
        $was = TenantContext::active();
        TenantContext::actIn($tenantId);

        try {
            return $write();
        } finally {
            TenantContext::actIn($was);
        }
    }

    private function makeSection(int $spaceId, int $tenantId, string $name, string $rank): int
    {
        return $this->inTenant($tenantId, fn (): int => (int) DB::table('sections')->insertGetId([
            'tenant_id' => $tenantId,
            'space_id' => $spaceId,
            'name' => $name,
            'rank' => $rank,
            'is_done_section' => false,
            'created_by' => $this->userId,
            'created_at' => now(),
            'updated_at' => now(),
        ]));
    }

    private function makeLabel(int $spaceId, int $tenantId, string $name): int
    {
        return $this->inTenant($tenantId, fn (): int => (int) DB::table('labels')->insertGetId([
            'tenant_id' => $tenantId,
            'space_id' => $spaceId,
            'name' => $name,
            'color' => '#abcdef',
            'created_by' => $this->userId,
            'created_at' => now(),
        ]));
    }

    private function makeTask(int $spaceId, int $tenantId, string $title, ?int $sectionId = null): int
    {
        return $this->inTenant($tenantId, function () use ($spaceId, $tenantId, $title, $sectionId): int {
            $taskId = (int) DB::table('tasks')->insertGetId([
                'tenant_id' => $tenantId,
                'space_id' => $spaceId,
                'title' => $title,
                'created_by' => $this->userId,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            DB::table('space_links')->insert([
                'tenant_id' => $tenantId,
                'task_id' => $taskId,
                'space_id' => $spaceId,
                'section_id' => $sectionId,
                'rank' => Rank::first(),
                'is_home' => true,
                'is_listed' => true,
                'linked_at' => now(),
                'linked_by' => $this->userId,
            ]);

            return $taskId;
        });
    }

    private function sweep(): array
    {
        // ⚠️ NO CONTEXT. A real migration has none, and the first version of
        // this sweep only worked in tests because they left one applied —
        // without standing `tenants` down the legacy probe returned zero rows
        // and the deploy would have reported a clean no-op.
        TenantContext::clear();

        return (new LegacyPersonalBoards())->run();
    }

    /** Reads below the policies, because the point is what is in the table. */
    private function raw(string $table): \Illuminate\Database\Query\Builder
    {
        return DB::connection('pgsql_reporting')->table($table);
    }

    public function test_the_sweep_runs_at_all_against_the_real_schema(): void
    {
        // ⚠️ THE TEST THE SIX BUGS WOULD HAVE FAILED, and it is deliberately
        // the dullest one here: a board with one section, one label and one
        // task is enough for `orderBy('position')`, the `purpose` insert, the
        // one-argument `Rank::sequence()` and the `labels.deleted_at` filter to
        // each throw. None of them needed an elaborate fixture — only a fixture
        // that exists.
        $this->makeSection($this->legacyBoardId, $this->companyId, 'Later', Rank::first());
        $this->makeLabel($this->legacyBoardId, $this->companyId, 'Errand');
        $this->makeTask($this->legacyBoardId, $this->companyId, 'Something');

        $counts = $this->sweep();

        $this->assertSame(1, $counts['boards']);
        $this->assertSame(1, $counts['moved']);
    }

    public function test_a_task_that_is_only_mine_moves_to_my_workspace_with_its_children(): void
    {
        $section = $this->makeSection($this->legacyBoardId, $this->companyId, 'Doing', Rank::first());
        $taskId = $this->makeTask($this->legacyBoardId, $this->companyId, 'Mine alone', $section);

        DB::table('comments')->insert([
            'tenant_id' => $this->companyId,
            'task_id' => $taskId,
            'user_id' => $this->userId,
            'body' => 'a note to self',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->sweep();

        $task = $this->raw('tasks')->where('id', $taskId)->first();
        $this->assertSame($this->personalTenantId, (int) $task->tenant_id);

        $personalSpaceId = (int) $this->raw('spaces')
            ->where('tenant_id', $this->personalTenantId)
            ->where('personal_user_id', $this->userId)
            ->value('id');

        $this->assertSame($personalSpaceId, (int) $task->space_id);

        $this->assertSame(
            $this->personalTenantId,
            (int) $this->raw('comments')->where('task_id', $taskId)->value('tenant_id'),
            'A child row left behind in the company workspace is a row its owner can no longer read.'
        );

        $link = $this->raw('space_links')->where('task_id', $taskId)->first();
        $this->assertSame($personalSpaceId, (int) $link->space_id);
        $this->assertSame($this->personalTenantId, (int) $link->tenant_id);
        $this->assertNotNull($link->section_id);
        $this->assertNotSame($section, (int) $link->section_id, 'The section id should be the merged one.');
    }

    public function test_sections_merge_by_folded_name_and_keep_a_usable_rank(): void
    {
        // The personal board already has "Doing"; the legacy board has "doing"
        // with an accent difference and a second section that is genuinely new.
        $personalSpace = app(TaskSpaceService::class)->personalFor($this->userId);
        $keeper = $this->makeSection((int) $personalSpace->id, $this->personalTenantId, 'Doing', Rank::first());

        $duplicate = $this->makeSection($this->legacyBoardId, $this->companyId, 'doing', Rank::first());
        $fresh = $this->makeSection($this->legacyBoardId, $this->companyId, 'Waiting', Rank::between(Rank::first(), null));

        $taskOnDuplicate = $this->makeTask($this->legacyBoardId, $this->companyId, 'Folded', $duplicate);
        $taskOnFresh = $this->makeTask($this->legacyBoardId, $this->companyId, 'New section', $fresh);

        $counts = $this->sweep();

        $this->assertSame(1, $counts['sections'], 'Only "Waiting" is new; "doing" folds onto "Doing".');

        $this->assertSame(
            $keeper,
            (int) $this->raw('space_links')->where('task_id', $taskOnDuplicate)->value('section_id')
        );

        $movedTo = (int) $this->raw('space_links')->where('task_id', $taskOnFresh)->value('section_id');
        $waiting = $this->raw('sections')->where('id', $movedTo)->first();

        $this->assertSame('Waiting', $waiting->name);
        $this->assertSame((int) $personalSpace->id, (int) $waiting->space_id);
        $this->assertNotSame('', (string) $waiting->rank, 'A section with no rank sorts nowhere.');
        $this->assertGreaterThan(
            (string) $this->raw('sections')->where('id', $keeper)->value('rank'),
            (string) $waiting->rank,
            'Merged sections append after what was already there.'
        );
    }

    public function test_labels_merge_by_folded_name_and_label_task_follows(): void
    {
        $personalSpace = app(TaskSpaceService::class)->personalFor($this->userId);
        $keeper = $this->makeLabel((int) $personalSpace->id, $this->personalTenantId, 'Errand');

        $duplicate = $this->makeLabel($this->legacyBoardId, $this->companyId, 'errand');
        $fresh = $this->makeLabel($this->legacyBoardId, $this->companyId, 'Reading');

        $taskId = $this->makeTask($this->legacyBoardId, $this->companyId, 'Tagged twice');

        foreach ([$duplicate, $fresh] as $labelId) {
            DB::table('label_task')->insert([
                'tenant_id' => $this->companyId,
                'task_id' => $taskId,
                'label_id' => $labelId,
                'created_at' => now(),
            ]);
        }

        $counts = $this->sweep();

        $this->assertSame(1, $counts['labels']);

        $chips = $this->raw('label_task')->where('task_id', $taskId)->pluck('label_id')
            ->map(static fn ($id): int => (int) $id)->all();

        $readingId = (int) $this->raw('labels')
            ->where('space_id', (int) $personalSpace->id)
            ->where('name', 'Reading')
            ->value('id');

        sort($chips);
        $expected = [$keeper, $readingId];
        sort($expected);

        $this->assertSame($expected, $chips);
        $this->assertSame(
            [$this->personalTenantId],
            array_values(array_unique($this->raw('label_task')->where('task_id', $taskId)
                ->pluck('tenant_id')->map(static fn ($id): int => (int) $id)->all()))
        );
    }

    public function test_a_task_shared_with_colleagues_stays_in_the_company_and_becomes_a_mine_link(): void
    {
        $section = $this->makeSection($this->legacyBoardId, $this->companyId, 'Blocked', Rank::first());
        $privateLabel = $this->makeLabel($this->legacyBoardId, $this->companyId, 'Ugh');

        $taskId = $this->makeTask($this->legacyBoardId, $this->companyId, 'Our work', $section);

        DB::table('space_links')->insert([
            'tenant_id' => $this->companyId,
            'task_id' => $taskId,
            'space_id' => (int) $this->sharedBoard->id,
            'rank' => Rank::first(),
            'is_home' => false,
            'is_listed' => true,
            'linked_at' => now(),
            'linked_by' => $this->userId,
        ]);

        DB::table('label_task')->insert([
            'tenant_id' => $this->companyId,
            'task_id' => $taskId,
            'label_id' => $privateLabel,
            'created_at' => now(),
        ]);

        $counts = $this->sweep();

        $this->assertSame(1, $counts['stayed']);
        $this->assertSame(0, $counts['moved']);

        $task = $this->raw('tasks')->where('id', $taskId)->first();
        $this->assertSame(
            $this->companyId,
            (int) $task->tenant_id,
            'Moving shared work into a private workspace would take it from the colleagues who can see it.'
        );
        $this->assertSame((int) $this->sharedBoard->id, (int) $task->space_id);

        $this->assertTrue(
            (bool) $this->raw('space_links')
                ->where('task_id', $taskId)
                ->where('space_id', (int) $this->sharedBoard->id)
                ->value('is_home')
        );

        $mine = $this->raw('mine_links')->where('task_id', $taskId)->where('user_id', $this->userId)->first();
        $this->assertNotNull($mine, 'It has to stay on the reader\'s own list.');
        $this->assertNotNull($mine->mine_section_id);

        $this->assertSame(
            1,
            $this->raw('mine_label_task')->where('task_id', $taskId)->where('user_id', $this->userId)->count(),
            'A private chip on somebody else\'s task is exactly what mine_label_task is for.'
        );
        $this->assertSame(
            0,
            $this->raw('label_task')->where('task_id', $taskId)->count(),
            'And it must not stay a board label, where the colleagues would read it.'
        );
    }

    public function test_a_link_to_a_colleagues_task_becomes_a_mine_link(): void
    {
        $section = $this->makeSection($this->legacyBoardId, $this->companyId, 'Watching', Rank::first());

        // Homed on the shared board, pulled onto the legacy personal one.
        $taskId = $this->makeTask((int) $this->sharedBoard->id, $this->companyId, 'Theirs');

        DB::table('space_links')->insert([
            'tenant_id' => $this->companyId,
            'task_id' => $taskId,
            'space_id' => $this->legacyBoardId,
            'section_id' => $section,
            'rank' => Rank::first(),
            'is_home' => false,
            'is_listed' => true,
            'linked_at' => now(),
            'linked_by' => $this->userId,
        ]);

        $this->sweep();

        $this->assertSame($this->companyId, (int) $this->raw('tasks')->where('id', $taskId)->value('tenant_id'));

        $mine = $this->raw('mine_links')->where('task_id', $taskId)->where('user_id', $this->userId)->first();
        $this->assertNotNull($mine);
        $this->assertNotNull($mine->mine_section_id);

        $this->assertSame(
            0,
            $this->raw('space_links')->where('space_id', $this->legacyBoardId)->count()
        );
    }

    public function test_custom_field_values_are_repointed_before_their_definitions_die(): void
    {
        $fieldId = (int) DB::table('field_definitions')->insertGetId([
            'tenant_id' => $this->companyId,
            'space_id' => $this->legacyBoardId,
            'name' => 'Energy',
            'type' => 'text',
            'rank' => Rank::first(),
            'created_by' => $this->userId,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $taskId = $this->makeTask($this->legacyBoardId, $this->companyId, 'Has a field');

        DB::table('field_values')->insert([
            'tenant_id' => $this->companyId,
            'task_id' => $taskId,
            'field_id' => $fieldId,
            'value' => 'low',
            'updated_by' => $this->userId,
            'updated_at' => now(),
        ]);

        $this->sweep();

        $value = $this->raw('field_values')->where('task_id', $taskId)->first();
        $this->assertNotNull($value, 'The value must survive its definition moving.');
        $this->assertSame($this->personalTenantId, (int) $value->tenant_id);
        $this->assertNotSame($fieldId, (int) $value->field_id);

        $definition = $this->raw('field_definitions')->where('id', (int) $value->field_id)->first();
        $this->assertNotNull($definition, 'A value naming a deleted definition reads blank forever.');
        $this->assertSame('Energy', $definition->name);
        $this->assertSame($this->personalTenantId, (int) $definition->tenant_id);
    }

    public function test_hidden_board_lanes_that_name_a_section_are_remapped(): void
    {
        $section = $this->makeSection($this->legacyBoardId, $this->companyId, 'Someday', Rank::first());
        $this->makeTask($this->legacyBoardId, $this->companyId, 'Anything', $section);

        DB::table('column_preferences')->insert([
            'tenant_id' => $this->companyId,
            'user_id' => $this->userId,
            'space_id' => $this->legacyBoardId,
            'columns' => json_encode(['title']),
            'hidden' => json_encode([
                'section' => [(string) $section, '', '999999'],
                'assignee' => ['41'],
            ]),
            'updated_at' => now(),
        ]);

        $this->sweep();

        $personalSpaceId = (int) $this->raw('spaces')
            ->where('tenant_id', $this->personalTenantId)
            ->where('personal_user_id', $this->userId)
            ->value('id');

        $row = $this->raw('column_preferences')
            ->where('user_id', $this->userId)
            ->where('space_id', $personalSpaceId)
            ->first();

        $this->assertNotNull($row);

        $hidden = json_decode((string) $row->hidden, true);
        $merged = (int) $this->raw('sections')
            ->where('space_id', $personalSpaceId)
            ->where('name', 'Someday')
            ->value('id');

        $this->assertContains((string) $merged, $hidden['section']);
        $this->assertContains('', $hidden['section'], 'The unsectioned bucket means the same on either board.');
        $this->assertNotContains('999999', $hidden['section'], 'A lane naming a section nobody kept is dropped.');
        $this->assertSame(['41'], $hidden['assignee'], 'A lane that is not a section is left alone.');
    }

    public function test_saved_views_follow_the_board_and_preferences_yield_to_the_survivor(): void
    {
        $personalSpace = app(TaskSpaceService::class)->personalFor($this->userId);

        DB::table('saved_views')->insert([
            'tenant_id' => $this->companyId,
            'space_id' => $this->legacyBoardId,
            'user_id' => $this->userId,
            'created_by' => $this->userId,
            'visibility' => 'private',
            'name' => 'Overdue only',
            'view' => 'list',
            'scope' => 'space',
            'state' => json_encode(['filter' => 'overdue']),
            'is_default' => false,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // A view preference on BOTH boards: the personal one already exists and
        // must win, because the pair (user, space) is unique.
        foreach ([
            [$this->companyId, $this->legacyBoardId, 'board'],
            [$this->personalTenantId, (int) $personalSpace->id, 'list'],
        ] as [$tenant, $space, $view]) {
            $this->inTenant($tenant, fn () => DB::table('view_preferences')->insert([
                'tenant_id' => $tenant,
                'user_id' => $this->userId,
                'space_id' => $space,
                'view' => $view,
                'updated_at' => now(),
            ]));
        }

        $this->sweep();

        $saved = $this->raw('saved_views')->where('name', 'Overdue only')->first();
        $this->assertNotNull($saved, 'Somebody named and kept this; it does not evaporate.');
        $this->assertSame((int) $personalSpace->id, (int) $saved->space_id);
        $this->assertSame($this->personalTenantId, (int) $saved->tenant_id);

        $preferences = $this->raw('view_preferences')
            ->where('user_id', $this->userId)
            ->where('space_id', (int) $personalSpace->id)
            ->pluck('view')
            ->all();

        $this->assertSame(['list'], $preferences, 'The personal board keeps its own last-used view.');
    }

    public function test_the_legacy_board_is_gone_and_a_second_sweep_does_nothing(): void
    {
        $this->makeSection($this->legacyBoardId, $this->companyId, 'Later', Rank::first());
        $this->makeLabel($this->legacyBoardId, $this->companyId, 'Errand');
        $this->makeTask($this->legacyBoardId, $this->companyId, 'Something');

        $this->sweep();

        $this->assertNull($this->raw('spaces')->where('id', $this->legacyBoardId)->first());
        $this->assertSame(0, $this->raw('sections')->where('space_id', $this->legacyBoardId)->count());
        $this->assertSame(0, $this->raw('labels')->where('space_id', $this->legacyBoardId)->count());
        $this->assertSame(0, $this->raw('space_members')->where('space_id', $this->legacyBoardId)->count());

        $again = $this->sweep();
        $this->assertSame(0, $again['boards'], 'Re-running a one-way sweep must be a no-op, not a second merge.');
    }

    public function test_row_level_security_is_standing_again_afterwards(): void
    {
        $this->makeTask($this->legacyBoardId, $this->companyId, 'Anything');

        $this->sweep();

        // ⚠️ THE SWEEP DROPS RLS ON TWENTY-THREE TABLES. If it ever fails to put
        // them back, every later query in the process runs unprotected and the
        // suite goes green while isolation is off.
        $unprotected = DB::connection('pgsql_reporting')
            ->table('pg_class')
            ->join('pg_namespace', 'pg_namespace.oid', '=', 'pg_class.relnamespace')
            ->where('pg_namespace.nspname', 'public')
            ->whereIn('pg_class.relname', ['tasks', 'sections', 'labels', 'spaces', 'space_links', 'tenants'])
            ->where(function ($q): void {
                $q->where('pg_class.relrowsecurity', false)
                    ->orWhere('pg_class.relforcerowsecurity', false);
            })
            ->pluck('pg_class.relname')
            ->all();

        $this->assertSame([], $unprotected);
    }

    public function test_a_stayed_task_drops_personal_field_values_instead_of_repointing_them(): void
    {
        $fieldId = (int) DB::table('field_definitions')->insertGetId([
            'tenant_id' => $this->companyId,
            'space_id' => $this->legacyBoardId,
            'name' => 'Mood',
            'type' => 'text',
            'rank' => Rank::first(),
            'created_by' => $this->userId,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $taskId = $this->makeTask($this->legacyBoardId, $this->companyId, 'Shared with a private field');

        DB::table('space_links')->insert([
            'tenant_id' => $this->companyId,
            'task_id' => $taskId,
            'space_id' => (int) $this->sharedBoard->id,
            'rank' => Rank::first(),
            'is_home' => false,
            'is_listed' => true,
            'linked_at' => now(),
            'linked_by' => $this->userId,
        ]);

        DB::table('field_values')->insert([
            'tenant_id' => $this->companyId,
            'task_id' => $taskId,
            'field_id' => $fieldId,
            'value' => 'secret',
            'updated_by' => $this->userId,
            'updated_at' => now(),
        ]);

        $this->sweep();

        $this->assertSame(
            0,
            $this->raw('field_values')->where('task_id', $taskId)->count(),
            'A company task that stayed cannot keep a value naming a definition that now lives in the personal workspace.'
        );
        $this->assertSame($this->companyId, (int) $this->raw('tasks')->where('id', $taskId)->value('tenant_id'));
    }

    public function test_a_dependency_that_reaches_outside_the_moved_set_is_cut(): void
    {
        $moving = $this->makeTask($this->legacyBoardId, $this->companyId, 'Moves');
        $stays = $this->makeTask((int) $this->sharedBoard->id, $this->companyId, 'Stays put');

        // Internal: both on the legacy board — both move, the edge follows.
        $sibling = $this->makeTask($this->legacyBoardId, $this->companyId, 'Also moves');
        DB::table('dependencies')->insert([
            'tenant_id' => $this->companyId,
            'blocker_task_id' => $moving,
            'blocked_task_id' => $sibling,
            'created_at' => now(),
        ]);

        // Cross: one end is company work that is not moving.
        DB::table('dependencies')->insert([
            'tenant_id' => $this->companyId,
            'blocker_task_id' => $moving,
            'blocked_task_id' => $stays,
            'created_at' => now(),
        ]);

        $this->sweep();

        $this->assertSame(
            0,
            $this->raw('dependencies')->where('blocker_task_id', $moving)->where('blocked_task_id', $stays)->count(),
            'A dependency into a task that stayed in the company cannot follow one end into the personal workspace.'
        );

        $kept = $this->raw('dependencies')
            ->where('blocker_task_id', $moving)
            ->where('blocked_task_id', $sibling)
            ->first();
        $this->assertNotNull($kept);
        $this->assertSame($this->personalTenantId, (int) $kept->tenant_id);
    }
}
