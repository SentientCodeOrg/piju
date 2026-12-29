<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;

/**
 * Setting the VIEWER'S OWN reminders on a task — R1 of
 * dev-docs/2026-09-25-multiple-task-reminders.md (D4).
 *
 * ⚠️ THE WHOLE SET, {@see TaskLabelsRequest}'s OWN REASON. `present` rather
 * than `required`, so an empty array — "remove my last reminder" — is not the
 * one edit this endpoint cannot express.
 *
 * ⚠️ NO `offset`/`at` CROSS-VALIDATION HERE (exactly one of the two, and a
 * duplicate refused). {@see \App\Services\TaskReminders::replace()} enforces
 * both and every caller — this request and `task.reminders` — go through it,
 * so the rule lives in one place rather than being restated per entry point
 * and risking the two disagreeing.
 *
 * @package App\Http\Requests
 */
class TaskReminderRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'reminders' => ['present', 'array', 'max:5'],
            'reminders.*' => ['array'],
            'reminders.*.offset' => ['nullable', 'integer'],
            'reminders.*.at' => ['nullable', 'string'],
        ];
    }
}
