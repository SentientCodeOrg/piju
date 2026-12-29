/**
 * Escape, across TWO REAL HOSTS at once — the one thing none of the five
 * per-host suites can prove, because each of them renders one host and every
 * question about which dialog a keystroke belongs to needs two on screen.
 *
 * The defect this file exists for: ⋯ → Delete starts `deleteDialogStore.ts`'s
 * `/delete-preview` fetch with no overlay up yet and the page fully live;
 * before it lands the reader opens another row's ⋯ → "Copy link" and the
 * prompt opens; the preview resolves and the delete dialog opens on top of
 * it. One Escape closed BOTH — the prompt the reader had not finished with,
 * dismissed by a keystroke aimed at the dialog above it. All five hosts bind
 * Escape on `window` in CAPTURE, which is right and stays, but they are bound
 * on the SAME target, and `stopPropagation()` stops the event reaching the
 * next NODE on the path — never a sibling listener on the node it was called
 * from.
 *
 * ⚠️ AND `stopImmediatePropagation()` ALONE WOULD HAVE BEEN THE WRONG FIX,
 * WHICH IS WHY THE TESTS BELOW ASSERT WHICH DIALOG CLOSED AND NOT MERELY THAT
 * ONE SURVIVED. Capture listeners on one target run in REGISTRATION order,
 * and a host registers when it opens — so the FIRST-opened dialog's listener
 * runs first, and stopping immediately with nothing else changed would close
 * the OLDEST dialog and leave the one on top standing. `overlayInert.ts`'s
 * own open-overlay stack decides instead; these are the tests of the WIRING
 * (real hosts, real `keydown`), with the stack's own arithmetic proved
 * separately in `overlayInert.test.ts`.
 *
 * ⚠️ THE PAIRS ARE THE REPORTED ONES, NOT THE CONVENIENT ONES.
 * `PromptDialogHost` + `DeleteDialogHost` is the failure as it was found, and
 * both sit at layer 1240, so nothing about z-index implies which is "on top"
 * — the stack is the only thing that knows. `ConfirmDialogHost` (1250) pairs
 * with the prompt for the unmount case.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// ⚠️ `usePage` IS MOCKED, NOT INERTIA — `ConfirmDialogHost.test.tsx`'s own
// shape. All three hosts read only `url`, for their navigation-cancel effect.
const { pageUrl } = vi.hoisted(() => ({ pageUrl: { value: '/mine' } }));
vi.mock('@inertiajs/react', () => ({
  usePage: () => ({ url: pageUrl.value }),
}));

import { ConfirmDialogHost } from '../ConfirmDialogHost';
import { DeleteDialogHost } from '../DeleteDialogHost';
import { PromptDialogHost } from '../PromptDialogHost';
import { askConfirm, forgetPendingConfirm } from '../confirmStore';
import { askDelete, forgetPendingDelete, type DeleteAnswer } from '../deleteDialogStore';
import { askPrompt, forgetPendingPrompt, type PromptAnswer } from '../promptStore';

/** The product's own strings, so the delete dialog draws its real sentence rather than a key. */
beforeAll(async () => {
  await import('../../../lang/en.js');
});

beforeEach(() => {
  document.body.innerHTML = '';
  forgetPendingConfirm();
  forgetPendingDelete();
  forgetPendingPrompt();
  pageUrl.value = '/mine';
});

afterEach(() => {
  forgetPendingConfirm();
  forgetPendingDelete();
  forgetPendingPrompt();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mockPreview(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ success: true, asked: 0, kept: 0, subtree: 0 }) })
  );
}

/**
 * `askDelete` itself, and nothing else — `DeleteDialogHost.test.tsx`'s own
 * scar, restated: calling it from inside an `act(async () => …)` callback
 * hangs the test, every time. It is called here in a plain function and the
 * microtask chain is settled separately, by `settle()`, which does only that.
 */
function openDelete(taskId = 7): Promise<DeleteAnswer> {
  return askDelete(taskId);
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function openPrompt(title = 'Copy this link'): Promise<PromptAnswer> {
  let promise!: Promise<PromptAnswer>;

  act(() => {
    promise = askPrompt({ title, value: 'https://piju.test/p/abc', readonly: true });
  });

  return promise;
}

function openConfirm(title = 'Delete this section?'): Promise<boolean> {
  let promise!: Promise<boolean>;

  act(() => {
    promise = askConfirm({ title });
  });

  return promise;
}

function escape(): void {
  act(() => {
    fireEvent.keyDown(document, { key: 'Escape', bubbles: true, cancelable: true });
  });
}

/** Whether a promise has settled, without awaiting it — an open dialog's ask must still be waiting. */
function watch<T>(promise: Promise<T>): { settled: boolean } {
  const state = { settled: false };

  void promise.then(() => {
    state.settled = true;
  });

  return state;
}

const PROMPT = 'piju-prompt-dialog';
const DELETE = 'piju-delete-dialog';
const CONFIRM = 'piju-confirm-dialog';

describe('two dialogs open at once', () => {
  /**
   * The reported failure, as reported. Mutation 1 of the combined acceptance
   * check (`stopImmediatePropagation()` back to `stopPropagation()`) together
   * with mutation 2 (every host answering regardless of stack position) is
   * what closed both of these; mutation 2 on its own closes the WRONG one,
   * which is why this asserts both halves — the delete gone AND the prompt
   * still on screen with its ask still unanswered.
   */
  it('one Escape closes the dialog on top and leaves the one underneath open', async () => {
    mockPreview();
    render(
      <>
        <PromptDialogHost />
        <DeleteDialogHost />
      </>
    );

    const prompt = watch(openPrompt());
    const deletion = openDelete();
    await settle();

    expect(screen.getByTestId(PROMPT)).toBeTruthy();
    expect(screen.getByTestId(DELETE)).toBeTruthy();

    escape();

    expect(await deletion).toBeNull();
    expect(screen.queryByTestId(DELETE)).toBeNull();
    expect(screen.getByTestId(PROMPT)).toBeTruthy();

    await settle();
    expect(prompt.settled).toBe(false);
  });

  /**
   * The same pair, opened the other way round, because "the topmost" and "the
   * one that registered last" are the same sentence only by accident here:
   * with the delete opened FIRST, the prompt's listener is the later one, and
   * an implementation that leaned on registration order rather than on the
   * stack would still pass the test above and fail this one.
   */
  it('and it is the last one OPENED that answers, whichever host that is', async () => {
    mockPreview();
    render(
      <>
        <PromptDialogHost />
        <DeleteDialogHost />
      </>
    );

    const deletion = watch(openDelete());
    await settle();
    const prompt = openPrompt();

    expect(screen.getByTestId(DELETE)).toBeTruthy();
    expect(screen.getByTestId(PROMPT)).toBeTruthy();

    escape();

    expect(await prompt).toBeNull();
    expect(screen.queryByTestId(PROMPT)).toBeNull();
    expect(screen.getByTestId(DELETE)).toBeTruthy();

    await settle();
    expect(deletion.settled).toBe(false);
  });

  /**
   * Mutation 1 on its own. With the stack deciding WHO answers, the immediate
   * stop is what decides that nobody ELSE sees the keystroke at all — every
   * other host is bound on this same `window`, and so is anything else that
   * starts listening while a dialog is up. `stopPropagation()` would stop the
   * event reaching `document` and everything below it (which is why the
   * `document`-capture hosts are safe either way — see each host's own suite)
   * and leave every later `window`-capture listener reading a keystroke this
   * dialog has already consumed.
   */
  it('stops the keystroke where it stands: a window-capture listener bound while the dialog is up never sees it', async () => {
    render(<PromptDialogHost />);
    const prompt = openPrompt();

    // Bound AFTER the dialog opened, so it sits after this host's own
    // listener on `window` — the only position from which the difference
    // between stopping and stopping immediately is observable at all.
    const latecomer = vi.fn();
    window.addEventListener('keydown', latecomer, true);

    escape();

    window.removeEventListener('keydown', latecomer, true);

    expect(await prompt).toBeNull();
    expect(latecomer).not.toHaveBeenCalled();
  });
});

describe('the stack is given back', () => {
  /**
   * Mutation 3: never pop on close. A dialog that closes and opens again must
   * answer Escape as it did the first time — and, the half a single dialog
   * cannot show, the one UNDERNEATH must answer once the top one is gone. A
   * stale entry only ever hurts the overlays below it, so the last assertion
   * here is the one that fails when nothing is ever popped.
   */
  it('a dialog closed by Escape and reopened still answers it — and so does the one underneath, afterwards', async () => {
    mockPreview();
    render(
      <>
        <PromptDialogHost />
        <DeleteDialogHost />
      </>
    );

    const prompt = openPrompt();
    const firstDeletion = openDelete();
    await settle();

    escape();
    expect(await firstDeletion).toBeNull();

    const secondDeletion = openDelete(8);
    await settle();

    expect(screen.getByTestId(DELETE)).toBeTruthy();

    escape();

    expect(await secondDeletion).toBeNull();
    expect(screen.queryByTestId(DELETE)).toBeNull();
    expect(screen.getByTestId(PROMPT)).toBeTruthy();

    escape();

    expect(await prompt).toBeNull();
    expect(screen.queryByTestId(PROMPT)).toBeNull();
  });

  /**
   * Mutation 4: pop when the dialog closes, but not when the host leaves the
   * tree with it still open. React runs an effect's cleanup on unmount
   * exactly as it does when `isOpen` goes false, so the release belongs
   * THERE and nowhere else — a host that released from its own close handler
   * instead would leave a dead entry on top of the stack here, and every
   * dialog underneath it would go deaf to Escape with nothing on screen to
   * say why.
   */
  it('a host unmounted with its dialog still open does not wedge Escape for the one underneath', async () => {
    function Hosts({ withPrompt }: { withPrompt: boolean }): React.ReactElement {
      return (
        <>
          <ConfirmDialogHost />
          {withPrompt ? <PromptDialogHost /> : null}
        </>
      );
    }

    const { rerender } = render(<Hosts withPrompt />);

    const question = openConfirm();
    openPrompt();

    expect(screen.getByTestId(CONFIRM)).toBeTruthy();
    expect(screen.getByTestId(PROMPT)).toBeTruthy();

    act(() => {
      rerender(<Hosts withPrompt={false} />);
    });

    expect(screen.queryByTestId(PROMPT)).toBeNull();

    escape();

    expect(await question).toBe(false);
    expect(screen.queryByTestId(CONFIRM)).toBeNull();
  });
});
