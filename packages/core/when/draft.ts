import type { Schedule } from '../actions/write';

/** Unknown fields are not instructions to clear them. Floating dates and times
 * stay in the person's calendar; no UTC conversion belongs in an edit.
 * ⚠️ NEVER `reminder_offset_minutes`: reminders are the reader's own set
 * (`task.reminders`, R2 of dev-docs/2026-09-25-multiple-task-reminders.md), and
 * the server refuses the legacy key since R3 — sending it would fail the whole edit. */
export function scheduleChanges(before: Schedule, after: Schedule): Schedule {
  const patch: Schedule = {};
  for (const key of ['start_date', 'due_date', 'due_time', 'duration_minutes'] as const) {
    const value = after[key];
    if (value !== undefined && value !== before[key]) Object.assign(patch, { [key]: value });
  }
  // TaskService clears time without a date, but deliberately retains duration.
  if (after.due_date === null && (before.due_time != null || after.due_time != null)) patch.due_time = null;
  return patch;
}
