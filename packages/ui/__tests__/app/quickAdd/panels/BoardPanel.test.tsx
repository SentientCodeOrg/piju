/**
 * `BoardPanel` — quick add's destination panel, driven as the real
 * component rather than through `groupBoards`/`filterBoards` directly: see
 * this file's own mutation table in the batch's report for what each case
 * below is standing guard over.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { BoardPanel, type BoardPanelProps } from '../../../../components/app/quickAdd/panels/BoardPanel';
import type { Board, Group } from '../../../../components/app/quickAdd/quickAddSpec';

const LABELS = { pickFilter: 'Type to narrow…', boardNoMatch: 'Nothing matches that.' };

function board(overrides: Partial<Board> = {}): Board {
  return {
    id: 1,
    name: 'My tasks',
    spaceId: null,
    workspace: '',
    tenantId: null,
    ...overrides,
  };
}

function group(overrides: Partial<Group<Board>> = {}): Group<Board> {
  return { key: '', name: '', boards: [], ...overrides };
}

/**
 * `SearchOverlay.test.tsx`'s own stub: a glyph is a marked, empty span. The
 * channel is REQUIRED on every view in this family (`QuickAddIcon`'s own
 * docblock), so every suite has to hand one in — which is the point: a test
 * that could leave it out is a test that would not notice a component drawing
 * a Unicode stand-in instead.
 */
function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function drawProps(overrides: Partial<BoardPanelProps> = {}): BoardPanelProps {
  return {
    labels: LABELS,
    icon,
    groups: [],
    chosen: null,
    filter: '',
    onChangeFilter: vi.fn(),
    onPick: vi.fn(),
    testID: 'board-panel',
    ...overrides,
  };
}

function draw(overrides: Partial<BoardPanelProps> = {}) {
  return render(<BoardPanel {...drawProps(overrides)} />);
}

describe('BoardPanel', () => {
  it('draws a heading only for a named group, and none for the unnamed personal one', () => {
    const personal = group({ key: '', name: '', boards: [board({ id: 'personal', name: 'My tasks' })] });
    const marketing = group({
      key: '2',
      name: 'Marketing',
      boards: [board({ id: 5, name: 'Launch', workspace: 'Marketing', tenantId: 2 })],
    });

    draw({ groups: [personal, marketing] });

    expect(screen.queryByTestId('board-panel-group-personal')).toBeNull();
    expect(screen.getByTestId('board-panel-group-2').textContent).toBe('Marketing');
    expect(screen.getByTestId('board-panel-row-personal').textContent).toContain('My tasks');
    expect(screen.getByTestId('board-panel-row-5').textContent).toContain('Launch');
  });

  /**
   * ⚠️ THE TICK IS THE INJECTED MARK, NOT A CHARACTER THIS FILE PICKED. An
   * earlier draft of this panel declared an OPTIONAL `icon` with a plain `✓`
   * behind it, and nothing in this suite noticed the difference — which is how
   * three separate batches each invented a Unicode stand-in of their own. The
   * channel is required now, and this is the case that says the panel uses it.
   */
  it('draws the tick from the injected icon channel, never a character of its own', () => {
    draw({ groups: [group({ boards: [board()] })], chosen: board() });

    expect(screen.getByTestId('icon:fas fa-check')).toBeTruthy();
    expect(screen.getByTestId('board-panel-row-1').textContent).not.toContain('\u2713');
  });

  it('ticks the chosen board and calls onPick with the pressed one', () => {
    const onPick = vi.fn();
    const a = board({ id: 1, name: 'My tasks' });
    const b = board({ id: 2, name: 'Launch', workspace: 'Marketing', tenantId: 2 });

    draw({
      groups: [group({ boards: [a] }), group({ key: '2', name: 'Marketing', boards: [b] })],
      chosen: b,
      onPick,
    });

    expect(screen.getByTestId('board-panel-row-1').getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByTestId('board-panel-row-2').getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByTestId('board-panel-row-1'));

    expect(onPick).toHaveBeenCalledWith(a);
  });

  it('narrows the rows by a case-insensitive match on the name or the workspace', () => {
    const marketing = board({ id: 1, name: 'Launch plan', workspace: 'Marketing', tenantId: 2 });
    const sales = board({ id: 2, name: 'Pipeline', workspace: 'Sales', tenantId: 3 });

    const { rerender } = draw({
      groups: [
        group({ key: '2', name: 'Marketing', boards: [marketing] }),
        group({ key: '3', name: 'Sales', boards: [sales] }),
      ],
      filter: 'LAUNCH',
    });

    expect(screen.queryByTestId('board-panel-row-1')).not.toBeNull();
    expect(screen.queryByTestId('board-panel-row-2')).toBeNull();

    // A term matching the WORKSPACE keeps every board under it, not just the
    // one whose own name happens to match — `filterBoards`'s own rule.
    rerender(
      <BoardPanel
        {...drawProps({
          groups: [
            group({ key: '2', name: 'Marketing', boards: [marketing] }),
            group({ key: '3', name: 'Sales', boards: [sales] }),
          ],
          filter: 'sales',
        })}
      />,
    );

    expect(screen.queryByTestId('board-panel-row-1')).toBeNull();
    expect(screen.queryByTestId('board-panel-row-2')).not.toBeNull();
  });

  it('hides the filter field under BOARD_FILTER_FROM boards and shows it from that count on', () => {
    const seven = Array.from({ length: 7 }, (_, i) => board({ id: i + 1, name: `Board ${i + 1}` }));
    const eight = seven.concat([board({ id: 8, name: 'Board 8' })]);

    const { rerender } = draw({ groups: [group({ boards: seven })] });

    expect(screen.queryByTestId('board-panel-filter')).toBeNull();

    rerender(<BoardPanel {...drawProps({ groups: [group({ boards: eight })] })} />);

    expect(screen.queryByTestId('board-panel-filter')).not.toBeNull();
  });

  /**
   * ⚠️ THE THRESHOLD IS COUNTED OVER `props.groups`, WHICH IS WHY THE PANEL
   * MUST BE HANDED ALL OF THEM. Count it over what the term LEAVES and the
   * field disappears under the reader's own hand the moment their typing
   * narrows the list below eight — the filter erasing its own control. The box
   * owns the term and the panel owns applying it (`BoardPanelProps.groups`'s
   * own docblock), so this is the half that must hold on this side of it.
   */
  it('keeps the filter field while a typed term narrows the rows below the threshold', () => {
    const eight = Array.from({ length: 8 }, (unused, i) => board({ id: i + 1, name: `Board ${i + 1}` }));

    draw({ groups: [group({ boards: eight })], filter: 'Board 3' });

    expect(screen.getByTestId('board-panel-rows').children).toHaveLength(1);
    expect(screen.queryByTestId('board-panel-filter')).not.toBeNull();
  });

  it('calls onChangeFilter as the field changes', () => {
    const onChangeFilter = vi.fn();
    const eight = Array.from({ length: 8 }, (_, i) => board({ id: i + 1, name: `Board ${i + 1}` }));

    draw({ groups: [group({ boards: eight })], onChangeFilter });

    fireEvent.change(screen.getByTestId('board-panel-filter'), { target: { value: 'lau' } });

    expect(onChangeFilter).toHaveBeenCalledWith('lau');
  });

  /**
   * ⚠️ ROUND 4b-ii, FINDING 2 (HALF OF IT — see `BoardPanel.tsx`'s own top
   * docblock for the half that belongs to `QuickAddBox.tsx`). `box.ts:2710`
   * focuses the field once it is done painting the panel, guarded by the
   * SAME "is it even shown" condition — a hidden field is never focused.
   * `QuickAddBox.tsx` mounts a fresh `BoardPanel` on every open (`{props.
   * panel === 'board' && (<BoardPanel …/>)}`), so `autoFocus`-on-mount
   * reproduces "focused on every open" with no imperative call needed.
   */
  it('focuses the filter field once it is shown, on mount', () => {
    const eight = Array.from({ length: 8 }, (_, i) => board({ id: i + 1, name: `Board ${i + 1}` }));

    draw({ groups: [group({ boards: eight })] });

    expect(document.activeElement).toBe(screen.getByTestId('board-panel-filter'));
  });

  it('never focuses a field that is not drawn at all — below the threshold, there is nothing to focus', () => {
    const seven = Array.from({ length: 7 }, (_, i) => board({ id: i + 1, name: `Board ${i + 1}` }));

    draw({ groups: [group({ boards: seven })] });

    expect(screen.queryByTestId('board-panel-filter')).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it('appends #id only where two rows in one group share a name, keeping the personal group separate from a workspace of the same name', () => {
    const a = board({ id: 'personal', name: 'My tasks', spaceId: null });
    const b = board({ id: 'personal:2', name: 'My tasks', spaceId: null });
    const lone = board({ id: 9, name: 'My tasks', workspace: 'Marketing', tenantId: 2 });

    draw({
      groups: [
        group({ key: '', name: '', boards: [a, b] }),
        group({ key: '2', name: 'Marketing', boards: [lone] }),
      ],
    });

    expect(screen.getByTestId('board-panel-row-personal-hint').textContent).toBe('#personal');
    expect(screen.getByTestId('board-panel-row-personal:2-hint').textContent).toBe('#personal:2');
    // Nothing collides with the lone "My tasks" under Marketing — one row,
    // no hint drawn at all.
    expect(screen.queryByTestId('board-panel-row-9-hint')).toBeNull();
  });

  it('shows the no-match paragraph only once every group has been filtered to nothing', () => {
    const a = board({ id: 1, name: 'Launch' });

    const { rerender } = draw({ groups: [group({ boards: [a] })], filter: '' });

    expect(screen.queryByTestId('board-panel-empty')).toBeNull();

    rerender(<BoardPanel {...drawProps({ groups: [group({ boards: [a] })], filter: 'zzz' })} />);

    expect(screen.getByTestId('board-panel-empty').textContent).toBe(LABELS.boardNoMatch);
  });

  // ── round 4b-ii — finding 3: the filter does not scroll with its rows ────
  /**
   * ⚠️ jsdom HAS NO SCROLLING AND NO LAYOUT, so none of these watches a field
   * stay put on screen — that is measured in a real Chrome against a real
   * 16-board list (`scratchpad/fixlast/`, per this round's brief). What they
   * pin is the STRUCTURE that makes it stay put: which element scrolls, and
   * which side of it the field is on. A regression that puts the field back
   * inside the scroller is a regression in exactly this containment, and it
   * is silent everywhere else.
   */
  describe('the filter sits outside the scroller', () => {
    const sixteen = () =>
      Array.from({ length: 16 }, (_, i) => board({ id: i + 1, name: `Board ${i + 1}` }));

    it('does not put the field inside the box that scrolls', () => {
      draw({ groups: [group({ boards: sixteen() })] });

      const scroller = screen.getByTestId('board-panel-scroll');
      const field = screen.getByTestId('board-panel-filter');

      expect(scroller.contains(field)).toBe(false);
      expect(screen.getByTestId('board-panel').contains(field)).toBe(true);
    });

    it('puts the rows, and the no-match line, inside it', () => {
      const { rerender } = draw({ groups: [group({ boards: sixteen() })] });

      expect(screen.getByTestId('board-panel-scroll').contains(screen.getByTestId('board-panel-rows'))).toBe(true);

      rerender(<BoardPanel {...drawProps({ groups: [group({ boards: sixteen() })], filter: 'zzz' })} />);

      expect(screen.getByTestId('board-panel-scroll').contains(screen.getByTestId('board-panel-empty'))).toBe(true);
    });

    /**
     * ⚠️ AND THE FIELD IS STILL PINNED BY NOTHING — no `position` of its own.
     * The Blade reaches `position: sticky` here and Tier A refuses it; a
     * later draft reaching for `absolute` instead would take the field out of
     * flow, leave the rows to slide up underneath it, and pass every other
     * test in this file.
     */
    it('pins the field with its place in the flow, never with a position', () => {
      draw({ groups: [group({ boards: sixteen() })] });

      const placed = getComputedStyle(screen.getByTestId('board-panel-filter')).position;

      expect(placed === '' || placed === 'static' || placed === 'relative').toBe(true);
    });

    /**
     * ⚠️ THE SCROLLER TAKES ITS CONTENT'S HEIGHT, NOT THE PANEL'S.
     * `ScrollView`'s own base style is `flexGrow: 1`, which would stretch a
     * two-board panel to the full cap — a tall empty box under two rows, on
     * every list short enough not to need a scroller at all.
     */
    it('does not stretch to fill a panel that has room to spare', () => {
      draw({ groups: [group({ boards: [board({ id: 1, name: 'Launch' })] })] });

      expect(getComputedStyle(screen.getByTestId('board-panel-scroll')).flexGrow).toBe('0');
    });

    /**
     * ⚠️ AND THE ROOT IS WHAT THE CAP ABOVE SQUEEZES — without this every
     * other case in this describe still passes while the fix is inverted.
     * `QuickAddBox.tsx`'s `styles.panel` caps the height AND carries
     * `overflowY: 'auto'`, so a root that cannot shrink does not spill out of
     * the panel: the PANEL becomes the scroller, the `ScrollView` below never
     * scrolls at all, and the field — inside that panel — scrolls away with
     * the rows after all, which is the whole defect back. Measured in a real
     * Chrome, 2026-09-18, with these two properties taken out: at 40 boards
     * the panel scrolled 1025px, the scroller 0, and the field's top went from
     * 180.3px to -844.8px, off the panel entirely. Every test in both suites
     * was green in that state.
     */
    it('lets the cap above squeeze it, so the scroller inside is what gives', () => {
      draw({ groups: [group({ boards: sixteen() })] });

      const root = getComputedStyle(screen.getByTestId('board-panel'));

      expect(root.flexShrink).toBe('1');
      expect(root.minHeight).toBe('0px');
    });
  });
});
