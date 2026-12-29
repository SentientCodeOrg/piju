/**
 * One open task's notices — "Marta is writing…", "…is editing the description…".
 *
 * ⚠️ THE SAME CODE IN MAIN AND IN A TASK WINDOW; only the `LivePort` differs
 * (`live/socket.ts` in main, a bridge to it in a window). Names come from
 * `resolve` — the panel's own board people — never from the wire; an id it
 * does not know is dropped (`core/view/presence`).
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { openerOver, type LiveTask, type OpenLive, type TaskLive } from '@piju/core/view/liveTask';
import { EDITING, TYPING, type Doing } from '@piju/core/wire/live';
import { tChoice } from '../../../../resources/js/web/t';

export { openerOver };
export type { LiveTask, OpenLive, TaskLive };

const NONE: string[] = [];
const idle = () => () => undefined;

/** `TaskSurface`'s `composeDoing`: a key that resolves to itself falls back to the bare names. */
function line(key: string, people: string[], said: string): string {
  return people.length === 0 ? '' : said === '' || said === key ? people.join(', ') : said;
}

/**
 * The two lines and the two whispers for the task on screen. `at` null — no
 * socket, rights not known to be yes, nothing to say it as — joins nothing.
 */
export function useTaskLive(open: OpenLive | undefined, at: Pick<LiveTask, 'spaceId' | 'taskId' | 'viewerId'> | null, resolve: LiveTask['resolve']) {
  const [live, setLive] = useState<TaskLive | null>(null);
  const names = useRef(resolve);
  names.current = resolve;
  const { spaceId, taskId, viewerId } = at ?? { spaceId: 0, taskId: 0, viewerId: 0 };
  const on = open !== undefined && at !== null;
  useEffect(() => {
    if (!on) return;
    const opened = open({ spaceId, taskId, viewerId, resolve: by => names.current(by) });
    setLive(opened);
    return () => { opened.close(); setLive(null); };
  }, [on, open, spaceId, taskId, viewerId]);
  const typing = useSyncExternalStore(live?.onChange ?? idle, () => live?.names(TYPING) ?? NONE);
  const editing = useSyncExternalStore(live?.onChange ?? idle, () => live?.names(EDITING) ?? NONE);
  // The keys stay literal at the `tChoice(` call, which is what TranslationUsageTest reads.
  const typingLine = useMemo(() => line('someone_typing', typing, typing.length === 0 ? '' : tChoice('someone_typing', typing.length, { names: typing.join(', ') })), [typing]);
  const editingLine = useMemo(() => line('someone_editing_description', editing, editing.length === 0 ? '' : tChoice('someone_editing_description', editing.length, { names: editing.join(', ') })), [editing]);
  return { typingLine, editingLine, say: (kind: Doing) => live?.say(kind) };
}
