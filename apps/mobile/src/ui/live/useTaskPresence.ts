/**
 * One open task's notices on the phone — "Marta is writing…", "…is editing the
 * description…". The socket is `./socket`'s; the rest is `core/view/liveTask`.
 *
 * ⚠️ `at` NULL JOINS NOTHING: a reader whose rights are not `=== true` (unknown
 * is not yes), or one with no id yet. Names come from `people` — the board's own
 * stored people — never from the wire; an id it does not know is dropped.
 *
 * ⚠️ A SENTENCE IS THE SHARED `someone_*` KEY, `singular|plural` with `:names` (`choice`);
 * a key that comes back as itself (never translated) falls back to bare names.
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { openerOver, type LivePort, type TaskLive } from '@piju/core/view/liveTask';
import { EDITING, TYPING, type Doing } from '@piju/core/wire/live';
import { choice } from '@piju/ui/mine-labels';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { useApp } from '../state';
import { livePort } from './socket';

export interface Doer { id: number; name: string }

const NONE: string[] = [];
const idle = () => () => undefined;

export function line(key: string, text: string, names: string[]): string {
  if (names.length === 0) return '';
  if (text === '' || text === key) return names.join(', ');

  return choice(text, names.length).replaceAll(':names', names.join(', '));
}

export function useTaskPresence(at: { spaceId: number; taskId: number } | null, people: readonly Doer[] | null | undefined, port: LivePort = livePort) {
  const app = useApp();
  const words = taskDetailLabels(app.locale);
  const open = useMemo(() => openerOver(port), [port]);
  const [live, setLive] = useState<TaskLive | null>(null);
  const known = useRef(people);
  known.current = people;
  const viewerId = app.me;
  const on = at !== null && typeof viewerId === 'number';
  const { spaceId, taskId } = at ?? { spaceId: 0, taskId: 0 };
  useEffect(() => {
    if (!on) return;
    const opened = open({ spaceId, taskId, viewerId: viewerId as number, resolve: by => known.current?.find(one => one.id === by)?.name });
    setLive(opened);
    return () => { opened.close(); setLive(null); };
  }, [on, open, spaceId, taskId, viewerId]);
  const typing = useSyncExternalStore(live?.onChange ?? idle, () => live?.names(TYPING) ?? NONE);
  const editing = useSyncExternalStore(live?.onChange ?? idle, () => live?.names(EDITING) ?? NONE);
  const typingLine = useMemo(() => line('someone_typing', words.typing, typing), [words.typing, typing]);
  const editingLine = useMemo(() => line('someone_editing_description', words.editing, editing), [words.editing, editing]);
  return { typingLine, editingLine, say: (kind: Doing) => live?.say(kind) };
}
