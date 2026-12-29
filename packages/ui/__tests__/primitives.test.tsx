import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Image, Pressable, ScrollView, Switch, Text, TextInput, View } from '../primitives';

describe('View', () => {
  /**
   * ⚠️ READ VIA `getComputedStyle`, NOT `el.style`. react-native-web resolves
   * `StyleSheet`-registered properties — which is what its own View reset is —
   * to atomic CSS classes in an injected stylesheet, not to the element's
   * inline `style` attribute. `el.style.display` is the empty string even
   * though the box genuinely is a flex column; only the cascade knows that.
   */
  it('is a column flex box that does not shrink — React Native s box, not the browser s', () => {
    render(<View testID="v" />);

    const computed = getComputedStyle(screen.getByTestId('v'));

    expect(computed.display).toBe('flex');
    expect(computed.flexDirection).toBe('column');
    expect(computed.flexShrink).toBe('0');
    expect(computed.boxSizing).toBe('border-box');
    expect(computed.minHeight).toBe('0px');
  });

  it('lets a style override one key of the reset without losing the rest', () => {
    render(<View testID="v" style={{ flexDirection: 'row' }} />);

    const computed = getComputedStyle(screen.getByTestId('v'));

    expect(computed.flexDirection).toBe('row');
    expect(computed.display).toBe('flex');
  });

  it('takes an array of styles, later winning', () => {
    render(<View testID="v" style={[{ paddingTop: 4 }, false, { paddingTop: 8 }]} />);

    expect(screen.getByTestId('v').style.paddingTop).toBe('8px');
  });
});

describe('View aria', () => {
  /**
   * ⚠️ THIS IS THE ALLOWLIST ENTRY, NOT A NEW FEATURE — the same shape as the
   * `Pressable href` tests above. `aria-hidden` and `aria-labelledby` are
   * both in react-native-web's own `forwardedProps.accessibilityProps` table
   * (`node_modules/react-native-web/dist/modules/forwardedProps/index.js`);
   * what was missing was `ViewProps` declaring the two and `View` forwarding
   * them, which is what these assert reaches the DOM rather than merely
   * type-checking.
   */
  it('forwards aria-hidden to the DOM — the now-line gutter and every glyph page 4 flagged', () => {
    render(<View testID="v" aria-hidden />);

    expect(screen.getByTestId('v').getAttribute('aria-hidden')).toBe('true');
  });

  it('writes no aria-hidden attribute when the prop is absent', () => {
    render(<View testID="v" />);

    expect(screen.getByTestId('v').hasAttribute('aria-hidden')).toBe(false);
  });

  it('forwards aria-labelledby to the DOM — a tabpanel or section naming its own heading', () => {
    render(<View testID="v" aria-labelledby="panel-heading" />);

    expect(screen.getByTestId('v').getAttribute('aria-labelledby')).toBe('panel-heading');
  });
});

describe('View/Pressable text-size scaling', () => {
  /**
   * ⚠️ ADVERSARIAL REVIEW — `View`/`Pressable` carry `fontSize` too, not for
   * their own text (they draw none) but because CSS INHERITS it to any
   * descendant that names no size of its own — a button-shaped `Pressable`
   * that sizes itself so an icon glyph or an inline label inherits the
   * number, the real shape `MineFilterPanel.tsx`'s `.tasks-picker-btn`
   * trigger measures as. Left unconverted, that box would hand every such
   * descendant a fixed pixel size "text size" could never reach.
   */
  it('renders a numeric View fontSize as rem', () => {
    render(<View testID="v" style={{ fontSize: 12.8 }} />);

    expect(screen.getByTestId('v').style.fontSize).toBe('0.8rem');
  });

  it('renders a numeric Pressable fontSize as rem, including the function-style form', () => {
    render(<Pressable testID="p1" style={{ fontSize: 13.12 }} />);
    render(<Pressable testID="p2" style={() => ({ fontSize: 13.12 })} />);

    expect(screen.getByTestId('p1').style.fontSize).toBe('0.82rem');
    expect(screen.getByTestId('p2').style.fontSize).toBe('0.82rem');
  });
});

describe('Text/TextInput text-size scaling', () => {
  /**
   * The "text size" appearance setting is a root font-size percent
   * (`:root[data-text-size]`), which only scales a `rem`/`em` value — a bare
   * number react-native-web renders as `px` ignores it entirely. `remify()`
   * in `primitives.tsx` converts a NUMERIC `fontSize`/`lineHeight` to
   * `${n / 16}rem` before either primitive ever sees it; identical to the
   * plain pixel value at the product's own default (16px root).
   */
  it('renders a numeric Text fontSize/lineHeight as rem, not px', () => {
    render(
      <Text testID="t" style={{ fontSize: 16, lineHeight: 24 }}>
        hello
      </Text>
    );

    const el = screen.getByTestId('t');

    expect(el.style.fontSize).toBe('1rem');
    expect(el.style.lineHeight).toBe('1.5rem');
  });

  it('renders a numeric TextInput fontSize/lineHeight as rem too', () => {
    render(<TextInput testID="ti" style={{ fontSize: 13, lineHeight: 18 }} />);

    const el = screen.getByTestId('ti');

    expect(el.style.fontSize).toBe('0.8125rem');
    expect(el.style.lineHeight).toBe('1.125rem');
  });

  /**
   * ⚠️ A STRING ALREADY CARRYING A UNIT IS AN OPT-OUT, NOT A BUG — see
   * `Avatar.tsx`'s own comment: initials sized off a fixed disc diameter must
   * not grow past it just because the reader turned "Large" on.
   */
  it('leaves a string fontSize/lineHeight exactly as given', () => {
    render(
      <Text testID="t" style={{ fontSize: '0.6875rem', lineHeight: '14px' }}>
        fixed
      </Text>
    );

    const el = screen.getByTestId('t');

    expect(el.style.fontSize).toBe('0.6875rem');
    expect(el.style.lineHeight).toBe('14px');
  });

  it('touches no other style property', () => {
    render(<Text testID="t" style={{ fontSize: 16, color: 'red', fontWeight: '700' }}>x</Text>);

    const el = screen.getByTestId('t');

    expect(el.style.color).toBe('rgb(255, 0, 0)');
    expect(el.style.fontWeight).toBe('700');
  });
});

describe('Text', () => {
  /**
   * ⚠️ `overflow: clip`, NOT `hidden` — react-native-web's own choice for
   * `numberOfLines > 1` (its source cites a browser bug against `hidden` on a
   * `-webkit-box`). This asserts react-native-web's real multi-line clamp, not
   * the value the old hand-rolled primitive happened to always use.
   */
  it('clamps with numberOfLines, which is how React Native spells it', () => {
    render(
      <Text testID="t" numberOfLines={2}>
        long
      </Text>
    );

    const computed = getComputedStyle(screen.getByTestId('t'));

    expect(computed.getPropertyValue('-webkit-line-clamp')).toBe('2');
    expect(computed.display).toBe('-webkit-box');
  });

  /**
   * ⚠️ THIS IS THE INLINE-LINK SHIM (`ActivityRow`'s actor line): `onPress`
   * on `Text`, not `Pressable`, because a `Pressable` cannot sit inside a
   * `Text` at all. react-native-web's own `Text` answers a click for free
   * once `onPress` is given; the four cases below are what this package adds
   * on top of that — the keyboard half, and the role/tabIndex bookkeeping a
   * caller depends on.
   */
  describe('given onPress', () => {
    it('fires onPress on click', () => {
      const pressed = vi.fn();

      render(
        <Text testID="t" role="link" onPress={pressed}>
          Dev Admin
        </Text>
      );

      fireEvent.click(screen.getByTestId('t'));

      expect(pressed).toHaveBeenCalledTimes(1);
      expect(pressed).toHaveBeenCalledWith();
    });

    it('fires onPress on Enter', () => {
      const pressed = vi.fn();

      render(
        <Text testID="t" role="link" onPress={pressed}>
          Dev Admin
        </Text>
      );

      fireEvent.keyDown(screen.getByTestId('t'), { key: 'Enter' });

      expect(pressed).toHaveBeenCalledTimes(1);
    });

    it('fires onPress on Space, and prevents the page from scrolling', () => {
      const pressed = vi.fn();

      render(
        <Text testID="t" role="link" onPress={pressed}>
          Dev Admin
        </Text>
      );

      const event = fireEvent.keyDown(screen.getByTestId('t'), { key: ' ' });

      expect(pressed).toHaveBeenCalledTimes(1);
      // `fireEvent` returns `false` when a listener called `preventDefault`.
      expect(event).toBe(false);
    });

    it('does not fire for a plain keystroke', () => {
      const pressed = vi.fn();

      render(
        <Text testID="t" role="link" onPress={pressed}>
          Dev Admin
        </Text>
      );

      fireEvent.keyDown(screen.getByTestId('t'), { key: 'a' });

      expect(pressed).not.toHaveBeenCalled();
    });

    it('is keyboard-reachable (tabIndex 0) and keeps the role it was given', () => {
      render(
        <Text testID="t" role="link" onPress={vi.fn()}>
          Dev Admin
        </Text>
      );

      const el = screen.getByTestId('t');

      expect(el.tabIndex).toBe(0);
      expect(el.getAttribute('role')).toBe('link');
    });
  });

  it('carries no tabIndex at all when onPress is not given — a plain Text is not a control', () => {
    render(<Text testID="t">Dev Admin</Text>);

    // jsdom answers `-1` for `.tabIndex` on any element with no `tabindex`
    // attribute; the attribute itself is the fact this asserts.
    expect(screen.getByTestId('t').hasAttribute('tabindex')).toBe(false);
  });
});

/**
 * ⚠️ THE SHAPE THAT SHIPPED THE DEFECT, AND THE ONE NO TEST ABOVE COVERED.
 * Every case in `given onPress` renders the pressable `Text` on its own, so
 * all three gestures had nowhere to bubble TO and the keyboard half looked
 * settled. Inside a `Pressable` it was not: the click path is stopped by
 * react-native-web's own `Text.handleClick`, and this package's Enter/Space
 * shim was not stopping anything, so Enter on the flash toast's "Undo" ran
 * the action AND the box's own dismiss while a mouse click ran the action
 * alone. One component, two answers.
 *
 * The three gestures are asserted together on purpose: the defect was never
 * that any one of them was wrong, it was that they disagreed.
 *
 * ⚠️ KEYDOWN *AND* KEYUP, because that is what the ancestor actually listens
 * to. `PressResponder.onKeyDown` registers a `document` `keyup` listener and
 * it is THAT listener which calls the ancestor's `onPress`
 * (`modules/usePressEvents/PressResponder.js`) — a test that fired keydown
 * alone would pass against the broken build too.
 */
describe('a nested pressable Text inside a Pressable', () => {
  function draw(role?: string): { inner: ReturnType<typeof vi.fn>; outer: ReturnType<typeof vi.fn> } {
    const inner = vi.fn();
    const outer = vi.fn();

    render(
      <Pressable testID="box" role="presentation" onPress={outer}>
        <Text>
          Task completed.{' '}
          <Text testID="action" role={role} onPress={inner}>
            Undo
          </Text>
        </Text>
      </Pressable>
    );

    return { inner, outer };
  }

  function press(gesture: 'Enter' | ' ' | 'click'): void {
    const action = screen.getByTestId('action');

    if (gesture === 'click') {
      fireEvent.click(action);

      return;
    }

    fireEvent.keyDown(action, { key: gesture });
    fireEvent.keyUp(action, { key: gesture });
  }

  /**
   * ⚠️ BOTH SHAPES, BECAUSE ONLY ONE OF THEM EVER BROKE AND THE OTHER IS WHY
   * IT WAS MISSED. A nested `Text` given `role="button"` renders a real
   * `<button>` (react-native-web's `createElement` reads the role through
   * `propsToAccessibilityComponent`), and `PressResponder`'s own `keyupHandler`
   * skips an ancestor press when the key landed on a native interactive
   * element — so that spelling was already contained, by luck of the element
   * it happens to draw. A role-less nested `Text` is a `<span>`, and that one
   * ran both. Asserting the same contract for both is what keeps the fix
   * from being "the role saves us".
   */
  for (const [name, role] of [['a role-less span', undefined], ['a role="button"', 'button']] as const) {
    describe(name, () => {
      it('fires its own onPress and not the box s on Enter', () => {
        const { inner, outer } = draw(role);

        press('Enter');

        expect(inner).toHaveBeenCalledTimes(1);
        expect(outer).not.toHaveBeenCalled();
      });

      it('fires its own onPress and not the box s on Space', () => {
        const { inner, outer } = draw(role);

        press(' ');

        expect(inner).toHaveBeenCalledTimes(1);
        expect(outer).not.toHaveBeenCalled();
      });

      it('fires its own onPress and not the box s on click', () => {
        const { inner, outer } = draw(role);

        press('click');

        expect(inner).toHaveBeenCalledTimes(1);
        expect(outer).not.toHaveBeenCalled();
      });
    });
  }

  // The other half of the same contract: the box is still pressable
  // everywhere the action is not, which is what makes the two independent
  // rather than merely quiet.
  it('leaves the box s own press alone — a press on the message still fires it', () => {
    const { inner, outer } = draw();

    fireEvent.click(screen.getByTestId('box'));

    expect(outer).toHaveBeenCalledTimes(1);
    expect(inner).not.toHaveBeenCalled();
  });

  // ⚠️ SCOPED TO THE TWO KEYS THE SHIM ANSWERS. A `Pressable` reading arrow
  // keys through its own `onKeyDown` (the month grid, the inline pickers)
  // must still see them while something inside it holds the focus.
  it('still lets a key it does not answer reach the box s own onKeyDown', () => {
    const keys: string[] = [];

    render(
      <Pressable testID="box" onPress={vi.fn()} onKeyDown={(event) => keys.push(event.key)}>
        <Text>
          Task completed.{' '}
          <Text testID="action" onPress={vi.fn()}>
            Undo
          </Text>
        </Text>
      </Pressable>
    );

    const action = screen.getByTestId('action');

    fireEvent.keyDown(action, { key: 'ArrowDown' });
    fireEvent.keyDown(action, { key: 'Enter' });

    expect(keys).toEqual(['ArrowDown']);
  });
});

describe('Text aria', () => {
  /**
   * ⚠️ `aria-hidden` IS THE SAME ALLOWLIST ENTRY AS `View`'S ABOVE — a glyph
   * or separator dot drawn as `Text` needs the exact same hiding page 4
   * recorded a gap for on both primitives.
   */
  it('forwards aria-hidden to the DOM', () => {
    render(<Text testID="t" aria-hidden>·</Text>);

    expect(screen.getByTestId('t').getAttribute('aria-hidden')).toBe('true');
  });

  it('writes no aria-hidden attribute when the prop is absent', () => {
    render(<Text testID="t">·</Text>);

    expect(screen.getByTestId('t').hasAttribute('aria-hidden')).toBe(false);
  });

  /**
   * ⚠️ `aria-live` WAS VERIFIED AGAINST `forwardedProps/index.js` BEFORE
   * BEING TYPED, NOT ADDED ON THE CONTRACT'S SAY-SO: it is in that module's
   * `accessibilityProps` table (`'aria-live': true`), so this is the same
   * kind of allowlist entry as the other aria props on this file, not a
   * feature react-native-web lacks.
   */
  it('forwards aria-live to the DOM — a repainted heading a screen reader should announce', () => {
    render(
      <Text testID="t" aria-live="polite">
        September
      </Text>
    );

    expect(screen.getByTestId('t').getAttribute('aria-live')).toBe('polite');
  });

  it('writes no aria-live attribute when the prop is absent', () => {
    render(<Text testID="t">September</Text>);

    expect(screen.getByTestId('t').hasAttribute('aria-live')).toBe(false);
  });
});

describe('Pressable', () => {
  it('is a real button, so the keyboard and the screen reader work without help', () => {
    render(<Pressable testID="p" accessibilityLabel="Restore" />);

    const el = screen.getByTestId('p');

    expect(el.tagName).toBe('BUTTON');
    expect(el.getAttribute('type')).toBe('button');
    expect(el).toHaveProperty('ariaLabel', 'Restore');
  });

  /**
   * ⚠️ THE OTHER HALF OF THE TEST ABOVE, AND THE ONE THIS FILE WAS MISSING.
   * The default really is a real `<button>` — which is a trap for a caller
   * that wants a clickable SURFACE rather than a control: the flash toast was
   * written as a whole-box `Pressable` and came out a `<button>` wrapping a
   * focusable `<span>`, invalid HTML that hides the control inside it from
   * assistive tech. The escape is a role that is not in react-native-web's
   * `roleComponents` table, which falls through to `View`'s own `<div>`;
   * asserted here so this component's docblock is held by a test rather than
   * by a paragraph, the way the paragraph it replaced was not.
   */
  it('is a plain element, not a button, when the caller says so', () => {
    render(<Pressable testID="p" role="presentation" tabIndex={-1} onPress={vi.fn()} />);

    const el = screen.getByTestId('p');

    expect(el.tagName).toBe('DIV');
    expect(el.getAttribute('role')).toBe('presentation');
    expect(el.getAttribute('tabindex')).toBe('-1');
  });

  it('calls onPress with no arguments — the handler must not receive a DOM event', () => {
    const pressed = vi.fn();

    render(<Pressable testID="p" onPress={pressed} />);
    screen.getByTestId('p').click();

    expect(pressed).toHaveBeenCalledTimes(1);
    expect(pressed).toHaveBeenCalledWith();
  });

  it('does not fire when disabled', () => {
    const pressed = vi.fn();

    render(<Pressable testID="p" onPress={pressed} disabled />);
    screen.getByTestId('p').click();

    expect(pressed).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ THESE ASSERT THE ATTRIBUTE ON THE DOM, NOT THE PROP ON THE WAY IN.
   * `on-layout.test.tsx` mocks react-native-web wholesale and can only prove
   * that this package's own allow-list does not drop `dataSet`; what
   * `resources/css/piju-ui.css` actually depends on is the rendered
   * `data-piju-pressable` attribute, which only a real render can show. Found
   * missing on review: the keyboard focus ring for every control in the
   * product hung on a name nothing in the repository checked.
   */
  it('renders data-piju-pressable, which is what the focus-ring stylesheet keys on', () => {
    render(<Pressable testID="p" />);

    expect(screen.getByTestId('p').getAttribute('data-piju-pressable')).toBe('');
  });

  it('keeps a caller s own data-* hook beside it', () => {
    render(<Pressable testID="p" dataSet={{ quickAddOpen: '' }} />);

    const el = screen.getByTestId('p');

    expect(el.getAttribute('data-piju-pressable')).toBe('');
    expect(el.getAttribute('data-quick-add-open')).toBe('');
  });

  it('lets a caller override it deliberately', () => {
    render(<Pressable testID="p" dataSet={{ pijuPressable: 'off' }} />);

    expect(screen.getByTestId('p').getAttribute('data-piju-pressable')).toBe('off');
  });
});

/**
 * ⚠️ `onPressDown` — round 4b-ii, quick add's sigil menu. See
 * `PressableProps.onPressDown`'s own docblock: the press is taken at
 * `mousedown` and the default focus move is prevented by THIS package, so a
 * row can be taken without the field behind it losing the caret the accepted
 * option is written at.
 */
/**
 * ⚠️ `TextProps.href` — round 4b-ii, quick add's "Open it". See that prop's own
 * docblock: a link inside a running sentence has exactly one portable shape,
 * because `Pressable` may not sit inside a `Text` on a phone — and unlike
 * `PressableProps.href`, this one's `onPress` TAKES the plain press instead of
 * letting the anchor navigate as well.
 */
describe('Text href', () => {
  it('renders a real anchor, which is what restores ⌘-click and "copy link address"', () => {
    render(<Text testID="t" href="/items/12/open">Open it</Text>);

    const link = screen.getByTestId('t');

    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toBe('/items/12/open');
  });

  it('gives a plain press to onPress and prevents the anchor from navigating too', () => {
    const press = vi.fn();

    render(<Text testID="t" href="/items/12/open" onPress={press}>Open it</Text>);

    const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });

    screen.getByTestId('t').dispatchEvent(event);

    expect(press).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('leaves a ⌘-click, a shift-click and a middle click entirely alone', () => {
    const press = vi.fn();

    render(<Text testID="t" href="/items/12/open" onPress={press}>Open it</Text>);

    const link = screen.getByTestId('t');

    [{ metaKey: true }, { shiftKey: true }, { ctrlKey: true }, { button: 1 }].forEach((how) => {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...how });

      link.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(false);
    });

    expect(press).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ ONE KEYSTROKE, ONE PRESS. The Enter/Space shim above exists because a
   * `<span>` does not answer either key; an `<a href>` answers Enter by
   * synthesising a click, which reaches the same handler — so with the shim
   * still on, Enter opened the task twice.
   */
  it('answers Enter exactly once — the anchor and the shim must not both fire', () => {
    const press = vi.fn();

    render(<Text testID="t" href="/items/12/open" onPress={press}>Open it</Text>);

    const link = screen.getByTestId('t');

    fireEvent.keyDown(link, { key: 'Enter' });
    // The browser's own activation, which jsdom does not synthesise for us.
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));

    expect(press).toHaveBeenCalledTimes(1);
  });

  it('leaves an ordinary pressable Text — no href — answering every press', () => {
    const press = vi.fn();

    render(<Text testID="t" onPress={press}>Undo</Text>);

    const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, metaKey: true });

    screen.getByTestId('t').dispatchEvent(event);

    expect(press).toHaveBeenCalledTimes(1);
  });
});

describe('Pressable long press', () => {
  it('opens the hold action once after its delay without also activating the row', () => {
    vi.useFakeTimers();
    try {
      const held = vi.fn(), open = vi.fn();
      render(<Pressable testID="held-board" onPress={open} onLongPress={held} delayLongPress={600} />);
      const row = screen.getByTestId('held-board');
      fireEvent.mouseDown(row, { button: 0 });
      act(() => vi.advanceTimersByTime(599));
      expect(held).not.toHaveBeenCalled();
      // RNW adds its default 50ms press-in delay to the configured hold.
      act(() => vi.advanceTimersByTime(51));
      expect(held).toHaveBeenCalledExactlyOnceWith();
      fireEvent.mouseUp(row, { button: 0 });
      fireEvent.click(row);
      expect(open).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Pressable onPressDown', () => {
  it('fires at mousedown, before any click', () => {
    const down = vi.fn();
    const press = vi.fn();

    render(<Pressable testID="p" onPressDown={down} onPress={press} />);

    fireEvent.mouseDown(screen.getByTestId('p'));

    expect(down).toHaveBeenCalledTimes(1);
    expect(press).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ THE LOAD-BEARING HALF. Without the `preventDefault()` the prop would
   * only be `onPress` firing earlier, which is not what any caller wants it
   * for — the focus move is the thing being stopped.
   */
  it('prevents the mousedown default, which is what keeps focus where it was', () => {
    render(<Pressable testID="p" onPressDown={vi.fn()} />);

    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true });

    screen.getByTestId('p').dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
  });

  it('leaves a mousedown alone when no caller asked for one', () => {
    render(<Pressable testID="p" onPress={vi.fn()} />);

    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true });

    screen.getByTestId('p').dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
  });
});

describe('Pressable href', () => {
  /**
   * ⚠️ THIS IS THE ALLOWLIST ENTRY, NOT A NEW FEATURE. react-native-web's own
   * `View` already renders an `<a>` for `href` and forwards `hrefAttrs` — see
   * `exports/View/index.js`. What was missing was `packages/ui`'s own
   * `PressableProps` declaring and forwarding the two, which is what these
   * assert reaches the DOM rather than merely type-checking (the brief's own
   * "closed prop allowlist" warning: a prop declared on `ViewProps` and not
   * destructured type-checks and is then silently dropped).
   */
  it('renders a real <a href>, restoring what an onPress-only control lost', () => {
    render(
      <Pressable testID="p" href="/search?q=ledger">
        Ledger
      </Pressable>
    );

    const el = screen.getByTestId('p');

    expect(el.tagName).toBe('A');
    expect(el.getAttribute('href')).toBe('/search?q=ledger');
  });

  it('defaults role to link when href is set', () => {
    render(<Pressable testID="p" href="/search?q=ledger" />);

    expect(screen.getByTestId('p').getAttribute('role')).toBe('link');
  });

  it('keeps role at button with no href, unchanged from before this prop existed', () => {
    render(<Pressable testID="p" />);

    expect(screen.getByTestId('p').getAttribute('role')).toBe('button');
  });

  it('lets an explicit role win over the href-implied default', () => {
    render(<Pressable testID="p" href="/search?kind=task" role="button" />);

    expect(screen.getByTestId('p').getAttribute('role')).toBe('button');
  });

  it('reaches the DOM with hrefAttrs.download, for a byte stream a Link/visit could not fake', () => {
    render(<Pressable testID="p" href="/attachments/9" hrefAttrs={{ download: true }} />);

    const el = screen.getByTestId('p');

    expect(el.getAttribute('href')).toBe('/attachments/9');
    expect(el.hasAttribute('download')).toBe(true);
  });

  it('reaches the DOM with hrefAttrs.rel and hrefAttrs.target', () => {
    render(<Pressable testID="p" href="https://example.test" hrefAttrs={{ rel: 'noopener', target: 'blank' }} />);

    const el = screen.getByTestId('p');

    expect(el.getAttribute('rel')).toBe('noopener');
    // react-native-web prefixes a bare target with `_` unless it already has one.
    expect(el.getAttribute('target')).toBe('_blank');
  });

  it('still fires onPress on a plain click, same as before href existed', () => {
    const pressed = vi.fn();

    render(<Pressable testID="p" href="/search?q=ledger" onPress={pressed} />);
    screen.getByTestId('p').click();

    expect(pressed).toHaveBeenCalledTimes(1);
  });

  /**
   * ⚠️ `TierAStaysPortableTest` COVERAGE, EXECUTABLE: nothing about `href` or
   * `hrefAttrs` mentions `document`, `window` or a literal DOM element type —
   * both are plain data forwarded by the primitive, exactly like every other
   * prop on this component. A Tier A caller passing `href` stays portable; a
   * caller that needs to *suppress* the anchor's own navigation reaches past
   * this package for the DOM node via `ref` — see `PressableProps.href`'s own
   * docblock — which is a Tier B concern, not this component's.
   */
});

describe('ScrollView', () => {
  it('scrolls on one axis only, chosen by `horizontal`', () => {
    const { rerender } = render(<ScrollView testID="s" />);

    expect(getComputedStyle(screen.getByTestId('s')).overflowY).toBe('auto');
    expect(getComputedStyle(screen.getByTestId('s')).overflowX).toBe('hidden');

    rerender(<ScrollView testID="s" horizontal />);

    expect(getComputedStyle(screen.getByTestId('s')).overflowX).toBe('auto');
    expect(getComputedStyle(screen.getByTestId('s')).overflowY).toBe('hidden');
  });

  /**
   * ⚠️ NOT ONE OF PAGE 8'S SEVEN — `aria-hidden`/`aria-labelledby` are typed
   * on the shared `ViewProps` (page 8 needs them on `View` and `Text`), and
   * this file forwards every `ViewProps` member identically on all four
   * primitives built on it, exactly as `dataSet`/`onLayout` already are —
   * the alternative would leave the closed-allowlist trap this file's own
   * docblocks warn about wide open for whichever caller reaches for either
   * prop on a `ScrollView` first.
   */
  it('forwards aria-hidden and aria-labelledby, for the same reason View and Text do', () => {
    render(<ScrollView testID="s" aria-hidden aria-labelledby="panel-heading" />);

    const el = screen.getByTestId('s');

    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(el.getAttribute('aria-labelledby')).toBe('panel-heading');
  });
});

describe('TextInput', () => {
  it('starts from defaultValue and reads keystrokes through onChangeText', () => {
    const changed = vi.fn();

    render(<TextInput testID="q" defaultValue="marketing" onChangeText={changed} />);

    const field = screen.getByTestId('q') as HTMLInputElement;

    expect(field.value).toBe('marketing');

    fireEvent.change(field, { target: { value: 'marketing site' } });

    expect(changed).toHaveBeenCalledWith('marketing site');
  });

  it('calls onSubmitEditing with no arguments on Enter', () => {
    const submitted = vi.fn();

    render(<TextInput testID="q" onSubmitEditing={submitted} />);
    fireEvent.keyDown(screen.getByTestId('q'), { key: 'Enter' });

    expect(submitted).toHaveBeenCalledTimes(1);
    expect(submitted).toHaveBeenCalledWith();
  });

  it('does not call onSubmitEditing for a plain keystroke', () => {
    const submitted = vi.fn();

    render(<TextInput testID="q" onSubmitEditing={submitted} />);
    fireEvent.keyDown(screen.getByTestId('q'), { key: 'a' });

    expect(submitted).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ A `<textarea>`, NOT AN `<input>` — react-native-web's own choice for
   * `multiline`, and the reason this package had to widen `TextInputProps`
   * rather than a caller reaching around it with a raw style. Asserted on the
   * tag rather than on any behaviour, because the tag IS what `multiline`
   * bought: an `<input>` cannot wrap a second line no matter what CSS says.
   */
  it('renders a textarea when multiline is set', () => {
    render(<TextInput testID="q" multiline numberOfLines={4} />);

    expect(screen.getByTestId('q').tagName).toBe('TEXTAREA');
  });

  it('renders a plain input when multiline is not set', () => {
    render(<TextInput testID="q" />);

    expect(screen.getByTestId('q').tagName).toBe('INPUT');
  });

  it('renders type="password" when secureTextEntry is set', () => {
    render(<TextInput testID="q" secureTextEntry />);

    expect(screen.getByTestId('q').getAttribute('type')).toBe('password');
  });

  /**
   * ⚠️ `type`/`min`/`max` — THE ONE CASE ON THIS COMPONENT WHERE THE PROP IS
   * NOT HANDED STRAIGHT TO `RNTextInput`. See `TextInputProps.type`'s own
   * docblock: `TextInput/index.js:382` unconditionally overwrites whatever
   * `type` a caller passes with a value IT derives from `inputMode`/
   * `keyboardType`/`secureTextEntry`, and `min`/`max` are dropped by
   * `pickProps` before either ever reaches the element. This component's own
   * effect bypasses both, the same way it already does for `onPaste` — and
   * this is the ONE place that bypass is pinned; `BlockRepeatDialog.test.tsx`
   * exercises it too, but only as a CONSUMER, through one dialog's own two
   * fields. A refactor of this file that breaks the contract would still show
   * a green `test:ui` if the guard lived only over there.
   */
  describe('type/min/max', () => {
    it('renders type="date" — the value react-native-web would otherwise overwrite at TextInput/index.js:382', () => {
      render(<TextInput testID="q" type="date" />);

      expect(screen.getByTestId('q').getAttribute('type')).toBe('date');
    });

    it('renders type="number" together with min and max — neither of which pickProps forwards at all', () => {
      render(<TextInput testID="q" type="number" min={1} max={365} />);

      const field = screen.getByTestId('q');

      expect(field.getAttribute('type')).toBe('number');
      expect(field.getAttribute('min')).toBe('1');
      expect(field.getAttribute('max')).toBe('365');
    });

    /**
     * ⚠️ THE SECOND RENDER IS THE WHOLE DEFECT, AND EVERY TEST ABOVE THIS ONE
     * RENDERS ONCE. React does not diff `type` on an `<input>` — it has to be
     * applied atomically with `value`/`checked`, so the diff collects it into
     * a local and hands it to `updateInput()`
     * (`react-dom/cjs/react-dom-client.development.js:1644`), which ends the
     * mutation phase of EVERY update with, verbatim,
     * `null != type && … ? (element.type = type) : element.removeAttribute("type")`.
     * `RNTextInput` never gives React a `type` of its own unless `inputMode`/
     * `keyboardType`/`secureTextEntry` asked for one, so for the callers of
     * THIS prop that branch is the `removeAttribute` one, on every update.
     * Only `initInput()` — the MOUNT path, on the next line of the same file —
     * spares the attribute, which is why one render looked right.
     *
     * A first draft of the effect above was keyed
     * `[type, min, max, secureTextEntry, inputMode]`, so it fired once and
     * never again: a correct date field turned into a plain text box the
     * moment anything re-rendered it. Found in a browser, not here — a
     * block-repeat "Until" date in the past is refused by the server, the
     * dialog re-renders to draw the message, and the field the reader now has
     * to correct is the one that has lost its calendar picker.
     *
     * ⚠️ THE SAME NODE IS ASSERTED DELIBERATELY. This is React rewriting an
     * attribute in place; a test that let the node be replaced would be
     * pinning a remount instead, which is not what happens and would pass for
     * the wrong reason.
     *
     * ⚠️ AND THE ATTRIBUTE IS A PROXY FOR THE PICKER, WHICH jsdom DOES NOT
     * HAVE. jsdom renders no date control, so nothing here can assert a
     * calendar; it asserts the attribute the browser builds one from, and
     * `getAttribute` is read rather than the `type` IDL property precisely
     * because that property normalises an unknown value to `'text'` and would
     * report a plausible answer for a wrong DOM.
     */
    it('still renders type="date" after a re-render that changed only an unrelated prop', () => {
      const { rerender } = render(<TextInput testID="q" type="date" accessibilityLabel="Until" />);

      const field = screen.getByTestId('q');

      expect(field.getAttribute('type')).toBe('date');

      rerender(<TextInput testID="q" type="date" accessibilityLabel="Until, later than today" />);

      expect(screen.getByTestId('q')).toBe(field);
      expect(field.getAttribute('type')).toBe('date');
    });

    it('still renders type="date" after a re-render that changed nothing at all', () => {
      const { rerender } = render(<TextInput testID="q" type="date" />);

      const field = screen.getByTestId('q');

      expect(field.getAttribute('type')).toBe('date');

      rerender(<TextInput testID="q" type="date" />);

      expect(field.getAttribute('type')).toBe('date');
    });

    it('still renders type="number" with its min and max after a re-render', () => {
      const { rerender } = render(
        <TextInput testID="q" type="number" min={1} max={365} accessibilityLabel="Every" />
      );

      const field = screen.getByTestId('q');

      rerender(<TextInput testID="q" type="number" min={1} max={365} accessibilityLabel="Every N days" />);

      expect(field.getAttribute('type')).toBe('number');
      expect(field.getAttribute('min')).toBe('1');
      expect(field.getAttribute('max')).toBe('365');
    });

    /**
     * ⚠️ THE REGRESSION THIS FILE'S OWN SUITE ALREADY CAUGHT ONCE, PINNED SO
     * IT STAYS CAUGHT. A first draft of the effect above called
     * `removeAttribute('type')` unconditionally whenever ITS OWN prop was
     * undefined — which erased `secureTextEntry`'s own `type="password"`,
     * derived entirely inside `RNTextInput` with no help from this prop.
     * Found by this exact test, in this exact file, before the widened props
     * ever reached `BlockRepeatDialog.tsx`.
     */
    it('still renders type="password" for secureTextEntry when the type prop is never passed', () => {
      render(<TextInput testID="q" secureTextEntry />);

      expect(screen.getByTestId('q').getAttribute('type')).toBe('password');
    });

    it('removes only what it itself set, when nothing else was ever asking for a type', () => {
      const { rerender } = render(<TextInput testID="q" type="date" />);

      expect(screen.getByTestId('q').getAttribute('type')).toBe('date');

      rerender(<TextInput testID="q" />);

      expect(screen.getByTestId('q').hasAttribute('type')).toBe(false);
    });

    /**
     * ⚠️ THE OTHER HALF OF THE SAME FIX. Going from `type="date"` back to no
     * `type` must not strip a `type` `RNTextInput` is deriving on its own —
     * `secureTextEntry` here, still `true` on both renders. `updateInput()`
     * re-applies that derived `'password'` in the mutation phase of the same
     * commit, which is BEFORE this component's effect runs, so a bare
     * `removeAttribute` here does not "restore" anything: it deletes the
     * `password` React had just put back and leaves the field attribute-free,
     * silently `text`. That is a password drawn in plain sight, which is why
     * the fallback is computed rather than assumed.
     */
    it('leaves a type RNTextInput derived on its own alone when this prop goes back to undefined', () => {
      const { rerender } = render(<TextInput testID="q" type="date" secureTextEntry />);

      expect(screen.getByTestId('q').getAttribute('type')).toBe('date');

      rerender(<TextInput testID="q" secureTextEntry />);

      expect(screen.getByTestId('q').getAttribute('type')).toBe('password');
    });

    /**
     * ⚠️ AND ON EVERY RENDER AFTER THAT ONE, NOT JUST THE RENDER THAT MOVED.
     * The effect above now runs after every commit, so the branch that hands
     * the attribute back is reached on renders where nothing about this
     * component changed at all — the case that used to be skipped entirely.
     */
    it('still renders type="password" for secureTextEntry after an unrelated re-render', () => {
      const { rerender } = render(<TextInput testID="q" secureTextEntry accessibilityLabel="Passphrase" />);

      const field = screen.getByTestId('q');

      expect(field.getAttribute('type')).toBe('password');

      rerender(<TextInput testID="q" secureTextEntry accessibilityLabel="Passphrase, again" />);

      expect(field.getAttribute('type')).toBe('password');
    });

    it('removes min and max once they go undefined', () => {
      const { rerender } = render(<TextInput testID="q" type="number" min={1} max={365} />);

      const field = screen.getByTestId('q');

      expect(field.hasAttribute('min')).toBe(true);
      expect(field.hasAttribute('max')).toBe(true);

      rerender(<TextInput testID="q" type="number" />);

      expect(field.hasAttribute('min')).toBe(false);
      expect(field.hasAttribute('max')).toBe(false);
    });
  });

  it('passes inputMode through to the DOM', () => {
    render(<TextInput testID="q" inputMode="numeric" />);

    expect(screen.getByTestId('q').getAttribute('inputmode')).toBe('numeric');
  });

  it('passes autoComplete through to the DOM', () => {
    render(<TextInput testID="q" autoComplete="current-password" />);

    expect(screen.getByTestId('q').getAttribute('autocomplete')).toBe('current-password');
  });

  /**
   * ⚠️ THE ATTRIBUTE, NOT MERELY THE PROP. A closed allowlist that forgets to
   * forward a name type-checks perfectly and reaches the document as nothing
   * at all — which for this one means a phone quietly capitalising the first
   * letter of a username that is matched exactly.
   */
  it('passes autoCapitalize through to the DOM', () => {
    render(<TextInput testID="q" autoCapitalize="none" />);

    expect(screen.getByTestId('q').getAttribute('autocapitalize')).toBe('none');
  });

  /**
   * ⚠️ THE ASSERTION IS ON THE COMPUTED STYLE, NOT ON A CLASS NAME.
   * react-native-web compiles styles to atomic classes whose names are an
   * implementation detail, but `field-sizing` is an unrecognised property that
   * `createReactDOMStyle` passes through its default branch untouched — which
   * is the whole claim `sizesToContent` makes and the only part of it a jsdom
   * test can check. jsdom does not implement the property's BEHAVIOUR (the
   * field's measured width is unaffected there), so a width assertion would
   * pass whether or not the prop worked; the browser measurement in the page-4
   * checkpoint is what covers that.
   */
  it('sizes the field to its content only when asked, and says so in CSS', () => {
    const { rerender } = render(<TextInput testID="q" sizesToContent defaultValue="Demo space" />);

    expect(getComputedStyle(screen.getByTestId('q')).getPropertyValue('field-sizing')).toBe('content');

    rerender(<TextInput testID="q" defaultValue="Demo space" />);

    // `fixed`, not the empty string: `field-sizing`'s own initial value, which
    // is what a field WITHOUT this prop is left sitting on — an `<input>`'s
    // default 20-character box. The pair of assertions is therefore a real
    // before/after, not a presence check against nothing.
    expect(getComputedStyle(screen.getByTestId('q')).getPropertyValue('field-sizing')).toBe('fixed');
  });

  /**
   * ⚠️ `widthFollowsText` — FIX ROUND, `TextInputProps`'s own docblock on the
   * regression this exists for: a bounded field (`width`+`minWidth`, both
   * numbers) that stayed a fixed pixel size through "text size: larger" and
   * clipped, or dropped `width` entirely and drew wide at every size. This
   * runs `width`/`minWidth`/`maxWidth` through the same `n / 16` → `rem`
   * conversion `remify()` already gives `fontSize`/`lineHeight` — checked the
   * same way that test does, on the computed style rather than a class name.
   */
  it('converts a numeric width/minWidth/maxWidth to rem only when widthFollowsText is set', () => {
    const { rerender } = render(
      <TextInput testID="q" widthFollowsText style={{ width: 64, minWidth: 64, maxWidth: 128 }} />
    );

    // `.style.*`, NOT `getComputedStyle` — jsdom RESOLVES a computed `rem`
    // back to its pixel equivalent against the (16px, default) root
    // font-size, which would read `4rem` and `64px` as the same thing; the
    // element's own inline `style` is the literal string this file writes,
    // the same discipline this file's own `fontSize`/`lineHeight` rem
    // assertions already keep (see this file's own `remify()` cases, above).
    const el = screen.getByTestId('q');

    expect(el.style.width).toBe('4rem');
    expect(el.style.minWidth).toBe('4rem');
    expect(el.style.maxWidth).toBe('8rem');

    rerender(<TextInput testID="q" style={{ width: 64, minWidth: 64, maxWidth: 128 }} />);

    // Untouched without the prop — plain pixels, exactly what every existing
    // caller of a numeric `width` already gets.
    expect(el.style.width).toBe('64px');
    expect(el.style.minWidth).toBe('64px');
    expect(el.style.maxWidth).toBe('128px');
  });

  it('leaves a string width alone even with widthFollowsText — only a bare number is a pixel count to convert', () => {
    render(<TextInput testID="q" widthFollowsText style={{ width: '100%' }} />);

    expect(screen.getByTestId('q').style.width).toBe('100%');
  });

  /**
   * ⚠️ `readOnly`, NOT THE DOM `disabled` ATTRIBUTE — and that is the whole
   * point of `editable` over reaching for `disabled` here. `Pressable`'s own
   * `disabled` prop drops a `role="button"` control out of the tab order;
   * `TextInput` has no such prop at all, and `editable={false}` is what work
   * surfaces page 14 added instead, so a read-only AI-instructions or
   * reminders field stays focusable and copyable rather than vanishing from
   * keyboard reach the way `Pressable disabled` would.
   */
  it('renders readOnly, not disabled, when editable is false', () => {
    render(<TextInput testID="q" editable={false} defaultValue="Locked" />);

    const field = screen.getByTestId('q') as HTMLInputElement;

    expect(field.readOnly).toBe(true);
    expect(field.disabled).toBe(false);
    expect(field.value).toBe('Locked');
  });

  it('stays out of readOnly when editable is left unset or true', () => {
    const { rerender } = render(<TextInput testID="q" />);

    expect((screen.getByTestId('q') as HTMLInputElement).readOnly).toBe(false);

    rerender(<TextInput testID="q" editable />);

    expect((screen.getByTestId('q') as HTMLInputElement).readOnly).toBe(false);
  });

  it('stays in the tab order and keeps its typed value while read-only', () => {
    render(<TextInput testID="q" editable={false} defaultValue="Locked" />);

    const field = screen.getByTestId('q') as HTMLInputElement;

    expect(field.tabIndex).toBe(0);
    expect(field.value).toBe('Locked');
  });

  /**
   * ⚠️ react-native-web DEFERS THE CALL ONE TICK (`setTimeout(…, 0)`, its own
   * "Safari requires selection to occur in a setTimeout" comment) — this is
   * why the assertion is `waitFor`, not a synchronous check straight after
   * `fireEvent.focus`. Spied on `HTMLInputElement.prototype.select` rather
   * than read on `selectionStart`/`selectionEnd`, because jsdom's own
   * `.select()` is what work surfaces page 14's parity fix is asking
   * react-native-web to call — the same behaviour
   * `people.blade.php:192`'s `onfocus="this.select()"` names.
   */
  it('selects the whole value on focus when selectTextOnFocus is set', async () => {
    render(<TextInput testID="q" selectTextOnFocus defaultValue="https://piju.app/invitations/abc123" />);

    const field = screen.getByTestId('q') as HTMLInputElement;
    const select = vi.spyOn(field, 'select');

    // ⚠️ `field.focus()`, NOT `fireEvent.focus(field)` — react-native-web's own
    // handler reads `document.activeElement === hostNode` before selecting
    // (Safari's deferred-selection guard), and a synthetic `focus` event
    // dispatched by `fireEvent` never moves jsdom's `document.activeElement`.
    // A real `.focus()` call does, and it is what a keyboard-only reader's
    // Tab press does too.
    field.focus();

    await waitFor(() => expect(select).toHaveBeenCalledTimes(1));
  });

  it('does not select on focus when selectTextOnFocus is left unset', async () => {
    render(<TextInput testID="q" defaultValue="https://piju.app/invitations/abc123" />);

    const field = screen.getByTestId('q') as HTMLInputElement;
    const select = vi.spyOn(field, 'select');

    field.focus();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(select).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ FIXER ROUND (work surfaces page 10, batch F2) — `onPaste` is a
   * web-only addition react-native-web's own `pickProps()` would otherwise
   * drop silently (see `TextInputProps.onPaste`'s own docblock): this
   * package attaches the native `paste` listener itself on the host node,
   * so the assertion is that a real `ClipboardEvent` reaches the callback
   * with a working `clipboardData`, not merely that SOMETHING fired.
   */
  it('calls onPaste with the real ClipboardEvent on a paste', () => {
    const pasted = vi.fn();

    render(<TextInput testID="q" onPaste={pasted} />);

    const field = screen.getByTestId('q') as HTMLInputElement;
    const clipboardData = { getData: () => 'https://example.com' };

    fireEvent.paste(field, { clipboardData });

    expect(pasted).toHaveBeenCalledTimes(1);

    const event = pasted.mock.calls[0][0] as ClipboardEvent;

    expect(event.clipboardData?.getData('text/plain')).toBe('https://example.com');
  });

  it('does nothing on a paste when onPaste is left unset', () => {
    // The whole point is that a caller which never asked for this gets
    // exactly today's behaviour — no listener, no error, nothing to observe.
    expect(() => {
      render(<TextInput testID="q" />);
      fireEvent.paste(screen.getByTestId('q'), { clipboardData: { getData: () => 'x' } });
    }).not.toThrow();
  });

  /**
   * ⚠️ `onPressCaret` — round 4b-ii, quick add's "un-match this token"
   * gesture. See `TextInputProps.onPressCaret`'s own docblock: the offset,
   * never the event, and a drag that selected a range is not a press.
   *
   * ⚠️ jsdom HAS NO REAL SELECTION MODEL, so what these three pin is the
   * wiring and the collapsed-selection gate, not the browser's own caret
   * placement — that half is proved in a real browser against the box this
   * prop was added for.
   */
  describe('onPressCaret (round 4b-ii, quick add)', () => {
    it('reports the caret a collapsed press left behind', () => {
      const pressed = vi.fn();

      render(<TextInput testID="q" defaultValue="Books tomorrow" onPressCaret={pressed} />);

      const field = screen.getByTestId('q') as HTMLInputElement;

      field.setSelectionRange(9, 9);
      fireEvent.click(field);

      expect(pressed).toHaveBeenCalledTimes(1);
      expect(pressed).toHaveBeenCalledWith(9);
    });

    it('stays silent for a press that ended a drag across a range', () => {
      const pressed = vi.fn();

      render(<TextInput testID="q" defaultValue="Books tomorrow" onPressCaret={pressed} />);

      const field = screen.getByTestId('q') as HTMLInputElement;

      field.setSelectionRange(6, 14);
      fireEvent.click(field);

      expect(pressed).not.toHaveBeenCalled();
    });

    it('does nothing at all when onPressCaret is left unset', () => {
      expect(() => {
        render(<TextInput testID="q" />);
        fireEvent.click(screen.getByTestId('q'));
      }).not.toThrow();
    });
  });

  describe('onKeyDown (stage 3 board rename, second fix round)', () => {
    /**
     * ⚠️ THE LOAD-BEARING TEST IN THIS BLOCK. `TextInputProps.onKeyDown`'s
     * own docblock explains why a bare pass-through to `RNTextInput`'s
     * `onKeyDown` would type-check and never fire — this proves the actual
     * wiring (through `onKeyPress`) delivers the real event instead, the
     * same shape `describe('Pressable onKeyDown')` above proves for that
     * component.
     */
    it('forwards onKeyDown to the caller with the real keyboard event', () => {
      const onKeyDown = vi.fn();

      render(<TextInput testID="q" onKeyDown={onKeyDown} />);
      fireEvent.keyDown(screen.getByTestId('q'), { key: 'Escape' });

      expect(onKeyDown).toHaveBeenCalledTimes(1);
      expect(onKeyDown.mock.calls[0][0]).toMatchObject({ key: 'Escape' });
    });

    it('fires for every key, not only Escape — a plain keystroke reaches it too', () => {
      const onKeyDown = vi.fn();

      render(<TextInput testID="q" onKeyDown={onKeyDown} />);
      fireEvent.keyDown(screen.getByTestId('q'), { key: 'a' });

      expect(onKeyDown).toHaveBeenCalledTimes(1);
      expect(onKeyDown.mock.calls[0][0]).toMatchObject({ key: 'a' });
    });

    /**
     * ⚠️ `event.currentTarget` IS THE REAL `<input>` NODE, WRITABLE — this is
     * what `MineBoardColumn.tsx`'s own Escape handler leans on: an
     * uncontrolled field has no `value` prop to change through a re-render,
     * so reverting what the box SHOWS, synchronously, means writing the DOM
     * node's own `.value` from inside this callback, the same imperative
     * move `board-rename.js:176`'s own `input.value = input.defaultValue`
     * makes.
     */
    it('hands back the real input node as currentTarget, and a write to its value is visible immediately', () => {
      let seenValue: string | null = null;

      render(
        <TextInput
          testID="q"
          defaultValue="Doing"
          onKeyDown={(event) => {
            const input = event.currentTarget as HTMLInputElement;

            input.value = 'reverted';
            seenValue = input.value;
          }}
        />
      );

      fireEvent.keyDown(screen.getByTestId('q'), { key: 'Escape' });

      expect(seenValue).toBe('reverted');
      expect((screen.getByTestId('q') as HTMLInputElement).value).toBe('reverted');
    });

    /**
     * ⚠️ COEXISTS WITH `onSubmitEditing`'S OWN ENTER HANDLING — `Pressable`'s
     * identical test above proves the same thing for its own built-in
     * press-on-Enter; `handleKeyDown` calls a caller's `onKeyPress` BEFORE
     * its own Enter branch (`exports/TextInput/index.js`, read to confirm
     * the order), so neither addition should be able to swallow the other.
     */
    it('does not stop onSubmitEditing from also firing on Enter', () => {
      const onKeyDown = vi.fn();
      const submitted = vi.fn();

      render(<TextInput testID="q" onKeyDown={onKeyDown} onSubmitEditing={submitted} />);
      fireEvent.keyDown(screen.getByTestId('q'), { key: 'Enter' });

      expect(onKeyDown).toHaveBeenCalledTimes(1);
      expect(onKeyDown.mock.calls[0][0]).toMatchObject({ key: 'Enter' });
      expect(submitted).toHaveBeenCalledTimes(1);
    });

    it('does nothing extra when onKeyDown is left unset — every existing caller sees no change', () => {
      const submitted = vi.fn();

      expect(() => {
        render(<TextInput testID="q" onSubmitEditing={submitted} />);
        fireEvent.keyDown(screen.getByTestId('q'), { key: 'a' });
        fireEvent.keyDown(screen.getByTestId('q'), { key: 'Enter' });
      }).not.toThrow();

      expect(submitted).toHaveBeenCalledTimes(1);
    });
  });

  /**
   * ⚠️ WHAT THESE PIN IS THAT THE ATTRIBUTE LANDS — which is the whole
   * question. `TextInputProps.role`'s own docblock records that these four
   * names sit in react-native-web's `accessibilityProps` table and that
   * `TextInput`'s `supportedProps` block never writes them again; this file's
   * neighbouring `onKeyDown` and `type` blocks exist because for those two
   * that claim was FALSE, and a prop that type-checks and is silently dropped
   * is the failure mode this component has had twice. Reading the rendered
   * element back is the only thing that tells the two cases apart.
   */
  describe('combobox semantics (round 4b-ii, quick add)', () => {
    it('lands role, aria-expanded, aria-controls and aria-autocomplete on the real field', () => {
      render(
        <TextInput
          testID="q"
          role="combobox"
          aria-expanded
          aria-controls="qa-menu-root"
          aria-autocomplete="list"
        />
      );

      const field = screen.getByTestId('q');

      expect(field.tagName).toBe('INPUT');
      expect(field.getAttribute('role')).toBe('combobox');
      expect(field.getAttribute('aria-expanded')).toBe('true');
      expect(field.getAttribute('aria-controls')).toBe('qa-menu-root');
      expect(field.getAttribute('aria-autocomplete')).toBe('list');
    });

    it('says expanded=false rather than dropping the attribute — a closed combobox still has a menu', () => {
      render(<TextInput testID="q" role="combobox" aria-expanded={false} />);

      expect(screen.getByTestId('q').getAttribute('aria-expanded')).toBe('false');
    });

    it('writes none of the four when none is given — every existing caller is untouched', () => {
      render(<TextInput testID="q" defaultValue="plain" />);

      const field = screen.getByTestId('q');

      expect(field.hasAttribute('role')).toBe(false);
      expect(field.hasAttribute('aria-expanded')).toBe(false);
      expect(field.hasAttribute('aria-controls')).toBe(false);
      expect(field.hasAttribute('aria-autocomplete')).toBe(false);
    });

    it('leaves the field editable and in the tab order with a role on it', () => {
      render(<TextInput testID="q" role="combobox" defaultValue="" />);

      const field = screen.getByTestId('q') as HTMLInputElement;

      expect(field.hasAttribute('disabled')).toBe(false);
      expect(field.readOnly).toBe(false);

      fireEvent.change(field, { target: { value: 'typed' } });

      expect(field.value).toBe('typed');
    });
  });

  /**
   * ⚠️ jsdom NEVER SCROLLS ANYTHING — `scrollLeft` is a plain settable number
   * there and no layout produces one. So what these pin is the WIRING and the
   * shape of what comes out: that the handler is reached at all (the question
   * `onKeyDown` above answers the other way for its own prop), and that it is
   * handed two numbers rather than an event. That a real Chrome moves
   * `scrollLeft` at all, and by how much, is proved against the box this prop
   * was added for, in a browser.
   */
  describe('onScroll (round 4b-ii, quick add s mirror)', () => {
    it('reports the field s own offsets as two plain numbers, never an event', () => {
      const scrolled = vi.fn();

      render(<TextInput testID="q" defaultValue="a sentence longer than its box" onScroll={scrolled} />);

      const field = screen.getByTestId('q') as HTMLInputElement;

      field.scrollLeft = 344;
      fireEvent.scroll(field);

      expect(scrolled).toHaveBeenCalledTimes(1);
      expect(scrolled).toHaveBeenCalledWith({ x: 344, y: 0 });
    });

    it('fires again on every later scroll, with the new offset', () => {
      const scrolled = vi.fn();

      render(<TextInput testID="q" onScroll={scrolled} />);

      const field = screen.getByTestId('q') as HTMLInputElement;

      field.scrollLeft = 12;
      fireEvent.scroll(field);
      field.scrollLeft = 0;
      fireEvent.scroll(field);

      expect(scrolled.mock.calls.map((call) => call[0].x)).toEqual([12, 0]);
    });

    it('does nothing at all when onScroll is left unset', () => {
      expect(() => {
        render(<TextInput testID="q" />);
        fireEvent.scroll(screen.getByTestId('q'));
      }).not.toThrow();
    });
  });
});

describe('Pressable aria-current', () => {
  /**
   * ⚠️ THE POINT IS THAT IT IS NOT `aria-selected`. `accessibilityState.selected`
   * says "this one of several is picked" and is not announced on
   * `role="button"` at all; `aria-current` says "this is where you are", which
   * is what a sort tab means and what `index.blade.php` marks its live tab
   * with. Both are asserted in one render so a future edit cannot quietly
   * swap one for the other.
   */
  it('lands on the aria-current attribute, separately from aria-selected', () => {
    render(<Pressable testID="tab" aria-current="page" accessibilityState={{ selected: true }} />);

    const el = screen.getByTestId('tab');

    expect(el.getAttribute('aria-current')).toBe('page');
    expect(el.getAttribute('aria-selected')).toBe('true');
  });

  it('writes no attribute when the prop is absent', () => {
    render(<Pressable testID="tab" />);

    expect(screen.getByTestId('tab').hasAttribute('aria-current')).toBe(false);
  });
});

describe('Pressable accessibility state', () => {
  it('spells state as React Native does and lands it on the right aria attribute', () => {
    render(<Pressable testID="c" role="checkbox" accessibilityState={{ checked: true }} />);

    const el = screen.getByTestId('c');

    expect(el.getAttribute('role')).toBe('checkbox');
    expect(el.getAttribute('aria-checked')).toBe('true');
  });

  it('leaves the attribute off entirely when the state says nothing', () => {
    render(<Pressable testID="c" role="checkbox" />);

    expect(screen.getByTestId('c').hasAttribute('aria-checked')).toBe(false);
  });
});

describe('Pressable aria-controls', () => {
  /**
   * ⚠️ ALLOWLIST ENTRY, VERIFIED AGAINST `forwardedProps.accessibilityProps`
   * BEFORE BEING TYPED — the fold summary naming its own body, a tab naming
   * its panel.
   */
  it('forwards aria-controls to the DOM', () => {
    render(<Pressable testID="summary" aria-controls="card-body" />);

    expect(screen.getByTestId('summary').getAttribute('aria-controls')).toBe('card-body');
  });

  it('writes no aria-controls attribute when the prop is absent', () => {
    render(<Pressable testID="summary" />);

    expect(screen.getByTestId('summary').hasAttribute('aria-controls')).toBe(false);
  });
});

describe('Pressable aria-pressed', () => {
  /**
   * ⚠️ THE CUSTOMISE BUTTON DRAWS THIS ALONGSIDE `aria-expanded`, NOT INSTEAD
   * OF IT — Blade renders both on the one element, so both are asserted in
   * one render, the same discipline `Pressable aria-current` above uses for
   * `aria-current`/`aria-selected`.
   */
  it('forwards aria-pressed to the DOM, alongside accessibilityState.expanded', () => {
    render(<Pressable testID="customise" aria-pressed accessibilityState={{ expanded: true }} />);

    const el = screen.getByTestId('customise');

    expect(el.getAttribute('aria-pressed')).toBe('true');
    expect(el.getAttribute('aria-expanded')).toBe('true');
  });

  it('writes no aria-pressed attribute when the prop is absent', () => {
    render(<Pressable testID="customise" />);

    expect(screen.getByTestId('customise').hasAttribute('aria-pressed')).toBe(false);
  });
});

describe('Pressable aria-haspopup', () => {
  /**
   * ⚠️ THE ARIA TOKEN SET, NOT A BARE BOOLEAN — a row's ⋯ says `'true'`, the
   * shift-open button and a Google-event row say `'dialog'`. Both values are
   * asserted so a future narrowing of the prop type cannot quietly drop one.
   */
  it('forwards aria-haspopup="true" to the DOM, for a row menu', () => {
    render(<Pressable testID="ellipsis" aria-haspopup="true" />);

    expect(screen.getByTestId('ellipsis').getAttribute('aria-haspopup')).toBe('true');
  });

  it('forwards aria-haspopup="dialog" to the DOM, for the shift-open button', () => {
    render(<Pressable testID="shift" aria-haspopup="dialog" />);

    expect(screen.getByTestId('shift').getAttribute('aria-haspopup')).toBe('dialog');
  });

  it('writes no aria-haspopup attribute when the prop is absent', () => {
    render(<Pressable testID="plain" />);

    expect(screen.getByTestId('plain').hasAttribute('aria-haspopup')).toBe(false);
  });
});

describe('Pressable tabIndex', () => {
  /**
   * ⚠️ THIS IS THE ASSERTION §9.4/S2 EXIST FOR. A prior draft of this plan
   * claimed this file "hard-codes `tabIndex={onPress === undefined ?
   * undefined : 0}`" on `Pressable` — false, that hard-coded expression is on
   * `Text`, not `Pressable` (see the `Text` describe block above); `Pressable`
   * forwarded no `tabIndex` at all before this prop existed. Once it forwards
   * one, the open question was whether react-native-web's own `Pressable`
   * — which derives its OWN `tabIndex` from `disabled` when the caller leaves
   * the prop `undefined` (`exports/Pressable/index.js`) — lets an explicit
   * caller value win. Read from its source (quoted in `PressableProps.
   * tabIndex`'s own docblock): it does, unconditionally, whenever the caller
   * passes anything other than `undefined`. This test proves it against the
   * real component rather than trusting that reading.
   *
   * Page 8 needs exactly this: a card's grip and a pill's ✕ must sit at
   * `tabIndex={-1}` outside arrange mode — eight dead tab stops on a page
   * nobody is arranging is the regression this exists to prevent.
   */
  it('lets an explicit tabIndex of -1 survive to the DOM, even though onPress is set and the control is not disabled', () => {
    render(<Pressable testID="grip" onPress={vi.fn()} tabIndex={-1} />);

    expect(screen.getByTestId('grip').tabIndex).toBe(-1);
  });

  it('lets an explicit tabIndex of 0 survive to the DOM — the arrange-mode state the -1 above toggles to', () => {
    render(<Pressable testID="grip" onPress={vi.fn()} tabIndex={0} />);

    expect(screen.getByTestId('grip').tabIndex).toBe(0);
  });

  it('falls back to react-native-web s own default (0, undisabled) when the prop is not given', () => {
    render(<Pressable testID="p" onPress={vi.fn()} />);

    expect(screen.getByTestId('p').tabIndex).toBe(0);
  });
});

describe('Pressable onKeyDown', () => {
  /**
   * ⚠️ THE REAL EVENT REACHES THE CALLER, NOT A ZERO-ARGUMENT WRAPPER — the
   * calendar's roving grid needs to read `event.key` for ←/→/↑/↓/Home/End/
   * PageUp/PageDown, which a wrapper in this package's usual `onPress`/
   * `onFocus` shape could not carry. `fireEvent.keyDown` on the rendered
   * element is the same path a real keystroke takes, exactly as this file's
   * other `fireEvent`-based tests use the real event path rather than a
   * simulated call.
   */
  it('forwards onKeyDown to the caller with the real keyboard event', () => {
    const onKeyDown = vi.fn();

    render(<Pressable testID="cell" onKeyDown={onKeyDown} />);
    fireEvent.keyDown(screen.getByTestId('cell'), { key: 'ArrowRight' });

    expect(onKeyDown).toHaveBeenCalledTimes(1);
    expect(onKeyDown.mock.calls[0][0]).toMatchObject({ key: 'ArrowRight' });
  });

  /**
   * ⚠️ `role="checkbox"`, NOT THE DEFAULT `"button"`, IS WHAT MAKES THIS
   * ASSERTABLE IN JSDOM. With the default role the calendar cell would be a
   * real `<button>` (`propsToAccessibilityComponent`'s `roleComponents.button
   * = 'button'`), and react-native-web's own `keyupHandler` deliberately does
   * NOT dispatch `onPress` itself for a native `<button>`/`<a>` — it assumes
   * the browser's own Enter-to-click translation will, and jsdom does not
   * synthesize that (`still fires onPress on a plain click` above covers that
   * path with a real `.click()`). A non-native role — `checkbox` here, a role
   * this file's own `accessibilityState` test also uses — keeps the element a
   * `<div>`, which is exactly the branch `keyupHandler` fires `onPress` from
   * itself on Enter, letting this test prove the two coexist without relying
   * on jsdom's incomplete click synthesis.
   */
  it('still fires onPress s own Enter/Space handling alongside a caller s onKeyDown', () => {
    const onKeyDown = vi.fn();
    const pressed = vi.fn();

    render(<Pressable testID="cell" role="checkbox" onPress={pressed} onKeyDown={onKeyDown} />);
    const el = screen.getByTestId('cell');
    fireEvent.keyDown(el, { key: 'Enter' });
    fireEvent.keyUp(el, { key: 'Enter' });

    expect(onKeyDown).toHaveBeenCalledTimes(1);
    expect(pressed).toHaveBeenCalledTimes(1);
  });
});

describe('Switch', () => {
  it('renders a real switch, checked to match value', () => {
    render(<Switch testID="s" value={true} onValueChange={vi.fn()} accessibilityLabel="Email digest" />);

    const el = screen.getByRole('switch');

    expect((el as HTMLInputElement).checked).toBe(true);
    expect(el).toHaveProperty('ariaLabel', 'Email digest');
  });

  it('toggles via fireEvent.click, handing back a plain boolean', () => {
    const onValueChange = vi.fn();

    render(<Switch testID="s" value={false} onValueChange={onValueChange} />);
    fireEvent.click(screen.getByRole('switch'));

    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenCalledWith(true);
  });

  /**
   * ⚠️ NOT ASSERTED BY CLICKING. The real refusal is the browser's own —
   * a disabled `<input>` never dispatches `change` from a pointer at all —
   * and jsdom does not model that: `fireEvent.click` on a disabled checkbox
   * still flips `.checked` and fires `change` here, which a real click
   * never would. Asserting the `disabled` attribute is what is actually
   * testable in this environment; the real refusal is the platform's.
   */
  it('marks the control disabled', () => {
    render(<Switch testID="s" value={false} onValueChange={vi.fn()} disabled />);

    expect((screen.getByRole('switch') as HTMLInputElement).disabled).toBe(true);
  });

  /**
   * ⚠️ READ VIA `.style.backgroundColor`, NOT `getComputedStyle`. Unlike the
   * `View` reset above (a `StyleSheet`-registered style, resolved to an
   * atomic class), `trackColor`/`thumbColor`/`activeThumbColor` reach
   * react-native-web's own `Switch` as plain runtime values it folds into a
   * literal style object per render — never registered, so it never earns a
   * class and lands as an inline `background-color` instead. The track and
   * thumb are the first two children of the wrapper `<input role="switch">`
   * sits beside (see react-native-web's own `Switch` source: two `View`s
   * then the native control).
   */
  it('passes trackColor through to the track, by state', () => {
    const { rerender } = render(
      <Switch
        value={false}
        onValueChange={vi.fn()}
        trackColor={{ false: '#abcdef', true: '#123456' }}
      />
    );

    const track = screen.getByRole('switch').parentElement?.children[0] as HTMLElement;

    expect(track.style.backgroundColor).toBe('rgb(171, 205, 239)');

    rerender(
      <Switch
        value={true}
        onValueChange={vi.fn()}
        trackColor={{ false: '#abcdef', true: '#123456' }}
      />
    );

    expect(track.style.backgroundColor).toBe('rgb(18, 52, 86)');
  });

  it('passes thumbColor and activeThumbColor through to the thumb, by state', () => {
    const { rerender } = render(
      <Switch value={false} onValueChange={vi.fn()} thumbColor="#ffffff" activeThumbColor="#eeeeee" />
    );

    const thumb = screen.getByRole('switch').parentElement?.children[1] as HTMLElement;

    expect(thumb.style.backgroundColor).toBe('rgb(255, 255, 255)');

    rerender(<Switch value={true} onValueChange={vi.fn()} thumbColor="#ffffff" activeThumbColor="#eeeeee" />);

    expect(thumb.style.backgroundColor).toBe('rgb(238, 238, 238)');
  });
});

describe('Image', () => {
  it('renders an <img> carrying the source uri', () => {
    render(<Image testID="avatar" source={{ uri: 'https://example.test/avatar.png' }} accessibilityLabel="Avatar" />);

    const img = screen.getByTestId('avatar').querySelector('img');

    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toBe('https://example.test/avatar.png');
  });

  // ⚠️ react-native-web PRELOADS WITH A HIDDEN `new window.Image()`, never the
  // rendered `<img>`'s own `error` event — `ImageLoader.load()` sets `.onerror`
  // directly on an off-screen probe and drives `props.onError` from THAT, so a
  // `fireEvent.error` on the visible element reaches nothing. jsdom's own
  // `Image` never fires load/error on its own (no real network), so the probe
  // is stubbed here to settle on the next microtask, the way a real one would
  // settle asynchronously.
  it('calls onError when the underlying image fails to load', async () => {
    class FailingImage {
      onerror: (() => void) | null = null;
      onload: (() => void) | null = null;
      set src(_value: string) { queueMicrotask(() => this.onerror?.()); }
    }

    vi.stubGlobal('Image', FailingImage);

    try {
      const onError = vi.fn();

      render(<Image testID="avatar" source={{ uri: 'https://example.test/broken.png' }} onError={onError} />);

      // react-native-web's own callback carries an event; `ImageProps.onError`
      // declares no argument because no caller of this package's `Image`
      // reads one — the type is the contract, not a runtime assertion the
      // underlying library owns.
      await waitFor(() => expect(onError).toHaveBeenCalledOnce());
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
