/**
 * `MineAgendaFold` — one fold strip. Pins: `aria-expanded`/label swap,
 * `data-mine-agenda-fold`'s own band value, the chevron direction per
 * band+open combination, the count badge, and — the contract's own
 * headline requirement — that "a fold never hides work" is enforced by a
 * genuinely DISABLED control (never removed, never merely refusing the
 * press from inside `onPress`).
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../../../resources/js/tokens';
import { MineAgendaFold, type MineAgendaFoldProps } from '../../../components/app/mine/MineAgendaFold';

/** `getComputedStyle`/inline styles normalise a hex colour to `rgb(...)` — copied from `SettingsTabStrip.test.tsx`'s own identical helper. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');

  return `rgb(${parseInt(value.slice(0, 2), 16)}, ${parseInt(value.slice(2, 4), 16)}, ${parseInt(value.slice(4, 6), 16)})`;
}

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function defaultProps(overrides: Partial<MineAgendaFoldProps> = {}): MineAgendaFoldProps {
  return {
    band: 'early',
    open: false,
    disabled: false,
    count: 0,
    showLabel: 'Earlier hours',
    hideLabel: 'Hide earlier hours',
    icon,
    onPress: vi.fn(),
    testID: 'fold',
    ...overrides,
  };
}

function draw(overrides: Partial<MineAgendaFoldProps> = {}) {
  return render(<MineAgendaFold {...defaultProps(overrides)} />);
}

describe('data-mine-agenda-fold and the unconditional show/hide labels', () => {
  it('carries its own band as the marker value, whatever state it is in', () => {
    draw({ band: 'early' });
    expect(screen.getByTestId('fold').getAttribute('data-mine-agenda-fold')).toBe('early');

    draw({ band: 'late', testID: 'fold-late' });
    expect(screen.getByTestId('fold-late').getAttribute('data-mine-agenda-fold')).toBe('late');
  });

  it('carries both data-show-label and data-hide-label at once, open or closed', () => {
    draw({ open: false, showLabel: 'Earlier hours', hideLabel: 'Hide earlier hours' });
    const closed = screen.getByTestId('fold');

    expect(closed.getAttribute('data-show-label')).toBe('Earlier hours');
    expect(closed.getAttribute('data-hide-label')).toBe('Hide earlier hours');

    draw({ open: true, showLabel: 'Earlier hours', hideLabel: 'Hide earlier hours', testID: 'fold-open' });
    const open = screen.getByTestId('fold-open');

    expect(open.getAttribute('data-show-label')).toBe('Earlier hours');
    expect(open.getAttribute('data-hide-label')).toBe('Hide earlier hours');
  });
});

describe('aria-expanded and the label swap', () => {
  it('closed: aria-expanded=false, label reads the show text', () => {
    draw({ open: false });

    expect(screen.getByTestId('fold').getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByTestId('fold-label').textContent).toBe('Earlier hours');
  });

  it('open: aria-expanded=true, label reads the hide text', () => {
    draw({ open: true });

    expect(screen.getByTestId('fold').getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('fold-label').textContent).toBe('Hide earlier hours');
  });
});

describe('chevron direction — agenda-fold.blade.php:46', () => {
  it('early + folded points UP', () => {
    draw({ band: 'early', open: false });
    expect(screen.getByTestId('icon:fas fa-chevron-up')).toBeTruthy();
  });

  it('early + open points DOWN', () => {
    draw({ band: 'early', open: true });
    expect(screen.getByTestId('icon:fas fa-chevron-down')).toBeTruthy();
  });

  it('late + folded points DOWN', () => {
    draw({ band: 'late', open: false, showLabel: 'Later hours', hideLabel: 'Hide later hours' });
    expect(screen.getByTestId('icon:fas fa-chevron-down')).toBeTruthy();
  });

  it('late + open points UP — "back into the day"', () => {
    draw({ band: 'late', open: true, showLabel: 'Later hours', hideLabel: 'Hide later hours' });
    expect(screen.getByTestId('icon:fas fa-chevron-up')).toBeTruthy();
  });
});

describe('parity review #9 — an explicit width, since alignSelf:stretch buys nothing against this control\'s own intrinsic sizing', () => {
  it('carries an explicit 100% width — measured 216px/206px against Blade\'s 680/1160 when this was left to alignSelf alone', () => {
    draw();
    expect(screen.getByTestId('fold').style.width).toBe('100%');
  });
});

describe('parity review #10 — gutterPx, defaulting to 62, replaces the hardcoded left padding', () => {
  it('defaults to a 62px left padding when gutterPx is absent', () => {
    draw();
    expect(screen.getByTestId('fold').style.paddingLeft).toBe('62px');
  });

  it('a narrow-screen gutterPx (46, the measured 390px value) reaches the strip\'s own left padding, so its words still start where the ruler\'s hour labels do', () => {
    draw({ gutterPx: 46 });
    expect(screen.getByTestId('fold').style.paddingLeft).toBe('46px');
  });
});

describe('the count badge', () => {
  it('is absent at count 0', () => {
    draw({ count: 0 });
    expect(screen.queryByTestId('fold-count')).toBeNull();
  });

  it('shows the count once there is anything to fold', () => {
    draw({ count: 3 });
    expect(screen.getByTestId('fold-count').textContent).toBe('3');
  });
});

describe('"a fold never hides work" — disabled, not refused', () => {
  it('a band holding work while open is rendered disabled', () => {
    draw({ open: true, count: 2, disabled: true });

    expect(screen.getByTestId('fold').getAttribute('aria-disabled')).toBe('true');
  });

  it('an empty or closed band is never disabled', () => {
    draw({ open: true, count: 0, disabled: false });
    expect(screen.getByTestId('fold').getAttribute('aria-disabled')).not.toBe('true');

    draw({ open: false, count: 5, disabled: false, testID: 'fold-closed' });
    expect(screen.getByTestId('fold-closed').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('pressing a disabled fold never reaches onPress — the control refuses the press itself, this file adds no guard of its own', () => {
    const onPress = vi.fn();

    draw({ disabled: true, onPress });
    fireEvent.click(screen.getByTestId('fold'));

    expect(onPress).not.toHaveBeenCalled();
  });

  it('pressing an enabled fold calls onPress', () => {
    const onPress = vi.fn();

    draw({ disabled: false, onPress });
    fireEvent.click(screen.getByTestId('fold'));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('the strip is never removed from the tree, disabled or not — "a control that vanishes is one the reader thinks they imagined"', () => {
    draw({ disabled: true, count: 4, open: true });
    expect(screen.getByTestId('fold')).toBeTruthy();
    expect(screen.getByTestId('fold-label')).toBeTruthy();
    expect(screen.getByTestId('fold-count')).toBeTruthy();
  });
});

describe('D3 — hover/focus tint the icon and label; `open` alone never does (app.css:2148-2149, :2154-2155)', () => {
  it('an open, disabled fold (a band holding work) reads the resting/muted colour at rest, never the accent tint', () => {
    // `disabled = count > 0 && open`, so this is exactly the state the
    // reported defect measured: the fold cannot close, and used to render
    // its icon/label accent-deep because the old code tinted on `open`
    // alone — true unconditionally whenever a fold is disabled.
    draw({ open: true, count: 2, disabled: true });

    expect(screen.getByTestId('fold-icon').style.color).toBe(rgb(light.faint));
    expect(screen.getByTestId('fold-label').style.color).toBe(rgb(light.faint));
  });

  it('a closed, enabled fold at rest also reads the resting colour', () => {
    draw({ open: false, disabled: false });

    expect(screen.getByTestId('fold-icon').style.color).toBe(rgb(light.faint));
    expect(screen.getByTestId('fold-label').style.color).toBe(rgb(light.faint));
  });

  it('hovering an enabled fold tints both icon and label accent-deep, and un-hovering reverts it', () => {
    draw({ open: false, disabled: false });

    // ⚠️ `pointerEnter`, NOT `mouseEnter` — react-native-web's hover
    // responder listens on pointer events only (measured in this same suite
    // family, `SettingsTabStrip.test.tsx`).
    fireEvent.pointerEnter(screen.getByTestId('fold'));

    expect(screen.getByTestId('fold-icon').style.color).toBe(rgb(light['accent-deep']));
    expect(screen.getByTestId('fold-label').style.color).toBe(rgb(light['accent-deep']));

    fireEvent.pointerLeave(screen.getByTestId('fold'));

    expect(screen.getByTestId('fold-icon').style.color).toBe(rgb(light.faint));
    expect(screen.getByTestId('fold-label').style.color).toBe(rgb(light.faint));
  });

  it('hovering a DISABLED fold never tints it — app.css:2155\'s own :disabled:hover revert to faint/surface-2', () => {
    draw({ open: true, count: 3, disabled: true });

    fireEvent.pointerEnter(screen.getByTestId('fold'));

    expect(screen.getByTestId('fold-icon').style.color).toBe(rgb(light.faint));
    expect(screen.getByTestId('fold-label').style.color).toBe(rgb(light.faint));
  });

  /**
   * ⚠️ FIX-ROUND REVIEW, Disc2 — `:focus-visible`, WHICH IS NOT `:focus`.
   * `app.css`'s twin is `.tasks-agenda-fold:hover, .tasks-agenda-fold:focus-visible`,
   * so Blade does not tint a fold the reader merely clicked; react-native-web
   * raises its own `focused` for that press all the same (the string
   * `focus-visible` does not occur anywhere in the installed package), and the
   * port tinted with it. Measured on the two running pages — mouse click, then
   * the pointer moved off the strip so no `:hover` is left in the answer:
   *
   * |                | Blade              | React (before)      |
   * |----------------|--------------------|---------------------|
   * | `:focus-visible` | false            | false               |
   * | background     | `rgb(246,248,252)` | `rgb(253,234,242)`  |
   * | label          | `rgb(148,163,184)` | `rgb(157,23,77)`    |
   *
   * The component now asks the host node the stylesheet's own question, so
   * these tests answer it for it: jsdom's `matches()` accepts
   * `:focus-visible` and always replies `false` (it implements no such
   * heuristic), which would make every case below look the same.
   */
  function answersFocusVisible(node: HTMLElement, answer: boolean | 'refuses' | 'cannot'): string[] {
    const asked: string[] = [];

    Object.defineProperty(node, 'matches', {
      configurable: true,
      value:
        answer === 'cannot'
          ? undefined
          : (selector: string): boolean => {
              asked.push(selector);

              if (answer === 'refuses') throw new Error('unknown pseudo-class');

              return answer;
            },
    });

    return asked;
  }

  it('a fold the reader merely CLICKED is not tinted — the element itself says the focus is not visible', () => {
    draw({ open: false, disabled: false });

    const fold = screen.getByTestId('fold');
    const asked = answersFocusVisible(fold, false);

    fireEvent.focus(fold);

    expect(asked).toEqual([':focus-visible']);
    expect(fold.style.backgroundColor).toBe(rgb(light['surface-2']));
    expect(screen.getByTestId('fold-icon').style.color).toBe(rgb(light.faint));
    expect(screen.getByTestId('fold-label').style.color).toBe(rgb(light.faint));
  });

  it('a fold reached by the KEYBOARD is tinted — background, icon and label together', () => {
    draw({ open: false, disabled: false });

    const fold = screen.getByTestId('fold');

    answersFocusVisible(fold, true);
    fireEvent.focus(fold);

    expect(fold.style.backgroundColor).toBe(rgb(light['accent-tint']));
    expect(screen.getByTestId('fold-icon').style.color).toBe(rgb(light['accent-deep']));
    expect(screen.getByTestId('fold-label').style.color).toBe(rgb(light['accent-deep']));

    fireEvent.blur(fold);

    expect(fold.style.backgroundColor).toBe(rgb(light['surface-2']));
    expect(screen.getByTestId('fold-label').style.color).toBe(rgb(light.faint));
  });

  it('a renderer that cannot answer at all treats the focus as visible — native has no pointer focus to exclude', () => {
    draw({ open: false, disabled: false });

    const fold = screen.getByTestId('fold');

    answersFocusVisible(fold, 'cannot');
    fireEvent.focus(fold);

    expect(screen.getByTestId('fold-label').style.color).toBe(rgb(light['accent-deep']));
  });

  it('an engine that refuses the selector outright tints too, rather than throwing out of the focus handler', () => {
    draw({ open: false, disabled: false });

    const fold = screen.getByTestId('fold');

    answersFocusVisible(fold, 'refuses');

    expect(() => fireEvent.focus(fold)).not.toThrow();
    expect(screen.getByTestId('fold-label').style.color).toBe(rgb(light['accent-deep']));
  });

  it('a DISABLED fold is not tinted by a keyboard focus either — :disabled beats both halves of the rule', () => {
    draw({ open: true, count: 3, disabled: true });

    const fold = screen.getByTestId('fold');

    answersFocusVisible(fold, true);
    fireEvent.focus(fold);

    expect(fold.style.backgroundColor).toBe(rgb(light['surface-2']));
    expect(screen.getByTestId('fold-label').style.color).toBe(rgb(light.faint));
  });
});
