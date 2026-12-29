<?php

namespace Tests\Unit\Tasks;

use App\Services\EditBase;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\TestCase;

/**
 * An edit that says what it was based on, and what the server does about it.
 *
 * The decision itself, with no task, no reader and no database in it — which is
 * the whole reason {@see EditBase} is a class of its own. What is pinned here
 * is mostly the cases that LOOK like conflicts and are not: a replayed queue
 * entry, a date that came off the wire as text and out of the model as a
 * Carbon, a time MySQL spells with seconds and sqlite does not.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/EditBaseTest.php
 */
final class EditBaseTest extends TestCase
{
    public function test_a_field_nobody_touched_applies(): void
    {
        $split = EditBase::split(
            ['title' => 'Draft the Q3 report'],
            ['title' => 'Draft the report'],
            ['title' => 'Draft the report']
        );

        $this->assertSame(['title' => 'Draft the Q3 report'], $split['apply']);
        $this->assertSame(['title'], $split['applied']);
        $this->assertSame([], $split['conflicts']);
    }

    /**
     * ⚠️ THE RULE THE WHOLE PHASE IS ABOUT. One stale title must not throw away
     * the four good edits sent beside it.
     */
    public function test_one_moved_field_is_refused_and_the_others_still_apply(): void
    {
        $split = EditBase::split(
            [
                'title' => 'Draft the Q3 report',
                'priority' => 'high',
                'due_date' => '2026-09-30',
            ],
            [
                'title' => 'Draft the report',
                'priority' => 'medium',
                'due_date' => null,
            ],
            [
                // Somebody renamed it while the phone was in a tunnel.
                'title' => 'Draft the annual report',
                'priority' => 'medium',
                'due_date' => null,
            ]
        );

        $this->assertSame(
            ['priority' => 'high', 'due_date' => '2026-09-30'],
            $split['apply']
        );
        $this->assertSame(['priority', 'due_date'], $split['applied']);
        $this->assertSame(
            [[
                'field' => 'title',
                'yours' => 'Draft the Q3 report',
                'theirs' => 'Draft the annual report',
            ]],
            $split['conflicts']
        );
    }

    /**
     * ⚠️ WHAT A REPLAYED QUEUE ENTRY LOOKS LIKE, and it must be silent. The
     * write reached the server; the REPLY died on the way back; the outbox
     * sends the identical body again. The base is stale by then — the server
     * has already applied it — and answering that with a red pill would put a
     * conflict on the reader's own saved work every time a train went into a
     * tunnel.
     */
    public function test_a_change_somebody_already_made_applies_in_silence(): void
    {
        $split = EditBase::split(
            ['title' => 'Draft the Q3 report'],
            ['title' => 'Draft the report'],
            ['title' => 'Draft the Q3 report']
        );

        $this->assertSame(['title' => 'Draft the Q3 report'], $split['apply']);
        $this->assertSame([], $split['conflicts']);
    }

    /**
     * ⚠️ NO BASE IS NOT AN EMPTY BASE. A field the client made no claim about
     * is written with no check at all — the behaviour every caller written
     * before this phase depends on.
     */
    public function test_a_field_with_no_base_entry_is_never_checked(): void
    {
        $split = EditBase::split(
            ['title' => 'Mine', 'priority' => 'urgent'],
            ['priority' => 'low'],
            ['title' => 'Somebody else already wrote this', 'priority' => 'low']
        );

        $this->assertSame(['title' => 'Mine', 'priority' => 'urgent'], $split['apply']);
        $this->assertSame([], $split['conflicts']);
    }

    /**
     * ⚠️ NULL AND ABSENT ARE TWO DIFFERENT CLAIMS, and this is the pair that
     * proves it. `base: {due_date: null}` says "I last saw no deadline" and is
     * checked; a base with no `due_date` key says nothing and is not.
     */
    public function test_a_null_base_is_a_claim_and_a_missing_one_is_not(): void
    {
        // "I saw no deadline" — and somebody has set one since. Refused.
        $claimed = EditBase::split(
            ['due_date' => '2026-09-30'],
            ['due_date' => null],
            ['due_date' => '2026-09-01']
        );

        $this->assertSame([], $claimed['apply']);
        $this->assertSame(
            [['field' => 'due_date', 'yours' => '2026-09-30', 'theirs' => '2026-09-01']],
            $claimed['conflicts']
        );

        // The same request with no claim at all. Written.
        $silent = EditBase::split(
            ['due_date' => '2026-09-30'],
            [],
            ['due_date' => '2026-09-01']
        );

        $this->assertSame(['due_date' => '2026-09-30'], $silent['apply']);
        $this->assertSame([], $silent['conflicts']);
    }

    /**
     * ⚠️ AND CLEARING A FIELD IS AN EDIT. An explicit null in the PAYLOAD is a
     * value being written, not a missing one, so it is checked against the base
     * like anything else — and refused when the column has moved.
     */
    public function test_clearing_a_field_is_an_edit_and_can_conflict(): void
    {
        $split = EditBase::split(
            ['due_date' => null],
            ['due_date' => '2026-09-01'],
            ['due_date' => '2026-09-15']
        );

        $this->assertSame([], $split['apply']);
        $this->assertSame(
            [['field' => 'due_date', 'yours' => null, 'theirs' => '2026-09-15']],
            $split['conflicts']
        );

        // And it applies when nobody moved it — a clear is not a conflict by
        // virtue of being a clear.
        $agreed = EditBase::split(
            ['due_date' => null],
            ['due_date' => '2026-09-01'],
            ['due_date' => '2026-09-01']
        );

        $this->assertSame(['due_date' => null], $agreed['apply']);
        $this->assertSame([], $agreed['conflicts']);
    }

    /**
     * ⚠️ THE BUG THAT WOULD MAKE EVERY DATED TASK CONFLICT WITH ITSELF.
     * `getOriginal()` applies the casts, so `due_date` is a Carbon at midnight
     * while the client sends `"2026-09-10"`.
     */
    public function test_a_carbon_at_midnight_is_the_day_the_client_sent(): void
    {
        $split = EditBase::split(
            ['due_date' => '2026-09-30'],
            ['due_date' => '2026-09-10'],
            ['due_date' => Carbon::parse('2026-09-10 00:00:00')]
        );

        $this->assertSame(['due_date' => '2026-09-30'], $split['apply']);
        $this->assertSame([], $split['conflicts']);
    }

    /**
     * ⚠️ AND THE ONE A SQLITE SUITE CAN NEVER SEE. `due_time` is a TIME column
     * with no cast: MySQL hands back `"09:30:00"` and the drawer sends
     * `"09:30"`. Comparing those raw would conflict on every driver but the one
     * the tests run on.
     */
    public function test_a_time_with_zero_seconds_is_the_minute_the_client_sent(): void
    {
        $this->assertTrue(EditBase::same('09:30:00', '09:30'));
        $this->assertFalse(EditBase::same('09:30:00', '09:31'));
        // Seconds that are NOT zero are a real difference, not a spelling.
        $this->assertFalse(EditBase::same('09:30:45', '09:30'));
    }

    /**
     * ⚠️ A NUMBER OFF A JSON CLIENT AND A NUMBER OUT OF A CAST ARE ONE VALUE.
     * `duration_minutes` is cast `integer`, and a browser posts `"45"`.
     */
    public function test_a_number_matches_however_it_was_spelled(): void
    {
        $this->assertTrue(EditBase::same(45, '45'));
        $this->assertTrue(EditBase::same(true, '1'));
        $this->assertTrue(EditBase::same(false, '0'));
        $this->assertFalse(EditBase::same(45, '46'));
    }

    /**
     * ⚠️ NULL NEVER MEETS A VALUE, INCLUDING AN EMPTY ONE. "There is no
     * deadline" and "the deadline is the empty string" are two facts, and 0 is
     * a legal reminder offset meaning "at the moment it is due" — so a
     * normaliser that let null equal `''` or `0` would silently apply an edit
     * over a field somebody had just cleared.
     */
    public function test_null_is_its_own_value(): void
    {
        $this->assertNull(EditBase::normalise(null));
        $this->assertFalse(EditBase::same(null, ''));
        $this->assertFalse(EditBase::same(null, 0));
        $this->assertFalse(EditBase::same(null, false));
        $this->assertTrue(EditBase::same(null, null));
    }

    /**
     * ⚠️ AN UN-COMPARABLE VALUE IS NOT EQUAL TO A CLEARED FIELD. Nothing should
     * reach the normaliser with an array in it — the request refuses a
     * non-scalar base and the service intersects against scalar columns — but a
     * floor that answered `null` would make an array match a null column and
     * apply an edit that should have been refused.
     */
    public function test_a_non_scalar_is_not_quietly_null(): void
    {
        $this->assertNotNull(EditBase::normalise(['a']));
        $this->assertFalse(EditBase::same(['a'], null));
        $this->assertTrue(EditBase::same(['a'], ['a']));
    }

    /**
     * Every field moved, so nothing is left to write — and the answer still
     * names both values for all of them.
     */
    public function test_an_edit_can_be_refused_in_full(): void
    {
        $split = EditBase::split(
            ['title' => 'Mine', 'priority' => 'urgent'],
            ['title' => 'Was', 'priority' => 'low'],
            ['title' => 'Theirs', 'priority' => 'high']
        );

        $this->assertSame([], $split['apply']);
        $this->assertSame([], $split['applied']);
        $this->assertCount(2, $split['conflicts']);
    }
}
