/**
 * The top priority's tick on a web screen (Home, Plan): the completion door on the tick's own node, and the box drawn
 * from that node's state (dev-docs/2026-10-19-home-week-and-day-focus.md).
 *
 * ⚠️ THE NODE'S `aria-checked` IS THE TRUTH, NOT THE PROP. `toggleComplete()` writes the state it asks for onto the node
 * and nowhere else, and writes it back on a refusal or a declined question — while the prop only moves when the server's
 * re-ask lands, and never does for a write held in the outbox. Asking for `!task.done` made a second press offline send
 * a second complete, and drawing from `task.done` left the box empty. Home's Needs-you door asks the node too.
 *
 * ⚠️ THE OBSERVER IS ARMED BY THE PRESS, and its reading overrides `task.done` until the prop itself changes (a new
 * answer wins). `MutationObserver` rather than a return value because the refusal comes back long after `toggle()` has.
 */
import { useEffect, useRef, useState } from 'react';

import type { DayFocusData } from '@piju/ui/components/app/home/HomeIntentions';
import { loadComplete } from '../../complete';
import { toggleComplete } from '../../seams';

export function usePriorityTick<T extends DayFocusData | null>(data: T): { data: T; onTick: () => void } {
  const task = data?.today.task ?? null;
  const [live, setLive] = useState<boolean | null>(null);
  const watch = useRef<MutationObserver | null>(null);

  useEffect(() => setLive(null), [task?.id, task?.done]);
  useEffect(() => () => watch.current?.disconnect(), []);

  const onTick = (): void => {
    const node = document.querySelector('[data-priority-tick]');

    if (node === null) return;

    watch.current?.disconnect();
    watch.current = new MutationObserver(() => setLive(node.getAttribute('aria-checked') === 'true'));
    watch.current.observe(node, { attributes: true, attributeFilter: ['aria-checked'] });

    void loadComplete().then(() => toggleComplete(node, node.getAttribute('aria-checked') !== 'true'));
  };

  return {
    data: live === null || data === null || task === null
      ? data
      : { ...data, today: { ...data.today, task: { ...task, done: live } } },
    onTick,
  };
}
