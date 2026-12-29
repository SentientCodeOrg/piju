<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Label;
use App\Models\Section;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskRuleViolation;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Creating a section or a label twice by asking for it twice.
 *
 * ⚠️ THE SAME PROBLEM {@see CreateIdempotencyTest} states for `tasks`, for two
 * more tables: a "new column" or "new label" request whose response died in
 * transport AFTER the write committed, and a client that cannot tell that
 * apart from a genuinely second section or label — which nothing here
 * forbids by name.
 *
 * Phase 2c of dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/SpaceCreateIdempotencyTest.php
 */
final class SpaceCreateIdempotencyTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // Phase 3 stage 2 dual write: TaskSpaceService::createSection() and
        // reorderSections() now write a rank alongside every position — see
        // dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md.
        '2026_08_31_162249_add_rank_to_task_sections',
        // ⚠️ A TASK'S BOARD MEMBERSHIP, written by TaskService::insert() on
        // every create — a task with no row here is invisible to every board
        // query in the product, so this is needed wherever `tasks` is.
        '2026_08_23_120000_create_task_space_links',
        // Where a card sits on a board is the membership's fact and no longer
        // a column on `tasks` — this drops the mirror, so a fixture without
        // it tests a schema that no instance has.
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        // The two columns this file is about. Neither is needed by every
        // fixture that builds a section or a label — createSection() and
        // createLabel() leave the column out of the INSERT entirely when no
        // token was sent — which is what keeps every other test class in
        // this product from having to gain these two lines.
        '2026_08_31_141707_add_client_token_to_task_sections',
        '2026_08_31_141710_add_client_token_to_task_labels',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;

    private int $editor = 0;
    private int $other = 0;
    private int $spaceId = 0;
    private int $otherSpaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));

        $this->editor = $this->admin('editor', ['module_tasks_view', 'module_tasks_edit']);
        $this->other = $this->admin('other', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], $this->editor)->id;
        $this->otherSpaceId = (int) $this->spaces->create(['name' => 'Second'], $this->editor)->id;
        $this->access->flush();
    }

    // ------------------------------------------------------------- sections

    public function test_the_same_section_token_twice_makes_one_section(): void
    {
        $first = $this->section('Backlog', 'tok-1');
        $second = $this->section('Backlog', 'tok-1');

        $this->assertSame($first->id, $second->id);
        $this->assertSame(1, Section::where('space_id', $this->spaceId)->count());
    }

    /**
     * ⚠️ AND IT IS ANSWERED, not refused — the same reason
     * {@see CreateIdempotencyTest::test_the_retry_is_answered_with_the_task_that_exists()}
     * gives. From where the reader stands the create DID work.
     */
    public function test_the_section_retry_is_answered_with_the_section_that_exists(): void
    {
        $first = $this->section('Backlog', 'tok-1');
        $second = $this->section('Backlog', 'tok-1');

        $this->assertTrue($second->exists);
        $this->assertSame('Backlog', $second->name);
        $this->assertSame($first->id, $second->id);
    }

    public function test_a_different_section_token_makes_two_sections(): void
    {
        $first = $this->section('Backlog', 'tok-1');
        $second = $this->section('Backlog', 'tok-2');

        $this->assertNotSame($first->id, $second->id);
        $this->assertSame(2, Section::where('space_id', $this->spaceId)->count());
    }

    /**
     * The ordinary case, and the one that must not regress: two columns that
     * happen to be called the same thing are two columns. `task_sections`
     * carries no uniqueness rule on `name` — unlike `task_labels` below.
     */
    public function test_no_section_token_never_deduplicates(): void
    {
        $this->spaces->createSection(Space::find($this->spaceId), 'Backlog', $this->editor);
        $this->spaces->createSection(Space::find($this->spaceId), 'Backlog', $this->editor);

        $this->assertSame(2, Section::where('space_id', $this->spaceId)->count());
    }

    /**
     * ⚠️ AN EMPTY STRING IS NOT A TOKEN — the same rule
     * {@see clientToken()} states. Left alone, the second create carrying one
     * would be answered with the first one's section.
     */
    public function test_an_empty_section_token_is_not_a_token(): void
    {
        $this->section('Backlog', '');
        $this->section('Triage', '');
        $this->section('Icebox', '   ');

        $this->assertSame(3, Section::where('space_id', $this->spaceId)->count());
        $this->assertSame(
            0,
            Section::where('space_id', $this->spaceId)->whereNotNull('client_token')->count()
        );
    }

    /**
     * ⚠️ SCOPED TO THE SPACE. Unscoped, a create posted to a board the caller
     * CAN edit would be answered with the id of a section on one they cannot.
     *
     * ⚠️ DELIBERATELY A DIFFERENT TOKEN FOR `$there`, mirroring
     * {@see CreateIdempotencyTest::test_a_token_does_not_reach_across_spaces()}
     * exactly. `uniq_task_sections_client_token` is ONE column, unique across
     * the WHOLE table, not `(space_id, client_token)` — so the literal same
     * string reused for a genuinely different (space, actor) pair is a real
     * collision at the database, not a case the scoped lookup can rescue: its
     * whole job is to refuse to answer OUTSIDE its scope, which is exactly
     * why it cannot rescue an insert that failed because of a row outside
     * that scope either. What this test actually proves is the ordinary
     * case: two different boards, two different tokens, two different rows —
     * scoping keeps them from ever being confused for one another.
     */
    public function test_a_section_token_does_not_reach_across_spaces(): void
    {
        $here = $this->section('Backlog', 'tok-1');
        $there = $this->spaces->createSection(Space::find($this->otherSpaceId), 'Backlog', $this->editor, false, 'tok-2');

        $this->assertNotSame($here->id, $there->id);
        $this->assertSame(1, Section::where('space_id', $this->spaceId)->count());
        $this->assertSame(1, Section::where('space_id', $this->otherSpaceId)->count());
    }

    /**
     * ⚠️ AND TO THE ADMIN. Two people typing into the same board are not
     * retrying each other's create, whatever their clients happen to have
     * sent — and, as above, sent with a DIFFERENT token: the single-column
     * unique index cannot tell a genuine collision from a retry, so reusing
     * the identical string across two truly different admins is a database
     * error by design, not a case this test is claiming is handled.
     */
    public function test_a_section_token_does_not_reach_across_admins(): void
    {
        $this->spaces->addMember(Space::find($this->spaceId), $this->other, SpaceMember::ROLE_EDITOR, $this->editor);
        $this->access->flush();

        $mine = $this->section('Backlog', 'tok-1');
        $theirs = $this->spaces->createSection(Space::find($this->spaceId), 'Backlog', $this->other, false, 'tok-9');

        $this->assertNotSame($mine->id, $theirs->id);
        $this->assertSame(2, Section::where('space_id', $this->spaceId)->count());
    }

    /**
     * ⚠️ EVEN AFTER THE SECTION IS BINNED. The unique index does not care
     * that a row was soft-deleted, so a lookup that skipped the bin would
     * miss the winner and turn the retry into a 500 on the way to the same
     * conclusion — the same case
     * {@see CreateIdempotencyTest::test_a_token_is_still_spent_when_its_task_is_in_the_bin()}
     * makes for `tasks`.
     */
    public function test_a_section_token_is_still_spent_when_its_section_is_in_the_bin(): void
    {
        $first = $this->section('Backlog', 'tok-1');
        $this->spaces->deleteSection($first, $this->editor);

        $second = $this->section('Backlog', 'tok-1');

        $this->assertSame($first->id, $second->id);
        $this->assertSame(0, Section::where('space_id', $this->spaceId)->count());
        $this->assertSame(1, Section::withTrashed()->where('space_id', $this->spaceId)->count());
    }

    /**
     * A token longer than the column is cut rather than refused: the client
     * mints it, and a create is not the place to argue about the length of
     * an opaque string. Cut consistently, so the retry cuts to the same
     * value and lands on the same row.
     */
    public function test_an_over_long_section_token_is_cut_to_the_column(): void
    {
        $long = str_repeat('a', 100);

        $first = $this->section('Backlog', $long);
        $second = $this->section('Backlog', $long);

        $this->assertSame($first->id, $second->id);
        $this->assertSame(64, strlen((string) Section::find($first->id)->client_token));
    }

    /**
     * Omitting the argument entirely — every caller before this phase — must
     * behave exactly like sending an explicit null: two ordinary sections,
     * neither carrying a token.
     */
    public function test_omitting_the_section_token_argument_behaves_like_no_token(): void
    {
        $this->spaces->createSection(Space::find($this->spaceId), 'Backlog', $this->editor);
        $this->spaces->createSection(Space::find($this->spaceId), 'Backlog', $this->editor);

        $this->assertSame(2, Section::where('space_id', $this->spaceId)->count());
    }

    // --------------------------------------------------------------- labels

    public function test_the_same_label_token_twice_makes_one_label(): void
    {
        $first = $this->label($this->spaceId, 'Urgent', 'tok-1');
        $second = $this->label($this->spaceId, 'Urgent', 'tok-1');

        $this->assertSame($first->id, $second->id);
        $this->assertSame(1, Label::where('space_id', $this->spaceId)->count());
    }

    public function test_the_label_retry_is_answered_with_the_label_that_exists(): void
    {
        $first = $this->label($this->spaceId, 'Urgent', 'tok-1');
        $second = $this->label($this->spaceId, 'Urgent', 'tok-1');

        $this->assertTrue($second->exists);
        $this->assertSame('Urgent', $second->name);
        $this->assertSame($first->id, $second->id);
    }

    /**
     * ⚠️ DIFFERENT NAMES, unlike the section and task equivalents of this
     * test. `createLabel()` carries its own, older rule — a label of the
     * same name in the same space is refused outright — and that rule is
     * unrelated to this phase's work. Reusing one name here would exercise
     * `TaskRuleViolation::duplicateLabel()` instead of the token path this
     * test is actually about.
     */
    public function test_a_different_label_token_makes_two_labels(): void
    {
        $first = $this->label($this->spaceId, 'Urgent', 'tok-1');
        $second = $this->label($this->spaceId, 'Important', 'tok-2');

        $this->assertNotSame($first->id, $second->id);
        $this->assertSame(2, Label::where('space_id', $this->spaceId)->count());
    }

    /**
     * ⚠️ U+0130 `İ` — THE CODEPOINT {@see \App\Services\Ordering\TextFold}
     * EXISTS FOR. PostgreSQL's `lower()` folds both `İstanbul` and `İSTANBUL`
     * to the same `istanbul`; `mb_strtolower()` instead folds the dotted
     * capital I to `i` + U+0307, a byte sequence `lower()` never produces — so
     * before `createLabel()` used `TextFold`, a needle folded with
     * `mb_strtolower()` never matched what `LOWER(name)` computed for a label
     * already carrying the codepoint, and both labels below were created. A
     * Turkish or Azerbaijani board name is ordinary product data, not an edge
     * case.
     */
    public function test_a_second_label_that_clashes_only_under_the_correct_fold_is_still_refused(): void
    {
        $this->label($this->spaceId, 'İstanbul', null);

        $this->expectException(TaskRuleViolation::class);
        $this->label($this->spaceId, 'İSTANBUL', null);
    }

    /**
     * ⚠️ THE CLASH GUARD IN `updateLabel()`, NOT THE CREATE GUARD ABOVE — the
     * same {@see \App\Services\Ordering\TextFold} fix landed in both, and both
     * need their own proof: renaming a label onto a name that already exists
     * under the correct fold must be refused exactly as renaming it onto an
     * exact duplicate would be.
     */
    public function test_a_label_rename_that_clashes_only_under_the_correct_fold_is_still_refused(): void
    {
        $this->label($this->spaceId, 'İstanbul', null);
        $other = $this->label($this->spaceId, 'Ankara', null);

        $this->expectException(TaskRuleViolation::class);
        $this->spaces->updateLabel($other, 'İSTANBUL', null, $this->editor);
    }

    /**
     * ⚠️ AN EMPTY STRING IS NOT A TOKEN, proven the way it has to be proven
     * for labels: two DIFFERENT names — the pre-existing duplicate-name rule
     * would refuse a second identical one regardless of any token — each
     * carrying a NULL `client_token` in the database rather than the literal
     * `''` a naive implementation would store and later collide on.
     */
    public function test_an_empty_label_token_is_not_a_token(): void
    {
        $first = $this->label($this->spaceId, 'Urgent', '');
        $second = $this->label($this->spaceId, 'Important', '   ');

        $this->assertNotSame($first->id, $second->id);
        $this->assertNull(Label::find($first->id)->client_token);
        $this->assertNull(Label::find($second->id)->client_token);
    }

    /**
     * ⚠️ SCOPED TO THE SPACE. Unscoped, a create posted to a board the caller
     * CAN edit would be answered with a label from one they cannot see.
     *
     * ⚠️ DELIBERATELY A DIFFERENT TOKEN FOR `$there`, mirroring
     * {@see CreateIdempotencyTest::test_a_token_does_not_reach_across_spaces()}
     * exactly. `uniq_task_labels_client_token` is ONE column, unique across
     * the WHOLE table, not `(space_id, client_token)` — so reusing the
     * identical string across a genuinely different (space, actor) pair is a
     * real collision at the database, not a case the scoped lookup can
     * rescue: its whole job is to refuse to answer OUTSIDE its scope, which
     * is exactly why it cannot rescue an insert that failed because of a row
     * outside that scope either. What this test actually proves is the
     * ordinary case: two different boards, two different tokens, two
     * different labels — scoping keeps them from ever being confused for one
     * another.
     */
    public function test_a_label_token_does_not_reach_across_spaces(): void
    {
        $here = $this->label($this->spaceId, 'Urgent', 'tok-1');
        $there = $this->label($this->otherSpaceId, 'Urgent', 'tok-2');

        $this->assertNotSame($here->id, $there->id);
        $this->assertSame(1, Label::where('space_id', $this->spaceId)->count());
        $this->assertSame(1, Label::where('space_id', $this->otherSpaceId)->count());
    }

    /**
     * ⚠️ AND TO THE ADMIN, for the same reason `tasks` and `task_sections`
     * both enforce it — with a different token again, for the reason argued
     * on the cross-space test just above.
     */
    public function test_a_label_token_does_not_reach_across_admins(): void
    {
        $this->spaces->addMember(Space::find($this->spaceId), $this->other, SpaceMember::ROLE_EDITOR, $this->editor);
        $this->access->flush();

        $mine = $this->label($this->spaceId, 'Urgent', 'tok-1');
        $theirs = $this->spaces->createLabel(Space::find($this->spaceId), 'Important', null, $this->other, 'tok-9');

        $this->assertNotSame($mine->id, $theirs->id);
        $this->assertSame(2, Label::where('space_id', $this->spaceId)->count());
    }

    /**
     * ⚠️ NULL IS A SCOPE TOO. An org-wide label (`space_id IS NULL`) and a
     * board's own label are different rows a token could name — the same
     * split `createLabel()`'s pre-existing duplicate-name check already
     * makes. Two different tokens here, for the same reason the cross-space
     * test above needs them: each lands in the scope it was minted for
     * rather than being merged into the other.
     */
    public function test_a_label_token_does_not_cross_the_org_wide_and_space_scoped_boundary(): void
    {
        $orgWide = $this->spaces->createLabel(null, 'Everywhere', null, $this->editor, 'tok-1');
        $scoped = $this->spaces->createLabel(Space::find($this->spaceId), 'Board only', null, $this->editor, 'tok-2');

        $this->assertNotSame($orgWide->id, $scoped->id);
        $this->assertNull($orgWide->space_id);
        $this->assertSame($this->spaceId, (int) $scoped->space_id);
    }

    /**
     * The retry itself works in the null scope exactly as it does in a
     * space's own: the same token sent twice for an org-wide label answers
     * with the org-wide label that already exists, rather than making a
     * second one — proving `labelForToken()`'s `whereNull('space_id')`
     * branch, which the boundary test above never exercises twice.
     */
    public function test_the_same_token_twice_makes_one_org_wide_label(): void
    {
        $first = $this->spaces->createLabel(null, 'Everywhere', null, $this->editor, 'tok-1');
        $second = $this->spaces->createLabel(null, 'Everywhere', null, $this->editor, 'tok-1');

        $this->assertSame($first->id, $second->id);
        $this->assertSame(1, Label::query()->whereNull('space_id')->count());
    }

    /**
     * ⚠️ EVEN AFTER THE LABEL IS DELETED — but the opposite conclusion to
     * sections'. `Label` has no `SoftDeletes`: `deleteLabel()` removes
     * the row outright, so there is no bin for a stale token to hide in and
     * a repeated token after a real delete legitimately makes a NEW row
     * rather than resurrecting the old one.
     */
    public function test_a_label_token_is_free_again_once_the_label_is_hard_deleted(): void
    {
        $first = $this->label($this->spaceId, 'Urgent', 'tok-1');
        $this->spaces->deleteLabel($first, $this->editor);

        $second = $this->label($this->spaceId, 'Urgent', 'tok-1');

        $this->assertNotSame($first->id, $second->id);
        $this->assertSame(1, Label::where('space_id', $this->spaceId)->count());
    }

    public function test_an_over_long_label_token_is_cut_to_the_column(): void
    {
        $long = str_repeat('a', 100);

        $first = $this->label($this->spaceId, 'Urgent', $long);
        $second = $this->label($this->spaceId, 'Urgent', $long);

        $this->assertSame($first->id, $second->id);
        $this->assertSame(64, strlen((string) Label::find($first->id)->client_token));
    }

    /**
     * Omitting the argument entirely — every caller before this phase,
     * including `TaskService::labelsFromNames()` and `SectionDuplicator`'s
     * seeding path — must behave exactly like sending an explicit null.
     */
    public function test_omitting_the_label_token_argument_behaves_like_no_token(): void
    {
        $this->spaces->createLabel(Space::find($this->spaceId), 'Urgent', null, $this->editor);

        $this->assertSame(1, Label::where('space_id', $this->spaceId)->count());
        $this->assertNull(Label::where('space_id', $this->spaceId)->value('client_token'));
    }

    // ------------------------------------------------------------- plumbing

    private function section(string $name, mixed $token): Section
    {
        return $this->spaces->createSection(Space::find($this->spaceId), $name, $this->editor, false, $token);
    }

    private function label(int $spaceId, string $name, mixed $token): Label
    {
        return $this->spaces->createLabel(Space::find($spaceId), $name, null, $this->editor, $token);
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }

    /**
     * @param string $name
     * @param string[] $permissions
     * @return int
     */
    private function admin(string $name, array $permissions): int
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

        // ⚠️ THE MEMBERSHIP IS UNCONDITIONAL, AND THIS LOOPED OVER THE OLD
        // MODULE PERMISSIONS TO WRITE IT. Every entry wrote the same row —
        // `insertOrIgnore`, so two grants meant one membership — and an EMPTY
        // list wrote none at all, which made "an admin with no permissions" a
        // person in no workspace by accident. There is no module gate here
        // (see Tests\Concerns\BuildsTaskSchema::admin(), which says so at
        // length); a fixture that wants somebody outside builds them
        // deliberately.
        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return $id;
    }
}
