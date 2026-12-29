<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskSpacePins;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * `space.pin` — the tenth command, and the first that is not about a task.
 *
 * ⚠️ THE FEED HAS SENT `pins` SINCE PHASE 4 AND THE PHONE COULD NOT MAKE ONE.
 * Pinning is a `POST` on the web and every command in the registry was `task.*`,
 * so a device could read this reader's rail, filter Home by it, and offer no
 * control that changed it — a list with a lock on it. That asymmetry is what
 * this command closes, and these tests are about the two halves agreeing: what
 * the command writes is what the next sync sends back.
 *
 * ⚠️ AND IT IS THE TENTH, WHICH IS WHY REPLAY IS TESTED FIRST.
 * {@see \App\Services\Api\TaskCommand}'s docblock puts idempotency-under-replay
 * on every command as a requirement rather than an observation, and names the
 * tenth specifically. The offline outbox retries a whole batch, so every command
 * before a failure runs twice — a pin that toggled would end where it started.
 */
final class ApiSpacePinTest extends TestCase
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


    private function pin(int $spaceId, bool $pinned, string $id = 'c1'): TestResponse
    {
        return $this->postJson('/api/v1/tasks/commands', [
            'commands' => [
                ['id' => $id, 'type' => 'space.pin', 'args' => ['space_id' => $spaceId, 'pinned' => $pinned]],
            ],
        ], $this->headers());
    }


    private function pinnedIds(): array
    {
        return array_map(
            static fn (array $row): int => (int) $row['space_id'],
            $this->sync()->assertOk()->json('pins')
        );
    }

    // ------------------------------------------------------------ the act

    public function test_a_pin_made_over_the_api_comes_back_in_the_next_feed(): void
    {
        $this->assertSame([], $this->pinnedIds(), 'the fixture must start with an empty rail');

        $response = $this->pin($this->spaceId, true);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertSame($this->spaceId, $response->json('results.0.data.space_id'));
        $this->assertTrue($response->json('results.0.data.pinned'));

        $this->assertSame([$this->spaceId], $this->pinnedIds());
    }

    /**
     * ⚠️ ABSENCE IS THE TOMBSTONE, here as everywhere else in this feed. A pin
     * has no `deleted_at` — the row is made and unmade — so an unpin is
     * delivered by the board simply not being in the whole set the next pull
     * carries. A client that merged `pins` instead of replacing them would
     * never see an unpin at all.
     */
    public function test_an_unpin_is_delivered_by_the_board_leaving_the_set(): void
    {
        $this->pin($this->spaceId, true)->assertOk();
        $this->assertSame([$this->spaceId], $this->pinnedIds());

        $this->pin($this->spaceId, false)->assertOk();

        $this->assertSame([], $this->pinnedIds());
    }

    /**
     * ⚠️ THE REQUIREMENT ON THE TENTH COMMAND, TESTED RATHER THAN ASSERTED IN A
     * DOCBLOCK. The outbox retries a batch WHOLE, so this is not a hypothetical
     * — it is what happens every time a reply is lost.
     */
    public function test_pinning_twice_leaves_one_pin_and_not_two(): void
    {
        $this->pin($this->spaceId, true)->assertOk();
        $this->pin($this->spaceId, true)->assertOk();

        $this->assertSame(
            1,
            (int) DB::table('space_pins')
                ->where('user_id', (int) $this->owner->id)
                ->where('space_id', $this->spaceId)
                ->count()
        );
        $this->assertSame([$this->spaceId], $this->pinnedIds());
    }

    public function test_unpinning_something_that_was_never_pinned_is_not_an_error(): void
    {
        $response = $this->pin($this->spaceId, false);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertFalse($response->json('results.0.data.pinned'));
    }

    /**
     * ⚠️ READ BACK, NOT ECHOED. `pin()` returns quietly when the board is
     * already in the rail, so a handler that answered with its own payload
     * would report a state it had not checked.
     */
    public function test_the_answer_is_the_state_the_rail_is_actually_in(): void
    {
        $this->pin($this->spaceId, true)->assertOk();

        $this->assertTrue($this->pin($this->spaceId, true)->json('results.0.data.pinned'));
    }

    // -------------------------------------------------------- the refusals

    /**
     * ⚠️ 404, NOT 403, AND THAT IS THE WEB'S OWN RULE. `TaskCommand::space()`
     * resolves through `Space::visibleTo()`, so a board this reader cannot see
     * is a row that does not exist as far as this answer is concerned —
     * otherwise a phone could walk the id space asking which numbers are real
     * boards belonging to somebody else.
     */
    public function test_pinning_a_board_the_reader_cannot_see_is_a_not_found(): void
    {
        $stranger = $this->admin('stranger');
        $this->access->flush();

        $theirs = (int) $this->spaces->create(['name' => 'Theirs'], (int) $stranger->id)->id;
        $this->access->flush();

        $response = $this->pin($theirs, true);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('not_found', $response->json('results.0.error.code'));
        $this->assertSame(404, $response->json('results.0.error.http_status'));
    }

    /**
     * ⚠️ THE RAIL'S OWN RULES, ANSWERED AS THE WEB ANSWERS THEM. A personal
     * board already has a rail entry above the pins, so a row for it would draw
     * the same board twice — `TaskSpacePins::pin()` refuses it, and the command
     * endpoint maps that refusal to a 422 `rule_violation` without the handler
     * knowing the rule exists.
     */
    public function test_a_personal_board_is_refused_by_the_rail_and_not_by_this_handler(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);
        $this->access->flush();

        $response = $this->pin((int) $personal->id, true);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('rule_violation', $response->json('results.0.error.code'));
        $this->assertSame(422, $response->json('results.0.error.http_status'));
    }

    public function test_a_full_rail_refuses_the_thirteenth_board(): void
    {
        $pins = app(TaskSpacePins::class);

        for ($n = 0; $n < TaskSpacePins::LIMIT; $n++) {
            $id = (int) $this->spaces->create(['name' => 'Board ' . $n], (int) $this->owner->id)->id;
            $this->access->flush();
            $pins->pin($id, (int) $this->owner->id);
        }

        $response = $this->pin($this->spaceId, true);

        $response->assertOk();
        $this->assertSame('rule_violation', $response->json('results.0.error.code'));
    }

    /**
     * ⚠️ `pinned` IS REQUIRED, AND A MISSING ONE IS NOT "PIN IT". The command
     * says which state it wants; a default would be guessing at the only thing
     * the command is for.
     */
    public function test_a_command_that_does_not_say_which_state_it_wants_is_refused(): void
    {
        $response = $this->postJson('/api/v1/tasks/commands', [
            'commands' => [
                ['id' => 'c1', 'type' => 'space.pin', 'args' => ['space_id' => $this->spaceId]],
            ],
        ], $this->headers());

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame('invalid_args', $response->json('results.0.error.code'));
    }

    // ------------------------------------------------------------- scoping

    /**
     * ⚠️ `space_pins` CARRIES A `user_id` AND NO `tenant_id`, so row-level
     * security filters nothing about it and every read has to say whose rail it
     * wants. This plants a second person's pin on the same board and asserts it
     * is neither read nor removed.
     */
    public function test_a_pin_is_this_readers_own_and_leaves_everybody_elses_alone(): void
    {
        $colleague = $this->admin('colleague');
        $this->access->flush();

        app(TaskSpacePins::class)->pin($this->spaceId, (int) $this->owner->id);

        DB::table('space_pins')->insert([
            'user_id' => (int) $colleague->id,
            'space_id' => $this->spaceId,
            'rank' => 'm',
            'created_at' => now(),
        ]);

        $this->pin($this->spaceId, false)->assertOk();

        $this->assertSame([], $this->pinnedIds(), 'the reader unpinned their own');
        $this->assertSame(
            1,
            (int) DB::table('space_pins')->where('user_id', (int) $colleague->id)->count(),
            'and took somebody else\'s pin with it'
        );
    }

    /**
     * ⚠️ IT IS A WRITE, SO IT IS GATED ON `WRITE`. A read-only device may pull
     * the rail and may not rearrange it — the same split the sync feed and the
     * command endpoint have had since they were written.
     */
    public function test_a_read_only_token_may_not_pin(): void
    {
        $token = $this->owner->createToken('read-only', [DeviceTokens::READ])->plainTextToken;

        $this->postJson('/api/v1/tasks/commands', [
            'commands' => [
                ['id' => 'c1', 'type' => 'space.pin', 'args' => ['space_id' => $this->spaceId, 'pinned' => true]],
            ],
        ], ['Authorization' => 'Bearer ' . $token])->assertForbidden();
    }

    /**
     * ⚠️ IT MAY NOT BE NAMED BY A `temp_id`, and the envelope refuses it rather
     * than the handler. Only a command that MINTS a task may carry one, and a
     * board is never minted by a batch — a temp id substituted into `space_id`
     * would be a task's id read as a board's.
     */
    public function test_it_cannot_be_given_a_temp_id(): void
    {
        $this->postJson('/api/v1/tasks/commands', [
            'commands' => [
                [
                    'id' => 'c1',
                    'type' => 'space.pin',
                    'temp_id' => 'draft-a',
                    'args' => ['space_id' => $this->spaceId, 'pinned' => true, 'client_token' => 'tok-1'],
                ],
            ],
        ], $this->headers())->assertStatus(422);
    }
}
