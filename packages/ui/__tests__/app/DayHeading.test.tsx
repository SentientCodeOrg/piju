/**
 * `DayHeading` — one day's band over a run of activity rows. `ActivityView`
 * draws one wherever `bundle.day.key` changes; this file only proves the
 * shape it draws with.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { DayHeading } from '../../components/app/DayHeading';

describe('DayHeading', () => {
  it('draws the label', () => {
    render(<DayHeading label="Today" />);

    expect(screen.getByText('Today')).toBeTruthy();
  });

  it('carries a level-2 heading role, so a screen reader finds it among the page\'s headings', () => {
    render(<DayHeading label="Yesterday" />);

    const heading = screen.getByText('Yesterday');
    expect(heading.getAttribute('role')).toBe('heading');
    expect(heading.getAttribute('aria-level')).toBe('2');
  });

  it('carries testID through', () => {
    render(<DayHeading label="5 Sep 2026" testID="activity-day-2026-09-05" />);

    expect(screen.getByTestId('activity-day-2026-09-05')).toBeTruthy();
  });
});
