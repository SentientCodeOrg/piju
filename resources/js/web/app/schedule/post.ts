/**
 * The two writes a schedule commit makes, and the one read that has to come
 * before them — `schedule-cell.js:106-171`'s `taskById()` and `save()`, and
 * nothing else. Every rule in this file is that file's; the comments naming
 * them are copied rather than re-argued, because the pair was two
 * implementations of one behaviour (§21 of `<SCRATCH>/home-props-contract-
 * rev2.md`) — `schedule-cell.js` is gone now, deleted in round 6
 * (2026-09-18), but a rule restated in a second voice was a rule that
 * drifted, which is why these stayed copied rather than re-derived.
 *
 * ⚠️ `GET /items/{id}` FIRST, ALWAYS — never seeded off the row.
 * `schedule-cell.js:23-27`: *"a cell knows a day; the panel commits five
 * fields and a repeat rule, and schedulePayload() decides what to send by
 * comparing the draft against what the task SAID. Seeded from a row, 'the
 * task has no time' would be a lie the first commit wrote to the database —
 * clearing an hour nobody touched."* The host holds the one-at-a-time guard
 * (`loading`); this file is the request.
 *
 * ⚠️ TWO ENDPOINTS, STRICTLY IN ORDER, AND THE SECOND INSIDE THE FIRST'S
 * ANSWER. `schedule-cell.js:132-135`: *"TaskRecurrenceService anchors the next
 * occurrence on the task's due date, so a rule sent alongside a new date would
 * be anchored on the old one."* `await` is what "inside its `.then`" is spelt
 * as here; the ordering is the promise, not the syntax.
 *
 * ⚠️ AND EACH ONLY IF IT MOVED. *"OK over an untouched panel is how a reader
 * closes it after looking, and answering 'Saved' to a request nobody made is a
 * claim about a write that did not happen."*
 *
 * ⚠️ THE BODY IS `schedulePayload(draft, was)`'S, NEVER HAND-BUILT. It sends
 * every `SCHEDULE_KEYS` key on every OK *"so that an absent one is never
 * mistaken for a cleared one"* — the controller filters with `only()`, which
 * drops ABSENT keys and keeps null ones — and never `reminder_offset_minutes`,
 * which the reader's own reminders replaced (R2). Both payload
 * builders arrive as `calc`, off `web/seams.ts`, so there is exactly one of
 * each in the product.
 *
 * ⚠️ THE WRITES GO THROUGH `web/write.ts`, NEVER INERTIA'S OWN `router` WRITE
 * VERBS AND NEVER `useForm` — `dev-docs/2026-09-06-pijuapp-work-surfaces.md`
 * §3.5, and that file's own docblock for why.
 *
 * ⚠️ AND SO DOES THE READ, through the same file's `read()`. `GET /items/{id}`
 * is a JSON endpoint, not an Inertia prop: an Inertia visit to it would answer
 * with no `X-Inertia` header and turn into a full navigation, blanking the page
 * over a read. `write.ts` exported only `post()` and `upload()` when batch 8m
 * built this file, so the read was a bare `fetch` here and
 * `Tests\Feature\WorkSurfacesWriteWithFetchTest::
 * test_no_governed_file_calls_fetch_directly` — which scans
 * `resources/js/web/app/**` with no exemption for a GET — flagged it. 8m
 * reported the conflict rather than working around it; the orchestrator added
 * `read()` beside the two writes (one more `send()` caller, `method: 'GET'`,
 * no CSRF header, since a GET changes nothing) and pointed this function at it.
 */

import { post, read, type Json } from '../../write';
import { t } from '../../t';
import type { RepeatRuleLike, ScheduleDraft, SchedulePayload, RecurrencePayload } from '../../seams';

/** What this file needs of the calculator — the two payload builders and nothing else. */
export interface SchedulePayloadBuilder {
  schedulePayload(draft: ScheduleDraft | null, was?: ScheduleDraft | null): SchedulePayload;
  recurrencePayload(rule: RepeatRuleLike | null): RecurrencePayload;
}

/** Which halves of the panel actually moved — `commit()`'s own `moved`. */
export interface ScheduleMoved {
  schedule: boolean;
  recurrence: boolean;
}

export type TaskRead =
  | { kind: 'ok'; task: Json }
  | { kind: 'refused'; error: string | null };

/**
 * What the commit produced.
 *
 * ⚠️ `stored` IS THE SERVER'S READ-BACK AND IT WINS. `TaskController::schedule()`
 * answers the five fields *off the model* — *"the service clears a time whose
 * date has gone"* — so the row shows `stored.due_date`, never the day that was
 * asked for. It is `null` when only the repeat rule moved, and then nothing
 * about the day did either.
 */
export type ScheduleWrite =
  | { kind: 'ok'; stored: Json | null }
  | { kind: 'refused'; error: string | null };

/**
 * One task, as the drawer asks for it — `schedule-cell.js:106-124`.
 *
 * ⚠️ A NON-JSON BODY IS NOT A CRASH. A lapsed session answers with a redirect
 * to the sign-in page, whose body is HTML; the `.catch()` on `json()` is the
 * same guard `web/write.ts`'s own `send()` makes, and a throwing `fetch`
 * (offline, DNS, a dropped connection) resolves to a refusal here rather than
 * rejecting, so no caller has to duplicate the branch.
 */
export async function taskById(id: number | string): Promise<TaskRead> {
  const answer = await read(`/items/${id}?prose=1`);

  if (answer.kind !== 'ok') {
    return { kind: 'refused', error: answer.kind === 'refused' ? answer.error : null };
  }

  const task = answer.body.task;

  if (task === null || typeof task !== 'object') {
    return { kind: 'refused', error: null };
  }

  return { kind: 'ok', task: task as Json };
}

/**
 * Save what the panel says about one task — `schedule-cell.js:143-171`.
 *
 * @param taskId The task the panel was opened for.
 * @param draft What the panel now says.
 * @param was What the task said when it was fetched. ⚠️ NOT OPTIONAL HERE:
 *        `schedulePayload()` needs it to decide whether an offset this control
 *        cannot even draw a tick beside was touched or merely carried.
 * @param moved Which half moved — nothing is posted for a half that did not.
 * @param calc The shared payload builders, off `web/seams.ts`.
 */
export async function saveSchedule(
  taskId: number | string,
  draft: ScheduleDraft,
  was: ScheduleDraft,
  moved: ScheduleMoved,
  calc: SchedulePayloadBuilder
): Promise<ScheduleWrite> {
  if (!moved.schedule && !moved.recurrence) {
    return { kind: 'ok', stored: null };
  }

  let stored: Json | null = null;

  if (moved.schedule) {
    const first = await post(
      `/items/${taskId}/schedule`,
      calc.schedulePayload(draft, was) as unknown as Json
    );

    if (first.kind === 'refused') {
      return { kind: 'refused', error: first.error ?? t('save_failed') };
    }

    // ⚠️ A QUEUED WRITE IS AN ACCEPTED WRITE WITH NO READ-BACK. The offline
    // outbox fabricates a 202 for two paths only (`/complete`, `/reopen`), so
    // this branch is unreachable today — but `write.ts` can hand it back, and
    // reading a fabricated body as the server's answer would put the outbox's
    // own `{queued: true}` where `stored.due_date` is expected. Left null,
    // which is the same "no read-back" the recurrence-only case already is.
    stored = first.kind === 'ok' ? first.body : null;
  }

  if (!moved.recurrence) {
    return { kind: 'ok', stored };
  }

  const second = await post(
    `/items/${taskId}/recurrence`,
    calc.recurrencePayload(draft.repeat) as unknown as Json
  );

  if (second.kind === 'refused') {
    return { kind: 'refused', error: second.error ?? t('save_failed') };
  }

  return { kind: 'ok', stored };
}
