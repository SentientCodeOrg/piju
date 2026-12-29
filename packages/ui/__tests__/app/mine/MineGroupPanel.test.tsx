/**
 * `MineGroupPanel` — `/mine`'s grouping picker, Tier A half. Structurally
 * `MineColumnMenu.tsx` (dev-docs/vanilla-maps/stage6-build-plan.md §2.1): a
 * menu of one-choice rows, `role="menu"`/`"menuitem"`, roving
 * `ArrowDown`/`ArrowUp`/`Home`/`End`, focus-first-on-open — copied from
 * `MineColumnMenu.tsx:155-210`, "the only menu in the tree that implements
 * Home/End". The wire mapping and the anchor-click delegation live in
 * `resources/js/web/app/mine/GroupPicker.tsx` and are asserted there.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { MineGroupPanel, type MineGroupPanelOption, type MineGroupPanelProps } from '../../../components/app/mine/MineGroupPanel';
import { rem } from '../../rem';
import { MinePickerGroupProvider, useMinePickerGroup, type MinePickerId } from '../../../components/app/mine/MinePickerGroup';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function option(overrides: Partial<MineGroupPanelOption> = {}): MineGroupPanelOption {
  return {
    key: 'due',
    name: 'Deadline',
    icon: 'fas fa-calendar-day',
    href: '/mine?group=due',
    isCurrent: false,
    ...overrides,
  };
}

function baseProps(overrides: Partial<MineGroupPanelProps> = {}): MineGroupPanelProps {
  return {
    label: 'Group',
    triggerIcon: 'fas fa-diagram-project',
    title: 'Group',
    options: [],
    clearLabel: 'clear_grouping',
    closeLabel: 'Close panel',
    icon,
    testID: 'mine-picker-group',
    ...overrides,
  };
}

function open(): void {
  fireEvent.click(screen.getByTestId('mine-picker-group-trigger'));
}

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

describe('the trigger', () => {
  it('draws the label and the given trigger icon', () => {
    render(<MineGroupPanel {...baseProps({ label: 'Deadline', triggerIcon: 'fas fa-calendar-day' })} />);

    expect(screen.getByTestId('icon:fas fa-calendar-day')).toBeTruthy();
    expect(screen.getByText('Deadline')).toBeTruthy();
  });

  it('starts collapsed', () => {
    render(<MineGroupPanel {...baseProps()} />);

    expect(screen.queryByTestId('mine-picker-group-panel')).toBeNull();
  });

  it('opens on press, closes again on a second press', () => {
    render(<MineGroupPanel {...baseProps()} />);

    open();
    expect(screen.getByTestId('mine-picker-group-panel')).toBeTruthy();

    open();
    expect(screen.queryByTestId('mine-picker-group-panel')).toBeNull();
  });

  // §1.4(a) — MENU-SHAPED. One choice per row, nothing else on it: unlike
  // the sort/filter/saved-view disclosures, the trigger announces
  // aria-haspopup="menu".
  it('carries aria-haspopup="menu"', () => {
    render(<MineGroupPanel {...baseProps()} />);

    expect(screen.getByTestId('mine-picker-group-trigger').getAttribute('aria-haspopup')).toBe('menu');
  });

  it('aria-expanded is live', () => {
    render(<MineGroupPanel {...baseProps()} />);

    const trigger = screen.getByTestId('mine-picker-group-trigger');

    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    open();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
  });

  it('carries data-picker-toggle="tasks-group-btn", and data-picker-on only while grouped', () => {
    const { rerender } = render(<MineGroupPanel {...baseProps()} />);

    expect(screen.getByTestId('mine-picker-group-trigger').getAttribute('data-picker-toggle')).toBe('tasks-group-btn');
    expect(screen.getByTestId('mine-picker-group-trigger').hasAttribute('data-picker-on')).toBe(false);

    rerender(<MineGroupPanel {...baseProps({ clearHref: '/mine?group=' })} />);
    expect(screen.getByTestId('mine-picker-group-trigger').getAttribute('data-picker-on')).toBe('');
  });

  it('does not close on Escape itself — no local handler answers it', () => {
    render(<MineGroupPanel {...baseProps({ options: [option({ key: 'due', isCurrent: false })] })} />);
    open();

    fireEvent.keyDown(screen.getByTestId('mine-picker-group-option-due'), { key: 'Escape' });

    expect(screen.getByTestId('mine-picker-group-panel')).toBeTruthy();
  });

  // ⚠️ DEFECT 4 — welds to the clear ✕, matching app.css's
  // `.tasks-picker:has(.tasks-picker-off) .tasks-picker-btn { border-radius:
  // 9px 0 0 9px }`, which has no CSS twin and would lose to this file's own
  // inline style even if it did (`StyleSheet.create` is the identity
  // function).
  it('the trigger\'s right corners flatten once grouped by something other than sections, and stay rounded otherwise', () => {
    const { rerender } = render(<MineGroupPanel {...baseProps()} />);

    let trigger = screen.getByTestId('mine-picker-group-trigger');

    expect(getComputedStyle(trigger).borderTopRightRadius).not.toBe('0px');
    expect(getComputedStyle(trigger).borderBottomRightRadius).not.toBe('0px');

    rerender(<MineGroupPanel {...baseProps({ clearHref: '/mine?group=' })} />);
    trigger = screen.getByTestId('mine-picker-group-trigger');

    expect(getComputedStyle(trigger).borderTopRightRadius).toBe('0px');
    expect(getComputedStyle(trigger).borderBottomRightRadius).toBe('0px');
  });
});

// ⚠️ FE FIX ROUND — the trigger is a react-native-web `Pressable` (a real
// `<button>`) that named no font at all; the button fell to the UA default
// (Arial 13.3333px/400, measured black) exactly where Blade's
// `.tasks-picker-btn` states font-family/size/weight/color directly on the
// button.
describe('the trigger\'s own font and colour', () => {
  it('carries .tasks-picker-btn\'s font — Hanken Grotesk, 12.8px, 600, ink', () => {
    render(<MineGroupPanel {...baseProps()} />);

    const trigger = screen.getByTestId('mine-picker-group-trigger');

    expect(trigger.style.fontFamily).toContain('Hanken Grotesk');
    expect(trigger.style.fontSize).toBe(rem(12.8));
    expect(trigger.style.fontWeight).toBe('600');
    expect(trigger.style.color).toBe('rgb(30, 41, 59)');
  });

  // `.tasks-picker-btn.is-on { color: var(--accent) }` — stated on the
  // trigger itself, not only on the nested label Text.
  it('the trigger\'s own colour goes accent once grouped by something other than sections', () => {
    const { rerender } = render(<MineGroupPanel {...baseProps()} />);

    expect(screen.getByTestId('mine-picker-group-trigger').style.color).toBe('rgb(30, 41, 59)');

    rerender(<MineGroupPanel {...baseProps({ clearHref: '/mine?group=' })} />);

    expect(screen.getByTestId('mine-picker-group-trigger').style.color).toBe('rgb(102, 126, 234)');
  });
});

describe('the panel\'s own border — decision A, the popover owns its whole frame now', () => {
  // The old in-flow band left this edge to the lead's CSS twin (an inset
  // `box-shadow`); the free-standing popover draws a real 1px line border on
  // all four sides itself, the same shape `MineCalendarDetails.tsx`'s panel
  // already carries — CSS owns only placement, width and the drop shadow.
  it('carries a real 1px line border on every side, and a 10px radius on all four corners', () => {
    render(<MineGroupPanel {...baseProps({ options: [option()] })} />);
    open();

    const panel = screen.getByTestId('mine-picker-group-panel');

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
    render(<MineGroupPanel {...baseProps({ options: [option()] })} />);
    open();

    const panel = screen.getByTestId('mine-picker-group-panel');

    expect(panel.style.flexDirection).toBe('column');
    expect(panel.style.flexWrap).toBe('');

    for (const child of Array.from(panel.children) as HTMLElement[]) {
      expect(child.style.flexBasis).toBe('auto');
      expect(child.style.flexGrow).toBe('0');
      expect(child.style.flexShrink).toBe('0');
    }
  });
});

describe('the panel\'s own accessible name', () => {
  // ⚠️ DEFECT 6 — a `role="menu"` with no accessible name. Named from
  // `title`, the panel head's own always-on word.
  it('is named from `title`', () => {
    render(<MineGroupPanel {...baseProps({ title: 'Group', options: [option()] })} />);
    open();

    expect(screen.getByRole('menu', { name: 'Group' })).toBeTruthy();
  });
});

describe('the outside ✕ and the panel head\'s "Clear" link', () => {
  it('are both absent when clearHref is undefined — group-menu.blade.php:94\'s own gate (sections in force)', () => {
    render(<MineGroupPanel {...baseProps()} />);
    open();

    expect(screen.queryByTestId('mine-picker-group-off')).toBeNull();
    expect(screen.queryByTestId('mine-picker-group-clear')).toBeNull();
  });

  it('both appear, both carry clearHref, once grouped by something other than sections', () => {
    render(<MineGroupPanel {...baseProps({ clearHref: '/mine?group=', clearLabel: 'Back to sections' })} />);
    open();

    expect(screen.getByTestId('mine-picker-group-off').getAttribute('href')).toBe('/mine?group=');
    expect(screen.getByTestId('mine-picker-group-clear').getAttribute('href')).toBe('/mine?group=');
    expect(screen.getByTestId('mine-picker-group-off').getAttribute('data-picker-off')).toBe('tasks-group-btn');
  });
});

describe('options', () => {
  it('the panel wears role="menu"', () => {
    render(<MineGroupPanel {...baseProps({ options: [option()] })} />);
    open();

    expect(screen.getByRole('menu')).toBeTruthy();
  });

  it('a non-current option is a real anchor, role="menuitem", carrying its own href', () => {
    render(<MineGroupPanel {...baseProps({ options: [option({ key: 'due', href: '/mine?group=due' })] })} />);
    open();

    const row = screen.getByTestId('mine-picker-group-option-due');

    expect(row.getAttribute('role')).toBe('menuitem');
    expect(row.getAttribute('href')).toBe('/mine?group=due');
  });

  // group-menu.blade.php:118-119 — the row already in force is a bare
  // <span aria-current="true">, nowhere to go.
  it('the current option carries aria-current and NO href, and is not a link', () => {
    render(<MineGroupPanel {...baseProps({ options: [option({ key: 'section', isCurrent: true, href: undefined })] })} />);
    open();

    const row = screen.getByTestId('mine-picker-group-option-section');

    expect(row.getAttribute('aria-current')).toBe('true');
    expect(row.hasAttribute('href')).toBe(false);
  });

  it('clicking the current option fires nothing — it carries no onPress and no href', () => {
    render(<MineGroupPanel {...baseProps({ options: [option({ key: 'section', isCurrent: true, href: undefined })] })} />);
    open();

    // Should not throw, and the row is still there afterwards, unchanged.
    fireEvent.click(screen.getByTestId('mine-picker-group-option-section'));
    expect(screen.getByTestId('mine-picker-group-option-section')).toBeTruthy();
  });

  it('draws one row per option, current one included, in order', () => {
    render(
      <MineGroupPanel
        {...baseProps({
          options: [
            option({ key: 'section', name: 'Sections', isCurrent: true, href: undefined }),
            option({ key: 'due', name: 'Deadline' }),
            option({ key: 'assignee', name: 'Assignee', href: '/mine?group=assignee' }),
          ],
        })}
      />
    );
    open();

    expect(screen.getByText('Sections')).toBeTruthy();
    expect(screen.getByText('Deadline')).toBeTruthy();
    expect(screen.getByText('Assignee')).toBeTruthy();
  });
});

describe('roving keyboard — over the choosable (non-current) options only', () => {
  const options = [
    option({ key: 'section', name: 'Sections', isCurrent: true, href: undefined }),
    option({ key: 'due', name: 'Deadline', href: '/mine?group=due' }),
    option({ key: 'assignee', name: 'Assignee', href: '/mine?group=assignee' }),
  ];

  it('focuses the first CHOOSABLE row on open — the current row is skipped, not merely inert', () => {
    render(<MineGroupPanel {...baseProps({ options })} />);
    open();

    expect(document.activeElement).toBe(screen.getByTestId('mine-picker-group-option-due'));
  });

  it('ArrowDown/ArrowUp move focus among due/assignee, wrapping without ever landing on section', () => {
    render(<MineGroupPanel {...baseProps({ options })} />);
    open();

    const due = screen.getByTestId('mine-picker-group-option-due');
    const assignee = screen.getByTestId('mine-picker-group-option-assignee');

    fireEvent.keyDown(due, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(assignee);

    fireEvent.keyDown(assignee, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(due);

    fireEvent.keyDown(due, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(assignee);
  });

  it('Home/End jump to the first/last CHOOSABLE row', () => {
    render(<MineGroupPanel {...baseProps({ options })} />);
    open();

    fireEvent.keyDown(screen.getByTestId('mine-picker-group-option-assignee'), { key: 'Home' });
    expect(document.activeElement).toBe(screen.getByTestId('mine-picker-group-option-due'));

    fireEvent.keyDown(screen.getByTestId('mine-picker-group-option-due'), { key: 'End' });
    expect(document.activeElement).toBe(screen.getByTestId('mine-picker-group-option-assignee'));
  });

  it('only one choosable row is a tab stop at a time', () => {
    render(<MineGroupPanel {...baseProps({ options })} />);
    open();

    const due = screen.getByTestId('mine-picker-group-option-due');
    const assignee = screen.getByTestId('mine-picker-group-option-assignee');

    expect(due.getAttribute('tabIndex')).toBe('0');
    expect(assignee.getAttribute('tabIndex')).toBe('-1');

    fireEvent.keyDown(due, { key: 'ArrowDown' });
    expect(assignee.getAttribute('tabIndex')).toBe('0');
    expect(due.getAttribute('tabIndex')).toBe('-1');
  });

  it('never throws when every option is current (a defensive, off-contract shape)', () => {
    render(<MineGroupPanel {...baseProps({ options: [option({ key: 'section', isCurrent: true, href: undefined })] })} />);

    expect(() => open()).not.toThrow();
  });

  // ⚠️ HARDENED, FOUND WHILE VERIFYING DEFECT 5 AGAINST BLADE. `choosable`
  // used to filter on `!isCurrent` alone; the render's own link/span switch
  // is the more defensive `isCurrent || href === undefined`. Today the wire
  // never sends a row where the two disagree, so this row is off-contract —
  // but a `choosable` that trusted `isCurrent` alone would still COUNT this
  // row, its `rowCount` would overshoot the two real `Pressable`s, and
  // `itemRefs.current[0]` (the slot a non-current-but-href-less row would
  // have claimed) would never be populated, leaving neither `due` nor
  // `assignee` a tab stop at all and nothing focused on open.
  it('a non-current row with no href is excluded from the roving set too, not merely counted as non-current', () => {
    const weird = [
      option({ key: 'section', name: 'Sections', isCurrent: true, href: undefined }),
      option({ key: 'ghost', name: 'Ghost', isCurrent: false, href: undefined }),
      option({ key: 'due', name: 'Deadline', href: '/mine?group=due' }),
      option({ key: 'assignee', name: 'Assignee', href: '/mine?group=assignee' }),
    ];

    render(<MineGroupPanel {...baseProps({ options: weird })} />);
    open();

    const due = screen.getByTestId('mine-picker-group-option-due');
    const assignee = screen.getByTestId('mine-picker-group-option-assignee');

    expect(document.activeElement).toBe(due);
    expect(due.getAttribute('tabIndex')).toBe('0');

    fireEvent.keyDown(due, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(assignee);
  });
});

describe('joining the coordinator', () => {
  it('with no provider, keeps its own private open state', () => {
    render(<MineGroupPanel {...baseProps()} />);

    open();

    expect(screen.getByTestId('mine-picker-group-panel')).toBeTruthy();
  });

  it('with a provider, opening another coordinator member closes this one', () => {
    render(
      <MinePickerGroupProvider>
        <MineGroupPanel {...baseProps()} />
        <OtherPicker id="tasks-sort-btn" />
      </MinePickerGroupProvider>
    );

    open();
    expect(screen.getByTestId('mine-picker-group-panel')).toBeTruthy();

    fireEvent.click(screen.getByTestId('other-tasks-sort-btn'));

    expect(screen.queryByTestId('mine-picker-group-panel')).toBeNull();
  });

  it('registers its trigger with the coordinator, so focusTrigger moves DOM focus onto it', () => {
    render(
      <MinePickerGroupProvider>
        <MineGroupPanel {...baseProps()} />
        <FocusCaller id="tasks-group-btn" />
      </MinePickerGroupProvider>
    );

    fireEvent.click(screen.getByTestId('focus-caller-tasks-group-btn'));

    expect(document.activeElement).toBe(screen.getByTestId('mine-picker-group-trigger'));
  });
});

describe('the panel\'s own close ✕', () => {
  it('closes the panel and returns focus to the trigger', () => {
    render(<MineGroupPanel {...baseProps()} />);
    open();

    fireEvent.click(screen.getByTestId('mine-picker-group-close'));

    expect(screen.queryByTestId('mine-picker-group-panel')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('mine-picker-group-trigger'));
  });

  // ⚠️ FE FIX ROUND — measured against `.tasks-picker-close`
  // (`app.css:9701-9715`): this control's own button was unstyled (UA
  // default, measured black/13.3333px) exactly like the trigger above.
  it('carries .tasks-picker-close\'s own font — 13.12px, faint, not muted', () => {
    render(<MineGroupPanel {...baseProps()} />);
    open();

    const close = screen.getByTestId('mine-picker-group-close');

    expect(close.style.fontSize).toBe(rem(13.12));
    expect(close.style.color).toBe('rgb(95, 111, 133)');
  });
});
