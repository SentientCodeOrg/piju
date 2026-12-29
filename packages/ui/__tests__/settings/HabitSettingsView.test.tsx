/**
 * Account › Habits settings view — props and callbacks only.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  HabitSettingsView,
  HIGHLIGHTS,
  type HabitSettingsFormValues,
  type HabitSettingsLabels,
  type HabitSettingsViewProps,
} from '../../components/settings/HabitSettingsView';

const VALUES: HabitSettingsFormValues = {
  enabled: true,
  reward_currency: 'EUR',
  reminders_respect_quiet_hours: true,
};

const LABELS: HabitSettingsLabels = {
  trackerHeading: 'Tracker',
  enabledLabel: 'Show Habits',
  enabledHint: 'When off, the rail hides Habits.',
  currencyHeading: 'Reward currency',
  currencyLabel: 'Play-money currency',
  currencyHint: 'Labels only.',
  quietHoursHeading: 'Quiet hours',
  quietHoursLabel: 'Hold habit reminders during quiet hours',
  quietHoursHint: 'Uses task quiet hours.',
  save: 'Save',
};

function defaultProps(): HabitSettingsViewProps {
  return {
    labels: LABELS,
    values: VALUES,
    currencyOptions: [
      { value: 'EUR', label: 'EUR' },
      { value: 'USD', label: 'USD' },
    ],
    errors: {},
    onChange: vi.fn(),
    onSave: vi.fn(),
  };
}

describe('HabitSettingsView', () => {
  it('exports the anchors the settings index points at', () => {
    expect([...HIGHLIGHTS]).toEqual(['habits-tracker', 'habits-currency', 'habits-quiet-hours']);
  });

  it('toggles enabled through onChange', () => {
    const onChange = vi.fn();
    render(<HabitSettingsView {...defaultProps()} onChange={onChange} />);

    fireEvent.click(screen.getByTestId('tasks-habits-enabled-label'));
    expect(onChange).toHaveBeenCalledWith('enabled', false);
  });

  it('saves through onSave', () => {
    const onSave = vi.fn();
    render(<HabitSettingsView {...defaultProps()} onSave={onSave} />);

    fireEvent.click(screen.getByTestId('tasks-habits-save'));
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});
