/**
 * `DeleteDialogHost` — the overlay: the portal, `role="dialog"`, Escape,
 * the backdrop press, the ✕, the focus trap, the `inert` sweep, and the
 * strings it computes from `deleteDialogStore.ts`'s own facts.
 * `deleteDialogStore.test.ts` covers the store's own contract independent of
 * React; this file covers what the box draws from it, against the eight
 * reference screenshots (`delete--*.png`) and the 14 questions
 * `tests/js/tasks-delete-dialog.test.mjs` carries for the vanilla original.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// ⚠️ `usePage` IS MOCKED, NOT INERTIA — `ConfirmDialogHost.test.tsx`'s own
// shape. This host reads only `url` (the navigation-cancel effect).
const { pageUrl } = vi.hoisted(() => ({ pageUrl: { value: '/mine' } }));
vi.mock('@inertiajs/react', () => ({
  usePage: () => ({ url: pageUrl.value }),
}));

import { DeleteDialogHost } from '../DeleteDialogHost';
import { rem } from '../../../__tests__/rem';
import { askDelete, forgetPendingDelete, type DeleteAnswer } from '../deleteDialogStore';
import { openOverlay } from '../overlayInert';

// The product's own real strings — `t.test.ts`'s own pattern — so the
// screenshot-matching tests below assert the ACTUAL sentence, not a
// translation-key placeholder, and so the plural-branch tests (mutation 6 of
// the combined check) have a real "singular|plural" string to prove
// `tChoice()` chose a branch from.
beforeAll(async () => {
  await import('../../../lang/en.js');
});

beforeEach(() => {
  document.body.innerHTML = '';
  forgetPendingDelete();
  pageUrl.value = '/mine';
});

afterEach(() => {
  forgetPendingDelete();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mockPreview(body: { success: boolean; asked?: number; kept?: number; subtree?: number }, ok = true): void {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok, json: () => Promise.resolve(body) }));
}

/**
 * One stubbed `/items/{id}/delete-preview` per task, each with its own
 * latency. The round-4a wrong-task race only exists because the SLOW preview
 * is the one the reader pressed FIRST, so a single shared stub cannot pose
 * the question at all.
 */
function mockPreviewByTask(map: Record<string, { body: unknown; delay: number }>): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const id = /\/items\/([^/]+)\/delete-preview/.exec(String(url))?.[1] ?? '';
      const entry = map[id];

      if (entry === undefined) throw new Error(`no preview stubbed for ${String(url)}`);

      return new Promise((resolve) => {
        setTimeout(() => resolve({ ok: true, json: () => Promise.resolve(entry.body) }), entry.delay);
      });
    })
  );
}

function flush(ms = 0): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * `askDelete` itself, and nothing else — deliberately its OWN function
 * rather than folded into `settle()` below.
 *
 * ⚠️ SCAR: a single helper that called `askDelete` FROM INSIDE its own
 * `act(async () => { … })` callback — even with nothing else in that
 * callback — reproducibly hung every test that used it, every time,
 * regardless of `describe` nesting or `vi.hoisted`. Calling `askDelete`
 * directly in the test body (or from a plain, non-`act`-calling function
 * like this one) and awaiting `act()` separately, from a function that
 * does ONLY that (`settle()`), does not. Isolated with a bisected debug
 * file before writing this; the split below is load-bearing, not a style
 * choice.
 */
function openTask(taskId: number | string = 7): Promise<DeleteAnswer> {
  return askDelete(taskId);
}

/** Lets the preview fetch's microtask chain settle inside `act`. See `openTask`'s own docblock on why this is a separate function that does nothing else. */
async function settle(ms = 0): Promise<void> {
  await act(async () => {
    await flush(ms);
  });
}

const TEST_ID = 'piju-delete';

describe('while nothing is pending', () => {
  it('renders nothing', () => {
    render(<DeleteDialogHost />);

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the portal', () => {
  it('mounts a labelled dialog into document.body once a question is open', async () => {
    mockPreview({ success: true, asked: 0, kept: 0, subtree: 0 });
    render(<DeleteDialogHost />);
    openTask();
    await settle();

    const dialog = screen.getByRole('dialog');

    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const labelledBy = dialog.getAttribute('aria-labelledby');
    expect(labelledBy).toBeTruthy();
    expect(document.getElementById(labelledBy as string)?.textContent).toBe('Delete this task?');
  });

  it('carries the overlay marker other sweeps spare', async () => {
    mockPreview({ success: true, asked: 0, kept: 0, subtree: 0 });
    render(<DeleteDialogHost />);
    openTask();
    await settle();

    expect(document.querySelector('[data-piju-overlay]')).not.toBeNull();
  });

  it('paints above this product’s own ceiling, at its own layer', async () => {
    mockPreview({ success: true, asked: 0, kept: 0, subtree: 0 });
    render(<DeleteDialogHost />);
    openTask();
    await settle();

    const backdrop = document.querySelector('[data-piju-overlay]') as HTMLElement;

    expect(Number(backdrop.style.zIndex)).toBe(1240);
  });
});

// One test per reference screenshot (`delete--*.png`), asserting the exact
// sentence and which controls are drawn.
describe('matches the reference screenshots', () => {
  it('delete--leaf-nothing-kept: one button, the plain Delete, nothing else', async () => {
    mockPreview({ success: true, asked: 0, kept: 0, subtree: 0 });
    render(<DeleteDialogHost />);
    openTask();
    await settle();

    // Exactly two nodes carry this sentence — the visually-hidden
    // `aria-labelledby` duplicate and `DeleteTaskDialog`'s own visible
    // title (see `DeleteDialogHost.tsx`'s own docblock). `getAllByText`
    // already throws on zero matches, so the assertion has to pin the
    // count, not merely that it is positive.
    expect(screen.getAllByText('Delete this task?').length).toBe(2);
    expect(screen.getByText('It goes to the bin, and you can bring it back from there.')).toBeTruthy();
    expect(screen.queryByTestId(`${TEST_ID}-kept`)).toBeNull();
    expect(screen.queryByTestId(`${TEST_ID}-keep`)).toBeNull();
    expect(screen.queryByTestId(`${TEST_ID}-costs`)).toBeNull();
    expect(screen.getByTestId(`${TEST_ID}-go`).textContent).toContain('Delete');

    // Adversarial review finding 2: the Delete control's own trash glyph.
    expect(screen.getByTestId(`${TEST_ID}-go`).querySelector('.fa-trash')).not.toBeNull();
  });

  it('delete--leaf-with-kept-siblings: the kept note, still one button', async () => {
    mockPreview({ success: true, asked: 0, kept: 2, subtree: 0 });
    render(<DeleteDialogHost />);
    openTask();
    await settle();

    expect(
      screen.getByText('2 sub-tasks are on spaces of their own, so they stay there whatever you choose.')
    ).toBeTruthy();
    expect(screen.queryByTestId(`${TEST_ID}-keep`)).toBeNull();
  });

  it('delete--leaf-with-one-kept: the singular branch of the kept note', async () => {
    mockPreview({ success: true, asked: 0, kept: 1, subtree: 0 });
    render(<DeleteDialogHost />);
    openTask();
    await settle();

    expect(
      screen.getByText('1 sub-task is on a space of its own, so it stays there whatever you choose.')
    ).toBeTruthy();
  });

  it('delete--one-subtask: the singular question and both cost sentences', async () => {
    mockPreview({ success: true, asked: 1, kept: 0, subtree: 1 });
    render(<DeleteDialogHost />);
    openTask();
    await settle();

    expect(screen.getByText('What about the sub-task under it?')).toBeTruthy();
    expect(screen.getByText('It becomes a task of its own, where this one was.')).toBeTruthy();
    expect(screen.getByText('1 sub-task goes to the bin with it.')).toBeTruthy();
    expect(screen.getByTestId(`${TEST_ID}-keep`).textContent).toBe('Keep it');
    expect(screen.getByTestId(`${TEST_ID}-go`).textContent).toContain('Delete it too');
  });

  it('delete--many-subtasks: the plural branches throughout', async () => {
    mockPreview({ success: true, asked: 3, kept: 0, subtree: 3 });
    render(<DeleteDialogHost />);
    openTask();
    await settle();

    expect(screen.getByText('What about the 3 sub-tasks under it?')).toBeTruthy();
    expect(screen.getByText('They become tasks of their own, where this one was.')).toBeTruthy();
    expect(screen.getByText('3 sub-tasks go to the bin with it.')).toBeTruthy();
    expect(screen.getByTestId(`${TEST_ID}-keep`).textContent).toBe('Keep them');
    expect(screen.getByTestId(`${TEST_ID}-go`).textContent).toContain('Delete them too');
    expect(screen.getByTestId(`${TEST_ID}-go`).querySelector('.fa-trash')).not.toBeNull();

    // Adversarial review finding 4: named "in order" nowhere before this —
    // Blade's own DOM order is the keep answer's cost, then the delete
    // answer's. Swapping the two `.push()` calls in `DeleteDialogHost.tsx`
    // fails nothing unless the ORDER itself is asserted, not only each
    // sentence's presence.
    const costsText = screen.getByTestId(`${TEST_ID}-costs`).textContent ?? '';
    const keepCostIndex = costsText.indexOf('They become tasks of their own, where this one was.');
    const goCostIndex = costsText.indexOf('3 sub-tasks go to the bin with it.');
    expect(keepCostIndex).toBeGreaterThanOrEqual(0);
    expect(goCostIndex).toBeGreaterThan(keepCostIndex);
  });

  it('delete--subtasks-and-kept: the kept note above the question, and the go-cost carries its own count', async () => {
    mockPreview({ success: true, asked: 3, kept: 2, subtree: 5 });
    render(<DeleteDialogHost />);
    openTask();
    await settle();

    expect(
      screen.getByText('2 sub-tasks are on spaces of their own, so they stay there whatever you choose.')
    ).toBeTruthy();
    expect(screen.getByText('What about the 3 sub-tasks under it?')).toBeTruthy();
    expect(screen.getByText('5 sub-tasks go to the bin with it.')).toBeTruthy();
  });

  it('delete--subtasks-but-nothing-binned: no go-cost line when subtree is 0', async () => {
    mockPreview({ success: true, asked: 2, kept: 0, subtree: 0 });
    render(<DeleteDialogHost />);
    openTask();
    await settle();

    expect(screen.getByText('What about the 2 sub-tasks under it?')).toBeTruthy();
    expect(screen.getByText('They become tasks of their own, where this one was.')).toBeTruthy();
    expect(screen.queryByText(/goes to the bin with it|go to the bin with it/)).toBeNull();
  });

  it('delete--preview-failed: both answers offered, the hint shown, no go-cost stated', async () => {
    mockPreview({ success: false }, false);
    render(<DeleteDialogHost />);
    openTask();
    await settle();

    expect(screen.getByText('What about the sub-task under it?')).toBeTruthy();
    expect(screen.getByText('It becomes a task of its own, where this one was.')).toBeTruthy();
    expect(screen.getByText('Could not work out what this delete would take.')).toBeTruthy();
    expect(screen.queryByText(/sub-task(s)? goes? to the bin with it/)).toBeNull();
    expect(screen.getByTestId(`${TEST_ID}-keep`)).toBeTruthy();
    expect(screen.getByTestId(`${TEST_ID}-go`)).toBeTruthy();
  });
});

// Point: the two cost sentences are page content, never a `title`/tooltip.
// Mutation 4 of the combined check draws them as a `title` instead — every
// assertion above already depends on `getByText` finding them as CONTENT,
// which a `title` attribute is invisible to; this adds the other half.
describe('what each answer costs is written into the page, not a tooltip', () => {
  it('neither button carries a title attribute', async () => {
    mockPreview({ success: true, asked: 2, kept: 0, subtree: 4 });
    render(<DeleteDialogHost />);
    openTask();
    await settle();

    expect(screen.getByTestId(`${TEST_ID}-keep`).getAttribute('title')).toBeFalsy();
    expect(screen.getByTestId(`${TEST_ID}-go`).getAttribute('title')).toBeFalsy();
  });
});

// Mutation 6 of the combined check: "t() instead of tChoice() for
// delete_take_note". A bare `t()` call on that key returns the WHOLE
// `singular|plural` string, pipe included, with `:count` unsubstituted
// (never given `{ count }`) — this fails the instant a real plural string is
// involved.
describe('the go-cost sentence has chosen a branch', () => {
  it('no raw "|" survives into what is drawn', async () => {
    mockPreview({ success: true, asked: 2, kept: 0, subtree: 4 });
    render(<DeleteDialogHost />);
    openTask();
    await settle();

    const dialog = screen.getByRole('dialog');

    expect(dialog.textContent).not.toContain('|');
    expect(dialog.textContent).not.toContain(':count');
  });
});

describe('dismissal resolves null, never delete or promote', () => {
  it('the ✕', async () => {
    mockPreview({ success: true, asked: 1, kept: 0, subtree: 1 });
    render(<DeleteDialogHost />);
    const promise = openTask();
    await settle();

    act(() => {
      fireEvent.click(screen.getByTestId(`${TEST_ID}-close`));
    });

    expect(await promise).toBeNull();
  });

  it('a backdrop click', async () => {
    mockPreview({ success: true, asked: 1, kept: 0, subtree: 1 });
    render(<DeleteDialogHost />);
    const promise = openTask();
    await settle();

    act(() => {
      fireEvent.mouseDown(screen.getByTestId(`${TEST_ID}-backdrop`));
    });

    expect(await promise).toBeNull();
  });

  it('a press inside the dialog never closes it', async () => {
    mockPreview({ success: true, asked: 1, kept: 0, subtree: 1 });
    render(<DeleteDialogHost />);
    openTask();
    await settle();

    fireEvent.mouseDown(screen.getByRole('dialog'));

    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('Escape', async () => {
    mockPreview({ success: true, asked: 1, kept: 0, subtree: 1 });
    render(<DeleteDialogHost />);
    const promise = openTask();
    await settle();

    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });

    expect(await promise).toBeNull();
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
    mockPreview({ success: true, asked: 1, kept: 0, subtree: 1 });
    render(<DeleteDialogHost />);
    const promise = openTask();
    await settle();
    const releaseAbove = openOverlay(() => {});

    try {
      act(() => {
        fireEvent.keyDown(document, { key: 'Escape' });
      });

      // ⚠️ THE `finally` IS NOT DECORATION. The stack is module state: a
      // failure on the line above would otherwise leave a dead entry on top
      // of it for every test after this one in this file, and the real
      // failure would arrive buried in a wall of unrelated 5000ms timeouts.
      expect(screen.getByTestId('piju-delete-dialog')).toBeTruthy();
    } finally {
      releaseAbove();
    }

    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });

    expect(await promise).toBeNull();
  });

  it('Escape answers before a document-capture listener elsewhere can stop it', async () => {
    mockPreview({ success: true, asked: 1, kept: 0, subtree: 1 });
    const deepNode = document.createElement('div');
    document.body.appendChild(deepNode);

    const otherHostHandler = vi.fn((event: KeyboardEvent) => {
      event.stopPropagation();
    });

    document.addEventListener('keydown', otherHostHandler, true);

    render(<DeleteDialogHost />);
    const promise = openTask();
    await settle();

    act(() => {
      fireEvent.keyDown(deepNode, { key: 'Escape', bubbles: true, cancelable: true });
    });

    document.removeEventListener('keydown', otherHostHandler, true);
    document.body.removeChild(deepNode);

    expect(otherHostHandler).not.toHaveBeenCalled();
    expect(await promise).toBeNull();
  });
});

describe('the buttons answer, and the first answer is the only answer', () => {
  it('Keep resolves promote', async () => {
    mockPreview({ success: true, asked: 1, kept: 0, subtree: 1 });
    render(<DeleteDialogHost />);
    const promise = openTask();
    await settle();

    act(() => {
      fireEvent.click(screen.getByTestId(`${TEST_ID}-keep`));
    });

    expect(await promise).toBe('promote');
  });

  it('Delete resolves delete', async () => {
    mockPreview({ success: true, asked: 1, kept: 0, subtree: 1 });
    render(<DeleteDialogHost />);
    const promise = openTask();
    await settle();

    act(() => {
      fireEvent.click(screen.getByTestId(`${TEST_ID}-go`));
    });

    expect(await promise).toBe('delete');
  });

  // Mutation 3 of the combined check: "let a second press replace the
  // answer". Both clicks are dispatched inside ONE `act`, the same technique
  // `ConfirmDialogHost.test.tsx` uses, so neither sees the re-render the
  // first one triggers before the second fires.
  it('a second click, landing before the re-render, cannot change the answer', async () => {
    mockPreview({ success: true, asked: 1, kept: 0, subtree: 1 });
    render(<DeleteDialogHost />);
    const promise = openTask();
    await settle();

    act(() => {
      fireEvent.click(screen.getByTestId(`${TEST_ID}-keep`));
      fireEvent.click(screen.getByTestId(`${TEST_ID}-go`));
    });

    expect(await promise).toBe('promote');
  });

  it('the dialog is gone for the next task once the first is answered', async () => {
    mockPreview({ success: true, asked: 1, kept: 0, subtree: 1 });
    render(<DeleteDialogHost />);
    const promise = openTask(7);
    await settle();

    act(() => {
      fireEvent.click(screen.getByTestId(`${TEST_ID}-go`));
    });
    await promise;

    expect(screen.queryByRole('dialog')).toBeNull();

    // Adversarial review finding 6: `busy` is not threaded from this host at
    // all any more (see `DeleteDialogHost.tsx`'s own docblock) — a fresh
    // question for the next task simply renders, with nothing left over from
    // the one just answered. The dialog reopening at all, for a different
    // task id, straight after the first was answered, is what this proves;
    // asserting `disabled === false` on a value nothing here can ever set
    // `true` would be coverage for a state that cannot occur.
    mockPreview({ success: true, asked: 0, kept: 0, subtree: 0 });
    openTask(8);
    await settle();

    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

// Mutation 2 of the combined check: "focus the strict button when there is a
// choice". `delete-dialog.js`'s own rule: `(asked === 0 ? go : keep)
// .focus()`.
describe('initial focus', () => {
  it('lands on Keep when there is a choice', async () => {
    mockPreview({ success: true, asked: 1, kept: 0, subtree: 1 });
    render(<DeleteDialogHost />);
    openTask();
    await settle();

    expect(document.activeElement).toBe(screen.getByTestId(`${TEST_ID}-keep`));
  });

  it('lands on Delete for a leaf', async () => {
    mockPreview({ success: true, asked: 0, kept: 0, subtree: 0 });
    render(<DeleteDialogHost />);
    openTask();
    await settle();

    expect(document.activeElement).toBe(screen.getByTestId(`${TEST_ID}-go`));
  });

  // A failed preview forces `asked` to 1 — never a leaf's focus, since it is
  // never a leaf's shape either.
  it('lands on Keep when the preview failed, never on Delete', async () => {
    mockPreview({ success: false }, false);
    render(<DeleteDialogHost />);
    openTask();
    await settle();

    expect(document.activeElement).toBe(screen.getByTestId(`${TEST_ID}-keep`));
  });
});

describe('the focus trap', () => {
  it('cycles Tab and Shift+Tab within the dialog, the ✕ included', async () => {
    mockPreview({ success: true, asked: 1, kept: 0, subtree: 1 });
    render(<DeleteDialogHost />);
    openTask();
    await settle();

    const close = screen.getByTestId(`${TEST_ID}-close`);
    const cancel = screen.getByTestId(`${TEST_ID}-cancel`);
    const keep = screen.getByTestId(`${TEST_ID}-keep`);
    const go = screen.getByTestId(`${TEST_ID}-go`);

    go.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(close);

    close.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(go);

    // `cancel`/`keep` were previously read and then only asserted
    // `toBeTruthy()` — which `getByTestId` above already guarantees by
    // throwing if either were absent. What is actually worth pinning is
    // that they sit BETWEEN close and go in the real tab order the trap's
    // own boundary logic operates on (`overlay.querySelectorAll(FOCUSABLE)`
    // in `DeleteDialogHost.tsx`), so "the ✕ included" cycle claim covers
    // all four controls, not just the two already exercised above.
    const dialog = screen.getByRole('dialog');
    const focusable = Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), textarea, input:not([disabled]), select, [tabindex]:not([tabindex="-1"])'
      )
    );
    expect(focusable).toEqual([close, cancel, keep, go]);
  });
});

describe('the body scroll lock and the opener', () => {
  it('locks scroll while open and restores it, and the opener’s focus, on close', async () => {
    mockPreview({ success: true, asked: 0, kept: 0, subtree: 0 });

    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();

    render(<DeleteDialogHost />);
    const promise = openTask();
    await settle();

    expect(document.body.style.overflow).toBe('hidden');

    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    await promise;

    expect(document.body.style.overflow).toBe('');
    expect(document.activeElement).toBe(opener);
  });

  it('restores focus to the opener only after the inert marking is released', async () => {
    mockPreview({ success: true, asked: 0, kept: 0, subtree: 0 });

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

    render(<DeleteDialogHost />);
    const promise = openTask();
    await settle();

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
  it('marks siblings inert while open, sparing a dialog raised from inside it', async () => {
    mockPreview({ success: true, asked: 0, kept: 0, subtree: 0 });

    const page = document.createElement('div');
    page.id = 'app-root';
    document.body.appendChild(page);

    const raised = document.createElement('div');
    raised.setAttribute('data-piju-confirm', '');
    document.body.appendChild(raised);

    render(<DeleteDialogHost />);
    openTask();
    await settle();

    expect(page.hasAttribute('inert')).toBe(true);
    expect(raised.hasAttribute('inert')).toBe(false);
  });
});

describe('a pending question does not survive an Inertia navigation', () => {
  it('resolves null and clears the store when the address changes underneath it', async () => {
    mockPreview({ success: true, asked: 0, kept: 0, subtree: 0 });

    const { rerender } = render(<DeleteDialogHost />);
    const promise = openTask();
    await settle();

    expect(screen.getByRole('dialog')).toBeTruthy();

    pageUrl.value = '/trash';
    act(() => {
      rerender(<DeleteDialogHost />);
    });

    expect(await promise).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does not fire on a same-URL re-render', async () => {
    mockPreview({ success: true, asked: 0, kept: 0, subtree: 0 });

    const { rerender } = render(<DeleteDialogHost />);
    const promise = openTask();
    await settle();

    act(() => {
      rerender(<DeleteDialogHost />);
    });

    expect(screen.getByRole('dialog')).toBeTruthy();

    act(() => {
      fireEvent.click(screen.getByTestId(`${TEST_ID}-go`));
    });

    expect(await promise).toBe('delete');
  });
});

/**
 * ⚠️ ROUND 4a, DEFECT 1 — THE WRONG-TASK DELETE, DRIVEN THROUGH THE REAL
 * HOST. `deleteDialogStore.test.ts` proves the store's own rule; these prove
 * the thing that actually hurts somebody, which is what the BOX says while
 * the reader is looking at it. The box names no task — its heading is the
 * generic `delete_title`, in Blade and here alike — so the only thing that
 * tells a reader which task they are answering about is that it is the one
 * they just pressed. That is the guarantee under test.
 *
 * The scenario, verbatim from the report: ⋯ → Delete on a task with three
 * sub-tasks (preview slow, nothing on screen yet) → ⋯ → Delete on a task
 * with one → the SECOND preview answers first, then the first one lands.
 */
describe('two presses, one preview still in flight (round 4a, defect 1)', () => {
  it('asks about the task pressed LAST, and never draws the first one’s question at all', async () => {
    mockPreviewByTask({
      7: { body: { success: true, asked: 3, kept: 0, subtree: 3 }, delay: 20 },
      8: { body: { success: true, asked: 1, kept: 0, subtree: 1 }, delay: 0 },
    });
    render(<DeleteDialogHost />);

    const first = openTask(7);
    const second = openTask(8);

    await settle(40);

    // The singular branch throughout — task 8's facts, not task 7's.
    expect(screen.getByText('What about the sub-task under it?')).toBeTruthy();
    expect(screen.queryByText('What about the 3 sub-tasks under it?')).toBeNull();
    expect(screen.getByText('1 sub-task goes to the bin with it.')).toBeTruthy();
    expect(screen.queryByText('3 sub-tasks go to the bin with it.')).toBeNull();
    expect(screen.getByTestId(`${TEST_ID}-go`).textContent).toContain('Delete it too');

    act(() => {
      fireEvent.click(screen.getByTestId(`${TEST_ID}-go`));
    });

    // The one press the reader made in the box answers the task they meant;
    // the abandoned one is not an answer at all, so nothing of task 7 goes.
    expect(await second).toBe('delete');
    expect(await first).toBeNull();
  });

  it('a press while the first question is already up replaces the box rather than leaving the wrong one to answer', async () => {
    mockPreviewByTask({
      7: { body: { success: true, asked: 3, kept: 0, subtree: 3 }, delay: 0 },
      8: { body: { success: true, asked: 1, kept: 0, subtree: 1 }, delay: 0 },
    });
    render(<DeleteDialogHost />);

    const first = openTask(7);
    await settle();

    expect(screen.getByText('What about the 3 sub-tasks under it?')).toBeTruthy();

    const second = openTask(8);
    await settle();

    expect(screen.queryByText('What about the 3 sub-tasks under it?')).toBeNull();
    expect(screen.getByText('What about the sub-task under it?')).toBeTruthy();

    act(() => {
      fireEvent.click(screen.getByTestId(`${TEST_ID}-keep`));
    });

    expect(await second).toBe('promote');
    expect(await first).toBeNull();
  });

  it('never leaves the second press unanswered — the box opens for it, rather than resolving null behind the reader’s back', async () => {
    mockPreviewByTask({
      7: { body: { success: true, asked: 3, kept: 0, subtree: 3 }, delay: 20 },
      8: { body: { success: true, asked: 1, kept: 0, subtree: 1 }, delay: 0 },
    });
    render(<DeleteDialogHost />);

    const first = openTask(7);
    const second = openTask(8);
    let secondSettled = false;

    void second.then(() => {
      secondSettled = true;
    });

    await settle(40);

    // `null` is what every caller reads as "the reader cancelled"
    // (`web/menu/row.ts:2773`), so a second press that resolved before the
    // reader had seen anything is a press that vanished.
    expect(secondSettled).toBe(false);
    expect(screen.queryByRole('dialog')).not.toBeNull();

    act(() => {
      fireEvent.click(screen.getByTestId(`${TEST_ID}-cancel`));
    });

    expect(await second).toBeNull();
    expect(await first).toBeNull();
  });
});

/**
 * ⚠️ ROUND 4a, DEFECT 2 — THE BOX'S OWN MEASUREMENTS, taken off
 * `resources/css/app-drawer.css` and checked against `shots/delete--*.png`
 * (deviceScaleFactor 2, so halve the device pixels there).
 */
describe('the box matches the Blade’s own measurements (round 4a)', () => {
  it('is 24rem wide — 384, the same number PromptDialogHost already says, never 420', async () => {
    mockPreview({ success: true, asked: 0, kept: 0, subtree: 0 });
    render(<DeleteDialogHost />);
    openTask();
    await settle();

    const dialog = screen.getByTestId(`${TEST_ID}-dialog`);
    const declared = dialog.getAttribute('style') ?? '';

    expect(declared).toContain('384px');
    expect(declared).not.toContain('420px');
  });

  it('closes with the Blade’s own xmark glyph, not a bare × character', async () => {
    mockPreview({ success: true, asked: 0, kept: 0, subtree: 0 });
    render(<DeleteDialogHost />);
    openTask();
    await settle();

    const close = screen.getByTestId(`${TEST_ID}-close`);
    const glyph = close.querySelector('i');

    // `task-dialogs.blade.php:136-139`'s own `<i class="fas fa-xmark">`, at
    // `.tasks-delete-close`'s `font-size: .9rem`. The `×` it replaces
    // measured 7×7.5 CSS px against the Blade mark's 11×11.
    expect(glyph).not.toBeNull();
    expect(glyph?.className).toContain('fa-xmark');
    expect(glyph?.getAttribute('aria-hidden')).toBe('true');
    expect(close.style.fontSize).toBe(rem(14.4));
    expect(close.textContent).toBe('');
    // Still a real button with a real name for anyone not looking at it.
    expect(close.getAttribute('aria-label')).toBe('Close');
  });
});

describe('end to end, through window.TasksDeleteDialog', () => {
  it('answers a vanilla caller’s ask once this host is mounted, never touching window.confirm', async () => {
    mockPreview({ success: true, asked: 0, kept: 0, subtree: 0 });
    const confirmSpy = vi.spyOn(window, 'confirm');

    render(<DeleteDialogHost />);

    const shim = (window as unknown as { TasksDeleteDialog: { ask: (id: number) => Promise<DeleteAnswer> } })
      .TasksDeleteDialog;

    const answered = shim.ask(41);
    await settle();

    // Exactly two nodes carry this sentence — the visually-hidden
    // `aria-labelledby` target and `DeleteTaskDialog`'s own visible title
    // (see `DeleteDialogHost.tsx`'s own docblock on why there are two).
    expect(screen.getAllByText('Delete this task?').length).toBe(2);

    act(() => {
      fireEvent.click(screen.getByTestId(`${TEST_ID}-go`));
    });

    expect(await answered).toBe('delete');
    expect(confirmSpy).not.toHaveBeenCalled();
  });
});
