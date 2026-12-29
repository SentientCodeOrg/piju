// @vitest-environment jsdom
/**
 * Row 7 (phone side, round B): density, mute colours, reduce motion and text
 * size each draw as their own control and each call `setLook` with only its
 * own field — never the other six, `setLook`'s own no-invented-answer rule.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('react-native', async () => ({ ...(await import('@piju/ui')) }));
const nav = vi.hoisted(() => ({ setOptions: (_options: object) => {} }));
vi.mock('@react-navigation/native', () => ({ useNavigation: () => nav }));
// ⚠️ `../../theme` IS NOT MOCKED (adversarial review, row 7 finding 6) — a
// mocked `themed()` that merely calls its factory once proves nothing about
// whether a style actually rebuilds on a real palette/density/text-size
// change; this file exercises the real `StyleSheet.create`/version-bump path.
vi.mock('../../surface', () => ({ RAIL_CLEARANCE: 80 }));
vi.mock('../../SharedTokens', () => ({ SharedTokens: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

const setLook = vi.hoisted(() => vi.fn(async () => {}));
const look = {
  theme: 'system', accent: 'indigo', highContrast: false,
  density: 'comfortable', muteColours: false, reduceMotion: false, textSize: 'default', pureBlack: false,
};

vi.mock('../../state', () => ({ useApp: () => ({ locale: 'en', look, setLook }) }));

const setAppIconVariant = vi.hoisted(() => vi.fn(async () => null));
vi.mock('../../appIcons', () => ({
  APP_ICON_OPTIONS: [
    { variant: 'default', iconName: null, preview: { uri: 'icon-default.png' } },
    { variant: 'mono', iconName: 'Mono', preview: { uri: 'icon-mono.png' } },
  ],
  currentAppIconVariant: () => 'default',
  setAppIconVariant,
  supportsAlternateIcons: true,
}));

import { AppearanceScreen } from '../AppearanceScreen';

afterEach(() => {
  cleanup();
  setLook.mockClear();
  setAppIconVariant.mockClear();
});

it('shows density, mute colours, reduce motion and text size controls', () => {
  render(<AppearanceScreen />);

  expect(screen.getByTestId('appearance-density')).toBeTruthy();
  expect(screen.getByTestId('appearance-colour')).toBeTruthy();
  expect(screen.getByTestId('appearance-mute')).toBeTruthy();
  expect(screen.getByTestId('appearance-text-size')).toBeTruthy();
  expect(screen.getByTestId('appearance-motion')).toBeTruthy();
});

it('shows the pure-black switch directly under the theme choice', () => {
  render(<AppearanceScreen />);

  expect(screen.getByTestId('appearance-pure-black')).toBeTruthy();
});

it('a pure-black tap calls setLook with pureBlack alone', () => {
  render(<AppearanceScreen />);

  fireEvent.click(screen.getByTestId('appearance-pure-black-label'));

  expect(setLook).toHaveBeenCalledWith({ pureBlack: true });
});

it('a density tap calls setLook with density alone', () => {
  render(<AppearanceScreen />);

  fireEvent.click(screen.getByTestId('appearance-density-choice-compact'));

  expect(setLook).toHaveBeenCalledWith({ density: 'compact' });
});

it('a mute-colours tap calls setLook with mute_colours alone', () => {
  render(<AppearanceScreen />);

  fireEvent.click(screen.getByTestId('appearance-mute-colours-label'));

  expect(setLook).toHaveBeenCalledWith({ muteColours: true });
});

it('a text-size tap calls setLook with text_size alone', () => {
  render(<AppearanceScreen />);

  fireEvent.click(screen.getByTestId('appearance-text-size-choice-large'));

  expect(setLook).toHaveBeenCalledWith({ textSize: 'large' });
});

it('a reduce-motion tap calls setLook with reduce_motion alone, and reads the phone-worded hint', () => {
  render(<AppearanceScreen />);

  fireEvent.click(screen.getByTestId('appearance-reduce-motion-label'));

  expect(setLook).toHaveBeenCalledWith({ reduceMotion: true });
  expect(screen.getByTestId('appearance-motion').textContent).not.toMatch(/computer/i);
});

it('shows an app icon tile for the default and mono variants', () => {
  render(<AppearanceScreen />);

  expect(screen.getByTestId('appearance-app-icon')).toBeTruthy();
  expect(screen.getByTestId('appearance-app-icon-default')).toBeTruthy();
  expect(screen.getByTestId('appearance-app-icon-mono')).toBeTruthy();
});

it('tapping the mono tile switches the app icon to Mono', () => {
  render(<AppearanceScreen />);

  fireEvent.click(screen.getByTestId('appearance-app-icon-mono'));

  expect(setAppIconVariant).toHaveBeenCalledWith('mono');
});
