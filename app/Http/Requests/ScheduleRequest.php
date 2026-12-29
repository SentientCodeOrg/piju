<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Http\Requests\Concerns\CarriesEditBase;
use App\Services\TaskReminder;

/**
 * Moving a task in time, and nothing else.
 *
 * ⚠️ FIVE FIELDS NOW, AND THE AGENDA IS WHY THERE WERE FOUR. A month cell can
 * only say which DAY something is on; an agenda's hour rows say when in the
 * day, and its resize handle says how long — three drags of the same kind, all
 * of them "move this in time and touch nothing else", so all three land here
 * rather than on a second endpoint each.
 *
 * ⚠️ AND THE FIFTH IS THE REMINDER, because the drawer's schedule picker is one
 * control over one popover: a reader sets the day, the hour, the length and
 * "half an hour before" in a single pass and presses OK once. Splitting that
 * commit across this endpoint and the task's own would make the picker's OK two
 * requests that can half-succeed — a task rescheduled to a day whose reminder
 * still points at the old one.
 *
 * ⚠️ EXISTS BECAUSE `TaskRequest` MAKES `title` REQUIRED. Dragging a chip onto
 * another day is not an edit to the task's text, and every caller that only
 * wanted to change a date had to send the title back with it — the list view
 * does exactly that, and a payload carrying a field nobody meant to touch is a
 * 422 waiting for the first task whose title is somehow empty.
 *
 * Both dates are `nullable`, and clearing one is a real instruction: dropping a
 * task out of the calendar is how a date is removed.
 *
 * @package App\Http\Requests
 */
class ScheduleRequest extends FormRequest
{
    // Phase 4: a drag may say which "when" it was dragged FROM. Optional, and
    // absent means today's behaviour exactly — see the trait.
    use CarriesEditBase;

    /**
     * Bring a JSON client's typed base into the wire's string space.
     *
     * The whole of this class's `prepareForValidation()`: unlike TaskRequest
     * there is nothing else to prepare here.
     *
     * @return void
     */
    protected function prepareForValidation(): void
    {
        $this->normaliseBase();
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $rules = $this->baseRules() + [
            // `present` on neither: a drag sends one date, and requiring both
            // would make the calendar send a start it has no opinion about.
            'start_date' => ['nullable', 'date'],
            'due_date' => ['nullable', 'date'],
            // ⚠️ NULLABLE IS LOAD-BEARING HERE TOO: dragging a block up into
            // the all-day band is how a time is removed without removing the
            // date, and there is no other control on the agenda that says it.
            'due_time' => ['nullable', 'date_format:H:i'],
            // The same bounds TaskRequest states, for the same reasons — see
            // DayAgenda::MIN_MINUTES.
            'duration_minutes' => ['nullable', 'integer', 'min:5', 'max:1440'],
            // A value is refused since R3, null ignored — reminders are
            // `PUT /items/{task}/reminders`.
            'reminder_offset_minutes' => [TaskReminder::legacyOffsetRefused()],
        ];

        // ⚠️ THE PAIR RULE ONLY WHEN THERE IS A PAIR. `before_or_equal:due_date`
        // resolves an absent field to null and then compares against it, which
        // is false for every timestamp — so stating it unconditionally rejected
        // every payload carrying only a start date, which is exactly the
        // one-date case this class exists to allow. Attaching it here keeps the
        // check where both values are real, and keeps `start_date` in
        // validated() either way — `exclude_without` would have traded the 422
        // for a silent no-op, which is worse.
        if ($this->filled('due_date')) {
            $rules['start_date'][] = 'before_or_equal:due_date';
        }

        return $rules;
    }
}
