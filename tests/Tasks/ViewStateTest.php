<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\SpaceFilters;
use App\Services\ViewState;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * What one reader last had on screen in one view of one board.
 *
 * ⚠️ EVERY INTERESTING CASE HERE IS THE SAME DISAGREEMENT: did this request say
 * what it wants, or is it asking to be reminded? Get that wrong in one
 * direction and a pasted link shows the recipient their own board; get it wrong
 * in the other and the toolbar cannot remove a filter, because every control
 * that clears one lands on a URL that means "remind me".
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/ViewStateTest.php
 */
final class ViewStateTest extends TestCase
{
    private ViewState $states;
    private User $reader;

    /**
     * ⚠️ THE SPACE TABLES ARE NOT OPTIONAL HERE, unlike the column preference's
     * fixture where they are there for one assertion. This table states a
     * foreign key on `task_spaces`, so a row cannot be written without one.
     */
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_24_185006_create_task_view_states_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — the loop runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->states = new ViewState();
        $this->reader = $this->admin('reader');
        $this->space(4, 'Fundraising');
        $this->space(9, 'Volunteers');
    }

    // ------------------------------------------------- said, or asking to be told

    public function test_a_request_naming_nothing_is_answered_from_storage(): void
    {
        $this->states->remember($this->id(), 4, 'list', ['assignee' => 'me', 'sort' => 'due']);

        $this->assertSame(
            ['view' => 'list', 'assignee' => 'me', 'sort' => 'due'],
            $this->states->resolve($this->id(), 4, 'list', ['view' => 'list'])
        );
    }

    /**
     * ⚠️ THE PROPERTY THE WHOLE DESIGN RESTS ON. A link somebody pastes into a
     * chat has to render what its sender saw, on an account with a board of its
     * own remembered — or the URL has stopped being the truth.
     */
    public function test_a_request_naming_one_thing_is_answered_literally(): void
    {
        $this->states->remember($this->id(), 4, 'list', ['assignee' => 'me', 'priority' => 'high']);

        $this->assertSame(
            ['view' => 'list', 'sort' => 'title'],
            $this->states->resolve($this->id(), 4, 'list', ['view' => 'list', 'sort' => 'title'])
        );
    }

    /**
     * ⚠️ PRESENCE, NOT VALUE. `?assignee=` with nothing after it is a reader
     * choosing "Anyone" from the panel — the shape the filter form submits for
     * every control nobody touched. Testing the value would make the empty
     * option unable to clear anything.
     */
    public function test_a_parameter_present_but_empty_still_counts_as_having_said_so(): void
    {
        $this->states->remember($this->id(), 4, 'list', ['assignee' => 'me']);

        $this->assertSame(
            ['assignee' => ''],
            $this->states->resolve($this->id(), 4, 'list', ['assignee' => ''])
        );
    }

    /**
     * ⚠️ THE ONE THING A URL COULD NOT SAY BY SAYING NOTHING. Clearing every
     * filter on a board with no order leaves an empty URL, which is the one
     * that means "remind me" — so Clear would be undone by its own page load.
     */
    public function test_the_reset_marker_means_the_empty_state_and_is_not_stored(): void
    {
        $this->states->remember($this->id(), 4, 'board', ['label' => '3']);

        $this->assertSame(
            [ViewState::RESET => '1'],
            $this->states->resolve($this->id(), 4, 'board', [ViewState::RESET => '1'])
        );

        $this->states->remember($this->id(), 4, 'board', [ViewState::RESET => '1']);

        $this->assertSame('', $this->stored(4, 'board'));
    }

    /**
     * ⚠️ AND AN EMPTY ROW IS NOT THE SAME AS NO ROW. "I cleared them" has to
     * survive the next visit, or Clear is a one-page effect.
     */
    public function test_a_cleared_board_stays_cleared_on_the_next_bare_visit(): void
    {
        $this->states->remember($this->id(), 4, 'board', ['label' => '3']);
        $this->states->remember($this->id(), 4, 'board', []);

        $this->assertSame([], $this->states->resolve($this->id(), 4, 'board', []));
    }

    // ------------------------------------------------------------ kept apart

    /**
     * ⚠️ THE BUG THIS CLASS EXISTS FOR. An order chosen in the list used to
     * follow the reader onto the board, because the switcher carried it.
     */
    public function test_each_view_of_a_board_keeps_its_own_answer(): void
    {
        $this->states->remember($this->id(), 4, 'list', ['sort' => 'due', 'assignee' => 'me']);
        $this->states->remember($this->id(), 4, 'board', ['group' => 'assignee']);

        // Alphabetical, because that is how the row is spelled — see
        // ViewState::canonical(), and the test just below that pins it.
        $this->assertSame(['assignee' => 'me', 'sort' => 'due'], $this->states->resolve($this->id(), 4, 'list', []));
        $this->assertSame(['group' => 'assignee'], $this->states->resolve($this->id(), 4, 'board', []));
    }

    public function test_each_board_keeps_its_own_answer(): void
    {
        $this->states->remember($this->id(), 4, 'list', ['priority' => 'high']);

        $this->assertSame([], $this->states->resolve($this->id(), 9, 'list', []));
    }

    public function test_each_reader_keeps_their_own_answer(): void
    {
        $other = $this->admin('other');
        $this->states->remember($this->id(), 4, 'list', ['assignee' => 'me']);

        $this->assertSame([], $this->states->resolve((int) $other->id, 4, 'list', []));
    }

    /**
     * ⚠️ NO CROSS-BOARD DEFAULT, deliberately — unlike the view and column
     * preferences, which both keep a `space_id = 0` row. A filter names a label
     * or a custom field and both belong to one board, so carrying one across
     * would narrow a board that has never heard of it.
     */
    public function test_a_board_opened_for_the_first_time_opens_unfiltered(): void
    {
        $this->states->remember($this->id(), 4, 'list', ['label' => '7', 'field' => '12']);

        $this->assertSame([], $this->states->resolve($this->id(), 9, 'list', []));
        $this->assertSame(0, DB::table('view_states')->where('space_id', 0)->count());
    }

    // ---------------------------------------------------- what rides through

    /**
     * ⚠️ THE CALENDAR'S WINDOW IS NOT THIS CLASS'S BUSINESS, and it travels in
     * the same query string. Stepping to next week names no filter, so the
     * stored state has to merge UNDER the request rather than replace it — or
     * the step lands back on today.
     */
    public function test_a_parameter_this_class_does_not_own_survives_the_restore(): void
    {
        $this->states->remember($this->id(), 4, 'calendar', ['assignee' => 'me']);

        $this->assertSame(
            ['view' => 'calendar', 'cal' => 'week', 'week' => '2026-08-24', 'assignee' => 'me'],
            $this->states->resolve($this->id(), 4, 'calendar', [
                'view' => 'calendar',
                'cal' => 'week',
                'week' => '2026-08-24',
            ])
        );
    }

    public function test_the_calendar_window_alone_does_not_count_as_having_said_something(): void
    {
        $this->assertFalse(ViewState::isExplicit(['view' => 'calendar', 'cal' => 'month', 'month' => '2026-08']));
        $this->assertFalse(ViewState::isExplicit([]));
        $this->assertTrue(ViewState::isExplicit(['sort' => 'due']));
    }

    /**
     * ⚠️ A ROW WRITTEN BY AN OLDER VERSION OF THIS CLASS, OR BY HAND, MUST NOT
     * BE ABLE TO STEER THE PAGE. `view` in particular: a stored `?view=board`
     * would send a reader to a screen they did not ask for, from a table whose
     * whole job is to be invisible.
     */
    public function test_a_stored_parameter_this_class_does_not_own_is_ignored_on_the_way_out(): void
    {
        DB::table('view_states')->insert([
            'user_id' => $this->id(),
            'space_id' => 4,
            'view' => 'list',
            'state' => 'view=board&scope=created&assignee=me',
        ]);

        $this->assertSame(['assignee' => 'me'], $this->states->resolve($this->id(), 4, 'list', []));
    }

    // -------------------------------------------------------- what is written

    public function test_only_the_parameters_this_class_owns_reach_the_row(): void
    {
        $this->states->remember($this->id(), 4, 'list', [
            'view' => 'board',
            'cal' => 'week',
            'scope' => 'created',
            ViewState::RESET => '1',
            'sort' => 'due',
            'assignee' => 'me',
        ]);

        $this->assertSame('assignee=me&sort=due', $this->stored(4, 'list'));
    }

    /**
     * ⚠️ SORTED BY KEY, so the same board stored twice is the same string —
     * readable in a database client, comparable in a test, and not ordered by
     * whichever control the reader happened to press last.
     */
    public function test_the_same_state_is_spelled_the_same_way_whatever_order_it_arrives_in(): void
    {
        $this->assertSame(
            ViewState::canonical(['sort' => 'due', 'assignee' => 'me', 'q' => 'grant']),
            ViewState::canonical(['q' => 'grant', 'assignee' => 'me', 'sort' => 'due'])
        );
    }

    /**
     * ⚠️ `?sort[]=due` makes the value an array, which http_build_query() would
     * nest into a string that parses back into something no reader can produce
     * and every ::from() would then have to defend against.
     */
    public function test_a_value_that_is_not_a_scalar_is_dropped(): void
    {
        $this->assertSame('assignee=me', ViewState::canonical(['sort' => ['due'], 'assignee' => 'me']));
    }

    public function test_a_view_the_space_page_cannot_render_is_not_stored(): void
    {
        $this->states->remember($this->id(), 4, 'trash', ['assignee' => 'me']);
        $this->states->remember($this->id(), 4, 'files', ['assignee' => 'me']);

        $this->assertSame(0, DB::table('view_states')->count());
    }

    public function test_forgetting_a_space_drops_every_reader_and_every_view_of_it(): void
    {
        $this->states->remember($this->id(), 4, 'list', ['assignee' => 'me']);
        $this->states->remember($this->id(), 4, 'board', ['sort' => 'due']);
        $this->states->remember($this->id(), 9, 'list', ['sort' => 'title']);

        $this->states->forgetSpace(4);

        $this->assertSame([9], DB::table('view_states')->pluck('space_id')->map('intval')->all());
    }

    // --------------------------------------------------- the shared vocabulary

    /**
     * ⚠️ THE ONE THING THIS FILE IS REALLY GUARDING. ViewState has to know the
     * filter parameters BEFORE a SpaceFilters exists to ask, so it states them
     * a second time — and a filter added there and not here is one that is
     * silently never remembered. That failure is invisible on every screen:
     * the filter works, it just never comes back.
     */
    public function test_every_filter_spacefilters_carries_is_one_this_class_remembers(): void
    {
        $carried = array_keys(SpaceFilters::from([])->toArray());

        $this->assertSame(
            [],
            array_diff($carried, ViewState::PARAMS),
            'SpaceFilters carries a parameter ViewState does not remember. Add it to ViewState::PARAMS.'
        );
    }

    /**
     * And the other way round: everything in PARAMS is either a filter or one
     * of the two this class adds. A key here that nothing produces is a key
     * that quietly makes a URL count as "the reader has said what they want".
     */
    public function test_this_class_remembers_nothing_that_is_not_a_filter_or_the_order(): void
    {
        $carried = array_keys(SpaceFilters::from([])->toArray());

        $this->assertSame(['sort', 'group'], array_values(array_diff(ViewState::PARAMS, $carried)));
    }

    // ---------------------------------------------------------- the empty URL

    /**
     * ⚠️ EVERY CONTROL ON THE TOOLBAR GOES THROUGH THIS. A chip turning itself
     * off on an unsorted board lands on nothing left to carry, and nothing is
     * the URL that means "remind me".
     */
    public function test_a_state_that_came_out_empty_says_so_out_loud(): void
    {
        $this->assertSame('?' . ViewState::RESET . '=1', ViewState::query([]));
        $this->assertSame('?' . ViewState::RESET . '=1', ViewState::query(['view' => null, 'sort' => '']));
    }

    /**
     * ⚠️ "NO STATE LEFT", NOT "NO PARAMETERS LEFT" — this asserted the second
     * and the browser found the difference. Clearing the filters on an unsorted
     * LIST leaves `?view=list`: one parameter, so an emptiness check is
     * satisfied and stays quiet, but `view` is not state — so the resolver read
     * that URL as naming none and handed the filters straight back. The ✕ was
     * undone by its own page load, on every view but the board.
     */
    public function test_a_url_carrying_only_the_view_still_says_the_empty_state(): void
    {
        $this->assertSame('?view=list&' . ViewState::RESET . '=1', ViewState::query(['view' => 'list']));
        $this->assertSame(
            '?view=calendar&cal=week&' . ViewState::RESET . '=1',
            ViewState::query(['view' => 'calendar', 'cal' => 'week'])
        );

        // And one real filter is enough to make it explicit on its own.
        $this->assertSame('?view=list&assignee=me', ViewState::query(['view' => 'list', 'assignee' => 'me']));
    }

    public function test_the_filter_sets_own_query_string_says_it_too(): void
    {
        $this->assertSame('?' . ViewState::RESET . '=1', SpaceFilters::from([])->toQuery());
        $this->assertTrue(ViewState::isExplicit($this->parse(SpaceFilters::from([])->toQuery())));
    }

    // ------------------------------------------------------------- the endpoint

    /**
     * ⚠️ NO EDIT GATE, like every preference beside it: how somebody narrows a
     * board is not module data, and a view-only admin narrows boards too.
     */
    public function test_an_ordinary_admin_may_save_their_own(): void
    {
        DB::table('space_members')->insert([
            'space_id' => 4,
            'user_id' => $this->id(),
            'role' => 'viewer',
        ]);

        $this->actingAs($this->reader)
            ->postJson('/preferences/view-state', [
                'space_id' => 4,
                'view' => 'list',
                'state' => 'assignee=me&sort=due',
            ])
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        $this->assertSame('assignee=me&sort=due', $this->stored(4, 'list'));
    }

    /**
     * ⚠️ AND A BOARD NOBODY CAN SEE IS NOT WRITTEN AT ALL — unlike the view
     * preference, which stores an unreadable id as the admin-wide default.
     * There is no such default here, so an unreadable board has nowhere to go.
     * The request still succeeds: failing it would tell the caller which boards
     * exist, which is the thing the check is for.
     */
    public function test_a_board_the_reader_cannot_see_is_not_stored(): void
    {
        $this->actingAs($this->reader)
            ->postJson('/preferences/view-state', [
                'space_id' => 9,
                'view' => 'list',
                'state' => 'assignee=me',
            ])
            ->assertStatus(200);

        $this->assertSame(0, DB::table('view_states')->count());
    }

    /**
     * `state[]=x` reaches `input()` as an array, and casting one raises "Array
     * to string conversion" — a warning any signed-in admin could put in the
     * log at will.
     */
    public function test_a_posted_shape_that_is_not_a_string_is_refused_quietly(): void
    {
        DB::table('space_members')->insert([
            'space_id' => 4,
            'user_id' => $this->id(),
            'role' => 'viewer',
        ]);

        foreach ([['state' => ['assignee' => 'me']], ['view' => ['list']], []] as $payload) {
            $this->actingAs($this->reader)
                ->postJson('/preferences/view-state', ['space_id' => 4, 'view' => 'list'] + $payload)
                ->assertStatus(200);
        }

        // The first two are the empty state for a real view, which IS stored;
        // the third names no view at all and is not.
        $this->assertSame('', $this->stored(4, 'list'));
    }

    // ----------------------------------------------------------------- helpers

    /**
     * @return int
     */
    private function id(): int
    {
        return (int) $this->reader->id;
    }

    /**
     * @param int $spaceId
     * @param string $view
     * @return string|null
     */
    private function stored(int $spaceId, string $view): ?string
    {
        $value = DB::table('view_states')
            ->where('user_id', $this->id())
            ->where('space_id', $spaceId)
            ->where('view', $view)
            ->value('state');

        return $value === null ? null : (string) $value;
    }

    /**
     * @param string $query A '?'-prefixed query string.
     * @return array<string, mixed>
     */
    private function parse(string $query): array
    {
        $parsed = [];
        parse_str(ltrim($query, '?'), $parsed);

        return $parsed;
    }

    /**
     * @param int $id
     * @param string $name
     * @return void
     */
    private function space(int $id, string $name): void
    {
        DB::table('spaces')->insert([
            'id' => $id,
            'name' => $name,
            'visibility' => 'private',
        ]);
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
     * @return User
     */
    private function admin(string $name): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
            'is_superadmin' => false,
        ]);

        // The module gate the route group carries. Not edit: the point of the
        // reader's own endpoint is that view-level rights are enough.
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
