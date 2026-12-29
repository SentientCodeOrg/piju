/**
 * The card: brand, lead, the one error/notice box, content, below and the
 * language slot — drawn or not, in that order.
 *
 * ⚠️ AND THE LAST TEST RENDERS IT THE WAY THE SERVER DOES, WHICH IS NOT WHAT
 * THE OTHERS DO. `render()` mounts and flushes effects; `renderToString` runs
 * none, and every one of these eight pages is a server render first. The mark
 * was missing from exactly that paint — react-native-web's `Image` resolves
 * its URI in an effect — and no test that mounts could ever have seen it.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { AuthCard } from '../../components/auth/AuthCard';

describe('AuthCard', () => {
  it('draws the mark, the brand name and the lead', () => {
    render(
      <AuthCard markSrc="/mark.svg" brandName="PiJu" lead="Sign in to your account">
        <p>form</p>
      </AuthCard>
    );

    expect(screen.getByText('PiJu')).toBeTruthy();
    expect(screen.getByText('Sign in to your account')).toBeTruthy();
  });

  it('draws the content it is given', () => {
    render(
      <AuthCard markSrc="/mark.svg" brandName="PiJu" lead="Sign in">
        <p>the form</p>
      </AuthCard>
    );

    expect(screen.getByText('the form')).toBeTruthy();
  });

  it('draws one role="alert" box when there is an error, and none otherwise', () => {
    const { rerender } = render(
      <AuthCard markSrc="/mark.svg" brandName="PiJu" lead="Sign in" error="Those credentials do not match.">
        <p>form</p>
      </AuthCard>
    );

    expect(screen.getByRole('alert').textContent).toBe('Those credentials do not match.');

    rerender(
      <AuthCard markSrc="/mark.svg" brandName="PiJu" lead="Sign in">
        <p>form</p>
      </AuthCard>
    );

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('draws one role="status" notice when there is one, and none otherwise', () => {
    const { rerender } = render(
      <AuthCard markSrc="/mark.svg" brandName="PiJu" lead="Sign in" notice="Check your inbox.">
        <p>form</p>
      </AuthCard>
    );

    expect(screen.getByRole('status').textContent).toBe('Check your inbox.');

    rerender(
      <AuthCard markSrc="/mark.svg" brandName="PiJu" lead="Sign in">
        <p>form</p>
      </AuthCard>
    );

    expect(screen.queryByRole('status')).toBeNull();
  });

  it('draws both the error and the notice at once, distinctly', () => {
    render(
      <AuthCard markSrc="/mark.svg" brandName="PiJu" lead="Sign in" error="Wrong password." notice="Session expired.">
        <p>form</p>
      </AuthCard>
    );

    expect(screen.getByRole('alert').textContent).toBe('Wrong password.');
    expect(screen.getByRole('status').textContent).toBe('Session expired.');
  });

  it('draws the below slot only when it is given one', () => {
    const { rerender } = render(
      <AuthCard markSrc="/mark.svg" brandName="PiJu" lead="Sign in">
        <p>form</p>
      </AuthCard>
    );

    expect(screen.queryByText('No account? Register.')).toBeNull();

    rerender(
      <AuthCard markSrc="/mark.svg" brandName="PiJu" lead="Sign in" below={<span>No account? Register.</span>}>
        <p>form</p>
      </AuthCard>
    );

    expect(screen.getByText('No account? Register.')).toBeTruthy();
  });

  it('is a main landmark with the lead as its h1', () => {
    render(
      <AuthCard markSrc="/mark.svg" brandName="PiJu" lead="Sign in to your account">
        <p>form</p>
      </AuthCard>
    );

    expect(screen.getByRole('main')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Sign in to your account');
  });

  it('paints the mark, the landmark and the heading on the server, before any effect has run', () => {
    const html = renderToString(
      <AuthCard markSrc="/assets/img/logo-square.svg?v=1" brandName="PiJu" lead="Sign in to your account">
        <p>form</p>
      </AuthCard>
    );

    expect(html).toContain('<main');
    expect(html).toMatch(/<h1[\s>]/);
    expect(html).toContain('Sign in to your account');
    expect(html).toContain('src="/assets/img/logo-square.svg?v=1"');
  });

  it('draws the language slot only when it is given one', () => {
    const { rerender } = render(
      <AuthCard markSrc="/mark.svg" brandName="PiJu" lead="Sign in">
        <p>form</p>
      </AuthCard>
    );

    expect(screen.queryByText('English')).toBeNull();

    rerender(
      <AuthCard markSrc="/mark.svg" brandName="PiJu" lead="Sign in" languages={<span>English</span>}>
        <p>form</p>
      </AuthCard>
    );

    expect(screen.getByText('English')).toBeTruthy();
  });
});
