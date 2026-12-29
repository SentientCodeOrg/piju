/**
 * `Meter` — a 0–100 fill, drawn as it is told and nothing else.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { Meter } from '../../components/app/Meter';

describe('Meter', () => {
  it('carries testID through', () => {
    render(<Meter share={40} testID="goal-meter" />);

    expect(screen.getByTestId('goal-meter')).toBeTruthy();
  });

  it('renders at zero and at a hundred without throwing', () => {
    expect(() => render(<Meter share={0} testID="m0" />)).not.toThrow();
    expect(() => render(<Meter share={100} testID="m100" />)).not.toThrow();
  });

  it('marks its track as presentation — the value is always readable as text beside it', () => {
    render(<Meter share={40} testID="goal-meter" />);

    expect(screen.getByTestId('goal-meter').getAttribute('role')).toBe('presentation');
  });
});
