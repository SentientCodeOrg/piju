/**
 * The write side of one `/mine` list row — the Tier B half of stage 2b's
 * inline editing, and the only place in this feature that calls `fetch`.
 * `ListHost.tsx` calls the hook once and the FACTORY it returns once per row
 * (`buildRow()`/`buildChild()`), never the hook itself in a loop — a `use*`
 * name earns its keep by being called unconditionally at the container's own
 * top level; what it hands back is a plain function, safe to call as many
 * times as there are rows.
 *
 * ⚠️ SEVEN ENDPOINTS, THE STAGE-2 MAP'S OWN §3 TABLE PLUS THE TWO
 * PERSON-SCOPED ONES:
 *
 *     POST /items/{id}/update       {[field]: value, base: {[field]: base}}  title, priority, due_date
 *     POST /items/{id}/assign       {assigned_to}                            no base
 *     POST /mine/items/{id}/place   {section_id, at: 'end'}                  no base  ← `/mine`
 *     POST /items/{id}/move         {section_id, at: 'end', space_id}         no base  ← a board
 *     POST /items/{id}/fields       {field_id, value}                        no base
 *     POST /items/{id}/labels       {label_ids}                              no base, the WHOLE board set
 *     POST /mine/items/{id}/labels  {mine_label_ids}                         no base, the WHOLE personal set
 *     POST /items/{id}/update       {title, source_url}                      no base, NO header
 *
 * ⚠️ AND THE SECTION PICKER'S OWN WRITE FORKS ON THE SURFACE —
 * `minePlacement.ts`. Everything in the next paragraph is `/mine`'s answer,
 * unchanged. On `/spaces/{space}` the sections in that menu are the BOARD'S,
 * they are `space_links` rows, and `MineVocabulary::place()` would refuse every
 * one of them (`section_id` is validated against the reader's PERSONAL board):
 * the write is `/items/{id}/move` with `space_id`, which is exactly what the
 * picker did before `place` existed.
 *
 * ⚠️ `place` REPLACED `/items/{id}/move` FOR THE SECTION PICKER **ON `/mine`**,
 * AND THE SWAP IS WHAT MAKES THE PICKER DRAWABLE ON EVERY ROW. A place used to be
 * `space_links.section_id`, composite-FK'd to `(task_id, tenant_id)`, so a
 * task living in a colleague's workspace could not be filed into one of the
 * reader's columns at all — which is why the picker was gated on
 * `ownsPickers` and read-only everywhere else. `mine_links` is keyed on
 * `(user_id, task_id)` and carries no tenant, so it is where the row sits on
 * THIS READER'S list whatever board the task is on:
 * dev-docs/2026-09-13-pijuapp-one-my-tasks.md §6.2.
 *
 * ⚠️ ONE MENU PRESS, TWO WRITES, AND THE SPLIT IS THIS FILE'S JOB.
 * `MineLabelMenu` hands back ONE array — the whole union of the row's board
 * labels and the reader's own — because a Tier A component has no transport
 * and must not learn that there are two endpoints behind it. Here the array
 * is split by vocabulary: an id in `mineLabels` goes to
 * `/mine/items/{id}/labels`, everything else to `/items/{id}/labels`, each
 * as its own whole-set replace.
 *
 * ⚠️ THE TWO ARE NOT A RACE, UNLIKE THE ADD/REMOVE ENDPOINT
 * `label-cell.blade.php` refused to invent. They write two different tables
 * — `label_task` (tenant-scoped, under RLS) and `mine_label_task`
 * (person-scoped, no tenant) — so neither can overwrite the other's answer,
 * and each is still the complete set for its own side.
 *
 * ⚠️ AND BOTH GO OUT ON EVERY PRESS, even the one that only touched a board
 * label. Each endpoint REPLACES a whole set, so resending an unchanged one is
 * a no-op; working out which half moved would mean keeping a shadow copy of
 * what was last sent, which is one more thing to get wrong than the extra
 * write costs. The personal call is skipped entirely when the reader has no
 * personal vocabulary at all, which is most readers on most days.
 *
 * ⚠️ WHICH IS ALSO WHY `onLabels` NEEDS NO SURFACE BRANCH, AND HAS NOT BEEN
 * GIVEN ONE. A personal-label set is meaningless on a board, and the server
 * already says so: `mineLabels` ships `[]` there, so `mineLabelIds` is empty,
 * so the existing `mineLabelIds.size === 0 ? [] : [...]` arm drops the personal
 * write before it is built. A second guard on the surface would state the same
 * rule a second time and let the two drift — verified by reading the
 * branch rather than assumed, and pinned by this file's own suite.
 *
 * ⚠️ `X-Offline-Queue: '1'` GOES ON EXACTLY ONE CALL SITE — `onUpdate()`,
 * because that is the only one `list-inline.js:900` sends it on
 * (`HELD_IF_OFFLINE`, `:274`). `onAssign`/`onMove`/`onField`/`onLabels`
 * carry no such header, on purpose: preserving that asymmetry rather than
 * smoothing it away is the stage-2 map's own explicit instruction.
 *
 * ⚠️ `body.queued === true` READS AS A SUCCESSFUL SAVE, THE SAME WAY VANILLA
 * DOES — AND IT NOW SAYS SO AS WELL. `list-inline.js:901-924`'s own `.then()`
 * calls `markSaved()` and `flash(row, true)` UNCONDITIONALLY, whether or not
 * the write is `queued`; the flag ADDS `TasksOffline.markPending(row)`, and
 * that half used to be missing here. It is not any more: `onUpdate` answers
 * `{ok: true, queued: true}` so the ROW can draw its own dashed marker (Tier
 * A has no class list to add one to), and calls `markTaskPending()` — the
 * `web/seams.ts` door onto `window.TasksOffline.markPendingTask` — so every
 * OTHER element on the document drawing the same task is marked too, which is
 * `markPendingTask()`'s own stated rule. `write.ts`'s `post()` already answers
 * `{kind: 'queued'}` for that response shape.
 *
 * ⚠️ AND ONLY `onUpdate` SAYS IT, because only `onUpdate` sends the header
 * that can produce it. A queued answer from any of the other five would mean
 * the outbox had started holding a write it has no rule for.
 *
 * ⚠️ `place` CARRIES NO `space_id` AND HAS NOWHERE TO PUT ONE; `move` CARRIES
 * ONE AND MUST. A person-scoped write has no board to follow at all, which is
 * why the `/mine` arm sends none. The old `/move` call omitted it too
 * (`list-inline.js:759`'s own call site never passed one), but for a weaker
 * reason — the server fell back to the task's home space, silently reordering a
 * board nobody was looking at (`board-dnd.js:76-85`). The board arm of the fork
 * does NOT carry that omission across: `minePlaceWrite()` answers the path and
 * the key together so the pair cannot be split.
 *
 * ⚠️ A CONFLICT IS JUST A REFUSAL HERE, NOT A SPECIAL CASE.
 * `App\Services\EditBase::split()` answers a per-field conflict with
 * `{success: false, conflict: true, error: __('app.edit_conflict'), ...}` at
 * 409 — since a row only ever sends ONE field per `/update` call, a conflict
 * on it fails the WHOLE response, and `write.ts`'s own `post()` already reads
 * that as `{kind: 'refused', error}`, indistinguishable from any other
 * refusal. `list-inline.js` itself has no separate conflict branch either —
 * `refuse()` is the only path a rejected promise takes.
 */

import { useCallback } from 'react';

import { post, type Json, type WriteResult } from '../../write';
import { admitUnreachable, commandQueue } from '../../offline/commandQueue/admit';
import { markTaskPending } from '../../seams';
import { MINE_PLACEMENT, minePlaceWrite, type MinePlacement } from './minePlacement';
import type {
  MineFieldSaveResult,
  MineMoveResult,
  MineRowEdit,
  MineRowEditResult,
  MineTitlePasteResult,
} from '@piju/ui/components/app/index';

/** `queued`/`ok` both read as a success from the row's own point of view — see this file's own docblock. */
function toResult(result: WriteResult): MineRowEditResult {
  if (result.kind === 'refused') return { ok: false, error: result.error };

  return { ok: true };
}

const HELD_IF_OFFLINE = { 'X-Offline-Queue': '1' };

/**
 * The endpoint's own answer for one field, out of the LIST
 * `TaskFieldService::forTask()` returns — `list-fields.js:180-197`'s
 * `answersOf()` folds the identical shape into a map; this reads the one
 * entry that matters rather than building the whole map for one field.
 */
function normalisedFieldValue(body: Record<string, unknown>, fieldId: number): string | undefined {
  const fields = body.custom_fields;

  if (!Array.isArray(fields)) return undefined;

  for (const entry of fields) {
    if (typeof entry !== 'object' || entry === null) continue;

    const record = entry as Record<string, unknown>;

    if (Number(record.id) !== fieldId) continue;

    return record.value === null || record.value === undefined ? '' : String(record.value);
  }

  return undefined;
}

/**
 * Builds the write callbacks for exactly one task id — see this file's own top
 * docblock on why this, not the hook itself, is what a caller invokes per row.
 *
 * @param mineLabelIds The reader's own label VOCABULARY, as a set — what
 *        decides which half of a menu press goes to which endpoint. Empty
 *        means the reader has made no personal labels, and the personal write
 *        is skipped entirely.
 */
function editFor(taskId: number, mineLabelIds: ReadonlySet<number>, placement: MinePlacement): MineRowEdit {
  const endpoint = (path: string): string => `/items/${taskId}/${path}`;
  const minePath = (path: string): string => `/mine/items/${taskId}/${path}`;
  // ⚠️ THE PATH AND `space_id` AS ONE ANSWER — `minePlacement.ts`. On `/mine`
  // this is `minePath('place')` with an empty `keys`, byte for byte what this
  // file has always sent.
  const place = minePlaceWrite(placement, taskId);

  return {
    async onUpdate(field, value, base) {
      // ⚠️ `base` IS ALWAYS SENT, NEVER OMITTED — `App\Services\EditBase::split()`
      // treats a `base` map with no entry for a field as "unchecked," so a
      // row's own CURRENT value (read from its own local state, whatever
      // that is — including `''` for a field it has never confirmed) is a
      // real claim, not an "I don't know" this hook has to detect and
      // withhold on the caller's behalf.
      const commands = commandQueue();
      const body: Json = { [field]: value, base: { [field]: base } };
      const type = field === 'due_date' ? 'task.schedule' : 'task.update';
      const result = await admitUnreachable(
        await post(endpoint('update'), body, commands === undefined ? HELD_IF_OFFLINE : undefined),
        { type, args: { task_id: taskId, ...body } },
        commands
      );

      if (result.kind === 'queued') {
        // ⚠️ THE TWINS FIRST, THE ROW'S OWN PROP SECOND. This marks every
        // `[data-task-id]` node on the document drawing this task — a card, a
        // sub-task row — exactly as `list-inline.js:922` does; the ROW itself
        // is React and is told through `queued` below, because Tier A has no
        // class list to write into.
        markTaskPending(taskId);

        return { ok: true, queued: true } satisfies MineRowEditResult;
      }

      return toResult(result);
    },

    async onAssign(assignedTo) {
      const result = await post(endpoint('assign'), { assigned_to: assignedTo });

      return toResult(result);
    },

    async onAddCollaborator(personId) {
      const result = await post(endpoint('followers'), { admin_id: personId });

      return toResult(result);
    },

    async onMove(sectionId) {
      const result = await post(place.path, { section_id: sectionId, at: 'end', ...place.keys });

      if (result.kind === 'refused') {
        return { ok: false, error: result.error, completed: false } satisfies MineMoveResult;
      }

      // Both endpoints answer `{completed: bool}` for an 'ok' response, which
      // is why one read-back serves the fork:
      // `MineItemController::place()` answers it exactly as
      // `TaskController::move()` does — dropping into a
      // done section still completes the task, and `MineVocabulary` checks
      // that against the PERSONAL board's own `is_done_section` rather than
      // through `TaskService::sectionCompletes()`, which would have found no
      // row and quietly answered false. A 'queued' answer carries no body at
      // all (`write.ts`'s own fabricated envelope) — unreachable here, since
      // the outbox holds no rule for this path — so this reports the task as
      // NOT (yet) completed rather than guessing.
      const completed = result.kind === 'ok' && result.body.completed === true;

      return { ok: true, completed } satisfies MineMoveResult;
    },

    async onField(fieldId, value) {
      const result = await post(endpoint('fields'), { field_id: fieldId, value });

      if (result.kind === 'refused') {
        return { ok: false, error: result.error } satisfies MineFieldSaveResult;
      }

      if (result.kind === 'queued') {
        return { ok: true } satisfies MineFieldSaveResult;
      }

      return { ok: true, value: normalisedFieldValue(result.body, fieldId) } satisfies MineFieldSaveResult;
    },

    async onLabels(labelIds) {
      // See this file's own docblock: one union in, two whole-set replaces
      // out, split by which vocabulary each id came from.
      const mine = labelIds.filter((id) => mineLabelIds.has(id));
      const board = labelIds.filter((id) => !mineLabelIds.has(id));

      const results = await Promise.all([
        post(endpoint('labels'), { label_ids: board }),
        ...(mineLabelIds.size === 0 ? [] : [post(minePath('labels'), { mine_label_ids: mine })]),
      ]);

      // ⚠️ THE FIRST REFUSAL WINS, AND A HALF-LANDED PRESS STILL READS AS A
      // FAILURE. The row rolls its whole optimistic set back on `ok: false`,
      // which over-corrects the half that did land — but the alternative is
      // a row that says it saved when one of its two sets did not, and the
      // next redraw settles it either way.
      const refused = results.find((result) => result.kind === 'refused');

      return refused === undefined ? { ok: true } : { ok: false, error: refused.error };
    },

    async onPasteLink(title, sourceUrl) {
      // ⚠️ NO `base` AND NO OFFLINE HEADER, THOUGH IT IS THE SAME ENDPOINT —
      // `list-inline.js:967-980` states both, and both are deliberate:
      //
      //   * no header, so `web/offline/offline.ts`'s allowlist does not match this
      //     write and it fails offline exactly as it always has. It READS
      //     `body.source_url` back — the STORED column, so a normalisation on
      //     the way in cannot leave the glyph pointing somewhere the row does
      //     not — and a queued write answers `{success: true, queued: true}`
      //     and nothing else, which would paint `undefined` where an address
      //     goes.
      //   * no `base`, because the title travelling here is the one the LOOKUP
      //     just wrote into the box a tick ago, not one the reader confirmed
      //     against a value the server rendered. `EditBase::split()` applies a
      //     field with no `base` entry unconditionally, which is what this
      //     write means.
      const result = await post(endpoint('update'), { title, source_url: sourceUrl });

      if (result.kind === 'refused') {
        return { ok: false, title, sourceUrl: null, error: result.error } satisfies MineTitlePasteResult;
      }

      // A 'queued' answer carries no body at all (`write.ts`'s own fabricated
      // envelope). It cannot happen here — this call sends no offline header —
      // and if it ever did, the address sent is the only one there is to keep.
      const stored = result.kind === 'ok' && typeof result.body.source_url === 'string' ? result.body.source_url : sourceUrl;

      return { ok: true, title, sourceUrl: stored } satisfies MineTitlePasteResult;
    },
  };
}

/**
 * `useMineRowEdit()()` — called once at `ListHost.tsx`'s own top level, and
 * the function it returns is called once per row inside
 * `buildRow()`/`buildChild()`.
 *
 * ⚠️ IT TAKES ONE ARGUMENT NOW, AND IT IS A PAGE FACT RATHER THAN A ROW ONE.
 * `page.mineLabels` is the reader's own vocabulary — the same set on every
 * row, because it belongs to the person and not to a board — and it is what
 * `onLabels` splits a menu press against. Memoised on the ids themselves
 * (joined, so a fresh array with the same contents does not rebuild every
 * row's callbacks on every render), which is the only reason the
 * `useCallback` has a dependency at all.
 *
 * @param mineLabels `page.mineLabels`. Omitted or empty behaves exactly as
 *        this hook did before personal labels existed: one label write, to
 *        the board endpoint.
 * @param placement Which surface this row is on, and the board it names —
 *        `minePlacement.ts`. Omitted is {@link MINE_PLACEMENT}, `/mine`'s own
 *        answer and every caller's before work-surfaces page 12, so the
 *        section picker's write is unchanged for `/mine`.
 */
export function useMineRowEdit(
  mineLabels: readonly { id: number }[] = [],
  placement: MinePlacement = MINE_PLACEMENT
): (taskId: number) => MineRowEdit {
  const key = mineLabels.map((label) => label.id).join(',');
  const { surface, spaceId } = placement;

  return useCallback(
    // Rebuilt on the placement's own two SCALARS, never on the object — a
    // container that builds `{surface, spaceId}` inline would otherwise hand
    // every row fresh callbacks on every render, which is the exact cost `key`
    // above is joined into a string to avoid.
    (taskId: number) => editFor(taskId, new Set(key === '' ? [] : key.split(',').map(Number)), { surface, spaceId }),
    [key, surface, spaceId]
  );
}
