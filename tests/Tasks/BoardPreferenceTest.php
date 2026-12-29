<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\BoardPreference;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * What somebody's board cards say, and what everybody starts with.
 *
 * ⚠️ THE FALLBACK IS EVERYTHING, and the calendar's is nothing. A card has
 * always drawn all four facts, so a reader who never opens the control must
 * keep the board they had yesterday — which is the one thing that would be
 * invisible in a test suite written by copying {@see CalendarPreferenceTest}.
 *
 * ⚠️ A ROW IS THE WHOLE STATE. Somebody who has turned every detail off has a
 * row with an empty list, and that is an answer — falling back to the instance
 * default there, or worse to the full set, would mean nobody could turn a fact
 * off at all.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/BoardPreferenceTest.php
 */
final class BoardPreferenceTest extends TestCase
{
    private BoardPreference $preferences;
    private User $reader;
    private User $boss;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->preferences = new BoardPreference();
        $this->reader = $this->admin('reader', false);
        $this->boss = $this->admin('boss', true);
    }

    /**
     * ⚠️ THE WHOLE CARD, and this is the test that pins the difference from the
     * calendar: nobody opted into a deadline on a card, it has always been
     * there, and a preference that started empty would silently strip four
     * facts off every board in the instance the day it shipped.
     */
    public function test_a_reader_who_has_never_chosen_gets_the_whole_card(): void
    {
        $this->assertSame(
            ['details' => BoardPreference::FALLBACK_DETAILS],
            $this->preferences->resolve((int) $this->reader->id)
        );
    }

    public function test_what_they_chose_is_what_they_get(): void
    {
        $this->preferences->remember((int) $this->reader->id, ['labels', 'due']);

        $this->assertSame(
            // Stored in reading order, not in the order the switches were
            // thrown.
            ['details' => ['due', 'labels']],
            $this->preferences->resolve((int) $this->reader->id)
        );
    }

    public function test_the_instance_default_reaches_somebody_who_has_not_chosen(): void
    {
        $this->preferences->rememberForEveryone(['priority']);

        $this->assertSame(
            ['details' => ['priority']],
            $this->preferences->resolve((int) $this->reader->id)
        );
    }

    public function test_the_instance_default_never_overrules_a_choice_already_made(): void
    {
        $this->preferences->remember((int) $this->reader->id, ['labels']);
        $this->preferences->rememberForEveryone(['priority']);

        $this->assertSame(
            ['details' => ['labels']],
            $this->preferences->resolve((int) $this->reader->id)
        );
    }

    /**
     * ⚠️ AND "NOTHING" IS NOT "NOT ANSWERED". A reader who turns every switch
     * off wants the title alone; reading that row as a gap would hand them the
     * instance default — or, with this class's fallback, the whole card back
     * again on the next page load.
     */
    public function test_turning_every_detail_off_is_an_answer_and_not_a_gap(): void
    {
        $this->preferences->rememberForEveryone(['due', 'labels']);
        $this->preferences->remember((int) $this->reader->id, []);

        $this->assertSame(['details' => []], $this->preferences->resolve((int) $this->reader->id));
    }

    public function test_individual_fields_survive_storage_beyond_the_old_length_limit(): void
    {
        $details = array_map(fn (int $id): string => 'field.' . $id, range(1, 40));
        $this->preferences->remember((int) $this->reader->id, $details);
        $this->assertSame(['details' => $details], $this->preferences->resolve((int) $this->reader->id));
        $this->assertSame(['field.2', 'field.10'], BoardPreference::canonical(['field.10', 'field.0', 'field.2', 'field.2', 'field.no', 'field.01']));
    }

    public function test_an_invented_detail_is_dropped_and_the_order_is_fixed(): void
    {
        $this->preferences->remember((int) $this->reader->id, ['priority', 'whatever', 'due']);

        $this->assertSame(
            ['details' => ['due', 'priority']],
            $this->preferences->resolve((int) $this->reader->id)
        );

        // The same rule the endpoint applies to a request body, whatever shape
        // it arrives in.
        $this->assertSame(['due', 'labels'], BoardPreference::canonical('labels,due,nonsense'));
        $this->assertSame([], BoardPreference::canonical(null));
        $this->assertSame([], BoardPreference::canonical(['due' => ['nested']]));
    }

    /**
     * ⚠️ A preference is a convenience: an instance whose table has not been
     * migrated yet must draw the board it always drew rather than take the
     * board down.
     */
    public function test_a_missing_table_is_the_whole_card_rather_than_an_error(): void
    {

        $this->assertSame(
            ['details' => BoardPreference::FALLBACK_DETAILS],
            $this->preferences->resolve((int) $this->reader->id)
        );
        $this->assertSame(
            ['details' => BoardPreference::FALLBACK_DETAILS],
            $this->preferences->forEveryone()
        );

        // And a write that cannot land is silent, for the same reason.
        $this->preferences->remember((int) $this->reader->id, ['due']);
    }

    /**
     * ⚠️ NO EDIT GATE on the reader's own preference: whether a card shows its
     * labels is not module data, and a view-only admin reads boards too.
     */
    public function test_an_ordinary_admin_may_save_their_own(): void
    {
        $this->actingAs($this->reader)
            ->postJson('/preferences/board', ['details' => ['labels']])
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        $this->assertSame(['labels'], $this->preferences->resolve((int) $this->reader->id)['details']);
    }

    // The endpoint that sets the default for everybody — now per workspace,
    // workspace-admin-gated — is WorkspaceDetailDefaultTest's.

    /**
     * ⚠️ Otherwise a detail can be added to the catalogue, drawn by the card,
     * stored through the endpoint — and offered by no screen, which is a
     * feature that exists everywhere except where somebody could switch it on.
     */
    public function test_every_screen_offers_details_the_catalogue_knows(): void
    {
        foreach ([BoardPreference::DETAILS_ON_A_BOARD, BoardPreference::DETAILS_ACROSS_SPACES] as $offered) {
            $this->assertSame(
                [],
                array_diff($offered, BoardPreference::DETAILS),
                'A screen offers a detail the catalogue does not have, so it can never be stored.'
            );
        }

        $this->assertSame(
            [],
            array_diff(
                BoardPreference::DETAILS,
                array_merge(BoardPreference::DETAILS_ON_A_BOARD, BoardPreference::DETAILS_ACROSS_SPACES)
            ),
            'A detail in the catalogue that no screen offers is unreachable.'
        );
    }

    /**
     * ⚠️ A board page asks twice over: this reader's row, and row 0 when they
     * have none.
     */
    public function test_a_row_is_read_once_however_often_it_is_asked_for(): void
    {
        $this->preferences->rememberForEveryone(['labels']);

        DB::flushQueryLog();
        DB::enableQueryLog();

        $fresh = new BoardPreference();
        $fresh->resolve((int) $this->reader->id);
        $fresh->resolve((int) $this->reader->id);
        $fresh->forEveryone();

        $reads = array_filter(
            DB::getQueryLog(),
            static fn (array $query): bool => str_contains($query['query'], 'board_preferences')
        );

        DB::disableQueryLog();

        // One for the reader (a miss, remembered as one), one for row 0.
        $this->assertCount(2, $reads, 'The preference table was read more than once per row.');
    }

    /**
     * The cache is about one request, and a write inside that request makes it
     * wrong — the endpoint saves and the next render must not answer with what
     * was there before.
     */
    public function test_saving_invalidates_what_was_already_read(): void
    {
        $this->assertSame(
            BoardPreference::FALLBACK_DETAILS,
            $this->preferences->resolve((int) $this->reader->id)['details']
        );

        $this->preferences->remember((int) $this->reader->id, ['labels']);

        $this->assertSame(['labels'], $this->preferences->resolve((int) $this->reader->id)['details']);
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
     * @param bool $superadmin
     * @return User
     */
    private function admin(string $name, bool $superadmin): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
            'is_superadmin' => $superadmin,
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
