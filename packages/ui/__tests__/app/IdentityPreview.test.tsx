/**
 * `IdentityPreview` — the live identity tile. Mirrors `App\Services\
 * SpaceGlyph`'s precedence (picture > emoji > glyph) from whatever `face` the
 * caller hands it; see the component's own docblock for why it takes the
 * SAME `SpaceFace` shape `Mast.tsx`/`SpaceRow.face` already use rather than
 * three raw `icon`/`emoji`/`color` fields.
 *
 * ⚠️ NO `@testing-library/jest-dom` HERE — this repo's other `ui/app` tests
 * (`AccessRoster.test.tsx`, `IdentityEditor.test.tsx`) assert on plain DOM
 * (`.textContent`, `.getAttribute(...)`, `queryByTestId(...)).toBeNull()`)
 * rather than `toBeInTheDocument`/`toHaveTextContent`; `vitest.setup.ts`
 * registers only Testing Library's own `cleanup`, no jest-dom matcher
 * extension, so this file matches the convention already in force.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { IdentityPreview, DEFAULT_FACE_CLASS } from '../../components/app/IdentityPreview';
import type { SpaceFace } from '../../components/app/Mast';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function draw(face: SpaceFace, color: string | null = null, name = 'Marketing site') {
  return render(<IdentityPreview name={name} face={face} color={color} icon={icon} />);
}

describe('IdentityPreview', () => {
  it('draws the name as typed, not a saved one', () => {
    draw({ kind: 'class', class: DEFAULT_FACE_CLASS, emoji: null, url: null }, null, 'A new board');

    expect(screen.getByTestId('identity-preview-name').textContent).toBe('A new board');
  });

  it('draws a nameField in place of the name line when one is given', () => {
    render(
      <IdentityPreview
        face={{ kind: 'class', class: DEFAULT_FACE_CLASS, emoji: null, url: null }}
        color={null}
        icon={icon}
        nameField={<span data-testid="custom-name-field">typed here</span>}
      />,
    );

    expect(screen.getByTestId('custom-name-field').textContent).toBe('typed here');
    expect(screen.queryByTestId('identity-preview-name')).toBeNull();
  });

  it('draws the glyph when nothing is chosen — SpaceGlyph::DEFAULT_CLASS', () => {
    draw({ kind: 'class', class: DEFAULT_FACE_CLASS, emoji: null, url: null });

    expect(screen.getByTestId('identity-preview-icon')).toBeTruthy();
    expect(screen.getByTestId(`icon:${DEFAULT_FACE_CLASS}`)).toBeTruthy();
    expect(screen.queryByTestId('identity-preview-emoji')).toBeNull();
  });

  it('draws a chosen icon class over the default', () => {
    draw({ kind: 'class', class: 'fas fa-rocket', emoji: null, url: null });

    expect(screen.getByTestId('icon:fas fa-rocket')).toBeTruthy();
  });

  it('draws the emoji, and hides the icon glyph, when the face is an emoji', () => {
    draw({ kind: 'emoji', class: DEFAULT_FACE_CLASS, emoji: '🌱', url: null });

    expect(screen.getByTestId('identity-preview-emoji').textContent).toBe('🌱');
    expect(screen.queryByTestId('identity-preview-icon')).toBeNull();
  });

  it('draws the picture when the face is an image, over the icon and the emoji', () => {
    draw({ kind: 'image', class: DEFAULT_FACE_CLASS, emoji: '🌱', url: 'https://example.test/board.png' });

    // react-native-web's `Image` renders both a background-image wrapper and a
    // real `<img>` (see `packages/ui/primitives.tsx`'s own note on why —
    // `defaultSource` puts the picture in the very first paint); `testID`
    // lands on the wrapper, so the `src` is read off the `<img>` inside it.
    const wrapper = screen.getByTestId('identity-preview-image');

    expect(wrapper.querySelector('img')?.getAttribute('src')).toBe('https://example.test/board.png');
    expect(screen.queryByTestId('identity-preview-icon')).toBeNull();
    expect(screen.queryByTestId('identity-preview-emoji')).toBeNull();
  });

  it('falls back to the icon when an image face carries no url', () => {
    draw({ kind: 'image', class: DEFAULT_FACE_CLASS, emoji: null, url: null });

    expect(screen.getByTestId('identity-preview-icon')).toBeTruthy();
  });

  it('accepts a colour without throwing, and ignores an invalid one', () => {
    expect(() => draw({ kind: 'class', class: DEFAULT_FACE_CLASS, emoji: null, url: null }, '#0ea472')).not.toThrow();
    expect(() => draw({ kind: 'class', class: DEFAULT_FACE_CLASS, emoji: null, url: null }, 'not-a-colour')).not.toThrow();
  });
});
