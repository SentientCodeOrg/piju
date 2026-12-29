import { useEffect, useReducer, useSyncExternalStore, type ReactNode } from 'react';
import { DirectionProvider } from '@piju/ui/web/direction';
import { localeDirection } from '@piju/core/locale';
import { desktopLocale, onDesktopLocale } from './locale';
import { TokensProvider } from '@piju/ui/tokens';
import { lookTokens, onLookChange, publishedLook, watchOs, wearLook } from './look';

/** The desktop host resolves OS, stored look and accent for portable views and CSS chrome. */
export function DesktopTheme({ children }: { children: ReactNode }) {
  const locale = useSyncExternalStore(onDesktopLocale, desktopLocale);
  const look = useSyncExternalStore(onLookChange, publishedLook);
  // The OS's scheme, contrast and motion: read at render, re-rendered on a flip.
  const [os, flipped] = useReducer((n: number) => n + 1, 0);
  useEffect(() => watchOs(flipped), []);
  const { scheme, tokens } = lookTokens(look);
  useEffect(() => {
    const root = document.documentElement;
    for (const [name, value] of Object.entries(tokens)) root.style.setProperty(`--${name}`, value);
    root.style.colorScheme = scheme;
    wearLook(look);
    return () => {
      for (const name of Object.keys(tokens)) root.style.removeProperty(`--${name}`);
      root.style.removeProperty('color-scheme');
    };
    // `tokens` is left out on purpose: `lookTokens(look)` is a fresh object every render,
    // and `look` (already here) determines it entirely — keeping it would re-run this
    // effect (unset then reset every CSS variable) on a render where nothing moved.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [look, os, scheme]);
  return <DirectionProvider direction={localeDirection(locale)}><TokensProvider tokens={tokens}>{children}</TokensProvider></DirectionProvider>;
}
