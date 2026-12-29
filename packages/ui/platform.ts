/**
 * Which renderer this is, and how wide the window is.
 *
 * ⚠️ `useBreakpoint` EXISTS BECAUSE A MEDIA QUERY DOES NOT PORT. A stylesheet's
 * `@media (min-width: 768px)` has no React Native equivalent; the native answer
 * is to measure and branch in the component, which is what this does. A Tier A
 * component that wants to lay out differently on a phone asks this hook and
 * picks a style object — the same code on both renderers.
 */

import { useEffect, useState } from 'react';

export const Platform = {
  /** `'web'` here; `'ios'` or `'android'` under react-native. */
  OS: 'web' as 'web' | 'ios' | 'android',

  /** Pick per renderer, as React Native's own `Platform.select` does. */
  select<T>(choices: { web?: T; native?: T; default?: T }): T | undefined {
    if (choices.web !== undefined) return choices.web;

    return choices.default;
  },
};

export type Breakpoint = 'compact' | 'regular' | 'wide';

/** The widths the product already thinks in — see `app-chrome.css`. */
export const BREAKPOINTS: Record<Breakpoint, number> = {
  compact: 0,
  regular: 768,
  wide: 1200,
};

export function breakpointFor(width: number): Breakpoint {
  if (width >= BREAKPOINTS.wide) return 'wide';
  if (width >= BREAKPOINTS.regular) return 'regular';

  return 'compact';
}

/**
 * ⚠️ THE FIRST VALUE IS `regular`, NOT A MEASUREMENT, AND THAT IS DELIBERATE.
 * This has to return something during server rendering and during the first
 * client render, and those two must agree or React discards the markup it was
 * given. Measuring happens in an effect, which is after hydration.
 */
export function useBreakpoint(): Breakpoint {
  const [at, setAt] = useState<Breakpoint>('regular');

  useEffect(() => {
    const measure = (): void => setAt(breakpointFor(window.innerWidth));

    measure();
    window.addEventListener('resize', measure);

    return () => window.removeEventListener('resize', measure);
  }, []);

  return at;
}

/**
 * The window's size in CSS pixels — React Native's own hook name, and its own
 * shape narrowed to the two members this product reads.
 *
 * ⚠️ IT EXISTS FOR THE WIDTHS `useBreakpoint` DOES NOT NAME. That hook names three
 * steps (768, 1200) because three steps are what a layout usually needs; the
 * chrome's own stylesheet drops individual chips at 1400 and 1180, widths no
 * step lands on, and rounding one of them to the nearest step moves a chip by
 * 200px. A component reproducing a specific `@media` width asks this and
 * compares; a component choosing a layout still asks `useBreakpoint`.
 *
 * ⚠️ THE FIRST VALUE IS 1024×768, NOT A MEASUREMENT — the same bargain
 * `useBreakpoint` explains above. Server render and first client render have
 * to agree, so the real size arrives in an effect. 1024 sits inside
 * `useBreakpoint`'s own `regular` default, so the two hooks never disagree
 * about the first frame.
 */
export function useWindowDimensions(): { width: number; height: number } {
  const [size, setSize] = useState({ width: 1024, height: 768 });

  useEffect(() => {
    const measure = (): void => setSize({ width: window.innerWidth, height: window.innerHeight });

    measure();
    window.addEventListener('resize', measure);

    return () => window.removeEventListener('resize', measure);
  }, []);

  return size;
}
