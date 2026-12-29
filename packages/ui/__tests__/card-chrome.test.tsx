import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { CardChrome } from '../components/app/home/CardChrome';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

describe('CardChrome', () => {
  it('draws the name and the glyph', () => {
    render(<CardChrome chrome={{ name: 'Latest files', glyph: 'fas fa-paperclip', count: 3 }} icon={icon} />);

    expect(screen.getByText('Latest files')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-paperclip')).toBeTruthy();
  });

  it('draws the count when it is a number, including nought', () => {
    render(<CardChrome chrome={{ name: 'Approvals', glyph: 'fas fa-stamp', count: 0 }} icon={icon} />);

    expect(screen.getByText('0')).toBeTruthy();
  });

  it('draws no badge at all when count is null — the space card with no board', () => {
    const { container } = render(<CardChrome chrome={{ name: 'Space overview', glyph: 'fas fa-diagram-project', count: null }} icon={icon} />);

    expect(container.textContent).not.toMatch(/\d/);
  });
});

/**
 * ⚠️ THE BOARD CARD'S FACE, RELOCATED FROM `cards/__tests__/space.test.tsx`.
 * The space card drew the board's picture/emoji as a tile in its own body while
 * the heading above it drew a generic icon — two faces on a card Blade gives
 * one, in the `<summary>` (`home-card-space.blade.php:42-52`). `HomeScreen::
 * chrome()` sends the whole `SpaceFace` now and the heading draws it, so the
 * three kinds are pinned here, on the component that renders them.
 */
describe('CardChrome — the board face', () => {
  const face = (over: Record<string, unknown> = {}) => ({
    kind: 'class' as const,
    class: 'fas fa-building',
    emoji: null,
    url: null,
    ...over,
  });

  it('falls back to the glyph class when the face is "class" — the default board', () => {
    render(<CardChrome chrome={{ name: 'No-face board', glyph: 'fas fa-building', count: 4, face: face() }} icon={icon} />);

    expect(screen.getByTestId('icon:fas fa-building')).toBeTruthy();
  });

  it('draws the emoji when the face is "emoji", and not the glyph', () => {
    render(<CardChrome chrome={{ name: 'Emoji board', glyph: 'fas fa-building', count: 4, face: face({ kind: 'emoji', emoji: '🚀' }) }} icon={icon} />);

    expect(screen.getByText('🚀')).toBeTruthy();
    expect(screen.queryByTestId('icon:fas fa-building')).toBeNull();
  });

  it('draws the picture when the face is "image", and not the glyph', () => {
    const { container } = render(
      <CardChrome chrome={{ name: 'Photo board', glyph: 'fas fa-building', count: 4, face: face({ kind: 'image', url: 'https://example.test/face.png' }) }} icon={icon} />
    );

    expect(container.querySelector('img[src="https://example.test/face.png"]')).toBeTruthy();
    expect(screen.queryByTestId('icon:fas fa-building')).toBeNull();
  });

  it('keeps drawing the glyph for every other card, which sends no face at all', () => {
    render(<CardChrome chrome={{ name: 'Latest files', glyph: 'fas fa-paperclip', count: 3 }} icon={icon} />);

    expect(screen.getByTestId('icon:fas fa-paperclip')).toBeTruthy();
  });
});
