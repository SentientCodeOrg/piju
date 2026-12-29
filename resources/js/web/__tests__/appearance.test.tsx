/**
 * `Appearance` reads `data-theme`/`data-accent`/`data-contrast` off `<html>`
 * and hands Tier A the resolved palette — this drives the real attribute and
 * watches the palette change, rather than testing `contrastNow()` in
 * isolation.
 */

import { render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useTokens } from '../../ui/tokens';
import { Appearance } from '../appearance';
import { darkBlack } from '../../tokens';

function Probe(): React.ReactElement {
  const tokens = useTokens();

  return (
    <>
      <span data-testid="muted">{tokens.muted}</span>
      <span data-testid="surface">{tokens.surface}</span>
    </>
  );
}

/**
 * A `matchMedia` stub that answers per-query and lets a test fire a query's
 * own `change` listener — `Host.test.tsx`'s fixed `{matches: false}` stub
 * cannot do either, and `(b)` below needs both: one query answering true with
 * no attribute on `<html>`, and its listener firing live.
 */
function stubMatchMedia(matches: Record<string, boolean>) {
  const listeners: Record<string, Array<() => void>> = {};

  const matchMedia = vi.fn((query: string) => ({
    get matches() {
      return matches[query] ?? false;
    },
    media: query,
    addEventListener: (_event: string, cb: () => void) => {
      (listeners[query] ??= []).push(cb);
    },
    removeEventListener: vi.fn(),
  }));

  Object.defineProperty(window, 'matchMedia', { writable: true, configurable: true, value: matchMedia });

  return {
    fire: (query: string, next: boolean) => {
      matches[query] = next;
      (listeners[query] ?? []).forEach((cb) => cb());
    },
  };
}

beforeEach(() => {
  stubMatchMedia({});
});

afterEach(() => {
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-accent');
  document.documentElement.removeAttribute('data-contrast');
  document.documentElement.removeAttribute('data-black');
});

describe('Appearance', () => {
  it('resolves the standard-contrast muted token with no data-contrast', () => {
    render(
      <Appearance>
        <Probe />
      </Appearance>
    );

    expect(screen.getByTestId('muted').textContent).toBe('#505e74');
  });

  it('resolves the high-contrast muted token once data-contrast="high" is on <html>', async () => {
    document.documentElement.setAttribute('data-contrast', 'high');

    render(
      <Appearance>
        <Probe />
      </Appearance>
    );

    expect(await screen.findByText('#3f4a5c')).toBeTruthy();
  });

  /**
   * ⚠️ (a) THE MUTATIONOBSERVER PATH, NOT JUST THE MOUNT-TIME READ. The two
   * tests above both read `data-contrast` at mount, through `lookNow()`'s
   * synchronous initial state — they would still pass if the MutationObserver
   * were never wired up at all. This renders first, on standard contrast,
   * THEN sets the attribute, and only the observer can move the palette from
   * here. Removing `'data-contrast'` from the provider's `attributeFilter`
   * makes this one hang on `waitFor` and fail; the two above stay green.
   */
  it('updates the token when data-contrast is set AFTER mount', async () => {
    render(
      <Appearance>
        <Probe />
      </Appearance>
    );

    expect(screen.getByTestId('muted').textContent).toBe('#505e74');

    document.documentElement.setAttribute('data-contrast', 'high');

    await waitFor(() => expect(screen.getByTestId('muted').textContent).toBe('#3f4a5c'));
  });

  /**
   * ⚠️ (b) THE OS SIGNAL ALONE, WITH NO ATTRIBUTE ANYWHERE ON `<html>`, and
   * THEN ITS OWN `change` EVENT FIRING LIVE. Removing the `prefers-contrast:
   * more` listener (or reading the wrong query) makes the second assertion
   * fail while the read-at-mount half can still pass by coincidence, which is
   * why both are asserted rather than only the live flip.
   */
  it('resolves and re-resolves high contrast from prefers-contrast: more, with no attribute', async () => {
    const { fire } = stubMatchMedia({ '(prefers-contrast: more)': false });

    render(
      <Appearance>
        <Probe />
      </Appearance>
    );

    expect(screen.getByTestId('muted').textContent).toBe('#505e74');

    fire('(prefers-contrast: more)', true);

    await waitFor(() => expect(screen.getByTestId('muted').textContent).toBe('#3f4a5c'));
  });

  /**
   * ⚠️ (c) BOTH ATTRIBUTES AT ONCE. `dark-contrast`'s `muted` (`#b6bfce`) is
   * a different value from BOTH the standard-dark muted (`#97a3b8`) and the
   * light-contrast muted (`#3f4a5c`) — the one hex that can only come out of
   * merging the right theme with the right contrast map.
   */
  it('resolves the dark-contrast token for data-theme="dark" + data-contrast="high"', () => {
    document.documentElement.setAttribute('data-theme', 'dark');
    document.documentElement.setAttribute('data-contrast', 'high');

    render(
      <Appearance>
        <Probe />
      </Appearance>
    );

    expect(screen.getByTestId('muted').textContent).toBe('#b6bfce');
  });

  /**
   * ⚠️ `data-black` ONLY CHANGES GROUNDS, AND ONLY IN THE DARK THEME — the
   * same reason `--surface` is the probe here rather than `--muted`. Flipping
   * the attribute after mount is what proves the MutationObserver watches it;
   * the two mount-time assertions below would pass even with `data-black`
   * missing from `attributeFilter`.
   */
  it('moves --surface once data-black is set on a dark page, and leaves light alone', async () => {
    document.documentElement.setAttribute('data-theme', 'dark');

    render(
      <Appearance>
        <Probe />
      </Appearance>
    );

    expect(screen.getByTestId('surface').textContent).toBe('#181d27');

    document.documentElement.setAttribute('data-black', '');

    await waitFor(() => expect(screen.getByTestId('surface').textContent).toBe(darkBlack.surface));

    document.documentElement.removeAttribute('data-theme');
    document.documentElement.setAttribute('data-theme', 'light');

    await waitFor(() => expect(screen.getByTestId('surface').textContent).toBe('#ffffff'));
  });
});
