import React, { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { AppProvider } from './src/ui/state';
import { Shell } from './src/ui/Shell';
import { activeScheme, onPalette } from './src/ui/theme';

/**
 * Phase 4 — the screens.
 *
 * Everything under `src/ui/` reads a view model from `src/view/` and writes
 * through `src/actions/`, both of which are plain functions over an injected
 * `Db`. Nothing in this tree talks to the network on the path of a tap: a write
 * lands in the queue and draws immediately, and `src/sync/` sends it when there
 * is signal.
 *
 * ⚠️ THE PALETTE IS SUBSCRIBED TO *HERE*, AT THE ROOT, AND THAT POSITION IS THE
 * WHOLE MECHANISM. `colour` and `text` are live getters (see `ui/theme.ts`), so
 * a repaint needs nothing but a re-render — and React skips a child whose
 * ELEMENT is referentially the same as last time. Subscribing inside
 * `AppProvider` would re-render the provider and leave `<Shell />` untouched,
 * because that element is created up here and handed down as `children`. State
 * in this component recreates it, so the whole tree renders again and every
 * screen re-reads the palette.
 *
 * ⚠️ AND IT IS A RE-RENDER RATHER THAN A REMOUNT, deliberately. `key={version}`
 * on the tree is one character shorter and throws away the open sheet, the tab
 * somebody is on and the field they are typing in — including, every single
 * time, the Appearance screen they just tapped Dark on.
 */
export default function App(): React.ReactElement {
  const [, repaint] = useState(0);

  useEffect(() => onPalette(() => repaint((at) => at + 1)), []);

  return (
    <SafeAreaProvider>
      <KeyboardProvider>
      <AppProvider>
        {/* ⚠️ THE BAR IS THE ONE THING THAT INVERTS. Its `style` names the
            colour of the GLYPHS, not of the bar: dark ink is right on a light
            ground and unreadable on a dark one. */}
        <StatusBar style={activeScheme() === 'dark' ? 'light' : 'dark'} />
        <Shell />
      </AppProvider>
      </KeyboardProvider>
    </SafeAreaProvider>
  );
}
