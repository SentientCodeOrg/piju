/**
 * `MineBulkToggle` — the list's "enter selection mode" switch. See the
 * component's own top docblock for why it carries no `data-picker-toggle`
 * (not a `MinePickerGroup` member) and why its label node carries BOTH
 * `data-bulk-toggle-label` and `data-picker-label`.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { MineBulkToggle, type MineBulkToggleProps } from '../MineBulkToggle';
import { rem } from '../../../../__tests__/rem';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function defaultProps(overrides: Partial<MineBulkToggleProps> = {}): MineBulkToggleProps {
  return {
    label: 'Bulk select',
    cancelLabel: 'Cancel',
    isOn: false,
    onToggle: vi.fn(),
    icon,
    testID: 'mine-bulk-toggle',
    ...overrides,
  };
}

function draw(overrides: Partial<MineBulkToggleProps> = {}) {
  return render(<MineBulkToggle {...defaultProps(overrides)} />);
}

describe('the word, off and on', () => {
  it('reads the OFF label, aria-pressed false, and the SAME word as aria-label/title', () => {
    draw();

    const trigger = screen.getByTestId('mine-bulk-toggle');

    expect(screen.getByTestId('mine-bulk-toggle-label').textContent).toBe('Bulk select');
    expect(trigger.getAttribute('aria-pressed')).toBe('false');
    expect(trigger.getAttribute('aria-label')).toBe('Bulk select');
    expect(trigger.getAttribute('data-tip')).toBe('Bulk select');
  });

  it('swaps to the CANCEL label, aria-pressed true, once the mode is on — bulk-toggle.blade.php:30-32', () => {
    draw({ isOn: true });

    const trigger = screen.getByTestId('mine-bulk-toggle');

    expect(screen.getByTestId('mine-bulk-toggle-label').textContent).toBe('Cancel');
    expect(trigger.getAttribute('aria-pressed')).toBe('true');
    expect(trigger.getAttribute('aria-label')).toBe('Cancel');
    expect(trigger.getAttribute('data-tip')).toBe('Cancel');
  });

  it('the icon survives the swap — writing "Cancel" never touches the glyph', () => {
    draw({ isOn: true });

    expect(screen.getByTestId('icon:fas fa-square-check')).toBeTruthy();
  });
});

describe('the two markers on the label node — plan §3.2', () => {
  it('carries data-bulk-toggle-label AND data-picker-label, both present as empty strings, on the SAME node', () => {
    draw();

    const label = screen.getByTestId('mine-bulk-toggle-label');

    expect(label.getAttribute('data-bulk-toggle-label')).toBe('');
    expect(label.getAttribute('data-picker-label')).toBe('');
  });

  it('never carries data-picker-toggle on the trigger — it is not a MinePickerGroup member', () => {
    draw();

    expect(screen.getByTestId('mine-bulk-toggle').hasAttribute('data-picker-toggle')).toBe(false);
  });
});

// ⚠️ FE FIX ROUND — measured against the running Blade page: this trigger
// is a react-native-web `Pressable` (a real `<button>`) that named no font
// at all, so it drew in the UA default (Arial 13.3333px/400, measured
// black) exactly where `.tasks-picker-btn` states font-family/size/weight/
// color on the button itself. The box (height/padding/gap/radius/border)
// was also the STANDALONE `.tasks-picker-btn` shape, not the
// toolbar-narrowed one this row actually draws with.
describe('the trigger\'s own font, box and colour', () => {
  it('carries .tasks-picker-btn\'s font — Hanken Grotesk, 12.8px, 600, ink', () => {
    draw();

    const trigger = screen.getByTestId('mine-bulk-toggle');

    expect(trigger.style.fontFamily).toContain('Hanken Grotesk');
    expect(trigger.style.fontSize).toBe(rem(12.8));
    expect(trigger.style.fontWeight).toBe('600');
    expect(trigger.style.color).toBe('rgb(30, 41, 59)');
  });

  // `.tasks-toolbar .tasks-picker-btn` (`app.css:9449-9454`) narrowed to
  // `gap: .35rem; padding: 0 .45rem`, on top of the base rule's
  // `height: 32px`/`border-radius: 9px`/`border: 1px solid var(--line)` —
  // this was `gap: 6, paddingVertical: 6, paddingHorizontal: 10,
  // borderRadius: 8`, with no height and no border at all.
  it('carries .tasks-picker-btn\'s toolbar-narrowed box — 32px tall, 0/7.2px padding, 5.6px gap, 9px radius', () => {
    draw();

    const trigger = screen.getByTestId('mine-bulk-toggle');

    expect(trigger.style.height).toBe('32px');
    expect(trigger.style.paddingTop).toBe('');
    expect(trigger.style.paddingLeft).toBe('7.2px');
    expect(trigger.style.paddingRight).toBe('7.2px');
    expect(trigger.style.gap).toBe('5.6px');
    expect(trigger.style.borderTopLeftRadius).toBe('9px');
  });

  // `border: 1px solid var(--line)`, narrowed by `.tasks-toolbar
  // .tasks-picker-btn { border-color: transparent }` — a real (invisible)
  // 1px border, not the absence of one. `borderWidth: 0` (this trigger's
  // own state before this fix) reads back a `currentColor` border colour —
  // opaque black while `color` was itself unset/black — rather than the
  // fully transparent one Blade actually draws.
  it('carries a real but transparent 1px border, matching rgba(0, 0, 0, 0)', () => {
    draw();

    const trigger = screen.getByTestId('mine-bulk-toggle');

    expect(trigger.style.borderTopWidth).toBe('1px');
    expect(trigger.style.borderTopColor).toBe('rgba(0, 0, 0, 0)');
  });

  // `.tasks-bulk-toggle[aria-pressed="true"] { color: var(--accent) }` —
  // stated on the button itself, not only on the nested label Text.
  it('the trigger\'s own colour goes accent once the mode is on', () => {
    const { rerender } = render(<MineBulkToggle {...defaultProps({ isOn: false })} />);

    expect(screen.getByTestId('mine-bulk-toggle').style.color).toBe('rgb(30, 41, 59)');

    rerender(<MineBulkToggle {...defaultProps({ isOn: true })} />);

    expect(screen.getByTestId('mine-bulk-toggle').style.color).toBe('rgb(102, 126, 234)');
  });
});

describe('pressing it', () => {
  it('calls onToggle with no argument', () => {
    const onToggle = vi.fn();

    draw({ onToggle });
    fireEvent.click(screen.getByTestId('mine-bulk-toggle'));

    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onToggle.mock.calls[0]).toEqual([]);
  });
});
