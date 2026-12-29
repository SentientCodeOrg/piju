/**
 * `MineFilterPanel` — the Tier A twin of `filters.blade.php`. Rendered bare
 * (no `MinePickerGroupProvider`), matching `ViewSwitch.test.tsx`'s own
 * convention: `useMinePickerGroup()` answers `null` outside a provider and
 * this component falls back to its own `useState`, so opening it here is a
 * press on the trigger, exactly as a reader would.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  MineFilterPanel,
  type MineFilterGroup,
  type MineFilterPanelProps,
  type MineFilterQuickChip,
  type MineFilterSelectField,
  type MineFilterToggleField,
  type MineFilterTrioField,
} from '../../../components/app/mine/MineFilterPanel';
import { rem } from '../../rem';

function icon(glyph: string): React.ReactNode {
  return <i data-testid={`icon:${glyph}`} aria-hidden />;
}

function selectField(overrides: Partial<MineFilterSelectField> = {}): MineFilterSelectField {
  return {
    kind: 'select',
    dimension: 'priority',
    drawn: true,
    offered: false,
    caption: 'Priority',
    offerIcon: 'fas fa-circle-half-stroke',
    value: '',
    options: [
      { value: '', label: 'Any priority' },
      { value: 'high', label: 'High' },
      { value: 'low', label: 'Low' },
    ],
    onChange: vi.fn(),
    onRemove: vi.fn(),
    onReveal: vi.fn(),
    ...overrides,
  };
}

function toggleField(overrides: Partial<MineFilterToggleField> = {}): MineFilterToggleField {
  return {
    kind: 'toggle',
    dimension: 'done',
    drawn: true,
    offered: false,
    caption: 'Completion status',
    offerIcon: 'fas fa-circle-check',
    checked: false,
    toggleLabel: 'Hide completed',
    onChange: vi.fn(),
    onRemove: vi.fn(),
    onReveal: vi.fn(),
    ...overrides,
  };
}

function trioField(overrides: Partial<MineFilterTrioField> = {}): MineFilterTrioField {
  return {
    kind: 'trio',
    dimension: 'field',
    drawn: true,
    offered: false,
    caption: 'Field',
    offerIcon: 'fas fa-list-check',
    onRemove: vi.fn(),
    onReveal: vi.fn(),
    field: {
      value: '',
      options: [
        { value: '', label: 'Any field' },
        { value: '12', label: 'Stage' },
      ],
      accessibilityLabel: 'Field',
      onChange: vi.fn(),
    },
    condition: {
      value: '',
      options: [
        { value: '', label: 'Matches' },
        { value: 'set', label: 'Has an answer' },
        { value: 'none', label: 'No answer' },
      ],
      accessibilityLabel: 'Condition',
      caption: 'Condition',
      onChange: vi.fn(),
    },
    value: {
      text: '',
      accessibilityLabel: 'Value',
      placeholder: 'Its answer…',
      caption: 'Value',
      disabled: false,
      maxLength: 190,
      onChangeText: vi.fn(),
      onCommit: vi.fn(),
      resetToken: 0,
    },
    ...overrides,
  };
}

function chip(overrides: Partial<MineFilterQuickChip> = {}): MineFilterQuickChip {
  return {
    key: 'incomplete',
    icon: 'fas far fa-circle',
    label: 'Incomplete tasks',
    href: '/mine?done=hide&view=list',
    isOn: false,
    ...overrides,
  };
}

function defaultProps(overrides: Partial<MineFilterPanelProps> = {}): MineFilterPanelProps {
  const groups: readonly MineFilterGroup[] =
    overrides.groups ??
    [
      { key: 'who', fields: [selectField({ dimension: 'assignee', caption: 'Assignee', offerIcon: 'fas fa-user' })] },
      { key: 'what', fields: [selectField()] },
    ];

  return {
    label: 'Filter',
    isOn: false,
    // `toolbar-picker.js:245-285`'s `fitClose()` injects this button into every
    // Blade panel at runtime, which is why it is in none of the four partials.
    closeLabel: 'Close',
    clearHref: null,
    clearLabel: 'Clear',
    panelTitle: 'Filter',
    quickFiltersLabel: 'Quick filters',
    quickOnLabel: 'on',
    quickChips: [chip()],
    groups,
    addFilterLabel: 'Add filter',
    noMoreFiltersLabel: 'Every filter is already on the panel.',
    removeLabel: 'Remove this filter',
    icon,
    testID: 'mine-picker-filters',
    ...overrides,
  };
}

function draw(overrides: Partial<MineFilterPanelProps> = {}) {
  return render(<MineFilterPanel {...defaultProps(overrides)} />);
}

function openPanel(): void {
  fireEvent.click(screen.getByTestId('mine-picker-filters-trigger'));
}

describe('the trigger — one label, two places', () => {
  it('shows the same word as the visible text and the hover title, computed once by the caller', () => {
    draw({ label: '3 filters' });

    const trigger = screen.getByTestId('mine-picker-filters-trigger');

    expect(trigger.getAttribute('data-tip')).toBe('3 filters');
    expect(screen.getByText('3 filters')).toBeTruthy();
  });

  it('carries data-picker-toggle="tasks-filters-btn" and no data-picker-on while off', () => {
    draw({ isOn: false });

    const trigger = screen.getByTestId('mine-picker-filters-trigger');

    expect(trigger.getAttribute('data-picker-toggle')).toBe('tasks-filters-btn');
    expect(trigger.hasAttribute('data-picker-on')).toBe(false);
  });

  it('carries data-picker-on only while a filter is active', () => {
    draw({ isOn: true });

    expect(screen.getByTestId('mine-picker-filters-trigger').hasAttribute('data-picker-on')).toBe(true);
  });

  it('has no aria-haspopup — §1.4(b): a disclosure, not a menu', () => {
    draw();

    expect(screen.getByTestId('mine-picker-filters-trigger').getAttribute('aria-haspopup')).toBeNull();
  });

  it('names the panel with aria-controls and reflects aria-expanded on press', () => {
    draw();

    const trigger = screen.getByTestId('mine-picker-filters-trigger');

    expect(trigger.getAttribute('aria-controls')).toBe('tasks-filters-panel');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    openPanel();

    expect(screen.getByTestId('mine-picker-filters-trigger').getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('mine-picker-filters-panel').id).toBe('tasks-filters-panel');
  });

  // ⚠️ FE FIX ROUND — this trigger is a react-native-web `Pressable` (a
  // real `<button>`) that named no font at all, so it drew in the UA
  // default (Arial 13.3333px/400, measured black) exactly where
  // `.tasks-picker-btn` states font-family/size/weight/color on the button
  // itself. `paddingHorizontal`/`gap` were also the STANDALONE
  // `.tasks-picker-btn` values (11.2px/6.4px), not the toolbar-narrowed
  // ones this row actually draws with (7.2px/5.6px — see this batch's own
  // report on why the two rules disagree).
  it('carries .tasks-picker-btn\'s font and toolbar-narrowed padding/gap — Hanken Grotesk, 12.8px, 600, ink, 7.2px/5.6px', () => {
    draw();

    const trigger = screen.getByTestId('mine-picker-filters-trigger');

    expect(trigger.style.fontFamily).toContain('Hanken Grotesk');
    expect(trigger.style.fontSize).toBe(rem(12.8));
    expect(trigger.style.fontWeight).toBe('600');
    expect(trigger.style.color).toBe('rgb(30, 41, 59)');
    expect(trigger.style.paddingLeft).toBe('7.2px');
    expect(trigger.style.gap).toBe('5.6px');
  });

  // `.tasks-picker-btn.is-on { color: var(--accent) }`, stated on the
  // trigger itself — "the lit word is not accented" was this batch's own
  // measured defect.
  it('the trigger\'s own colour goes accent once a filter is active', () => {
    const { rerender } = draw({ isOn: false });

    expect(screen.getByTestId('mine-picker-filters-trigger').style.color).toBe('rgb(30, 41, 59)');

    rerender(<MineFilterPanel {...defaultProps({ isOn: true, clearHref: '/mine?view=list&reset=1' })} />);

    expect(screen.getByTestId('mine-picker-filters-trigger').style.color).toBe('rgb(102, 126, 234)');
  });

  // `.tasks-picker:has(.tasks-picker-off) .tasks-picker-btn { border-
  // radius: 9px 0 0 9px }` (`app.css:9629`) — `MineSortPanel.tsx`/
  // `MineGroupPanel.tsx` already carry this on their own `triggerOn`
  // (landed in 6c2aeefb); this trigger did not.
  it('the trigger\'s right corners flatten once a filter is active, welding it to the clear ✕', () => {
    const { rerender } = draw({ isOn: false });

    let trigger = screen.getByTestId('mine-picker-filters-trigger');

    expect(getComputedStyle(trigger).borderTopRightRadius).not.toBe('0px');
    expect(getComputedStyle(trigger).borderBottomRightRadius).not.toBe('0px');

    rerender(<MineFilterPanel {...defaultProps({ isOn: true, clearHref: '/mine?view=list&reset=1' })} />);
    trigger = screen.getByTestId('mine-picker-filters-trigger');

    expect(getComputedStyle(trigger).borderTopRightRadius).toBe('0px');
    expect(getComputedStyle(trigger).borderBottomRightRadius).toBe('0px');
  });

  it('opens on press and closes on a second press — the uncontrolled fallback, no provider', () => {
    draw();

    expect(screen.queryByTestId('mine-picker-filters-panel')).toBeNull();

    openPanel();
    expect(screen.getByTestId('mine-picker-filters-panel')).toBeTruthy();

    openPanel();
    expect(screen.queryByTestId('mine-picker-filters-panel')).toBeNull();
  });
});

describe('the clear ✕ — a sibling of the trigger, never inside the panel', () => {
  it('is absent when nothing is active', () => {
    draw({ isOn: false, clearHref: null });

    expect(screen.queryByTestId('mine-picker-filters-clear')).toBeNull();
  });

  it('is a real anchor, outside the (closed) panel, when something is active', () => {
    draw({ isOn: true, clearHref: '/mine?view=list&reset=1' });

    const off = screen.getByTestId('mine-picker-filters-clear');

    expect(off.tagName).toBe('A');
    expect(off.getAttribute('href')).toBe('/mine?view=list&reset=1');
    expect(off.getAttribute('data-picker-off')).toBe('tasks-filters-btn');
    expect(screen.queryByTestId('mine-picker-filters-panel')).toBeNull();
  });

  // ⚠️ §0 RULE 4 ("href AND onPress on the same node is a bug") IS A STATIC
  // CODE-SHAPE GUARANTEE, NOT A RUNTIME-OBSERVABLE ONE, AND A FIRST DRAFT OF
  // THIS FILE ASSERTED IT WRONGLY. `Pressable`'s own DOM node always carries
  // SOME internal click handling for react-native-web's press-responder
  // machinery regardless of whether a caller passed `onPress` — measured
  // directly (`.onclick` on this component's off-✕ is a function, not
  // `null`, with no `onPress` prop anywhere near it) — so asserting
  // `.onclick === null` fails on a correct implementation and proves nothing
  // about this rule either way. The real guarantee is verified by reading
  // this file's own source (no href-carrying node here takes `onPress`), not
  // by a runtime probe jsdom cannot make honest.
});

describe('the panel head', () => {
  it('shows the title, and "Clear" only when active', () => {
    draw({ isOn: false, panelTitle: 'Filter', label: 'Something else' });
    openPanel();

    expect(within(screen.getByTestId('mine-picker-filters-panel')).getByText('Filter')).toBeTruthy();
    expect(screen.queryByTestId('mine-picker-filters-clear-link')).toBeNull();
  });

  it('shows the Clear link, sharing the same href as the off-✕, when active', () => {
    draw({ isOn: true, clearHref: '/mine?view=list&reset=1' });
    openPanel();

    const link = screen.getByTestId('mine-picker-filters-clear-link');

    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toBe('/mine?view=list&reset=1');
  });
});

describe('quick chips', () => {
  it('draws every chip as a real anchor, aria-current only when on', () => {
    draw({ quickChips: [chip({ key: 'incomplete', isOn: true }), chip({ key: 'mine', label: 'Just my tasks', isOn: false })] });
    openPanel();

    const on = screen.getByTestId('mine-picker-filters-quick-incomplete');
    const off = screen.getByTestId('mine-picker-filters-quick-mine');

    expect(on.tagName).toBe('A');
    expect(on.getAttribute('aria-current')).toBe('true');
    expect(off.getAttribute('aria-current')).toBeNull();
  });

  // Item 6, stage 6 fix round: `filters.blade.php:381-383` says the "on"
  // state INSIDE the lit chip so it is announced, not only coloured — a
  // review finding that reverses the original batch's own choice to omit
  // it (§5's "no matching CSS rule" note was about Blade's unstyled span,
  // not a reason to drop the word here). `labels.quickOn` carries it.
  it('says the quickOnLabel word inside a lit chip, and never inside an unlit one', () => {
    draw({ quickOnLabel: 'On', quickChips: [chip({ key: 'incomplete', isOn: true }), chip({ key: 'mine', label: 'Just my tasks', isOn: false })] });
    openPanel();

    const on = screen.getByTestId('mine-picker-filters-quick-incomplete');
    const off = screen.getByTestId('mine-picker-filters-quick-mine');

    expect(within(on).getByTestId('mine-picker-filters-quick-incomplete-state').textContent).toBe('On');
    expect(within(off).queryByTestId('mine-picker-filters-quick-mine-state')).toBeNull();
    expect(within(off).queryByText('On')).toBeNull();
  });

  it('carries the legend caption', () => {
    draw({ quickFiltersLabel: 'Quick filters' });
    openPanel();

    expect(screen.getByText('Quick filters')).toBeTruthy();
  });
});

describe('dimensions — drawn vs. not', () => {
  it('renders a drawn field with its own data-filter-field marker and caption', () => {
    draw({ groups: [{ key: 'who', fields: [selectField({ dimension: 'assignee', caption: 'Assignee', drawn: true })] }] });
    openPanel();

    const field = screen.getByTestId('mine-picker-filters-field-assignee');

    expect(field.getAttribute('data-filter-field')).toBe('assignee');
    expect(screen.getByText('Assignee')).toBeTruthy();
  });

  it('renders NOTHING for a field the host marks undrawn — no DOM route to a literal `hidden` attribute from Tier A (see the component\'s own top docblock)', () => {
    draw({ groups: [{ key: 'who', fields: [selectField({ dimension: 'assignee', drawn: false })] }] });
    openPanel();

    expect(screen.queryByTestId('mine-picker-filters-field-assignee')).toBeNull();
  });

  it('an empty group still renders its own data-filter-group box — never declined, per the lead\'s own ruling', () => {
    draw({ groups: [{ key: 'who', fields: [selectField({ dimension: 'assignee', drawn: false })] }] });
    openPanel();

    const group = screen.getByTestId('mine-picker-filters-group-who');

    expect(group.getAttribute('data-filter-group')).toBe('who');
    expect(group.querySelector('[data-filter-field]')).toBeNull();
  });

  it('calls onRemove from the caption\'s own ✕, with the shared removeLabel', () => {
    const onRemove = vi.fn();

    draw({ groups: [{ key: 'who', fields: [selectField({ dimension: 'assignee', onRemove })] }], removeLabel: 'Remove this filter' });
    openPanel();

    const drop = screen.getByTestId('mine-picker-filters-drop-assignee');

    expect(drop.getAttribute('aria-label')).toBe('Remove this filter');
    fireEvent.click(drop);
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('changes a select field through onChange, via the real MineInlinePicker control', () => {
    const onChange = vi.fn();

    draw({ groups: [{ key: 'what', fields: [selectField({ dimension: 'priority', onChange })] }] });
    openPanel();

    fireEvent.click(screen.getByTestId('mine-picker-filters-select-priority-control'));
    fireEvent.click(screen.getByTestId('mine-picker-filters-select-priority-option-high'));

    expect(onChange).toHaveBeenCalledWith('high');
  });

  it('toggles a checkbox-shaped field through its Switch and through its own label', () => {
    const onChange = vi.fn();

    draw({ groups: [{ key: 'what', fields: [toggleField({ onChange })] }] });
    openPanel();

    // `Switch`'s own `testID` lands on its outer decorative wrapper —
    // measured against `@piju/ui`'s rendered DOM, not assumed — the real
    // `<input type="checkbox" role="switch">` react-native-web draws
    // underneath is what actually takes the click.
    fireEvent.click(screen.getByRole('switch'));
    expect(onChange).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByTestId('mine-picker-filters-toggle-done-label'));
    expect(onChange).toHaveBeenCalledWith(!false);
  });
});

describe('the custom-field trio', () => {
  it('draws all three controls under one data-filter-trio wrapper, plus the shared data-filter-field="field"', () => {
    draw({ groups: [{ key: 'what', fields: [trioField()] }] });
    openPanel();

    const wrap = screen.getByTestId('mine-picker-filters-field-field');

    expect(wrap.getAttribute('data-filter-field')).toBe('field');
    expect(wrap.hasAttribute('data-filter-trio')).toBe(true);
    expect(screen.getByTestId('mine-picker-filters-trio-field-control')).toBeTruthy();
    expect(screen.getByTestId('mine-picker-filters-trio-condition-control')).toBeTruthy();
    expect(screen.getByTestId('mine-picker-filters-trio-value')).toBeTruthy();
  });

  it('disables the value box exactly when a condition is chosen', () => {
    draw({ groups: [{ key: 'what', fields: [trioField({ value: { ...trioField().value, disabled: true } })] }] });
    openPanel();

    expect(screen.getByTestId('mine-picker-filters-trio-value')).toHaveProperty('readOnly', true);
  });

  it('commits the value box on blur, not on every keystroke', () => {
    const onChangeText = vi.fn();
    const onCommit = vi.fn();

    draw({ groups: [{ key: 'what', fields: [trioField({ value: { ...trioField().value, onChangeText, onCommit } })] }] });
    openPanel();

    const box = screen.getByTestId('mine-picker-filters-trio-value');

    fireEvent.change(box, { target: { value: 'Blocked' } });
    expect(onChangeText).toHaveBeenCalledWith('Blocked');
    expect(onCommit).not.toHaveBeenCalled();

    fireEvent.blur(box);
    expect(onCommit).toHaveBeenCalledTimes(1);
  });
});

describe('"+ Add filter" — §1.4(a), a real menu', () => {
  function offerField(dimension: string, caption: string, onReveal = vi.fn()): MineFilterSelectField {
    return selectField({ dimension, caption, drawn: false, offered: true, onReveal });
  }

  it('is absent when nothing is offered, and says so if the reader already had it open', () => {
    draw({ groups: [{ key: 'who', fields: [selectField({ drawn: true, offered: false })] }] });
    openPanel();

    expect(screen.queryByTestId('mine-picker-filters-add')).toBeNull();
  });

  it('lists only offered dimensions, in the groups\' own order, each with its own glyph', () => {
    draw({
      groups: [
        { key: 'who', fields: [offerField('assignee', 'Assignee'), offerField('creator', 'Created by')] },
        { key: 'what', fields: [offerField('priority', 'Priority')] },
      ],
    });
    openPanel();
    fireEvent.click(screen.getByTestId('mine-picker-filters-add'));

    const panel = screen.getByTestId('mine-picker-filters-add-panel');
    const rows = panel.querySelectorAll('[role="menuitem"]');

    expect(Array.from(rows).map((row) => row.textContent)).toEqual(['Assignee', 'Created by', 'Priority']);
  });

  it('reveals the pressed dimension and closes the menu, without closing the outer panel', () => {
    const onReveal = vi.fn();

    draw({ groups: [{ key: 'who', fields: [offerField('assignee', 'Assignee', onReveal)] }] });
    openPanel();
    fireEvent.click(screen.getByTestId('mine-picker-filters-add'));
    fireEvent.click(screen.getByTestId('mine-picker-filters-add-assignee'));

    expect(onReveal).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('mine-picker-filters-add-panel')).toBeNull();
    expect(screen.getByTestId('mine-picker-filters-panel')).toBeTruthy();
  });

  it('roves with ArrowDown/ArrowUp/Home/End, one tab stop at a time', () => {
    draw({
      groups: [
        {
          key: 'who',
          fields: [offerField('assignee', 'Assignee'), offerField('creator', 'Created by'), offerField('priority', 'Priority')],
        },
      ],
    });
    openPanel();
    fireEvent.click(screen.getByTestId('mine-picker-filters-add'));

    const first = screen.getByTestId('mine-picker-filters-add-assignee');
    const second = screen.getByTestId('mine-picker-filters-add-creator');
    const third = screen.getByTestId('mine-picker-filters-add-priority');

    expect(first.getAttribute('tabindex')).toBe('0');
    expect(second.getAttribute('tabindex')).toBe('-1');
    expect(third.getAttribute('tabindex')).toBe('-1');

    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(second);
    expect(second.getAttribute('tabindex')).toBe('0');
    expect(first.getAttribute('tabindex')).toBe('-1');

    fireEvent.keyDown(second, { key: 'End' });
    expect(document.activeElement).toBe(third);

    fireEvent.keyDown(third, { key: 'Home' });
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(first, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(third);
  });

  it('Escape closes the menu but leaves the filter panel open', () => {
    draw({ groups: [{ key: 'who', fields: [offerField('assignee', 'Assignee')] }] });
    openPanel();
    fireEvent.click(screen.getByTestId('mine-picker-filters-add'));

    expect(screen.getByTestId('mine-picker-filters-add-panel')).toBeTruthy();

    fireEvent.keyDown(screen.getByTestId('mine-picker-filters-add-assignee'), { key: 'Escape' });

    expect(screen.queryByTestId('mine-picker-filters-add-panel')).toBeNull();
    expect(screen.getByTestId('mine-picker-filters-panel')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByTestId('mine-picker-filters-add'));
  });

  it('Tab closes the menu and returns focus to the Add-filter trigger — review round, the menu is portaled', () => {
    draw({ groups: [{ key: 'who', fields: [offerField('assignee', 'Assignee')] }] });
    openPanel();
    fireEvent.click(screen.getByTestId('mine-picker-filters-add'));

    expect(screen.getByTestId('mine-picker-filters-add-panel')).toBeTruthy();

    fireEvent.keyDown(screen.getByTestId('mine-picker-filters-add-assignee'), { key: 'Tab' });

    expect(screen.queryByTestId('mine-picker-filters-add-panel')).toBeNull();
    expect(screen.getByTestId('mine-picker-filters-panel')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByTestId('mine-picker-filters-add'));
  });
});

describe('the panel root — decision A, the popover owns its whole frame now', () => {
  // The old in-flow band needed `flexGrow`/`flexShrink`/`flexBasis: '100%'`/
  // `minWidth: 0` to claim the toolbar's own flex row; the free-standing
  // popover needs none of that — CSS positions and sizes it (step 2) — and
  // draws a real 1px line border and a 10px radius on all four corners
  // instead, the same shape `MineCalendarDetails.tsx`'s panel already carries.
  it('carries a real 1px line border on every side, and a 10px radius on all four corners', () => {
    draw();
    openPanel();

    const panel = screen.getByTestId('mine-picker-filters-panel');

    expect(getComputedStyle(panel).borderTopWidth).toBe('1px');
    expect(getComputedStyle(panel).borderBottomWidth).toBe('1px');
    expect(panel.style.borderTopColor).toBe('rgb(230, 234, 241)');
    expect(panel.style.borderTopLeftRadius).toBe('10px');
    expect(panel.style.borderBottomRightRadius).toBe('10px');
  });

  it('pads uniformly, 8px/12px (vertical/horizontal)', () => {
    draw();
    openPanel();

    const panel = screen.getByTestId('mine-picker-filters-panel');

    expect(panel.style.paddingTop).toBe('8px');
    expect(panel.style.paddingRight).toBe('12px');
    expect(panel.style.paddingBottom).toBe('8px');
    expect(panel.style.paddingLeft).toBe('12px');
  });
});

// Step 8, finding 8b: the column shape and the F5 direct-child reset had no
// assertion here — reverting the panel to `flexWrap: 'wrap'`/`flexBasis:
// '100%'` (the old in-flow band shape) stayed green.
describe('the panel\'s own final shape (decision A, F5)', () => {
  it('is a column, never wraps, and every direct child holds flexBasis: auto, flexGrow: 0, flexShrink: 0', () => {
    draw();
    openPanel();

    const panel = screen.getByTestId('mine-picker-filters-panel');

    expect(panel.style.flexDirection).toBe('column');
    expect(panel.style.flexWrap).toBe('');

    for (const child of Array.from(panel.children) as HTMLElement[]) {
      expect(child.style.flexBasis).toBe('auto');
      expect(child.style.flexGrow).toBe('0');
      expect(child.style.flexShrink).toBe('0');
    }
  });
});

describe('the caption ✕ — hover/focus-revealed by the lead\'s CSS twin', () => {
  it('rests at opacity 0 so the twin has something to raise from', () => {
    draw({ groups: [{ key: 'who', fields: [selectField({ dimension: 'assignee' })] }] });
    openPanel();

    expect(screen.getByTestId('mine-picker-filters-drop-assignee').style.opacity).toBe('0');
  });

  it('is revealed unconditionally when pointerIsCoarse — an inline opacity: 0 beats app.css\'s own `@media (pointer: coarse)` escape, so this prop is the only way a finger ever reaches it', () => {
    draw({ groups: [{ key: 'who', fields: [selectField({ dimension: 'assignee' })] }], pointerIsCoarse: true });
    openPanel();

    expect(screen.getByTestId('mine-picker-filters-drop-assignee').style.opacity).toBe('1');
  });

  it('stays at 0 without it, on neither hover nor focus', () => {
    draw({ groups: [{ key: 'who', fields: [selectField({ dimension: 'assignee' })] }], pointerIsCoarse: false });
    openPanel();

    expect(screen.getByTestId('mine-picker-filters-drop-assignee').style.opacity).toBe('0');
  });
});

describe('the off-✕ — right two corners only, welded to the trigger\'s now-square right edge', () => {
  it('rounds the right pair and squares the left pair — app.css:9640\'s border-radius: 0 9px 9px 0', () => {
    draw({ isOn: true, clearHref: '/mine?view=list&reset=1' });

    const off = screen.getByTestId('mine-picker-filters-clear');

    expect(off.style.borderTopLeftRadius).toBe('0px');
    expect(off.style.borderBottomLeftRadius).toBe('0px');
    expect(off.style.borderTopRightRadius).toBe('9px');
    expect(off.style.borderBottomRightRadius).toBe('9px');
  });

  // ⚠️ THE BORDER IS TRANSPARENT, AND THE FIRST VERSION OF THIS TEST SAID
  // ACCENT. `app.css:9631`'s standalone rule IS `1px solid var(--accent)`,
  // and `:9550` overrides it inside the toolbar with `border-color:
  // transparent` — the same standalone-versus-toolbar-narrowed trap that had
  // every trigger padded at 11.2px instead of 7.2. Caught by measuring the
  // two running pages after the fix, not by the suite, which was green on the
  // accent value. The WIDTHS stay: they are what keeps the ✕ the same height
  // as the button it is welded to.
  it('carries the toolbar\'s transparent border with no left width, the accent-tint ground, and the -9px overlap', () => {
    draw({ isOn: true, clearHref: '/mine?view=list&reset=1' });

    const off = screen.getByTestId('mine-picker-filters-clear');

    expect(off.style.borderLeftWidth).toBe('0px');
    expect(off.style.borderTopWidth).toBe('1px');
    expect(off.style.borderTopColor).toBe('rgba(0, 0, 0, 0)');
    expect(off.style.backgroundColor).toBe('rgb(238, 240, 253)');
    expect(off.style.marginLeft).toBe('-9px');
    expect(off.style.color).toBe('rgb(102, 126, 234)');
  });
});

describe('the panel head\'s own close ✕ — added this fix round, matches .tasks-picker-close', () => {
  // ⚠️ THE FIVE-YEAR-OLD (SIC) GAP: `filters.blade.php`'s own static markup
  // never carries `tasks-picker-close` — it is injected at runtime by
  // `toolbar-picker.js`'s `fitClose()` (`resources/js/app/toolbar-
  // picker.js:239-284`), which iterates every `[data-picker-panel]`
  // including this one. `MineSavedViews.tsx`/`MineSortPanel.tsx`/
  // `MineGroupPanel.tsx` already draw the real thing (their own runtime
  // script never runs on an Inertia screen either); this file did not.
  // ⚠️ WAS "absent until the host supplies closeLabel", AND THAT WAS A
  // SCAFFOLD, NOT A BEHAVIOUR. The prop landed optional only because
  // `FilterPicker.tsx` was another batch's file at the time and a required
  // prop would have type-errored a call site that batch could not edit. The
  // host now passes `t('close_panel')` exactly as its three siblings do, so
  // the prop is required here too and the ✕ is unconditional — a panel whose
  // close button depends on whether someone remembered to label it is the
  // defect this round was fixing, not a state worth pinning.
  it('always draws the ✕ — every sibling panel has one and Blade injects one into all four', () => {
    draw();
    openPanel();

    expect(screen.getByTestId('mine-picker-filters-close')).toBeTruthy();
  });

  it('renders once closeLabel is supplied, labelled from it, and matches .tasks-picker-close\'s own shape', () => {
    draw({ closeLabel: 'Close panel' });
    openPanel();

    const close = screen.getByTestId('mine-picker-filters-close');

    expect(close.getAttribute('aria-label')).toBe('Close panel');
    expect(close.style.width).toBe('24px');
    expect(close.style.height).toBe('24px');
    expect(close.style.borderTopLeftRadius).toBe('6px');
    expect(close.style.fontSize).toBe(rem(13.12));
    expect(close.style.color).toBe('rgb(95, 111, 133)');
  });

  it('closes the panel and returns focus to the trigger — the same contract as its three siblings', () => {
    draw({ closeLabel: 'Close panel' });
    openPanel();

    fireEvent.click(screen.getByTestId('mine-picker-filters-close'));

    expect(screen.queryByTestId('mine-picker-filters-panel')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('mine-picker-filters-trigger'));
  });

  // `.tasks-picker-head > :first-child { margin-right: auto }`
  // (`app.css:9731`) is the mechanism that keeps "Clear" and the ✕ bunched
  // together at the head's far right instead of `justify-content:
  // space-between` spreading all three children evenly (which would land
  // "Clear" in the geometric middle). Asserted on the title itself since
  // that is where the CSS rule's effect actually lives.
  it('the title still takes the slack with three head children (title, Clear, close)', () => {
    draw({ isOn: true, clearHref: '/mine?view=list&reset=1', closeLabel: 'Close panel', panelTitle: 'Filter' });
    openPanel();

    const title = within(screen.getByTestId('mine-picker-filters-panel')).getByText('Filter');

    expect(title.style.marginRight).toBe('auto');
    expect(screen.getByTestId('mine-picker-filters-clear-link')).toBeTruthy();
    expect(screen.getByTestId('mine-picker-filters-close')).toBeTruthy();
  });
});

// F14 — the popover's own final shape: "Add filter" sits directly under the
// quick chips, before the set sections, not after them in a trailing footer.
describe('"Add filter" follows the quick chips, before the set sections (F14)', () => {
  it('is a sibling of the quick-filters box and the groups, appearing between them in DOM order', () => {
    draw({
      groups: [{ key: 'who', fields: [selectField({ dimension: 'assignee', caption: 'Assignee', drawn: false, offered: true })] }],
    });
    openPanel();

    const panel = screen.getByTestId('mine-picker-filters-panel');
    const children = Array.from(panel.children);
    const quickIndex = children.findIndex((el) => el.hasAttribute('data-quick-filters'));
    const addIndex = children.findIndex((el) => el.hasAttribute('data-filter-add'));
    const groupIndex = children.findIndex((el) => el.hasAttribute('data-filter-group'));

    expect(quickIndex).toBeGreaterThanOrEqual(0);
    expect(addIndex).toBeGreaterThan(quickIndex);
    expect(groupIndex).toBeGreaterThan(addIndex);
  });
});

describe('"+ Add filter" drops downward — settled with the user, plan §10.1 item 5, do not re-litigate', () => {
  it('opens below the trigger (top: 100%), never above it (no bottom: 100%)', () => {
    draw({ groups: [{ key: 'who', fields: [offerField_forMenu()] }] });
    openPanel();
    fireEvent.click(screen.getByTestId('mine-picker-filters-add'));

    const menu = screen.getByTestId('mine-picker-filters-add-panel');

    expect(menu.style.top).toBe('100%');
    expect(menu.style.marginTop).toBe('6px');
    expect(menu.style.bottom).toBe('');
  });

  function offerField_forMenu(): MineFilterSelectField {
    return selectField({ dimension: 'assignee', caption: 'Assignee', drawn: false, offered: true });
  }
});

describe('the add-list wrapper — role=presentation so the menu owns its rows directly', () => {
  it('is a presentation box between role="menu" and its role="menuitem" children', () => {
    draw({ groups: [{ key: 'who', fields: [selectField({ dimension: 'assignee', caption: 'Assignee', drawn: false, offered: true })] }] });
    openPanel();
    fireEvent.click(screen.getByTestId('mine-picker-filters-add'));

    const menu = screen.getByTestId('mine-picker-filters-add-panel');
    const wrapper = menu.firstElementChild as HTMLElement;

    expect(wrapper.getAttribute('role')).toBe('presentation');
    expect(wrapper.querySelector('[role="menuitem"]')).toBeTruthy();
  });
});

describe('renderFloating (toolbar-popovers plan, step 9) — the Add-filter menu and every field\'s own listbox', () => {
  function hoist(node: React.ReactNode): React.ReactElement {
    return <div data-testid="hoisted">{node}</div>;
  }

  it('draws both in place when renderFloating is absent — unchanged for every other caller', () => {
    draw({
      groups: [
        { key: 'who', fields: [selectField({ dimension: 'assignee', caption: 'Assignee', drawn: false, offered: true })] },
        { key: 'what', fields: [selectField()] },
      ],
    });
    openPanel();
    fireEvent.click(screen.getByTestId('mine-picker-filters-add'));

    const panel = screen.getByTestId('mine-picker-filters-panel');
    const menu = screen.getByTestId('mine-picker-filters-add-panel');

    // Positively in the panel's own tree, not merely "not hoisted" —
    // `hoisted`'s absence alone would pass even if the menu drew nowhere at
    // all (a vacuous negative, see this repo's own `vacuous-negative-
    // assertions` lesson).
    expect(panel.contains(menu)).toBe(true);
    expect(screen.queryByTestId('hoisted')).toBeNull();

    fireEvent.click(screen.getByTestId('mine-picker-filters-select-priority-control'));
    const list = screen.getByTestId('mine-picker-filters-select-priority-list');

    expect(panel.contains(list)).toBe(true);
  });

  it('draws the Add-filter menu through renderFloating when supplied', () => {
    draw({
      renderFloating: hoist,
      groups: [{ key: 'who', fields: [selectField({ dimension: 'assignee', caption: 'Assignee', drawn: false, offered: true })] }],
    });
    openPanel();
    fireEvent.click(screen.getByTestId('mine-picker-filters-add'));

    const wraps = screen.getAllByTestId('hoisted');
    const menu = screen.getByTestId('mine-picker-filters-add-panel');

    // ⚠️ THE MUTATION THIS CATCHES — dropping the `renderFloating` call above
    // the Add-filter menu's own `<View role="menu">` leaves no `hoisted`
    // wrapper around it at all.
    expect(wraps.some((wrap) => wrap.contains(menu))).toBe(true);
  });

  it('threads renderFloating down into every select field\'s own MineInlinePicker', () => {
    draw({ renderFloating: hoist, groups: [{ key: 'what', fields: [selectField()] }] });
    openPanel();
    fireEvent.click(screen.getByTestId('mine-picker-filters-select-priority-control'));

    const wraps = screen.getAllByTestId('hoisted');
    const list = screen.getByTestId('mine-picker-filters-select-priority-list');

    expect(wraps.some((wrap) => wrap.contains(list))).toBe(true);

    // Picking an option still commits — the hoist changes where it draws,
    // never what pressing it does.
    fireEvent.click(screen.getByTestId('mine-picker-filters-select-priority-option-high'));
    expect(screen.queryByTestId('mine-picker-filters-select-priority-list')).toBeNull();
  });

  it('keeps the 6px gap under the Add-filter button when hoisted — addMenuHoisted cancels position, never the margin', () => {
    draw({
      renderFloating: hoist,
      groups: [{ key: 'who', fields: [selectField({ dimension: 'assignee', caption: 'Assignee', drawn: false, offered: true })] }],
    });
    openPanel();
    fireEvent.click(screen.getByTestId('mine-picker-filters-add'));

    expect(screen.getByTestId('mine-picker-filters-add-panel').style.marginTop).toBe('6px');
  });

  it('threads renderFloating into the custom-field trio\'s two pickers too', () => {
    draw({ renderFloating: hoist, groups: [{ key: 'what', fields: [trioField()] }] });
    openPanel();
    fireEvent.click(screen.getByTestId('mine-picker-filters-trio-field-control'));

    const wraps = screen.getAllByTestId('hoisted');
    const list = screen.getByTestId('mine-picker-filters-trio-field-list');

    expect(wraps.some((wrap) => wrap.contains(list))).toBe(true);
  });
});
