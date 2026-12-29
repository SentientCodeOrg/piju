/**
 * Column arrangement for `/mine`'s list — the Tier B half of stage 2's own
 * column-heading menu (`resources/js/ui/app/mine/MineColumnHead.tsx`'s
 * `menu` prop, `MineColumnAddPanel`'s `+`). Holds the one `columns` array
 * `MineListView`/`MineColumnHead` already share by reference, moves it in
 * response to a press, and POSTs the result — `list-columns.js`'s own three
 * jobs (`current()`+`apply()`, the click delegate, `save()`), minus the DOM
 * replay: see `MineColumnArrange.ts`'s own docblock for why that part is not
 * ported.
 *
 * ⚠️ THE LOCKED NAME COLUMN NEVER REACHES `MineColumnArrange.ts`. `columns[0]`
 * is always it (`MineColumn`'s own docblock); every arrangement function down
 * there operates on `columns.slice(1)`, and the locked entry is re-prepended,
 * UNCHANGED, before the result is stored or sent — exactly as vanilla's own
 * `current()` never reads a name `<th>` at all, because it carries no
 * `data-col`.
 *
 * ⚠️ ONE STATE UPDATE PER PRESS, NOT A DOM REPLAY. `MineListView.tsx:111,245`
 * (stage 1's own comment) already shares one `columns` array by reference
 * with `MineColumnHead`/every row's cells — the stage-2 map's own "easier
 * than it looks, do not over-engineer". `setColumns()` below is the whole of
 * what `list-columns.js:231-275`'s `apply()` did by hand.
 *
 * ⚠️ FIRE AND FORGET — `list-columns.js:405-421`'s own words, ported: *"Nothing
 * to say. The column moved."* `save()` never awaits its own `post()`, never
 * reads what came back, and never rolls the column back on a refusal — the
 * arrangement is already on screen, and a save nobody could store is one the
 * reader re-makes next time rather than one that snaps back under their hand.
 * No toast, no rollback, exactly as asked.
 *
 * ⚠️ NOT A RAW `fetch`, AND NOT LITERALLY `keepalive: true` EITHER —
 * DISCLOSED, NOT SILENT. `Tests\Feature\WorkSurfacesWriteWithFetchTest`
 * refuses a bare `fetch(` anywhere under `resources/js/web/app/**`, so this
 * goes through `resources/js/web/write.ts`'s own `post()` — CSRF header,
 * `Accept`, both the `response.ok` AND `payload.success` checks, all in the
 * one place every other stage-2 write already goes through
 * (`useMineRowEdit.ts`'s identical choice). `post()` has no `keepalive`
 * option today, so the literal browser flag `list-columns.js:417` sets is NOT
 * reproduced — `write.ts` is shared infrastructure outside this batch's own
 * files (`extraHeaders` is its own precedent for how small an addition would
 * close this gap: one more optional parameter, purely additive). What IS
 * reproduced, in full, is the BEHAVIOUR the flag exists in service of: the
 * response is never read for anything this hook does, and `post()` itself
 * never rejects (a thrown `fetch` resolves to `{kind: 'refused', ...}`), so
 * the `.catch()` below is a no-op kept only for symmetry with vanilla's own.
 *
 * ⚠️ RE-SEEDS ON A WORKSPACE SWITCH, THE SAME CALL `ListHost.tsx`'s own
 * `openBranches` ALREADY MAKES FOR THE IDENTICAL REASON (that file's own
 * docblock): a workspace switch changes which board this page arranges, and
 * carrying one board's local rearrangement across to another's `columns`
 * would show — and could even SAVE — an arrangement that was never asked for
 * on the new board. `seededFor` skips the effect on mount; `useState` above
 * has already read the right value before the first paint.
 */

import { useEffect, useRef, useState } from 'react';

import { post } from '../../write';
import {
  encodeColumns,
  mineColumnMoveStates,
  moveColumn,
  setColumnHidden,
  type MineColumnArrangementEntry,
  type MineColumnMoveState,
} from '@piju/ui/components/app/mine/MineColumnArrange';
import type { MineColumn } from '@piju/ui/components/app/index';

/** `list-columns.js:41`'s own `ENDPOINT` — `App\Http\Controllers\PreferencesController` (or its equivalent), unchanged. */
const COLUMNS_ENDPOINT = '/preferences/columns';

export interface UseMineColumnsResult {
  /** The full arrangement, locked name column included — pass straight to `MineListView`/`WindowedMineList`'s own `columns` prop and to `MineColumnAddPanel`'s `columns` prop. */
  columns: MineColumn[];
  /** One entry per ARRANGEABLE column (never the locked one), keyed by `key` — `MineColumnHeadMenu.moveState`'s own source, looked up per heading. */
  moveStates: Record<string, MineColumnMoveState>;
  /** Wire straight to `MineColumnHeadMenu.onMove` for every non-locked column. */
  onMove: (key: string, direction: 'left' | 'right') => void;
  /** Wire straight to `MineColumnHeadMenu.onHide` for every non-locked column. */
  onHide: (key: string) => void;
  /** Wire straight to `MineColumnAddPanel.onShow`. */
  onShow: (key: string) => void;
}

/**
 * `list-columns.js:405-421`'s own `save()` — see this file's own top
 * docblock for what is, and is not, reproduced.
 */
function save(spaceId: number | null, arrangement: readonly MineColumnArrangementEntry[]): void {
  void post(COLUMNS_ENDPOINT, { space_id: spaceId ?? 0, columns: encodeColumns(arrangement) }).catch(() => {
    // Nothing to say. The column moved.
  });
}

/** `columns[0]`, only when it is genuinely the locked entry — defensive against an empty/malformed array a fixture might hand in; `MineListView.tsx` makes the identical assumption unconditionally. */
function lockedOf(columns: readonly MineColumn[]): MineColumn | null {
  return columns.length > 0 && columns[0].locked ? columns[0] : null;
}

function arrangeableOf(columns: readonly MineColumn[]): MineColumn[] {
  return lockedOf(columns) === null ? columns.slice() : columns.slice(1);
}

/**
 * `initialColumns` is `page.columns` (or `page.columnOrder` resolved into
 * full `MineColumn`s) — this reader's own arrangement as `MineScreen`/
 * `ColumnPreference::resolve()` sent it. `spaceId` is `page.pickerSpaceId`,
 * the SAME board `ListHost.tsx`'s `openBranchKey()` keys its own storage on
 * and `window.TASKS_SPACE_ID` names in Blade — what `space_id` is posted as.
 */
export function useMineColumns(initialColumns: MineColumn[], spaceId: number | null): UseMineColumnsResult {
  const [columns, setColumns] = useState<MineColumn[]>(initialColumns);

  const seededFor = useRef(spaceId);

  useEffect(() => {
    if (seededFor.current === spaceId) return;

    seededFor.current = spaceId;
    setColumns(initialColumns);
  }, [spaceId, initialColumns]);

  function commit(nextArrangeable: MineColumn[]): void {
    const locked = lockedOf(columns);
    const next = locked === null ? nextArrangeable : [locked, ...nextArrangeable];

    setColumns(next);
    save(spaceId, nextArrangeable);
  }

  function withArrangement(mutate: (arrangeable: MineColumn[]) => MineColumn[]): void {
    const arrangeable = arrangeableOf(columns);
    const next = mutate(arrangeable);

    // Same reference back means the move/hide was refused or named no
    // column — `MineColumnArrange.ts`'s own contract. Disabled buttons keep
    // a reader from reaching this in practice; skipping the commit here
    // means it costs neither a re-render nor a wasted save if they do.
    if (next === arrangeable) return;

    commit(next);
  }

  return {
    columns: columns === initialColumns ? columns : [
      ...columns.filter(column => initialColumns.some(fresh => fresh.key === column.key)).map(column => ({
        ...initialColumns.find(fresh => fresh.key === column.key)!, hidden: column.hidden,
      })),
      ...initialColumns.filter(fresh => !columns.some(column => column.key === fresh.key)),
    ],
    moveStates: mineColumnMoveStates(arrangeableOf(columns)),
    onMove: (key, direction) => withArrangement((arr) => moveColumn(arr, key, direction === 'left' ? -1 : 1)),
    onHide: (key) => withArrangement((arr) => setColumnHidden(arr, key, true)),
    onShow: (key) => withArrangement((arr) => setColumnHidden(arr, key, false)),
  };
}
