<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\BoardPreference;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * What a board card says, and the contract three files read it through.
 *
 * ⚠️ CONVERTED AT THE FLIP (`GET /spaces/{space}` now answers Inertia — see
 * `tests/Tasks/BoardPageReactTest.php`'s class docblock). `getContent()` on
 * this route is the document shell alone: React draws the card client-side,
 * so `data-fact`/`is-empty`/`data-repeats`/`data-details`/
 * `tasks-card-detail-menu` — every one of them a Blade-rendered DOM detail —
 * are simply absent from a PHPUnit response now, pass or fail, and asserting
 * their literal strings would either always fail (honest) or, worse, always
 * pass if the assertion were softened, which is the exact trap
 * `wave2-brief.md` warns about.
 *
 * What survives is the WIRE behind those facts:
 *  - a card with no answer for a fact ships no key for it at all
 *    (`MineTaskRow`'s "omitted on the ordinary/absent value" convention);
 *  - a card that answers a fact ships the raw value, and for the due chip
 *    also `dueDateDisplay` (board rows only) — the exact `d/m/Y` string a
 *    card would have printed;
 *  - "does this task repeat" is a board-wide `repeats: number[]` of ids,
 *    never a per-row flag;
 *  - the reader's own card-details choice is `cardDetails`, the catalogue is
 *    `cardDetailChoices`, and the superadmin-only "for everyone" sentence is
 *    `cardEveryone` — all three board-only, which is what makes "the picker
 *    is the board's alone" a key-presence question instead of a DOM search.
 *
 * ⚠️ WHICH `data-fact` NAMES EXIST IN THE MARKUP, AND WHETHER AN UNANSWERED
 * ONE WEARS `is-empty`, HAS NO PROP BEHIND IT AT ALL — that is pure
 * client-side rendering with nothing on the wire to pin. It is already
 * covered, exactly, by `packages/ui/__tests__/app/mine/MineCard.test.tsx`
 * (`draws data-fact on all nine fact nodes on a fully bare task, every one
 * hidden` and `un-hides exactly the facts a task answers, and none of the
 * others`) — see this file's own methods for the file:line detail.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=w2c php vendor/bin/phpunit tests/Tasks/BoardCardFactsViewTest.php
 */
final class BoardCardFactsViewTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskService $tasks;

    private User $owner;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        // ⚠️ NOTHING TO DROP AND RECREATE HERE ANY MORE. This dropped
        // `board_preferences` and then required the migration that rebuilt it,
        // because the trait's list left the table out for every other file —
        // and the extraction took the second half away, leaving a fixture that
        // deleted the one table this file exists to write to. The stored
        // preference went nowhere (`write()` swallows the failure, by design)
        // and the board drew the fallback, so the test read as "the reader's
        // choice is ignored". The baseline migration owns the table now.

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();

        // One card with an answer to everything, one with an answer to nothing.
        $this->tasks->create($this->spaceId, [
            'title' => 'Book the venue',
            'due_date' => '2026-08-20',
            'priority' => 'urgent',
            'assigned_to' => (int) $this->owner->id,
        ], (int) $this->owner->id);

        $this->tasks->create($this->spaceId, [
            'title' => 'Pull last year folder',
        ], (int) $this->owner->id);
    }

    /**
     * ⚠️ PREMISE DIED WITH THE BLADE PAGE, ENTIRELY — no key on the wire
     * says "this card carries a `priority`/`repeat`/`subtasks`/`due`/
     * `assignee`/`labels`/`approval` marker at all"; a card's markup is drawn
     * client-side from `MineTaskRow`'s raw fields, and which DOM node wears
     * which `data-fact` name is a fact about `MineCard.tsx`'s JSX, not about
     * anything Inertia ships. There is no structural stand-in to convert to.
     *
     * Covered, exactly, by
     * `packages/ui/__tests__/app/mine/MineCard.test.tsx:181-190`
     * ("draws data-fact on all nine fact nodes on a fully bare task, every
     * one hidden"), which renders the component and reads every `data-fact`
     * node off it by name.
     */
    public function test_every_fact_a_card_can_say_is_named_in_the_markup(): void
    {
        $this->markTestSkipped(
            'The Blade card is gone; `data-fact` is a client-rendered DOM detail with no prop behind it. '
            . 'Covered by packages/ui/__tests__/app/mine/MineCard.test.tsx:181-190.'
        );
    }

    /**
     * ⚠️ RE-PREMISED. "Drawn AND marked empty" was a DOM claim
     * (`class="is-empty" data-fact="…"`) this response can no longer make —
     * React draws that client-side, from exactly the absence this now checks
     * for, and is already proven by
     * `packages/ui/__tests__/app/mine/MineCard.test.tsx:181-190,201-219`
     * (a bare task hides every fact node; only the facts a task answers
     * un-hide). What is left for THIS test to own is the half a browser test
     * cannot see at all: that the WIRE never leaks an answer for a fact
     * nobody gave one for, which is what lets the drawer treat an absent key
     * as "empty" without a round trip.
     */
    public function test_a_card_with_no_answers_draws_them_all_and_marks_them_empty(): void
    {
        $task = $this->rowFor('Pull last year folder');

        foreach (['dueDate', 'dueTime', 'assignedTo', 'labelIds', 'mineLabelIds', 'priority', 'subtasksCount', 'completedSubtasksCount', 'approvalStatus'] as $key) {
            $this->assertArrayNotHasKey(
                $key,
                $task,
                "a fact nobody answered must not ship a `{$key}` key — the omission IS the unanswered state a card marks is-empty."
            );
        }

        $this->assertNotContains(
            $task['id'],
            $this->boardProps()['repeats'],
            'a task that does not repeat must not be named in `repeats`.'
        );
    }

    /**
     * ⚠️ RE-PREMISED, the same way as the test above: "marks none of them
     * empty" was a DOM claim; what a structural test can still pin is that an
     * ANSWERED fact ships its real value, unformatted where the client
     * formats it and — for the due chip on a board row — already formatted
     * server-side, per `AGENTS.md`'s `HostClock` rule.
     */
    public function test_a_card_with_answers_marks_none_of_them_empty(): void
    {
        $task = $this->rowFor('Book the venue');

        $this->assertSame('urgent', $task['priority'] ?? null, 'the urgent chip reads `priority` directly.');
        $this->assertSame('2026-08-20', $task['dueDate'] ?? null);
        $this->assertSame((int) $this->owner->id, $task['assignedTo'] ?? null);

        // The words, not just the box: the deadline is said the way a person
        // would say it — card.blade.php's own `d/m/Y`, formatted server-side.
        $this->assertSame('20/08/2026', $task['dueDateDisplay'] ?? null);
    }

    /**
     * ⚠️ ALWAYS ON THE WIRE, `[]` INCLUDED. `repeats` is a board-wide list of
     * ids rather than a per-row flag, so "does not repeat" is this task's id
     * being absent from it — the structural twin of `data-repeats="0"` always
     * being written rather than omitted.
     */
    public function test_a_card_says_whether_it_repeats_even_when_it_does_not(): void
    {
        $task = $this->rowFor('Book the venue');

        $this->assertIsArray($this->boardProps()['repeats'], 'the board must always carry a `repeats` list, whether or not anything is in it.');
        $this->assertNotContains($task['id'], $this->boardProps()['repeats']);
    }

    /**
     * ⚠️ THE READER'S OWN CHOICE now lives in `cardDetails`
     * (`SpaceController.php:1155`), resolved from `BoardPreference`. Ticking a
     * switch rewrites exactly that column, which is why it costs no round
     * trip — unchanged by the flip, only where it rides the wire.
     */
    public function test_the_board_carries_what_this_reader_chose(): void
    {
        // Nobody has chosen: the card as it has always been drawn. Read from
        // the catalogue rather than spelled out, so adding a detail is one
        // edit rather than one edit and a test nobody expected to touch.
        $this->assertSame(BoardPreference::FALLBACK_DETAILS, $this->boardProps()['cardDetails']);

        app(BoardPreference::class)->remember((int) $this->owner->id, ['due']);

        $this->assertSame(['due'], $this->boardProps()['cardDetails']);
    }

    /**
     * ⚠️ A SPACE'S BOARD OFFERS ALL FOUR, so it carries nothing for the other
     * screen — `cardEveryone` is the superadmin-only "for everyone" sentence,
     * `[]` for anybody else (`SpaceController.php:1159`), and this owner is
     * not a superadmin.
     */
    public function test_a_board_that_offers_everything_carries_nothing_for_anybody_else(): void
    {
        $this->assertSame([], $this->boardProps()['cardEveryone']);
    }

    /**
     * ⚠️ THE PICKER IS THE BOARD'S, and only the board's — `cardDetailChoices`
     * (and `cardDetails`/`cardEveryone` beside it) are keys `MineWire` ships
     * on a board response alone; the same reason `wave2-brief.md` names this
     * file for: "which facts does this card show" now lives there rather than
     * in a `tasks-card-detail-menu` DOM node.
     */
    public function test_the_card_details_picker_is_drawn_on_the_board_alone(): void
    {
        $this->assertArrayHasKey('cardDetailChoices', $this->boardProps());

        $listProps = $this->props(['view' => 'list']);

        $this->assertArrayNotHasKey('cardDetailChoices', $listProps, 'the list draws no card-details picker at all.');
        $this->assertArrayNotHasKey('cardDetails', $listProps);
        $this->assertArrayNotHasKey('cardEveryone', $listProps);
    }

    /**
     * @param string $title
     * @return array<string, mixed> The one row's own props entry.
     */
    private function rowFor(string $title): array
    {
        foreach ($this->boardProps()['tasks'] as $task) {
            if ($task['title'] === $title) {
                return $task;
            }
        }

        $this->fail('No card on this board is called ' . $title . '.');
    }

    /**
     * @return array<string, mixed>
     */
    private function boardProps(): array
    {
        return $this->props(['view' => 'board']);
    }

    /**
     * @param array<string, string> $query
     * @return array<string, mixed>
     */
    private function props(array $query): array
    {
        return $this->page($query)->inertiaProps();
    }

    /**
     * @param array<string, string> $query
     * @return TestResponse
     */
    private function page(array $query): TestResponse
    {
        return $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?' . http_build_query($query))
            ->assertOk();
    }
}
