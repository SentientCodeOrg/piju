/**
 * `leaveModal()` — the three ⋯ rows that hand over to something drawn on the
 * PAGE, and the dialog they have to put away on their way out.
 *
 * ⚠️ THE DEFECT. "Open task details", "Approve" and "Add to space" all draw
 * their answer BEHIND whatever dialog the ⋯ was pressed in, so
 * `web/menu/row.ts` has always closed that dialog first — "a dialog left
 * standing over that page is a panel the reader cannot reach and did not ask
 * to keep", in its own words. It found the dialog with
 * `closest('.uk-modal')` and closed it with `UIkit.modal(…).hide()`, and the
 * only dialog these rows are ever opened inside is the quick search box,
 * which round 4b-i made React: `closest('.uk-modal')` answered `null`,
 * `leaveModal()` returned, and picking "Open task details" from a search
 * result opened the panel under a box still standing over it. A wider
 * selector alone would not have helped — there is no UIkit component left to
 * ask — so the close comes from `overlayInert.ts`'s own stack, which is
 * already holding the host's callback.
 *
 * ⚠️ AND THE OVERLAY MODULE IS THE REAL ONE, INJECTED, NOT `preludeOf()`'s
 * COPY. The other four harnesses that evaluate this file under
 * `new Function` hoist `overlayInert.ts`'s SOURCE, which gives them a second
 * module instance with a stack of its own — fine when nothing outside the
 * harness registers, and useless here: the whole question is whether the
 * entry a HOST pushed is the one this file reaches. So the two names
 * `menu/row.ts` imports are handed in as a third `new Function` argument,
 * bound to the very module `SearchOverlayHost.tsx` calls
 * (`chrome/__tests__/SearchOverlayHost.test.tsx` drives the other end of the
 * same seam, where the host names its root).
 *
 * ⚠️ AND AS OF ROUND 5 BOTH UIkit HALVES ARE GONE: the `.uk-modal` arm from
 * `openMenu()`'s `closest()` selector and the `UIkit.modal(…).hide()`
 * fallback from `leaveModal()` itself. What made that safe was giving
 * `web/bug-report/BugReportHost.tsx` the overlay mark FIRST — it is on every
 * React page and its root wears `class="uk-modal … uk-open"`, so that arm was
 * still reaching something live. Every fixture in this file hand-builds its
 * overlay, which means none of them can fail when a HOST stops wearing a
 * mark; `web/bug-report/__tests__/menuFence.test.tsx` is the suite that can,
 * and it drives this same seam against the rendered component.
 */

import { afterEach, expect, it, vi } from 'vitest';

import menuSource from '../row.ts?raw';
import { browserScript } from '../../../../../tests/js/helpers/typescript.mjs';
import { closeOverlayAround, openOverlay, OVERLAY_ATTR, OVERLAY_ROOTS } from '../../chrome/overlayInert';

interface MenuHost {
  TasksMenu: { openMenu: (card: Element, at: { x: number; y: number }) => void };
  TaskDrawer: { open: ReturnType<typeof vi.fn>; openBoards: ReturnType<typeof vi.fn> };
  UIkit: { modal: ReturnType<typeof vi.fn> };
  location: { href: string };
}

/** What `UIkit.modal(el)` answers with, so the fallback can be watched. */
const hide = vi.fn();

/**
 * The module, evaluated against a document of this test's making, with the
 * REAL `overlayInert.ts` bound to the two names it imports.
 */
function standUp(body: string): { page: Document; host: MenuHost } {
  const page = document.implementation.createHTMLDocument('menu');

  page.body.innerHTML = body;

  const host = {
    clearTimeout: window.clearTimeout.bind(window),
    setTimeout: window.setTimeout.bind(window),
    innerWidth: 1200,
    innerHeight: 800,
    addEventListener: vi.fn(),
    alert: vi.fn(),
    location: { href: '' },
    TaskDrawer: { open: vi.fn(), openBoards: vi.fn() },
    UIkit: { modal: vi.fn(() => ({ hide, show: vi.fn() })) },
    TasksMenu: undefined as unknown as MenuHost['TasksMenu'],
  };

  new Function(
    'window',
    'document',
    'overlay',
    'const { closeOverlayAround, OVERLAY_ROOTS } = overlay;\n' + browserScript(menuSource)
  )(host, page, { closeOverlayAround, OVERLAY_ROOTS });

  return { page, host: host as unknown as MenuHost };
}

/** One task row, drawn inside whatever wrapper the test wants around it. */
const ROW = '<div data-task-row data-task-id="2" data-can-edit="1" data-menu-offers=""></div>';

afterEach(() => {
  hide.mockClear();
  vi.unstubAllGlobals();
});

/**
 * ⚠️ THE REPORTED FAILURE, END TO END: a result row inside a React overlay,
 * the product's own ⋯, and "Open task details". The panel it opens is drawn
 * on the page behind the box, so the box goes.
 */
it('closes the React overlay a row was pressed inside, and opens the panel', () => {
  const { page, host } = standUp(`<div ${OVERLAY_ATTR}="">${ROW}</div>`);
  const close = vi.fn();
  const release = openOverlay(close, page.querySelector(`[${OVERLAY_ATTR}]`));

  host.TasksMenu.openMenu(page.querySelector('[data-task-id]') as Element, { x: 0, y: 0 });
  (page.querySelector('[data-menu-action="open"]') as HTMLElement).click();

  release();

  expect(close).toHaveBeenCalledTimes(1);
  expect(host.TaskDrawer.open).toHaveBeenCalledWith('2');
  // The React overlay is not UIkit's to hide, and must never be asked to be.
  expect(hide).not.toHaveBeenCalled();
});

/** "Add to space" draws the picker on the page too, and takes the same way out. */
it('closes it for "Add to space" as well, which draws its picker on the page', () => {
  const { page, host } = standUp(`<div ${OVERLAY_ATTR}="">${ROW}</div>`);
  const close = vi.fn();
  const release = openOverlay(close, page.querySelector(`[${OVERLAY_ATTR}]`));

  host.TasksMenu.openMenu(page.querySelector('[data-task-id]') as Element, { x: 0, y: 0 });
  (page.querySelector('[data-menu-action="boards"]') as HTMLElement).click();

  release();

  expect(close).toHaveBeenCalledTimes(1);
  expect(host.TaskDrawer.openBoards).toHaveBeenCalledWith('2');
});

/**
 * ⚠️ AND `ConfirmDialogHost.tsx`'s OWN MARK COUNTS TOO. `OVERLAY_ROOTS` names
 * both marks a React host can wear, and a row menu raised inside a confirm is
 * the same sentence as the one above.
 */
it('counts the confirm dialog’s own mark, not only the generic one', () => {
  const { page, host } = standUp(`<div data-piju-confirm="">${ROW}</div>`);
  const close = vi.fn();
  const release = openOverlay(close, page.querySelector('[data-piju-confirm]'));

  host.TasksMenu.openMenu(page.querySelector('[data-task-id]') as Element, { x: 0, y: 0 });
  (page.querySelector('[data-menu-action="open"]') as HTMLElement).click();

  release();

  expect(close).toHaveBeenCalledTimes(1);
});

/**
 * ⚠️ ROUND 5 — INVERTED, NOT DELETED, AND IT IS THE CLEARER HALF OF THE
 * RETIREMENT. This used to read "still asks UIkit to hide a real .uk-modal":
 * `openMenu()` resolved `current.modal` with
 * `closest('.uk-modal, ' + OVERLAY_ROOTS)`, and when the React branch
 * answered `false` the old `UIkit.modal(el).hide()` ran underneath it. Both
 * halves are gone — the `.uk-modal` arm from the selector, and the fallback
 * from `leaveModal()`, which could no longer be reached once the selector
 * could only produce a node wearing a React mark. Reached, it would have
 * handed a React overlay's root to a UIkit component that was never attached
 * to it.
 *
 * ⚠️ AND THE RETIREMENT WAS ONLY SAFE BECAUSE OF THE ORDER. That bare
 * `.uk-modal` was not dead: `web/bug-report/BugReportHost.tsx` is mounted on
 * every React page and its root wears the class, so a ⋯ raised inside it
 * resolved through this arm and nothing else. It wears `OVERLAY_ATTR` now,
 * and `web/bug-report/__tests__/menuFence.test.tsx` drives this same line
 * against that real host — failing the moment the mark comes off it, which
 * this fixture cannot do.
 */
it('resolves nothing for a bare .uk-modal, and asks UIkit for nothing at all', () => {
  const { page, host } = standUp(`<div class="uk-modal uk-open">${ROW}</div>`);

  host.TasksMenu.openMenu(page.querySelector('[data-task-id]') as Element, { x: 0, y: 0 });
  (page.querySelector('[data-menu-action="open"]') as HTMLElement).click();

  expect(host.UIkit.modal).not.toHaveBeenCalled();
  expect(hide).not.toHaveBeenCalled();
  // The row still hands over to the panel; only the dialog-closing half of
  // the act is gone, because there is no longer a dialog it can name.
  expect(host.TaskDrawer.open).toHaveBeenCalledWith('2');
});

/**
 * ⚠️ AND A ROW ON THE PAGE CLOSES NOTHING. Almost every ⋯ in the product is
 * pressed on a screen with no dialog over it at all; an overlay open
 * elsewhere is not this row's business, and closing it would be the menu
 * shutting a box the reader had left open on purpose.
 */
it('leaves an overlay alone when the row pressed was not inside it', () => {
  const { page, host } = standUp(`<div ${OVERLAY_ATTR}=""></div>${ROW}`);
  const close = vi.fn();
  const release = openOverlay(close, page.querySelector(`[${OVERLAY_ATTR}]`));

  host.TasksMenu.openMenu(page.querySelector('[data-task-id]') as Element, { x: 0, y: 0 });
  (page.querySelector('[data-menu-action="open"]') as HTMLElement).click();

  release();

  expect(close).not.toHaveBeenCalled();
  expect(host.TaskDrawer.open).toHaveBeenCalledWith('2');
});
