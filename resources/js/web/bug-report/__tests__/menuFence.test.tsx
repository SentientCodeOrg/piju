/**
 * FENCE 5 — `web/menu/row.ts`'s `current.modal` and `leaveModal()`, asked of
 * the REAL bug-report dialog.
 *
 * ⚠️ IT IS THE ODD ONE OUT OF THE FIVE, AND IT IS ASKED ON ITS OWN TERMS.
 * The other four ask `document.querySelector(DIALOG_OVER_PAGE)` — "is
 * anything open at all". This one asks `element.closest()` with a selector of
 * its OWN, `'.uk-modal, ' + OVERLAY_ROOTS`: a different question ("which
 * overlay is this element inside"), a different string, and a `.uk-modal`
 * that is BARE — no `.uk-open` beside it, because `closest()` is answered by
 * a root the press is already inside rather than by a sweep of the document.
 * Retiring the `.uk-modal.uk-open` arm of `DIALOG_OVER_PAGE` does not touch
 * this selector; it has to be retired, and proved, separately.
 *
 * ⚠️ WHAT IT IS FOR. Three of the ⋯ rows hand over to something drawn on the
 * PAGE — the task panel for "Open task details" and "Approve", the space
 * picker for "Add to space" — so a dialog left standing over that page is a
 * panel the reader cannot reach and did not ask to keep. Round 4b-i is the
 * scar: the box those rows are opened inside became React, `closest('.uk-modal')`
 * answered `null`, `leaveModal()` returned, and picking "Open task details"
 * from a search result opened the panel BEHIND a box still covering it.
 *
 * ⚠️ AND THE OVERLAY MODULE IS THE REAL ONE, INJECTED — `leaveOverlay.test.ts`'s
 * own arrangement, restated here for the same reason. `browserScript()` blanks
 * a one-line value import rather than resolving it, and a `preludeOf()` copy
 * of `overlayInert.ts` would be a SECOND module instance with a stack of its
 * own — useless, because the whole question is whether the entry
 * `BugReportHost.tsx` pushed is the one this file reaches.
 *
 * ⚠️ AND THE DOCUMENT IS THIS FILE'S OWN jsdom ONE, NOT A
 * `createHTMLDocument()`. The other menu harnesses hand the module a fresh
 * detached document per test; React cannot portal into one of those, and a
 * hand-built `<div data-piju-overlay>` standing in for the host is exactly
 * the fixture this round exists to stop trusting. So the module is evaluated
 * ONCE, against the real document, and every test shares it — a second
 * evaluation would bind `wire()`'s dozen delegated listeners to the same
 * document twice and post every write twice.
 */

import { act, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { browserScript } from '../../../../../tests/js/helpers/typescript.mjs';
import { closeOverlayAround, OVERLAY_ROOTS } from '../../chrome/overlayInert';
import menuSource from '../../menu/row.ts?raw';
import { BugReportHost } from '../BugReportHost';
import { closeBugReport, isBugReportOpen, openBugReport } from '../useBugReportOpen';

interface MenuHost {
  TasksMenu: { openMenu: (card: Element, at: { x: number; y: number }) => void };
  TaskDrawer: { open: ReturnType<typeof vi.fn>; openBoards: ReturnType<typeof vi.fn> };
  UIkit: { modal: ReturnType<typeof vi.fn> };
}

/** What `UIkit.modal(el)` answers with, so the UIkit fallback can be watched. */
const hide = vi.fn();

let menu: MenuHost | null = null;

/**
 * `web/menu/row.ts` as a classic script, evaluated ONCE against this file's
 * own document with the REAL `overlayInert.ts` bound to the two names it
 * imports.
 */
function menuModule(): MenuHost {
  if (menu) return menu;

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
  )(host, document, { closeOverlayAround, OVERLAY_ROOTS });

  menu = host as unknown as MenuHost;

  return menu;
}

/**
 * One task row, drawn inside the dialog.
 *
 * ⚠️ PUT THERE BY HAND, AND THE MECHANISM IS WHAT IS UNDER TEST. The bug
 * report form draws no task rows; what has to be proved is that `closest()`
 * walks out of a press inside THIS dialog and finds THIS dialog's root, which
 * is the only question the fence asks. The attributes are the ones
 * `MENU_TARGETS` opts in on, copied from `menu/__tests__/leaveOverlay.test.ts`.
 */
function rowInsideDialog(root: HTMLElement): HTMLElement {
  const row = document.createElement('div');

  row.setAttribute('data-task-row', '');
  row.setAttribute('data-task-id', '2');
  row.setAttribute('data-can-edit', '1');
  row.setAttribute('data-menu-offers', '');
  root.appendChild(row);

  return row;
}

afterEach(() => {
  act(() => {
    closeBugReport();
  });

  document.querySelectorAll('.tasks-menu').forEach((node) => node.remove());
  hide.mockClear();
  menu?.TaskDrawer.open.mockClear();
  menu?.TaskDrawer.openBoards.mockClear();
  menu?.UIkit.modal.mockClear();
  document.body.style.overflow = '';
});

/**
 * ⚠️ THE REPORTED 4b-i FAILURE, ASKED OF THIS DIALOG: "Open task details"
 * draws the panel on the page BEHIND this dialog, so this dialog goes — and
 * it goes through the host's own close, which is what takes the scroll lock
 * off `<body>` and releases the `inert` sweep. Hiding the node by hand would
 * do neither.
 */
it('closes the bug report dialog a row was pressed inside, and opens the panel', () => {
  const host = menuModule();

  render(<BugReportHost />);

  act(() => {
    openBugReport();
  });

  const row = rowInsideDialog(screen.getByTestId('bug-report-modal'));

  act(() => {
    host.TasksMenu.openMenu(row, { x: 0, y: 0 });
    (document.querySelector('[data-menu-action="open"]') as HTMLElement).click();
  });

  expect(isBugReportOpen()).toBe(false);
  expect(screen.queryByTestId('bug-report-modal')).toBeNull();
  expect(host.TaskDrawer.open).toHaveBeenCalledWith('2');
  // React owns this dialog's `display`; there is no UIkit component attached
  // to it and it must never be asked for one.
  expect(hide).not.toHaveBeenCalled();
  // And the sweep came off with it.
  expect(document.body.style.overflow).toBe('');
});

/** "Add to space" draws its picker on the page too, and takes the same way out. */
it('closes it for "Add to space" as well, which draws its picker on the page', () => {
  const host = menuModule();

  render(<BugReportHost />);

  act(() => {
    openBugReport();
  });

  const row = rowInsideDialog(screen.getByTestId('bug-report-modal'));

  act(() => {
    host.TasksMenu.openMenu(row, { x: 0, y: 0 });
    (document.querySelector('[data-menu-action="boards"]') as HTMLElement).click();
  });

  expect(isBugReportOpen()).toBe(false);
  expect(host.TaskDrawer.openBoards).toHaveBeenCalledWith('2');
});

/**
 * ⚠️ THE CONTROL. A ⋯ pressed on a row of the PAGE while this dialog happens
 * to be open elsewhere closes nothing: `closest()` is self-scoped, and a
 * dialog the reader left open on purpose is not this row's business. Without
 * this, a `leaveModal()` that closed whatever it could find would pass the
 * two tests above for the wrong reason.
 */
it('leaves the dialog alone when the row pressed was not inside it', () => {
  const host = menuModule();

  render(<BugReportHost />);

  act(() => {
    openBugReport();
  });

  const onPage = document.createElement('div');

  onPage.setAttribute('data-task-row', '');
  onPage.setAttribute('data-task-id', '2');
  onPage.setAttribute('data-can-edit', '1');
  onPage.setAttribute('data-menu-offers', '');
  document.body.appendChild(onPage);

  try {
    act(() => {
      host.TasksMenu.openMenu(onPage, { x: 0, y: 0 });
      (document.querySelector('[data-menu-action="open"]') as HTMLElement).click();
    });

    expect(isBugReportOpen()).toBe(true);
    expect(host.TaskDrawer.open).toHaveBeenCalledWith('2');
  } finally {
    onPage.remove();
  }
});
