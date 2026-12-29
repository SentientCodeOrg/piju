/** The existing native palette remains the owner; shared views read its projection. */
import React from 'react';
import { Platform } from 'react-native';
import { TokensProvider } from '@piju/ui/tokens';
import { nativePalette, type AccentName, type ContrastName } from '@piju/ui/palette';
import * as theme from './theme';
import { activeScheme } from './theme';
import { useApp } from './state';

/**
 * ⚠️ A REAL `try`, NOT `?.` — dozens of tests mock `'../theme'` with an
 * explicit object built before this export existed, and Vitest's own export
 * guard throws the moment the NAME is read at all, before any `?.` on it
 * runs (a namespace import reads the same way — checked). `activeScheme`
 * above is untouched because every one of those mocks already had to define
 * it; this is the one place a mock that doesn't know about contrast yet
 * still renders, as `'standard'`.
 */
function contrastOrStandard(): ContrastName {
  try {
    return theme.activeContrast() ?? 'standard';
  } catch {
    return 'standard';
  }
}

/** Same reason as {@link contrastOrStandard} — a mock built before `activeBlack` existed. */
function blackOrFalse(): boolean {
  try {
    return theme.activeBlack() ?? false;
  } catch {
    return false;
  }
}

export function SharedTokens({ children }: { children: React.ReactNode }): React.ReactElement {
  const app = useApp();
  return (
    <TokensProvider
      tokens={nativePalette(activeScheme(), app.look.accent as AccentName, Platform.OS, contrastOrStandard(), blackOrFalse())}
    >
      {children}
    </TokensProvider>
  );
}
