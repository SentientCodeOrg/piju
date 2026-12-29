/**
 * `Flash` — the box only. `flashStore.test.ts` covers the store; this file is
 * everything the box does with the props it is handed. `ConfirmDialog.test.tsx`
 * is this file's own template.
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Flash, type FlashItem, type FlashProps } from '../../components/app/Flash';

function props(overrides: Partial<FlashProps> = {}): FlashProps {
  return {
    flashes: [],
    onDismiss: vi.fn(),
    testID: 'piju-flash',
    ...overrides,
  };
}

function item(overrides: Partial<FlashItem> = {}): FlashItem {
  return {
    id: 1,
    message: 'Task restored.',
    status: 'success',
    ...overrides,
  };
}

describe('with nothing to show', () => {
  it('renders nothing at all', () => {
    const { container } = render(<Flash {...props({ flashes: [] })} />);

    expect(container.firstChild).toBeNull();
  });
});

describe('the message', () => {
  it('draws as plain text, never as markup', () => {
    render(
      <Flash
        {...props({
          flashes: [item({ message: '<b>4 updated.</b>' })],
        })}
      />
    );

    // The literal characters, not a bolded "4 updated." — Tier A has no
    // dangerouslySetInnerHTML, and this file must not reach for one even by
    // accident.
    expect(screen.getByText('<b>4 updated.</b>')).toBeTruthy();
  });

  it('answers a click by dismissing that message, by id', () => {
    const onDismiss = vi.fn();

    render(<Flash {...props({ flashes: [item({ id: 7 })], onDismiss })} />);

    fireEvent.click(screen.getByText('Task restored.'));

    expect(onDismiss).toHaveBeenCalledWith(7);
  });

  it('draws a named ✕ that dismisses once, only when a close label is given', () => {
    const onDismiss = vi.fn();

    const { rerender } = render(<Flash {...props({ flashes: [item({ id: 7 })], onDismiss })} />);
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();

    rerender(<Flash {...props({ flashes: [item({ id: 7 })], onDismiss, closeLabel: 'Close' })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledWith(7);
  });
});

// Measured reference: the vanilla paints the SAME neutral background for
// every status and varies only the text colour.
describe('status colour', () => {
  it('paints a different text colour for each of the four statuses', () => {
    render(
      <Flash
        {...props({
          flashes: [
            item({ id: 1, status: 'primary', message: 'Primary' }),
            item({ id: 2, status: 'success', message: 'Success' }),
            item({ id: 3, status: 'warning', message: 'Warning' }),
            item({ id: 4, status: 'danger', message: 'Danger' }),
          ],
        })}
      />
    );

    const colours = ['Primary', 'Success', 'Warning', 'Danger'].map(
      (text) => getComputedStyle(screen.getByText(text)).color
    );

    // Four statuses, four distinct colours — never two of them agreeing.
    expect(new Set(colours).size).toBe(4);
  });
});

describe('the action', () => {
  it('draws nothing extra when there is none', () => {
    render(<Flash {...props({ flashes: [item({ message: 'Task restored.' })] })} />);

    expect(screen.getByText('Task restored.').textContent).toBe('Task restored.');
  });

  it('draws the label, inline, after the message', () => {
    render(
      <Flash
        {...props({
          flashes: [item({ message: 'Task completed.', action: { label: 'Undo', onPress: vi.fn() } })],
        })}
      />
    );

    expect(screen.getByText('Undo')).toBeTruthy();
  });

  // ⚠️ THE CONTRACT ON THE CLICK PATH, WHICH IS ONLY HALF OF IT — see the
  // keyboard cases below, and read this comment as the record of how far a
  // measurement of one gesture actually reaches. A click really is contained
  // by react-native-web itself: `Text`'s own `handleClick`
  // (`node_modules/react-native-web/dist/exports/Text/index.js:92-98`) calls
  // `e.stopPropagation()` unconditionally whenever `onPress` is set, before
  // invoking it, and `Pressable`'s own `PressResponder.onClick`
  // (`dist/modules/usePressEvents/PressResponder.js:310`) does the same on
  // its own click ("the onPress callback is only be called on the first
  // ancestor... that is using the PressResponder" — that file's own comment).
  // An earlier draft of this file read those two calls as settling the whole
  // question and wrote the contract down as true "by construction"; the
  // keyboard, which neither of them touches, ran both handlers for weeks
  // underneath it.
  it('a press on the action runs only the action, and does not dismiss the box', () => {
    const onPress = vi.fn();
    const onDismiss = vi.fn();

    render(
      <Flash
        {...props({
          flashes: [item({ id: 9, message: 'Task completed.', action: { label: 'Undo', onPress } })],
          onDismiss,
        })}
      />
    );

    fireEvent.click(screen.getByText('Undo'));

    expect(onPress).toHaveBeenCalledOnce();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ THE KEYBOARD, WHICH IS EXACTLY WHAT THIS FILE COULD NOT SEE. The test
   * above fires `click` and nothing else, so it agreed with a build in which
   * ENTER ran the action AND dismissed the toast: `@piju/ui`'s Enter/Space
   * shim on `Text` let the keydown bubble into the box's own `Pressable`,
   * whose press responder then fired the dismiss from a `document` `keyup`.
   * Fixed in `packages/ui/primitives.tsx` (that shim now contains the key the
   * way react-native-web's own click path contains the click) and pinned
   * there too, on the primitive; pinned again HERE because this screen is
   * where the difference was felt, and because a mouse-only test is how it
   * got out.
   *
   * ⚠️ KEYDOWN AND KEYUP BOTH. The ancestor press the defect fired came from
   * a `document` `keyup` listener the keydown installed — a test that fired
   * keydown alone would pass against the broken build too.
   */
  for (const key of ['Enter', ' '] as const) {
    it(`a ${key === ' ' ? 'Space' : 'Enter'} press on the action runs only the action, exactly as a click does`, () => {
      const onPress = vi.fn();
      const onDismiss = vi.fn();

      render(
        <Flash
          {...props({
            flashes: [item({ id: 9, message: 'Task completed.', action: { label: 'Undo', onPress } })],
            onDismiss,
          })}
        />
      );

      const action = screen.getByText('Undo');

      fireEvent.keyDown(action, { key });
      fireEvent.keyUp(action, { key });

      expect(onPress).toHaveBeenCalledOnce();
      expect(onDismiss).not.toHaveBeenCalled();
    });
  }

  it('never lets a press on the action alone stand in for a press on the message', () => {
    const onPress = vi.fn();
    const onDismiss = vi.fn();

    render(
      <Flash
        {...props({
          flashes: [item({ id: 9, message: 'Task completed.', action: { label: 'Undo', onPress } })],
          onDismiss,
        })}
      />
    );

    fireEvent.click(screen.getByText('Task completed.'));

    expect(onPress).not.toHaveBeenCalled();
    expect(onDismiss).toHaveBeenCalledWith(9);
  });
});

/**
 * ⚠️ THE WORD THAT WAS A TAG. `madeSaid()` in `web/menu/row.ts` built a real
 * `<a href>` into the flash message, which this file refuses to render — so
 * "Follow-up created." shipped with the literal characters
 * `<a href="…">Open it</a>` printed after it. It arrives as `{ label,
 * onPress }` now, the same inline shape `action` above already takes, and
 * `chrome/FlashHost.tsx` is what the callback navigates with: Tier A holds no
 * `href`, which is why there is nothing here to assert one against.
 */
describe('the link', () => {
  function drawLink(onPress = vi.fn()): { box: HTMLElement; word: HTMLElement } {
    render(
      <Flash
        {...props({
          flashes: [item({ id: 9, message: 'Follow-up created.', link: { label: 'Open it', onPress } })],
        })}
      />
    );

    return { box: screen.getByTestId('piju-flash-9'), word: screen.getByTestId('piju-flash-9-link') };
  }

  it('draws nothing extra when there is none', () => {
    render(<Flash {...props({ flashes: [item({ message: 'Task restored.' })] })} />);

    expect(screen.queryByTestId('piju-flash-1-link')).toBeNull();
  });

  // ⚠️ THE TAG, NOT RENDERED — pinned here as well as on `message` above,
  // because this is the caller that used to send one.
  it('draws the label as a word after the message, never as markup', () => {
    const { box } = drawLink();

    expect(box.textContent).toBe('Follow-up created. Open it');
    expect(box.querySelector('a[href]')).toBeNull();
  });

  it('answers a press by running the callback, and does not dismiss the box', () => {
    const onPress = vi.fn();
    const onDismiss = vi.fn();

    render(
      <Flash
        {...props({
          flashes: [item({ id: 9, message: 'Follow-up created.', link: { label: 'Open it', onPress } })],
          onDismiss,
        })}
      />
    );

    fireEvent.click(screen.getByText('Open it'));

    expect(onPress).toHaveBeenCalledOnce();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  // The keyboard half, for the same reason the action's own block pins it: a
  // mouse-only test agreed with a build in which Enter ALSO dismissed the box.
  for (const key of ['Enter', ' '] as const) {
    it(`a ${key === ' ' ? 'Space' : 'Enter'} press runs the callback and nothing else`, () => {
      const onPress = vi.fn();
      const onDismiss = vi.fn();

      render(
        <Flash
          {...props({
            flashes: [item({ id: 9, message: 'Follow-up created.', link: { label: 'Open it', onPress } })],
            onDismiss,
          })}
        />
      );

      const word = screen.getByText('Open it');

      fireEvent.keyDown(word, { key });
      fireEvent.keyUp(word, { key });

      expect(onPress).toHaveBeenCalledOnce();
      expect(onDismiss).not.toHaveBeenCalled();
    });
  }

  /**
   * ⚠️ ANNOUNCED AS A LINK AND REACHABLE BY TAB, which is the whole of what
   * the vanilla's `<a href>` gave a reader here. It is NOT drawn as an `<a>`:
   * react-native-web's `roleComponents` table has no `link` entry, so this
   * stays the `<span>` a nested `Text` renders, carrying the role and the
   * `tabIndex` `@piju/ui` derives for any pressable `Text`. Asserted off the
   * DOM rather than trusted from the props, because that mapping is
   * react-native-web's decision and not this file's.
   */
  it('is announced as a link and is a tab stop', () => {
    const { word } = drawLink();

    expect(word.getAttribute('role')).toBe('link');
    expect(word.getAttribute('tabindex')).toBe('0');
  });

  it('never lets a press on the message stand in for a press on the link', () => {
    const onPress = vi.fn();
    const onDismiss = vi.fn();

    render(
      <Flash
        {...props({
          flashes: [item({ id: 9, message: 'Follow-up created.', link: { label: 'Open it', onPress } })],
          onDismiss,
        })}
      />
    );

    fireEvent.click(screen.getByText('Follow-up created.'));

    expect(onPress).not.toHaveBeenCalled();
    expect(onDismiss).toHaveBeenCalledWith(9);
  });

  // Nothing in this component makes one exclude the other, and a reader
  // meeting both must be able to reach each of them separately.
  it('draws a link and an action side by side, each with its own press', () => {
    const open = vi.fn();
    const undo = vi.fn();

    render(
      <Flash
        {...props({
          flashes: [
            item({
              id: 9,
              message: 'Follow-up created.',
              link: { label: 'Open it', onPress: open },
              action: { label: 'Undo', onPress: undo },
            }),
          ],
        })}
      />
    );

    expect(screen.getByTestId('piju-flash-9').textContent).toBe('Follow-up created. Open it Undo');

    fireEvent.click(screen.getByText('Open it'));

    expect(open).toHaveBeenCalledOnce();
    expect(undo).not.toHaveBeenCalled();
  });
});

/**
 * `.tasks-undo-press[disabled] { cursor: default; opacity: .6 }`
 * (`app.css:24486`) — the affordance the port lost. `childMoveUndo.ts`'s
 * pre-port version set the real `disabled` attribute on its own `<button>`
 * for the length of the round trip; the rewrite kept only the write guard, so
 * a second press during the trip was a silent no-op. `busy` is that
 * attribute's four consequences, restated as a prop.
 */
describe('an action that is busy', () => {
  function drawBusy(busy: boolean, onPress = vi.fn()): HTMLElement {
    render(
      <Flash
        {...props({
          flashes: [item({ id: 9, message: 'Move done.', action: { label: 'Undo', onPress, busy } })],
        })}
      />
    );

    return screen.getByTestId('piju-flash-9-action');
  }

  it('draws the word at .6 opacity, and a pressable one at full strength', () => {
    expect(getComputedStyle(drawBusy(true)).opacity).toBe('0.6');

    cleanup();

    // Full strength when it is not — the browser's own default, since the
    // resting style names no opacity at all.
    expect(getComputedStyle(drawBusy(false)).opacity).toBe('1');
  });

  it('cannot be pressed, by mouse or by keyboard', () => {
    const onPress = vi.fn();
    const action = drawBusy(true, onPress);

    fireEvent.click(action);
    fireEvent.keyDown(action, { key: 'Enter' });
    fireEvent.keyUp(action, { key: 'Enter' });

    expect(onPress).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ THE REAL `disabled` ATTRIBUTE, which is what the vanilla set and what
   * takes the word out of the tab order and announces it as unavailable.
   * `Flash.tsx` asks for `aria-disabled`; react-native-web adds the native
   * attribute alongside it because `role="button"` drew a real `<button>`
   * ("enhance with native semantics", `modules/createDOMProps/index.js`).
   * Asserted off the DOM rather than trusted from the prop, because that
   * second half is react-native-web's decision and not this file's.
   */
  it('carries the real disabled attribute a screen reader reads, and loses it again', () => {
    const busy = drawBusy(true);

    expect(busy.hasAttribute('disabled')).toBe(true);
    expect(busy.getAttribute('aria-disabled')).toBe('true');

    cleanup();

    const resting = drawBusy(false);

    expect(resting.hasAttribute('disabled')).toBe(false);
    expect(resting.hasAttribute('aria-disabled')).toBe(false);
  });
});

/**
 * ⚠️ THE DRAWN MARKUP, NOT THE PROPS — the vanilla's own shape, which this
 * port did not have until it was measured. `flash.js` drew a plain
 * `div.uk-notification-message` with a click listener (no role, no tab stop)
 * whose only focusable thing was `<button class="tasks-undo-press">`. Drawn
 * straight, `@piju/ui`'s `Pressable` defaults `role` to `'button'` and
 * react-native-web turns that into a real `<button>` element with
 * `tabindex="0"` — so the toast was a `<button>` wrapping a focusable
 * `<span>`: invalid HTML, one more tab stop than the page had, and "Undo"
 * likely unreachable as a control because assistive tech flattens a button to
 * its accessible name, leaving a screen-reader user only the box's own act,
 * which is DISMISS.
 */
describe('the shape it draws', () => {
  function draw(): { box: HTMLElement; action: HTMLElement } {
    render(
      <Flash
        {...props({
          flashes: [item({ id: 9, message: 'Task completed.', action: { label: 'Undo', onPress: vi.fn() } })],
        })}
      />
    );

    return { box: screen.getByTestId('piju-flash-9'), action: screen.getByTestId('piju-flash-9-action') };
  }

  it('draws the box as a plain element, never as a button', () => {
    const { box } = draw();

    expect(box.tagName.toLowerCase()).not.toBe('button');
    expect(box.getAttribute('role')).toBe('presentation');
  });

  it('leaves the box out of the tab order', () => {
    expect(draw().box.getAttribute('tabindex')).toBe('-1');
  });

  it('makes the action the one focusable control, and announces it as one', () => {
    const { box, action } = draw();

    expect(action.tagName.toLowerCase()).toBe('button');
    expect(action.getAttribute('tabindex')).toBe('0');

    // The only thing in the whole toast a Tab can land on.
    const focusable = box.querySelectorAll('[tabindex="0"], button:not([disabled]), a[href]');

    expect(Array.from(focusable)).toEqual([action]);
  });
});

describe('stacking', () => {
  it('draws every message given, oldest first, in the order handed to it', () => {
    render(
      <Flash
        {...props({
          flashes: [
            item({ id: 1, message: 'First.' }),
            item({ id: 2, message: 'Second.' }),
          ],
        })}
      />
    );

    const texts = screen.getAllByText(/First\.|Second\./).map((node) => node.textContent);

    expect(texts).toEqual(['First.', 'Second.']);
  });
});
