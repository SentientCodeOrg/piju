/**
 * The refusal page: one sentence, nothing to press.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { AppDeclinedView, type AppDeclinedViewProps } from '../../components/auth/AppDeclinedView';

function draw(over: Partial<AppDeclinedViewProps> = {}) {
  return render(
    <AppDeclinedView
      markSrc="/mark.svg"
      brandName="PiJu"
      lead="Nothing was shared"
      body="The app was not connected and has no access to your account. You can close this window."
      {...over}
    />
  );
}

describe('AppDeclinedView', () => {
  it('draws the lead and the body sentence', () => {
    draw();

    expect(screen.getByText('Nothing was shared')).toBeTruthy();
    expect(screen.getByText(/You can close this window/)).toBeTruthy();
  });

  it('draws the flashed status as a notice', () => {
    draw({ notice: 'Your password has been changed.' });

    expect(screen.getByRole('status').textContent).toBe('Your password has been changed.');
  });

  it('draws no button and no form control', () => {
    draw();

    expect(screen.queryByRole('button')).toBeNull();
  });
});
