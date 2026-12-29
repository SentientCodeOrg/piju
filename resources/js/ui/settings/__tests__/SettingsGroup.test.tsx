/**
 * The titled card: draws its title, its optional hint, and whatever it is
 * given as children.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { SettingsGroup } from '@piju/ui/components/settings/SettingsGroup';
import { Text } from '@piju/ui';

describe('SettingsGroup', () => {
  it('draws the title', () => {
    render(
      <SettingsGroup title="Appearance">
        <Text>body</Text>
      </SettingsGroup>
    );

    expect(screen.getByText('Appearance')).toBeTruthy();
  });

  it('draws the hint when given, and nothing when it is not', () => {
    const { rerender } = render(
      <SettingsGroup title="Appearance" hint="Colours and density.">
        <Text>body</Text>
      </SettingsGroup>
    );

    expect(screen.getByText('Colours and density.')).toBeTruthy();

    rerender(
      <SettingsGroup title="Appearance">
        <Text>body</Text>
      </SettingsGroup>
    );

    expect(screen.queryByText('Colours and density.')).toBeNull();
  });

  it('renders its children', () => {
    render(
      <SettingsGroup title="Appearance">
        <Text>Density control here</Text>
      </SettingsGroup>
    );

    expect(screen.getByText('Density control here')).toBeTruthy();
  });
});
