/**
 * The rail: draws the tab list grouped by section, hides the section
 * headings when there is only one, switches to the hit list while
 * `hits !== null`, and fires the first hit on Enter.
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React, { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Pressable, Text } from '@piju/ui';
import type { SearchEntry } from '@piju/core/settings/search';

import { SettingsRail, type SettingsRailSection, type SettingsRailTab } from '../../components/settings/SettingsRail';
import { light } from '../../../../resources/js/tokens';

/** `getComputedStyle` normalises a hex colour to `rgb(...)` — `EmailView.test.tsx`'s own helper. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

const SECTIONS: SettingsRailSection[] = [
  { key: 'account', label: 'Account' },
  { key: 'preferences', label: 'Preferences' },
];

const TABS: SettingsRailTab[] = [
  { key: 'account-profile', section: 'account', label: 'Profile', title: 'Profile', dateline: null },
  { key: 'account-security', section: 'account', label: 'Security', title: 'Security', dateline: null },
  { key: 'account-appearance', section: 'preferences', label: 'Appearance', title: 'Appearance', dateline: null },
];

function baseProps() {
  return {
    sections: SECTIONS,
    tabs: TABS,
    current: 'account-profile',
    onSelect: vi.fn(),
    search: { term: '', onChange: vi.fn(), placeholder: 'Search settings', label: 'Search settings' },
    hits: null,
    onHit: vi.fn(),
    noHitsLabel: 'No settings found.',
    testID: 'rail',
  };
}

describe('the tab list', () => {
  it('draws a heading per non-empty section when there is more than one', () => {
    render(<SettingsRail {...baseProps()} />);

    expect(screen.getByText('Account')).toBeTruthy();
    expect(screen.getByText('Preferences')).toBeTruthy();
  });

  it('hides section headings when only one section has tabs', () => {
    const oneSectionTabs = TABS.map((tab) => ({ ...tab, section: 'account' }));

    render(<SettingsRail {...baseProps()} tabs={oneSectionTabs} />);

    expect(screen.queryByText('Account')).toBeNull();
    expect(screen.queryByText('Preferences')).toBeNull();
    expect(screen.getByText('Profile')).toBeTruthy();
  });

  it('calls onSelect with the pressed tab s key', () => {
    const onSelect = vi.fn();

    render(<SettingsRail {...baseProps()} onSelect={onSelect} />);
    fireEvent.click(screen.getByTestId('rail-tab-account-security'));

    expect(onSelect).toHaveBeenCalledWith('account-security');
  });

  it('marks the current tab selected', () => {
    render(<SettingsRail {...baseProps()} current="account-security" />);

    expect(screen.getByTestId('rail-tab-account-security').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('rail-tab-account-profile').getAttribute('aria-selected')).toBe('false');
  });
});

describe('searching', () => {
  const pageHit: SearchEntry = { kind: 'page', label: 'Plan', hint: 'Seats and limits.', where: 'Collaboration › Plan', href: '/workspace#plan' };
  const tabHit: SearchEntry = { kind: 'tab', label: 'Quiet hours', hint: '', where: 'Notifications', tab: 'account-notifications', anchor: 'notify-quiet' };

  it('replaces the tab list with hits while hits is not null', () => {
    render(<SettingsRail {...baseProps()} hits={[tabHit]} />);

    expect(screen.queryByTestId('rail-tabs')).toBeNull();
    expect(screen.getByText('Quiet hours')).toBeTruthy();
  });

  it('shows the tab list again once hits is null', () => {
    const { rerender } = render(<SettingsRail {...baseProps()} hits={[tabHit]} />);

    rerender(<SettingsRail {...baseProps()} hits={null} />);

    expect(screen.getByTestId('rail-tabs')).toBeTruthy();
    expect(screen.queryByText('Quiet hours')).toBeNull();
  });

  it('shows noHitsLabel when hits is an empty array', () => {
    render(<SettingsRail {...baseProps()} hits={[]} />);

    expect(screen.getByText('No settings found.')).toBeTruthy();
  });

  it('draws where a page hit lives', () => {
    render(<SettingsRail {...baseProps()} hits={[pageHit]} />);

    expect(screen.getByText('Collaboration › Plan')).toBeTruthy();
  });

  it('calls onHit with the pressed hit', () => {
    const onHit = vi.fn();

    render(<SettingsRail {...baseProps()} hits={[tabHit, pageHit]} onHit={onHit} />);
    fireEvent.click(screen.getByText('Plan'));

    expect(onHit).toHaveBeenCalledWith(pageHit);
  });

  it('fires onHit with the first hit on Enter', () => {
    const onHit = vi.fn();

    render(<SettingsRail {...baseProps()} hits={[tabHit, pageHit]} onHit={onHit} />);
    fireEvent.keyDown(screen.getByTestId('rail-search'), { key: 'Enter' });

    expect(onHit).toHaveBeenCalledWith(tabHit);
  });

  it('does nothing on Enter when there are no hits', () => {
    const onHit = vi.fn();

    render(<SettingsRail {...baseProps()} hits={[]} onHit={onHit} />);
    fireEvent.keyDown(screen.getByTestId('rail-search'), { key: 'Enter' });

    expect(onHit).not.toHaveBeenCalled();
  });

  it('calls search.onChange as the box is typed into', () => {
    const onChange = vi.fn();

    render(<SettingsRail {...baseProps()} search={{ ...baseProps().search, onChange }} />);
    fireEvent.change(screen.getByTestId('rail-search'), { target: { value: 'quiet' } });

    expect(onChange).toHaveBeenCalledWith('quiet');
  });
});

describe('the search box', () => {
  // A host that mirrors `SettingsDialog`'s own wiring: `search.term` is real
  // state fed back through `onChange`, exactly like the field's own value
  // going from empty to non-empty on the very first keystroke — the case
  // that used to remount the field via its old `key` and drop focus.
  function ControlledRail(overrides: Partial<ReturnType<typeof baseProps>> = {}) {
    const [term, setTerm] = useState('');

    return (
      <SettingsRail
        {...baseProps()}
        {...overrides}
        search={{ ...baseProps().search, term, onChange: setTerm }}
      />
    );
  }

  it('keeps the same element focused and holds both characters across two keystrokes', () => {
    render(<ControlledRail />);

    const input = screen.getByTestId('rail-search') as HTMLInputElement;
    input.focus();

    fireEvent.change(input, { target: { value: 'q' } });
    expect(document.activeElement).toBe(input);
    expect(screen.getByTestId('rail-search')).toBe(input);

    fireEvent.change(input, { target: { value: 'qu' } });
    expect(document.activeElement).toBe(input);
    expect(screen.getByTestId('rail-search')).toBe(input);
    expect((screen.getByTestId('rail-search') as HTMLInputElement).value).toBe('qu');
  });

  it('clears without remounting once search.term is reset back to empty externally', () => {
    function ResettableRail() {
      const [term, setTerm] = useState('');

      return (
        <>
          <SettingsRail {...baseProps()} search={{ ...baseProps().search, term, onChange: setTerm }} />
          <Pressable testID="reset" onPress={() => setTerm('')}>
            <Text>reset</Text>
          </Pressable>
        </>
      );
    }

    render(<ResettableRail />);

    const input = screen.getByTestId('rail-search') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'quiet' } });
    expect(input.value).toBe('quiet');

    fireEvent.click(screen.getByTestId('reset'));

    const inputAfter = screen.getByTestId('rail-search') as HTMLInputElement;
    expect(inputAfter).toBe(input);
    expect(inputAfter.value).toBe('');
  });
});

describe('the box around the search field', () => {
  it('draws the magnifier the container hands it, and nothing when it is handed none', () => {
    render(
      <SettingsRail
        {...baseProps()}
        search={{ ...baseProps().search, icon: <i data-testid="glass" className="fas fa-magnifying-glass" /> }}
      />
    );

    expect(screen.getByTestId('glass')).toBeTruthy();

    cleanup();
    render(<SettingsRail {...baseProps()} />);
    expect(screen.queryByTestId('glass')).toBeNull();
  });

  // The box wears the ring, not the field: the border, the radius and the
  // magnifier all belong to the row, so the platform's own dotted rectangle
  // round the input would be a second box inside the first.
  it('takes the accent border while the field has focus, and gives it back on blur', () => {
    render(<SettingsRail {...baseProps()} />);

    const field = screen.getByTestId('rail-search');
    const box = field.parentElement as HTMLElement;

    expect(getComputedStyle(box).borderColor).toBe(rgb(light.line));
    expect(getComputedStyle(field).outlineStyle).toBe('none');

    fireEvent.focus(field);
    expect(getComputedStyle(box).borderColor).toBe(rgb(light.accent));

    fireEvent.blur(field);
    expect(getComputedStyle(box).borderColor).toBe(rgb(light.line));
  });
});
