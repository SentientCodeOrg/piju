/**
 * `MineSortPanel` — `/mine`'s sort picker, Tier A half. Props and callbacks
 * only; the wire mapping and the anchor-click delegation live in
 * `resources/js/web/app/mine/SortPicker.tsx` and are asserted there. This
 * file's own job is the markup, the (b) disclosure keyboard contract for the
 * panel itself, the (a) menu/roving contract for the nested "Add sort" list,
 * and the exact chevron-omission rule the wire already encodes.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { MineSortPanel, type MineSortPanelProps, type MineSortPanelRow } from '../../../components/app/mine/MineSortPanel';
import { rem } from '../../rem';
import { MinePickerGroupProvider, useMinePickerGroup, type MinePickerId } from '../../../components/app/mine/MinePickerGroup';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function row(overrides: Partial<MineSortPanelRow> = {}): MineSortPanelRow {
  return {
    key: 'due',
    name: 'Deadline',
    icon: 'fas fa-calendar-day',
    dirLabel: 'Soonest first',
    dirHref: '/mine?sort=due',
    upHref: '/mine?sort=priority,due',
    downHref: '/mine?sort=due:desc',
    dropHref: '/mine?sort=',
    ...overrides,
  };
}

function baseProps(overrides: Partial<MineSortPanelProps> = {}): MineSortPanelProps {
  return {
    label: 'Sort',
    title: 'Sort',
    rows: [],
    addOptions: [],
    clearLabel: 'clear_sorts',
    closeLabel: 'Close panel',
    manualLabel: 'Manual order',
    addCaption: 'add_sort',
    removeLabel: 'remove_sort',
    moveUpLabel: 'move_sort_up',
    moveDownLabel: 'move_sort_down',
    reorderLabel: 'reorder_sort',
    icon,
    testID: 'mine-picker-sort',
    ...overrides,
  };
}

function open(): void {
  fireEvent.click(screen.getByTestId('mine-picker-sort-trigger'));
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
  it('draws the label and the arrow-down-short-wide glyph', () => {
    render(<MineSortPanel {...baseProps({ label: '2 sorts' })} />);

    expect(screen.getByTestId('icon:fas fa-arrow-down-short-wide')).toBeTruthy();
    expect(screen.getByText('2 sorts')).toBeTruthy();
  });

  it('starts collapsed — no panel in the document', () => {
    render(<MineSortPanel {...baseProps()} />);

    expect(screen.queryByTestId('mine-picker-sort-panel')).toBeNull();
  });

  it('opens the panel on press, and closes it again on a second press', () => {
    render(<MineSortPanel {...baseProps()} />);

    open();
    expect(screen.getByTestId('mine-picker-sort-panel')).toBeTruthy();

    open();
    expect(screen.queryByTestId('mine-picker-sort-panel')).toBeNull();
  });

  // ⚠️ §1.4(b) — DISCLOSURE, NOT MENU. A sort row carries two chevrons, a
  // direction toggle and a ✕ — four interactive controls `role="menuitem"`
  // cannot hold — so this trigger announces NO `aria-haspopup` at all and
  // names its panel through `aria-controls` instead.
  it('carries aria-controls and NO aria-haspopup — the (b) disclosure contract, not (a)', () => {
    render(<MineSortPanel {...baseProps()} />);

    const trigger = screen.getByTestId('mine-picker-sort-trigger');

    expect(trigger.getAttribute('aria-haspopup')).toBeNull();
    expect(trigger.getAttribute('aria-controls')).toBe('tasks-sort-btn-panel');
  });

  it('aria-controls names the panel\'s own id', () => {
    render(<MineSortPanel {...baseProps()} />);
    open();

    const trigger = screen.getByTestId('mine-picker-sort-trigger');
    const panel = screen.getByTestId('mine-picker-sort-panel');

    expect(panel.id).toBe(trigger.getAttribute('aria-controls'));
  });

  it('aria-expanded is live', () => {
    render(<MineSortPanel {...baseProps()} />);

    const trigger = screen.getByTestId('mine-picker-sort-trigger');

    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    open();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
  });

  it('carries data-picker-toggle="tasks-sort-btn", and data-picker-on only while something is sorted', () => {
    const { rerender } = render(<MineSortPanel {...baseProps()} />);

    let trigger = screen.getByTestId('mine-picker-sort-trigger');

    expect(trigger.getAttribute('data-picker-toggle')).toBe('tasks-sort-btn');
    expect(trigger.hasAttribute('data-picker-on')).toBe(false);

    rerender(<MineSortPanel {...baseProps({ clearHref: '/mine?sort=' })} />);
    trigger = screen.getByTestId('mine-picker-sort-trigger');
    expect(trigger.getAttribute('data-picker-on')).toBe('');
  });

  it('the trigger word carries data-picker-label, for the lead\'s clip twin', () => {
    render(<MineSortPanel {...baseProps({ label: 'Sort' })} />);

    expect(screen.getByText('Sort').getAttribute('data-picker-label')).toBe('');
  });

  // ⚠️ DEFECT 4 — welds to the clear ✕, matching app.css's
  // `.tasks-picker:has(.tasks-picker-off) .tasks-picker-btn { border-radius:
  // 9px 0 0 9px }`, which has no CSS twin and would lose to this file's own
  // inline style even if it did (`StyleSheet.create` is the identity
  // function). Mutation-relevant: removing `triggerOn`'s corner override
  // turns both assertions in the second half false.
  it('the trigger\'s right corners flatten once something is applied, and stay rounded otherwise', () => {
    const { rerender } = render(<MineSortPanel {...baseProps()} />);

    let trigger = screen.getByTestId('mine-picker-sort-trigger');

    expect(getComputedStyle(trigger).borderTopRightRadius).not.toBe('0px');
    expect(getComputedStyle(trigger).borderBottomRightRadius).not.toBe('0px');

    rerender(<MineSortPanel {...baseProps({ clearHref: '/mine?sort=' })} />);
    trigger = screen.getByTestId('mine-picker-sort-trigger');

    expect(getComputedStyle(trigger).borderTopRightRadius).toBe('0px');
    expect(getComputedStyle(trigger).borderBottomRightRadius).toBe('0px');
  });

  // ⚠️ FE FIX ROUND — the trigger is a react-native-web `Pressable`
  // (a real `<button>`) that named no font at all; the button fell to the
  // UA default (Arial 13.3333px/400, measured black) exactly where Blade's
  // `.tasks-picker-btn` states font-family/size/weight/color directly on
  // the button. Mutation-relevant: dropping any one of the four properties
  // from `styles.trigger` turns the matching assertion below false.
  it('the trigger itself carries .tasks-picker-btn\'s font — Hanken Grotesk, 12.8px, 600, ink', () => {
    render(<MineSortPanel {...baseProps()} />);

    const trigger = screen.getByTestId('mine-picker-sort-trigger');

    expect(trigger.style.fontFamily).toContain('Hanken Grotesk');
    expect(trigger.style.fontSize).toBe(rem(12.8));
    expect(trigger.style.fontWeight).toBe('600');
    expect(trigger.style.color).toBe('rgb(30, 41, 59)');
  });

  // `.tasks-picker-btn.is-on { color: var(--accent) }` — stated on the
  // trigger itself, not only on the nested label Text. Mutation-relevant:
  // dropping `triggerOn.color` leaves this rgb(30, 41, 59) after rerender.
  it('the trigger\'s own colour goes accent once something is sorted', () => {
    const { rerender } = render(<MineSortPanel {...baseProps()} />);

    expect(screen.getByTestId('mine-picker-sort-trigger').style.color).toBe('rgb(30, 41, 59)');

    rerender(<MineSortPanel {...baseProps({ clearHref: '/mine?sort=' })} />);

    expect(screen.getByTestId('mine-picker-sort-trigger').style.color).toBe('rgb(102, 126, 234)');
  });

  // Escape is NOT this file's job — §1.3 row 5 gives it to the coordinator's
  // Tier B half (`useMinePickerEscape.ts`), which this component does not
  // import and cannot be exercised from here. Proven by absence: a keydown
  // on a row does nothing this file did not already wire (no local branch
  // answers it), so the panel is still open afterwards.
  it('does not close on Escape itself — no local handler answers it', () => {
    render(<MineSortPanel {...baseProps({ rows: [row()] })} />);
    open();

    fireEvent.keyDown(screen.getByTestId('mine-picker-sort-dir-due'), { key: 'Escape' });

    expect(screen.getByTestId('mine-picker-sort-panel')).toBeTruthy();
  });
});

describe('the outside ✕ and the panel head\'s "Clear" link', () => {
  it('are both absent when clearHref is undefined — sort-menu.blade.php:123\'s own gate', () => {
    render(<MineSortPanel {...baseProps({ rows: [row()] })} />);
    open();

    expect(screen.queryByTestId('mine-picker-sort-off')).toBeNull();
    expect(screen.queryByTestId('mine-picker-sort-clear')).toBeNull();
  });

  it('both appear, both carry clearHref, and both carry the same clearLabel', () => {
    render(<MineSortPanel {...baseProps({ rows: [row()], clearHref: '/mine?sort=', clearLabel: 'Clear sort' })} />);
    open();

    const off = screen.getByTestId('mine-picker-sort-off');
    const clear = screen.getByTestId('mine-picker-sort-clear');

    expect(off.getAttribute('href')).toBe('/mine?sort=');
    expect(clear.getAttribute('href')).toBe('/mine?sort=');
    expect(off.getAttribute('data-picker-off')).toBe('tasks-sort-btn');
    expect(screen.getAllByText('Clear sort').length).toBeGreaterThan(0);
  });

  it('the outside ✕ is reachable WITHOUT opening the panel first', () => {
    render(<MineSortPanel {...baseProps({ clearHref: '/mine?sort=' })} />);

    expect(screen.getByTestId('mine-picker-sort-off')).toBeTruthy();
    expect(screen.queryByTestId('mine-picker-sort-panel')).toBeNull();
  });
});

describe('the panel head\'s own title', () => {
  // ⚠️ DEFECT 1(b) — sort-menu.blade.php:139 draws the head's own title as
  // the UNCONDITIONAL `__('app.sort')`, never `$sortLabel`. Deliberately
  // setting `label` and `title` to DIFFERENT strings here is what makes this
  // mutation-relevant: reverting the head to read `props.label` again would
  // make it show "2 sorts" and this test would fail to find "Sort" at all.
  it('is always `title`, never the count-bearing `label`', () => {
    render(<MineSortPanel {...baseProps({ label: '2 sorts', title: 'Sort', rows: [row()] })} />);
    open();

    expect(screen.getByText('2 sorts')).toBeTruthy(); // the trigger's own word
    expect(screen.getByText('Sort')).toBeTruthy(); // the panel head's fixed title
  });
});

describe('the panel\'s own border — decision A, the popover owns its whole frame now', () => {
  // The old in-flow band left this edge to the lead's CSS twin (an inset
  // `box-shadow`); the free-standing popover draws a real 1px line border on
  // all four sides itself, the same shape `MineCalendarDetails.tsx`'s panel
  // already carries — CSS owns only placement, width and the drop shadow.
  it('carries a real 1px line border on every side, and a 10px radius on all four corners', () => {
    render(<MineSortPanel {...baseProps({ rows: [row()] })} />);
    open();

    const panel = screen.getByTestId('mine-picker-sort-panel');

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
    render(<MineSortPanel {...baseProps({ rows: [row()] })} />);
    open();

    const panel = screen.getByTestId('mine-picker-sort-panel');

    expect(panel.style.flexDirection).toBe('column');
    expect(panel.style.flexWrap).toBe('');

    for (const child of Array.from(panel.children) as HTMLElement[]) {
      expect(child.style.flexBasis).toBe('auto');
      expect(child.style.flexGrow).toBe('0');
      expect(child.style.flexShrink).toBe('0');
    }
  });
});

describe('the empty state — "Manual order"', () => {
  it('is drawn when rows is empty, with the manual glyph', () => {
    render(<MineSortPanel {...baseProps({ rows: [], manualLabel: 'Manual order' })} />);
    open();

    expect(screen.getByText('Manual order')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-grip-vertical')).toBeTruthy();
    expect(screen.queryByTestId('mine-picker-sort-rows')).toBeNull();
  });

  it('is NOT drawn once a row exists', () => {
    render(<MineSortPanel {...baseProps({ rows: [row()], manualLabel: 'Manual order' })} />);
    open();

    expect(screen.queryByText('Manual order')).toBeNull();
  });
});

describe('a sort row', () => {
  it('draws the field name and icon, the direction toggle, and the remove ✕', () => {
    render(<MineSortPanel {...baseProps({ rows: [row({ key: 'due', name: 'Deadline', dirLabel: 'Soonest first' })] })} />);
    open();

    expect(screen.getByText('Deadline')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-calendar-day')).toBeTruthy();
    expect(screen.getByText('Soonest first')).toBeTruthy();
    expect(screen.getByTestId('mine-picker-sort-dir-due').getAttribute('href')).toBe('/mine?sort=due');
    expect(screen.getByTestId('mine-picker-sort-drop-due').getAttribute('href')).toBe('/mine?sort=');
  });

  // ⚠️ THE CONTRACT'S OWN WARNING: read the condition, do not infer it. The
  // server has already decided `$at === 0`/`$at === $sortCount - 1` by
  // whether `upHref`/`downHref` are PRESENT on the row — this file must not
  // re-derive "first"/"last" from `rows`' own length or position.
  it('omits the up chevron exactly where upHref is absent, and the down chevron where downHref is absent', () => {
    render(
      <MineSortPanel
        {...baseProps({
          rows: [
            row({ key: 'first', upHref: undefined, downHref: '/mine?sort=first:desc' }),
            row({ key: 'last', upHref: '/mine?sort=last,first', downHref: undefined }),
          ],
        })}
      />
    );
    open();

    expect(screen.queryByTestId('mine-picker-sort-up-first')).toBeNull();
    expect(screen.getByTestId('mine-picker-sort-down-first')).toBeTruthy();
    expect(screen.getByTestId('mine-picker-sort-up-last')).toBeTruthy();
    expect(screen.queryByTestId('mine-picker-sort-down-last')).toBeNull();
  });

  it('draws BOTH chevrons when both hrefs are present, a middle row of a three-deep stack', () => {
    render(<MineSortPanel {...baseProps({ rows: [row({ key: 'mid', upHref: '/mine?sort=a', downHref: '/mine?sort=b' })] })} />);
    open();

    expect(screen.getByTestId('mine-picker-sort-up-mid')).toBeTruthy();
    expect(screen.getByTestId('mine-picker-sort-down-mid')).toBeTruthy();
  });

  // ⚠️ MUTATION-RELEVANT: proves the chevron's href is the SERVER'S value,
  // never a client recomputation — the two carry deliberately different,
  // arbitrary strings a re-derivation could not have produced by accident.
  it('the chevrons carry the EXACT upHref/downHref the wire sent, verbatim', () => {
    render(
      <MineSortPanel
        {...baseProps({
          rows: [row({ key: 'due', upHref: '/mine?sort=zzz-up-marker', downHref: '/mine?sort=zzz-down-marker' })],
        })}
      />
    );
    open();

    expect(screen.getByTestId('mine-picker-sort-up-due').getAttribute('href')).toBe('/mine?sort=zzz-up-marker');
    expect(screen.getByTestId('mine-picker-sort-down-due').getAttribute('href')).toBe('/mine?sort=zzz-down-marker');
  });

  it('carries no menu role anywhere — every control is its own ordinary Tab stop', () => {
    render(<MineSortPanel {...baseProps({ rows: [row()] })} />);
    open();

    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.queryByRole('menuitem')).toBeNull();
  });
});

describe('"Add sort"', () => {
  const addOptions = [
    { key: 'priority', name: 'Priority', icon: 'fas fa-arrow-down-wide-short', href: '/mine?sort=priority' },
    { key: 'assignee', name: 'Assignee', icon: 'fas fa-user', href: '/mine?sort=assignee' },
    { key: 'labels', name: 'Labels', icon: 'fas fa-tag', href: '/mine?sort=labels' },
  ];

  it('is absent when there is nothing left to add', () => {
    render(<MineSortPanel {...baseProps({ addOptions: [] })} />);
    open();

    expect(screen.queryByTestId('mine-picker-sort-add')).toBeNull();
  });

  it('draws one role="menuitem" anchor per option, under a role="menu"', () => {
    render(<MineSortPanel {...baseProps({ addOptions })} />);
    open();

    expect(screen.getByRole('menu')).toBeTruthy();
    expect(screen.getAllByRole('menuitem').length).toBe(3);
    expect(screen.getByTestId('mine-picker-sort-add-priority').getAttribute('href')).toBe('/mine?sort=priority');
  });

  // ⚠️ DEFECT 6 — a `role="menu"` with no accessible name. Named from
  // `addCaption`, the same word the visible caption above it already draws.
  it('the menu carries an accessible name, from addCaption', () => {
    render(<MineSortPanel {...baseProps({ addOptions, addCaption: 'Add sort' })} />);
    open();

    expect(screen.getByRole('menu', { name: 'Add sort' })).toBeTruthy();
  });

  it('only ONE option is a tab stop at a time — the rest carry tabIndex="-1"', () => {
    render(<MineSortPanel {...baseProps({ addOptions })} />);
    open();

    const items = screen.getAllByRole('menuitem');

    expect(items.filter((el) => el.getAttribute('tabIndex') === '0').length).toBe(1);
    expect(items[0].getAttribute('tabIndex')).toBe('0');
  });

  it('ArrowDown/ArrowUp move the roving tab stop, wrapping at both ends', () => {
    render(<MineSortPanel {...baseProps({ addOptions })} />);
    open();

    const priority = screen.getByTestId('mine-picker-sort-add-priority');
    const assignee = screen.getByTestId('mine-picker-sort-add-assignee');
    const labels = screen.getByTestId('mine-picker-sort-add-labels');

    fireEvent.keyDown(priority, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(assignee);
    expect(assignee.getAttribute('tabIndex')).toBe('0');
    expect(priority.getAttribute('tabIndex')).toBe('-1');

    fireEvent.keyDown(assignee, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(labels);

    fireEvent.keyDown(labels, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(priority);

    fireEvent.keyDown(priority, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(labels);
  });

  it('Home jumps to the first option, End to the last', () => {
    render(<MineSortPanel {...baseProps({ addOptions })} />);
    open();

    fireEvent.keyDown(screen.getByTestId('mine-picker-sort-add-assignee'), { key: 'Home' });
    expect(document.activeElement).toBe(screen.getByTestId('mine-picker-sort-add-priority'));

    fireEvent.keyDown(screen.getByTestId('mine-picker-sort-add-priority'), { key: 'End' });
    expect(document.activeElement).toBe(screen.getByTestId('mine-picker-sort-add-labels'));
  });
});

describe('joining the coordinator', () => {
  it('with no provider, keeps its own private open state', () => {
    render(<MineSortPanel {...baseProps()} />);

    open();

    expect(screen.getByTestId('mine-picker-sort-panel')).toBeTruthy();
  });

  it('with a provider, opening another coordinator member closes this one', () => {
    render(
      <MinePickerGroupProvider>
        <MineSortPanel {...baseProps()} />
        <OtherPicker id="tasks-group-btn" />
      </MinePickerGroupProvider>
    );

    open();
    expect(screen.getByTestId('mine-picker-sort-panel')).toBeTruthy();

    fireEvent.click(screen.getByTestId('other-tasks-group-btn'));

    expect(screen.queryByTestId('mine-picker-sort-panel')).toBeNull();
  });

  it('registers its trigger with the coordinator, so focusTrigger moves DOM focus onto it', () => {
    render(
      <MinePickerGroupProvider>
        <MineSortPanel {...baseProps()} />
        <FocusCaller id="tasks-sort-btn" />
      </MinePickerGroupProvider>
    );

    fireEvent.click(screen.getByTestId('focus-caller-tasks-sort-btn'));

    expect(document.activeElement).toBe(screen.getByTestId('mine-picker-sort-trigger'));
  });

  it('a click on document.body closes nothing — this file binds no such listener', () => {
    render(<MineSortPanel {...baseProps()} />);
    open();

    fireEvent.click(document.body);

    expect(screen.getByTestId('mine-picker-sort-panel')).toBeTruthy();
  });
});

describe('the panel\'s own close ✕', () => {
  it('closes the panel and returns focus to the trigger', () => {
    render(<MineSortPanel {...baseProps({ closeLabel: 'Close panel' })} />);
    open();

    fireEvent.click(screen.getByTestId('mine-picker-sort-close'));

    expect(screen.queryByTestId('mine-picker-sort-panel')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('mine-picker-sort-trigger'));
  });

  // ⚠️ FE FIX ROUND — measured against `.tasks-picker-close`
  // (`app.css:9701-9715`): this control's own button was unstyled (UA
  // default, measured black/13.3333px) exactly like the trigger above.
  // Mutation-relevant: reverting `styles.close`'s `fontSize`/`color` back
  // to unset turns this false.
  it('carries .tasks-picker-close\'s own font — 13.12px, faint, not muted', () => {
    render(<MineSortPanel {...baseProps()} />);
    open();

    const close = screen.getByTestId('mine-picker-sort-close');

    expect(close.style.fontSize).toBe(rem(13.12));
    expect(close.style.color).toBe('rgb(95, 111, 133)');
  });
});
