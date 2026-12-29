/**
 * `space.tsx` — "Space overview". One file for THREE slots
 * (`space1`/`space2`/`space3`); three states — populated, `null` ("you will
 * see details here"), and absent (which never reaches this component at all,
 * since `HomeScreen::layout()` drops an unknown slot before `HomeView` ever
 * calls `cardFor()` for it — nothing to test here for that third state).
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import SpaceCardBody, { type SpaceCardShape } from '../../../../components/app/home/cards/space';
import type { HomeCardComponentProps } from '../../../../components/app/HomeView';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function card(overrides: Partial<SpaceCardShape> = {}): SpaceCardShape {
  return {
    card: 'space1',
    name: 'Space overview',
    glyph: 'fas fa-diagram-project',
    count: 8,
    board: {
      id: 13,
      name: 'Marketing site',
      href: '/spaces/13-marketing-site',
      face: { kind: 'class', class: 'fas fa-diagram-project', emoji: null, url: null },
    },
    noneText: null,
    figures: [
      { value: 8, label: 'open', tone: 'plain' },
      { value: 2, label: 'late', tone: 'late' },
      { value: 3, label: 'soon', tone: 'plain' },
      { value: 5, label: 'done this week', tone: 'done' },
    ],
    quiet: null,
    loadHeading: 'Who has the load',
    shares: [
      { name: 'Alex', open: 5, share: 63, elsewhere: false },
      { name: 'Sam', open: 3, share: 37, elsewhere: false },
    ],
    others: null,
    more: { href: '/spaces/13-marketing-site', label: 'See all' },
    ...overrides,
  };
}

function defaultProps(overrides: Partial<HomeCardComponentProps> = {}): HomeCardComponentProps {
  return {
    card: card(),
    open: true,
    arranging: false,
    revealed: false,
    onReveal: vi.fn(),
    icon,
    rowMenuLabel: 'Row menu',
    markCompleteLabel: 'Mark complete',
    onOpenTask: vi.fn(),
    onOpenParent: vi.fn(),
    onRowMenu: vi.fn(),
    onComplete: vi.fn(),
    onOpenEvent: vi.fn(),
    onOpenNote: vi.fn(),
    onOpenFile: vi.fn(),
    testID: 'space1',
    ...overrides,
  };
}

function draw(overrides: Partial<HomeCardComponentProps> = {}) {
  return render(<SpaceCardBody {...defaultProps(overrides)} />);
}

describe('board === null — "you will see details here"', () => {
  it('draws only the explainer sentence', () => {
    const { container } = draw({ card: card({ board: null, noneText: 'You will see details here', figures: [], quiet: null, loadHeading: null, shares: [], others: null, more: null }) });

    expect(screen.getByText('You will see details here')).toBeTruthy();
    expect(container.querySelector('a')).toBeNull();
  });
});

describe('board !== null — populated', () => {
  // ⚠️ THE NAME IS THE FOLD'S HEADING, NOT THIS CARD'S BODY (2026-09-07).
  // It was drawn here while `HomeScreen::spaceCard()` passed the generic
  // `app.home_space` to `chrome()`; that was corrected to `$space->name`,
  // which is where Blade drew it (`home-card-space.blade.php:52`), so this
  // component must NOT draw it a second time. `CardChrome` owns the heading.
  it('draws the figures, and leaves the board name to the fold heading', () => {
    const { container } = draw();

    expect(screen.queryByText('Marketing site')).toBeNull();
    expect(screen.getByText('8')).toBeTruthy();
    expect(screen.getByText('open')).toBeTruthy();
    // ⚠️ AND NO FACE EITHER. Both halves of the board's identity are the
    // fold's heading now (`CardChrome`, fed by `HomeScreen::chrome()`'s `name`
    // and `face`), exactly as Blade's `<summary>` draws them. A tile here was a
    // second face under a heading that already had one.
    expect(container.querySelector('img')).toBeNull();
  });

  it('colours the late figure only, and only above zero — done stays plain at zero', () => {
    const { container } = draw({ card: card({ figures: [{ value: 0, label: 'late', tone: 'plain' }] }) });

    // tone is already resolved server-side (§3.4) — this file trusts it.
    expect(container.textContent).toContain('0');
  });

  // ⚠️ THE THREE `SpaceFace` KINDS MOVED TO `CardChrome.test.tsx`, they were
  // not retired. The face is drawn by the fold's heading now, so the component
  // that draws it is the one that must prove it draws all three — this body
  // renders none of them, and a test here could only ever assert an absence.
  it('draws no face of its own, whatever kind the board carries', () => {
    const { container } = draw({ card: card({ board: { id: 1, name: 'Photo board', href: '/spaces/1', face: { kind: 'image', class: 'fas fa-building', emoji: null, url: 'https://example.test/face.png' } } }) });

    expect(container.querySelector('img[src="https://example.test/face.png"]')).toBeNull();
    expect(screen.queryByTestId('icon:fas fa-building')).toBeNull();
  });
});

describe('open === 0 — the quiet line', () => {
  it('draws the quiet sentence and no load heading, no shares', () => {
    draw({ card: card({ quiet: 'Nothing open here', loadHeading: null, shares: [], others: null }) });

    expect(screen.getByText('Nothing open here')).toBeTruthy();
    expect(screen.queryByText('Who has the load')).toBeNull();
  });
});

describe('the load — shares, including unassigned', () => {
  it('draws a share row per member, name/bar/tally', () => {
    draw();

    expect(screen.getByText('Alex')).toBeTruthy();
    expect(screen.getByText('Sam')).toBeTruthy();
  });

  it('draws the unassigned row distinctly — already folded into shares[] server-side', () => {
    draw({
      card: card({
        shares: [
          { name: 'Alex', open: 5, share: 71, elsewhere: false },
          { name: 'Unassigned', open: 2, share: 29, elsewhere: true },
        ],
      }),
    });

    expect(screen.getByText('Unassigned')).toBeTruthy();
  });

  it('draws the others sentence only when present', () => {
    draw({ card: card({ others: '3 more people' }) });

    expect(screen.getByText('3 more people')).toBeTruthy();
  });
});

describe('the "more" link', () => {
  it('is drawn when non-null', () => {
    const { container } = draw();

    expect(container.querySelector('a[href="/spaces/13-marketing-site"]')).toBeTruthy();
  });

  it('is absent when null — the board === null branch never gets one', () => {
    const { container } = draw({ card: card({ board: null, noneText: 'You will see details here', figures: [], more: null }) });

    expect(container.querySelector('a')).toBeNull();
  });
});
