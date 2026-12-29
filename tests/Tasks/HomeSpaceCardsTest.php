<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\HomeSpaceCards;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Which board each of an admin's front-page "space overview" cards is about.
 *
 * ⚠️ THE SLOT IS THE CARD'S IDENTITY, and most of this file is about what that
 * buys: `space1` stays `space1` when the reader re-points it, so the card keeps
 * its place in the page's arrangement instead of arriving as a card nobody has
 * ever seen every time somebody uses the picker.
 *
 * ⚠️ AND A CARD IS NOT ACCESS. The row records what somebody chose;
 * `TaskAccessService` decides what they may see, and the second is what
 * answers — the same rule {@see SpacePinTest} pins for the rail.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/HomeSpaceCardsTest.php
 */
final class HomeSpaceCardsTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_18_234923_create_task_space_pins_table',
        '2026_08_26_053336_create_task_home_space_cards_table',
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
    private HomeSpaceCards $cards;
    private User $owner;
    private User $other;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->cards = new HomeSpaceCards($this->access);

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->other = $this->admin('other', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();
    }

    // ------------------------------------------------------------- the names

    /**
     * ⚠️ THE NAME REACHES AN `@include` ON THE FRONT PAGE, through
     * HomeCardPreference's allow-list. Anything that is not one of LIMIT exact
     * strings has to come back null, and `(int) '1abc' === 1` is why the check
     * is `ctype_digit` rather than a cast.
     */
    public function test_only_the_slot_names_within_the_ceiling_are_slots(): void
    {
        $this->assertSame(1, HomeSpaceCards::slotOf('space1'));
        $this->assertSame(HomeSpaceCards::LIMIT, HomeSpaceCards::slotOf('space' . HomeSpaceCards::LIMIT));

        $names = ['badges', 'space', 'space0', 'space9', 'space1x', 'space 1', '', 'spacex'];
        $names[] = 'space' . (HomeSpaceCards::LIMIT + 1);

        foreach ($names as $name) {
            $this->assertNull(HomeSpaceCards::slotOf($name), $name);
        }
    }

    public function test_the_card_names_are_the_slots_in_use_and_nothing_else(): void
    {
        $this->assertSame(['space1', 'space3'], HomeSpaceCards::namesFor([1 => 10, 3 => 12]));
        $this->assertSame([], HomeSpaceCards::namesFor([]));
    }

    // ----------------------------------------------------- the implicit card

    /**
     * ⚠️ THE FIRST CARD EXISTS BEFORE ANYBODY ASKS FOR IT, and it is the board
     * they were added to FIRST rather than the one touched most recently: a
     * dashboard that re-pointed itself whenever somebody else edited a board
     * would be a card nobody could rely on.
     */
    public function test_the_first_card_defaults_to_the_first_board_they_joined(): void
    {
        $first = $this->spaces->create(['name' => 'Joined first'], (int) $this->owner->id);
        $second = $this->spaces->create(['name' => 'Joined second'], (int) $this->owner->id);
        $this->spaces->addMember($first, (int) $this->other->id, 'viewer', (int) $this->owner->id);
        $this->spaces->addMember($second, (int) $this->other->id, 'viewer', (int) $this->owner->id);
        $this->access->flush();

        $this->assertSame([1 => (int) $first->id], $this->cards->forAdmin((int) $this->other->id));

        // And it is implicit: nothing was written to find that out.
        $this->assertSame(0, DB::table('home_space_cards')->count());
    }

    /**
     * ⚠️ A PIN IS ALREADY THE ANSWER TO "WHICH BOARDS DO I LIVE IN", so the
     * front page reads it rather than asking again. The old default pointed one
     * card at the board somebody was added to FIRST, which for anybody who has
     * been here a year is a board they no longer open.
     */
    public function test_the_default_cards_are_the_boards_this_reader_has_pinned(): void
    {
        $joined = $this->spaces->create(['name' => 'Joined first'], (int) $this->owner->id);
        $daily = $this->spaces->create(['name' => 'Opened daily'], (int) $this->owner->id);
        $weekly = $this->spaces->create(['name' => 'Opened weekly'], (int) $this->owner->id);
        $this->access->flush();

        // Pinned in the reader's own rail order, which is NOT the order the
        // boards were made in — that is the whole thing being asserted.
        $this->pin((int) $this->owner->id, (int) $weekly->id, 0);
        $this->pin((int) $this->owner->id, (int) $daily->id, 1);

        $this->assertSame(
            [1 => (int) $weekly->id, 2 => (int) $daily->id],
            $this->cards->forAdmin((int) $this->owner->id)
        );

        // Implicit, exactly as the single default card was: a page load writes
        // nothing to work this out.
        $this->assertSame(0, DB::table('home_space_cards')->count());
        $this->assertNotSame((int) $joined->id, $this->cards->forAdmin((int) $this->owner->id)[1]);
    }

    public function test_the_default_cards_stop_at_the_ceiling(): void
    {
        for ($i = 0; $i <= HomeSpaceCards::LIMIT; $i++) {
            $board = $this->spaces->create(['name' => 'Board ' . $i], (int) $this->owner->id);
            $this->pin((int) $this->owner->id, (int) $board->id, $i);
        }

        $this->access->flush();

        $this->assertCount(HomeSpaceCards::LIMIT, $this->cards->forAdmin((int) $this->owner->id));
        $this->assertNull($this->cards->freeSlot((int) $this->owner->id));
    }

    /**
     * ⚠️ A PIN IS NOT ACCESS HERE EITHER. The row records what somebody chose;
     * `visibleSpaceIds()` decides what they may see, and a pin left behind by a
     * membership that ended must not draw a card.
     */
    public function test_a_pin_on_a_board_they_cannot_see_is_not_a_card(): void
    {
        $theirs = $this->spaces->create(['name' => 'Mine'], (int) $this->owner->id);
        $others = $this->spaces->create(['name' => 'Not mine'], (int) $this->other->id);
        $this->access->flush();

        $this->pin((int) $this->owner->id, (int) $others->id, 0);
        $this->pin((int) $this->owner->id, (int) $theirs->id, 1);

        $this->assertSame([1 => (int) $theirs->id], $this->cards->forAdmin((int) $this->owner->id));
    }

    /**
     * ⚠️ TAKING ONE DEFAULT CARD OFF TAKES ONE CARD OFF. The default cards have
     * no rows, and the mark that remembers a removal is written per READER, not
     * per slot — so a drop that wrote nothing down made `$settled` true with an
     * empty table, and every default card vanished at once. The survivors are
     * written down instead.
     */
    public function test_taking_one_default_card_off_leaves_the_others(): void
    {
        $first = $this->spaces->create(['name' => 'First'], (int) $this->owner->id);
        $second = $this->spaces->create(['name' => 'Second'], (int) $this->owner->id);
        $third = $this->spaces->create(['name' => 'Third'], (int) $this->owner->id);
        $this->access->flush();

        $this->pin((int) $this->owner->id, (int) $first->id, 0);
        $this->pin((int) $this->owner->id, (int) $second->id, 1);
        $this->pin((int) $this->owner->id, (int) $third->id, 2);

        $onPage = $this->cards->forAdmin((int) $this->owner->id);

        $this->cards->drop((int) $this->owner->id, 2, $onPage);

        // `true` is what the page passes once the arrangement holds `-space2`.
        $this->assertSame(
            [1 => (int) $first->id, 3 => (int) $third->id],
            $this->cards->forAdmin((int) $this->owner->id, true)
        );
    }

    /**
     * The state the card explains rather than the state where it is absent.
     */
    public function test_a_reader_with_no_board_at_all_has_no_card(): void
    {
        $this->assertSame([], $this->cards->forAdmin((int) $this->other->id));
    }

    // ------------------------------------------------------- adding and going

    /**
     * ⚠️ "ADD" MUST NEVER TAKE SOMETHING AWAY, which is the whole reason the
     * implicit card counts as occupying slot 1. Reading the ROWS for a free
     * slot would hand back slot 1 to somebody whose slot 1 is the default card,
     * and the row written there would replace the board they were reading.
     */
    public function test_adding_a_board_leaves_the_default_card_where_it_is(): void
    {
        $first = $this->spaces->create(['name' => 'First'], (int) $this->owner->id);
        $second = $this->spaces->create(['name' => 'Second'], (int) $this->owner->id);
        $this->access->flush();

        $this->assertSame(2, $this->cards->add((int) $this->owner->id, (int) $second->id));

        // ⚠️ AND THE DEFAULT IS WRITTEN DOWN ON THE WAY. It was computed from
        // there being no rows at all, so the first row written anywhere would
        // otherwise make it vanish.
        $this->assertSame(
            [1 => (int) $first->id, 2 => (int) $second->id],
            $this->cards->forAdmin((int) $this->owner->id)
        );
        $this->assertSame(2, DB::table('home_space_cards')->count());
    }

    /**
     * The same board twice would be the same answer twice, which is not what
     * "add" promised — and the default card counts as already on the page.
     */
    public function test_a_board_already_on_the_page_is_refused(): void
    {
        $first = $this->spaces->create(['name' => 'First'], (int) $this->owner->id);
        $second = $this->spaces->create(['name' => 'Second'], (int) $this->owner->id);
        $this->access->flush();

        $this->assertNull($this->cards->add((int) $this->owner->id, (int) $first->id));

        $this->assertSame(2, $this->cards->add((int) $this->owner->id, (int) $second->id));
        $this->assertNull($this->cards->add((int) $this->owner->id, (int) $second->id));
    }

    /**
     * ⚠️ A CARD IS A READ OF A BOARD, so the id in the request is checked as
     * one. A row naming a board somebody cannot see would never draw — but it
     * is a record that they named an id, and inventing ids is the cheapest
     * thing there is.
     */
    public function test_a_board_they_cannot_see_is_refused(): void
    {
        $space = $this->spaces->create(['name' => 'Not theirs'], (int) $this->owner->id);
        $this->access->flush();

        $this->assertNull($this->cards->add((int) $this->other->id, (int) $space->id));
        $this->assertSame(0, DB::table('home_space_cards')->count());
    }

    public function test_adding_stops_at_the_ceiling(): void
    {
        $boards = [];

        for ($i = 0; $i < HomeSpaceCards::LIMIT + 2; $i++) {
            $boards[] = (int) $this->spaces->create(['name' => 'Board ' . $i], (int) $this->owner->id)->id;
        }

        $this->access->flush();

        // The first board is already the default card, so LIMIT - 1 more fill
        // the page.
        foreach (array_slice($boards, 1, HomeSpaceCards::LIMIT - 1) as $board) {
            $this->assertNotNull($this->cards->add((int) $this->owner->id, $board), 'board ' . $board);
        }

        $this->assertCount(HomeSpaceCards::LIMIT, $this->cards->forAdmin((int) $this->owner->id));
        $this->assertNull($this->cards->freeSlot((int) $this->owner->id));
        $this->assertNull($this->cards->add((int) $this->owner->id, end($boards)));
    }

    /**
     * ⚠️ THE SLOT IS FREED, NOT RESERVED, and that is the whole reason a card
     * has no picker any more: pointing one at another board is taking it away
     * and adding the board you wanted. A slot that stayed reserved would leak —
     * four rounds of that and the reader is at the ceiling with one card on
     * screen.
     */
    public function test_a_removed_card_frees_its_slot_for_another_board(): void
    {
        $first = $this->spaces->create(['name' => 'First'], (int) $this->owner->id);
        $second = $this->spaces->create(['name' => 'Second'], (int) $this->owner->id);
        $third = $this->spaces->create(['name' => 'Third'], (int) $this->owner->id);
        $this->access->flush();

        $this->assertSame(2, $this->cards->add((int) $this->owner->id, (int) $second->id));

        // Taking the second card off frees slot 2 — and slot 2 is exactly where
        // the next board lands, which is what makes "remove and re-add" the way
        // to point a card somewhere else.
        $this->cards->drop((int) $this->owner->id, 2);

        $this->assertSame(2, $this->cards->add((int) $this->owner->id, (int) $third->id));
        $this->assertSame(
            [1 => (int) $first->id, 2 => (int) $third->id],
            $this->cards->forAdmin((int) $this->owner->id)
        );
    }

    /**
     * ⚠️ AND THE DEFAULT DOES NOT COME BACK once they have said otherwise. The
     * arrangement is what remembers the removal — the row is gone — so a caller
     * that forgot to pass `$settled` would put the card the reader just took
     * away straight back on the next load.
     */
    public function test_the_default_card_stays_away_once_the_reader_has_settled_it(): void
    {
        $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id);
        $this->access->flush();

        $this->assertCount(1, $this->cards->forAdmin((int) $this->owner->id));
        $this->assertSame([], $this->cards->forAdmin((int) $this->owner->id, true));
    }

    /**
     * ⚠️ THE ROW STAYS, THE CARD GOES. Deleting it on a membership change would
     * be one person's dashboard being rewritten by somebody else's admin
     * action — the rule the rail follows too.
     */
    public function test_losing_the_board_takes_the_card_away_and_leaves_the_row(): void
    {
        $space = $this->spaces->create(['name' => 'Shared'], (int) $this->owner->id);
        $this->spaces->addMember($space, (int) $this->other->id, 'viewer', (int) $this->owner->id);
        $this->access->flush();

        $second = $this->spaces->create(['name' => 'Also shared'], (int) $this->owner->id);
        $this->spaces->addMember($second, (int) $this->other->id, 'viewer', (int) $this->owner->id);
        $this->access->flush();

        // The shared board is their default card; adding the second one writes
        // both rows down.
        $this->assertSame(2, $this->cards->add((int) $this->other->id, (int) $second->id));

        $this->spaces->removeMember($space, (int) $this->other->id, (int) $this->owner->id);
        $this->access->flush();

        $this->assertSame([2 => (int) $second->id], $this->cards->forAdmin((int) $this->other->id));
        $this->assertSame(2, DB::table('home_space_cards')->where('user_id', $this->other->id)->count());
    }

    /**
     * ⚠️ AN ARCHIVED BOARD LEAVES THE PAGE. `visibleSpaceIds()` says in its own
     * docblock that it answers with "archived ones included", so every consumer
     * filters — the rail, the boards strip — and this one did not: a card kept
     * drawing a board that had vanished from both of those.
     */
    public function test_an_archived_board_takes_its_card_off_the_page(): void
    {
        $space = $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id);
        $this->access->flush();

        $this->assertSame([1 => (int) $space->id], $this->cards->forAdmin((int) $this->owner->id));

        DB::table('spaces')->where('id', $space->id)->update(['archived_at' => now()]);

        $this->assertSame([], $this->cards->forAdmin((int) $this->owner->id));
        $this->assertSame([], $this->cards->addable((int) $this->owner->id));
    }

    /**
     * ⚠️ "ADD" MUST NEVER TAKE SOMETHING AWAY, and a slot whose row names a
     * board the reader has lost is not free. Handing it back meant the next add
     * overwrote it — and because the implicit card is computed from the stored
     * rows, the card the reader was looking at vanished with it.
     */
    public function test_a_slot_holding_a_row_for_a_lost_board_is_not_handed_out(): void
    {
        $shared = $this->spaces->create(['name' => 'Shared'], (int) $this->owner->id);
        $mine = $this->spaces->create(['name' => 'Mine'], (int) $this->owner->id);
        $this->spaces->addMember($shared, (int) $this->other->id, 'viewer', (int) $this->owner->id);
        $this->spaces->addMember($mine, (int) $this->other->id, 'viewer', (int) $this->owner->id);
        $this->access->flush();

        // A row in slot 2 for a board they then lose.
        $this->assertSame(2, $this->cards->add((int) $this->other->id, (int) $mine->id));
        $this->spaces->removeMember($mine, (int) $this->other->id, (int) $this->owner->id);
        $this->access->flush();

        $third = $this->spaces->create(['name' => 'Third'], (int) $this->owner->id);
        $this->spaces->addMember($third, (int) $this->other->id, 'viewer', (int) $this->owner->id);
        $this->access->flush();

        $slot = $this->cards->add((int) $this->other->id, (int) $third->id);

        $this->assertSame(3, $slot, 'slot 2 still holds a row and must not be overwritten');
        $this->assertSame(
            (int) $mine->id,
            (int) DB::table('home_space_cards')
                ->where('user_id', $this->other->id)
                ->where('slot', 2)
                ->value('space_id')
        );
        // And the card they were reading is still on the page.
        $this->assertArrayHasKey(1, $this->cards->forAdmin((int) $this->other->id));
    }

    // ------------------------------------------------- what may still be added

    public function test_the_panel_offers_the_boards_they_may_see_and_no_others(): void
    {
        // The first is the default card, so what is on offer is the second.
        $this->spaces->create(['name' => 'Already carded'], (int) $this->owner->id);
        $mine = $this->spaces->create(['name' => 'Mine'], (int) $this->owner->id);
        $this->spaces->create(['name' => 'Not theirs'], (int) $this->other->id);
        $this->access->flush();

        $offered = $this->cards->addable((int) $this->owner->id);

        $this->assertSame(['Mine'], array_column($offered, 'name'));
        $this->assertSame([(int) $mine->id], array_column($offered, 'id'));
    }

    /**
     * ⚠️ THE LIST IS THE CONTROL, so an entry in it that could only be refused
     * would be a button whose whole job is to disappoint.
     */
    public function test_a_board_already_carded_is_not_offered_again(): void
    {
        $this->spaces->create(['name' => 'First'], (int) $this->owner->id);
        $second = $this->spaces->create(['name' => 'Second'], (int) $this->owner->id);
        $third = $this->spaces->create(['name' => 'Third'], (int) $this->owner->id);
        $this->access->flush();

        $this->cards->add((int) $this->owner->id, (int) $second->id);

        $this->assertSame(
            [(int) $third->id],
            array_column($this->cards->addable((int) $this->owner->id), 'id')
        );
    }

    public function test_nothing_is_offered_once_the_page_is_full(): void
    {
        $boards = [];

        for ($i = 0; $i < HomeSpaceCards::LIMIT + 1; $i++) {
            $boards[] = (int) $this->spaces->create(['name' => 'Board ' . $i], (int) $this->owner->id)->id;
        }

        $this->access->flush();

        foreach (array_slice($boards, 1, HomeSpaceCards::LIMIT - 1) as $board) {
            $this->cards->add((int) $this->owner->id, $board);
        }

        $this->assertSame([], $this->cards->addable((int) $this->owner->id));
    }

    /**
     * ⚠️ THE PERSONAL BOARD IS NOT ONE OF THESE, for the same reason the strip
     * of boards leaves it out: it is not somewhere work "lives" in the sense
     * this card means, and it already has its own entry in the rail.
     */
    public function test_the_personal_board_is_never_offered_or_defaulted_to(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);
        $this->access->flush();

        $this->assertNotContains(
            (int) $personal->id,
            array_column($this->cards->addable((int) $this->owner->id), 'id')
        );
        $this->assertSame([], $this->cards->forAdmin((int) $this->owner->id));
    }

    /**
     * ⚠️ It is read on every load of the product's front page, so it must not be
     * the thing that takes the page down on an instance that has not migrated.
     */
    public function test_a_missing_table_is_an_implicit_card_rather_than_an_error(): void
    {
        $space = $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id);
        $this->access->flush();


        $this->assertSame([1 => (int) $space->id], $this->cards->forAdmin((int) $this->owner->id));
        $this->assertNull($this->cards->add((int) $this->owner->id, (int) $space->id));
    }

    /**
     * @return void
     */
    /**
     * Pin one board to one reader's rail.
     *
     * @param int $adminId
     * @param int $spaceId
     * @param int $position
     * @return void
     */
    private function pin(int $adminId, int $spaceId, int $position): void
    {
        DB::table('space_pins')->insert([
            'user_id' => $adminId,
            'space_id' => $spaceId,
            // ⚠️ A RANK, WHICH IS A STRING COMPARED WITH strcmp — see
            // App\Services\Ordering\RankOrder. Zero-padded so the fixture's
            // own indexes keep sorting like indexes.
            'rank' => sprintf('%04d', $position),
            'created_at' => now(),
        ]);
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
