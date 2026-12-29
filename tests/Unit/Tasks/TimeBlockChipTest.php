<?php

namespace Tests\Unit\Tasks;

use App\Models\TimeBlock;
use App\Services\TimeBlockChip;
use PHPUnit\Framework\TestCase;

/**
 * What a time block looks like once it is on the grid.
 *
 * ⚠️ NO CONTAINER, NO DATABASE. {@see TimeBlockChip::from()} is pure — the
 * title is handed in rather than resolved — and a plain `new TimeBlock()`
 * plus `forceFill()` reads and casts attributes without touching a
 * connection, so this can run under bare PHPUnit exactly as
 * {@see \Tests\Unit\Tasks\DurationLabelTest} and
 * {@see \Tests\Unit\Tasks\CalendarSpansTest} do. The rendered markup — the
 * partial's branch, `data-block-id`, the absence of `data-task-id` — is
 * {@see \SentientOS\Tests\Tasks\TimeBlockAgendaViewTest}'s job, which needs a
 * view engine this harness does not boot.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/TimeBlockChipTest.php
 */
final class TimeBlockChipTest extends TestCase
{
    /**
     * @param array<string, mixed> $attributes
     * @return TimeBlock
     */
    private function block(array $attributes = []): TimeBlock
    {
        $attributes += [
            'id' => 42,
            'user_id' => 1,
            'task_id' => null,
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '09:00:00',
            'duration_minutes' => 30,
            'completed_at' => null,
        ];

        // ⚠️ `completed_at` IS SET SEPARATELY, THROUGH THE RAW ATTRIBUTE
        // ARRAY, AND ONLY WHEN NOT NULL. `TimeBlock::$casts` gives it a
        // bare `datetime` — no `:Y-m-d` suffix, unlike `block_date` — and
        // Eloquent's SET path for a plain `datetime` cast always ends in
        // `fromDateTime()->format($this->getDateFormat())`, which resolves
        // the format from the CONNECTION when the model declares none of its
        // own. A container-less harness has no connection to resolve, so
        // `forceFill()` with a non-null value here throws — this class stays
        // pure and never queries, but the MODEL underneath it still carries
        // that general Eloquent behaviour. Writing it straight into the raw
        // attribute bag skips the setter entirely; reading it back still
        // works because `asDateTime()`'s `Y-m-d`-only branch does not touch
        // the connection either.
        $completedAt = $attributes['completed_at'];
        unset($attributes['completed_at']);

        $block = new TimeBlock();
        $block->forceFill($attributes);

        if ($completedAt !== null) {
            $block->setRawAttributes($block->getAttributes() + ['completed_at' => $completedAt], true);
        }

        return $block;
    }

    public function test_the_chip_carries_no_task_id_and_its_own_block_id(): void
    {
        $chip = TimeBlockChip::from($this->block(), 'Email triage');

        $this->assertNull($chip['id']);
        $this->assertSame(42, $chip['block_id']);
        $this->assertFalse($chip['can_edit']);
        $this->assertNull($chip['url']);
        $this->assertSame(TimeBlockChip::TYPE, $chip['type']);
    }

    /**
     * ⚠️ `00:00` IS A TIME, not an absent one — the trap CalendarChip::
     * clockTime() is written against, and a block's own start_time can
     * legitimately be midnight (a MySQL TIME column's default, and a real
     * choice a reader can make).
     */
    public function test_clock_time_survives_midnight(): void
    {
        $chip = TimeBlockChip::from($this->block(['start_time' => '00:00:00']), 'Early start');

        $this->assertSame('00:00', $chip['time']);
    }

    public function test_clock_time_for_an_ordinary_start(): void
    {
        $chip = TimeBlockChip::from($this->block(['start_time' => '14:05:00']), 'Afternoon');

        $this->assertSame('14:05', $chip['time']);
    }

    /**
     * ⚠️ REAL AND NON-NULL, ALWAYS — a block IS a length, unlike a task whose
     * duration a reader may never have set.
     */
    public function test_duration_minutes_is_real_and_never_null(): void
    {
        $chip = TimeBlockChip::from($this->block(['duration_minutes' => 45]), 'Call');

        $this->assertSame(45, $chip['minutes']);
    }

    public function test_done_flag_follows_completed_at_both_ways(): void
    {
        $open = TimeBlockChip::from($this->block(['completed_at' => null]), 'Not yet');
        $this->assertFalse($open['done']);

        // Bare Y-m-d — see block()'s note on why completed_at is set through
        // the raw attribute bag rather than through the ordinary setter.
        $done = TimeBlockChip::from($this->block(['completed_at' => '2026-08-28']), 'Done');
        $this->assertTrue($done['done']);
    }

    /**
     * ⚠️ THE CHIP IS PURE: it draws whatever title it is handed, whether the
     * block is bare or linked to a task. Which words that is — the block's
     * own, the task's live title, or the redacted line — is TimeBlockReader's
     * decision, made once per day rather than once per chip.
     */
    public function test_it_carries_the_title_it_is_given_for_a_bare_block(): void
    {
        $chip = TimeBlockChip::from($this->block(['task_id' => null, 'title' => 'Prep for board call']), 'Prep for board call');

        $this->assertSame('Prep for board call', $chip['title']);
    }

    public function test_it_carries_the_title_it_is_given_for_a_task_block(): void
    {
        $chip = TimeBlockChip::from(
            $this->block(['task_id' => 9, 'title' => null]),
            'Rebuild the donor welcome sequence'
        );

        $this->assertSame('Rebuild the donor welcome sequence', $chip['title']);
    }

    /**
     * ⚠️ THE REDACTED LINE IS JUST ANOTHER STRING TO THIS CLASS. It has no
     * opinion about why the caller chose it — TimeBlockReader is what decides
     * a task is no longer visible and picks the lang line, this class only
     * ever draws the words it is handed.
     */
    public function test_it_carries_whatever_title_the_caller_resolved(): void
    {
        $chip = TimeBlockChip::from($this->block(['task_id' => 9, 'title' => null]), 'A task you can no longer open');

        $this->assertSame('A task you can no longer open', $chip['title']);
    }

    /**
     * ⚠️ A BLOCK NEVER SPANS TWO DAYS, so start and due are the same date —
     * which is also what keeps CalendarSpans::isBar() false for one, should
     * it ever be asked (in this phase nothing does).
     */
    public function test_start_and_due_are_the_same_date(): void
    {
        $chip = TimeBlockChip::from($this->block(['block_date' => '2026-08-28']), 'Same day');

        $this->assertSame('2026-08-28', $chip['start']);
        $this->assertSame('2026-08-28', $chip['due']);
    }

    /**
     * ⚠️ TWO URLS, ONE ANSWER, AND NEITHER IS DERIVED FROM THE OTHER. A task
     * block whose task the reader can still see has somewhere to be OPENED
     * and somewhere to be WORKED — TimeBlockReader resolves both in the same
     * visibility batch, and this class draws whichever it is handed. Building
     * the focus link by chopping the open one about would be this pure class
     * deciding what the router's shape is.
     */
    public function test_it_carries_the_two_urls_it_is_given(): void
    {
        $chip = TimeBlockChip::from(
            $this->block(['task_id' => 9, 'title' => null]),
            'Rebuild the donor welcome sequence',
            '/items/9/open',
            '/focus?task=9'
        );

        $this->assertSame('/items/9/open', $chip['open_url']);
        $this->assertSame('/focus?task=9', $chip['focus_url']);
        // ⚠️ AND `url` IS STILL NULL. That is the key the chip partial draws
        // an ANCHOR from, and an anchor is a chip nothing can drag.
        $this->assertNull($chip['url']);
    }

    /**
     * ⚠️ BOTH NULL FOR A BARE BLOCK, and both null for a task the reader has
     * lost sight of — which is the same null. Neither has anywhere to go, so
     * the partial draws neither attribute and the menu omits both rows.
     */
    public function test_both_urls_default_to_nothing(): void
    {
        $chip = TimeBlockChip::from($this->block(), 'Email triage');

        $this->assertNull($chip['open_url']);
        $this->assertNull($chip['focus_url']);
    }

    /**
     * ⚠️ THE THIRD SAYING OF ONE VISIBILITY ANSWER — phase 9c. The drawer takes
     * an ID where the two URLs take a place, so a block that can be opened can
     * also be PEEKED at, and the id arrives beside them rather than being cut
     * back out of `open_url` by whoever needs it.
     */
    public function test_it_carries_the_task_id_it_is_given(): void
    {
        $chip = TimeBlockChip::from(
            $this->block(['task_id' => 9, 'title' => null]),
            'Rebuild the donor welcome sequence',
            '/items/9/open',
            '/focus?task=9',
            9
        );

        $this->assertSame(9, $chip['block_task']);
        // ⚠️ AND `id` IS STILL NULL. That is the key the partial draws
        // `data-task-id` from, and four scripts bind it — the whole of why the
        // task's id had to arrive under a name of its own.
        $this->assertNull($chip['id']);
    }

    /**
     * ⚠️ NULL EXACTLY WHERE `open_url` IS NULL, which is the invariant the
     * whole trio exists to keep. A bare block has no task; a task the reader
     * has lost sight of has no id worth drawing, because a peek at it would
     * only ask the server a question it will answer 404. Both arrive here as
     * the caller passing nothing.
     */
    public function test_the_task_id_defaults_to_nothing_beside_the_two_urls(): void
    {
        $bare = TimeBlockChip::from($this->block(), 'Email triage');

        $this->assertNull($bare['block_task']);
        $this->assertNull($bare['open_url']);

        // A block that names a task the reader can no longer see: the caller
        // resolved the redacted title and, in the same answer, no id and no
        // URLs. The chip states all three as absent together.
        $lost = TimeBlockChip::from(
            $this->block(['task_id' => 9, 'title' => null]),
            'A task you can no longer open'
        );

        $this->assertNull($lost['block_task']);
        $this->assertNull($lost['open_url']);
        $this->assertNull($lost['focus_url']);
    }

    /**
     * ⚠️ A FOURTH FACT ABOUT THE TASK AND NOT A FOURTH SAYING OF THE THIRD.
     * "Mark done and complete" is the one row on a block's menu that touches
     * the task, and it must not be drawn where the endpoint would refuse —
     * which is a narrower question than the id above: a reader may plan an
     * hour against a task on a board they may only view, and a task somebody
     * has already ticked has an id, two URLs and nothing left to finish.
     * TimeBlockReader decides; this class draws.
     */
    public function test_it_says_whether_the_task_behind_it_can_be_completed(): void
    {
        $chip = TimeBlockChip::from(
            $this->block(['task_id' => 9, 'title' => null]),
            'Rebuild the donor welcome sequence',
            '/items/9/open',
            '/focus?task=9',
            9,
            null,
            true
        );

        $this->assertTrue($chip['block_task_do']);
    }

    /**
     * ⚠️ FALSE BY DEFAULT, which is what a caller that has not resolved it
     * means — the row is simply not drawn, and the plain tick beside it still
     * is. And false is possible with every other task fact present: that is the
     * whole point of asking it separately.
     */
    public function test_the_completable_flag_defaults_to_false_even_with_a_visible_task(): void
    {
        $visible = TimeBlockChip::from(
            $this->block(['task_id' => 9, 'title' => null]),
            'Rebuild the donor welcome sequence',
            '/items/9/open',
            '/focus?task=9',
            9
        );

        $this->assertSame(9, $visible['block_task']);
        $this->assertFalse($visible['block_task_do']);
    }

    /**
     * ⚠️ AND A BARE BLOCK CANNOT BE TALKED INTO IT. There is no task here for
     * the row to finish, so a caller answering `true` by mistake still gets
     * `false` — `$taskId !== null` is the second half of the key's own
     * expression, for the reason `block_task` is null on a bare block at all.
     */
    public function test_a_bare_block_is_never_completable_however_it_is_asked(): void
    {
        $bare = TimeBlockChip::from(
            $this->block(['task_id' => null, 'title' => 'Prep for board call']),
            'Prep for board call',
            null,
            null,
            null,
            null,
            true
        );

        $this->assertNull($bare['block_task']);
        $this->assertFalse($bare['block_task_do']);
    }

    public function test_it_carries_no_assignee_no_context_and_no_priority(): void
    {
        $chip = TimeBlockChip::from($this->block(), 'Personal plan');

        $this->assertNull($chip['assignee']);
        $this->assertNull($chip['context']);
        $this->assertSame('', $chip['priority']);
        $this->assertSame([], $chip['labels']);
        $this->assertSame([], $chip['fields']);
        $this->assertSame([], $chip['facts']);
        $this->assertFalse($chip['repeats']);
        $this->assertNull($chip['recurrence']);
    }

    // ------------------------------------------------------- the ↻, phase A2

    /**
     * ⚠️ THE BADGE FOLLOWS THE RULE THE CALLER RESOLVED, not the block's own
     * `recurrence_id`. A1 shipped this key hardcoded false on the argument that
     * a ↻ nobody can act on states a fact and offers no way to edit or stop the
     * series — and that argument is exactly why it now reads the RULE: where the
     * rule could not be read (the code-before-migrate window, a series deleted
     * under an open page) the column may still say "occurrence" while there is
     * nothing for the menu to post to.
     */
    public function test_a_block_whose_series_the_caller_resolved_says_so(): void
    {
        $chip = TimeBlockChip::from($this->block(), 'Deep work', null, null, null, [
            'id' => 7,
            'frequency' => 'weekly',
            'interval' => 1,
            'weekdays' => '1,3',
            'ends_on' => null,
        ]);

        $this->assertTrue($chip['repeats']);
        $this->assertSame(7, $chip['recurrence']['id']);
        $this->assertSame('weekly', $chip['recurrence']['frequency']);
        $this->assertSame('1,3', $chip['recurrence']['weekdays']);
    }

    /**
     * ⚠️ AND THE TWO KEYS ARE ONE ANSWER SAID TWICE, so they cannot fall out of
     * step: `repeats` is exactly `recurrence !== null`. The partial draws the ↻
     * off the first and `data-block-recurrence` off the second, and a chip that
     * said the badge without the id would draw a mark whose menu offers nothing.
     */
    public function test_the_badge_and_the_rule_are_never_out_of_step(): void
    {
        $without = TimeBlockChip::from($this->block(), 'Deep work');

        $this->assertFalse($without['repeats']);
        $this->assertNull($without['recurrence']);

        $with = TimeBlockChip::from($this->block(), 'Deep work', null, null, null, [
            'id' => 3,
            'frequency' => 'daily',
            'interval' => 2,
            'weekdays' => null,
            'ends_on' => '2026-12-31',
        ]);

        $this->assertSame($with['recurrence'] !== null, $with['repeats']);
        $this->assertSame('2026-12-31', $with['recurrence']['ends_on']);
    }

    /**
     * ⚠️ IT IS STILL PURE, AND STILL INERT. A series changes nothing about what
     * a block is to every task engine in the product: no id, no `can_edit`, no
     * url, and `block_id` unmoved.
     */
    public function test_a_repeating_block_is_no_less_inert_than_any_other(): void
    {
        $chip = TimeBlockChip::from($this->block(), 'Deep work', null, null, null, [
            'id' => 7,
            'frequency' => 'daily',
            'interval' => 1,
            'weekdays' => null,
            'ends_on' => null,
        ]);

        $this->assertNull($chip['id']);
        $this->assertNull($chip['url']);
        $this->assertFalse($chip['can_edit']);
        $this->assertSame(TimeBlockChip::TYPE, $chip['type']);
    }
}
