/**
 * The invitation page a guest sees: one of four composed sentences, and a
 * `signIn` node that is present only when the invitation is still open.
 *
 * ⚠️ `signIn` IS A NODE THE CONTAINER BUILDS, NOT SOMETHING THIS VIEW DRAWS —
 * see the file's own header. These tests hand it a plain element the way the
 * container hands it a real `<a href>`, and check only that it is drawn, or
 * is not.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { JoinView, type JoinViewProps } from '../../components/auth/JoinView';

function draw(over: Partial<JoinViewProps> = {}) {
  return render(
    <JoinView
      markSrc="/mark.svg"
      brandName="PiJu"
      lead="You have been invited to Invited Org"
      body="Sign in to accept it. If you do not have an account yet, register first — you will be brought back here."
      {...over}
    />
  );
}

describe('JoinView', () => {
  it('draws the lead and the composed body sentence', () => {
    draw();

    expect(screen.getByText('You have been invited to Invited Org')).toBeTruthy();
    expect(screen.getByText(/Sign in to accept it/)).toBeTruthy();
  });

  it('draws the sign-in node when the invitation is still open', () => {
    draw({ signIn: <a href="/login">Sign in</a> });

    const link = screen.getByText('Sign in') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/login');
  });

  it('draws no sign-in node for an unknown, accepted or expired link', () => {
    draw({ body: 'That invitation does not exist.' });

    expect(screen.queryByText('Sign in')).toBeNull();
  });

  it('draws the flashed status as a notice', () => {
    draw({ notice: 'Your password has been changed.' });

    expect(screen.getByRole('status').textContent).toBe('Your password has been changed.');
  });
});
