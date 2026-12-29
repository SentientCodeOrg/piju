import type { WireResponse } from '../types';

import attachment from '../fixtures/api/attachment.json';
import commandsApplied from '../fixtures/api/commands-applied.json';
import commandsArrangeHome from '../fixtures/api/commands-arrange-home.json';
import commandsCommentWithFiles from '../fixtures/api/commands-comment-with-files.json';
import commandsCreate from '../fixtures/api/commands-create-with-temp-id.json';
import commandsFocusPreferences from '../fixtures/api/commands-focus-preferences.json';
import commandsLogTime from '../fixtures/api/commands-log-time.json';
import commandsViewCreate from '../fixtures/api/commands-view-create.json';
import syncWithSavedViewMode from '../fixtures/api/sync-with-saved-view-mode.json';
import commandsParity from '../fixtures/api/commands-parity.json';
import commandsPlace from '../fixtures/api/commands-place.json';
import commandsRefused from '../fixtures/api/commands-refused.json';
import commandsPin from '../fixtures/api/commands-pin-space.json';
import commandsReplayed from '../fixtures/api/commands-replayed.json';
import commandsUnpin from '../fixtures/api/commands-unpin-space.json';
import people from '../fixtures/api/people.json';
import pushList from '../fixtures/api/push-list.json';
import pushRegistered from '../fixtures/api/push-registered.json';
import syncFirst from '../fixtures/api/sync-first.json';
import syncIncremental from '../fixtures/api/sync-incremental.json';
import syncAfterArrangeHome from '../fixtures/api/sync-after-arrange-home.json';
import syncAfterPin from '../fixtures/api/sync-after-pin.json';
import syncWithCommentFiles from '../fixtures/api/sync-with-comment-files.json';
import syncWithNoteFiles from '../fixtures/api/sync-with-note-files.json';
import noteAttachment from '../fixtures/api/note-attachment.json';
import syncWithFocusPreferences from '../fixtures/api/sync-with-focus-preferences.json';
import syncWithMineArrangement from '../fixtures/api/sync-with-mine-arrangement.json';
import syncWithParity from '../fixtures/api/sync-with-parity.json';
import commandsHabitCheckin from '../fixtures/api/commands-habit-checkin.json';
import commandsHabitVerbs from '../fixtures/api/commands-habit-verbs.json';
import syncWithHabits from '../fixtures/api/sync-with-habits.json';
import syncWithHabitNotes from '../fixtures/api/sync-with-habit-notes.json';
import habitsDiary from '../fixtures/api/habits-diary.json';
import habitsLedger from '../fixtures/api/habits-ledger.json';
import syncIncrementalEmpty from '../fixtures/api/sync-incremental-empty.json';
import syncWithActivity from '../fixtures/api/sync-with-activity.json';
import commandsActivitySeen from '../fixtures/api/commands-activity-seen.json';
import commandsDayFocus from '../fixtures/api/commands-day-focus.json';
import syncWithDayFocus from '../fixtures/api/sync-with-day-focus.json';
import tenantRefused from '../fixtures/api/tenant-refused.json';
import workspaces from '../fixtures/api/workspaces.json';

/**
 * Recorded answers from the real endpoints.
 *
 * ⚠️ RECORDED, NOT WRITTEN. Every file under `fixtures/api/` came out of
 * `piju:tests/Feature/CaptureWireFixturesTest.php` driving the actual
 * controllers — which is how `status: "skipped"` was found, a third result
 * shape that neither this client's types nor the server's own contract test
 * had. A fixture somebody typed would have had exactly the two shapes they
 * already believed in.
 */
interface Recorded {
  captured_from: string;
  status: number;
  headers: Record<string, string> | never[];
  body: unknown;
}

function asResponse(recorded: Recorded): WireResponse {
  return {
    status: recorded.status,
    headers: Array.isArray(recorded.headers) ? {} : recorded.headers,
    body: recorded.body,
  };
}

export const recorded = {
  syncFirst: asResponse(syncFirst as Recorded),
  syncIncremental: asResponse(syncIncremental as Recorded),
  syncIncrementalEmpty: asResponse(syncIncrementalEmpty as Recorded),
  commandsApplied: asResponse(commandsApplied as Recorded),
  commandsCreate: asResponse(commandsCreate as Recorded),
  commandsRefused: asResponse(commandsRefused as Recorded),
  commandsReplayed: asResponse(commandsReplayed as Recorded),
  commandsPin: asResponse(commandsPin as Recorded),
  commandsUnpin: asResponse(commandsUnpin as Recorded),
  commandsArrangeHome: asResponse(commandsArrangeHome as Recorded),
  syncAfterPin: asResponse(syncAfterPin as Recorded),
  syncAfterArrangeHome: asResponse(syncAfterArrangeHome as Recorded),
  commandsFocusPreferences: asResponse(commandsFocusPreferences as Recorded),
  commandsLogTime: asResponse(commandsLogTime as Recorded),
  syncWithFocusPreferences: asResponse(syncWithFocusPreferences as Recorded),
  commandsPlace: asResponse(commandsPlace as Recorded),
  syncWithMineArrangement: asResponse(syncWithMineArrangement as Recorded),
  commandsCommentWithFiles: asResponse(commandsCommentWithFiles as Recorded),
  syncWithCommentFiles: asResponse(syncWithCommentFiles as Recorded),
  syncWithNoteFiles: asResponse(syncWithNoteFiles as Recorded),
  noteAttachment: asResponse(noteAttachment as Recorded),
  commandsParity: asResponse(commandsParity as Recorded),
  syncWithParity: asResponse(syncWithParity as Recorded),
  commandsHabitCheckin: asResponse(commandsHabitCheckin as Recorded),
  commandsHabitVerbs: asResponse(commandsHabitVerbs as Recorded),
  syncWithHabits: asResponse(syncWithHabits as Recorded),
  syncWithHabitNotes: asResponse(syncWithHabitNotes as Recorded),
  habitsDiary: asResponse(habitsDiary as Recorded),
  habitsLedger: asResponse(habitsLedger as Recorded),
  syncWithActivity: asResponse(syncWithActivity as Recorded),
  syncWithDayFocus: asResponse(syncWithDayFocus as Recorded),
  commandsDayFocus: asResponse(commandsDayFocus as Recorded),
  commandsActivitySeen: asResponse(commandsActivitySeen as Recorded),
  commandsViewCreate: asResponse(commandsViewCreate as Recorded),
  syncWithSavedViewMode: asResponse(syncWithSavedViewMode as Recorded),
  people: asResponse(people as Recorded),
  attachment: asResponse(attachment as Recorded),
  pushRegistered: asResponse(pushRegistered as Recorded),
  pushList: asResponse(pushList as Recorded),
  tenantRefused: asResponse(tenantRefused as Recorded),
  workspaces: asResponse(workspaces as Recorded),
};

/** A transport that answers each request from a list, in order, and records what it was asked. */
export function replaying(responses: WireResponse[]) {
  const asked: import('../types').WireRequest[] = [];
  let next = 0;

  const transport: import('../types').Transport = async (request) => {
    asked.push(request);

    if (next >= responses.length) {
      throw new Error(`The transport was asked ${next + 1} times and holds ${responses.length} answers.`);
    }

    return responses[next++];
  };

  return { transport, asked };
}

/** Deterministic bytes, so a minted key is assertable. */
export const fixedRandom = (length: number): Uint8Array =>
  Uint8Array.from({ length }, (_, index) => (index * 7 + 3) % 256);
