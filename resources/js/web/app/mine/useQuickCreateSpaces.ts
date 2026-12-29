/**
 * Where the quick-create popover's space chip may file a task — the list quick
 * add already reads (`GET /quick-add/boards`: the reader's own "My tasks" first,
 * then every board they may write in). Read each time a popover opens; a failed or malformed answer is an empty list, which hides the
 * chip rather than offering somewhere the create would refuse.
 *
 * The ids are what `mineCalendarEndpointFor()` takes: a number, or `personal`
 * for a My tasks that does not exist yet (`POST /personal/items` makes it).
 */

import { useEffect, useState } from 'react';

import { read } from '../../write';

import type { QuickCreateSpace } from '../../../ui/app/mine/QuickCreatePopover';

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Exported for the test: quick add's own answer shape, read defensively. */
export function quickCreateSpacesFrom(answer: unknown): QuickCreateSpace[] {
  const body = (answer !== null && typeof answer === 'object' ? answer : {}) as Record<string, unknown>;
  const personal = (Array.isArray(body.personals) ? body.personals[0] : null) ?? body.personal;
  const rows: QuickCreateSpace[] = [];

  if (personal !== null && typeof personal === 'object') {
    const one = personal as Record<string, unknown>;

    rows.push({ id: typeof one.id === 'number' ? String(one.id) : 'personal', name: text(one.name) });
  }

  for (const board of Array.isArray(body.boards) ? body.boards : []) {
    const one = board as Record<string, unknown>;

    if (typeof one?.id === 'number') {
      rows.push({ id: String(one.id), name: text(one.name), workspace: text(one.workspace) || null });
    }
  }

  return rows.filter((row) => row.name !== '');
}

export function useQuickCreateSpaces(enabled: boolean): QuickCreateSpace[] {
  const [spaces, setSpaces] = useState<QuickCreateSpace[]>([]);

  useEffect(() => {
    if (!enabled) return undefined;

    let alive = true;

    void read('/quick-add/boards')
      .then((result) => (result.kind === 'queued' ? [] : quickCreateSpacesFrom(result.body)))
      .then((rows) => {
        if (alive) setSpaces(rows);
      });

    return () => {
      alive = false;
    };
  }, [enabled]);

  return spaces;
}
