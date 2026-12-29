/**
 * `BoardTile` — B2 of the adversarial review: `SpaceFace.kind` is
 * `'image' | 'emoji' | 'class'`, and `'class'` is the DEFAULT (a board with
 * neither a picture nor an emoji, which is most boards) — the fixture board
 * used in every earlier screenshot happened to carry an emoji, so a
 * `'class'` board drawing nothing went unnoticed. This file's first
 * `describe` block is that gap, closed.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import type { SpaceFace } from '../../../components/app/Mast';
import { BoardTile, type BoardTileProps, type BoardTileShape } from '../../../components/app/home/BoardTile';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function board(overrides: Partial<BoardTileShape> = {}): BoardTileShape {
  return {
    id: 3,
    name: 'Marketing',
    href: '/spaces/3-marketing',
    face: { kind: 'class', class: 'fas fa-bullhorn', emoji: null, url: null },
    accent: null,
    openText: '4 open',
    lateText: null,
    ...overrides,
  };
}

function draw(overrides: Partial<BoardTileProps> = {}) {
  return render(<BoardTile board={board()} icon={icon} testID="tile" {...overrides} />);
}

describe('B2 — SpaceFace.kind is "class", never "icon", and it is the default', () => {
  it('draws the class glyph for kind "class" — the case most boards are', () => {
    draw({ board: board({ face: { kind: 'class', class: 'fas fa-bullhorn', emoji: null, url: null } }) });

    expect(screen.getByTestId('icon:fas fa-bullhorn')).toBeTruthy();
  });

  it('draws the emoji for kind "emoji"', () => {
    draw({ board: board({ face: { kind: 'emoji', class: 'fas fa-bullhorn', emoji: '📣', url: null } }) });

    expect(screen.getByText('📣')).toBeTruthy();
  });

  it('draws an image for kind "image"', () => {
    const { container } = draw({ board: board({ face: { kind: 'image', class: 'fas fa-bullhorn', emoji: null, url: 'https://example.test/face.png' } }) });

    expect(container.querySelector('img')).toBeTruthy();
  });
});

describe('the tile', () => {
  it('is a real link to the board href', () => {
    const { container } = draw({ board: board({ href: '/spaces/3-marketing' }) });

    expect((container.querySelector('a') as HTMLAnchorElement).getAttribute('href')).toBe('/spaces/3-marketing');
  });

  it('draws the late text only when there is one', () => {
    const { unmount } = draw({ board: board({ lateText: null }) });

    expect(screen.queryByText(/overdue/)).toBeNull();
    unmount();

    draw({ board: board({ lateText: '3 overdue' }) });
    expect(screen.getByText('3 overdue')).toBeTruthy();
  });

  it('carries the late scope as the count\'s tooltip', () => {
    draw({ board: board({ lateText: '3 late', lateTitle: 'Late across the whole space' }) });

    expect(screen.getByText('3 late').getAttribute('title')).toBe('Late across the whole space');
  });
});

describe('a space whose icon class would draw nothing draws its first letter', () => {
  it('uses a bare legacy class (no style prefix) as "no icon"', () => {
    draw({ board: board({ name: 'demo space', face: { kind: 'class', class: 'fa-rocket', emoji: null, url: null } }) });

    expect(screen.getByText('D')).toBeTruthy();
    expect(screen.queryByTestId('icon:fa-rocket')).toBeNull();
  });

  it('draws the board columns glyph, a deliberate choice, and every prefixed spelling', () => {
    for (const cls of ['fas fa-table-columns', 'fa-solid fa-rocket', 'far fa-star', 'fa fa-star']) {
      const { unmount } = draw({ board: board({ name: 'demo space', face: { kind: 'class', class: cls, emoji: null, url: null } }) });

      expect(screen.getByTestId(`icon:${cls}`)).toBeTruthy();
      expect(screen.queryByText('D')).toBeNull();
      unmount();
    }
  });

  it('keeps a real chosen glyph', () => {
    draw({ board: board({ name: 'Zed', face: { kind: 'class', class: 'fas fa-rocket', emoji: null, url: null } }) });

    expect(screen.getByTestId('icon:fas fa-rocket')).toBeTruthy();
    expect(screen.queryByText('Z')).toBeNull();
  });
});

describe('the day sheet tile — board.figures with figureLabels', () => {
  const labels = { open: 'Open', late: 'Late', done: 'Done this week' };
  const valueOf = (label: string) => screen.getByText(label).previousElementSibling as HTMLElement;

  it('draws the three figures under their words, and not the compact open text', () => {
    draw({ board: board({ figures: { open: 4, late: 3, done: 11 } }), figureLabels: labels });

    expect(valueOf('Open').textContent).toBe('4');
    expect(valueOf('Late').textContent).toBe('3');
    expect(valueOf('Done this week').textContent).toBe('11');
    expect(screen.queryByText('4 open')).toBeNull();
  });

  it('colours the late figure only when there is something late', () => {
    const { unmount } = draw({ board: board({ figures: { open: 4, late: 0, done: 0 } }), figureLabels: labels });
    const calm = getComputedStyle(valueOf('Late')).color;
    unmount();

    draw({ board: board({ figures: { open: 4, late: 3, done: 0 } }), figureLabels: labels });
    const late = getComputedStyle(valueOf('Late')).color;

    expect(late).not.toBe('');
    expect(late).not.toBe(calm);
    // the open figure never takes the late colour
    expect(getComputedStyle(valueOf('Open')).color).toBe(calm);
  });

  it('keeps the name, the face and the real link', () => {
    const { container } = draw({ board: board({ figures: { open: 4, late: 0, done: 0 } }), figureLabels: labels });

    expect(screen.getByText('Marketing')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-bullhorn')).toBeTruthy();
    expect((container.querySelector('a') as HTMLAnchorElement).getAttribute('href')).toBe('/spaces/3-marketing');
  });

  it('draws the old compact tile without figureLabels, or without figures', () => {
    const { unmount } = draw({ board: board({ figures: { open: 4, late: 3, done: 1 } }) });
    expect(screen.getByText('4 open')).toBeTruthy();
    expect(screen.queryByText('Done this week')).toBeNull();
    unmount();

    draw({ board: board(), figureLabels: labels });
    expect(screen.getByText('4 open')).toBeTruthy();
    expect(screen.queryByText('Done this week')).toBeNull();
  });
});
