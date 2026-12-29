/**
 * The row list: draws every row's title/detail/meta/badge, fires the right
 * action's onPress, and draws the empty state instead of an empty list.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SettingsList, type SettingsListRow } from '../../components/settings/SettingsList';

function rows(onPress: () => void): SettingsListRow[] {
  return [
    {
      key: 'passkey-1',
      title: 'MacBook Touch ID',
      detail: 'Added 3 September 2026',
      actions: [{ key: 'remove', label: 'Remove', tone: 'danger', onPress }],
    },
    {
      key: 'passkey-2',
      title: 'YubiKey',
      meta: 'Last used today',
      badge: 'This device',
      badgeTone: 'warning',
      actions: [{ key: 'remove', label: 'Remove', tone: 'danger', onPress: vi.fn() }],
    },
  ];
}

describe('SettingsList', () => {
  it('draws the empty state instead of a list when there are no rows', () => {
    render(<SettingsList rows={[]} empty="No passkeys yet." />);

    expect(screen.getByText('No passkeys yet.')).toBeTruthy();
  });

  it('draws every row s title, detail, meta and badge', () => {
    render(<SettingsList rows={rows(vi.fn())} empty="No passkeys yet." />);

    expect(screen.getByText('MacBook Touch ID')).toBeTruthy();
    expect(screen.getByText('Added 3 September 2026')).toBeTruthy();
    expect(screen.getByText('YubiKey')).toBeTruthy();
    expect(screen.getByText('Last used today')).toBeTruthy();
    expect(screen.getByText('This device')).toBeTruthy();
  });

  it('calls the pressed row s own action, not another row s', () => {
    const onPress = vi.fn();

    render(<SettingsList rows={rows(onPress)} empty="No passkeys yet." testID="passkeys" />);
    fireEvent.click(screen.getByTestId('passkeys-passkey-1-remove'));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('disables an action when told to', () => {
    render(
      <SettingsList
        rows={[
          {
            key: 'device-1',
            title: 'iPhone',
            actions: [{ key: 'revoke', label: 'Revoke', onPress: vi.fn(), disabled: true }],
          },
        ]}
        empty="No devices."
        testID="devices"
      />
    );

    expect(screen.getByTestId('devices-device-1-revoke').hasAttribute('disabled')).toBe(true);
  });
});
