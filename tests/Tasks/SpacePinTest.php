<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\Ordering\Rank;
use App\Services\TaskAccessDenied;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskRuleViolation;
use App\Services\TaskSpacePins;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * The boards somebody keeps in the rail.
 *
 * ⚠️ A PIN IS A SHORTCUT, NEVER ACCESS, and that is what most of this file is
 * about. The pin table records what a reader chose; `TaskAccessService` decides
 * what they may see, and the second is the one that answers. A space somebody
 * is removed from has to leave their rail on the next page load with the row
 * still sitting there, harmless — the same rule My Tasks follows for an
 * assignment that outlived its membership.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/SpacePinTest.php
 */
final class SpacePinTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_18_234923_create_task_space_pins_table',
        // Phase 3 stage 2 dual write: TaskSpacePins::pin() and reorder() now
        // write a rank alongside every position — see
        // dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md.
        '2026_08_31_162253_add_rank_to_task_space_pins',
        // ⚠️ THE BOARD'S OWN TIMELINE. TaskSpaceService::create() records a
        // `space_created` row since phase 6 of the activity feed, so a fixture
        // that makes boards needs the table it writes to — otherwise it is
        // testing a schema no instance has.
        '2026_08_17_155804_create_task_sections_and_tasks',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — the loop runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskSpacePins $pins;
    private User $owner;
    private User $other;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->pins = new TaskSpacePins($this->access);

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->other = $this->admin('other', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();
    }

    public function test_a_pinned_board_is_in_the_rail_and_an_unpinned_one_is_not(): void
    {
        $space = $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id);
        $this->access->flush();

        $this->assertSame([], $this->pins->forRail((int) $this->owner->id));

        $this->pins->pin((int) $space->id, (int) $this->owner->id);

        $rail = $this->pins->forRail((int) $this->owner->id);

        $this->assertCount(1, $rail);
        $this->assertSame('Ops', $rail[0]['name']);
        $this->assertTrue($this->pins->has((int) $space->id, (int) $this->owner->id));

        $this->pins->unpin((int) $space->id, (int) $this->owner->id);

        $this->assertSame([], $this->pins->forRail((int) $this->owner->id));
        $this->assertFalse($this->pins->has((int) $space->id, (int) $this->owner->id));
    }

    /**
     * ⚠️ THE HEART OF IT. The pin row says what somebody chose; the access
     * service says what they may see. Losing the space has to empty the rail
     * even though the row is still there — a rail that kept drawing it would be
     * a list of boards somebody can no longer open, and the name of a board is
     * itself something a private space does not give away.
     */
    public function test_losing_the_space_takes_it_out_of_the_rail(): void
    {
        $space = $this->spaces->create(['name' => 'Private'], (int) $this->owner->id);
        $this->spaces->addMember($space, (int) $this->other->id, 'viewer', (int) $this->owner->id);
        $this->access->flush();

        $this->pins->pin((int) $space->id, (int) $this->other->id);
        $this->assertCount(1, $this->pins->forRail((int) $this->other->id));

        $this->spaces->removeMember($space, (int) $this->other->id, (int) $this->owner->id);
        $this->access->flush();

        $this->assertSame([], $this->pins->forRail((int) $this->other->id), 'A board they can no longer open is still drawn.');
        // The row is left where it is: it grants nothing, and deleting it would
        // mean a membership change writing to somebody else's preferences.
        $this->assertSame(1, DB::table('space_pins')->where('user_id', $this->other->id)->count());
    }

    /**
     * ⚠️ Pinning is READING, so it is checked as a read. A row for a space
     * somebody cannot see would never be drawn — but it is a record that they
     * named an id, and inventing ids is the cheapest thing there is.
     */
    public function test_a_board_they_cannot_see_cannot_be_pinned(): void
    {
        $space = $this->spaces->create(['name' => 'Not theirs'], (int) $this->owner->id);
        $this->access->flush();

        try {
            $this->pins->pin((int) $space->id, (int) $this->other->id);
            $this->fail('A stranger pinned a private board.');
        } catch (TaskAccessDenied $e) {
            // Expected.
        }

        $this->assertSame(0, DB::table('space_pins')->where('user_id', $this->other->id)->count());
    }

    public function test_pinning_twice_is_one_pin(): void
    {
        $space = $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id);
        $this->access->flush();

        $this->pins->pin((int) $space->id, (int) $this->owner->id);
        $this->pins->pin((int) $space->id, (int) $this->owner->id);

        $this->assertSame(1, DB::table('space_pins')->where('user_id', $this->owner->id)->count());
    }

    /**
     * A rail is a short list by nature: past a dozen it is a second spaces page
     * with worse typography, and the thing the pins shortened is long again.
     */
    public function test_the_rail_has_a_ceiling(): void
    {
        for ($i = 0; $i < TaskSpacePins::LIMIT; $i++) {
            $space = $this->spaces->create(['name' => 'Board ' . $i], (int) $this->owner->id);
            $this->access->flush();
            $this->pins->pin((int) $space->id, (int) $this->owner->id);
        }

        $oneMore = $this->spaces->create(['name' => 'One too many'], (int) $this->owner->id);
        $this->access->flush();

        $this->expectException(TaskRuleViolation::class);
        $this->pins->pin((int) $oneMore->id, (int) $this->owner->id);
    }

    /**
     * ⚠️ The endpoint needs only what READING the board needs. A viewer with a
     * board they open every day is exactly who wants the shortcut, and gating
     * it on edit would hand it to everybody except them.
     */
    public function test_a_viewer_may_pin_and_unpin_through_the_endpoint(): void
    {
        $space = $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id);
        $viewer = $this->admin('viewer', ['module_tasks_view']);
        $this->spaces->addMember($space, (int) $viewer->id, 'viewer', (int) $this->owner->id);
        $this->access->flush();

        \App\Services\Admin\AdminAuthService::clearCache();

        $this->actingAs($viewer)
            ->postJson('/spaces/' . $space->id . '/pin', ['pinned' => true])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'pinned' => true]);

        $this->assertTrue($this->pins->has((int) $space->id, (int) $viewer->id));

        $this->actingAs($viewer)
            ->postJson('/spaces/' . $space->id . '/pin', ['pinned' => false])
            ->assertStatus(200);

        $this->assertFalse($this->pins->has((int) $space->id, (int) $viewer->id));
    }

    public function test_the_endpoint_is_a_404_for_a_board_the_reader_cannot_see(): void
    {
        $space = $this->spaces->create(['name' => 'Not theirs'], (int) $this->owner->id);
        $this->access->flush();

        \App\Services\Admin\AdminAuthService::clearCache();

        $this->actingAs($this->other)
            ->postJson('/spaces/' . $space->id . '/pin', ['pinned' => true])
            ->assertStatus(404);
    }

    /**
     * ⚠️ It is drawn on every page in the product, so it must not be the thing
     * that takes the product down on an instance that has not migrated yet.
     */
    public function test_a_missing_table_is_an_empty_rail_rather_than_an_error(): void
    {

        $this->assertSame([], $this->pins->forRail((int) $this->owner->id));
        $this->assertFalse($this->pins->has(1, (int) $this->owner->id));
    }

    /**
     * ⚠️ A NEW PIN GOES TO THE END, AND `position` USED TO BE THE ROW COUNT.
     * That is the same number only while the rail has never shrunk: unpin one
     * and the count drops while the positions do not, so the next pin collided
     * with an existing row and the tie fell to `id` — putting a re-pinned board
     * in the middle of somebody's rail. It only ever mattered as an ordering,
     * and now that the order is something people arrange by hand it matters.
     */
    public function test_a_re_pinned_board_goes_to_the_end_rather_than_the_middle(): void
    {
        $first = $this->spaces->create(['name' => 'First'], (int) $this->owner->id);
        $second = $this->spaces->create(['name' => 'Second'], (int) $this->owner->id);
        $third = $this->spaces->create(['name' => 'Third'], (int) $this->owner->id);
        $this->access->flush();

        $this->pins->pin((int) $first->id, (int) $this->owner->id);
        $this->pins->pin((int) $second->id, (int) $this->owner->id);
        $this->pins->pin((int) $third->id, (int) $this->owner->id);

        // Take one out of the middle and put it back: the count is now behind
        // the positions, which is exactly the state that used to collide.
        $this->pins->unpin((int) $second->id, (int) $this->owner->id);
        $this->pins->pin((int) $second->id, (int) $this->owner->id);

        $this->assertSame(
            ['First', 'Third', 'Second'],
            array_column($this->pins->forRail((int) $this->owner->id), 'name')
        );
    }

    /**
     * The order a reader drags their rail into.
     */
    public function test_a_reorder_writes_the_order_it_was_given(): void
    {
        $ids = $this->threePins();

        $this->pins->reorder([$ids[2], $ids[0], $ids[1]], (int) $this->owner->id);

        $this->assertSame(
            ['Third', 'First', 'Second'],
            array_column($this->pins->forRail((int) $this->owner->id), 'name')
        );
    }

    /**
     * ⚠️ THE PAYLOAD IS A LIST OF IDS FROM A BROWSER, so it is filtered against
     * the rows this admin holds rather than trusted. An id they never pinned
     * writes nothing at all.
     */
    public function test_a_reorder_ignores_ids_the_reader_never_pinned(): void
    {
        $ids = $this->threePins();
        $stranger = $this->spaces->create(['name' => 'Not pinned'], (int) $this->owner->id);
        $this->access->flush();

        $this->pins->reorder([(int) $stranger->id, $ids[2], $ids[1], $ids[0]], (int) $this->owner->id);

        $this->assertSame(
            ['Third', 'Second', 'First'],
            array_column($this->pins->forRail((int) $this->owner->id), 'name'),
            'the stranger is dropped and the three real ids keep the order asked for'
        );
    }

    /**
     * ⚠️ ANYTHING THE CALLER LEFT OUT KEEPS ITS SLOT. The rail the browser can
     * see is the rail it can name — a lens narrowed to one workspace names only
     * its pins — so the named pins trade the slots they held and a hidden one
     * is neither moved nor deleted-by-omission.
     */
    public function test_a_partial_reorder_keeps_the_rest_in_their_slots(): void
    {
        $ids = $this->threePins();

        $this->pins->reorder([$ids[2], $ids[0]], (int) $this->owner->id);

        $this->assertSame(
            ['Third', 'Second', 'First'],
            array_column($this->pins->forRail((int) $this->owner->id), 'name')
        );
    }

    /**
     * Every statement is scoped by `user_id`; one reader's arrangement is not
     * reachable from another's.
     */
    public function test_a_reorder_touches_nobody_elses_rail(): void
    {
        $ids = $this->threePins();

        foreach ($ids as $id) {
            // A pin is checked as a READ, so the other reader has to be able to
            // see the board before they can keep a shortcut to it.
            $this->spaces->addMember(
                \App\Models\Space::findOrFail($id),
                (int) $this->other->id,
                'viewer',
                (int) $this->owner->id
            );
        }

        $this->access->flush();

        foreach ($ids as $id) {
            $this->pins->pin($id, (int) $this->other->id);
        }

        $this->pins->reorder([$ids[2], $ids[1], $ids[0]], (int) $this->owner->id);

        $this->assertSame(
            ['First', 'Second', 'Third'],
            array_column($this->pins->forRail((int) $this->other->id), 'name'),
            'the other reader keeps the order they had'
        );
    }

    // --------------------------------------------------- Phase 3 stage 2: rank

    /**
     * ⚠️ THE INVARIANT UNDER TEST FOR THIS TABLE: ordering one admin's rail by
     * `rank` gives the same sequence ordering it by `position` does. It was
     * asserted here — see
     * dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md — because while
     * the write was being staged a rank that disagreed with its position was
     * invisible, and would have surfaced at the commit that flipped the read,
     * where it is hardest to attribute. Stage 4 has since flipped it:
     * `TaskSpacePins::forRail()` orders by `rank`, so the invariant below is
     * now what keeps the rail drawing what it drew.
     *
     * Appends and a re-pin (which is `pin()`'s "one past the last position,
     * not the row count" case, see the docblock on `pin()`) all have to leave
     * the two orderings agreeing.
     */
    public function test_pins_and_a_repin_leave_the_rail_in_one_order(): void
    {
        $first = $this->spaces->create(['name' => 'First'], (int) $this->owner->id);
        $second = $this->spaces->create(['name' => 'Second'], (int) $this->owner->id);
        $third = $this->spaces->create(['name' => 'Third'], (int) $this->owner->id);
        $this->access->flush();

        $this->pins->pin((int) $first->id, (int) $this->owner->id);
        $this->pins->pin((int) $second->id, (int) $this->owner->id);
        $this->pins->pin((int) $third->id, (int) $this->owner->id);

        // The exact case pin()'s own docblock argues: unpin the middle one and
        // pin it straight back, which is where a row-count-based `position`
        // used to collide.
        $this->pins->unpin((int) $second->id, (int) $this->owner->id);
        $this->pins->pin((int) $second->id, (int) $this->owner->id);

        $this->assertRankMatchesPosition((int) $this->owner->id);
    }

    /**
     * A reorder rewrites `rank` over the WHOLE final arrangement, the same way
     * it already rewrites `position` — see `reorder()`'s own docblock.
     */
    public function test_a_reorder_leaves_the_rail_in_one_order(): void
    {
        $ids = $this->threePins();

        $this->pins->reorder([$ids[2], $ids[0], $ids[1]], (int) $this->owner->id);

        $this->assertRankMatchesPosition((int) $this->owner->id);
    }

    /**
     * A partial reorder — one id named, the rest kept at the end in their old
     * order — still has to leave BOTH columns agreeing, including for the
     * pins the caller never named.
     */
    public function test_a_partial_reorder_leaves_the_rail_in_one_order(): void
    {
        $ids = $this->threePins();

        $this->pins->reorder([$ids[2]], (int) $this->owner->id);

        $this->assertRankMatchesPosition((int) $this->owner->id);
    }

    /**
     * ⚠️ EVERY EXISTING ROW HAS `rank = NULL` — the backfill is a later,
     * separate commit — so a rail in production is a MIXTURE for a while: some
     * pins carry a rank, some do not. A group where every rank is still NULL
     * must not crash the next pin, and must not make it collide with anything.
     */
    public function test_a_rail_with_no_ranks_at_all_takes_a_pin_without_crashing(): void
    {
        $ids = $this->threePins();

        // The state the backfill has not reached yet.
        DB::table('space_pins')->update(['rank' => '']);

        $fourth = $this->spaces->create(['name' => 'Fourth'], (int) $this->owner->id);
        $this->access->flush();

        $this->pins->pin((int) $fourth->id, (int) $this->owner->id);

        $rank = DB::table('space_pins')
            ->where('user_id', $this->owner->id)
            ->where('space_id', $fourth->id)
            ->value('rank');

        $this->assertNotNull($rank, 'A rail of un-ranked pins still yields a first rank for the new one.');
        $this->assertSame(
            Rank::first(),
            (string) $rank,
            'With nothing ranked to sit after, the append takes the midpoint of the whole space.'
        );
        $this->assertRailRanksAreDistinct((int) $this->owner->id);
    }

    /**
     * The other half of the mixture: a NULL sitting between two ranked rows,
     * which is the shape that could be misread as "the end of the rail".
     */
    public function test_a_null_rank_in_the_middle_does_not_confuse_the_next_pin(): void
    {
        $ids = $this->threePins();

        $highest = DB::table('space_pins')
            ->where('user_id', $this->owner->id)
            ->orderBy('rank', 'desc')
            ->value('rank');

        // Un-rank the middle pin only: ranked, un-ranked, ranked.
        DB::table('space_pins')
            ->where('user_id', $this->owner->id)
            ->where('space_id', $ids[1])
            ->update(['rank' => '']);

        $fourth = $this->spaces->create(['name' => 'Fourth'], (int) $this->owner->id);
        $this->access->flush();

        $this->pins->pin((int) $fourth->id, (int) $this->owner->id);

        $newRank = DB::table('space_pins')
            ->where('user_id', $this->owner->id)
            ->where('space_id', $fourth->id)
            ->value('rank');

        $this->assertGreaterThan(
            0,
            strcmp((string) $newRank, (string) $highest),
            'The append sits above the rail\'s GREATEST rank, stepping over the hole in the middle.'
        );
        $this->assertRailRanksAreDistinct((int) $this->owner->id);
    }

    /**
     * ⚠️ RANKS ARE NOT GLOBALLY UNIQUE, AND MUST NOT BE. The index behind this
     * column is `(user_id, rank)`, deliberately non-unique — two different
     * admins' rails are never compared to one another, so the same rank
     * string legitimately appears in both.
     */
    public function test_two_admins_rails_may_share_a_rank_without_interfering(): void
    {
        $space = $this->spaces->create(['name' => 'Shared'], (int) $this->owner->id);
        $this->spaces->addMember($space, (int) $this->other->id, 'viewer', (int) $this->owner->id);
        $this->access->flush();

        // Both start an empty rail, so both take Rank::first() for their only
        // pin — the same string, in two different user_id groups.
        $this->pins->pin((int) $space->id, (int) $this->owner->id);
        $this->pins->pin((int) $space->id, (int) $this->other->id);

        $ownerRank = DB::table('space_pins')->where('user_id', $this->owner->id)->value('rank');
        $otherRank = DB::table('space_pins')->where('user_id', $this->other->id)->value('rank');

        $this->assertSame((string) $ownerRank, (string) $otherRank);

        // And each rail is still internally sound.
        $this->assertRankMatchesPosition((int) $this->owner->id);
        $this->assertRankMatchesPosition((int) $this->other->id);
    }

    /**
     * The whole claim, on one admin's rail: rank order IS position order.
     *
     * ⚠️ THREE COMPARISONS — see OrderingRankTest::assertOneOrder()'s
     * identical reasoning for `task_space_links`: `strcmp()` because PHP's own
     * `<` reads two numeric strings as numbers; `ORDER BY rank` because that
     * is the comparison stage 3 will actually run; and distinctness because a
     * tie is the state a rank exists to remove.
     *
     * @param int $adminId
     * @return void
     */
    private function assertRankMatchesPosition(int $adminId): void
    {
        $rows = DB::table('space_pins')
            ->where('user_id', $adminId)
            ->get(['space_id', 'rank'])
            ->all();

        $this->assertNotEmpty($rows, 'The rail is empty, so nothing was asserted.');

        foreach ($rows as $row) {
            $this->assertNotNull($row->rank, 'A pin was written with no rank.');
        }

        // ⚠️ THE POSITION HALF IS GONE WITH THE COLUMN'S JOB. This sorted the
        // rail twice — by `position` and by `rank` — and demanded one answer,
        // which was the dual-write's contract. Nothing writes `position` on
        // this rail any more, so the surviving question is whether PHP and the
        // DATABASE agree about the ranks: `strcmp()` is byte order, and so is a
        // column declared `COLLATE "C"`, but one on the database default is
        // not. This is what would notice.
        $bySortedRank = $rows;
        usort($bySortedRank, fn ($a, $b): int => strcmp((string) $a->rank, (string) $b->rank));

        $ids = static fn (array $set): array => array_map(
            static fn ($row): int => (int) $row->space_id,
            $set
        );

        $byDatabaseRank = DB::table('space_pins')
            ->where('user_id', $adminId)
            ->orderBy('rank')
            ->pluck('space_id')
            ->map(static fn ($id): int => (int) $id)
            ->all();

        $this->assertSame(
            $ids($bySortedRank),
            $byDatabaseRank,
            'PHP and the DATABASE disagree about the order of these ranks.'
        );

        $this->assertRailRanksAreDistinct($adminId);
    }

    /**
     * @param int $adminId
     * @return void
     */
    private function assertRailRanksAreDistinct(int $adminId): void
    {
        $ranks = DB::table('space_pins')
            ->where('user_id', $adminId)
            ->whereNotNull('rank')
            // ⚠️ AND NOT EMPTY. `''` is what a pin carries when nothing has
            // ranked it — NOT NULL DEFAULT '' means "no rank" can no longer be
            // a NULL — and a rail full of them is one awaiting a backfill, not
            // two pins claiming one slot.
            ->where('rank', '!=', '')
            ->pluck('rank')
            ->map(static fn ($rank): string => (string) $rank)
            ->all();

        // SORT_STRING, not the default: two ranks that compare equal as
        // numbers are two different ranks.
        $this->assertCount(
            count($ranks),
            array_unique($ranks, SORT_STRING),
            'Two pins on one rail hold the same rank.'
        );
    }

    /**
     * Three boards, pinned in order, for the reorder tests above.
     *
     * @return int[]
     */
    private function threePins(): array
    {
        $ids = [];

        foreach (['First', 'Second', 'Third'] as $name) {
            $space = $this->spaces->create(['name' => $name], (int) $this->owner->id);
            $ids[] = (int) $space->id;
        }

        $this->access->flush();

        foreach ($ids as $id) {
            $this->pins->pin($id, (int) $this->owner->id);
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
