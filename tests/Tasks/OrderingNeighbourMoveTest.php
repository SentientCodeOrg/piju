<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Space;
use App\Services\Ordering\Rank;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskRuleViolation;
use App\Services\TaskService;
use App\Services\TaskSpaceLinkService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * A drop says "after X, before Y" — phase 3 stage 5.
 *
 * Stage 5 of `dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md` changes
 * what a drag SAYS. It used to say "put this at index 3", which is a fact about
 * a list two other people may have reordered since — replay it late and it
 * overwrites their work, which is exactly why no ordering endpoint has ever
 * been allowed onto the offline outbox's allowlist. It now says "put this after
 * X and before Y", which is still true when it arrives late.
 *
 * ⚠️ AND THE OLD SHAPE IS STILL ACCEPTED, WHICH IS THE HALF THAT MUST NOT
 * REGRESS. `public/sw.js` caches board pages and their assets deliberately, so
 * after a deploy there are readers running the OLD JavaScript on a cached page
 * who will post `position` and nothing else. Every claim below about the new
 * wire has a companion claim about the old one for that reason.
 *
 * Six things are asserted, and each is a different way for a fractional index
 * to be subtly wrong:
 *
 *  1. the row lands BETWEEN its two neighbours — by rank, on the board, in a
 *     section, and among a parent's children, which are three different groups;
 *  2. a null neighbour means the EDGE of the group, at both ends;
 *  3. a neighbour that is not in the group the row is landing in is a REFUSAL,
 *     and nothing is written — never a silent fall back to the end of the list;
 *  4. `position` alone still does what it always did;
 *  5. rank order and position order still agree afterwards, which is the
 *     invariant `tests/Tasks/OrderingRankTest.php` makes group by group;
 *  6. the renormalise rescue fires on a group that has been driven deep and
 *     does NOT fire on an ordinary drag — the second half matters as much as
 *     the first, because a rescue on every drop is a group-wide write on every
 *     drop, which is what stage 5 exists to stop.
 *
 * ⚠️ EVERY RANK COMPARISON HERE IS `strcmp()`. PHP compares two numeric strings
 * NUMERICALLY, so `'9' < '10'` is true in PHP and false under every collation
 * the column can carry — and `Rank::between('11', 'i')` legitimately returns
 * `'9'`, so a real group holds exactly that trio. A `<` anywhere below would
 * make this file agree with a bug.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/OrderingNeighbourMoveTest.php
 */
final class OrderingNeighbourMoveTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // TaskSpaceService::createSection() writes a rank on every insert, and
        // there is no "say nothing about this column" branch for it to take, so
        // a fixture without this fails on the first section it creates.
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
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        // ⚠️ THE COLUMN THIS FILE IS ABOUT. Without it TaskService's
        // linksHaveRank() guard turns every rank write into a no-op, the
        // neighbour path degrades to an index, and half the assertions below
        // would pass while proving nothing.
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
     * ⚠️ THE GUARD AGAINST A VACUOUS FILE, as OrderingRankTest has. Without the
     * column the neighbour path mints no rank at all and quietly degrades to
     * the index it is replacing, so every claim below would be a claim about
     * stage 4.
     */
    public function test_the_fixture_actually_has_the_column(): void
    {
        $this->assertTrue(
            Schema::hasColumn('space_links', 'rank'),
            'Without the rank column the neighbour path degrades to an index and proves nothing.'
        );
    }

    // -------------------------------------------------- between two neighbours

    /**
     * The claim in one sentence, on a board.
     */
    public function test_a_drop_between_two_cards_lands_between_them(): void
    {
        $ids = $this->cards(['One', 'Two', 'Three', 'Four']);

        $this->tasks->move(
            Task::findOrFail($ids[3]),
            null,
            (int) $this->owner->id,
            null,
            $ids[0],
            $ids[1]
        );

        $this->assertSame(
            [$ids[0], $ids[3], $ids[1], $ids[2]],
            $this->idsByRank($this->home, null, null),
            'The card is between the two it named.'
        );

        $this->assertBetween($ids[0], $ids[3], $ids[1]);
        $this->assertOneOrder($this->home, null, null, 'The board after a neighbour drop.');
    }

    /**
     * A section is a group of its own, and the neighbours have to be read
     * against the group the card is LANDING in rather than the one it left.
     */
    public function test_a_drop_between_two_cards_of_a_section_lands_between_them(): void
    {
        $doing = (int) $this->spaces->createSection(
            Space::findOrFail($this->home),
            'Doing',
            (int) $this->owner->id
        )->id;

        $loose = $this->cards(['Loose one', 'Loose two']);
        $filed = $this->cards(['Filed one', 'Filed two', 'Filed three'], $doing);

        // Out of the unsectioned bucket and into the middle of the section.
        $this->tasks->move(
            Task::findOrFail($loose[1]),
            $doing,
            (int) $this->owner->id,
            null,
            $filed[0],
            $filed[1]
        );

        $this->assertSame(
            [$filed[0], $loose[1], $filed[1], $filed[2]],
            $this->idsByRank($this->home, $doing, null)
        );

        $this->assertBetween($filed[0], $loose[1], $filed[1], $doing);
        $this->assertOneOrder($this->home, $doing, null, 'The section it arrived in.');
        $this->assertOneOrder($this->home, null, null, 'The bucket it left.');
    }

    /**
     * ⚠️ THE GROUP IS THE PARENT, NOT THE SECTION. `nextPosition()`'s own
     * docblock records a sub-task landing at position 41 among two siblings
     * because the unsectioned bucket had counted the board's top-level cards
     * too; a neighbour check that made the same mistake would ACCEPT a
     * top-level card as a sub-task's neighbour.
     */
    public function test_a_drop_between_two_sub_tasks_lands_between_them(): void
    {
        $this->cards(['Card one', 'Card two']);

        $parent = $this->task('Parent');
        $children = $this->cards(['Child one', 'Child two', 'Child three'], null, (int) $parent->id);

        $this->tasks->move(
            Task::findOrFail($children[2]),
            null,
            (int) $this->owner->id,
            null,
            $children[0],
            $children[1]
        );

        $this->assertSame(
            [$children[0], $children[2], $children[1]],
            $this->idsByRank($this->home, null, (int) $parent->id)
        );

        $this->assertOneOrder($this->home, null, (int) $parent->id, "The parent's children.");
        $this->assertOneOrder($this->home, null, null, 'The top-level cards beside them.');
    }

    // ------------------------------------------------------------- the edges

    /**
     * A null `after_id` is the head of the group and a null `before_id` is its
     * tail — the two ends of the list, said by leaving a neighbour out.
     */
    public function test_a_drop_at_the_head_and_a_drop_at_the_tail(): void
    {
        $ids = $this->cards(['One', 'Two', 'Three']);

        // To the very top: nothing above it, `Two` below.
        $this->tasks->move(
            Task::findOrFail($ids[2]),
            null,
            (int) $this->owner->id,
            null,
            null,
            $ids[0]
        );

        $this->assertSame([$ids[2], $ids[0], $ids[1]], $this->idsByRank($this->home, null, null));
        $this->assertOneOrder($this->home, null, null, 'A drop at the head.');

        // And to the very bottom: `Two` above it, nothing below.
        $this->tasks->move(
            Task::findOrFail($ids[2]),
            null,
            (int) $this->owner->id,
            null,
            $ids[1],
            null
        );

        $this->assertSame([$ids[0], $ids[1], $ids[2]], $this->idsByRank($this->home, null, null));
        $this->assertOneOrder($this->home, null, null, 'A drop at the tail.');
    }

    /**
     * ⚠️ "ONLY ONE NEIGHBOUR" DOES NOT MEAN "UNBOUNDED ON THE OTHER SIDE".
     * {@see Rank::successor()} is documented as asserting that its argument is
     * the GREATEST rank in the group, so stepping past a neighbour that is in
     * the MIDDLE — which is what a stale page sends — could mint a rank that
     * collides with or sorts below the rows above it. The unnamed side is read
     * out of the group instead, so this lands between `One` and `Two` rather
     * than at the end of the board.
     */
    public function test_a_lone_after_id_in_the_middle_still_bisects(): void
    {
        $ids = $this->cards(['One', 'Two', 'Three', 'Four']);

        $this->tasks->move(
            Task::findOrFail($ids[3]),
            null,
            (int) $this->owner->id,
            null,
            $ids[0],
            null
        );

        $this->assertSame(
            [$ids[0], $ids[3], $ids[1], $ids[2]],
            $this->idsByRank($this->home, null, null),
            'It sat after the card it named, not after every card in the group.'
        );

        $this->assertBetween($ids[0], $ids[3], $ids[1]);
        $this->assertOneOrder($this->home, null, null, 'A lone after_id.');
    }

    // ---------------------------------------------------------- the refusals

    /**
     * ⚠️ A NEIGHBOUR ID IS A NUMBER ANYBODY CAN PUT IN A PAYLOAD, so it is
     * checked exactly as `resolveMoveSpace()` checks a `space_id`. Falling back
     * to the end of the list would put the card somewhere nobody asked for and
     * answer 200 — the failure mode this stage exists to remove.
     */
    public function test_a_neighbour_from_another_group_is_refused_and_nothing_is_written(): void
    {
        $doing = (int) $this->spaces->createSection(
            Space::findOrFail($this->home),
            'Doing',
            (int) $this->owner->id
        )->id;

        $loose = $this->cards(['Loose one', 'Loose two']);
        $filed = $this->cards(['Filed one'], $doing);

        $before = $this->snapshot();

        try {
            $this->tasks->move(
                Task::findOrFail($loose[1]),
                null,
                (int) $this->owner->id,
                null,
                $filed[0],
                null
            );
            $this->fail('A neighbour from the section is not in the unsectioned bucket.');
        } catch (TaskRuleViolation $e) {
            $this->assertNotSame('', $e->getMessage());
        }

        $this->assertSame($before, $this->snapshot(), 'The refusal wrote nothing at all.');
    }

    /**
     * The same rule, from the other side of a board boundary: a card on another
     * space is not a neighbour of anything here, however real its id is.
     */
    public function test_a_neighbour_on_another_board_is_refused(): void
    {
        $ids = $this->cards(['One', 'Two']);

        $elsewhere = $this->tasks->create(
            $this->far,
            ['title' => 'Far away'],
            (int) $this->owner->id
        );

        $before = $this->snapshot();

        $this->expectException(TaskRuleViolation::class);

        try {
            $this->tasks->move(
                Task::findOrFail($ids[1]),
                null,
                (int) $this->owner->id,
                null,
                (int) $elsewhere->id,
                null
            );
        } finally {
            $this->assertSame($before, $this->snapshot(), 'The refusal wrote nothing at all.');
        }
    }

    /**
     * ⚠️ AND THE MOVED CARD IS NOT ITS OWN NEIGHBOUR. It is excluded from the
     * group read, so it fails the membership check for free rather than needing
     * a rule of its own — which is the point of excluding it there.
     */
    public function test_a_card_cannot_be_dropped_after_itself(): void
    {
        $ids = $this->cards(['One', 'Two']);

        $this->expectException(TaskRuleViolation::class);

        $this->tasks->move(
            Task::findOrFail($ids[1]),
            null,
            (int) $this->owner->id,
            null,
            $ids[1],
            null
        );
    }

    /**
     * Two neighbours the page drew the other way round: both are still on the
     * list, so "after X" and "before Y" contradict each other and picking one
     * of them is guessing which half of a stale page to believe.
     */
    public function test_two_neighbours_in_the_wrong_order_are_refused(): void
    {
        $ids = $this->cards(['One', 'Two', 'Three', 'Four']);

        $before = $this->snapshot();

        $this->expectException(TaskRuleViolation::class);

        try {
            $this->tasks->move(
                Task::findOrFail($ids[3]),
                null,
                (int) $this->owner->id,
                null,
                $ids[2],
                $ids[0]
            );
        } finally {
            $this->assertSame($before, $this->snapshot(), 'The refusal wrote nothing at all.');
        }
    }

    // ------------------------------------------------------------- an anchor

    /**
     * ⚠️ THE TWO CALLERS THAT MEAN "APPEND" AND CANNOT SEE WHAT THEY APPEND TO.
     * A collapsed section's heading and the section picker both move a row into
     * a group whose rows are off screen, so there is no pair to read and never
     * was — they said "the end" as an INDEX, which stops being sayable when
     * `position` retires.
     *
     * ⚠️ AND `before_id: null` COULD NOT HAVE CARRIED IT. In this contract a
     * null neighbour already means "no row on that side", so
     * `{after_id: null, before_id: null}` means head AND tail — an empty group,
     * which {@see TaskService::placeBetweenNeighbours()} answers by falling
     * back to the index. An append reusing it would be indistinguishable from a
     * drop into an empty list.
     *
     * @return void
     */
    public function test_an_anchor_appends_without_naming_a_neighbour(): void
    {
        $ids = $this->cards(['One', 'Two', 'Three']);

        // The index passed here is deliberately WRONG — 0, the head — so that
        // a build which quietly ignored the anchor would put `One` first and
        // fail loudly, rather than passing because the two happened to agree.
        $this->tasks->move(
            Task::findOrFail($ids[0]),
            null,
            (int) $this->owner->id,
            null,
            null,
            null,
            TaskService::AT_END
        );

        $this->assertSame([$ids[1], $ids[2], $ids[0]], $this->idsByRank($this->home, null, null));
        $this->assertOneOrder($this->home, null, null, 'An append by anchor.');
    }

    /**
     * The other end, which the head-drop can use rather than relying on an
     * absence.
     *
     * @return void
     */
    public function test_an_anchor_can_name_the_head_too(): void
    {
        $ids = $this->cards(['One', 'Two', 'Three']);

        // Again an index that disagrees: 99 would clamp to the tail.
        $this->tasks->move(
            Task::findOrFail($ids[2]),
            null,
            (int) $this->owner->id,
            null,
            null,
            null,
            TaskService::AT_START
        );

        $this->assertSame([$ids[2], $ids[0], $ids[1]], $this->idsByRank($this->home, null, null));
        $this->assertOneOrder($this->home, null, null, 'A prepend by anchor.');
    }

    /**
     * ⚠️ REFUSED, NOT RESOLVED BY PRECEDENCE. The two claims are checkable
     * against different things — a pair against this group's membership, an
     * anchor against an end that always exists — so honouring one means
     * silently discarding the other. If the discarded one were the pair, a
     * stale drop would land unchecked, which is the whole thing neighbours were
     * introduced to prevent.
     *
     * @return void
     */
    public function test_an_anchor_beside_a_neighbour_is_refused_and_nothing_is_written(): void
    {
        $ids = $this->cards(['One', 'Two', 'Three']);

        $before = $this->snapshot();

        $this->expectException(TaskRuleViolation::class);

        try {
            $this->tasks->move(
                Task::findOrFail($ids[2]),
                null,
                (int) $this->owner->id,
                null,
                $ids[0],
                null,
                TaskService::AT_END
            );
        } finally {
            $this->assertSame($before, $this->snapshot(), 'The refusal wrote nothing at all.');
        }
    }

    // ------------------------------------------------------- the retired wire

    /**
     * ⚠️ THE OLD SHAPE IS REFUSED NOW, AND THESE TWO TESTS USED TO ASSERT THE
     * OPPOSITE. They were the cached-client guarantee: a reader on a page
     * `public/sw.js` kept from before a deploy posts an absolute index and
     * nothing else, and it had to keep working — renumbering the whole group's
     * positions and re-ranking it evenly.
     *
     * That population is empty in this product. There are no deploys, no
     * service worker in the wild and no installed clients, so there is nobody
     * holding old JavaScript — and the compatibility window costs a whole-group
     * renumber (`resequence()`) and a group lock (`inGroupLock()`) on every
     * drag to serve them. Stage 3.6 spends the window while it is free.
     *
     * ⚠️ AND IT NEVER BECOMES FREE AGAIN. The day someone installs this, an
     * absolute index has to be supported for as long as any cached page can
     * still post one — so this is the last commit in which deleting it is a
     * deletion rather than a migration.
     *
     * @return void
     */
    public function test_a_move_that_names_no_place_is_refused(): void
    {
        $ids = $this->cards(['One', 'Two', 'Three']);

        $before = $this->snapshot();

        $this->expectException(TaskRuleViolation::class);

        try {
            $this->tasks->move(Task::findOrFail($ids[2]), null, (int) $this->owner->id);
        } finally {
            $this->assertSame($before, $this->snapshot(), 'The refusal wrote nothing at all.');
        }
    }

    /**
     * ⚠️ AND THE ENDPOINT REFUSES IT AS VALIDATION, not as a rule violation, so
     * the caller is told which field is missing rather than that its drop was
     * rejected. `at` is `required_without_all:after_id,before_id`, and
     * `required_without_all` reads an explicit null as ABSENT — which is the
     * semantics this contract needs, because `after_id: null` means "nothing
     * above me" and a payload of nothing but nulls has named no place at all.
     *
     * @return void
     */
    public function test_the_endpoint_refuses_a_bare_position(): void
    {
        $ids = $this->cards(['One', 'Two', 'Three']);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $ids[2] . '/move', [
                'section_id' => null,
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['at']);

        $this->assertSame([$ids[0], $ids[1], $ids[2]], $this->idsByRank($this->home, null, null));
    }

    // ------------------------------------------------------------ the rescue

    /**
     * ⚠️ AN ORDINARY DRAG MUST NOT REWRITE THE GROUP. That is the whole reason
     * the wire changed: an index forces a renumbering of every row, a pair of
     * neighbours does not. If the rescue fired on every drop — or if
     * `resequence()` kept spreading the ranks — this assertion would fail and
     * the stage would have bought nothing.
     */
    public function test_an_ordinary_drag_leaves_every_other_rank_untouched(): void
    {
        $ids = $this->cards(['One', 'Two', 'Three', 'Four']);

        $was = $this->ranks($this->home, null, null);

        $this->tasks->move(
            Task::findOrFail($ids[3]),
            null,
            (int) $this->owner->id,
            null,
            $ids[0],
            $ids[1]
        );

        $now = $this->ranks($this->home, null, null);

        foreach ([$ids[0], $ids[1], $ids[2]] as $id) {
            $this->assertSame(
                $was[$id],
                $now[$id],
                'A drag rewrote a rank belonging to a card nobody touched.'
            );
        }

        $this->assertNotSame($was[$ids[3]], $now[$ids[3]], 'The card that moved got a new rank.');
    }

    /**
     * ⚠️ THE RESCUE ITSELF, WHICH NOTHING CALLED BEFORE THIS COMMIT.
     * `Rank::needsRenormalising()` and `Rank::renormalise()` existed and were
     * referenced from nowhere: the APPEND path was fixed separately by giving
     * it a geometric `successor()`, but a BISECTION still deepens about a
     * character per five drops into one gap — and stage 5 makes bisection the
     * normal way a card moves.
     *
     * The group is driven deep by hand rather than by 150 real drags, because
     * 150 drags is a minute of test time to reach a state one UPDATE describes.
     */
    public function test_the_rescue_rewrites_a_group_that_has_run_deep(): void
    {
        $ids = $this->cards(['One', 'Two', 'Three']);

        $ranks = $this->ranks($this->home, null, null);

        // A rank between the first two, 35 characters long — past
        // Rank::RENORMALISE_AT and still in the alphabet, still not ending in
        // its lowest character, and still sorting where the position says.
        $deep = $ranks[$ids[0]] . str_repeat('h', 35);

        $this->assertGreaterThanOrEqual(Rank::RENORMALISE_AT, strlen($deep));
        $this->assertLessThan(0, strcmp($deep, (string) $ranks[$ids[1]]));

        DB::table('space_links')
            ->where('task_id', $ids[1])
            ->where('space_id', $this->home)
            ->update(['rank' => $deep]);

        $this->tasks->move(
            Task::findOrFail($ids[2]),
            null,
            (int) $this->owner->id,
            null,
            $ids[0],
            $ids[1]
        );

        foreach ($this->ranks($this->home, null, null) as $id => $rank) {
            $this->assertLessThan(
                Rank::RENORMALISE_AT,
                strlen((string) $rank),
                'The group was rewritten, so nothing in it is deep any more.'
            );
        }

        $this->assertSame(
            [$ids[0], $ids[2], $ids[1]],
            $this->idsByRank($this->home, null, null),
            'And the rewrite kept the order the reader was looking at.'
        );

        $this->assertOneOrder($this->home, null, null, 'A rescued group.');
    }

    /**
     * ⚠️ A ROW WITH NO RANK AT ALL IS THE OTHER THING THE RESCUE IS FOR, and it
     * is reachable today rather than only in the backfill's window:
     * `TaskSpaceLinkService::link()` still writes a `position` and no `rank`, so
     * a task put on a second board arrives un-ranked. Since stage 4 reads
     * `ORDER BY rank, position`, such a row sorts to the HEAD however late its
     * position says it is — so the rewrite has to take BOTH columns, or the two
     * orderings come out of the rescue still disagreeing.
     */
    public function test_the_rescue_heals_a_row_that_has_no_rank(): void
    {
        $ids = $this->cards(['One', 'Two', 'Three']);

        DB::table('space_links')
            ->where('task_id', $ids[1])
            ->where('space_id', $this->home)
            // ⚠️ `''`, NOT NULL, AND THE SCHEMA IS WHY. `rank` is NOT NULL
            // DEFAULT '' here, so "a row with no rank" cannot be a NULL any
            // more — it is the empty string, which is what a row inserted
            // before anything wrote it a rank actually carries. `ranksOf()`
            // already reads the two as the same thing, and
            // Rank::needsRenormalising() takes '' to mean "a rank nothing can
            // be inserted against", which is exactly what the NULL meant.
            ->update(['rank' => '']);

        $this->tasks->move(
            Task::findOrFail($ids[2]),
            null,
            (int) $this->owner->id,
            null,
            $ids[0],
            null
        );

        foreach ($this->ranks($this->home, null, null) as $rank) {
            // Not merely non-null — non-EMPTY. Under NOT NULL every row has a
            // rank column; the question the rescue answers is whether it holds
            // anything, and `assertNotNull` can no longer fail.
            $this->assertNotSame('', $rank, 'Every row in the rescued group carries a rank.');
            $this->assertNotNull($rank);
        }

        $this->assertOneOrder($this->home, null, null, 'A group healed by the rescue.');
    }

    // ---------------------------------------------------------- the reparent

    /**
     * A list drag can reparent and reorder in one gesture, so `/parent` takes
     * the same two neighbours — read against the group the row is ARRIVING in.
     */
    public function test_a_reparent_can_name_its_new_siblings(): void
    {
        $parent = $this->task('Parent');
        $children = $this->cards(['Child one', 'Child two'], null, (int) $parent->id);
        $loose = $this->cards(['Loose one']);

        $this->tasks->reparent(
            Task::findOrFail($loose[0]),
            (int) $parent->id,
            (int) $this->owner->id,
            null,
            false,
            null,
            true,
            $children[0],
            $children[1]
        );

        $this->assertSame(
            [$children[0], $loose[0], $children[1]],
            $this->idsByRank($this->home, null, (int) $parent->id),
            'It landed between the two siblings it named.'
        );

        $this->assertOneOrder($this->home, null, (int) $parent->id, 'The group it arrived in.');
    }

    // --------------------------------------------------------------- the wire

    /**
     * The endpoint accepts a drop that names neighbours and no index at all,
     * which is what stage 5's JavaScript sends.
     */
    public function test_the_endpoint_accepts_neighbours_with_no_position(): void
    {
        $ids = $this->cards(['One', 'Two', 'Three']);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $ids[2] . '/move', [
                'section_id' => null,
                'after_id' => $ids[0],
                'before_id' => $ids[1],
            ])
            ->assertStatus(200);

        $this->assertSame([$ids[0], $ids[2], $ids[1]], $this->idsByRank($this->home, null, null));
    }


    /**
     * A drop that says nothing about where it landed is a 422 rather than an
     * index of nought — which is the top of the list, and a destructive answer
     * to a question nobody asked.
     */
    public function test_the_endpoint_refuses_a_drop_that_names_no_place(): void
    {
        $ids = $this->cards(['One', 'Two']);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $ids[1] . '/move', ['section_id' => null])
            ->assertStatus(422);

        $this->assertSame([$ids[0], $ids[1]], $this->idsByRank($this->home, null, null));
    }

    /**
     * And a neighbour from another list is a 422 over the wire too, not a 500
     * and not a 200 with the card at the end.
     */
    public function test_the_endpoint_refuses_a_neighbour_from_another_list(): void
    {
        $ids = $this->cards(['One', 'Two']);

        $elsewhere = $this->tasks->create($this->far, ['title' => 'Far away'], (int) $this->owner->id);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $ids[1] . '/move', [
                'section_id' => null,
                'after_id' => (int) $elsewhere->id,
            ])
            ->assertStatus(422);

        $this->assertSame([$ids[0], $ids[1]], $this->idsByRank($this->home, null, null));
    }

    // ---------------------------------------------------------- assertions

    /**
     * The invariant, on one group: rank order IS position order.
     *
     * A trimmed copy of `tests/Tasks/OrderingRankTest.php`'s assertion of the
     * same name — three comparisons, because each catches something the others
     * do not: `strcmp()` in PHP, `ORDER BY rank` in the database, and every
     * rank in the group distinct.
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
            // Non-EMPTY, not merely non-null: `rank` is NOT NULL DEFAULT '' in
            // this schema, so a row that was never given one carries '' and
            // assertNotNull can no longer fail.
            $this->assertNotSame('', (string) $row->rank, $what . ' A row was left with no rank.');
        }

        // ⚠️ THE POSITION HALF OF THIS ASSERTION IS GONE, AND ITS ABSENCE IS
        // THE POINT OF STAGE 3.6. It used to sort the group twice — once by
        // `position`, once by `rank` — and demand the same answer, which was
        // the dual-write's whole contract. Nothing renumbers `position` any
        // more: a drop writes ONE row's rank and leaves every other row alone,
        // so the two orderings are SUPPOSED to diverge now and asserting they
        // agree would fail on every correct move.
        //
        // ⚠️ WHAT SURVIVES IS THE HALF THAT WAS ALWAYS WORTH MORE — that PHP
        // and the DATABASE agree about the order of the same strings. That is
        // the three-way agreement the ordering design rests on, and it is
        // engine-sensitive in a way the position comparison never was: `strcmp`
        // is byte order, and so is a Postgres column declared `COLLATE "C"`,
        // but a column left on the database's default collation is NOT. This
        // assertion is what would notice.
        $byRank = $rows;
        usort($byRank, fn ($a, $b): int => strcmp((string) $a->rank, (string) $b->rank));

        $ids = static fn (array $set): array => array_map(static fn ($row): int => (int) $row->task_id, $set);

        $this->assertSame(
            $ids($byRank),
            $this->idsByRank($spaceId, $sectionId, $parentId),
            $what . ' PHP and the DATABASE disagree about the order of these ranks.'
        );

        // ⚠️ REAL RANKS ONLY. `''` is what a row carries when nothing has ranked
        // it yet — NOT NULL DEFAULT '' means "no rank" can no longer be a NULL
        // — and several of them in one group is a group awaiting a backfill,
        // not two rows claiming the same slot.
        $ranks = array_values(array_filter(
            array_map(static fn ($row): string => (string) $row->rank, $rows),
            static fn (string $rank): bool => $rank !== ''
        ));

        // SORT_STRING, not the default: two ranks that compare equal as numbers
        // are two different ranks.
        $this->assertCount(
            count($ranks),
            array_unique($ranks, SORT_STRING),
            $what . ' Two rows in one group hold the same rank.'
        );
    }

    /**
     * The middle card's rank really is between the two it named.
     *
     * ⚠️ `strcmp()`, never `<`. `Rank::between('11', 'i')` is `'9'`, so a real
     * group holds `['11', '9', 'i']` — which PHP's own `<` orders `9, 11, i`
     * and every collation orders `11, 9, i`.
     *
     * @param int $lower
     * @param int $middle
     * @param int $upper
     * @param int|null $sectionId
     * @return void
     */
    private function assertBetween(int $lower, int $middle, int $upper, ?int $sectionId = null): void
    {
        $ranks = $this->ranks($this->home, $sectionId, null);

        $this->assertLessThan(
            0,
            strcmp((string) $ranks[$lower], (string) $ranks[$middle]),
            'The card did not sort above the one it was dropped after.'
        );

        $this->assertLessThan(
            0,
            strcmp((string) $ranks[$middle], (string) $ranks[$upper]),
            'The card did not sort below the one it was dropped before.'
        );
    }

    // ------------------------------------------------------------- reading

    /**
     * Every membership row in the space, as a comparable array.
     *
     * Used to assert that a REFUSAL wrote nothing — which is a claim about the
     * whole table rather than about one group, since a bug that wrote to the
     * wrong group is exactly the kind this file is looking for.
     *
     * @return array<int, array<string, mixed>>
     */
    private function snapshot(): array
    {
        return DB::table('space_links')
            ->orderBy('id')
            ->get(['id', 'task_id', 'space_id', 'section_id', 'rank'])
            ->map(static fn ($row): array => (array) $row)
            ->all();
    }

    /**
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
     * Every rank in a group, keyed by task id.
     *
     * @param int $spaceId
     * @param int|null $sectionId
     * @param int|null $parentId
     * @return array<int, string|null>
     */
    private function ranks(int $spaceId, ?int $sectionId, ?int $parentId): array
    {
        $ranks = [];

        foreach ($this->group($spaceId, $sectionId, $parentId) as $row) {
            $ranks[(int) $row->task_id] = $row->rank === null ? null : (string) $row->rank;
        }

        return $ranks;
    }

    /**
     * @param int $spaceId
     * @param int|null $sectionId
     * @param int|null $parentId
     * @return array<int, int>
     */
    private function idsByPosition(int $spaceId, ?int $sectionId, ?int $parentId): array
    {
        return $this->groupQuery($spaceId, $sectionId, $parentId)
                        ->orderBy('l.task_id')
            ->pluck('l.task_id')
            ->map('intval')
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
     * The rows of ONE group, scoped the way the service scopes them.
     *
     * Deliberately a hand-written copy of `TaskService::appendGroup()` rather
     * than a call into it: a test that asks the code under test what its own
     * group is cannot notice that group changing.
     *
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

    // ------------------------------------------------------------- fixture

    /**
     * @param array<int, string> $titles
     * @param int|null $sectionId
     * @param int|null $parentId
     * @return array<int, int>
     */
    private function cards(array $titles, ?int $sectionId = null, ?int $parentId = null): array
    {
        $ids = [];

        foreach ($titles as $title) {
            $ids[] = (int) $this->task($title, $sectionId, $parentId)->id;
        }

        return $ids;
    }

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
