/**
 * `useMineRowMenu` — the ⋯'s bridge into `web/menu/row.ts`'s real menu, and
 * proof, not assumption, of which of the three ways in survive a
 * react-native-web row. See the hook's own top docblock for what the brief
 * this file was built from got wrong about `openDrawer`'s current shape —
 * `Home.tsx`/`Search.tsx`'s own shipped callers settle it, and this suite
 * does not test a navigation fallback because the hook does not have one.
 *
 * Two kinds of test sit side by side on purpose:
 *
 *  - `onRowMenu`/`onOpenTask` — the hook's OWN logic, tested the house way
 *    (`Search.test.tsx`'s own `taskRowNode()`/mocked-seam style): plain DOM,
 *    `openRowMenu`/`openDrawer` replaced with spies.
 *  - "what reaches document" — NOT the hook's logic at all, but the load-
 *    bearing fact everything above depends on: whether react-native-web's
 *    real `Pressable`/`TextInput` actually let `contextmenu` and `pointerdown`
 *    bubble to `document`, where `web/menu/row.ts`'s own listeners live. Mocking
 *    `@piju/ui` here (the rest of this file's own style, and `Search.test.tsx`'s)
 *    would make that question unanswerable, so this one block renders the
 *    REAL package instead — deliberately the odd one out in this directory.
 */

import { fireEvent, render, renderHook } from '@testing-library/react';
import { Pressable, Text, TextInput, View } from '@piju/ui';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { openDrawer, openRowMenu, putCursorOn } = vi.hoisted(() => ({
  putCursorOn: vi.fn(),
  openDrawer: vi.fn(),
  openRowMenu: vi.fn(),
}));

vi.mock('../../../seams', () => ({ openDrawer, openRowMenu, putCursorOn }));

import { useMineRowMenu } from '../useMineRowMenu';

/** A row as this hook expects to find one: `MENU_TARGETS`' own React opt-in, plus the ⋯ `stage2b-contract.md` gives it. */
function rowNode(id: number, buttonBox: Partial<DOMRect>): HTMLElement {
  const row = document.createElement('div');
  row.setAttribute('data-task-row', '');
  row.setAttribute('data-task-id', String(id));

  const button = document.createElement('button');
  button.setAttribute('data-row-menu', '');
  button.setAttribute('data-row-menu-for', String(id));
  button.getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {} , ...buttonBox }) as DOMRect;

  row.appendChild(button);
  document.body.appendChild(row);

  return row;
}

afterEach(() => {
  document.body.innerHTML = '';
  delete (window as { TasksListNest?: unknown }).TasksListNest;
});

describe('onRowMenu', () => {
  it('measures the ⋯ button, not the row, and opens at its left / bottom + 4', () => {
    const row = rowNode(11, { left: 40, bottom: 96 });
    const { result } = renderHook(() => useMineRowMenu());

    result.current.onRowMenu(11);

    // The row itself keeps jsdom's default all-zero rect — if the hook had
    // measured the row instead of the button, this would read {x:0, y:4}.
    expect(openRowMenu).toHaveBeenCalledTimes(1);
    expect(openRowMenu).toHaveBeenCalledWith(row, { x: 40, y: 100 });
  });

  it('is silent when no row in the document carries that id', () => {
    const { result } = renderHook(() => useMineRowMenu());

    result.current.onRowMenu(404);

    expect(openRowMenu).not.toHaveBeenCalled();
  });

  it('is silent when the row exists but carries no ⋯ button', () => {
    const row = document.createElement('div');
    row.setAttribute('data-task-row', '');
    row.setAttribute('data-task-id', '12');
    document.body.appendChild(row);

    const { result } = renderHook(() => useMineRowMenu());

    result.current.onRowMenu(12);

    expect(openRowMenu).not.toHaveBeenCalled();
  });

  it('is silent for a half-built row with no data-task-id — openMenu()’s own refusal, mirrored', () => {
    // openMenu() refuses to open at all once stateOf(element).id reads
    // falsy (web/menu/row.ts). This hook can only ever hand it a row
    // found BY its data-task-id, so the two guards are one guard said
    // twice — proved here from the side that never gets as far as calling
    // openRowMenu at all.
    const row = document.createElement('div');
    row.setAttribute('data-task-row', '');
    // Deliberately no data-task-id.
    const button = document.createElement('button');
    button.setAttribute('data-row-menu-for', '13');
    row.appendChild(button);
    document.body.appendChild(row);

    const { result } = renderHook(() => useMineRowMenu());

    result.current.onRowMenu(13);

    expect(openRowMenu).not.toHaveBeenCalled();
  });

  it('does not care whether window.TasksListNest exists — Indent/Outdent are stateOf()’s concern, read inside openMenu() after this hook has already handed off', () => {
    expect((window as { TasksListNest?: unknown }).TasksListNest).toBeUndefined();

    const row = rowNode(14, { left: 1, bottom: 2 });
    const { result } = renderHook(() => useMineRowMenu());

    result.current.onRowMenu(14);

    expect(openRowMenu).toHaveBeenCalledWith(row, { x: 1, y: 6 });

    openRowMenu.mockClear();
    (window as { TasksListNest?: unknown }).TasksListNest = { offer: vi.fn(), apply: vi.fn() };

    result.current.onRowMenu(14);

    expect(openRowMenu).toHaveBeenCalledWith(row, { x: 1, y: 6 });
  });
});

describe('onOpenTask', () => {
  it('reaches the drawer seam directly — no fallback, because openDrawer no longer has one to fall back from (see the hook’s own top docblock)', () => {
    const { result } = renderHook(() => useMineRowMenu());

    const row = rowNode(77, {});
    result.current.onOpenTask(77);
    expect(putCursorOn).toHaveBeenCalledWith(row);

    expect(openDrawer).toHaveBeenCalledTimes(1);
    expect(openDrawer).toHaveBeenCalledWith(77);
  });
});

/**
 * A row shaped like batch B's own row is expected to be, built from the real
 * `@piju/ui` package rather than a stub — see this file's own top docblock.
 * `dataSet` values match `stage2b-contract.md`'s own table: the outer `View`
 * carries `taskRow`/`taskId`, the title is a real `TextInput` (a real
 * `<input>`, the same element `standsDownFor` reads `input, textarea, select,
 * a` against), and the ⋯ is a real `Pressable` carrying `rowMenu`/`rowMenuFor`.
 */
function MineRowFixture({ id }: { id: number }): React.ReactElement {
  return React.createElement(
    View,
    { dataSet: { taskRow: '', taskId: String(id) } },
    React.createElement(TextInput, { testID: `title-${id}`, defaultValue: 'A task' }),
    React.createElement(
      Pressable,
      { testID: `dots-${id}`, dataSet: { rowMenu: '', rowMenuFor: String(id) }, onPress: () => {} },
      React.createElement(Text, null, '⋯')
    )
  );
}

describe('what reaches document through a react-native-web row (verified, not assumed)', () => {
  // No local `afterEach(cleanup)` — `vitest.setup.ts` already registers one
  // globally, ahead of this file's own top-level `afterEach`, so every
  // `render()` below is already unmounted before `document.body.innerHTML`
  // is cleared.

  it('a real contextmenu on the row body reaches document, unstopped', () => {
    const { container } = render(React.createElement(MineRowFixture, { id: 21 }));
    const row = container.querySelector('[data-task-row]') as HTMLElement;

    const seen = vi.fn();

    document.addEventListener('contextmenu', seen);

    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 });

    row.dispatchEvent(event);

    document.removeEventListener('contextmenu', seen);

    // This is the whole reason right-click needs nothing from this hook:
    // `@piju/ui`'s own `Pressable` wrapper (packages/ui/primitives.tsx) does
    // not even accept `onLongPress`/`onContextMenu` as props, so the real
    // react-native-web `PressResponder` it wraps always sees `onLongPress ==
    // null` — and its own `onContextMenu` handler only ever calls
    // `preventDefault()`/`stopPropagation()` when `onLongPress != null`
    // (node_modules/react-native-web/.../PressResponder.js). A row built from
    // this package can never have that branch taken.
    expect(seen).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(false);
  });

  it('a real contextmenu on the inline title also reaches document — but the target is exactly what standsDownFor() leaves alone', () => {
    const { container } = render(React.createElement(MineRowFixture, { id: 22 }));
    const row = container.querySelector('[data-task-row]') as HTMLElement;
    const title = container.querySelector('input') as HTMLInputElement;

    const seen = vi.fn();

    document.addEventListener('contextmenu', seen);

    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 });

    title.dispatchEvent(event);

    document.removeEventListener('contextmenu', seen);

    expect(seen).toHaveBeenCalledTimes(1);

    const receivedTarget = seen.mock.calls[0][0].target as Element;

    expect(receivedTarget).toBe(title);

    // web/menu/row.ts's own standsDownFor(): a press landing on an
    // `input, textarea, select, a` stands down UNLESS that element carries
    // `data-menu-through` inside the resolved row. `standsDownFor` is a
    // private closure this test cannot import, so its exact condition is
    // reproduced here as a plain assertion over the SAME markup this fixture
    // renders — not a second implementation of the rule, a check that this
    // markup is what the rule was written to catch.
    const passive = receivedTarget.closest('input, textarea, select, a');
    const wouldStandDown = passive !== null && !(passive.hasAttribute('data-menu-through') && row.contains(passive));

    expect(passive).toBe(title);
    expect(wouldStandDown).toBe(true);
  });

  it('a real contextmenu on the row body (not the title) would NOT stand down — it is not a passive element at all', () => {
    const { container } = render(React.createElement(MineRowFixture, { id: 23 }));
    const row = container.querySelector('[data-task-row]') as HTMLElement;

    const passive = row.closest('input, textarea, select, a');

    expect(passive).toBeNull();
  });

  it('a real pointerdown (touch) on the row body reaches document — the signal web/menu/row.ts’s 500ms long-press timer arms on', () => {
    vi.useFakeTimers();

    try {
      const { container } = render(React.createElement(MineRowFixture, { id: 24 }));
      const row = container.querySelector('[data-task-row]') as HTMLElement;

      const seen = vi.fn();

      document.addEventListener('pointerdown', seen);

      const event = new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        pointerType: 'touch',
        clientX: 5,
        clientY: 5,
      });

      row.dispatchEvent(event);

      expect(seen).toHaveBeenCalledTimes(1);
      expect(event.defaultPrevented).toBe(false);

      // web/menu/row.ts/5758-5762 arms its own LONG_PRESS_MS=500 timer on
      // exactly this signal and opens the menu from it. That timer is
      // web/menu/row.ts's own, unmodified, and out of this hook's scope; what
      // this proves is only the prerequisite — nothing in the rendered tree
      // consumes or re-fires the event across that window.
      vi.advanceTimersByTime(500);

      expect(seen).toHaveBeenCalledTimes(1);

      document.removeEventListener('pointerdown', seen);
    } finally {
      vi.useRealTimers();
    }
  });

  it('by contrast, a click on the real ⋯ Pressable never reaches document — the bubble-phase silence openRowMenu exists to work around', () => {
    const { getByTestId } = render(React.createElement(MineRowFixture, { id: 25 }));
    const dots = getByTestId('dots-25');

    const seen = vi.fn();

    document.addEventListener('click', seen);

    fireEvent.click(dots);

    document.removeEventListener('click', seen);

    // `PressResponder.onClick` calls `event.stopPropagation()`
    // unconditionally, before it even checks whether `onPress` is wired
    // (node_modules/react-native-web/.../PressResponder.js) — measured here,
    // not assumed, and it is the entire reason `onRowMenu` above exists
    // instead of a plain `[data-row-menu]` document listener.
    expect(seen).not.toHaveBeenCalled();
  });
});
