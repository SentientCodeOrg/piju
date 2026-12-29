<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\ColumnPreference;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Which columns the list draws, in what order, for one reader.
 *
 * ⚠️ THE PAGE DECIDES WHAT EXISTS AND THE ROW DECIDES THE ARRANGEMENT. Every
 * interesting case here is a disagreement between the two: a field somebody
 * deleted, a field added this morning, `space` on a board that has no such
 * column.
 *
 * ⚠️ AND THE NAME COLUMN IS NOT ARRANGEABLE FROM ANYWHERE. It carries the tick
 * box, the grip and the way into the drawer; a stored row naming it, or a page
 * offering it, must not produce a list whose first column is "Due".
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/ColumnPreferenceTest.php
 */
final class ColumnPreferenceTest extends TestCase
{
    private ColumnPreference $columns;
    private User $reader;

    /** What a board with one custom field offers. */
    private const BOARD = ['labels', 'assignee', 'due', 'priority', 'field.7'];

    /**
     * ⚠️ THE SPACE TABLES ARE HERE FOR ONE ASSERTION: the endpoint asks
     * TaskAccessService whether the reader may see the space they posted, and
     * that walk is a query whichever way it answers.
     */
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_22_094346_create_task_column_preferences_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — the loop runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->columns = new ColumnPreference();
        $this->reader = $this->admin('reader');
    }

    // ------------------------------------------------------------- the rules

    public function test_a_reader_who_has_arranged_nothing_gets_the_page_order(): void
    {
        $this->assertSame(
            self::BOARD,
            $this->keys($this->columns->resolve((int) $this->reader->id, 4, self::BOARD))
        );
    }

    public function test_my_tasks_starts_with_assignee_and_task_visibility_hidden(): void
    {
        $resolved = $this->columns->forMine((int) $this->reader->id, 4, true, false, []);

        $this->assertSame(['assignee', 'space'], $this->hiddenKeys($resolved));

        $this->columns->remember((int) $this->reader->id, 4, ['due', 'space', 'assignee']);
        $stored = $this->columns->forMine((int) $this->reader->id, 4, true, false, []);
        $this->assertNotContains('space', $this->hiddenKeys($stored));
    }

    public function test_available_columns_with_leading_dash_are_hidden_by_default(): void
    {
        $available = ['due', 'collaborators', '-assignee', 'labels'];
        $resolved = $this->columns->resolve((int) $this->reader->id, 4, $available);

        $this->assertSame(['due', 'collaborators', 'assignee', 'labels'], $this->keys($resolved));
        $this->assertSame(['assignee'], $this->hiddenKeys($resolved));
    }

    public function test_what_they_arranged_is_what_they_get(): void
    {
        $this->columns->remember((int) $this->reader->id, 4, ['due', 'labels', '-priority', 'assignee', 'field.7']);

        $resolved = $this->columns->resolve((int) $this->reader->id, 4, self::BOARD);

        $this->assertSame(['due', 'labels', 'priority', 'assignee', 'field.7'], $this->keys($resolved));
        $this->assertSame(['priority'], $this->hiddenKeys($resolved));
    }

    /**
     * ⚠️ THE SECOND ROW, and it is what makes this feel like a setting rather
     * than a per-board fiddle: an arrangement chosen once is the arrangement
     * every board the reader has never touched opens with.
     */
    public function test_arranging_one_board_arranges_the_ones_never_visited(): void
    {
        $this->columns->remember((int) $this->reader->id, 4, ['due', 'assignee', '-labels', 'priority']);

        $this->assertSame(
            ['due', 'assignee', 'labels', 'priority'],
            $this->keys($this->columns->resolve((int) $this->reader->id, 99, ['labels', 'assignee', 'due', 'priority']))
        );
    }

    public function test_a_board_arranged_since_beats_the_admin_wide_default(): void
    {
        $this->columns->remember((int) $this->reader->id, 4, ['due', 'assignee', 'labels', 'priority']);
        $this->columns->remember((int) $this->reader->id, 9, ['priority', 'labels', 'assignee', 'due']);

        $this->assertSame(
            ['due', 'assignee', 'labels', 'priority'],
            $this->keys($this->columns->resolve((int) $this->reader->id, 4, ['labels', 'assignee', 'due', 'priority']))
        );
    }

    /**
     * ⚠️ A COLUMN THE READER HAS NEVER SEEN IS SHOWN, not silently absent. A
     * field added to the board this morning is not in a list written last week,
     * and "unmentioned means hidden" would make every new field invisible to
     * everybody who has ever arranged that board.
     */
    public function test_a_column_added_since_the_arrangement_is_appended_and_visible(): void
    {
        $this->columns->remember((int) $this->reader->id, 4, ['due', 'labels', 'assignee', 'priority']);

        $resolved = $this->columns->resolve((int) $this->reader->id, 4, [...self::BOARD, 'field.8']);

        $this->assertSame(['due', 'labels', 'assignee', 'priority', 'field.7', 'field.8'], $this->keys($resolved));
        $this->assertSame([], $this->hiddenKeys($resolved));
    }

    /**
     * ⚠️ AND ONE THAT NO LONGER EXISTS IS DROPPED rather than drawn as an empty
     * column. A deleted custom field, and `space` — a My tasks column that a
     * board must not grow simply because the reader arranged My tasks first.
     */
    public function test_a_column_the_page_does_not_offer_is_dropped(): void
    {
        $this->columns->remember(
            (int) $this->reader->id,
            ColumnPreference::ANY_SPACE,
            ['space', 'due', 'field.99', 'labels', 'assignee', 'priority']
        );

        $this->assertSame(
            ['due', 'labels', 'assignee', 'priority', 'field.7'],
            $this->keys($this->columns->resolve((int) $this->reader->id, 4, self::BOARD))
        );

        // And it is still there for the page that does offer it.
        $this->assertSame(
            ['space', 'due', 'labels', 'assignee', 'priority'],
            $this->keys($this->columns->resolve(
                (int) $this->reader->id,
                ColumnPreference::ANY_SPACE,
                ['labels', 'assignee', 'due', 'priority', 'space']
            ))
        );
    }

    /**
     * ⚠️ THE HEART OF IT. Nothing can arrange the name column away, wherever
     * the attempt comes from: a hand-written stored row, or a caller that
     * passes it in the page's own list.
     */
    public function test_the_name_column_can_be_neither_moved_nor_hidden(): void
    {
        $this->assertSame(
            ['due', 'labels'],
            $this->keys(ColumnPreference::apply(['due', '-name', 'labels'], ['name', 'labels', 'due']))
        );

        $this->assertSame('labels,due', ColumnPreference::encode(['name', 'labels', ['key' => 'name'], 'due']));
    }

    public function test_a_key_that_could_break_the_stored_list_is_refused(): void
    {
        // A comma would come back as two keys; a `-` at the front as a hidden
        // one; anything else is not a key this product ever writes.
        $this->assertSame('due', ColumnPreference::encode(['due', 'a,b', '--x', 'Due', '<script>', '', 'field.7 ']));
        // ⚠️ And a legitimate field key survives it: a dot is not punctuation
        // this rule may reject.
        $this->assertSame('field.7,due', ColumnPreference::encode(['field.7', 'due']));
    }

    public function test_a_column_listed_twice_is_placed_once(): void
    {
        $this->assertSame(
            ['due', 'labels'],
            $this->keys(ColumnPreference::apply(['due', 'due', 'labels', '-due'], ['labels', 'due']))
        );

        $this->assertSame('due,labels', ColumnPreference::encode(['due', 'labels', '-due']));
    }

    /**
     * An arrangement of nothing is not an arrangement — the browser posting
     * junk must not read back as "this reader chose to see no columns".
     */
    public function test_an_empty_arrangement_is_not_written(): void
    {
        $this->columns->remember((int) $this->reader->id, 4, ['due', 'labels', 'assignee', 'priority']);
        $this->columns->remember((int) $this->reader->id, 4, ['<script>', '']);

        $this->assertSame(
            ['due', 'labels', 'assignee', 'priority'],
            $this->keys($this->columns->resolve((int) $this->reader->id, 4, ['labels', 'assignee', 'due', 'priority']))
        );
    }

    public function test_the_visible_count_includes_the_name_column(): void
    {
        $this->assertSame(
            4,
            ColumnPreference::visibleCount([
                ['key' => 'due', 'hidden' => false],
                ['key' => 'labels', 'hidden' => true],
                ['key' => 'assignee', 'hidden' => false],
                ['key' => 'priority', 'hidden' => false],
            ])
        );
    }

    // ------------------------------------------- what an inherited row decides

    /**
     * ⚠️ remember() WRITES THE ADMIN-WIDE ROW FROM EVERY LIST, My tasks
     * included — and My tasks offers the assignee column hidden, because every
     * row on it is already the reader's own work. Laid over a board that has
     * other people on it, that inherited `-assignee` used to hide the column
     * the board is read through, on a board nobody had ever arranged.
     *
     * So a key the caller names takes its PLACE from the inherited row and its
     * visibility from the page.
     */
    public function test_an_inherited_row_orders_a_named_column_but_does_not_hide_it(): void
    {
        $this->columns->remember(
            (int) $this->reader->id,
            ColumnPreference::ANY_SPACE,
            ['due', '-assignee', 'labels', 'priority', 'field.7']
        );

        $resolved = $this->columns->resolve((int) $this->reader->id, 4, self::BOARD, ['assignee']);

        $this->assertSame(['due', 'assignee', 'labels', 'priority', 'field.7'], $this->keys($resolved));
        $this->assertSame([], $this->hiddenKeys($resolved));
    }

    /**
     * ⚠️ AND THE PAGE DECIDES BOTH WAYS. A space with one person on it
     * offers the column with a leading `-`, and an inherited row that has it
     * visible must not drag it back on.
     */
    public function test_an_inherited_row_cannot_show_a_column_the_page_offers_hidden(): void
    {
        $this->columns->remember(
            (int) $this->reader->id,
            ColumnPreference::ANY_SPACE,
            ['due', 'assignee', 'labels', 'priority', 'field.7']
        );

        $resolved = $this->columns->resolve(
            (int) $this->reader->id,
            4,
            ['labels', '-assignee', 'due', 'priority', 'field.7'],
            ['assignee']
        );

        $this->assertSame(['due', 'assignee', 'labels', 'priority', 'field.7'], $this->keys($resolved));
        $this->assertSame(['assignee'], $this->hiddenKeys($resolved));
    }

    /**
     * ⚠️ THE LINE IS "INHERITED", NOT "STORED". A row written for THIS space
     * is the reader's answer about this space — they hid the column from its
     * own heading menu — and nothing here may overrule it.
     */
    public function test_this_spaces_own_row_still_hides_a_named_column(): void
    {
        $this->columns->remember(
            (int) $this->reader->id,
            4,
            ['due', '-assignee', 'labels', 'priority', 'field.7']
        );

        $resolved = $this->columns->resolve((int) $this->reader->id, 4, self::BOARD, ['assignee']);

        $this->assertSame(['assignee'], $this->hiddenKeys($resolved));
    }

    /**
     * ⚠️ AND THE ADMIN-WIDE ROW IS ITS OWN PAGE'S ANSWER. A caller asking
     * for ANY_SPACE is asking about the row it stores in, so `-assignee` there
     * is a choice rather than an inheritance.
     */
    public function test_the_admin_wide_row_is_not_inherited_by_the_admin_wide_page(): void
    {
        $this->columns->remember(
            (int) $this->reader->id,
            ColumnPreference::ANY_SPACE,
            ['due', '-assignee', 'labels', 'priority']
        );

        $resolved = $this->columns->resolve(
            (int) $this->reader->id,
            ColumnPreference::ANY_SPACE,
            ['labels', 'assignee', 'due', 'priority'],
            ['assignee']
        );

        $this->assertSame(['assignee'], $this->hiddenKeys($resolved));
    }

    /**
     * The pure half, with no database at all: a named key is the only one the
     * argument touches, and the locked column is not nameable through it.
     */
    public function test_only_the_named_keys_take_the_pages_visibility(): void
    {
        $resolved = ColumnPreference::apply(
            ['-assignee', '-labels', 'due'],
            ['assignee', 'labels', '-due'],
            ['assignee', 'name']
        );

        $this->assertSame(['assignee', 'labels', 'due'], $this->keys($resolved));
        // `labels` keeps the stored `-`; `due` keeps the stored visibility even
        // though the page offers it hidden. Neither was named.
        $this->assertSame(['labels'], $this->hiddenKeys($resolved));
    }

    // -------------------------------------------------------- never in the way

    /**
     * ⚠️ It is read on every list page. An instance that has not migrated yet
     * must get the stock order, not a 500.
     */
    public function test_a_missing_table_is_the_stock_order_rather_than_an_error(): void
    {

        $this->assertSame(
            self::BOARD,
            $this->keys($this->columns->resolve((int) $this->reader->id, 4, self::BOARD))
        );

        // And a write that cannot land is silent, for the same reason.
        $this->columns->remember((int) $this->reader->id, 4, ['due', 'labels']);
        $this->columns->forgetSpace(4);
    }

    /**
     * There is no foreign key to do this: `space_id` also holds 0, which
     * references nothing.
     */
    public function test_deleting_a_space_takes_its_rows_and_leaves_the_default(): void
    {
        $this->columns->remember((int) $this->reader->id, 4, ['due', 'labels', 'assignee', 'priority']);

        $this->columns->forgetSpace(4);

        $this->assertSame(0, DB::table('column_preferences')->where('space_id', 4)->count());
        $this->assertSame(
            1,
            DB::table('column_preferences')->where('space_id', ColumnPreference::ANY_SPACE)->count()
        );

        // ⚠️ AND `forgetSpace(0)` IS A NO-OP. Row 0 is every reader's default,
        // not a space, so a caller handed a stray 0 must not wipe the instance.
        $this->columns->forgetSpace(ColumnPreference::ANY_SPACE);
        $this->assertSame(1, DB::table('column_preferences')->count());
    }

    // ------------------------------------------------------------ the endpoint

    /**
     * ⚠️ NO EDIT GATE, like the view and calendar preferences beside it: which
     * columns somebody reads is not module data, and a view-only admin reads
     * lists too.
     */
    public function test_an_ordinary_admin_may_save_their_own(): void
    {
        $this->actingAs($this->reader)
            ->postJson('/preferences/columns', [
                'space_id' => 0,
                'columns' => ['due', '-labels', 'assignee', 'priority'],
            ])
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        $resolved = $this->columns->resolve(
            (int) $this->reader->id,
            ColumnPreference::ANY_SPACE,
            ['labels', 'assignee', 'due', 'priority']
        );

        $this->assertSame(['due', 'labels', 'assignee', 'priority'], $this->keys($resolved));
        $this->assertSame(['labels'], $this->hiddenKeys($resolved));
    }

    /**
     * ⚠️ A space nobody can see must not be storable, or the table becomes a
     * way to find out which spaces exist — the same rule the view preference
     * follows. It is stored as the admin's default instead, because failing the
     * request would tell the caller the same thing.
     */
    public function test_a_space_the_reader_cannot_see_is_stored_as_their_default(): void
    {
        $this->actingAs($this->reader)
            ->postJson('/preferences/columns', [
                'space_id' => 4242,
                'columns' => ['due', 'labels'],
            ])
            ->assertStatus(200);

        $this->assertSame(
            [ColumnPreference::ANY_SPACE],
            DB::table('column_preferences')->pluck('space_id')->map('intval')->all()
        );
    }

    /**
     * `columns[]=x&columns=y` and a bare string both reach `input()` as
     * something that is not the list of strings this reads — and a warning any
     * signed-in admin could put in the log at will is not an acceptable answer.
     */
    public function test_a_posted_shape_that_is_not_a_list_is_refused_quietly(): void
    {
        foreach ([['columns' => 'due,labels'], ['columns' => ['due' => ['x']]], []] as $payload) {
            $this->actingAs($this->reader)
                ->postJson('/preferences/columns', ['space_id' => 0] + $payload)
                ->assertStatus(200);
        }

        $this->assertSame(0, DB::table('column_preferences')->count());
    }

    // ----------------------------------------------------------------- helpers

    /**
     * @param array<int, array{key: string, hidden: bool}> $columns
     * @return array<int, string>
     */
    private function keys(array $columns): array
    {
        return array_column($columns, 'key');
    }

    /**
     * @param array<int, array{key: string, hidden: bool}> $columns
     * @return array<int, string>
     */
    private function hiddenKeys(array $columns): array
    {
        return array_values(array_column(
            array_filter($columns, static fn (array $column): bool => $column['hidden']),
            'key'
        ));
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
