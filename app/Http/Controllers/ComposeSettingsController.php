<?php

/**
 * Compose Settings Controller
 *
 * What this reader's new tasks start out as: a day, a priority, a length, or
 * none of them.
 *
 * ⚠️ PERSONAL, LIKE THE NOTIFICATIONS AND GOALS TABS AND UNLIKE REMINDERS.
 * Nothing here changes what anybody else sees, so nothing here is gated beyond
 * `auth` — the same posture, and the same argument, as `/account/goals`. The
 * reader is the session's admin;
 * there is deliberately no admin id in the path or in the payload.
 *
 * ⚠️ AND THE DEFAULT IS TYPED, NOT APPLIED. What is saved here reaches the
 * quick-add box as WORDS it seeds the sentence with — see
 * {@see \App\Services\TaskComposeDefaults} — so the reader sees "today
 * !2" before pressing Enter and one keystroke removes it. Applying it in
 * TaskService would date every create in the product, including the board
 * composer's, the importer's and the recurrence spawner's.
 *
 * ⚠️ THE LENGTH IS THE ONE THAT CANNOT BE A WORD, and it is the exception the
 * rule above needs stating out loud for. There is no token for a bare length —
 * the grammar spells one as "10:30-11:00", which is a length ATTACHED to a time
 * — so the box spends it where a time is given and nothing was said about how
 * long: written into the sentence when the time was PICKED, added to the
 * payload when it was TYPED. It still never puts a clock on a task by itself,
 * so a task filed under a day is untouched by it.
 *
 * ⚠️ AND SINCE WAVE 2 THIS TAB CARRIES ONE THING THAT IS NOT A COMPOSE
 * DEFAULT: the reader's working window. It changes nothing about a new task —
 * it decides where the agenda folds and what the planner's capacity line is
 * measured against — but it is the same kind of fact (one reader's own answer
 * about their own working, kept in their own row) and it lands in the same
 * table, under the same Save and the same reset. Decision 3 of
 * dev-docs/proposals/2026-08-27-tasks-time-blocks-design.md: ONE preference,
 * two surfaces. {@see \App\Services\TaskComposeDefaults::window()}.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Requests\ComposeSettingsRequest;
use App\Services\TaskComposeDefaults;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Response as InertiaResponse;

class ComposeSettingsController extends Controller
{
    use AnswersSettingsPanel;
    use ResolvesTaskAccess;

    /**
     * GET /tasks/account/new-tasks
     *
     * ⚠️ TWO ANSWERS FROM ONE `$props` ARRAY — see
     * `GoalSettingsController::show()`'s own docblock for the shape this
     * repeats: nothing here is an Eloquent model, every sentence and every
     * option's own label is finished with `__()` before it leaves this
     * method. The vanilla modal's old `?panel=1` Blade fragment is gone with
     * the flip.
     *
     * @param Request $request
     * @param TaskComposeDefaults $defaults
     * @return InertiaResponse|JsonResponse
     */
    public function show(Request $request, TaskComposeDefaults $defaults): InertiaResponse|JsonResponse
    {
        $facts = $defaults->forAdmin($this->adminId());
        // ⚠️ THE PRODUCT'S OWN DAY, RESOLVED RATHER THAN TYPED INTO THE VIEW.
        // It is what the two selects fall back to, and the hours hint names
        // it — a literal 08/20 would go stale the day DayAgenda's constants
        // move.
        $windowDefault = TaskComposeDefaults::window(null, null);

        // ⚠️ "None" FIRST, CHECKED BY DEFAULT — the Blade original's own rule:
        // it is where everybody starts, and its empty value is what
        // `ConvertEmptyStringsToNull` turns into the `null` the request
        // accepts.
        $dueOptions = [['value' => '', 'label' => __('app.new_task_due_none')]];
        foreach (TaskComposeDefaults::DUE_CHOICES as $day) {
            $dueOptions[] = ['value' => $day, 'label' => __('app.quick_' . $day)];
        }

        $priorityOptions = [['value' => '', 'label' => __('app.clear_priority')]];
        foreach (TaskComposeDefaults::PRIORITIES as $rank) {
            $priorityOptions[] = ['value' => $rank, 'label' => __('app.priority_' . $rank)];
        }

        $durationOptions = [['value' => '', 'label' => __('app.new_task_duration_none')]];
        foreach (TaskComposeDefaults::DURATIONS as $minutes) {
            $durationOptions[] = [
                'value' => (string) $minutes,
                'label' => __('app.new_task_duration_minutes', ['count' => $minutes]),
            ];
        }

        $clock = static fn (int $hour): string => sprintf('%02d:00', $hour % 24);

        $startHourOptions = [['value' => '', 'label' => __('app.new_task_hours_none')]];
        for ($hour = 0; $hour <= 23; $hour++) {
            $startHourOptions[] = ['value' => (string) $hour, 'label' => $clock($hour)];
        }

        // ⚠️ 1 TO 24, WHERE THE START IS 0 TO 23 — the Blade original's own
        // rule: an end is the hour AFTER the last drawn row, so 24 is
        // "to midnight" and there is no such row as 00 to end on.
        $endHourOptions = [['value' => '', 'label' => __('app.new_task_hours_none')]];
        for ($hour = 1; $hour <= 24; $hour++) {
            $endHourOptions[] = [
                'value' => (string) $hour,
                'label' => $hour === 24 ? __('app.new_task_hours_midnight') : $clock($hour),
            ];
        }

        $startHour = $facts['work_start'] === null ? '' : (string) intdiv((int) $facts['work_start'], 60);
        $endHour = $facts['work_end'] === null ? '' : (string) intdiv((int) $facts['work_end'], 60);

        $labels = [
            'dueHeading' => __('app.new_task_due_heading'),
            'dueHint' => __('app.new_task_due_hint'),
            'priorityHeading' => __('app.priority'),
            'priorityHint' => __('app.new_task_priority_hint'),
            'durationHeading' => __('app.new_task_duration_heading'),
            'durationHint' => __('app.new_task_duration_hint'),
            'hoursHeading' => __('app.new_task_hours_heading'),
            'hoursStartLabel' => __('app.new_task_hours_start'),
            'hoursEndLabel' => __('app.new_task_hours_end'),
            'hoursHint' => __('app.new_task_hours_hint', [
                'start' => sprintf('%02d:00', intdiv($windowDefault['start'], 60)),
                'end' => sprintf('%02d:00', intdiv($windowDefault['end'], 60) % 24),
            ]),
            'save' => __('Save'),
            'resetButton' => __('app.new_tasks_reset_button'),
        ];

        $flash = $this->getFlashMessage();

        $props = [
            'title' => __('app.new_tasks'),
            'url' => $request->getPathInfo(),
            'bodyClass' => 'tasks-page',
            'flash' => $flash === null ? null : [
                'message' => (string) $flash['message'],
                'type' => $flash['type'] === 'error' ? 'danger' : (string) $flash['type'],
            ],
            'dateline' => __('app.new_tasks_dateline'),
            'chosen' => $facts['chosen'],
            'dueOptions' => $dueOptions,
            'priorityOptions' => $priorityOptions,
            'durationOptions' => $durationOptions,
            'startHourOptions' => $startHourOptions,
            'endHourOptions' => $endHourOptions,
            'labels' => $labels,
            'values' => [
                'default_due' => (string) ($facts['due'] ?? ''),
                'default_priority' => (string) ($facts['priority'] ?? ''),
                'default_duration' => $facts['duration'] === null ? '' : (string) $facts['duration'],
                'work_starts_hour' => $startHour,
                'work_ends_hour' => $endHour,
            ],
        ];

        return $this->settingsTab($request, 'Account/NewTasks', $props);
    }

    /**
     * POST /tasks/account/new-tasks
     *
     * ⚠️ THE RETURN IS READ, for the reason GoalSettingsController::update()
     * gives: the service catches its own exception and answers false — a table
     * missing on a half-migrated instance, a write that lost a race — and a
     * controller that ignored it would flash "saved" over a write that never
     * happened, then redraw the old answers underneath the notice.
     *
     * ⚠️ THREE NULLS ARE A SAVE, NOT A RESET. "No day, no priority and no
     * length" is a choice somebody can make, and the row that records it is
     * what stops the tab saying "you have never chosen". Forgetting the row
     * entirely is {@see reset()}, on its own route.
     *
     * @param ComposeSettingsRequest $request
     * @param TaskComposeDefaults $defaults
     * @return RedirectResponse|JsonResponse
     */
    public function update(ComposeSettingsRequest $request, TaskComposeDefaults $defaults): RedirectResponse|JsonResponse
    {
        $saved = $defaults->remember(
            $this->adminId(),
            $request->defaultPriority(),
            $request->defaultDue(),
            $request->defaultDuration(),
            // ⚠️ THE WORKING WINDOW RIDES ON THIS TAB AND ON THIS ONE FORM. It
            // is not a compose default — it changes nothing about a new task —
            // but it IS the same kind of fact: one reader's own answer about
            // their own working, stored in their own row, and the tab already
            // owns the row and the reset that forgets it. A second form here
            // would be a second "Save" button on one screen; a tab of its own
            // would be a tenth tab for two selects.
            $request->workStartsMinute(),
            $request->workEndsMinute()
        );

        $this->setFlashMessage(
            $saved ? __('app.new_tasks_saved') : __('app.new_tasks_save_failed'),
            $saved ? 'success' : 'error'
        );

        return $this->settingsSaved($request, '/account/new-tasks');
    }

    /**
     * POST /tasks/account/new-tasks/reset
     *
     * ⚠️ ITS OWN ROUTE RATHER THAN A SENTINEL IN THE FORM, the split
     * {@see GoalSettingsController::reset()} makes: "I have never chosen" and
     * "I choose nothing" look identical on screen and are different facts, and
     * only a separate act can tell them apart.
     *
     * @param Request $request
     * @param TaskComposeDefaults $defaults
     * @return RedirectResponse|JsonResponse
     */
    public function reset(Request $request, TaskComposeDefaults $defaults): RedirectResponse|JsonResponse
    {
        $forgotten = $defaults->forget($this->adminId());

        $this->setFlashMessage(
            $forgotten ? __('app.new_tasks_reset') : __('app.new_tasks_save_failed'),
            $forgotten ? 'success' : 'error'
        );

        return $this->settingsSaved($request, '/account/new-tasks');
    }
}
