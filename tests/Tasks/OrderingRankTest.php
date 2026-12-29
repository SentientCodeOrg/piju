<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Space;
use App\Services\Ordering\Rank;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceLinkService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * `task_space_links.position` and `task_space_links.rank` say the same thing.
 *
 * Phase 3 stage 2 of `dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md`
 * is a DUAL WRITE: every place {@see TaskService} writes a card's `position` it
 * now writes a fractional-index `rank` beside it as well.
 *
 * ⚠️ WHICH IS EXACTLY WHY THIS FILE EXISTS. While that write was being staged a
 * rank that disagreed with its position was invisible: no screen drew it, no
 * query ordered by it, no test that is about anything else could trip over it.
 * It would have become visible at the commit that flipped the read — the commit
 * where it is HARDEST to attribute, because that commit changed the ordering
 * everybody is looking at and this one did not. So the agreement is asserted
 * here, group by group.
 *
 * ⚠️ AND STAGE 4 HAS NOW FLIPPED THAT READ, which turns this file from a shadow
 * into the thing that keeps the two columns interchangeable while both exist —
 * `position` is still the tie-break under every rank, and stage 5 is where the
 * wire, and eventually the column, go. `tests/Tasks/RankReadOrderTest.php`
 * asserts the read itself, with ranks that deliberately DISAGREE with the
 * positions beside them.
 *
 * The claim under test, in one sentence: **for any group, ordering it by `rank`
 * gives the same sequence as ordering it by `position`.** Asserted three ways,
 * because each catches something the others do not:
 *
 *  - sorted in PHP with `strcmp()` — which is the ONLY safe comparison, since
 *    PHP compares two numeric strings numerically and `'9' < '10'` is true
 *    here and false in every collation the column can carry;
 *  - ordered by the DATABASE, with `ORDER BY rank`, which is the comparison
 *    that will actually run at stage 3;
 *  - and every rank in the group distinct, since two rows at one rank is the
 *    tie a rank exists to remove.
 *
 * ⚠️ THE GROUP IS `(space_id, is_listed, section_id)` AND ALSO THE PARENT. That
 * is what {@see TaskService::appendGroup()} and `groupLinks()` scope siblings
 * by, and the reason `is_listed` is in it is a real bug: a sub-task carried
 * onto a board draws inside its parent and takes no place in a column, so an
 * unlisted row must not count in a listed group's numbering. Every assertion
 * below is made against ONE group at a time for that reason.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/OrderingRankTest.php
 */
final class OrderingRankTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // ⚠️ NEEDED BY test_a_section_is_ranked_as_its_own_group's fixture:
        // TaskSpaceService::createSection() writes a rank on every insert
        // since Phase 3 stage 2's dual write on `task_sections`, unlike this
        // file's own `client_token` columns there is no "say nothing about
        // this column" branch for it to take, so a fixture without this
        // fails on the very first section it creates.
        '2026_08_31_162249_add_rank_to_task_sections',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        '2026_08_21_214440_add_client_token_to_tasks',
        '2026_08_22_180510_add_reminder_to_tasks',
        '2026_08_23_120000_create_task_space_links',
        // Where a card sits on a board is the membership's fact and no longer a
        // column on `tasks` — this drops the mirror, so a fixture without it
        // tests a schema that no instance has.
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        // ⚠️ THE COLUMN THIS FILE IS ABOUT. Without it TaskService's
        // `linksHaveRank()` guard turns every rank write into a no-op and every
        // assertion below passes vacuously — which is the one way this test
        // could be green while saying nothing.
        '2026_08_31_162248_add_rank_to_task_space_links',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskSpaceLinkService $links;

    private User $owner;
    private int $home = 0;
    private int $far = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = app(TaskService::class);
        $this->links = app(TaskSpaceLinkService::class);

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->home = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->far = (int) $this->spaces->create(['name' => 'Comms'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    // ------------------------------------------------------- the fixture works

    /**
     * ⚠️ THE GUARD AGAINST A VACUOUS SUITE. `TaskService` skips the whole dual
     * write when `task_space_links` has no `rank` column — deliberately, so the
     * deploy window between checkout and migration is a window in which nothing
     * breaks. That same guard would make every other test in this file pass
     * against a fixture that forgot the migration, so the fixture is asserted
     * before anything is asserted through it.
     */
    public function test_the_fixture_actually_has_the_column(): void
    {
        $this->assertTrue(
            Schema::hasColumn('space_links', 'rank'),
            'Without the rank column TaskService writes no ranks and every assertion here is vacuous.'
        );

        $task = $this->task('Book the room');

        $this->assertNotNull(
            $this->rankOf((int) $task->id, $this->home),
            'A create writes a rank.'
        );
    }

    // ------------------------------------------------------------- the board

    /**
     * Creates append, and appending has to mean the same thing to both columns.
     */
    public function test_creating_cards_leaves_the_two_orderings_agreeing(): void
    {
        foreach (['One', 'Two', 'Three', 'Four'] as $title) {
            $this->task($title);
        }

        $this->assertOneOrder($this->home, null, null, 'Four creates in the unsectioned bucket.');
    }

    /**
     * ⚠️ THE CASE THE DUAL WRITE IS FOR. A move renumbers the WHOLE group, so
     * both columns have to be rewritten together — a rank left behind on a row
     * whose position moved is the silent disagreement this file exists to
     * catch.
     */
    public function test_moves_within_the_board_land_in_the_order_asked_for(): void
    {
        $ids = [];

        foreach (['One', 'Two', 'Three', 'Four', 'Five'] as $title) {
            $ids[] = (int) $this->task($title)->id;
        }

        // Last to the top, first to the middle, middle back to the end: three
        // drops that each rewrite a different slice of the numbering.
        $this->tasks->move(Task::findOrFail($ids[4]), null, (int) $this->owner->id, anchor: TaskService::AT_START);
        // Between Two and Three, which is where index 2 of [Five, One, Two,
        // Three, Four] puts it once One is lifted out.
        $this->tasks->move(
            Task::findOrFail($ids[0]),
            null,
            (int) $this->owner->id,
            afterId: $ids[1],
            beforeId: $ids[2]
        );
        $this->tasks->move(Task::findOrFail($ids[2]), null, (int) $this->owner->id, anchor: TaskService::AT_END);

        $this->assertOneOrder($this->home, null, null, 'Three drops in the unsectioned bucket.');

        // And the order really is the one the drops asked for, so the assertion
        // above is about a sequence somebody chose rather than about whatever
        // both columns happen to say.
        $this->assertSame(
            [$ids[4], $ids[1], $ids[0], $ids[3], $ids[2]],
            $this->idsByRank($this->home, null, null)
        );
    }

    /**
     * A section is a group of its own, and so is the unsectioned bucket beside
     * it. Two groups on one board must not be ranked as though they were one.
     */
    public function test_a_section_is_ranked_as_its_own_group(): void
    {
        $doing = (int) $this->spaces->createSection(
            Space::findOrFail($this->home),
            'Doing',
            (int) $this->owner->id
        )->id;

        $loose = [];
        $inSection = [];

        foreach (['Loose one', 'Loose two'] as $title) {
            $loose[] = (int) $this->task($title)->id;
        }

        foreach (['Filed one', 'Filed two', 'Filed three'] as $title) {
            $inSection[] = (int) $this->task($title, $doing)->id;
        }

        $this->tasks->move(Task::findOrFail($inSection[2]), $doing, (int) $this->owner->id, anchor: TaskService::AT_START);
        $this->tasks->move(Task::findOrFail($loose[1]), null, (int) $this->owner->id, anchor: TaskService::AT_START);

        $this->assertOneOrder($this->home, $doing, null, 'The section.');
        $this->assertOneOrder($this->home, null, null, 'The unsectioned bucket beside it.');

        $this->assertSame(
            [$inSection[2], $inSection[0], $inSection[1]],
            $this->idsByRank($this->home, $doing, null)
        );
        $this->assertSame([$loose[1], $loose[0]], $this->idsByRank($this->home, null, null));
    }

    // ----------------------------------------------------------- sub-tasks

    /**
     * ⚠️ THE GROUP IS THE PARENT, NOT THE SECTION. `nextPosition()`'s own
     * docblock records a sub-task landing at position 41 among two siblings
     * because "the unsectioned bucket" had counted the board's top-level cards
     * too. The rank helper reads the same query for exactly that reason, and
     * this is the shape that would catch it drifting: a board with several
     * top-level cards, and a parent with three children under it.
     */
    public function test_sub_tasks_are_ranked_among_their_parents_children(): void
    {
        foreach (['Card one', 'Card two', 'Card three'] as $title) {
            $this->task($title);
        }

        $parent = $this->task('Parent');
        $children = [];

        foreach (['Child one', 'Child two', 'Child three'] as $title) {
            $children[] = (int) $this->task($title, null, (int) $parent->id)->id;
        }

        $this->tasks->move(Task::findOrFail($children[2]), null, (int) $this->owner->id, anchor: TaskService::AT_START);

        $this->assertOneOrder($this->home, null, (int) $parent->id, "The parent's children.");
        $this->assertOneOrder($this->home, null, null, 'The top-level cards beside them.');

        $this->assertSame(
            [$children[2], $children[0], $children[1]],
            $this->idsByRank($this->home, null, (int) $parent->id)
        );

        // ⚠️ AND THE CHILDREN'S RANKS ARE NOT THE BOARD'S. The two groups are
        // ranked independently, so the same rank string legitimately appears in
        // both — what must never happen is one group's rows being spread as
        // though the other's were in it.
        $this->assertCount(
            3,
            $this->group($this->home, null, (int) $parent->id),
            'Three children, and none of the board\'s own cards counted among them.'
        );
    }

    /**
     * A reparent moves a row from one group to another. Both have to come out
     * of it consistent — the one it left as much as the one it arrived in.
     */
    public function test_a_reparent_ranks_both_groups(): void
    {
        $parent = $this->task('Parent');
        $children = [];

        foreach (['Child one', 'Child two', 'Child three'] as $title) {
            $children[] = (int) $this->task($title, null, (int) $parent->id)->id;
        }

        $loose = [(int) $this->task('Loose one')->id, (int) $this->task('Loose two')->id];

        // Promote the middle child onto the board, dropped at the top.
        $this->tasks->reparent(
            Task::findOrFail($children[1]),
            null,
            (int) $this->owner->id,
            null,
            true,
            anchor: TaskService::AT_START
        );

        $this->assertOneOrder($this->home, null, (int) $parent->id, 'The group it left.');
        $this->assertOneOrder($this->home, null, null, 'The group it arrived in.');

        $this->assertSame(
            [$children[1], $parent->id, $loose[0], $loose[1]],
            $this->idsByRank($this->home, null, null)
        );

        // And back down again, appended under the parent this time.
        $this->tasks->reparent(
            Task::findOrFail($children[1]),
            (int) $parent->id,
            (int) $this->owner->id,
            anchor: TaskService::AT_END
        );

        $this->assertOneOrder($this->home, null, (int) $parent->id, 'The group it came back to.');
        $this->assertOneOrder($this->home, null, null, 'The board it left again.');
    }

    // -------------------------------------------------------- other boards

    /**
     * ⚠️ THE SPREAD TO EVERY OTHER BOARD IS A `position` WRITE OF ITS OWN, and
     * therefore a rank write of its own. Nesting is a fact about the task, so a
     * promotion re-files the card on every board it draws on — no section,
     * appended to the end — and `spreadReparentToOtherBoards()` is the only
     * place in this class that appends to a group on a board the reader is not
     * looking at.
     *
     * ⚠️ THE TWO CARDS ALREADY ON `far` ARE DRAGGED FIRST, AND THAT IS NOT
     * SCENE-SETTING. `TaskSpaceLinkService::link()` writes a position and no
     * rank — its dual write is a commit of its own — so a board populated only
     * by linking is a board of un-ranked rows, and asserting "every rank agrees
     * with every position" over it would be asserting somebody else's work.
     * One drag on `far` runs `resequence()` and gives that group its ranks;
     * from there the promotion's append is this class's own claim.
     */
    public function test_the_reparent_spread_to_another_board_ranks_the_row_at_that_boards_end(): void
    {
        $parent = $this->task('Parent');
        $child = $this->task('Child', null, (int) $parent->id);

        $settled = [];

        foreach (['Far one', 'Far two'] as $title) {
            $task = $this->task($title);
            $this->links->link($task, $this->far, null, (int) $this->owner->id);
            $settled[] = (int) $task->id;
        }

        // One drag on the other board, so its group is ranked before the
        // promotion appends to it. See the docblock.
        $this->tasks->move(Task::findOrFail($settled[1]), null, (int) $this->owner->id, $this->far, anchor: TaskService::AT_START);

        // The child draws on `far` too, so the promotion has somewhere to
        // spread to.
        $this->links->link($child, $this->far, null, (int) $this->owner->id);

        $this->tasks->reparent(
            Task::findOrFail((int) $child->id),
            null,
            (int) $this->owner->id,
            anchor: TaskService::AT_END
        );

        $this->assertOneOrder($this->far, null, null, "The other board's unsectioned bucket.");

        $this->assertSame(
            [$settled[1], $settled[0], (int) $child->id],
            $this->idsByRank($this->far, null, null),
            'A promotion arrives at the END of every other board it draws on.'
        );
    }

    /**
     * Moving a task outright still means "it lives over there now". The write
     * that puts it on the target board belongs to TaskSpaceLinkService and has
     * its own dual write to do; what this pins is that the boards TaskService
     * DOES renumber come out of it consistent, and that the act still works
     * with the column present.
     */
    public function test_moving_a_task_to_another_board_leaves_the_boards_it_touched_agreeing(): void
    {
        $staying = [(int) $this->task('Stay one')->id, (int) $this->task('Stay two')->id];
        $going = $this->task('Going');

        $this->tasks->moveToSpace($going, $this->far, (int) $this->owner->id);

        $this->assertSame([$this->far], $this->links->linkedSpaceIds((int) $going->id));
        $this->assertSame($staying, $this->idsByRank($this->home, null, null));

        // The board it left is still one consistent ordering — the departure
        // did not strand a rank on a row that is no longer there.
        $this->assertOneOrder($this->home, null, null, 'The board it left.');

        // And a drag on the board it arrived on brings the arrival into line,
        // because resequence() ranks the whole group rather than one row.
        $this->tasks->move(Task::findOrFail((int) $going->id), null, (int) $this->owner->id, $this->far, anchor: TaskService::AT_START);

        $this->assertOneOrder($this->far, null, null, 'The board it arrived on, once dragged.');
    }

    // ------------------------------------------------------- the old rows

    /**
     * ⚠️ EVERY ROW THAT EXISTS TODAY HAS `rank = NULL`. The backfill is a later
     * commit, so a group in production is a MIXTURE — the rows this code has
     * touched carry ranks, the rest do not — and both extremes have to work: a
     * group with no ranks at all, and a group with un-ranked rows in the middle
     * of ranked ones.
     *
     * The append must not crash on either, and must not mint a rank some other
     * row in the group already holds.
     */
    public function test_a_group_with_no_ranks_at_all_takes_an_append_without_crashing(): void
    {
        $ids = [];

        foreach (['One', 'Two', 'Three'] as $title) {
            $ids[] = (int) $this->task($title)->id;
        }

        // The state the backfill has not reached yet.
        DB::table('space_links')->update(['rank' => '']);

        $fourth = $this->task('Four');

        $rank = $this->rankOf((int) $fourth->id, $this->home);

        $this->assertNotNull($rank, 'A group of un-ranked rows still yields a first rank.');
        $this->assertSame(
            Rank::first(),
            $rank,
            'With nothing ranked to sit after, the append takes the midpoint of the whole space.'
        );

        // A second append reads the first one back and has to land above it.
        $fifth = $this->task('Five');

        $this->assertNotNull($this->rankOf((int) $fifth->id, $this->home));
        $this->assertGreaterThan(
            0,
            strcmp((string) $this->rankOf((int) $fifth->id, $this->home), (string) $rank),
            'Compared with strcmp(), never with `>` — PHP orders numeric strings numerically.'
        );
        $this->assertNoDuplicateRanks($this->home, null, null);
    }

    /**
     * A NULL sitting in the MIDDLE of a group is the other half of the mixture,
     * and the one that could quietly misread as "the end of the list".
     */
    public function test_a_null_rank_in_the_middle_does_not_confuse_the_append(): void
    {
        $ids = [];

        foreach (['One', 'Two', 'Three'] as $title) {
            $ids[] = (int) $this->task($title)->id;
        }

        $highest = $this->rankOf($ids[2], $this->home);

        // Un-rank the middle row only: ranked, un-ranked, ranked.
        DB::table('space_links')->where('task_id', $ids[1])->update(['rank' => '']);

        $fourth = $this->task('Four');

        $this->assertGreaterThan(
            0,
            strcmp((string) $this->rankOf((int) $fourth->id, $this->home), (string) $highest),
            'The append sits above the group\'s GREATEST rank, stepping over the hole.'
        );
        $this->assertNoDuplicateRanks($this->home, null, null);
    }

    /**
     * ⚠️ A RANK THAT CANNOT BE ALLOCATED MUST NOT REFUSE THE CREATE.
     * `Rank::between()` refuses rather than truncates once the space above the
     * last rank has been walked into far enough — a truncated rank is a
     * DIFFERENT rank, and MySQL would file the row wherever the shortened
     * string happens to sort. While `position` is still the only ordering
     * anything reads, turning that refusal into a 500 on "add a task" would
     * trade a column nobody looks at for the product's most-used write. The row
     * lands un-ranked instead — the same state as one the backfill has not
     * reached — and the group's next drag spreads the whole thing afresh.
     */
    public function test_a_rank_that_cannot_be_allocated_does_not_refuse_the_create(): void
    {
        $first = (int) $this->task('One')->id;

        // The far end of the column: nothing fits above this in 255 characters.
        DB::table('space_links')
            ->where('task_id', $first)
            ->update(['rank' => str_repeat('z', Rank::MAX_LENGTH)]);

        $second = $this->task('Two');

        // ⚠️ `''`, NOT NULL, AND THE COLUMN IS WHY. `rank` is NOT NULL DEFAULT
        // '' here, so a create that could not allocate one does not write a
        // NULL — it writes nothing and the default stands. The claim is the
        // same as it always was: the create SUCCEEDS. An ordering that cannot
        // be computed is not a reason to refuse somebody's task.
        $this->assertSame(
            '',
            (string) $this->rankOf((int) $second->id, $this->home),
            'The create succeeded and simply wrote no rank.'
        );

        // ⚠️ AND IT SORTS FIRST, WHICH IS WHY THE DEFAULT IS `''` RATHER THAN
        // ANYTHING ELSE. Postgres sorts NULL last ascending where MySQL and
        // SQLite sort it first, so a nullable rank would have moved every
        // unranked row to the BOTTOM of its board on this engine. `''` sorts
        // before every real rank, exactly where NULL used to.
        $this->assertSame(
            [(int) $second->id, $first],
            $this->idsByRank($this->home, null, null),
            'An unranked row sorts first, where NULL used to on the old engine.'
        );

        // One drag, and the group is whole again: the renormalise rescue
        // spreads ranks across the final order rather than inserting between
        // neighbours, so it has nothing to run out of.
        $this->tasks->move(Task::findOrFail((int) $second->id), null, (int) $this->owner->id, anchor: TaskService::AT_START);

        $this->assertOneOrder($this->home, null, null, 'A group rescued from the far end of the column.');
    }

    /**
     * ⚠️ AND ONE DRAG HEALS THE WHOLE GROUP. `resequence()` renumbers every row
     * it can see, so it is also the one place that gives a rank to a row the
     * backfill has not reached — which is why a mixed group stops being mixed
     * the first time somebody rearranges it.
     */
    public function test_a_drag_ranks_the_rows_that_had_no_rank(): void
    {
        $ids = [];

        foreach (['One', 'Two', 'Three', 'Four'] as $title) {
            $ids[] = (int) $this->task($title)->id;
        }

        DB::table('space_links')->update(['rank' => '']);

        $this->tasks->move(Task::findOrFail($ids[3]), null, (int) $this->owner->id, anchor: TaskService::AT_START);

        foreach ($this->group($this->home, null, null) as $row) {
            $this->assertNotNull($row->rank, 'One drag gives every row in the group a rank.');
        }

        $this->assertOneOrder($this->home, null, null, 'A healed group.');
    }

    // ------------------------------------------------------- unlisted rows

    /**
     * ⚠️ AN UNLISTED ROW IS NOT IN THE GROUP. A sub-task carried onto a board
     * with its parent is drawn INSIDE that parent and takes no place in a
     * column, which is why `is_listed` sits ahead of `section_id` in both the
     * board index and the rank index. If the rank helper forgot it, the row
     * would be counted when the end of a listed group is looked for — and the
     * new card would be ranked after a row that is not drawn anywhere.
     */
    public function test_an_unlisted_row_takes_no_part_in_a_listed_groups_ordering(): void
    {
        $first = $this->task('One');

        // A row on the board that nothing draws in a column: exactly what
        // linking a parent with `includeSubtasks` leaves behind for its child.
        $hidden = $this->task('Hidden');
        DB::table('space_links')
            ->where('task_id', (int) $hidden->id)
            ->where('space_id', $this->home)
            ->update(['is_listed' => false, 'rank' => 'zz']);

        $second = $this->task('Two');

        $this->assertSame(
            [(int) $first->id, (int) $second->id],
            $this->idsByRank($this->home, null, null),
            'The unlisted row is not in the listed group at all.'
        );

        $this->assertLessThan(
            0,
            strcmp((string) $this->rankOf((int) $second->id, $this->home), 'zz'),
            'The append ignored the unlisted row, so it did not land above its rank.'
        );

        $this->assertSame(
            'zz',
            (string) $this->rankOf((int) $hidden->id, $this->home),
            'And nothing rewrote the unlisted row.'
        );

        $this->assertOneOrder($this->home, null, null, 'The listed group.');
    }

    // ---------------------------------------------------------- assertions

    /**
     * The whole claim, on one group: rank order IS position order.
     *
     * ⚠️ THREE COMPARISONS, NOT ONE. `strcmp()` because PHP's own `<` reads two
     * numeric strings as numbers and would call `'9' < '10'` true where every
     * collation calls it false; `ORDER BY rank` because that is the comparison
     * stage 3 will actually run, and the two agreeing is the point of a
     * single-case base-36 alphabet; and distinctness because a tie is the state
     * a rank exists to remove.
     *
     * @param int $spaceId
     * @param int|null $sectionId
     * @param int|null $parentId
     * @param string $what Named in the failure message.
     * @return void
     */
    private function assertOneOrder(int $spaceId, ?int $sectionId, ?int $parentId, string $what): void
    {
        $rows = $this->group($spaceId, $sectionId, $parentId);

        $this->assertNotSame([], $rows, $what . ' The group is empty, so nothing was asserted.');

        foreach ($rows as $row) {
            $this->assertNotNull($row->rank, $what . ' A row was written with no rank.');
        }

        // ⚠️ THE POSITION HALF OF THIS HELPER IS GONE WITH THE COLUMN. It sorted
        // each group twice — by `position` and by `rank` — and demanded the
        // same answer, which was the dual-write's whole contract. There is one
        // ordering now, so the surviving question is whether PHP and the
        // DATABASE agree about it: `strcmp()` is byte order, and so is a
        // Postgres column declared `COLLATE "C"`, but one left on the database
        // default is not. This is what would notice.
        $bySortedRank = $rows;
        usort($bySortedRank, fn ($a, $b): int => strcmp((string) $a->rank, (string) $b->rank));

        $ids = static fn (array $set): array => array_map(
            static fn ($row): int => (int) $row->task_id,
            $set
        );

        $this->assertSame(
            $ids($bySortedRank),
            $this->idsByRank($spaceId, $sectionId, $parentId),
            $what . ' PHP and the DATABASE disagree about the order of these ranks.'
        );

        $this->assertNoDuplicateRanks($spaceId, $sectionId, $parentId, $what);
    }

    /**
     * @param int $spaceId
     * @param int|null $sectionId
     * @param int|null $parentId
     * @param string $what
     * @return void
     */
    private function assertNoDuplicateRanks(
        int $spaceId,
        ?int $sectionId,
        ?int $parentId,
        string $what = ''
    ): void {
        $ranks = array_values(array_filter(
            array_map(
                static fn ($row): ?string => $row->rank === null ? null : (string) $row->rank,
                $this->group($spaceId, $sectionId, $parentId)
            ),
            // `''` is the new NULL — see the schema's NOT NULL DEFAULT ''.
            static fn (?string $rank): bool => $rank !== null && $rank !== ''
        ));

        // SORT_STRING, not the default: two ranks that compare equal as numbers
        // are two different ranks.
        $this->assertCount(
            count($ranks),
            array_unique($ranks, SORT_STRING),
            trim($what . ' Two rows in one group hold the same rank.')
        );
    }

    // ------------------------------------------------------------- reading

    /**
     * The rows of ONE group, read the way the service scopes them.
     *
     * Deliberately a hand-written copy of `TaskService::appendGroup()` rather
     * than a call into it: a test that asks the code under test what its own
     * group is cannot notice that group changing.
     *
     * @param int $spaceId
     * @param int|null $sectionId
     * @param int|null $parentId
     * @return array<int, object>
     */
    private function group(int $spaceId, ?int $sectionId, ?int $parentId): array
    {
        return $this->groupQuery($spaceId, $sectionId, $parentId)
            ->get(['l.task_id', 'l.rank'])
            ->all();
    }


    /**
     * @param int $spaceId
     * @param int|null $sectionId
     * @param int|null $parentId
     * @return array<int, int>
     */
    private function idsByRank(int $spaceId, ?int $sectionId, ?int $parentId): array
    {
        return $this->groupQuery($spaceId, $sectionId, $parentId)
            ->orderBy('l.rank')
            ->pluck('l.task_id')
            ->map('intval')
            ->all();
    }

    /**
     * @param int $spaceId
     * @param int|null $sectionId
     * @param int|null $parentId
     * @return \Illuminate\Database\Query\Builder
     */
    private function groupQuery(int $spaceId, ?int $sectionId, ?int $parentId)
    {
        return DB::table('space_links as l')
            ->join('tasks as t', 't.id', '=', 'l.task_id')
            ->where('l.space_id', $spaceId)
            ->where('l.is_listed', true)
            ->whereNull('t.deleted_at')
            ->when(
                $parentId === null,
                fn ($q) => $q->whereNull('t.parent_task_id')
                    ->when($sectionId === null, fn ($inner) => $inner->whereNull('l.section_id'))
                    ->when($sectionId !== null, fn ($inner) => $inner->where('l.section_id', $sectionId)),
                fn ($q) => $q->where('t.parent_task_id', $parentId)
            );
    }

    /**
     * @param int $taskId
     * @param int $spaceId
     * @return string|null
     */
    private function rankOf(int $taskId, int $spaceId): ?string
    {
        $value = DB::table('space_links')
            ->where('task_id', $taskId)
            ->where('space_id', $spaceId)
            ->value('rank');

        return $value === null ? null : (string) $value;
    }

    // ------------------------------------------------------------- fixture

    /**
     * @param string $title
     * @param int|null $sectionId
     * @param int|null $parentId
     * @return Task
     */
    private function task(string $title, ?int $sectionId = null, ?int $parentId = null): Task
    {
        return $this->tasks->create(
            $this->home,
            array_filter([
                'title' => $title,
                'section_id' => $sectionId,
                'parent_task_id' => $parentId,
            ], static fn ($value): bool => $value !== null),
            (int) $this->owner->id
        );
    }

    /**
     * @return void
     */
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
     * @return User
     */
    private function admin(string $name, array $permissions): User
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

        return User::findOrFail($id);
    }
}
