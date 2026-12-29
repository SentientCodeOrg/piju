/**
 * The web's row cursor (`web/cursor/row.ts`) on the desktop: ↑/↓ walk every
 * task row on screen and, with the panel open, the panel follows. The module
 * is the web's own; this file is its host — `window.TaskDrawer`, which the web
 * gets from `TaskPanelHost`, and the desktop's overlay marks.
 *
 * ⚠️ THE FENCE IS THE DESKTOP'S `[role="dialog"]` (`chrome/shortcuts.ts`'s
 * `covered()`), LESS THE PANEL'S OWN SIDE SHEET — the web's arrows work in
 * every place its panel is drawn — and `[role="menu"]`, which the row menu
 * wears where the web's wears `.tasks-menu`.
 */

import { useEffect, useRef } from 'react';
import type { Db } from '@piju/core/store/db';
import type { TaskRef } from './shared';
import { OVER_PANEL } from '../chrome/shortcuts';
import type { RowCursorApi } from '../../../../resources/js/web/cursor/row';
import '../../../../resources/js/web/cursor/row';

interface Host {
  TaskDrawer?: { open?: (id: string) => void };
  TasksRowCursor?: RowCursorApi;
  PijuRowCursorOverlays?: string;
}

const host = window as unknown as Host;
// `:not([hidden])`: the rich editor keeps its menus in the document, hidden, while shut.
host.PijuRowCursorOverlays = OVER_PANEL;

/**
 * The row drawn for a task id — `row.ts`'s own `rowFor()`, preferring
 * whichever drawing already carries `is-cursor`.
 *
 * ⚠️ A TASK CAN BE DRAWN TWICE — Home's "Latest tasks" and that task's own
 * space card — and a bare `querySelector` always answers the FIRST one in
 * document order, whichever drawing the cursor actually sits on. `row.ts`
 * paints `is-cursor` onto that one (`paint()`), so reading the class back is
 * this host's own way of asking "which drawing, not just which id" without a
 * second, internal notion of the cursor to keep in step with the one `row.ts`
 * already owns.
 */
const rowFor = (id: string | number) =>
  document.querySelector(`[data-task-row][data-task-id="${id}"].is-cursor`)
  ?? document.querySelector(`[data-task-row][data-task-id="${id}"]`);

/**
 * Publishes `window.TaskDrawer` for the screen that owns the panel.
 *
 * ⚠️ A ROW NAMES ITS TASK BY ID ALONE. A server id is unique, but two
 * workspaces' fixtures share ids: the row's own `data-tenant-id` wins where it
 * wears one (the list), else the open panel's workspace — `PostIts.ts`'s rule.
 */
export function useRowCursor(db: Db, panel: TaskRef | undefined, openTask: (task: TaskRef) => unknown): void {
  const live = useRef({ db, panel, openTask });
  /** The task `row.ts` last sent the panel to — its cursor may be past it by the time it opens. */
  const asked = useRef('');
  live.current = { db, panel, openTask };

  useEffect(() => {
    host.TaskDrawer = {
      open: id => {
        const { db: at, panel: open, openTask: go } = live.current;
        // Already showing this task: nothing is about to change, so nothing
        // must remember having asked — the panel-effect below, which is what
        // clears `asked` on a real answer, will never see this id move.
        if (open && String(open.taskId) === id) { asked.current = ''; return; }
        asked.current = id;
        const named = rowFor(id)?.getAttribute('data-tenant-id');
        void at.get<{ tenant_id: number }>('select tenant_id from tasks where id = ? order by tenant_id = ? desc limit 1',
          [Number(id), named ? Number(named) : open?.tenantId ?? 0])
          .then(row => {
            // A later `open()` has already asked for something else — that
            // request owns `asked` now, and this stale answer opens nothing.
            if (asked.current !== id) return;
            if (!row) { asked.current = ''; return; }
            if (live.current.db === at) go({ tenantId: row.tenant_id, taskId: Number(id) });
          })
          .catch(() => { if (asked.current === id) asked.current = ''; });
      },
    };
    return () => { delete host.TaskDrawer; };
  }, []);

  // ⚠️ A PRESS OPENS THE PANEL WITHOUT `row.ts` HEARING IT — react-native-web's
  // Pressable stops the click — so the cursor is put on the open row here, as
  // the web's containers do through `putOn`. Not for a follow: a held arrow is already further on.
  // ponytail: a press on Home's Today clock puts the cursor on the task's card row, not a peer.
  useEffect(() => {
    if (!panel) return;
    if (String(panel.taskId) === asked.current) { asked.current = ''; return; }
    host.TasksRowCursor?.putOn?.(rowFor(panel.taskId));
  }, [panel?.tenantId, panel?.taskId]);
}
