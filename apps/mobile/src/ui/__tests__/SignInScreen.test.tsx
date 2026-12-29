// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('react-native', async () => ({ ...await import('@piju/ui') }));
vi.mock('../parts', () => ({
  Button: ({ label, onPress }: { label: string; onPress: () => void }) =>
    <button onClick={onPress}>{label}</button>,
}));
vi.mock('../brandIcons', () => ({
  GoogleIcon: () => <svg data-testid="google-mark" aria-hidden="true" />,
  AppleIcon: ({ color }: { color: string }) => <svg data-testid="apple-mark" aria-hidden="true" data-color={color} />,
}));
vi.mock('../theme', () => ({
  colour: { ink: '#000', onAccent: '#fff', brickInk: '#900', surface: '#fff', lineStrong: '#ccc', inkSoft: '#333' },
  font: { display: 'serif' }, radius: { md: 10 }, space: { xs: 4, sm: 8, md: 12, xl: 24, xxl: 32 },
  text: { small: {}, body: {} }, themed: (factory: () => unknown) => factory(),
}));
const { openBrowserAsync } = vi.hoisted(() => ({ openBrowserAsync: vi.fn(async () => ({})) }));
vi.mock('expo-web-browser', () => ({ openBrowserAsync }));
vi.mock('../platform', () => ({ AUTH_BASE_URL: 'https://piju.app' }));
vi.mock('../state', () => ({ useApp: () => ({ signInWith: vi.fn().mockResolvedValue(undefined), signInWithPasskey: vi.fn() }) }));

import { SignInScreen } from '../screens/SignInScreen';
import { strings } from '../strings';

afterEach(cleanup);

/**
 * The owner's request: both providers carry their own mark, decorative, and
 * the labels — which is what a screen reader announces — are untouched.
 */
it('draws the Google and Apple marks next to their unchanged labels', () => {
  render(<SignInScreen onUseEmail={vi.fn()} onUseACode={vi.fn()} />);

  expect(screen.getByText(strings.continueWithApple)).toBeTruthy();
  expect(screen.getByText(strings.continueWithGoogle)).toBeTruthy();

  const appleMark = screen.getByTestId('apple-mark');
  const googleMark = screen.getByTestId('google-mark');

  expect(appleMark.getAttribute('aria-hidden')).toBe('true');
  expect(googleMark.getAttribute('aria-hidden')).toBe('true');
  // The Apple glyph takes the button's own (on-accent) colour rather than a fixed one.
  expect(appleMark.getAttribute('data-color')).toBe('#fff');
});

/** App Store 5.1.1(i): the policy is one tap away before an account exists. */
it('links the privacy policy and terms from the foot of the screen', () => {
  render(<SignInScreen onUseEmail={vi.fn()} onUseACode={vi.fn()} />);

  fireEvent.click(screen.getByLabelText('Privacy policy'));
  expect(openBrowserAsync).toHaveBeenLastCalledWith('https://piju.app/privacy/');

  fireEvent.click(screen.getByLabelText('Terms of service'));
  expect(openBrowserAsync).toHaveBeenLastCalledWith('https://piju.app/terms/');
});

it('says that continuing accepts the terms, above their link', () => {
  render(<SignInScreen onUseEmail={vi.fn()} onUseACode={vi.fn()} />);
  expect(screen.getByText('By continuing you accept the terms of service.')).toBeTruthy();
});
