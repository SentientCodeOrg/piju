/**
 * The row menu's own "complete" item — dev-docs/2026-09-26-subtask-tick-and-
 * open-children-toast.md, "The toast → Web", call site 3: `web/menu/row.ts:
 * 4722-4737`. Driven through the REAL `web/menu/row.ts`, imported for its
 * side effect (publishes `window.TasksMenu`, binds the document listeners),
 * the same shape `screens/App/__tests__/HomeTodayRowMenus.test.tsx` already
 * uses for this file — a plain `import`, not the `?raw` + `new Function`
 * harness the calendar/board suites need only because THEY replace a value
 * import (`overlayInert`) with nothing at all.
 *
 * `../undo` is mocked so this file asserts the WIRING — that a `complete`
 * answer carrying `openSubtaskIds` reaches `offerCompleteChildren` with those
 * ids and a reload that re-asks the view — rather than re-testing
 * `offerCompleteChildren`'s own behaviour, which `web/__tests__/undo.test.ts`
 * already covers against the real module.
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { offerCompleteChildren } = vi.hoisted(() => ({ offerCompleteChildren: vi.fn() }));

vi.mock('../../undo', () => ({ offerCompleteChildren }));

// `web/menu/row.ts` binds its own `t`/`tChoice` from a bare `PijuT` at module
// scope — undefined under vitest, so every label is its own key. Nothing
// below asserts a sentence, only the `data-menu-action` an item carries.

// Side-effect only — publishes `window.TasksMenu` and binds the module's real
// document listeners, exactly as `HomeTodayRowMenus.test.tsx` does.
import '../row';

function taskRow(id: string, over: Record<string, string> = {}): HTMLElement {
  const el = document.createElement('div');

  el.setAttribute('data-task-row', '');
  el.setAttribute('data-task-id', id);

  for (const name of Object.keys(over)) el.setAttribute(name, over[name]);

  document.body.appendChild(el);

  return el;
}

function menu(): { openMenu: (el: Element, at: { x: number; y: number }) => void } {
  return (window as unknown as { TasksMenu: { openMenu: (el: Element, at: { x: number; y: number }) => void } })
    .TasksMenu;
}

function actionItem(action: string): HTMLElement {
  const item = document.querySelector(`[data-menu-action="${action}"]`);

  if (item === null) throw new Error(`no menu item for action "${action}"`);

  return item as HTMLElement;
}

beforeEach(() => {
  document.body.innerHTML = '';
  offerCompleteChildren.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.querySelectorAll('.tasks-menu').forEach((panel) => panel.remove());
});

it('offers offerCompleteChildren with the answer’s ids and a reload once "Done" is pressed', async () => {
  const el = taskRow('9');

  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ success: true, openSubtaskIds: [3, 4] }), { status: 200 }))
  );

  menu().openMenu(el, { x: 0, y: 0 });
  actionItem('complete').click();

  await vi.waitFor(() => expect(offerCompleteChildren).toHaveBeenCalledTimes(1));

  const [ids, reload] = offerCompleteChildren.mock.calls[0];

  expect(ids).toEqual([3, 4]);
  expect(typeof reload).toBe('function');
});

it('never offers on a reopen', async () => {
  const el = taskRow('9', { 'data-done': '1' });

  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 }))
  );

  menu().openMenu(el, { x: 0, y: 0 });
  actionItem('reopen').click();

  await vi.waitFor(() => expect((fetch as ReturnType<typeof vi.fn>)).toHaveBeenCalled());

  expect(offerCompleteChildren).not.toHaveBeenCalled();
});

it('never offers when the complete answer carries no open sub-tasks', async () => {
  const el = taskRow('9');

  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 }))
  );

  menu().openMenu(el, { x: 0, y: 0 });
  actionItem('complete').click();

  await vi.waitFor(() => expect((fetch as ReturnType<typeof vi.fn>)).toHaveBeenCalled());

  expect(offerCompleteChildren).not.toHaveBeenCalled();
});
