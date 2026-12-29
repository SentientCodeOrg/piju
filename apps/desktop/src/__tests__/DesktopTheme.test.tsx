import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { palette } from '@piju/ui/palette';
import { DesktopTheme } from '../DesktopTheme';
import { DEFAULT_LOOK, publishLook } from '../look';

/** A live `matchMedia`: `flip()` changes an answer and tells its listeners, as the OS does. */
function liveOs() {
  const on = new Set<string>();
  const heard = new Map<string, Set<() => void>>();
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() { return on.has(query); }, media: query,
    addEventListener: (_: string, listener: () => void) => { heard.set(query, (heard.get(query) ?? new Set()).add(listener)); },
    removeEventListener: (_: string, listener: () => void) => { heard.get(query)?.delete(listener); },
  }));
  return (query: string, value: boolean) => {
    if (value) on.add(query); else on.delete(query);
    heard.get(query)?.forEach(listener => listener());
  };
}

afterEach(() => { vi.unstubAllGlobals(); act(() => publishLook(DEFAULT_LOOK)); });

describe('DesktopTheme — every window (main, quick, and the look a post-it is sent)', () => {
  it('wears a published look at once: classes, attributes and the inline palette', () => {
    liveOs();
    render(<DesktopTheme><p>page</p></DesktopTheme>);
    act(() => publishLook({ ...DEFAULT_LOOK, theme: 'dark', density: 'compact', muteColours: true, highContrast: true, textSize: 'small', pureBlack: true }));
    expect(document.body.classList.contains('tasks-compact')).toBe(true);
    expect(document.body.classList.contains('tasks-mute-colours')).toBe(true);
    expect(document.documentElement.dataset.textSize).toBe('small');
    expect(document.documentElement.style.getPropertyValue('--paper')).toBe(palette('dark', 'indigo', 'high', true).paper);
  });

  it('never re-applies the palette on a render where the look, the OS answer and the scheme all stayed put', () => {
    liveOs();
    const setProperty = vi.spyOn(document.documentElement.style, 'setProperty');
    const { rerender } = render(<DesktopTheme><p>page</p></DesktopTheme>);
    const applied = setProperty.mock.calls.length;
    expect(applied).toBeGreaterThan(0);
    // A different child forces `DesktopTheme` itself to re-render — `lookTokens(look)` builds
    // a fresh object either way, but nothing it is DERIVED FROM (look/os/scheme) moved.
    rerender(<DesktopTheme><p>page, again</p></DesktopTheme>);
    expect(setProperty.mock.calls.length).toBe(applied);
  });

  it('follows the OS live: reduced motion and more contrast flip while the window is open', () => {
    const flip = liveOs();
    render(<DesktopTheme><p>page</p></DesktopTheme>);
    expect(document.body.classList.contains('tasks-reduce-motion')).toBe(false);
    act(() => flip('(prefers-reduced-motion: reduce)', true));
    expect(document.body.classList.contains('tasks-reduce-motion')).toBe(true);
    act(() => flip('(prefers-contrast: more)', true));
    expect(document.documentElement.dataset.contrast).toBe('high');
    expect(document.documentElement.style.getPropertyValue('--muted')).toBe(palette('light', 'indigo', 'high').muted);
    act(() => flip('(prefers-reduced-motion: reduce)', false));
    expect(document.body.classList.contains('tasks-reduce-motion')).toBe(false);
  });
});
