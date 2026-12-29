import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { BoardsStrip, type HomeBoardsShape } from '../../../components/app/home/BoardsStrip';
import type { BoardTileShape } from '../../../components/app/home/BoardTile';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function tile(overrides: Partial<BoardTileShape> = {}): BoardTileShape {
  return {
    id: 1,
    name: 'Marketing',
    href: '/spaces/1-marketing',
    face: { kind: 'class', class: 'fas fa-bullhorn', emoji: null, url: null },
    accent: null,
    openText: '4 open',
    lateText: null,
    ...overrides,
  };
}

function boards(overrides: Partial<HomeBoardsShape> = {}): HomeBoardsShape {
  return {
    heading: 'Your spaces',
    headingId: 'boards-title',
    allHref: '/spaces',
    allLabel: 'All spaces',
    tabs: null,
    recent: [tile({ id: 1, name: 'Marketing' })],
    pinned: [],
    ...overrides,
  };
}

describe('the filter — drawn only where it has two answers', () => {
  it('draws no tab strip when tabs is null', () => {
    render(<BoardsStrip boards={boards({ tabs: null })} icon={icon} />);

    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it('draws the recent/pinned tabs when tabs is set, and switches between the two rows', () => {
    render(
      <BoardsStrip
        boards={boards({
          tabs: { recent: 'Recent', pinned: 'Pinned', label: 'Your spaces' },
          recent: [tile({ id: 1, name: 'Marketing' })],
          pinned: [tile({ id: 2, name: 'Design' })],
        })}
        icon={icon}
      />
    );

    expect(screen.getByText('Marketing')).toBeTruthy();
    expect(screen.queryByText('Design')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Pinned' }));

    expect(screen.getByText('Design')).toBeTruthy();
    expect(screen.queryByText('Marketing')).toBeNull();
  });
});

describe('onOpenBoard/onAllBoards — a host with no real link presses instead', () => {
  it('draws no href on a tile and presses onOpenBoard with the board id', () => {
    const onOpenBoard = vi.fn();
    render(<BoardsStrip boards={boards({ recent: [tile({ id: 7, name: 'Marketing' })] })} icon={icon} onOpenBoard={onOpenBoard} />);

    const tileEl = screen.getByText('Marketing').closest('a, [role="button"]');
    expect(tileEl?.tagName).not.toBe('A');

    fireEvent.click(screen.getByText('Marketing'));

    expect(onOpenBoard).toHaveBeenCalledWith(7);
  });

  it('draws no href on "All spaces" and presses onAllBoards instead', () => {
    const onAllBoards = vi.fn();
    render(<BoardsStrip boards={boards({ allHref: '/spaces', allLabel: 'All spaces' })} icon={icon} onAllBoards={onAllBoards} />);

    const allEl = screen.getByText('All spaces').closest('a, [role="button"]');
    expect(allEl?.tagName).not.toBe('A');

    fireEvent.click(screen.getByText('All spaces'));

    expect(onAllBoards).toHaveBeenCalled();
  });

  it('is unchanged without the pair — a real href on both', () => {
    const { container } = render(<BoardsStrip boards={boards({ recent: [tile({ id: 7, name: 'Marketing' })] })} icon={icon} />);

    expect(container.querySelectorAll('a').length).toBeGreaterThan(0);
  });
});

describe('"See all"', () => {
  it('is a real link to allHref', () => {
    const { container } = render(<BoardsStrip boards={boards({ allHref: '/spaces', allLabel: 'All spaces' })} icon={icon} />);

    const link = Array.from(container.querySelectorAll('a')).find((a) => a.textContent?.includes('All spaces'));

    expect(link?.getAttribute('href')).toBe('/spaces');
  });
});

// Desktop parity with the previous Home.tsx (pre-4f33db3e): a pinned marker,
// an accessible name naming the board and its workspace, and an empty-state
// message — none of which the web asks for, so all three stay optional and
// leave the web's own calls (no `pinnedIcon`/`boardLabel`/`empty`) unchanged.
describe('pinnedIcon — a marker beside a pinned board\'s name', () => {
  it('is drawn only for a pinned board, and only when the host passes one', () => {
    render(
      <BoardsStrip
        boards={boards({ recent: [tile({ id: 1, name: 'Marketing', pinned: true }), tile({ id: 2, name: 'Design', pinned: false })] })}
        icon={icon}
        pinnedIcon={<span data-testid="pin-marker">◆</span>}
      />
    );

    const marketing = screen.getByText('Marketing').closest('a, [role="button"]');
    const design = screen.getByText('Design').closest('a, [role="button"]');
    expect(marketing?.querySelector('[data-testid="pin-marker"]')).not.toBeNull();
    expect(design?.querySelector('[data-testid="pin-marker"]')).toBeNull();
  });

  it('draws nothing for a pinned board when the host passes no pinnedIcon, like the web', () => {
    const { container } = render(<BoardsStrip boards={boards({ recent: [tile({ id: 1, name: 'Marketing', pinned: true })] })} icon={icon} />);

    expect(container.querySelector('[data-testid="pin-marker"]')).toBeNull();
  });
});

describe('boardLabel — a per-board accessible name', () => {
  it('sets the tile\'s accessible name from the host\'s labeller', () => {
    render(
      <BoardsStrip
        boards={boards({ recent: [tile({ id: 1, name: 'Marketing', workspace: 'Acme' })] })}
        icon={icon}
        onOpenBoard={() => {}}
        boardLabel={(board) => `Open space: ${board.name} — ${board.workspace}`}
      />
    );

    expect(screen.getByRole('button', { name: 'Open space: Marketing — Acme' })).toBeTruthy();
  });
});

describe('empty — drawn in place of the row when it has nothing to show', () => {
  it('draws the recent message when the recent row is empty', () => {
    render(<BoardsStrip boards={boards({ recent: [] })} icon={icon} empty={{ recent: 'No spaces yet.', pinned: 'No pinned spaces yet.' }} />);

    expect(screen.getByText('No spaces yet.')).toBeTruthy();
  });

  it('draws the pinned message on the pinned tab, not the recent one', () => {
    render(
      <BoardsStrip
        boards={boards({
          tabs: { recent: 'Recent', pinned: 'Pinned', label: 'Your spaces' },
          recent: [tile({ id: 1, name: 'Marketing' })],
          pinned: [],
        })}
        icon={icon}
        empty={{ recent: 'No spaces yet.', pinned: 'No pinned spaces yet.' }}
      />
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Pinned' }));

    expect(screen.getByText('No pinned spaces yet.')).toBeTruthy();
    expect(screen.queryByText('Marketing')).toBeNull();
  });

  it('draws nothing extra for an empty row when the host passes no empty prop, like the web', () => {
    const { container } = render(<BoardsStrip boards={boards({ recent: [] })} icon={icon} />);

    expect(container.textContent).not.toContain('No spaces yet.');
  });
});

describe('the day sheet mode — figureLabels', () => {
  const figureLabels = { open: 'Open', late: 'Late', done: 'Done this week' };
  const figured = (id: number, name: string) => tile({ id, name, figures: { open: 4, late: 2, done: 1 } });

  it('draws the figures on each tile and a level-2 heading, and no arrow glyph on "All spaces"', () => {
    render(<BoardsStrip boards={boards({ recent: [figured(1, 'Marketing'), figured(2, 'Design')] })} icon={icon} figureLabels={figureLabels} />);

    expect(screen.getAllByText('Done this week')).toHaveLength(2);
    expect(screen.queryByText('4 open')).toBeNull();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Your spaces');
    expect(screen.queryByTestId('icon:fas fa-arrow-right')).toBeNull();
  });

  it('wraps into a grid where the strip is one row', () => {
    const { unmount } = render(<BoardsStrip boards={boards({ recent: [figured(1, 'Marketing')] })} icon={icon} figureLabels={figureLabels} testID="strip" />);
    const grid = screen.getByTestId('strip-row');
    expect(getComputedStyle(grid).flexWrap).toBe('wrap');
    unmount();

    render(<BoardsStrip boards={boards({ recent: [tile({ id: 1, name: 'Marketing' })] })} icon={icon} testID="strip" />);
    expect(getComputedStyle(screen.getByTestId('strip-row')).flexWrap).not.toBe('wrap');
  });

  it('draws placeholders as dashed tiles with their text', () => {
    const { container } = render(<BoardsStrip boards={boards({ recent: [figured(1, 'Marketing')] })} icon={icon} figureLabels={figureLabels} placeholders={['Pick a space', 'Pick another']} />);

    expect(container.querySelectorAll('[data-board-none]')).toHaveLength(2);
    expect(screen.getByText('Pick a space')).toBeTruthy();
    expect(screen.getByText('Pick another')).toBeTruthy();
  });

  it('draws placeholders instead of the empty message when no tile is left', () => {
    render(<BoardsStrip boards={boards({ recent: [], recentEmpty: 'No spaces yet.' })} icon={icon} figureLabels={figureLabels} placeholders={['Pick a space']} />);

    expect(screen.getByText('Pick a space')).toBeTruthy();
    expect(screen.queryByText('No spaces yet.')).toBeNull();
  });

  it('draws the tileCorner result over the matching tile only', () => {
    render(
      <BoardsStrip
        boards={boards({ recent: [figured(1, 'Marketing'), figured(2, 'Design')] })}
        icon={icon}
        figureLabels={figureLabels}
        tileCorner={(board) => (board.id === 2 ? <span data-testid="corner">hide {board.name}</span> : null)}
      />
    );

    const corner = screen.getByTestId('corner');
    expect(corner.textContent).toBe('hide Design');
    expect(screen.getAllByTestId('corner')).toHaveLength(1);
    expect(corner.parentElement?.textContent).toContain('Design');
    expect(corner.parentElement?.textContent).not.toContain('Marketing');
  });

  it('ignores placeholders and tileCorner without figureLabels', () => {
    const { container } = render(
      <BoardsStrip
        boards={boards({ recent: [tile({ id: 1, name: 'Marketing' })] })}
        icon={icon}
        placeholders={['Pick a space']}
        tileCorner={() => <span data-testid="corner" />}
      />
    );

    expect(screen.getByText('Marketing')).toBeTruthy();
    expect(screen.getByText('4 open')).toBeTruthy();
    expect(container.querySelector('[data-board-none]')).toBeNull();
    expect(screen.queryByTestId('corner')).toBeNull();
  });
});
