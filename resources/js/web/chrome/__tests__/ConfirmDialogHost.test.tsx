/**
 * `ConfirmDialogHost` — the overlay: the portal, `role="dialog"`, Escape,
 * the backdrop press, the focus trap, the `inert` sweep and the translated
 * defaults. `ConfirmDialog.test.tsx` covers what the box itself does with
 * the props this file computes for it; the `window.TasksConfirm` shim is
 * `confirmStore.ts`'s own to publish now (see that file's suite) — this file
 * only proves it is already present by the time anything here runs, which is
 * the whole point of moving it to module scope.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ⚠️ `usePage` IS MOCKED, NOT INERTIA — the same shape
// `TaskPanelHost.test.tsx` keeps. `ConfirmDialogHost` reads only `url`
// (defect 5's own navigation-cancel effect); `pageUrl` below is a plain
// mutable box a test can reassign and then force a re-render past with
// `rerender()`, the same way a real Inertia visit changes what `usePage()`
// answers on the next render.
const { pageUrl } = vi.hoisted(() => ({ pageUrl: { value: '/trash' } }));
vi.mock('@inertiajs/react', () => ({
  usePage: () => ({ url: pageUrl.value }),
}));

import { ConfirmDialogHost } from '../ConfirmDialogHost';
import { answerConfirm, askConfirm, forgetPendingConfirm } from '../confirmStore';
import { openOverlay } from '../overlayInert';

beforeEach(() => {
  document.body.innerHTML = '';
  forgetPendingConfirm();
  pageUrl.value = '/trash';
});

afterEach(() => {
  forgetPendingConfirm();
  // ⚠️ NOT `delete window.TasksConfirm` ANY MORE. `confirmStore.ts` installs
  // that shim once, at import time — not per render — so deleting it here
  // would permanently remove it for every test after the first in this file,
  // with nothing left to reinstall it. See "the window.TasksConfirm shim"
  // below.
});

/** Opens a question inside `act`, so the store's notify is flushed before the caller looks at the DOM. */
function open(options: Parameters<typeof askConfirm>[0] = { title: 'Delete this section?' }): Promise<boolean> {
  let promise!: Promise<boolean>;

  act(() => {
    promise = askConfirm(options);
  });

  return promise;
}

describe('while nothing is pending', () => {
  it('renders nothing', () => {
    render(<ConfirmDialogHost />);

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the portal', () => {
  it('mounts a labelled dialog into document.body once a question is open', () => {
    render(<ConfirmDialogHost />);
    open({ title: 'Delete this section?' });

    const dialog = screen.getByRole('dialog');

    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const labelledBy = dialog.getAttribute('aria-labelledby');
    expect(labelledBy).toBeTruthy();
    expect(document.getElementById(labelledBy as string)?.textContent).toBe('Delete this section?');
  });

  it('carries the data-piju-confirm marker the inert carve-outs match on', () => {
    render(<ConfirmDialogHost />);
    open();

    expect(document.querySelector('[data-piju-confirm]')).not.toBeNull();
  });

  // Defect 1: 1250, clearing this product's own ceiling (1200 — the user
  // menu, the header menus, the sticky-toolbar dropdown, the lightbox, the
  // drag ghost) and `.piju-plan-ai-backdrop`'s 1050 — not merely UIkit's
  // 1010, which was never the highest layer this dialog can be asked to beat.
  it('paints above this product’s own ceiling, not merely above UIkit’s', () => {
    render(<ConfirmDialogHost />);
    open();

    const backdrop = document.querySelector('[data-piju-confirm]') as HTMLElement;

    expect(Number(backdrop.style.zIndex)).toBeGreaterThan(1200);
  });
});

// Point 2: no English fallback anywhere in this product's own translator —
// with no `PijuT` global (as in this test environment), a miss renders AS
// THE KEY, exactly like every other browser string in the product.
describe('defaults with no PijuT loaded', () => {
  it('renders confirm_title, confirm_go, confirm_cancel and close as their own keys', () => {
    render(<ConfirmDialogHost />);
    open({});

    expect(screen.getByText('confirm_title')).toBeTruthy();
    expect(screen.getByText('confirm_go')).toBeTruthy();
    expect(screen.getByText('confirm_cancel')).toBeTruthy();
    expect(screen.getByLabelText('close')).toBeTruthy();
  });

  it('prefers an explicit title/confirm/cancel over the default key', () => {
    render(<ConfirmDialogHost />);
    open({ title: 'Empty the trash?', confirm: 'Empty it', cancel: 'Keep it' });

    expect(screen.getByText('Empty the trash?')).toBeTruthy();
    expect(screen.getByText('Empty it')).toBeTruthy();
    expect(screen.getByText('Keep it')).toBeTruthy();
  });
});

// Point 9.
describe('closing without answering resolves false', () => {
  it('Escape', async () => {
    render(<ConfirmDialogHost />);
    const promise = open();

    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });

    expect(await promise).toBe(false);
  });

  /**
   * The wiring of `overlayInert.ts`'s own open-overlay stack, proved through
   * this host rather than through the module: with an overlay opened ABOVE
   * this one, Escape is not this host's to answer, and what it draws stays on
   * screen until that overlay gives the top of the stack back. Two real
   * dialogs are driven against each other in `overlayEscapeStack.test.tsx`;
   * this is the per-host half, and it is what fails the day this file's own
   * host stops consulting the stack and answers every Escape it sees again.
   */
  it('leaves Escape to an overlay opened above it, and answers again once that one closes', async () => {
    render(<ConfirmDialogHost />);
    const promise = open();
    const releaseAbove = openOverlay(() => {});

    try {
      act(() => {
        fireEvent.keyDown(document, { key: 'Escape' });
      });

      // ⚠️ THE `finally` IS NOT DECORATION. The stack is module state: a
      // failure on the line above would otherwise leave a dead entry on top
      // of it for every test after this one in this file, and the real
      // failure would arrive buried in a wall of unrelated 5000ms timeouts.
      expect(screen.getByTestId('piju-confirm-dialog')).toBeTruthy();
    } finally {
      releaseAbove();
    }

    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });

    expect(await promise).toBe(false);
  });

  // Defect 2. `PlanWithAiHost.tsx` and its four siblings each bind Escape on
  // `document` in CAPTURE and call `stopPropagation()` unconditionally, the
  // instant THEY open — before this dialog's own question exists. `window`
  // is earlier than `document` on the capture PATH regardless of which of
  // the two registered first, so this dialog's own `window`-capture listener
  // must answer, and stop the event, before any such listener ever runs —
  // proved here by asserting the simulated other host's handler is never
  // even called.
  it('answers Escape before a document-capture listener elsewhere can stop it (window beats document on the capture path)', async () => {
    const deepNode = document.createElement('div');
    document.body.appendChild(deepNode);

    const otherHostHandler = vi.fn((event: KeyboardEvent) => {
      event.stopPropagation();
    });

    // Registered BEFORE this dialog's question is even asked — the exact
    // ordering `PlanWithAiHost.tsx` et al leave this dialog with in the
    // running product.
    document.addEventListener('keydown', otherHostHandler, true);

    render(<ConfirmDialogHost />);
    const promise = open();

    act(() => {
      fireEvent.keyDown(deepNode, { key: 'Escape', bubbles: true, cancelable: true });
    });

    document.removeEventListener('keydown', otherHostHandler, true);
    document.body.removeChild(deepNode);

    expect(otherHostHandler).not.toHaveBeenCalled();
    expect(await promise).toBe(false);
  });

  it('a backdrop click', async () => {
    render(<ConfirmDialogHost />);
    const promise = open();

    const backdrop = screen.getByTestId('piju-confirm-backdrop');

    act(() => {
      fireEvent.mouseDown(backdrop);
    });

    expect(await promise).toBe(false);
  });

  it('a press inside the dialog never closes it', () => {
    render(<ConfirmDialogHost />);
    open();

    const dialog = screen.getByRole('dialog');

    fireEvent.mouseDown(dialog);

    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('the ✕', async () => {
    render(<ConfirmDialogHost />);
    const promise = open();

    act(() => {
      fireEvent.click(screen.getByTestId('piju-confirm-close'));
    });

    expect(await promise).toBe(false);
  });
});

// Point 8.
describe('the first answer is the only answer', () => {
  it('a double click on Confirm resolves true exactly once, without throwing', async () => {
    render(<ConfirmDialogHost />);
    const promise = open();

    const confirmButton = screen.getByTestId('piju-confirm-confirm');

    expect(() => {
      fireEvent.click(confirmButton);
      fireEvent.click(confirmButton);
    }).not.toThrow();

    expect(await promise).toBe(true);
  });

  /**
   * ⚠️ NOT TWO `fireEvent.click`S IN A ROW — Testing Library's `fireEvent` is
   * itself wrapped in `act`, so the FIRST click already flushes the re-render
   * that unmounts the dialog before a second `fireEvent` could run; the DOM
   * nodes for a second click are simply gone by then, which proves nothing
   * about the guard this exercises. The race `confirm-dialog.js`'s own
   * docblock describes — "a modal takes a moment to close and the buttons
   * stay live inside it" — is exactly two `answerConfirm` calls landing
   * before React has re-rendered, which this reproduces directly: without
   * `confirmStore.ts`'s `pending === null` guard, the second call would
   * throw (`pending.answered = true` on a `pending` the first call already
   * set to `null`), not merely "flip the answer".
   */
  it('a second answerConfirm call after the first neither throws nor changes the outcome', async () => {
    render(<ConfirmDialogHost />);
    const promise = open();

    expect(() => {
      act(() => {
        answerConfirm(true);
        answerConfirm(false);
      });
    }).not.toThrow();

    expect(await promise).toBe(true);
  });
});

// Point 11.
describe('one question at a time', () => {
  it('a second ask while one is open resolves false immediately, and does not touch the first', async () => {
    render(<ConfirmDialogHost />);
    const first = open({ title: 'First question' });
    const second = open({ title: 'Second question' });

    expect(await second).toBe(false);
    expect(screen.getByText('First question')).toBeTruthy();

    act(() => {
      fireEvent.click(screen.getByTestId('piju-confirm-confirm'));
    });

    expect(await first).toBe(true);
  });
});

// Point 10.
describe('initial focus', () => {
  it('lands on Cancel for a danger question', () => {
    render(<ConfirmDialogHost />);
    open({ title: 'Delete forever?', tone: 'danger' });

    expect(document.activeElement).toBe(screen.getByTestId('piju-confirm-cancel'));
  });

  it('lands on Confirm otherwise', () => {
    render(<ConfirmDialogHost />);
    open({ title: 'Save as a template?' });

    expect(document.activeElement).toBe(screen.getByTestId('piju-confirm-confirm'));
  });

  // Defect 3, measured live: ask #1 focused correctly, but asks #2 and #3
  // came up with both buttons `disabled` (a `useState` copy of `busy`,
  // carried over from #1's own click and reset only in a passive effect that
  // ran too late) and focus stuck on `<body>`. `busy` is read from the store
  // now (`confirmStore.ts`'s `readConfirmAnswered()`), which a FRESH
  // `askConfirm()` starts at `false` — nothing to carry over. This asserts
  // the FIRST COMMITTED FRAME of the second consecutive question, not merely
  // that a later one settles right.
  it('a second consecutive question is not born disabled, and focuses correctly on its own first committed frame', async () => {
    render(<ConfirmDialogHost />);

    const first = open({ title: 'First question' });

    act(() => {
      fireEvent.click(screen.getByTestId('piju-confirm-confirm'));
    });

    expect(await first).toBe(true);

    open({ title: 'Second question' });

    const confirmButton = screen.getByTestId('piju-confirm-confirm');
    const cancelButton = screen.getByTestId('piju-confirm-cancel');

    expect(confirmButton.hasAttribute('disabled')).toBe(false);
    expect(cancelButton.hasAttribute('disabled')).toBe(false);
    expect(document.activeElement).toBe(confirmButton);
  });
});

// Point 13.
describe('the focus trap', () => {
  it('cycles Tab and Shift+Tab within the dialog', () => {
    render(<ConfirmDialogHost />);
    open();

    const close = screen.getByTestId('piju-confirm-close');
    const cancel = screen.getByTestId('piju-confirm-cancel');
    const confirmButton = screen.getByTestId('piju-confirm-confirm');

    confirmButton.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(close);

    close.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(confirmButton);

    expect(cancel).toBeTruthy();
  });
});

describe('the body scroll lock and the opener', () => {
  it('locks scroll while open and restores it, and the opener’s focus, on close', async () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();

    render(<ConfirmDialogHost />);
    const promise = open();

    expect(document.body.style.overflow).toBe('hidden');

    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    await promise;

    expect(document.body.style.overflow).toBe('');
    expect(document.activeElement).toBe(opener);
  });

  // Point 12's own scar: jsdom does not implement `inert`'s focus blocking,
  // so asserting `document.activeElement` alone would pass even if the
  // restore ran BEFORE the release. This records whether the opener's
  // sibling was still `inert` at the moment `.focus()` was actually called.
  it('restores focus to the opener only after the inert marking is released', async () => {
    const sibling = document.createElement('div');
    const opener = document.createElement('button');
    sibling.appendChild(opener);
    document.body.appendChild(sibling);
    opener.focus();

    let inertAtFocus: boolean | null = null;
    const realFocus = opener.focus.bind(opener);

    opener.focus = () => {
      inertAtFocus = sibling.hasAttribute('inert');
      realFocus();
    };

    render(<ConfirmDialogHost />);
    const promise = open();

    expect(sibling.hasAttribute('inert')).toBe(true);

    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    await promise;

    expect(inertAtFocus).toBe(false);
  });
});

describe('the inert sweep', () => {
  // ⚠️ THE SPARED SIBLING IS `[data-piju-confirm]`, NOT `[uk-modal]`, SINCE
  // ROUND 5 (2026-09-18). The rule is unchanged — a dialog raised from a
  // control on THIS host is a direct child of `<body>` too, and inerting it
  // would make the question unanswerable while the only way out closed the
  // host that asked it — but `isOverlayExempt()`'s `[uk-modal]` clause went
  // with its last subject, `#tasks-merge-modal`, when the vanilla task
  // drawer's Blade partial was deleted. Nothing in the product carries the
  // bare attribute now; a fixture that still wore it would be testing an
  // exemption no live node can claim.
  it('marks siblings inert while open, sparing a dialog raised from inside it', () => {
    const page = document.createElement('div');
    page.id = 'app-root';
    document.body.appendChild(page);

    const raised = document.createElement('div');
    raised.setAttribute('data-piju-confirm', '');
    document.body.appendChild(raised);

    render(<ConfirmDialogHost />);
    open();

    expect(page.hasAttribute('inert')).toBe(true);
    expect(raised.hasAttribute('inert')).toBe(false);
  });
});

// Defect 5. On `/trash`, "Empty the trash" is raised, then the reader presses
// the browser Back button — outside this document, so nothing here can
// intercept it — and Inertia swaps the screen under the still-open question.
// Left alone, the dialog goes on asking about a screen that is gone, its
// focus-restore target a detached node, and a Confirm press would run
// `onConfirm` closed over the old screen's state. `usePage()`'s own `url`
// changing is what a visit looks like from inside this host (the same signal
// `TaskPanelHost.tsx` reads for its own panel); `rerender()` below is the
// test-only stand-in for the re-render Inertia would otherwise cause.
describe('a pending question does not survive an Inertia navigation', () => {
  it('resolves false and clears the store when the address changes underneath it', async () => {
    const { rerender } = render(<ConfirmDialogHost />);
    const promise = open({ title: 'Empty the trash?' });

    expect(screen.getByText('Empty the trash?')).toBeTruthy();

    pageUrl.value = '/mine';
    act(() => {
      rerender(<ConfirmDialogHost />);
    });

    expect(await promise).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does not fire on a same-URL re-render — a partial reload must not cancel a live question', async () => {
    const { rerender } = render(<ConfirmDialogHost />);
    const promise = open({ title: 'Empty the trash?' });

    // `pageUrl.value` is untouched — a `preserveUrl` fetch-more re-render,
    // not a navigation, is exactly a re-render under the SAME url.
    act(() => {
      rerender(<ConfirmDialogHost />);
    });

    expect(screen.getByText('Empty the trash?')).toBeTruthy();

    act(() => {
      fireEvent.click(screen.getByTestId('piju-confirm-confirm'));
    });

    expect(await promise).toBe(true);
  });
});

describe('the window.TasksConfirm shim', () => {
  // Defect 4. `ConfirmDialogHost.tsx` used to install this in a `useEffect`,
  // which runs only after React's first commit — absent for every tick
  // before that. `confirmStore.ts` now publishes it at import time instead,
  // proved here by never rendering anything before reading it: if merely
  // importing `ConfirmDialogHost` (which imports `confirmStore.ts`) were not
  // enough, the global would still be missing at this point.
  it('is already published before any component has rendered', () => {
    const shim = (window as unknown as { TasksConfirm?: { ask: (options: unknown) => Promise<boolean> } })
      .TasksConfirm;

    expect(shim).toBeTruthy();
    expect(typeof shim?.ask).toBe('function');
  });

  it('answers a vanilla caller’s ask, with the same option shape', async () => {
    render(<ConfirmDialogHost />);

    const shim = (window as unknown as { TasksConfirm?: { ask: (options: unknown) => Promise<boolean> } })
      .TasksConfirm;

    let answered: Promise<boolean> | undefined;

    act(() => {
      answered = shim?.ask({ title: 'From a vanilla caller', confirm: 'Go', cancel: 'Stop' });
    });

    expect(screen.getByText('From a vanilla caller')).toBeTruthy();

    act(() => {
      fireEvent.click(screen.getByText('Go'));
    });

    expect(await answered).toBe(true);
  });
});

/**
 * ⚠️ THE LAST PANEL IN THE PRODUCT THAT DISAGREED WITH THE STYLESHEET. This
 * host shipped at 12 and `BlockRepeatDialogHost.tsx` was built by copying it,
 * so the miss travelled. `app-drawer.css:4709`'s own
 * `.tasks-confirm-modal .tasks-confirm-dialog { border-radius: 14px }` is this
 * dialog's Blade rule, and `:4834` gives the prompt's the identical 14 — so
 * unlike the padding and type scale, which the user ruled on 2026-09-17 in
 * React's favour, radius was never a disagreement between the two references.
 * Nothing pinned it before this test.
 */
describe('the panel', () => {
  it('rounds at the 14 its own Blade rule carries, not the 12 it shipped with', () => {
    render(<ConfirmDialogHost />);
    open();

    expect(screen.getByTestId('piju-confirm-dialog').style.borderRadius).toBe('14px');
  });
});

describe('a second yes', () => {
  it('is drawn only when asked for, and runs its own act while the question itself answers no', async () => {
    render(<ConfirmDialogHost />);
    const onPress = vi.fn();
    const answered = open({ title: 'Report this?', confirm: 'Tell the admins', other: { label: 'Tell PiJu', onPress } });

    fireEvent.click(screen.getByText('Tell PiJu'));

    await expect(answered).resolves.toBe(false);
    expect(onPress).toHaveBeenCalledTimes(1);

    void open();
    expect(screen.queryByText('Tell PiJu')).toBeNull();
  });
});
