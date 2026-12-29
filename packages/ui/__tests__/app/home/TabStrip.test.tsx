import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { TabStrip } from '../../../components/app/home/TabStrip';

const ITEMS = [
  { key: 'recent', label: 'Recent', id: 'tab-recent', controls: 'panel-recent' },
  { key: 'pinned', label: 'Pinned', id: 'tab-pinned', controls: 'panel-pinned' },
];

describe('TabStrip', () => {
  it('is a real role="tablist" with role="tab" children', () => {
    render(<TabStrip items={ITEMS} active="recent" onSelect={vi.fn()} ariaLabel="Your spaces" />);

    expect(screen.getByRole('tablist', { name: 'Your spaces' })).toBeTruthy();
    expect(screen.getAllByRole('tab').length).toBe(2);
  });

  it('the active tab is selected, aria-controls its panel, and tabIndex 0; the rest are -1', () => {
    render(<TabStrip items={ITEMS} active="pinned" onSelect={vi.fn()} ariaLabel="Your spaces" />);

    const pinned = screen.getByRole('tab', { name: 'Pinned' });
    const recent = screen.getByRole('tab', { name: 'Recent' });

    expect(pinned.getAttribute('aria-selected')).toBe('true');
    expect(pinned.getAttribute('aria-controls')).toBe('panel-pinned');
    expect(pinned.getAttribute('tabindex')).toBe('0');
    expect(recent.getAttribute('aria-selected')).toBe('false');
    expect(recent.getAttribute('tabindex')).toBe('-1');
  });

  it('fires onSelect with the pressed tab\'s key', () => {
    const onSelect = vi.fn();

    render(<TabStrip items={ITEMS} active="recent" onSelect={onSelect} ariaLabel="Your spaces" />);

    fireEvent.click(screen.getByRole('tab', { name: 'Pinned' }));
    expect(onSelect).toHaveBeenCalledWith('pinned');
  });
});
