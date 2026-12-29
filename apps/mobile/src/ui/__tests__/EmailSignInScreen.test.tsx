// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
const { signIn } = vi.hoisted(() => ({ signIn: vi.fn(async () => {}) }));
// RN Web has no onEndEditing; model the native blur/end-editing boundary.
vi.mock('react-native', async () => {
  const native = await vi.importActual<any>('react-native-web');
  return { ...native, Platform: { OS: 'ios' },
    KeyboardAvoidingView: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    TextInput: React.forwardRef(({ onEndEditing, keyboardAppearance, submitBehavior, ...props }: any, ref: any) =>
      <native.TextInput {...props} ref={ref} onBlur={(event: any) => onEndEditing?.({ nativeEvent: { text: event.nativeEvent.text } })} />),
  };
});
vi.mock('../state', () => ({ useApp: () => ({ signInWithPassword: signIn }) }));
vi.mock('../icons', () => ({
  Glyph: ({ name }: { name: string }) => <i data-glyph={name} />,
  ICON: { rail: 20, inline: 18 },
}));
vi.mock('../parts', () => ({ Button: ({ label, onPress }: { label: string; onPress: () => void }) => <button onClick={onPress}>{label}</button> }));
vi.mock('../theme', () => ({ activeScheme: () => 'light', colour: { ink: '#1e293b' }, radius: {}, space: {}, text: {}, themed: (factory: () => unknown) => factory() }));
import { EmailSignInScreen } from '../screens/EmailSignInScreen';
afterEach(() => { cleanup(); vi.clearAllMocks(); });
it.each(['  Mixed.Case@example.test  ', '  Mixed.user_27  '])('submits %s without altering its case or punctuation', async (identifier) => {
  const view = render(<EmailSignInScreen onBack={() => {}} />);
  const input = screen.getByLabelText('Email or username');
  fireEvent.change(input, { target: { value: identifier } });
  const password = view.container.querySelector('input[type="password"]')!;
  fireEvent.change(password, { target: { value: '  exact-password  ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => expect(signIn).toHaveBeenCalledWith(identifier.trim(), '  exact-password  '));
});

it('reads the final native identifier before submitting when a change event was missed', async () => {
  render(<EmailSignInScreen onBack={() => {}} />);
  const input = screen.getByLabelText('Email or username') as HTMLInputElement;
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password' } });
  input.focus();
  // Native composition/autofill has updated the field, but JS has no change event.
  input.value = '  Native.User  ';
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => expect(signIn).toHaveBeenCalledWith('Native.User', 'password'));
  expect(signIn).toHaveBeenCalledTimes(1);
});
it('reads the final native password when the submit button ends editing', async () => {
  render(<EmailSignInScreen onBack={() => {}} />);
  fireEvent.change(screen.getByLabelText('Email or username'), { target: { value: 'someone' } });
  const password = screen.getByLabelText('Password') as HTMLInputElement;
  password.focus();
  password.value = '  native-password  ';
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => expect(signIn).toHaveBeenCalledWith('someone', '  native-password  '));
  expect(signIn).toHaveBeenCalledTimes(1);
});

/**
 * ⚠️ A PASSWORD YOU CANNOT CHECK IS A PASSWORD YOU TYPE TWICE. On a phone
 * keyboard, every character a dot and autocorrect off, the only way to learn a
 * long passphrase went in wrong was to be refused by the server — which is
 * also how an account gets locked out.
 */
it('can be read back before it is sent, and hidden again', () => {
  const view = render(<EmailSignInScreen onBack={() => {}} />);

  const secret = () => view.container.querySelector('input[type="password"]');

  expect(secret()).not.toBeNull();

  fireEvent.click(screen.getByTestId('sign-in-reveal'));

  // Revealed: the same box, no longer masked.
  expect(secret()).toBeNull();
  expect(screen.getByLabelText('Password')).toBeTruthy();

  fireEvent.click(screen.getByTestId('sign-in-reveal'));

  expect(secret()).not.toBeNull();
});

/** It opens hidden, which is the only safe way round for a shoulder-surfer. */
it('starts hidden, whatever happened last time', () => {
  const view = render(<EmailSignInScreen onBack={() => {}} />);

  expect(view.container.querySelector('input[type="password"]')).not.toBeNull();
  expect(screen.getByTestId('sign-in-reveal').getAttribute('aria-selected')).not.toBe('true');
});
