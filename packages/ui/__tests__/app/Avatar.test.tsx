/**
 * `Avatar` — the disc every screen draws a person (or team) as. Covers the
 * photo/initials split and, since the adversarial round found it: a broken
 * `avatar` URL falling back to the initials rather than drawing an empty or
 * broken image, and a later, different `avatar` getting its own chance to
 * load rather than staying stuck on a previous url's failure.
 */
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Avatar } from '../../components/app/Avatar';

// ⚠️ react-native-web PRELOADS WITH A HIDDEN `new window.Image()`, never the
// rendered `<img>`'s own `error`/`load` events — see `primitives.test.tsx`'s
// own note on `ImageLoader.load()`. A url containing "broken" settles as a
// failure on the next microtask, exactly as a real probe would settle
// asynchronously; anything else settles as a success.
class FakeImage {
  onerror: (() => void) | null = null;
  onload: (() => void) | null = null;

  set src(value: string) {
    queueMicrotask(() => {
      if (value.includes('broken')) {
        this.onerror?.();
      } else {
        this.onload?.();
      }
    });
  }
}

beforeEach(() => vi.stubGlobal('Image', FakeImage));
afterEach(() => vi.unstubAllGlobals());

describe('Avatar', () => {
  it('draws the photo when there is one', () => {
    render(<Avatar testID="face" initials="AL" avatar="https://example.test/ada.jpg" />);

    const img = screen.getByTestId('face').querySelector('img');

    expect(img?.getAttribute('src')).toBe('https://example.test/ada.jpg');
    expect(screen.queryByText('AL')).toBeNull();
  });

  it('draws the initials when there is no photo', () => {
    render(<Avatar testID="face" initials="AL" avatar={null} />);

    expect(screen.getByTestId('face').querySelector('img')).toBeNull();
    expect(screen.getByText('AL')).toBeTruthy();
  });

  it('falls back to the initials when the photo fails to load, the letters already underneath', async () => {
    render(<Avatar testID="face" initials="AL" avatar="https://example.test/broken.jpg" />);

    await waitFor(() => expect(screen.getByTestId('face').querySelector('img')).toBeNull());
    expect(screen.getByText('AL')).toBeTruthy();
  });

  it('gives a new avatar its own chance, rather than staying stuck on a previous failure', async () => {
    const view = render(<Avatar testID="face" initials="AL" avatar="https://example.test/broken.jpg" />);

    await waitFor(() => expect(screen.getByTestId('face').querySelector('img')).toBeNull());

    view.rerender(<Avatar testID="face" initials="AL" avatar="https://example.test/ada.jpg" />);

    await waitFor(() => {
      expect(screen.getByTestId('face').querySelector('img')?.getAttribute('src')).toBe('https://example.test/ada.jpg');
    });
  });

  it('never draws a photo for a team, even when one is passed', () => {
    render(<Avatar testID="face" initials="AT" avatar="https://example.test/ada.jpg" team />);

    expect(screen.getByTestId('face').querySelector('img')).toBeNull();
    expect(screen.getByText('AT')).toBeTruthy();
  });
});
