/**
 * `childMoveUndo.ts` — the child-sibling-move Undo offer.
 *
 * ⚠️ STUBS `'../../../seams'`, NOT `chrome/flashStore` DIRECTLY — the module
 * under test goes through `flashSay`/`dismissFlash`/`setFlashActionBusy` now,
 * the one door `web/undo.ts` also uses (see `childMoveUndo.ts`'s own top
 * docblock). There is no DOM here at all: the old `insert()` helper `insertAdjacentHTML`'d
 * a mock's first argument into `document.body` and every test below found
 * the button that markup produced by `[data-mine-child-undo]`. The action is
 * a real prop now — this file reads it back off `flashSay.mock.calls` and
 * calls its `onPress()` directly.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { flashSay, dismissFlash, setFlashActionBusy, post } = vi.hoisted(() => ({
  flashSay: vi.fn(),
  dismissFlash: vi.fn(),
  setFlashActionBusy: vi.fn(),
  post: vi.fn(),
}));

vi.mock('../../../seams', () => ({ flashSay, dismissFlash, setFlashActionBusy }));
vi.mock('../../../write', () => ({ post }));

import { offerChildMoveUndo } from '../childMoveUndo';

let nextId = 1;

beforeEach(() => {
  flashSay.mockReset();
  flashSay.mockImplementation(() => nextId++);
  dismissFlash.mockReset();
  setFlashActionBusy.mockReset();
  post.mockReset();
  post.mockResolvedValue({ kind: 'ok', body: { success: true } });
});

const payload = { section_id: null, after_id: null, before_id: '3', space_id: 900 };
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };

/** The action `offerChildMoveUndo` last handed `flashSay` — its own "Undo". */
function lastAction(): { label: string; onPress: () => void } {
  const call = flashSay.mock.calls.at(-1);

  return call?.[2] as { label: string; onPress: () => void };
}

describe('offerChildMoveUndo', () => {
  // ⚠️ EVERY TEST BELOW RESOLVES ITS OWN OFFER BEFORE IT ENDS (press and
  // `await flush()`, or a second `offerChildMoveUndo` that supersedes it) —
  // `pending` is module state shared across every `it()` in this file, the
  // same way `offerChildMoveUndo` itself treats a second call while the
  // first is unresolved as a real supersede. A test that left an offer
  // dangling would have the NEXT test's own `offerChildMoveUndo` call
  // silently dismiss it first, corrupting that test's own assertions — this
  // one caught it: written to stop at a synchronous assertion, it inherited
  // a leftover offer from an earlier draft of the test above it and saw an
  // unexplained `dismissFlash` call that was never itself.
  it('shows a toast carrying move_done and move_undo, and posts the move when pressed', async () => {
    const redraw = vi.fn();

    offerChildMoveUndo('2', payload, redraw, vi.fn());

    expect(flashSay).toHaveBeenCalledWith('move_done', 'primary', { label: 'move_undo', onPress: expect.any(Function) });

    const id = flashSay.mock.results[0]!.value as number;

    lastAction().onPress();
    await flush();

    expect(post).toHaveBeenCalledExactlyOnceWith('/items/2/move', payload);
    expect(redraw).toHaveBeenCalledOnce();
    expect(dismissFlash).toHaveBeenCalledExactlyOnceWith(id);
  });

  // ⚠️ NO DISMISS ON PRESS — the opposite of `web/undo.ts`, deliberately
  // (`childMoveUndo.ts`'s own top docblock). The toast is the retry surface
  // for a refusal, so pressing it must not make it disappear before the
  // write has even answered.
  it('does not dismiss the toast the instant the action is pressed', async () => {
    offerChildMoveUndo('2', payload, vi.fn(), vi.fn());

    lastAction().onPress();

    expect(dismissFlash).not.toHaveBeenCalled();

    // Let the write this press started land, so this offer is not still
    // `pending` when the next test's own `offerChildMoveUndo` runs.
    await flush();
  });

  // ⚠️ `running` GUARDS THE WRITE, NOT THE BOX. The toast is still fully on
  // screen for the whole round trip now (nothing dismisses it on press), so
  // this is the ONLY thing standing between a fast double click and two
  // writes.
  it('a second press before the write resolves sends only one write', async () => {
    offerChildMoveUndo('2', payload, vi.fn(), vi.fn());

    const action = lastAction();

    action.onPress();
    action.onPress();
    await flush();

    expect(post).toHaveBeenCalledExactlyOnceWith('/items/2/move', payload);
  });

  /**
   * ⚠️ AND THE READER CAN SEE THAT IT WILL. The pre-port version of this file
   * set `button.disabled = true` for the round trip, which
   * `.tasks-undo-press[disabled] { cursor: default; opacity: .6 }`
   * (`app.css:24486`) painted; the rewrite kept `running` and drew nothing, so
   * a second press was a silent no-op. There is no DOM for this module to
   * reach any more — the action is a prop on a record the store owns — so the
   * affordance goes through the seam, by the id `flashSay` handed back.
   */
  it('greys its own Undo for the length of the round trip, by that toast s id', async () => {
    offerChildMoveUndo('2', payload, vi.fn(), vi.fn());

    const id = flashSay.mock.results.at(-1)!.value as number;

    expect(setFlashActionBusy).not.toHaveBeenCalled();

    lastAction().onPress();

    expect(setFlashActionBusy).toHaveBeenCalledExactlyOnceWith(id, true);

    await flush();
  });

  /**
   * ⚠️ NOTHING CLEARS THE FLAG, AND THAT IS THE DESIGN. Every way out of the
   * round trip destroys the record the flag lives on: a landed write dismisses
   * the toast, and a refused one replaces it with a fresh `flashSay` (which is
   * also what restarts the 6s timer for the retry). A
   * `setFlashActionBusy(…, false)` anywhere in this file would be a call that
   * could never reach a record — see `childMoveUndo.ts`'s own refusal branch.
   */
  it('never clears the flag — the record it lives on is gone either way', async () => {
    offerChildMoveUndo('2', payload, vi.fn(), vi.fn());

    post.mockResolvedValueOnce({ kind: 'refused', error: 'Try again' });
    lastAction().onPress();
    await flush();

    // The refused round trip: a fresh toast, and its action starts pressable
    // because it is a new one, not because anything un-set a flag.
    expect(setFlashActionBusy.mock.calls.map((call) => call[1])).toEqual([true]);

    const retryId = flashSay.mock.results.at(-1)!.value as number;

    lastAction().onPress();
    await flush();

    // The landed round trip: greyed again, for the NEW toast, then dismissed.
    expect(setFlashActionBusy.mock.calls.map((call) => call[1])).toEqual([true, true]);
    expect(setFlashActionBusy).toHaveBeenLastCalledWith(retryId, true);
    expect(dismissFlash).toHaveBeenLastCalledWith(retryId);
  });

  it('supersedes an earlier offer: dismisses its toast and posts against the newer row', () => {
    offerChildMoveUndo('2', payload, vi.fn(), vi.fn());
    const firstId = flashSay.mock.results[0]!.value as number;

    offerChildMoveUndo('4', payload, vi.fn(), vi.fn());

    expect(dismissFlash).toHaveBeenCalledWith(firstId);

    lastAction().onPress();

    expect(post).toHaveBeenCalledWith('/items/4/move', payload);
  });

  it('dismisses the toast and puts it back as a fresh one on a refusal, and a second press retries', async () => {
    const redraw = vi.fn();
    const refuse = vi.fn();

    offerChildMoveUndo('2', payload, redraw, refuse);
    const firstId = flashSay.mock.results[0]!.value as number;

    post.mockResolvedValueOnce({ kind: 'refused', error: 'Try again' });
    lastAction().onPress();
    await flush();

    expect(refuse).toHaveBeenCalledWith('Try again');
    expect(post).toHaveBeenCalledTimes(1);
    // Dismissed by id, then put back — a SECOND `flashSay` call, carrying a
    // fresh action, which also restarts the 6s timer for the retry.
    expect(dismissFlash).toHaveBeenCalledExactlyOnceWith(firstId);
    expect(flashSay).toHaveBeenCalledTimes(2);

    lastAction().onPress();
    await flush();

    expect(post).toHaveBeenCalledTimes(2);
    expect(redraw).toHaveBeenCalledOnce();
    expect(dismissFlash).toHaveBeenCalledTimes(2);
  });
});

it('re-shows an expired current offer after a slow Undo refusal', async () => {
  let answer!: (value: unknown) => void;

  post.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));

  const redraw = vi.fn();

  offerChildMoveUndo('2', payload, redraw, vi.fn());
  lastAction().onPress();
  answer({ kind: 'refused', error: 'Try again' });
  await flush();

  expect(flashSay).toHaveBeenCalledTimes(2);

  lastAction().onPress();
  await flush();

  expect(post).toHaveBeenCalledTimes(2);
  expect(redraw).toHaveBeenCalledOnce();
});

it('does not revive an offer superseded during its Undo request', async () => {
  let answer!: (value: unknown) => void;

  post.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));

  offerChildMoveUndo('2', payload, vi.fn(), vi.fn());
  lastAction().onPress();

  offerChildMoveUndo('4', payload, vi.fn(), vi.fn());

  answer({ kind: 'refused', error: 'Try again' });
  await flush();

  // Offer 2's refusal must not put ITS toast back — offer 4 is current now,
  // so this is still the ONE extra `flashSay` call offer 4's own offer made.
  expect(flashSay).toHaveBeenCalledTimes(2);

  lastAction().onPress();
  await flush();

  expect(post).toHaveBeenLastCalledWith('/items/4/move', payload);
});
