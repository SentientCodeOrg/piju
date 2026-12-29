import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SignIn } from '../SignIn';

describe('SignIn', () => {
  afterEach(cleanup);

  it('starts hosted sign-in without rendering a password field', async () => {
    // Reintroducing an in-webview password form would bypass the hosted sign-in
    // flow and duplicate every account, factor, and provider decision.
    const onSignIn = vi.fn().mockResolvedValue(undefined);

    render(<SignIn onSignIn={onSignIn} />);

    fireEvent.click(screen.getByRole('button', { name: 'Sign in in your browser' }));

    expect(onSignIn).toHaveBeenCalledWith();
    expect(screen.queryByLabelText(/password/i)).toBeNull();
  });

  it('keeps pairing credentials out of the rendered React screen', () => {
    // Pairing links are native deep links, so their bearer token never becomes
    // controlled input state or a callback argument on this component.
    render(<SignIn onSignIn={vi.fn()} />);

    expect(screen.queryByLabelText(/pairing link/i)).toBeNull();
    expect(screen.getByText(/open a pairing link/i)).toBeTruthy();
  });

  it('draws the Google and Apple marks decoratively, leaving the accessible label unchanged', () => {
    render(<SignIn onSignIn={vi.fn()} />);

    const google = screen.getByRole('button', { name: 'Continue with Google' });
    const apple = screen.getByRole('button', { name: 'Continue with Apple' });

    expect(google.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(apple.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('surfaces an opener failure without exposing its detail', async () => {
    // Tauri opener errors can include system detail. The sign-in screen must
    // turn that rejected promise into only the generic UI state.
    const onFailure = vi.fn();

    render(<SignIn onSignIn={vi.fn().mockRejectedValue(new Error('system detail'))} onFailure={onFailure} />);

    fireEvent.click(screen.getByRole('button', { name: 'Sign in in your browser' }));

    await waitFor(() => expect(onFailure).toHaveBeenCalledWith());
  });
});


it('shows browser progress and prevents restarting a pending PKCE flow until cancelled', async () => {
  const onSignIn = vi.fn().mockResolvedValue(undefined);
  render(<SignIn onSignIn={onSignIn} />);
  fireEvent.click(screen.getByRole('button', { name: 'Sign in in your browser' }));
  await screen.findByRole('status');
  expect((screen.getByRole('button', { name: 'Continue with Google' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
  expect(onSignIn).toHaveBeenLastCalledWith('google');
});
