/**
 * Which palette is in force, for components that cannot read a `var()`.
 *
 * ⚠️ TIER B, AND IT HAS TO BE. This file reads `data-theme` off the document
 * element and asks a media query what the operating system prefers — the DOM,
 * twice over. A phone answers the same question with `Appearance.getColorScheme()`
 * and its own file. What both hand to is `resources/js/ui/tokens.tsx`, which is
 * portable and is where every Tier A component reads from.
 *
 * ⚠️ THIS IS THE PRICE OF TIER A AND IT IS PAID EXACTLY ONCE, HERE. Every
 * other component in the product gets its colours from the cascade —
 * `tokens.css` on `:root`, a `data-theme` attribute, a `data-accent` attribute,
 * and 2,930 `var()` reads. A component built on `@piju/ui` primitives has no
 * stylesheet and no inheritance, so it needs the resolved values as data. This
 * reads the same two attributes the stylesheet reads and hands down the same
 * palette the stylesheet would have applied.
 *
 * ⚠️ AND IT WATCHES, BECAUSE THE ATTRIBUTES MOVE. The theme picker writes
 * `data-theme` on the root element without a reload, and the system setting can
 * flip under a reader who chose neither. A palette read once at mount would
 * leave every Tier A component in yesterday's colours until the next
 * navigation — which, on an Inertia page, might be never.
 */

import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

import { TokensProvider } from '../ui/tokens';
import { accents, defaultAccent, palette, type AccentName, type ContrastName, type ThemeName } from '../tokens';

/** Pure black (OLED) — no OS signal exists for it, so this is the whole read. */
function blackNow(): boolean {
  return document.documentElement.hasAttribute('data-black');
}

const ThemeContext = createContext<ThemeName>('light');

/** The reader's chosen theme, or the system's when they have chosen neither. */
function themeNow(): ThemeName {
  const chosen = document.documentElement.getAttribute('data-theme');

  if (chosen === 'dark' || chosen === 'light') return chosen;

  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function accentNow(): AccentName {
  const chosen = document.documentElement.getAttribute('data-accent') ?? '';

  return chosen in accents ? (chosen as AccentName) : defaultAccent;
}

/**
 * The reader's chosen contrast, or the OS's — the same OR the CSS projection
 * makes: an explicit `data-contrast="high"` wins, and otherwise
 * `prefers-contrast: more` keeps working for a reader who never opens this
 * screen.
 */
function contrastNow(): ContrastName {
  if (document.documentElement.getAttribute('data-contrast') === 'high') return 'high';

  return window.matchMedia('(prefers-contrast: more)').matches ? 'high' : 'standard';
}

/**
 * ⚠️ READ SYNCHRONOUSLY, SO THERE IS NO FLASH OF THE WRONG PALETTE. Starting at
 * `light` and correcting in an effect paints every Tier A component in the
 * light palette for one frame on a dark page — and unlike the rest of the
 * product, whose colours come from CSS that was in the `<head>`, these values
 * arrive with the component. The `typeof document` guard is for a renderer
 * with no DOM: there is none today, and Phase 7's SSR is for the public pages
 * rather than these, but a provider that throws in that case would be found
 * the hard way.
 */
function lookNow(): { theme: ThemeName; accent: AccentName; contrast: ContrastName; black: boolean } {
  if (typeof document === 'undefined') {
    return { theme: 'light', accent: defaultAccent, contrast: 'standard', black: false };
  }

  return { theme: themeNow(), accent: accentNow(), contrast: contrastNow(), black: blackNow() };
}

export function Appearance({ children }: { children: React.ReactNode }): React.ReactElement {
  const [look, setLook] = useState<{ theme: ThemeName; accent: AccentName; contrast: ContrastName; black: boolean }>(lookNow);

  useEffect(() => {
    const read = (): void => setLook(lookNow());

    read();

    // ⚠️ TWO SOURCES, BOTH REQUIRED. The attribute changes when the reader
    // picks a theme; the media query changes when nobody picked one and the
    // operating system did.
    const watcher = new MutationObserver(read);

    watcher.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-accent', 'data-contrast', 'data-black'],
    });

    const system = window.matchMedia('(prefers-color-scheme: dark)');
    const systemContrast = window.matchMedia('(prefers-contrast: more)');

    system.addEventListener('change', read);
    systemContrast.addEventListener('change', read);

    return () => {
      watcher.disconnect();
      system.removeEventListener('change', read);
      systemContrast.removeEventListener('change', read);
    };
  }, []);

  const tokens = useMemo(() => palette(look.theme, look.accent, look.contrast, look.black), [look]);

  return (
    <ThemeContext.Provider value={look.theme}>
      <TokensProvider tokens={tokens}>{children}</TokensProvider>
    </ThemeContext.Provider>
  );
}

/** Which theme is in force, for the rare Tier B piece that must branch rather than recolour. */
export function useTheme(): ThemeName {
  return useContext(ThemeContext);
}
