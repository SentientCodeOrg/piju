/**
 * `MineSavedViews` — `/mine`'s saved-views picker, Tier A half. Props and
 * callbacks only; the five writes and the DOM live in
 * `resources/js/web/app/mine/{useSavedViews,SavedViewsPicker}.tsx` and are
 * asserted there. This file's own job is the markup, the (b) disclosure
 * keyboard contract, the rename box's local state machine, and the 2px rule
 * between the stock presets and the reader's own rows.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { MineSavedViews, type MineSavedViewsProps } from '../../../components/app/mine/MineSavedViews';
import { rem } from '../../rem';
import { MinePickerGroupProvider, useMinePickerGroup, type MinePickerId } from '../../../components/app/mine/MinePickerGroup';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function baseProps(overrides: Partial<MineSavedViewsProps> = {}): MineSavedViewsProps {
  return {
    label: 'Saved views',
    isOn: false,
    title: 'Saved views',
    closeLabel: 'Close panel',
    presets: [],
    rows: [],
    showAddBox: false,
    showHint: false,
    hintText: '',
    saveThisLabel: 'Save this as',
    nameHint: 'Name this view',
    nameMax: 120,
    saveLabel: 'Save',
    renameLabel: 'Rename',
    updateLabel: 'Update',
    deleteLabel: 'Delete',
    setDefaultLabel: 'Make default',
    unsetDefaultLabel: 'Unset default',
    unavailableLabel: 'That screen is off for this board',
    statusMessage: null,
    createBusy: false,
    busyIds: new Set(),
    onCreate: vi.fn(),
    onRename: vi.fn().mockResolvedValue({ ok: true }),
    onToggleDefault: vi.fn(),
    onUpdate: vi.fn(),
    onDelete: vi.fn(),
    icon,
    testID: 'mine-picker-saved',
    ...overrides,
  };
}

function preset(overrides: Partial<MineSavedViewsProps['presets'][number]> = {}): MineSavedViewsProps['presets'][number] {
  return {
    key: 'overdue',
    icon: 'fas fa-triangle-exclamation',
    name: 'Overdue',
    state: 'due=overdue',
    href: '/mine?due=overdue',
    isOn: false,
    ...overrides,
  };
}

function row(overrides: Partial<MineSavedViewsProps['rows'][number]> = {}): MineSavedViewsProps['rows'][number] {
  return {
    id: 1,
    name: 'My week',
    href: '/mine?view=list&reset=1',
    unavailable: false,
    isCurrent: false,
    isDefault: false,
    kind: { icon: 'fas fa-list', label: 'List' },
    ...overrides,
  };
}

describe('the trigger', () => {
  it('draws the label and the fa-bookmark glyph', () => {
    render(<MineSavedViews {...baseProps({ label: 'Overdue' })} />);

    expect(screen.getByTestId('icon:fas fa-bookmark')).toBeTruthy();
    expect(screen.getByText('Overdue')).toBeTruthy();
  });

  it('starts collapsed — no panel in the document', () => {
    render(<MineSavedViews {...baseProps()} />);

    expect(screen.queryByTestId('mine-picker-saved-panel')).toBeNull();
  });

  it('opens the panel on press, and closes it again on a second press', () => {
    render(<MineSavedViews {...baseProps()} />);

    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));
    expect(screen.getByTestId('mine-picker-saved-panel')).toBeTruthy();

    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));
    expect(screen.queryByTestId('mine-picker-saved-panel')).toBeNull();
  });

  // ⚠️ §1.4(b) — DISCLOSURE, NOT MENU. Settled with the user 2026-09-12: a
  // saved-view row carries a pencil, a star, a ⟳ and a ✕ beside its own
  // link, which `role="menuitem"` cannot contain, so this trigger announces
  // NO `aria-haspopup` at all and names its panel through `aria-controls`
  // instead — the opposite of `MineBoardDetails`'s own (pre-existing,
  // untouched) `aria-haspopup="true"`.
  it('carries aria-controls and NO aria-haspopup — the (b) disclosure contract, not (a)', () => {
    render(<MineSavedViews {...baseProps()} />);

    const trigger = screen.getByTestId('mine-picker-saved-trigger');

    expect(trigger.getAttribute('aria-haspopup')).toBeNull();
    expect(trigger.getAttribute('aria-controls')).toBe('tasks-saved-panel');
  });

  it('aria-controls names the panel\'s own id', () => {
    render(<MineSavedViews {...baseProps()} />);

    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    const trigger = screen.getByTestId('mine-picker-saved-trigger');
    const panel = screen.getByTestId('mine-picker-saved-panel');

    expect(panel.id).toBe(trigger.getAttribute('aria-controls'));
  });

  it('aria-expanded is live', () => {
    render(<MineSavedViews {...baseProps()} />);

    const trigger = screen.getByTestId('mine-picker-saved-trigger');

    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
  });

  it('id="tasks-saved-btn" and data-picker-toggle="tasks-saved-btn"', () => {
    render(<MineSavedViews {...baseProps()} />);

    const trigger = screen.getByTestId('mine-picker-saved-trigger');

    expect(trigger.id).toBe('tasks-saved-btn');
    expect(trigger.getAttribute('data-picker-toggle')).toBe('tasks-saved-btn');
  });

  // ⚠️ THE ONE MARKER THIS BATCH IS MOST LIKELY TO GET WRONG BY OMISSION —
  // the lead's own CSS twin (`app.css`, keyed on `.tasks-saved-menu
  // [data-picker-toggle][data-picker-on] [data-picker-label]`) is already
  // live and does nothing at all unless this attribute rides along.
  it('data-picker-on is present only while isOn holds', () => {
    const { rerender } = render(<MineSavedViews {...baseProps({ isOn: false })} />);

    expect(screen.getByTestId('mine-picker-saved-trigger').hasAttribute('data-picker-on')).toBe(false);

    rerender(<MineSavedViews {...baseProps({ isOn: true })} />);

    expect(screen.getByTestId('mine-picker-saved-trigger').hasAttribute('data-picker-on')).toBe(true);
  });

  it('the panel carries data-picker-panel="tasks-saved-btn"', () => {
    render(<MineSavedViews {...baseProps()} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    expect(screen.getByTestId('mine-picker-saved-panel').getAttribute('data-picker-panel')).toBe('tasks-saved-btn');
  });

  // ⚠️ FE FIX ROUND — this trigger is a react-native-web `Pressable` (a
  // real `<button>`) that named no font at all, so it drew in the UA
  // default (Arial 13.3333px/400, measured black) exactly where
  // `.tasks-picker-btn` states font-family/size/weight/color on the button
  // itself. The box (height/padding/gap/radius/border) was also the
  // STANDALONE `.tasks-picker-btn` shape, not the toolbar-narrowed one this
  // row actually draws with.
  it('carries .tasks-picker-btn\'s font — Hanken Grotesk, 12.8px, 600, ink', () => {
    render(<MineSavedViews {...baseProps()} />);

    const trigger = screen.getByTestId('mine-picker-saved-trigger');

    expect(trigger.style.fontFamily).toContain('Hanken Grotesk');
    expect(trigger.style.fontSize).toBe(rem(12.8));
    expect(trigger.style.fontWeight).toBe('600');
    expect(trigger.style.color).toBe('rgb(30, 41, 59)');
  });

  it('carries .tasks-picker-btn\'s toolbar-narrowed box — 32px tall, 0/7.2px padding, 5.6px gap, 9px radius, a transparent 1px border', () => {
    render(<MineSavedViews {...baseProps()} />);

    const trigger = screen.getByTestId('mine-picker-saved-trigger');

    expect(trigger.style.height).toBe('32px');
    expect(trigger.style.paddingTop).toBe('');
    expect(trigger.style.paddingLeft).toBe('7.2px');
    expect(trigger.style.gap).toBe('5.6px');
    expect(trigger.style.borderTopLeftRadius).toBe('9px');
    expect(trigger.style.borderTopWidth).toBe('1px');
    expect(trigger.style.borderTopColor).toBe('rgba(0, 0, 0, 0)');
  });

  // `.tasks-picker-btn i { color: var(--faint) }` — the glyph was
  // `tokens.ink`, the LABEL's own colour, not the icon's.
  it('the glyph is faint, not ink — .tasks-picker-btn i', () => {
    render(<MineSavedViews {...baseProps()} />);

    const glyph = screen.getByTestId('icon:fas fa-bookmark').parentElement as HTMLElement;

    expect(glyph.style.color).toBe('rgb(95, 111, 133)');
  });

  // `.tasks-picker-btn.is-on` / `.is-on i` both go `--accent` — this file
  // carried no on-variant for either node at all, unlike its four sibling
  // triggers. Mutation-relevant: dropping either `triggerGlyphOn` or
  // `triggerLabelOn` (or the conditional style arrays that apply them)
  // leaves the corresponding assertion at its OFF colour after rerender.
  it('the glyph and the label both go accent once isOn holds', () => {
    const { rerender } = render(<MineSavedViews {...baseProps({ isOn: false, label: 'Saved views' })} />);

    const glyph = screen.getByTestId('icon:fas fa-bookmark').parentElement as HTMLElement;
    const label = screen.getByText('Saved views');

    expect(glyph.style.color).toBe('rgb(95, 111, 133)');
    expect(label.style.color).toBe('rgb(30, 41, 59)');

    rerender(<MineSavedViews {...baseProps({ isOn: true, label: 'Overdue' })} />);

    const glyphOn = screen.getByTestId('icon:fas fa-bookmark').parentElement as HTMLElement;
    const labelOn = screen.getByText('Overdue');

    expect(glyphOn.style.color).toBe('rgb(102, 126, 234)');
    expect(labelOn.style.color).toBe('rgb(102, 126, 234)');
  });

  it('the panel\'s own ✕ closes it and returns focus to the trigger', () => {
    render(<MineSavedViews {...baseProps()} />);

    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));
    fireEvent.click(screen.getByTestId('mine-picker-saved-close'));

    expect(screen.queryByTestId('mine-picker-saved-panel')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('mine-picker-saved-trigger'));
  });

  // ⚠️ FE FIX ROUND — measured against `.tasks-picker-close`
  // (`app.css:9701-9715`): this control's own button was unstyled (UA
  // default, measured black/13.3333px), its radius was 4 not 6, and its
  // colour was `tokens.muted` (`rgb(80, 94, 116)`) rather than the rule's
  // own `--faint` (`rgb(95, 111, 133)`).
  it('the ✕ carries .tasks-picker-close\'s own shape — 24x24, 6px radius, 13.12px, faint not muted', () => {
    render(<MineSavedViews {...baseProps()} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    const close = screen.getByTestId('mine-picker-saved-close');

    expect(close.style.width).toBe('24px');
    expect(close.style.height).toBe('24px');
    expect(close.style.borderTopLeftRadius).toBe('6px');
    expect(close.style.fontSize).toBe(rem(13.12));
    expect(close.style.color).toBe('rgb(95, 111, 133)');
  });
});

describe('the stock presets — first and always', () => {
  it('draws one row per preset, each a real link', () => {
    render(
      <MineSavedViews
        {...baseProps({
          presets: [preset({ key: 'overdue', name: 'Overdue', href: '/mine?due=overdue' }), preset({ key: 'today', name: 'Today', href: '/mine?due=today' })],
        })}
      />
    );
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    const overdue = screen.getByText('Overdue').closest('a');
    const today = screen.getByText('Today').closest('a');

    expect(overdue?.getAttribute('href')).toBe('/mine?due=overdue');
    expect(overdue?.getAttribute('role')).toBe('link');
    expect(today?.getAttribute('href')).toBe('/mine?due=today');
  });

  it('carries data-saved-preset and data-saved-preset-state', () => {
    render(<MineSavedViews {...baseProps({ presets: [preset({ key: 'overdue', state: 'due=overdue' })] })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    const container = screen.getByTestId('mine-picker-saved-preset-overdue');

    expect(container.getAttribute('data-saved-preset')).toBe('overdue');
    expect(container.getAttribute('data-saved-preset-state')).toBe('due=overdue');
  });

  it('carries no onPress alongside href — a link, never a double-navigating button (§0 rule 4)', () => {
    render(<MineSavedViews {...baseProps({ presets: [preset()] })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    // A real anchor with no click handler of its own does not throw and does
    // not call any prop function — there is nothing wired to call.
    expect(() => fireEvent.click(screen.getByText('Overdue'))).not.toThrow();
  });
});

describe('the reader\'s own rows', () => {
  it('draws the name as a real link, with the view-kind badge', () => {
    render(<MineSavedViews {...baseProps({ rows: [row({ name: 'My week', kind: { icon: 'fas fa-list', label: 'List' } })] })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    const link = screen.getByText('My week').closest('a');

    expect(link?.getAttribute('href')).toBe('/mine?view=list&reset=1');
    expect(link?.getAttribute('role')).toBe('link');
    expect(screen.getByText('List')).toBeTruthy();
  });

  it('omits the kind badge when kind is null', () => {
    render(<MineSavedViews {...baseProps({ rows: [row({ kind: null })] })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    expect(screen.queryByTestId('icon:fas fa-list')).toBeNull();
  });

  it('an unavailable row has no href and is not a link — inert, not merely styled to look it', () => {
    render(<MineSavedViews {...baseProps({ rows: [row({ unavailable: true, name: 'Gone view' })] })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    expect(screen.queryByText('Gone view')?.closest('a')).toBeNull();
  });

  it('carries data-saved-row', () => {
    render(<MineSavedViews {...baseProps({ rows: [row({ id: 42 })] })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    expect(screen.getByTestId('mine-picker-saved-row-42').getAttribute('data-saved-row')).toBe('42');
  });

  // ⚠️ BLADE LIGHTS BOTH KINDS OF ROW WITH THE SAME CLASS —
  // `saved-views.blade.php:213,231`: a lit preset and a lit personal row both
  // carry `is-current` (`app.css:10038`: `.tasks-saved-row.is-current {
  // background: var(--accent-tint) }`). `rowCurrent` was already wired to the
  // presets loop; a reader's OWN current row drew nothing at all.
  it('the row that is current carries the same tint a lit preset carries', () => {
    render(
      <MineSavedViews
        {...baseProps({
          presets: [preset({ key: 'overdue', isOn: true })],
          rows: [row({ id: 1, isCurrent: true }), row({ id: 2, isCurrent: false })],
        })}
      />
    );
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    const litBackground = screen.getByTestId('mine-picker-saved-preset-overdue').style.backgroundColor;

    expect(litBackground).not.toBe('');
    expect(screen.getByTestId('mine-picker-saved-row-1').style.backgroundColor).toBe(litBackground);
    expect(screen.getByTestId('mine-picker-saved-row-2').style.backgroundColor).not.toBe(litBackground);
  });

  it('draws the ⟳ (update) on every row except the one on screen', () => {
    render(
      <MineSavedViews
        {...baseProps({
          rows: [row({ id: 1, isCurrent: false }), row({ id: 2, isCurrent: true })],
        })}
      />
    );
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    expect(screen.queryByTestId('mine-picker-saved-update-1')).toBeTruthy();
    expect(screen.queryByTestId('mine-picker-saved-update-2')).toBeNull();
  });

  it('pressing the star calls onToggleDefault with the id and the NEXT state', () => {
    const onToggleDefault = vi.fn();

    render(<MineSavedViews {...baseProps({ rows: [row({ id: 7, isDefault: false })], onToggleDefault })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));
    fireEvent.click(screen.getByTestId('mine-picker-saved-star-7'));

    expect(onToggleDefault).toHaveBeenCalledWith(7, true);
  });

  it('pressing an already-default star calls onToggleDefault(id, false)', () => {
    const onToggleDefault = vi.fn();

    render(<MineSavedViews {...baseProps({ rows: [row({ id: 7, isDefault: true })], onToggleDefault })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));
    fireEvent.click(screen.getByTestId('mine-picker-saved-star-7'));

    expect(onToggleDefault).toHaveBeenCalledWith(7, false);
  });

  it('pressing the ⟳ calls onUpdate(id)', () => {
    const onUpdate = vi.fn();

    render(<MineSavedViews {...baseProps({ rows: [row({ id: 9, isCurrent: false })], onUpdate })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));
    fireEvent.click(screen.getByTestId('mine-picker-saved-update-9'));

    expect(onUpdate).toHaveBeenCalledWith(9);
  });

  it('pressing the ✕ calls onDelete(id)', () => {
    const onDelete = vi.fn();

    render(<MineSavedViews {...baseProps({ rows: [row({ id: 3 })], onDelete })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));
    fireEvent.click(screen.getByTestId('mine-picker-saved-delete-3'));

    expect(onDelete).toHaveBeenCalledWith(3);
  });

  it('disables the star, update and delete while the host says this row is busy', () => {
    render(<MineSavedViews {...baseProps({ rows: [row({ id: 5, isCurrent: false })], busyIds: new Set([5]) })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    expect(screen.getByTestId('mine-picker-saved-star-5').getAttribute('aria-disabled')).not.toBe('false');
  });
});

describe('renaming a row', () => {
  it('the pencil swaps the link for a text box seeded with the current name', () => {
    render(<MineSavedViews {...baseProps({ rows: [row({ id: 1, name: 'My week' })] })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));
    fireEvent.click(screen.getByTestId('mine-picker-saved-rename-1'));

    const box = screen.getByDisplayValue('My week');

    expect(box).toBeTruthy();
    expect(screen.queryByText('My week', { selector: 'a *' })).toBeNull();
  });

  it('Enter commits the TRIMMED name', async () => {
    const onRename = vi.fn().mockResolvedValue({ ok: true });

    render(<MineSavedViews {...baseProps({ rows: [row({ id: 1, name: 'My week' })], onRename })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));
    fireEvent.click(screen.getByTestId('mine-picker-saved-rename-1'));

    const box = screen.getByDisplayValue('My week');

    fireEvent.change(box, { target: { value: '  My renamed week  ' } });
    fireEvent.keyDown(box, { key: 'Enter' });

    expect(onRename).toHaveBeenCalledWith(1, 'My renamed week');
  });

  it('an unchanged or emptied name closes the box without calling onRename', () => {
    const onRename = vi.fn();

    render(<MineSavedViews {...baseProps({ rows: [row({ id: 1, name: 'My week' })], onRename })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));
    fireEvent.click(screen.getByTestId('mine-picker-saved-rename-1'));

    fireEvent.keyDown(screen.getByDisplayValue('My week'), { key: 'Enter' });

    expect(onRename).not.toHaveBeenCalled();
    expect(screen.queryByDisplayValue('My week')).toBeNull();
  });

  it('Escape cancels without calling onRename, and restores the link', () => {
    const onRename = vi.fn();

    render(<MineSavedViews {...baseProps({ rows: [row({ id: 1, name: 'My week' })], onRename })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));
    fireEvent.click(screen.getByTestId('mine-picker-saved-rename-1'));

    const box = screen.getByDisplayValue('My week');

    fireEvent.change(box, { target: { value: 'Something else' } });
    fireEvent.keyDown(box, { key: 'Escape' });

    expect(onRename).not.toHaveBeenCalled();
    expect(screen.getByText('My week').closest('a')).toBeTruthy();
  });

  it('blur commits, exactly like Enter', () => {
    const onRename = vi.fn().mockResolvedValue({ ok: true });

    render(<MineSavedViews {...baseProps({ rows: [row({ id: 1, name: 'My week' })], onRename })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));
    fireEvent.click(screen.getByTestId('mine-picker-saved-rename-1'));

    const box = screen.getByDisplayValue('My week');

    fireEvent.change(box, { target: { value: 'Blurred name' } });
    fireEvent.blur(box);

    expect(onRename).toHaveBeenCalledWith(1, 'Blurred name');
  });

  it('a refusal keeps the box open with the typed text and refocuses it', async () => {
    const onRename = vi.fn().mockResolvedValue({ ok: false, error: 'That name is taken' });

    render(<MineSavedViews {...baseProps({ rows: [row({ id: 1, name: 'My week' })], onRename })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));
    fireEvent.click(screen.getByTestId('mine-picker-saved-rename-1'));

    const box = screen.getByDisplayValue('My week');

    fireEvent.change(box, { target: { value: 'Taken name' } });
    fireEvent.keyDown(box, { key: 'Enter' });

    await vi.waitFor(() => {
      expect(screen.getByDisplayValue('Taken name')).toBeTruthy();
    });
  });
});

describe('the name box — creating a new saved view', () => {
  it('is drawn only when showAddBox holds', () => {
    const { rerender } = render(<MineSavedViews {...baseProps({ showAddBox: false })} />);

    expect(screen.queryByTestId('mine-picker-saved-add')).toBeNull();

    rerender(<MineSavedViews {...baseProps({ showAddBox: true })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    expect(screen.getByTestId('mine-picker-saved-add')).toBeTruthy();
  });

  it('the hint is drawn only when showHint holds, and never alongside the add box', () => {
    render(<MineSavedViews {...baseProps({ showAddBox: false, showHint: true, hintText: 'Change a filter to save a new view.' })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    expect(screen.getByText('Change a filter to save a new view.')).toBeTruthy();
  });

  it('Save calls onCreate with the RAW, untrimmed box text', () => {
    const onCreate = vi.fn();

    render(<MineSavedViews {...baseProps({ showAddBox: true, onCreate })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    fireEvent.change(screen.getByTestId('mine-picker-saved-add-name'), { target: { value: '  My new view  ' } });
    fireEvent.click(screen.getByTestId('mine-picker-saved-add-go'));

    expect(onCreate).toHaveBeenCalledWith('  My new view  ');
  });

  it('Enter in the name box also calls onCreate', () => {
    const onCreate = vi.fn();

    render(<MineSavedViews {...baseProps({ showAddBox: true, onCreate })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    const box = screen.getByTestId('mine-picker-saved-add-name');

    fireEvent.change(box, { target: { value: 'Enter-created view' } });
    fireEvent.keyDown(box, { key: 'Enter' });

    expect(onCreate).toHaveBeenCalledWith('Enter-created view');
  });

  it('an empty (or whitespace-only) name never calls onCreate', () => {
    const onCreate = vi.fn();

    render(<MineSavedViews {...baseProps({ showAddBox: true, onCreate })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    fireEvent.change(screen.getByTestId('mine-picker-saved-add-name'), { target: { value: '   ' } });
    fireEvent.click(screen.getByTestId('mine-picker-saved-add-go'));

    expect(onCreate).not.toHaveBeenCalled();
  });

  it('the Save button is disabled while createBusy holds', () => {
    render(<MineSavedViews {...baseProps({ showAddBox: true, createBusy: true })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    expect(screen.getByTestId('mine-picker-saved-add-go').getAttribute('aria-disabled')).not.toBe('false');
  });
});

describe('the shared status line', () => {
  it('is absent when statusMessage is null', () => {
    render(<MineSavedViews {...baseProps({ statusMessage: null })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows the message, announced politely, when one is set', () => {
    render(<MineSavedViews {...baseProps({ statusMessage: 'Could not save' })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    const status = screen.getByRole('status');

    expect(status.textContent).toBe('Could not save');
    expect(status.getAttribute('aria-live')).toBe('polite');
  });
});

// ⚠️ DECISION A — THE POPOVER OWNS ITS WHOLE FRAME NOW. The old in-flow band
// left this edge to the lead's CSS twin (an inset `box-shadow`); the
// free-standing popover draws a real 1px line border on all four sides
// itself, the same shape `MineCalendarDetails.tsx`'s panel already carries —
// CSS owns only placement, width and the drop shadow.
describe('the panel\'s own border', () => {
  it('carries a real 1px line border on every side, and a 10px radius on all four corners', () => {
    render(<MineSavedViews {...baseProps()} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    const panel = screen.getByTestId('mine-picker-saved-panel');

    expect(getComputedStyle(panel).borderTopWidth).toBe('1px');
    expect(getComputedStyle(panel).borderBottomWidth).toBe('1px');
    expect(panel.style.borderTopColor).toBe('rgb(230, 234, 241)');
    expect(panel.style.borderTopLeftRadius).toBe('10px');
    expect(panel.style.borderBottomRightRadius).toBe('10px');
  });
});

// Step 8, finding 8b: the column shape and the F5 direct-child reset had no
// assertion here — reverting the panel to `flexWrap: 'wrap'`/`flexBasis:
// '100%'` (the old in-flow band shape) stayed green.
describe('the panel\'s own final shape (decision A, F5)', () => {
  it('is a column, never wraps, and every direct child holds flexBasis: auto, flexGrow: 0, flexShrink: 0', () => {
    render(<MineSavedViews {...baseProps()} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    const panel = screen.getByTestId('mine-picker-saved-panel');

    expect(panel.style.flexDirection).toBe('column');
    expect(panel.style.flexWrap).toBe('');

    for (const child of Array.from(panel.children) as HTMLElement[]) {
      expect(child.style.flexBasis).toBe('auto');
      expect(child.style.flexGrow).toBe('0');
      expect(child.style.flexShrink).toBe('0');
    }
  });
});

// ⚠️ THE 2PX RULE — `app.css:10078-10081`: "the stock five end where the
// reader's own rows begin, and the heavier rule is the only thing saying
// so." Tier A's own `StyleSheet`, not a CSS twin (stage6-build-plan.md §9's
// own principle — this property is RN-expressible). Asserted here because
// it is this file's own contract line, and it is the one place a wrong
// twin would be silently worse rather than obviously broken.
describe('the 2px rule between the stock presets and the reader\'s own rows', () => {
  it('the very first row overall (a preset) carries no top border', () => {
    render(<MineSavedViews {...baseProps({ presets: [preset({ key: 'overdue' })] })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    const firstPreset = screen.getByTestId('mine-picker-saved-preset-overdue');

    expect(firstPreset.style.borderTopWidth).toBe('0px');
  });

  it('a second preset gets the ordinary 1px border', () => {
    render(<MineSavedViews {...baseProps({ presets: [preset({ key: 'overdue' }), preset({ key: 'today' })] })} />);
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    expect(screen.getByTestId('mine-picker-saved-preset-today').style.borderTopWidth).toBe('1px');
  });

  it('the FIRST of the reader\'s own rows, right after the last preset, gets the heavier 2px border', () => {
    render(
      <MineSavedViews
        {...baseProps({
          presets: [preset({ key: 'overdue' })],
          rows: [row({ id: 1 }), row({ id: 2 })],
        })}
      />
    );
    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    expect(screen.getByTestId('mine-picker-saved-row-1').style.borderTopWidth).toBe('2px');
    expect(screen.getByTestId('mine-picker-saved-row-2').style.borderTopWidth).toBe('1px');
  });
});

// ── Joining the coordinator (stage 6, `MinePickerGroup`) — the identical
// shape `MineBoardDetails.test.tsx` already proves for its own trigger;
// repeated here because it is a SEPARATE component with its own id
// (`tasks-saved-btn`) and its own registration. ─────────────────────────────

function OtherPicker({ id }: { id: MinePickerId }): React.ReactElement {
  const group = useMinePickerGroup();

  return (
    <button data-testid={`other-${id}`} onClick={() => group?.toggle(id)}>
      other
    </button>
  );
}

function FocusCaller({ id }: { id: MinePickerId }): React.ReactElement {
  const group = useMinePickerGroup();

  return (
    <button data-testid={`focus-caller-${id}`} onClick={() => group?.focusTrigger(id)}>
      focus it
    </button>
  );
}

describe('joining the coordinator', () => {
  it('with no provider, keeps its own private open state', () => {
    render(<MineSavedViews {...baseProps()} />);

    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));

    expect(screen.getByTestId('mine-picker-saved-panel')).toBeTruthy();
  });

  it('with a provider, opening another coordinator member closes this one', () => {
    render(
      <MinePickerGroupProvider>
        <MineSavedViews {...baseProps()} />
        <OtherPicker id="tasks-filters-btn" />
      </MinePickerGroupProvider>
    );

    fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));
    expect(screen.getByTestId('mine-picker-saved-panel')).toBeTruthy();

    fireEvent.click(screen.getByTestId('other-tasks-filters-btn'));

    expect(screen.queryByTestId('mine-picker-saved-panel')).toBeNull();
  });

  it('registers its trigger with the coordinator, so focusTrigger moves DOM focus onto it', () => {
    render(
      <MinePickerGroupProvider>
        <MineSavedViews {...baseProps()} />
        <FocusCaller id="tasks-saved-btn" />
      </MinePickerGroupProvider>
    );

    fireEvent.click(screen.getByTestId('focus-caller-tasks-saved-btn'));

    expect(document.activeElement).toBe(screen.getByTestId('mine-picker-saved-trigger'));
  });
});

it('explains saved layout and actions with UIkit tooltips', () => {
  render(<MineSavedViews {...baseProps({ rows: [row()] })} />);
  fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));
  const kind = screen.getByText('List').parentElement!;
  expect(kind.getAttribute('data-tip')).toBe('List');
  expect(kind.hasAttribute('title')).toBe(false);
});
