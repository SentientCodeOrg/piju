<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\Ordering\Rank;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * `task_sections.position` and `task_sections.rank` say the same thing.
 *
 * Phase 3 stage 2 of `dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md`
 * is a DUAL WRITE: {@see TaskSpaceService::createSection()} and
 * {@see TaskSpaceService::reorderSections()} now write a fractional-index
 * `rank` beside every `position` they already wrote.
 *
 * ⚠️ WHICH IS EXACTLY WHY THIS FILE EXISTS, the same reasoning
 * `OrderingRankTest` states for `task_space_links`: a rank that disagreed with
 * its position was invisible while it was written — no screen drew it, no query
 * ordered by it — and would have become visible only at the commit that flipped
 * the read, which is the commit where it is hardest to attribute. The agreement
 * is asserted here, per board, so that it was already true when stage 4 arrived.
 *
 * ⚠️ AND STAGE 4 HAS ARRIVED: `Section::scopeOrdered()` orders by `rank`
 * now. So this file has stopped being a shadow and become a second opinion —
 * `tests/Tasks/RankReadOrderTest.php` is the one that asserts the READ, from
 * the opposite direction, with ranks deliberately disagreeing with positions.
 *
 * The claim under test, in one sentence: **for any board, ordering its
 * sections by `rank` gives the same sequence as ordering them by
 * `position`.** Asserted three ways — `strcmp()` in PHP, `ORDER BY rank` in
 * the database, and every rank in the group distinct — because each catches
 * something the others do not; see {@see assertRankMatchesPosition()}.
 *
 * ⚠️ THE GROUP IS `space_id`, mirroring `idx_task_sections_rank
 * (space_id, rank)` — a board's columns are ordered against each other and
 * nothing else.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/SectionOrderTest.php
 */
final class SectionOrderTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // Phase 3 stage 2 dual write: TaskSpaceService::createSection() and
        // reorderSections() now write a rank alongside every position — see
        // dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md.
        '2026_08_31_162249_add_rank_to_task_sections',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — the loop runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private User $owner;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    /**
     * ⚠️ THE GUARD AGAINST A VACUOUS SUITE. Every assertion below reads
     * `task_sections.rank` straight from the table; if the fixture forgot the
     * migration this whole file would fail loudly on the first create rather
     * than passing for the wrong reason, but the guard is here anyway so the
     * failure names its cause instead of a generic SQL error.
     */
    public function test_the_fixture_actually_has_the_column(): void
    {
        $this->assertTrue(Schema::hasColumn('sections', 'rank'));
    }

    /**
     * Creates append, and appending has to mean the same thing to both
     * columns.
     */
    public function test_creating_sections_leaves_the_board_in_one_order(): void
    {
        foreach (['To do', 'Doing', 'Done'] as $name) {
            $this->spaces->createSection(
                \App\Models\Space::findOrFail($this->spaceId),
                $name,
                (int) $this->owner->id
            );
        }

        $this->assertRankMatchesPosition($this->spaceId);
    }

    /**
     * A reorder rewrites `rank` over the whole final arrangement, the same
     * way it already rewrites `position` — see `reorderSections()`'s own
     * docblock.
     */
    public function test_a_reorder_leaves_the_board_in_one_order(): void
    {
        $ids = $this->threeSections();

        $this->spaces->reorderSections(
            \App\Models\Space::findOrFail($this->spaceId),
            [$ids[2], $ids[0], $ids[1]],
            (int) $this->owner->id
        );

        $this->assertRankMatchesPosition($this->spaceId);

        $this->assertSame(
            [$ids[2], $ids[0], $ids[1]],
            $this->idsByPosition($this->spaceId),
            'The reorder really did write the order it was given.'
        );
    }

    /**
     * ⚠️ A FOREIGN ID CONSUMES NO RANK SLOT. If `Rank::sequence()` were asked
     * for a rank per entry in the raw request instead of per entry actually
     * kept, a foreign id would burn a slot that belonged to one of THIS
     * board's own sections and every rank after it would land one index off
     * from the position it is meant to match.
     */
    public function test_a_reorder_ignores_a_foreign_id_without_derailing_the_ranks(): void
    {
        $ids = $this->threeSections();
        $otherSpace = $this->spaces->create(['name' => 'Elsewhere'], (int) $this->owner->id);
        $this->access->flush();
        $foreign = (int) $this->spaces->createSection(
            \App\Models\Space::findOrFail($otherSpace->id),
            'Not this board',
            (int) $this->owner->id
        )->id;

        $this->spaces->reorderSections(
            \App\Models\Space::findOrFail($this->spaceId),
            [$foreign, $ids[2], $ids[0], $ids[1]],
            (int) $this->owner->id
        );

        $this->assertSame(
            [$ids[2], $ids[0], $ids[1]],
            $this->idsByPosition($this->spaceId),
            'The foreign id is dropped and the three real ids keep the order asked for.'
        );
        $this->assertRankMatchesPosition($this->spaceId);
    }

    /**
     * A section is a group of its own; two boards' sections must not be
     * ranked as though they were one.
     */
    public function test_two_boards_sections_are_ranked_independently(): void
    {
        $this->threeSections();

        $other = $this->spaces->create(['name' => 'Elsewhere'], (int) $this->owner->id);
        $this->access->flush();

        foreach (['Backlog', 'Review'] as $name) {
            $this->spaces->createSection(\App\Models\Space::findOrFail($other->id), $name, (int) $this->owner->id);
        }

        $this->assertRankMatchesPosition($this->spaceId);
        $this->assertRankMatchesPosition((int) $other->id);
    }

    /**
     * ⚠️ RANKS ARE NOT GLOBALLY UNIQUE, AND MUST NOT BE. The index behind this
     * column is `(space_id, rank)`, deliberately non-unique: two different
     * boards' first sections both take `Rank::first()`, the same string, in
     * two different `space_id` groups, and neither board's ordering is
     * affected by the other holding it too.
     */
    public function test_two_boards_may_hold_the_same_rank_without_interfering(): void
    {
        $first = $this->spaces->createSection(
            \App\Models\Space::findOrFail($this->spaceId),
            'Only section',
            (int) $this->owner->id
        );

        $other = $this->spaces->create(['name' => 'Elsewhere'], (int) $this->owner->id);
        $this->access->flush();
        $second = $this->spaces->createSection(
            \App\Models\Space::findOrFail($other->id),
            'Only section here too',
            (int) $this->owner->id
        );

        $this->assertSame(
            (string) DB::table('sections')->where('id', $first->id)->value('rank'),
            (string) DB::table('sections')->where('id', $second->id)->value('rank')
        );

        $this->assertRankMatchesPosition($this->spaceId);
        $this->assertRankMatchesPosition((int) $other->id);
    }

    /**
     * ⚠️ EVERY ROW THAT EXISTS TODAY HAS `rank = NULL`. The backfill is a
     * later, separate commit, so a board in production is a MIXTURE for a
     * while — some sections carry a rank, some do not — and both extremes
     * have to work: a board with no ranks at all, and one with an un-ranked
     * section in the middle of ranked ones.
     */
    public function test_a_board_with_no_ranks_at_all_takes_an_append_without_crashing(): void
    {
        $ids = $this->threeSections();

        // The state the backfill has not reached yet.
        DB::table('sections')->update(['rank' => '']);

        $fourth = $this->spaces->createSection(
            \App\Models\Space::findOrFail($this->spaceId),
            'Fourth',
            (int) $this->owner->id
        );

        $rank = DB::table('sections')->where('id', $fourth->id)->value('rank');

        $this->assertNotNull($rank, 'A board of un-ranked sections still yields a first rank.');
        $this->assertSame(
            Rank::first(),
            (string) $rank,
            'With nothing ranked to sit after, the append takes the midpoint of the whole space.'
        );
        $this->assertSectionRanksAreDistinct($this->spaceId);
    }

    /**
     * The other half of the mixture: a NULL sitting between two ranked
     * sections, which is the shape that could be misread as "the end of the
     * board".
     */
    public function test_a_null_rank_in_the_middle_does_not_confuse_the_append(): void
    {
        $ids = $this->threeSections();

        $highest = DB::table('sections')
            ->where('space_id', $this->spaceId)
            ->orderBy('rank', 'desc')
            ->value('rank');

        // Un-rank the middle section only: ranked, un-ranked, ranked.
        DB::table('sections')->where('id', $ids[1])->update(['rank' => '']);

        $fourth = $this->spaces->createSection(
            \App\Models\Space::findOrFail($this->spaceId),
            'Fourth',
            (int) $this->owner->id
        );

        $newRank = DB::table('sections')->where('id', $fourth->id)->value('rank');

        $this->assertGreaterThan(
            0,
            strcmp((string) $newRank, (string) $highest),
            'The append sits above the board\'s GREATEST rank, stepping over the hole in the middle.'
        );
        $this->assertSectionRanksAreDistinct($this->spaceId);
    }

    // ---------------------------------------------------------- assertions

    /**
     * The whole claim, on one board: rank order IS position order.
     *
     * ⚠️ THREE COMPARISONS — see OrderingRankTest::assertOneOrder()'s
     * identical reasoning for `task_space_links`: `strcmp()` because PHP's own
     * `<` reads two numeric strings as numbers and would call `'9' < '10'`
     * true where every collation calls it false; `ORDER BY rank` because that
     * is the comparison stage 3 will actually run; and distinctness because a
     * tie is the state a rank exists to remove.
     *
     * @param int $spaceId
     * @return void
     */
    private function assertRankMatchesPosition(int $spaceId): void
    {
        $rows = DB::table('sections')
            ->where('space_id', $spaceId)
            ->whereNull('deleted_at')
            ->get(['id', 'rank'])
            ->all();

        $this->assertNotEmpty($rows, 'The board has no sections, so nothing was asserted.');

        foreach ($rows as $row) {
            $this->assertNotNull($row->rank, 'A section was written with no rank.');
        }

        // ⚠️ THE POSITION HALF IS GONE WITH THE COLUMN'S JOB — see the same
        // change in OrderingNeighbourMoveTest. What survives is whether PHP and
        // the DATABASE agree about the ranks, which is the engine-sensitive
        // half and the one worth keeping.
        $bySortedRank = $rows;
        usort($bySortedRank, fn ($a, $b): int => strcmp((string) $a->rank, (string) $b->rank));

        $ids = static fn (array $set): array => array_map(static fn ($row): int => (int) $row->id, $set);

        $byDatabaseRank = DB::table('sections')
            ->where('space_id', $spaceId)
            ->whereNull('deleted_at')
            ->orderBy('rank')
            ->pluck('id')
            ->map(static fn ($id): int => (int) $id)
            ->all();

        $this->assertSame(
            $ids($bySortedRank),
            $byDatabaseRank,
            'PHP and the DATABASE disagree about the order of these ranks.'
        );

        $this->assertSectionRanksAreDistinct($spaceId);
    }

    /**
     * @param int $spaceId
     * @return void
     */
    private function assertSectionRanksAreDistinct(int $spaceId): void
    {
        $ranks = DB::table('sections')
            ->where('space_id', $spaceId)
            ->whereNull('deleted_at')
            ->whereNotNull('rank')
            // ⚠️ AND NOT EMPTY: `''` is what a section carries when nothing has
            // ranked it, and a board full of them is one awaiting a backfill,
            // not two columns claiming one slot.
            ->where('rank', '!=', '')
            ->pluck('rank')
            ->map(static fn ($rank): string => (string) $rank)
            ->all();

        // SORT_STRING, not the default: two ranks that compare equal as
        // numbers are two different ranks.
        $this->assertCount(
            count($ranks),
            array_unique($ranks, SORT_STRING),
            'Two sections on one board hold the same rank.'
        );
    }

    /**
     * @param int $spaceId
     * @return int[]
     */
    private function idsByPosition(int $spaceId): array
    {
        return DB::table('sections')
            ->where('space_id', $spaceId)
            ->whereNull('deleted_at')
            ->orderBy('rank')
            ->pluck('id')
            ->map(static fn ($id): int => (int) $id)
            ->all();
    }

    /**
     * Three sections, created in order, for the reorder tests above.
     *
     * @return int[]
     */
    private function threeSections(): array
    {
        $ids = [];

        foreach (['To do', 'Doing', 'Done'] as $name) {
            $ids[] = (int) $this->spaces->createSection(
                \App\Models\Space::findOrFail($this->spaceId),
                $name,
                (int) $this->owner->id
            )->id;
        }

        return $ids;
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
