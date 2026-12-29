/**
 * Which row facts a screen draws — the web's own `column_preferences` row,
 * `GET|PUT /api/v1/preferences/columns` (`packages/core/wire/columns.ts`).
 *
 * ⚠️ CACHED THE SAME WAY THE INBOX'S OWN MARK IS (`InboxScreen.tsx`'s
 * `readMark`/`writeMark`) — a row's own shown/hidden set is a small local
 * fact, not a task, so there is no queue for it: a phone with no signal draws
 * whatever it last heard rather than every column, and a save that fails
 * reverts and says so rather than leaving the switch lying about what is on
 * the wire.
 *
 * ⚠️ `available` NAMES ONLY THE KEYS THE SERVER'S ANSWER ACTUALLY CARRIES —
 * a board that offers no `assignee` column, or a reader in one workspace who
 * is never sent `workspace`, gets no switch for it in `DisplaySheet` either;
 * a switch for a key the server never offered would toggle nothing.
 *
 * ⚠️ `app` ITSELF NEVER SITS IN AN EFFECT/CALLBACK DEPENDENCY ARRAY — `useApp()`
 * hands back a fresh object every render in more than one screen's own test
 * harness (and would be free to in the real app too), and this hook's own
 * network/cache effects must run once per `spaceId`, not once per render.
 * `appRef` is read inside those effects instead; `spaceId` is the one fact
 * that legitimately restarts them.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';

import { fetchColumns, saveColumns, type ColumnSetting } from '@piju/core/wire/columns';
import { readMark, writeMark } from '@piju/core/store/store';
import { surfaceStrings } from '@piju/ui/generated/surface';
import type { RowColumnKey } from '@piju/ui/components/app/task/TaskRowContent';
import { useApp } from './state';
import { useNotice } from './parts';

const KNOWN: readonly RowColumnKey[] = ['due', 'label', 'priority', 'assignee', 'space', 'workspace'];
const markName = (spaceId: number): string => `row_columns_${spaceId}`;

function known(key: string): key is RowColumnKey {
  return (KNOWN as readonly string[]).includes(key);
}

function project(columns: readonly ColumnSetting[]): { available: RowColumnKey[]; hidden: Set<RowColumnKey> } {
  const available: RowColumnKey[] = [];
  const hidden = new Set<RowColumnKey>();

  for (const column of columns) {
    if (!known(column.key)) continue;
    available.push(column.key);
    if (column.hidden) hidden.add(column.key);
  }

  return { available, hidden };
}

export interface RowColumnsState {
  /** Only the keys this space's answer actually carries. */
  available: readonly RowColumnKey[];
  hidden: ReadonlySet<RowColumnKey>;
  /** Applies the whole next set — draft or direct, `DisplaySheet`'s own call. */
  setHidden: (next: ReadonlySet<RowColumnKey>) => void;
}

/**
 * @param spaceId The board, or 0 for My tasks — `ColumnPreference::ANY_SPACE`.
 */
export function useRowColumns(spaceId: number): RowColumnsState {
  const app = useApp();
  const notice = useNotice();
  const appRef = useRef(app);
  appRef.current = app;

  const [columns, setColumns] = useState<readonly ColumnSetting[]>([]);
  const [available, setAvailable] = useState<readonly RowColumnKey[]>([]);
  const [hidden, setHiddenState] = useState<ReadonlySet<RowColumnKey>>(new Set());
  const loadedFromWire = useRef(false);
  const columnsRef = useRef(columns);
  columnsRef.current = columns;
  // ⚠️ ONE COUNTER, SHARED BY REFRESH AND SAVE — a GET and a PATCH can both be
  // in flight at once (a focus refresh while a toggle's save is still out, or
  // the reverse), and whichever started first must not win just because it
  // answers last. Every network call this hook starts takes the next number;
  // an answer only applies while it is still the newest one outstanding, so a
  // stale refresh can never stomp a fresher save, and a failed save's revert
  // can never stomp a refresh that has since taken over.
  const requestId = useRef(0);

  const apply = useCallback((next: readonly ColumnSetting[]) => {
    setColumns(next);
    const projected = project(next);
    setAvailable(projected.available);
    setHiddenState(projected.hidden);
  }, []);

  // The cached answer, for the first frame — offline or before the network
  // round trip lands, exactly `InboxScreen`'s own `readMark` idiom.
  //
  // ⚠️ RESETS ON EVERY `spaceId`, INCLUDING THE FIRST — this hook's own state
  // otherwise survives a board switch inside the same mounted screen, and
  // board A's shown/hidden set would sit there, correct-looking, until board
  // B's own answer happened to land.
  useEffect(() => {
    let alive = true;
    loadedFromWire.current = false;
    apply([]);

    void readMark(appRef.current.db, markName(spaceId)).then((raw) => {
      if (!alive || !raw || loadedFromWire.current) return;

      try {
        apply(JSON.parse(raw) as ColumnSetting[]);
      } catch {
        // A corrupt cache is the same as no cache — the refresh below still runs.
      }
    }).catch(() => {
      // No mark store yet (or none of this row's business) — the refresh below still runs.
    });

    return () => { alive = false; };
  }, [spaceId, apply]);

  const refresh = useCallback(() => {
    const transport = appRef.current.transport;

    if (!transport) return;

    const id = ++requestId.current;

    void fetchColumns(transport, spaceId).then((answer) => {
      loadedFromWire.current = true;
      if (id !== requestId.current) return; // superseded by a newer refresh or a save
      apply(answer.columns);
      void writeMark(appRef.current.db, markName(spaceId), JSON.stringify(answer.columns));
    }).catch(() => {
      // Offline, or an older server with nothing to say: keep what is shown.
    });
  }, [spaceId, apply]);

  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));

  const setHidden = useCallback((next: ReadonlySet<RowColumnKey>) => {
    const before = columnsRef.current;
    const nextColumns = before.map((column) => known(column.key) && next.has(column.key) !== column.hidden
      ? { ...column, hidden: next.has(column.key) }
      : column);

    apply(nextColumns);

    const transport = appRef.current.transport;

    // ponytail: no transport (offline/no pairing) — the optimistic apply above
    // IS the answer; nothing here saves it or reverts it. A future sync pass
    // is what would reconcile it, not this hook.
    if (!transport) return;

    const id = ++requestId.current;

    void saveColumns(transport, spaceId, nextColumns).then((answer) => {
      if (id !== requestId.current) return; // a refresh or a later save has since taken over
      apply(answer.columns);
      void writeMark(appRef.current.db, markName(spaceId), JSON.stringify(answer.columns));
    }).catch(() => {
      if (id !== requestId.current) return; // don't revert over state a newer request already applied
      apply(before);
      const locale = appRef.current.locale;
      notice(surfaceStrings[locale]?.mobile_columns_save_failed ?? surfaceStrings.en.mobile_columns_save_failed);
    });
  }, [spaceId, apply, notice]);

  return { available, hidden, setHidden };
}
