/**
 * Portable token context shared by web and native views. The platform host
 * resolves the active theme and supplies either palette() or nativePalette().
 * Values are generated from config/theme.php by scripts/build-shared-ui.php.
 */

import React, { createContext, useContext } from 'react';

import { defaultAccent, palette, type Tokens } from './palette';

export type { Tokens };

const Context = createContext<Tokens>(palette('light', defaultAccent));

export function TokensProvider({
  tokens,
  children,
}: {
  tokens: Tokens;
  children: React.ReactNode;
}): React.ReactElement {
  return <Context.Provider value={tokens}>{children}</Context.Provider>;
}

/** The palette in force. Tier A components read colours from here and nowhere else. */
export function useTokens(): Tokens {
  return useContext(Context);
}
