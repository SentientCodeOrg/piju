<?php

namespace Tests\Feature;

use App\Http\Middleware\IdempotentWrite;
use App\Models\User;
use App\Services\HomeCardPreference;
use App\Services\HomeScreen;
use App\Services\HomeSpaceCards;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * `home.arrange` / `home.reset` over `POST /api/v1/tasks/commands` — the
 * server half of a synced desktop Home, batch 2 of
 * dev-docs/2026-09-22-desktop-home-layout.md.
 *
 * ⚠️ THE PAYLOAD IS THE WHOLE ARRANGEMENT, EVERY TIME, LIKE THE WEB'S OWN
 * `POST /preferences/home` — {@see \App\Services\HomeCardPreference::remember()}'s
 * own docblock states the rule; this file is scoped to what is NEW about the
 * command transport rather than re-proving {@see \Tests\Tasks\OverviewPageTest}'s
 * ground:
 *
 *   - `home.arrange` and `home.reset` share {@see \App\Services\HomeScreen::arrange()}
 *     and `reset()` with the web's own controller, so a save made through
 *     either transport is visible to the other;
 *   - a replayed command is recognised by its idempotency key and runs once;
 *   - this transport never decides whether a space card shows: a live one it
 *     leaves out is kept, and a mark it sends is read as the stored one, so a
 *     stale queued save cannot hide, delete or resurrect a card whose slot
 *     has since been reused.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/HomeCommandApiTest.php
 */
final class HomeCommandApiTest extends TestCase
{
    use BuildsTaskSchema, CallsTheApi;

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

        $this->owner = $this->admin('owner');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    private function arrange(array $stacks, string $id = 'c1', array $extraHeaders = []): TestResponse
    {
        return $this->postJson('/api/v1/tasks/commands', [
            'commands' => [
                ['id' => $id, 'type' => 'home.arrange', 'args' => ['stacks' => $stacks]],
            ],
        ], $this->headers($extraHeaders));
    }

    private function reset(string $id = 'c1'): TestResponse
    {
        return $this->postJson('/api/v1/tasks/commands', [
            'commands' => [
                ['id' => $id, 'type' => 'home.reset', 'args' => []],
            ],
        ], $this->headers());
    }

    private function storedCards(): ?string
    {
        return DB::table('home_preferences')->where('user_id', $this->owner->id)->value('cards');
    }

    /**
     * A slot with a row, the way `HomeSpaceCards::add()` would leave one.
     */
    private function spaceCardRow(int $slot, int $spaceId): void
    {
        DB::table('home_space_cards')->insert([
            'user_id' => (int) $this->owner->id,
            'space_id' => $spaceId,
            'slot' => $slot,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    public function test_desktop_home_extras_use_the_web_shapes_and_save_link_preferences(): void
    {
        $before = $this->getJson('/api/v1/home/extras', $this->headers());
        $before->assertOk()->assertJsonStructure(['links' => ['links'], 'customise' => ['linksAddable'], 'badges' => ['state', 'more']]);
        // The day sheet's subline fallback (Today put away): the meetings left, present even when null, and not the headline's `summary`.
        $this->assertArrayHasKey('agenda', $before->json());
        $this->assertNull($before->json('agenda'), 'no meetings today, so nothing to say');

        $this->postJson('/api/v1/home/links', ['links' => ['agenda', '-week', 'list']],
            $this->headers(['X-Idempotency-Key' => 'home-links-desktop-test']))->assertOk();
        $this->assertSame('agenda,-week,list', DB::table('home_preferences')->where('user_id', $this->owner->id)->value('links'));

        $after = $this->getJson('/api/v1/home/extras', $this->headers());
        $after->assertOk();
        $this->assertContains('agenda', array_column($after->json('links.links'), 'key'));
        $this->assertContains('week', array_column($after->json('links.off'), 'key'));
    }

    /**
     * The desktop's Customise can only restore what extras sends, and the
     * streak card is not built while it is put away: extras builds it anyway.
     */
    public function test_desktop_home_extras_carry_the_streak_card_even_while_it_is_put_away(): void
    {
        DB::table('home_preferences')->insert([
            'user_id' => (int) $this->owner->id,
            'cards' => 'today_plan,-badges|blocked|notes,files|assigned,mentions',
            'updated_at' => now(),
        ]);

        $extras = $this->getJson('/api/v1/home/extras', $this->headers());

        $extras->assertOk()->assertJsonStructure(['badges' => ['state', 'more']]);
        $this->assertSame('badges', $extras->json('badges.card'));
    }

    // ------------------------------------------------------------ the act

    public function test_an_arrangement_stores_and_answers_arranged_true(): void
    {
        $response = $this->arrange([['today_plan', 'badges'], ['blocked'], [], []]);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertTrue($response->json('results.0.data.arranged'));
        $this->assertSame('today_plan,badges|blocked||', $this->storedCards());
    }

    /**
     * ⚠️ `remember()` REFUSES A PAYLOAD THAT ENCODES TO NOTHING, AND THE
     * ANSWER SAYS SO — `arranged: false`, read back rather than trusted from
     * the argument, the same reason `space.pin` reads `pinned` back.
     */
    public function test_an_arrangement_that_stores_nothing_answers_arranged_false(): void
    {
        $response = $this->arrange([[], []]);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertFalse($response->json('results.0.data.arranged'));
        $this->assertNull($this->storedCards());
    }

    /**
     * ⚠️ A RETRY IS RECOGNISED, NOT MERELY HARMLESS. The offline outbox
     * retries a whole batch under the same `X-Idempotency-Key`, and the
     * second POST must answer the first response without running the handler
     * again. An upsert would hide a second run, so the stored string is
     * changed between the two: a handler that ran again would put it back.
     */
    public function test_a_retried_arrangement_is_replayed_not_run_again(): void
    {
        $key = bin2hex(random_bytes(9));
        $stacks = [['today_plan'], ['blocked'], [], []];

        $first = $this->arrange($stacks, 'c1', [IdempotentWrite::HEADER => $key]);
        $first->assertOk();
        $this->assertNull($first->headers->get(IdempotentWrite::REPLAY_HEADER));

        DB::table('home_preferences')->where('user_id', $this->owner->id)->update(['cards' => 'badges|blocked||']);

        $second = $this->arrange($stacks, 'c1', [IdempotentWrite::HEADER => $key]);
        $second->assertOk();
        $this->assertSame('1', $second->headers->get(IdempotentWrite::REPLAY_HEADER));
        $this->assertSame($first->getContent(), $second->getContent());
        $this->assertSame('badges|blocked||', $this->storedCards(), 'the retry ran the handler a second time');
        $this->assertSame(1, DB::table('home_preferences')->where('user_id', $this->owner->id)->count());
    }

    // -------------------------------------------------------- the drop rule

    /**
     * ⚠️ THE NEW RULE: A LIVE SPACE CARD NOT MENTIONED AT ALL IS KEPT. This is
     * the desktop's own reason — it cannot draw every card the web can, so it
     * carries them forward bare rather than drawing them, and a save that
     * merely does not mention one must not read as "take it away", or a stale
     * desktop save would delete a board the web added since.
     */
    public function test_an_arrangement_that_omits_a_live_space_card_keeps_its_row(): void
    {
        $this->spaceCardRow(1, $this->spaceId);

        $this->arrange([['today_plan'], ['blocked'], [], []])->assertOk();

        $this->assertSame(
            1,
            DB::table('home_space_cards')->where('slot', 1)->count(),
            'a card the arrangement never mentioned was dropped anyway'
        );
    }

    /**
     * ⚠️ A STALE MARK, AND A SLOT SINCE REUSED. The web took space2 off (row
     * deleted, `-space2` stored); the desktop pulled that and queued a save
     * offline; the web then added another board, which `add()` put into slot
     * 2 and lifted the mark. The desktop's `-space2` now names that NEW board
     * — and used to hide it and delete its row.
     */
    public function test_a_stale_mark_does_not_remove_the_board_added_into_its_slot(): void
    {
        $other = (int) $this->spaces->create(['name' => 'Launch'], (int) $this->owner->id)->id;
        $this->access->flush();
        $this->spaceCardRow(1, $this->spaceId);
        DB::table('home_preferences')->insert([
            'user_id' => (int) $this->owner->id,
            'cards' => 'today_plan,space1,-space2|blocked||',
            'updated_at' => now(),
        ]);

        // What HomeController::addSpaceCard() does.
        $slot = app(HomeSpaceCards::class)->add((int) $this->owner->id, $other, true);
        $this->assertSame(2, $slot);
        app(HomeCardPreference::class)->unhide(
            (int) $this->owner->id,
            'space2',
            HomeScreen::resolvedCards((int) $this->owner->id)
        );
        $this->assertSame('today_plan,space1,space2|blocked||', $this->storedCards());

        $this->arrange([['today_plan', 'space1', '-space2'], ['blocked'], [], []])->assertOk();

        $this->assertSame(
            $other,
            (int) DB::table('home_space_cards')->where('user_id', $this->owner->id)->where('slot', 2)->value('space_id'),
            'a stale -space2 deleted the board added into slot 2 since'
        );
        $this->assertSame('today_plan,space1,space2|blocked||', $this->storedCards());
    }

    /**
     * The reverse: a stale BARE name after the web removed the card. With no
     * other mark left, lifting it made `$settled` false and the default card
     * came straight back.
     */
    public function test_a_stale_bare_name_does_not_bring_a_removed_card_back(): void
    {
        DB::table('home_preferences')->insert([
            'user_id' => (int) $this->owner->id,
            'cards' => 'today_plan,-space1|blocked||',
            'updated_at' => now(),
        ]);

        $this->arrange([['blocked', 'space1'], ['today_plan'], [], []])->assertOk();

        $this->assertSame('blocked,-space1|today_plan||', $this->storedCards(), 'the order is honoured, the visibility is not');
        $this->assertSame([], app(HomeSpaceCards::class)->forAdmin((int) $this->owner->id, HomeScreen::removedSpaceCardNames((int) $this->owner->id) !== []));
    }

    // --------------------------------------------------------- and the reset

    public function test_reset_clears_both_tables(): void
    {
        $this->spaceCardRow(1, $this->spaceId);
        $this->arrange([['today_plan'], ['blocked'], [], []])->assertOk();

        $response = $this->reset();

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertSame([], $response->json('results.0.data'));
        $this->assertSame(0, DB::table('home_preferences')->where('user_id', $this->owner->id)->count());
        $this->assertSame(0, DB::table('home_space_cards')->where('user_id', $this->owner->id)->count());
    }

    public function test_reset_is_idempotent_under_replay(): void
    {
        $this->reset()->assertOk();

        $response = $this->reset();

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
    }

    // -------------------------------------------------------------- refusals

    /**
     * ⚠️ SHAPE AND SIZE, READ OFF THE SAME `stackRules()` THE WEB USES. More
     * stacks than the page ever draws is not an arrangement this product could
     * have produced.
     */
    public function test_too_many_stacks_is_refused(): void
    {
        $response = $this->arrange([[], [], [], [], []]);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('invalid_args', $response->json('results.0.error.code'));
    }

    /**
     * ⚠️ A PERSON-SCOPED WRITE, SCOPED BY THE ACTOR ALONE. Two readers saving
     * an arrangement leave two independent rows.
     */
    public function test_an_arrangement_is_this_readers_own(): void
    {
        $other = $this->admin('colleague');
        $this->access->flush();

        DB::table('home_preferences')->insert([
            'user_id' => (int) $other->id,
            'cards' => 'badges|blocked||',
            'updated_at' => now(),
        ]);

        $this->arrange([['today_plan'], ['blocked'], [], []])->assertOk();

        $this->assertSame(
            'badges|blocked||',
            DB::table('home_preferences')->where('user_id', $other->id)->value('cards'),
            'the other reader\'s row was touched'
        );
    }
}
