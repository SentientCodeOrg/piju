/**
 * `MineColumnHead` — one heading. Stage 1's own slice (the word and the
 * width, nothing that opens) plus stage 2's sort/move/hide menu, gated
 * entirely on the presence of the `menu` prop — see the component's own top
 * docblock on why its ABSENCE has to stay byte-identical to stage 1.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../../../resources/js/tokens';
import {
  MINE_NAME_COLUMN_WEIGHT,
  MineColumnHead,
  mineColumnIcon,
  mineColumnWeight,
  type MineColumn,
  type MineColumnHeadMenu,
  type MineColumnMenuVocabulary,
  type MineColumnSort,
} from '../../../components/app/mine/MineColumnHead';

/** `getComputedStyle`/inline styles normalise a hex colour to `rgb(...)`. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');

  return `rgb(${parseInt(value.slice(0, 2), 16)}, ${parseInt(value.slice(2, 4), 16)}, ${parseInt(value.slice(4, 6), 16)})`;
}

function column(overrides: Partial<MineColumn> = {}): MineColumn {
  return {
    key: 'due',
    label: 'Due',
    class: 'tasks-col-due',
    cellClass: 'tasks-col-due',
    hidden: false,
    locked: false,
    sortable: true,
    groupable: false,
    sort: null,
    group: null,
    ...overrides,
  };
}

describe('MineColumnHead', () => {
  it('draws the plain word — no sort arrow, no menu chevron; stage 2s own', () => {
    render(<MineColumnHead column={column({ label: 'Due' })} testID="head-due" />);

    const head = screen.getByTestId('head-due');

    expect(head.textContent).toBe('Due');
    expect(head.getAttribute('data-mine-list-column')).toBe('due');
  });

  it('draws nothing for a hidden column — still safe to render, not a crash', () => {
    const { container } = render(<MineColumnHead column={column({ hidden: true })} testID="head-due" />);

    expect(screen.queryByTestId('head-due')).toBeNull();
    expect(container.textContent).toBe('');
  });

  it('draws a field columns own label, called what the team typed for it', () => {
    render(<MineColumnHead column={column({ key: 'field.12', label: 'Budget' })} testID="head-field" />);

    expect(screen.getByTestId('head-field').textContent).toBe('Budget');
  });

  it('draws the locked name column exactly like any other — no special case for index 0', () => {
    render(
      <MineColumnHead
        column={column({ key: 'title', label: 'Tasks', locked: true, sort: { current: null, asc: { href: '/mine?sort=title', label: 'A to Z' }, desc: { href: '/mine?sort=-title', label: 'Z to A' }, clearHref: null, clearLabel: 'Manual order' } })}
        testID="head-title"
      />,
    );

    expect(screen.getByTestId('head-title').textContent).toBe('Tasks');
  });

  it('scales a metadata column\'s own flexGrow by textScale', () => {
    render(<MineColumnHead column={column({ key: 'due' })} textScale={1.25} testID="head-due" />);

    expect(getComputedStyle(screen.getByTestId('head-due')).flexGrow).toBe('16.25');
  });

  it('never scales the name column\'s own flexGrow', () => {
    render(<MineColumnHead column={column({ key: 'title', locked: true })} textScale={1.25} testID="head-title" />);

    expect(getComputedStyle(screen.getByTestId('head-title')).flexGrow).toBe('70');
  });
});

describe('mineColumnWeight', () => {
  it('reads the named-column table verbatim — measured out of app.css:7395-7433', () => {
    expect(mineColumnWeight('label')).toBe(15);
    expect(mineColumnWeight('assignee')).toBe(14);
    expect(mineColumnWeight('due')).toBe(13);
    expect(mineColumnWeight('priority')).toBe(12);
    expect(mineColumnWeight('space')).toBe(14);
    expect(mineColumnWeight('workspace')).toBe(12);
  });

  it("resolves the name column's own key to MINE_NAME_COLUMN_WEIGHT — the header and every row size it off the SAME table", () => {
    expect(mineColumnWeight('title')).toBe(MINE_NAME_COLUMN_WEIGHT);
    expect(mineColumnWeight('title')).toBe(70);
  });

  it('gives every field column the same weight, whatever its id', () => {
    expect(mineColumnWeight('field.1')).toBe(mineColumnWeight('field.999'));
  });

  // FIX ROUND 2 — "text size: larger" truncated PRIORITY/TASK VISIBILITY at
  // a wide pane. The table itself never widens (`MineListView.tsx`'s own
  // docblock); every column but the locked name column gets a BIGGER SHARE
  // of that same fixed width instead, at the name column's expense.
  describe('scale — every column but the name column', () => {
    it('multiplies a metadata column\'s weight by scale', () => {
      expect(mineColumnWeight('due', 1.25)).toBe(13 * 1.25);
      expect(mineColumnWeight('priority', 1.25)).toBe(15);
    });

    it('multiplies a field column\'s weight by scale too', () => {
      expect(mineColumnWeight('field.1', 1.25)).toBe(mineColumnWeight('field.1') * 1.25);
    });

    it('never scales the name column — the one column expected to ellipsize', () => {
      expect(mineColumnWeight('title', 1.25)).toBe(70);
      expect(mineColumnWeight('title', 2)).toBe(70);
    });

    it('defaults to 1, the identity, for every fixture written before "text size" existed', () => {
      expect(mineColumnWeight('due')).toBe(mineColumnWeight('due', 1));
    });
  });
});

describe('mineColumnIcon', () => {
  it('reads TaskSort::ICONS verbatim for the six fixed columns', () => {
    expect(mineColumnIcon('due')).toBe('fas fa-calendar-day');
    expect(mineColumnIcon('assignee')).toBe('fas fa-user');
    expect(mineColumnIcon('priority')).toBe('fas fa-arrow-down-wide-short');
    expect(mineColumnIcon('label')).toBe('fas fa-tag');
    expect(mineColumnIcon('space')).toBe('fas fa-layer-group');
    expect(mineColumnIcon('workspace')).toBe('fas fa-building');
  });

  it('falls back to FIELD_ICON for a field, whatever its id', () => {
    expect(mineColumnIcon('field.1')).toBe('fas fa-list-check');
    expect(mineColumnIcon('field.999')).toBe(mineColumnIcon('field.1'));
  });

  it('falls back to FIELD_ICON for a key it does not otherwise name', () => {
    expect(mineColumnIcon('something-unknown')).toBe('fas fa-list-check');
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Stage 2 — the sort/move/hide menu. Every test below supplies `menu`;
// everything above supplied none, which is what proves the two never
// interfere with each other (see the component's own top docblock).
// ─────────────────────────────────────────────────────────────────────────

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function renderLink(
  href: string,
  content: React.ReactNode,
  options?: { title?: string; testID?: string; onFocus?: () => void; onBlur?: () => void }
): React.ReactNode {
  return (
    <a data-testid={options?.testID} href={href} title={options?.title} onFocus={options?.onFocus} onBlur={options?.onBlur}>
      {content}
    </a>
  );
}

const VOCAB: MineColumnMenuVocabulary = {
  sort: 'Sort',
  group: 'Group',
  moveColumn: 'Move column',
  moveLeft: 'Move left',
  moveRight: 'Move right',
  hideColumn: 'Hide column',
};

const SORT_NONE: MineColumnSort = {
  current: null,
  asc: { href: '/mine?sort=due', label: 'Soonest first' },
  desc: { href: '/mine?sort=-due', label: 'Latest first' },
  clearHref: null,
  clearLabel: 'Manual order',
};

const SORT_ASC: MineColumnSort = { ...SORT_NONE, current: 'asc', clearHref: '/mine?sort=' };
const SORT_DESC: MineColumnSort = { ...SORT_NONE, current: 'desc', clearHref: '/mine?sort=' };

function menu(overrides: Partial<MineColumnHeadMenu> = {}): MineColumnHeadMenu {
  return {
    icon,
    renderLink,
    vocabulary: VOCAB,
    columnOptionsLabel: 'Options for Due',
    moveState: { disabledLeft: false, disabledRight: false, hideDisabled: false },
    onMove: vi.fn(),
    onHide: vi.fn(),
    ...overrides,
  };
}

/** An element's own icon glyph, scoped to it — never the bare `screen`,
 * because the SAME glyph can legitimately appear twice at once (the
 * sort-cycle anchor and the matching panel link both draw "ascending" while
 * the column is sorted ascending). */
function iconIn(el: HTMLElement, glyph: string): Element | null {
  return el.querySelector(`[data-testid="icon:${glyph}"]`);
}

describe('the chevron trigger', () => {
  it('is absent when no menu is supplied — stage 1 draws nothing that opens', () => {
    render(<MineColumnHead column={column()} testID="head-due" />);

    expect(screen.queryByTestId('head-due-trigger')).toBeNull();
  });

  it('carries app.column_options, already interpolated with this column, as its accessible name and tooltip', () => {
    render(<MineColumnHead column={column()} menu={menu({ columnOptionsLabel: 'Options for Due' })} testID="head-due" />);

    const trigger = screen.getByTestId('head-due-trigger');

    expect(trigger.getAttribute('aria-label')).toBe('Options for Due');
    expect(trigger.getAttribute('data-tip')).toBe('Options for Due');
  });

  it('opens the panel on press, and closes it on a second press', () => {
    render(<MineColumnHead column={column()} menu={menu()} testID="head-due" />);

    expect(screen.queryByTestId('head-due-panel')).toBeNull();

    fireEvent.click(screen.getByTestId('head-due-trigger'));
    expect(screen.getByTestId('head-due-panel')).toBeTruthy();
    expect(screen.getByTestId('head-due-trigger').getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(screen.getByTestId('head-due-trigger'));
    expect(screen.queryByTestId('head-due-panel')).toBeNull();
  });

  it('is revealed by focus landing on the sort-cycle anchor, not only on itself — `.tasks-list-headings th:focus-within` (app.css:7168-7170) covers the whole cell', () => {
    render(<MineColumnHead column={column({ sort: SORT_NONE })} menu={menu()} testID="head-due" />);

    const trigger = screen.getByTestId('head-due-trigger');

    expect(trigger.style.opacity).toBe('0');

    fireEvent.focus(screen.getByTestId('head-due-sort-cycle'));
    expect(trigger.style.opacity).toBe('1');

    fireEvent.blur(screen.getByTestId('head-due-sort-cycle'));
    expect(trigger.style.opacity).toBe('0');
  });
});

describe('the sort-cycle anchor on the label', () => {
  it('not sorted: points at ascending, names it in the tooltip, draws the neutral glyph', () => {
    render(<MineColumnHead column={column({ sort: SORT_NONE })} menu={menu()} testID="head-due" />);

    const link = screen.getByTestId('head-due-sort-cycle');

    expect(link.getAttribute('href')).toBe('/mine?sort=due');
    expect(link.getAttribute('title')).toBe('Soonest first');
    expect(iconIn(link, 'fas fa-sort')).toBeTruthy();
    expect(link.textContent).toContain('Due');
  });

  it('sorted ascending: points at descending, names it in the tooltip, draws the ascending glyph', () => {
    render(<MineColumnHead column={column({ sort: SORT_ASC })} menu={menu()} testID="head-due" />);

    const link = screen.getByTestId('head-due-sort-cycle');

    expect(link.getAttribute('href')).toBe('/mine?sort=-due');
    expect(link.getAttribute('title')).toBe('Latest first');
    expect(iconIn(link, 'fas fa-arrow-down-short-wide')).toBeTruthy();
  });

  it('sorted descending: points back at manual order, names it in the tooltip, draws the descending glyph', () => {
    render(<MineColumnHead column={column({ sort: SORT_DESC })} menu={menu()} testID="head-due" />);

    const link = screen.getByTestId('head-due-sort-cycle');

    expect(link.getAttribute('href')).toBe('/mine?sort=');
    expect(link.getAttribute('title')).toBe('Manual order');
    expect(iconIn(link, 'fas fa-arrow-up-short-wide')).toBeTruthy();
  });

  it('highlights label text and sort glyph with accent color when sorted', () => {
    const { rerender } = render(<MineColumnHead column={column({ sort: SORT_NONE })} menu={menu()} testID="head-due" />);

    const label = screen.getByTestId('head-due-label');
    const glyph = screen.getByTestId('head-due-sort-glyph');

    expect(label.style.color).not.toBe(rgb(light.accent));
    expect(glyph.style.color).not.toBe(rgb(light.accent));

    rerender(<MineColumnHead column={column({ sort: SORT_ASC })} menu={menu()} testID="head-due" />);
    expect(screen.getByTestId('head-due-label').style.color).toBe(rgb(light.accent));
    expect(screen.getByTestId('head-due-sort-glyph').style.color).toBe(rgb(light.accent));

    rerender(<MineColumnHead column={column({ sort: SORT_DESC })} menu={menu()} testID="head-due" />);
    expect(screen.getByTestId('head-due-label').style.color).toBe(rgb(light.accent));
    expect(screen.getByTestId('head-due-sort-glyph').style.color).toBe(rgb(light.accent));
  });

  it('draws plain text, no anchor, on a column that is not sortable', () => {
    render(<MineColumnHead column={column({ sortable: false, sort: null })} menu={menu()} testID="head-due" />);

    expect(screen.queryByTestId('head-due-sort-cycle')).toBeNull();
    expect(screen.getByTestId('head-due').textContent).toContain('Due');
  });
});

describe('the sort group inside the panel', () => {
  it('offers ascending and descending, each a real link to its own href', () => {
    render(<MineColumnHead column={column({ sort: SORT_NONE })} menu={menu()} testID="head-due" />);
    fireEvent.click(screen.getByTestId('head-due-trigger'));

    const asc = screen.getByTestId('head-due-sort-asc');
    const desc = screen.getByTestId('head-due-sort-desc');

    expect(asc.getAttribute('href')).toBe('/mine?sort=due');
    expect(asc.textContent).toBe('Soonest first');
    expect(desc.getAttribute('href')).toBe('/mine?sort=-due');
    expect(desc.textContent).toBe('Latest first');
  });

  it('offers "manual order" only once the column is actually sorted', () => {
    const { rerender } = render(<MineColumnHead column={column({ sort: SORT_NONE })} menu={menu()} testID="head-due" />);
    fireEvent.click(screen.getByTestId('head-due-trigger'));

    expect(screen.queryByTestId('head-due-sort-clear')).toBeNull();

    rerender(<MineColumnHead column={column({ sort: SORT_ASC })} menu={menu()} testID="head-due" />);

    const clear = screen.getByTestId('head-due-sort-clear');

    expect(clear.getAttribute('href')).toBe('/mine?sort=');
    expect(clear.textContent).toBe('Manual order');
  });

  it('is absent entirely on a non-sortable column', () => {
    render(<MineColumnHead column={column({ sortable: false, sort: null })} menu={menu()} testID="head-due" />);
    fireEvent.click(screen.getByTestId('head-due-trigger'));

    expect(screen.queryByTestId('head-due-sort-group')).toBeNull();
  });

  it('hovers a sort row exactly as the move/hide rows below it already do — `.tasks-col-action:hover` (app.css:7246-7251)', () => {
    render(<MineColumnHead column={column({ sort: SORT_NONE })} menu={menu()} testID="head-due" />);
    fireEvent.click(screen.getByTestId('head-due-trigger'));

    // The row's own box is the `<View>` `sortActionRow` draws inside
    // `menu.renderLink`'s anchor — the anchor itself carries no background.
    const ascRow = screen.getByTestId('head-due-sort-asc').firstElementChild as HTMLElement;

    expect(ascRow.style.backgroundColor).toBe('');

    fireEvent.pointerEnter(ascRow);
    expect(ascRow.style.backgroundColor).not.toBe('');

    fireEvent.pointerLeave(ascRow);
    expect(ascRow.style.backgroundColor).toBe('');
  });

  it('never lets that hover overwrite the active direction’s own accent tint', () => {
    render(<MineColumnHead column={column({ sort: SORT_ASC })} menu={menu()} testID="head-due" />);
    fireEvent.click(screen.getByTestId('head-due-trigger'));

    const ascRow = screen.getByTestId('head-due-sort-asc').firstElementChild as HTMLElement;
    const restingBackground = ascRow.style.backgroundColor;

    // `sort.current === 'asc'` here, so this is the active row: `actionCurrent`
    // paints it already, before any pointer is involved.
    expect(restingBackground).not.toBe('');

    fireEvent.pointerEnter(ascRow);
    expect(ascRow.style.backgroundColor).toBe(restingBackground);
  });
});

describe('the group section inside the panel', () => {
  it('is absent when the column is not groupable', () => {
    render(<MineColumnHead column={column({ groupable: false, group: null })} menu={menu()} testID="head-due" />);
    fireEvent.click(screen.getByTestId('head-due-trigger'));

    expect(screen.queryByTestId('head-due-group-group')).toBeNull();
  });

  it('renders "Group by this column" with the column icon when groupable and not grouped', () => {
    const col = column({
      groupable: true,
      group: {
        isGrouped: false,
        href: '/mine?group=due',
        label: 'Group by this column',
        icon: 'fas fa-calendar-day',
      },
    });

    render(<MineColumnHead column={col} menu={menu()} testID="head-due" />);
    fireEvent.click(screen.getByTestId('head-due-trigger'));

    const groupSection = screen.getByTestId('head-due-group-group');
    expect(groupSection.textContent).toContain('Group');

    const action = screen.getByTestId('head-due-group-action');
    expect(action.getAttribute('href')).toBe('/mine?group=due');
    expect(action.textContent).toBe('Group by this column');
    expect(iconIn(action, 'fas fa-calendar-day')).toBeTruthy();
  });

  it('renders "Back to sections" with an xmark icon when currently grouped by this column', () => {
    const col = column({
      groupable: true,
      group: {
        isGrouped: true,
        href: '/mine',
        label: 'Back to sections',
        icon: 'fas fa-xmark',
      },
    });

    render(<MineColumnHead column={col} menu={menu()} testID="head-due" />);
    fireEvent.click(screen.getByTestId('head-due-trigger'));

    const groupSection = screen.getByTestId('head-due-group-group');
    expect(groupSection.textContent).toContain('Group');

    const action = screen.getByTestId('head-due-group-action');
    expect(action.getAttribute('href')).toBe('/mine');
    expect(action.textContent).toBe('Back to sections');
    expect(iconIn(action, 'fas fa-xmark')).toBeTruthy();
  });

  it('highlights label text with accent color and renders layer-group icon when grouped', () => {
    const col = column({
      groupable: true,
      group: {
        isGrouped: true,
        href: '/mine',
        label: 'Back to sections',
        icon: 'fas fa-xmark',
      },
    });

    render(<MineColumnHead column={col} menu={menu()} testID="head-due" />);

    expect(screen.getByTestId('head-due-label').style.color).toBe(rgb(light.accent));
    const groupIcon = screen.getByTestId('head-due-grouped-icon');
    expect(groupIcon).toBeTruthy();
    expect(iconIn(groupIcon, 'fas fa-layer-group')).toBeTruthy();
  });
});

describe('the move/hide group inside the panel', () => {
  it('is absent on the locked name column, even though the name column is sortable', () => {
    const title = column({ key: 'title', label: 'Tasks', locked: true, sort: SORT_NONE });

    render(<MineColumnHead column={title} menu={menu()} testID="head-title" />);
    fireEvent.click(screen.getByTestId('head-title-trigger'));

    expect(screen.queryByTestId('head-title-move-group')).toBeNull();
    // The sort group is unaffected by lockedness — only move/hide is.
    expect(screen.getByTestId('head-title-sort-group')).toBeTruthy();
  });

  it('is absent when the caller supplies no moveState (defensive — the lead is expected to always pass one for an arrangeable column)', () => {
    render(<MineColumnHead column={column()} menu={menu({ moveState: undefined })} testID="head-due" />);
    fireEvent.click(screen.getByTestId('head-due-trigger'));

    expect(screen.queryByTestId('head-due-move-group')).toBeNull();
  });

  it('disables move-left exactly when moveState says so, and leaves move-right enabled', () => {
    render(
      <MineColumnHead
        column={column()}
        menu={menu({ moveState: { disabledLeft: true, disabledRight: false, hideDisabled: false } })}
        testID="head-due"
      />
    );
    fireEvent.click(screen.getByTestId('head-due-trigger'));

    expect(screen.getByTestId('head-due-move-left').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('head-due-move-right').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('disables move-right exactly when moveState says so', () => {
    render(
      <MineColumnHead
        column={column()}
        menu={menu({ moveState: { disabledLeft: false, disabledRight: true, hideDisabled: false } })}
        testID="head-due"
      />
    );
    fireEvent.click(screen.getByTestId('head-due-trigger'));

    expect(screen.getByTestId('head-due-move-right').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('head-due-move-left').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('disables hide at one visible column', () => {
    render(
      <MineColumnHead
        column={column()}
        menu={menu({ moveState: { disabledLeft: false, disabledRight: false, hideDisabled: true } })}
        testID="head-due"
      />
    );
    fireEvent.click(screen.getByTestId('head-due-trigger'));

    expect(screen.getByTestId('head-due-hide').getAttribute('aria-disabled')).toBe('true');
  });

  it('pressing move-left calls onMove("left")', () => {
    const onMove = vi.fn();

    render(<MineColumnHead column={column()} menu={menu({ onMove })} testID="head-due" />);
    fireEvent.click(screen.getByTestId('head-due-trigger'));
    fireEvent.click(screen.getByTestId('head-due-move-left'));

    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenCalledWith('left');
  });

  it('pressing move-right calls onMove("right")', () => {
    const onMove = vi.fn();

    render(<MineColumnHead column={column()} menu={menu({ onMove })} testID="head-due" />);
    fireEvent.click(screen.getByTestId('head-due-trigger'));
    fireEvent.click(screen.getByTestId('head-due-move-right'));

    expect(onMove).toHaveBeenCalledWith('right');
  });

  it('pressing hide calls onHide', () => {
    const onHide = vi.fn();

    render(<MineColumnHead column={column()} menu={menu({ onHide })} testID="head-due" />);
    fireEvent.click(screen.getByTestId('head-due-trigger'));
    fireEvent.click(screen.getByTestId('head-due-hide'));

    expect(onHide).toHaveBeenCalledTimes(1);
  });

  it('a disabled move-left does not call onMove when clicked', () => {
    const onMove = vi.fn();

    render(
      <MineColumnHead
        column={column()}
        menu={menu({ onMove, moveState: { disabledLeft: true, disabledRight: false, hideDisabled: false } })}
        testID="head-due"
      />
    );
    fireEvent.click(screen.getByTestId('head-due-trigger'));
    fireEvent.click(screen.getByTestId('head-due-move-left'));

    expect(onMove).not.toHaveBeenCalled();
  });

  it('the panel stays open after a move — pressing move-left repeatedly needs no re-open', () => {
    render(<MineColumnHead column={column()} menu={menu()} testID="head-due" />);
    fireEvent.click(screen.getByTestId('head-due-trigger'));
    fireEvent.click(screen.getByTestId('head-due-move-left'));

    expect(screen.getByTestId('head-due-panel')).toBeTruthy();
  });
});

describe('the keyboard', () => {
  it('closes the panel on Escape', () => {
    render(<MineColumnHead column={column()} menu={menu()} testID="head-due" />);

    fireEvent.click(screen.getByTestId('head-due-trigger'));
    expect(screen.getByTestId('head-due-panel')).toBeTruthy();

    fireEvent.keyDown(screen.getByTestId('head-due-trigger'), { key: 'Escape' });

    expect(screen.queryByTestId('head-due-panel')).toBeNull();
  });
});

/**
 * The heading's own line, and a defect the user reported by eye on 2026-09-10:
 * "at small screen sizes the arrow with column options is not clickable".
 *
 * ⚠️ BLADE FIXED THE IDENTICAL BUG AND LEFT THE MEASUREMENT BEHIND
 * (`app.css:6774-6779`): "the sort link asked for 68px and the chevron 18
 * inside 71px of cell, and because an `inline-flex` box's `min-width` defaults
 * to its content's, the link refused to shrink and pushed the chevron 15px PAST
 * the cell." Two declarations answer it — `overflow: hidden` so the words
 * cannot leave the box (`app.css:6763`), and `justify-content: space-between`
 * so the control sits at the column's right edge rather than against a short
 * word (`:6759`). Neither was here.
 *
 * ⚠️ AND THE CLIP IS ON THE INNER ROW, NOT ON THE HEAD. The menu panel is
 * `position: absolute` inside the head; clipping there would clip the open
 * menu to a 17px strip. Blade never faces the choice — its menu is a UIkit
 * dropdown reparented to `<body>`.
 */
describe('the heading line cannot spill into the next column', () => {
  const lineOf = (testID: string): HTMLElement => screen.getByTestId(`${testID}-line`);

  it('clips its own words and pins the control to the right edge', () => {
    render(<MineColumnHead column={column()} menu={menu()} testID="head-due" />);

    const row = lineOf('head-due');

    // ⚠️ THE LONGHANDS, NOT THE SHORTHAND. react-native-web writes
    // `overflow-x`/`overflow-y` and never `overflow`, and jsdom does not
    // synthesise the shorthand back — asserting `.overflow` reads `''` on a
    // box that is clipping perfectly well.
    expect(getComputedStyle(row).overflowX).toBe('hidden');
    expect(getComputedStyle(row).overflowY).toBe('hidden');
    expect(getComputedStyle(row).justifyContent).toBe('space-between');
  });

  it('does NOT clip the head itself, which is what the open menu hangs off', () => {
    render(<MineColumnHead column={column()} menu={menu()} testID="head-due" />);

    fireEvent.click(screen.getByTestId('head-due-trigger'));

    const head = screen.getByTestId('head-due');
    const panel = screen.getByTestId('head-due-panel');

    expect(getComputedStyle(head).overflowX).not.toBe('hidden');
    expect(head.contains(panel)).toBe(true);
    expect(lineOf('head-due').contains(panel)).toBe(false);
  });
});
