import { afterEach, expect, it, vi } from 'vitest';
import menuSource from '../../../menu/row.ts?raw';
import overlayInertSource from '../../../chrome/overlayInert.ts?raw';
import { browserScript, preludeOf } from '../../../../../../tests/js/helpers/typescript.mjs';

/**
 * `web/menu/row.ts` imports two names from `web/chrome/overlayInert.ts` —
 * `closeOverlayAround`, which `leaveModal()` calls, and `OVERLAY_ROOTS`,
 * which `openMenu()` resolves `current.modal` with. `browserScript()` BLANKS
 * a value import rather than resolving it, so without this prelude the very
 * first `openMenu()` is a `ReferenceError` under `'use strict'`. See
 * `preludeOf()`'s own docblock for why it is an IIFE around the real module
 * and not a stub.
 */
const overlayPrelude = (): string =>
  preludeOf(overlayInertSource, ['closeOverlayAround', 'OVERLAY_ROOTS']);

afterEach(() => vi.unstubAllGlobals());

it.each((['success', 'queued', 'refused', 'cancelled'] as const).flatMap(result => [false, true].map(inDrawer => ({ result, inDrawer }))))('settles a board delete: $result (parent drawer: $inDrawer)', async ({ result, inDrawer }) => {
  const page = document.implementation.createHTMLDocument();
  page.body.innerHTML = `<div ${inDrawer ? 'id="tasks-drawer"' : ''}><div data-task-row data-task-id="2" data-can-edit="1"></div></div>`;
  const reload = vi.fn();
  const offer = vi.fn();
  const dismissIf = vi.fn();
  const reloadPanel = vi.fn();
  const receive = vi.fn((event: Event) => event.preventDefault());
  page.addEventListener('tasks:task-deleted', receive);
  const fetching = vi.fn(async () => new Response(JSON.stringify({ success: result !== 'refused', queued: result === 'queued' }), { status: result === 'refused' ? 403 : 200 }));
  vi.stubGlobal('fetch', fetching);
  const host = {
    clearTimeout: window.clearTimeout.bind(window), setTimeout: window.setTimeout.bind(window),
    innerWidth: 1200, innerHeight: 800, addEventListener: vi.fn(), alert: vi.fn(),
    location: { reload }, TasksTaskUndo: { offer }, TaskDrawer: { dismissIf, reload: reloadPanel },
    TasksDeleteDialog: { ask: vi.fn(async () => result === 'cancelled' ? null : 'delete') },
    TasksMenu: undefined as unknown as { openMenu: (card: Element, at: { x: number; y: number }) => void },
  };
  new Function('window', 'document', overlayPrelude() + browserScript(menuSource))(host, page);
  host.TasksMenu.openMenu(page.querySelector('[data-task-id]')!, { x: 0, y: 0 });
  (page.querySelector('[data-menu-action="delete"]') as HTMLElement).click();
  await vi.waitFor(() => {
    if (result === 'refused') expect(host.alert).toHaveBeenCalled();
    else if (result !== 'cancelled') expect(receive).toHaveBeenCalledTimes(1);
    else expect(host.TasksDeleteDialog.ask).toHaveBeenCalled();
  });
  expect(reload).not.toHaveBeenCalled();
  expect(page.querySelector('[data-task-id="2"]')).not.toBeNull();
  expect(offer).toHaveBeenCalledTimes(result === 'success' ? 1 : 0);
  expect(dismissIf).toHaveBeenCalledTimes(result === 'success' || result === 'queued' ? 1 : 0);
  expect(reloadPanel).toHaveBeenCalledTimes(inDrawer && result === 'success' ? 1 : 0);
  if (result === 'refused' || result === 'cancelled') expect(receive).not.toHaveBeenCalled();
});


/**
 * ⚠️ AND THE THREE TESTS THAT STOOD HERE MOVED WITH THE MODULE THEY WERE
 * ABOUT. They loaded `resources/js/app/task-undo.js` as text and ran it under
 * `new Function("window", "document", source)` against a hand-made window —
 * "hands a successful Undo to the board without reloading", "refuses a second
 * press of the same Undo" and "makes no offer where there is no flash to draw
 * it with". Phase 8 seam #7 made that module `resources/js/web/taskUndo.ts`,
 * which no `new Function` can evaluate, and every one of those questions is
 * asked of the module's own exports in `web/__tests__/taskUndo.test.ts` — the
 * toast's shape and its nine seconds, the press, the double-press guard, the
 * missing flash, plus the half that used to have no test at all. The test
 * above is what belongs in THIS file: the board's own delete menu, which
 * reaches the offer through `window.TasksTaskUndo` and is stubbed accordingly.
 */
