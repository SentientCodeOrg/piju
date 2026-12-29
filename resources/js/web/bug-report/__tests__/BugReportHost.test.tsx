/**
 * The bug-report dialog as an OVERLAY — the marks it wears, the place it takes
 * in `overlayInert.ts`'s stack, and the `inert` sweep its `aria-modal` had
 * been claiming without.
 *
 * ⚠️ THIS FILE EXISTS BECAUSE THE HOST HAD NONE, AND IT IS MOUNTED ON EVERY
 * REACT PAGE. `web/chrome/Shell.tsx` renders `<BugReportHost />` beside the
 * eleven dialog hosts that all wear `OVERLAY_ATTR`; this one wore
 * `class="uk-modal … uk-open"` and nothing else, which meant the product's
 * five "is a dialog over the page" fences reached it through exactly one
 * selector arm — `DIALOG_OVER_PAGE`'s `.uk-modal.uk-open` — and round 5
 * retires that arm. `overlayFences.test.tsx` beside this file is the proof
 * that all five now reach it through the mark instead; this file is the proof
 * that the host WEARS the mark and behaves like the other eleven while it
 * does.
 *
 * ⚠️ AND THE ASSERTIONS ARE AGAINST THE REAL HOST, NEVER A HAND-BUILT
 * `<div data-piju-overlay>`. A fixture that stamps the attribute itself keeps
 * passing after the attribute is taken off the component, which is the whole
 * failure mode this round is standing in front of.
 */

import { act, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { OVERLAY_ATTR, openOverlay, openOverlayCount } from '../../chrome/overlayInert';
import { BugReportHost } from '../BugReportHost';
import { closeBugReport, isBugReportOpen, openBugReport } from '../useBugReportOpen';

/** The dialog, opened through its own store rather than by pressing the FAB. */
function open(): void {
  act(() => {
    openBugReport();
  });
}

afterEach(() => {
  // The store is module state shared by every test in this file: a failure
  // mid-test would otherwise leave the dialog open for the next one.
  act(() => {
    closeBugReport();
  });
  document.body.style.overflow = '';
});

describe('the marks the portal root wears', () => {
  it('carries OVERLAY_ATTR, so every fence and every other sweep can see it', () => {
    render(<BugReportHost />);
    open();

    expect(screen.getByTestId('bug-report-modal').hasAttribute(OVERLAY_ATTR)).toBe(true);
  });

  /**
   * ⚠️ AND THE ROOT IS A DIRECT `<body>` CHILD, which is what makes the mark
   * load-bearing in BOTH directions: `sweepInert()` walks `document.body`'s
   * own children and spares only what `isOverlayExempt()` names, so an
   * unmarked root here is a dialog some OTHER host inerts the moment it
   * opens — painted over the page and unanswerable.
   */
  it('portals to <body> directly, which is the sibling list every sweep walks', () => {
    render(<BugReportHost />);
    open();

    expect(screen.getByTestId('bug-report-modal').parentElement).toBe(document.body);
  });

  /**
   * ⚠️ THE UIkit CLASSES ARE PRESENTATION, AND STAY. They are what fixes the
   * root to the viewport and paints the backdrop out of UIkit's own
   * stylesheet — no component is attached, there is no `uk-modal` ATTRIBUTE,
   * and after round 5 nothing in the product fences on them. Recorded so the
   * next reader who greps `.uk-modal` here is told which of the two it is.
   */
  it('keeps the uk-modal/uk-open classes for the stylesheet, and no uk-modal attribute', () => {
    render(<BugReportHost />);
    open();

    const root = screen.getByTestId('bug-report-modal');

    expect(root.classList.contains('uk-modal')).toBe(true);
    expect(root.classList.contains('uk-open')).toBe(true);
    expect(root.hasAttribute('uk-modal')).toBe(false);
  });
});

describe('its place in the overlay stack', () => {
  it('takes one while it is open and gives it back on close', () => {
    render(<BugReportHost />);

    expect(openOverlayCount()).toBe(0);

    open();
    expect(openOverlayCount()).toBe(1);

    act(() => {
      closeBugReport();
    });
    expect(openOverlayCount()).toBe(0);
  });

  /** And a host torn down with the dialog still up gives it back too. */
  it('gives the place back on unmount, not only on close', () => {
    const { unmount } = render(<BugReportHost />);

    open();
    expect(openOverlayCount()).toBe(1);

    unmount();
    expect(openOverlayCount()).toBe(0);
  });

  it('closes on Escape', () => {
    render(<BugReportHost />);
    open();

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });

    expect(isBugReportOpen()).toBe(false);
  });

  /**
   * ⚠️ THE WHOLE POINT OF GOING THROUGH THE STACK RATHER THAN KEEPING THE
   * HAND-ROLLED `document`-CAPTURE LISTENER. The old handler took every
   * Escape it saw and called `stopPropagation()`, which does not stop a
   * sibling listener on the same target — so with a second dialog open one
   * press closed both, and the reader lost a box they had not finished with.
   */
  it('leaves Escape to an overlay opened above it, and answers again once that one closes', () => {
    render(<BugReportHost />);
    open();

    const releaseAbove = openOverlay(() => {});

    try {
      act(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });

      expect(isBugReportOpen()).toBe(true);
    } finally {
      releaseAbove();
    }

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });

    expect(isBugReportOpen()).toBe(false);
  });

  /**
   * ⚠️ AND A ROW MENU OUTRANKS IT, WHICH THE OLD HANDLER DID NOT HONOUR.
   * `web/menu/row.ts` draws `.tasks-menu` on `<body>` over everything and
   * answers Escape itself; `openOverlay()` stands every overlay down while
   * one is up so a single press closes a single layer.
   */
  it('stands its Escape down while a row menu is drawn over it', () => {
    render(<BugReportHost />);
    open();

    const menu = document.createElement('div');

    menu.className = 'tasks-menu';
    document.body.appendChild(menu);

    try {
      act(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });

      expect(isBugReportOpen()).toBe(true);
    } finally {
      menu.remove();
    }
  });
});

describe('the inert sweep its aria-modal was claiming without', () => {
  /**
   * ⚠️ jsdom DOES NOT ENFORCE `inert`, so this reads the attribute rather
   * than asserting that focus refuses to land — the same measurement every
   * other host's suite in this product makes, for the same reason.
   */
  it('marks the page inert while it is up, spares its own root, and releases on close', () => {
    const page = document.createElement('div');

    document.body.appendChild(page);

    try {
      render(<BugReportHost />);
      open();

      expect(page.hasAttribute('inert')).toBe(true);
      expect(screen.getByTestId('bug-report-modal').hasAttribute('inert')).toBe(false);

      act(() => {
        closeBugReport();
      });

      expect(page.hasAttribute('inert')).toBe(false);
    } finally {
      page.remove();
    }
  });

  /**
   * ⚠️ AND IT SPARES ANOTHER OVERLAY, which is what stops this host becoming
   * the two-inert-hosts defect in reverse: a confirm raised from inside this
   * form draws ABOVE it, and one marked inert is a question nobody can
   * answer.
   */
  it('never inerts another React overlay drawn above it', () => {
    const above = document.createElement('div');

    above.setAttribute(OVERLAY_ATTR, '');
    document.body.appendChild(above);

    try {
      render(<BugReportHost />);
      open();

      expect(above.hasAttribute('inert')).toBe(false);
    } finally {
      above.remove();
    }
  });

  /** The body does not scroll behind it — the other half of the same claim. */
  it('locks body scroll while it is up and gives it back', () => {
    render(<BugReportHost />);
    open();

    expect(document.body.style.overflow).toBe('hidden');

    act(() => {
      closeBugReport();
    });

    expect(document.body.style.overflow).toBe('');
  });
});
