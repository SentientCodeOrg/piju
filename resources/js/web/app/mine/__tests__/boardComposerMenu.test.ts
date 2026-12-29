import { expect, it, vi } from 'vitest';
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

// ⚠️ THE BLADE HALF OF THIS FILE WENT WITH ITS MODULE. An `it.each(['above',
// 'below'])` above drove `task-create.js`'s own composer into a
// `.tasks-dropzone` of `.tasks-card`s and asserted where the composer landed
// among them. That module served `my-tasks.blade.php` alone and was deleted
// with it, and the markup it drove — the Blade board — went at work surfaces
// page 12. The test below is the half that outlived both, and it is the more
// important one: it pins that the menu HANDS THE ACTION TO REACT over the
// `tasks:compose-beside` seam and never calls the legacy helper, including in
// the case where that helper is still on `window`.
//
// ⚠️ THIS FILE'S IMPORT IS WHY THE DELETION'S OTHER CHECKS COULD NOT SEE IT.
// `?raw` means no bundler graph reaches it, `__tests__` is excluded from the
// build, and the specifier does not match a plain `from '<name>.js'` grep — so
// `npm run build`, `tsc` and the import walk were all silent. `npm run
// test:web` is the only thing in the tree that fails on it.

it.each([['above', true], ['below', true], ['above', false], ['below', false]] as const)('hands the %s action to React (legacy helper present: %s)', (side, legacyPresent) => {
  const page = document.implementation.createHTMLDocument();
  page.body.innerHTML = '<div data-menu-offers="place"><div data-tasks-dropzone><div data-task-row data-task-id="2" data-can-edit="1"></div></div></div>';
  const fallback = vi.fn();
  const host = { clearTimeout: window.clearTimeout.bind(window), setTimeout: window.setTimeout.bind(window), innerWidth: 1200, innerHeight: 800, addEventListener: vi.fn(), TaskCreate: legacyPresent ? { composeBeside: fallback } : undefined, TasksMenu: undefined as unknown as { openMenu: (card: Element, at: { x: number; y: number }) => void } };
  new Function('window', 'document', overlayPrelude() + browserScript(menuSource))(host, page);
  const card = page.querySelector('[data-task-id="2"]')!;
  const receive = vi.fn((event: Event) => event.preventDefault());
  card.addEventListener('tasks:compose-beside', receive);
  host.TasksMenu.openMenu(card, { x: 0, y: 0 });
  (page.querySelector(`[data-menu-action="add-${side}"]`) as HTMLElement).click();
  expect(receive).toHaveBeenCalledTimes(1);
  expect((receive.mock.calls[0][0] as CustomEvent).detail).toEqual({ before: side === 'above' });
  expect(fallback).not.toHaveBeenCalled();
  expect(page.querySelector('[role="menu"]')).toBeNull();
});
