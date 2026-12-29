<?php

namespace SentientOS\Tests\Tasks;

use App\Models\GoogleCalendar;
use App\Models\GoogleEvent;
use App\Services\CalendarSpans;
use App\Services\GoogleEventChip;
use Tests\TestCase;

/**
 * What a Google event looks like once it is on the grid.
 *
 * ⚠️ READ-ONLY HERE IS NOT A MODE, IT IS THE DATA. The chip carries a null
 * `id`, and every script that used to bind `[data-task-id]` — and every React
 * host that reads it now — has not got one. That is the whole of it.
 *
 * ⚠️ RE-POINTED AT THE ARRAY, NOT THE MARKUP —
 * `resources/views/app/partials/calendar-chip.blade.php` is deleted along
 * with the rest of the vanilla `/mine` stack, so `view('app.partials.calendar-chip', …)->render()`
 * (this file's own former `render()` helper) can no longer run at all.
 * {@see \App\Services\GoogleEventChip} — the class this file actually
 * covers — survives untouched and is still PURE (its own docblock says so):
 * every fact below is asserted against the array `GoogleEventChip::from()`
 * returns, the same "one shape the chip partial reads" its class docblock
 * describes, rather than against HTML nothing renders any more.
 *
 * ⚠️ AND SOME OF THE OLD FACTS HAD NO ARRAY TO POINT AT. Whether the chip is
 * drawn as a `<span>` or an `<a>`, whether it wears a drag grip, and whether
 * pressing it opens `aria-haspopup="dialog"` behind `role="button"` were
 * always the PARTIAL's own rendering choices, not values `GoogleEventChip::from()`
 * computed — the array has no "tag name" or "aria" field to have lost. That
 * rendering now belongs to `resources/js/ui/app/mine/MineCalendarChip.tsx`.
 *
 * ⚠️ REVISED — NOT EVERY ONE OF THOSE FACTS IS ACTUALLY COVERED THERE FOR A
 * `kind: 'gcal'` CHIP, WHICH A PRIOR VERSION OF THIS NOTE CLAIMED WITHOUT
 * RECHECKING. Confirmed by reading
 * `resources/js/ui/app/mine/__tests__/MineCalendarChip.test.tsx`:
 * `MineCalendarChip.tsx:356`'s `interactive` is `isTask || isGoogle || (isOther
 * && kind === 'time_block' && blockLinkedTaskId != null)` — `isGoogle` its own
 * disjunct — and that file's own `data-event-id`/`data-task-id`
 * mutual-exclusion test (:95) and its dedicated "wears data-event-id, never
 * data-task-id" test (:145) DO cover a `kind: 'gcal'` chip by name. But its
 * ONLY positive `role="button"`/`aria-haspopup="dialog"` test (:344) renders a
 * `time_block` chip with `blockLinkedTaskId: 55`, never a `gcal` one — the
 * negatives beside it (:334, :507) are an ics chip and a bare time block, not
 * a Google event either. So nothing in that suite would catch `isGoogle`
 * being dropped from `interactive` (`MineCalendarChip.tsx:356`) and a Google
 * event losing its press affordance and keyboard stop. `GoogleEventChip::from()`
 * has no array field this fact could be pinned to here — it is a pure
 * React-rendering fact, provable only in `MineCalendarChip.test.tsx`, which
 * does not yet prove it. Not this file's to add (`resources/js` belongs to
 * another agent); left as a disclosed, reported gap rather than a false
 * citation. Removed here rather than left pointing at nothing, per each
 * test's own note below.
 */
final class GoogleEventChipTest extends TestCase
{
    /**
     * @param array<string, mixed> $attributes
     * @return array<string, mixed>
     */
    private function chip(array $attributes = []): array
    {
        // ⚠️ NOT A COLUMN. "Has this reader hidden it?" lives in
        // `google_event_hides`, keyed by GOOGLE's event id, because
        // `google_events` is deleted and rebuilt on every sync — so the chip
        // builder is HANDED the answer rather than reading one.
        $hidden = (bool) ($attributes['hidden'] ?? false);
        unset($attributes['hidden']);

        $event = new GoogleEvent();
        $event->forceFill($attributes + [
            'google_event_id' => 'evt-1',
            'title' => 'Board meeting',
            'start_date' => '2026-08-26',
            'end_date' => '2026-08-26',
            'start_time' => '14:30:00',
            'end_time' => '15:30:00',
            'all_day' => false,
            'duration_minutes' => 60,
            'html_link' => 'https://www.google.com/calendar/event?eid=abc',
        ]);

        return GoogleEventChip::from(
            $event,
            'Reader',
            '#4285f4',
            '(Busy)',
            $hidden
        );
    }

    public function test_the_chip_carries_no_task_id_and_no_edit_right(): void
    {
        $chip = $this->chip();

        $this->assertNull($chip['id']);
        $this->assertFalse($chip['can_edit']);
        $this->assertSame(GoogleEventChip::TYPE, $chip['type']);
    }

    // ⚠️ REMOVED, NOT REPAIRED — `test_it_renders_as_a_span_that_nothing_in_the_module_binds()`
    // stood here. It rendered the chip and asserted it came out as a `<span>`
    // (never an `<a>`) with no `data-task-id` and no drag grip. All four are
    // rendering choices `MineCalendarChip.tsx` makes now, not values on the
    // array: the ONE fact here with a PHP-side data source — no task
    // identity — is `id === null`, already pinned directly above by
    // `test_the_chip_carries_no_task_id_and_no_edit_right()`. See this
    // file's own class docblock for where the other three are covered
    // instead.

    /**
     * ⚠️ THE SECOND IDENTITY, AND IT IS GOOGLE'S OWN EVENT ID. Never
     * `google_events.id`: that table is deleted and re-inserted by every sync,
     * so a surrogate on the chip is worthless the moment the scheduler runs.
     *
     * ⚠️ RE-POINTED AT `event_id`/`url`, NOT `data-event-id`/`data-event-url`
     * — see this file's own class docblock. The `href`/`aria-haspopup`/
     * `role="button"` assertions are dropped for the same reason: none of
     * them has an array field behind it.
     *
     * ⚠️ REVISED — `MineCalendarChip.test.tsx` does NOT prove `role="button"`
     * + `aria-haspopup="dialog"` for a `gcal` chip; see this file's own class
     * docblock for the file:line check. Not claimed here any more.
     */
    public function test_the_chip_carries_googles_event_id_and_the_way_out_to_google(): void
    {
        $chip = $this->chip();

        $this->assertSame('evt-1', $chip['event_id']);
        $this->assertSame('https://www.google.com/calendar/event?eid=abc', $chip['url']);
    }

    // ⚠️ REMOVED, NOT REPAIRED — `test_a_meeting_is_offered_the_row_menu()`
    // stood here, rendering the chip and asserting `data-row-menu` was in the
    // markup. `GoogleEventChip::from()`'s array carries no row-menu field at
    // all — whether a chip offers the ⋯ menu was always the partial's own
    // decision from the `rowMenu`/`canEdit` arguments this test's old
    // `render()` helper passed in by hand, not something the service
    // computes. `MineCalendarChip.test.tsx` already covers a `gcal` chip
    // drawing exactly one `[data-row-menu]` when `offerRowMenu` is true.

    /**
     * A calendar shared as free/busy gives no summary and no link. The chip is
     * still openable — the meeting's own details are cached whether or not
     * Google published an address for it — and it still says when the reader is
     * busy.
     */
    public function test_an_event_with_no_link_is_still_a_meeting_that_opens(): void
    {
        $chip = $this->chip(['html_link' => null, 'title' => '']);

        $this->assertNull($chip['id']);
        $this->assertSame('evt-1', $chip['event_id']);
        // ⚠️ NULL, NOT AN EMPTY STRING: the menu draws its "Open in Google
        // Calendar" row off this, so a chip with nowhere to go must say so
        // plainly rather than with a value that only reads as empty.
        $this->assertNull($chip['url']);
        $this->assertSame('(Busy)', $chip['title']);
    }

    /**
     * ⚠️ HIDING IS NOT REMOVING, AND THIS IS WHERE THAT IS PINNED. The chip
     * stays exactly where it was and loses two thirds of its opacity: the hour
     * is still spoken for, and a calendar that dropped the chip would answer
     * "am I free on Tuesday?" with a lie — to the one person who would never
     * check.
     *
     * ⚠️ THE OPACITY ITSELF ('is-muted') IS THE RENDERER'S OWN CHOICE, NOT
     * THE SERVICE'S — see this file's class docblock. What `GoogleEventChip::from()`
     * actually decides is the FLAG the renderer reads it off, `event_hidden`,
     * asserted directly here.
     */
    public function test_a_hidden_meeting_is_drawn_faintly_and_still_drawn(): void
    {
        $chip = $this->chip(['hidden' => true]);

        $this->assertTrue($chip['event_hidden']);
        $this->assertSame('evt-1', $chip['event_id']);
    }

    public function test_a_meeting_that_is_not_hidden_says_nothing_about_it(): void
    {
        $this->assertFalse($this->chip()['event_hidden']);
    }

    /**
     * ⚠️ THE BUG THIS PINS SHIPPED IN THE ANCHOR BRANCH FOR AS LONG AS ONLY
     * TASKS COULD BE BARS. A three-day event has to be recognised as a bar at
     * all before anything can size it — `CalendarSpans::isBar()`'s own read
     * of the chip's `start`/`due` is the fact this test still proves.
     *
     * ⚠️ THE WIDTH ITSELF (`--span-cells`, `is-span`, no resize grips) IS
     * `MineCalendarChip.tsx`'s OWN RENDERING NOW, off the `segment` object a
     * caller hands it — never a value `GoogleEventChip::from()` computes, so
     * there is no array field left for this test to assert past `isBar()`.
     * `MineCalendarChip.test.tsx` covers the segment-driven width and the
     * absent resize handles on a `canEdit: false` chip.
     */
    public function test_a_bar_gets_its_width(): void
    {
        $chip = $this->chip(['end_date' => '2026-08-28', 'start_time' => null, 'end_time' => null]);

        $this->assertTrue(CalendarSpans::isBar($chip), 'A three-day event should be drawn as a bar.');
    }

    public function test_an_all_day_event_has_no_clock_so_the_agenda_bands_it(): void
    {
        $chip = $this->chip([
            'all_day' => true,
            'start_time' => null,
            'end_time' => null,
            'duration_minutes' => null,
        ]);

        $this->assertNull($chip['time']);
        $this->assertNull($chip['minutes']);
    }

    public function test_a_timed_event_keeps_its_clock_for_the_agenda(): void
    {
        $chip = $this->chip();

        $this->assertSame('14:30', $chip['time']);
        $this->assertSame(60, $chip['minutes']);
    }

    /**
     * The colour is the CALENDAR's, and a Google colour that is not a
     * six-digit hex never reaches a `style` attribute — a semicolon inside one
     * opens a second declaration that escaping does not stop.
     */
    public function test_a_malformed_calendar_colour_falls_back(): void
    {
        $calendar = new GoogleCalendar();
        $calendar->forceFill(['color' => 'red; background:url(x)']);

        $this->assertSame(GoogleCalendar::FALLBACK_COLOUR, $calendar->chipColour());

        $calendar->forceFill(['color' => '#4285f4']);
        $this->assertSame('#4285f4', $calendar->chipColour());
    }
}
