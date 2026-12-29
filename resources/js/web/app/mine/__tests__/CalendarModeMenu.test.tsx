import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useState } from 'react';
import { CalendarModeMenu } from '../CalendarModeMenu';
import { ViewSwitchTabs } from '../../ViewSwitchTabs';
import { MinePickerGroupProvider } from '@piju/ui/components/app/mine/MinePickerGroup';

it('puts the selected calendar mode in its tab and closes the menu on selection or Escape', async () => {
  const navigate = vi.fn();
  function Calendar() {
    const [mode, setMode] = useState<'month' | 'week' | 'year'>('month');
    return <MinePickerGroupProvider><ViewSwitchTabs tabs={{ label: 'View', items: [
      { key: 'calendar', label: 'Calendar', glyph: 'calendar', href: '#calendar', current: true, inertia: false },
    ] }} /><CalendarModeMenu label="Calendar view" currentMode={mode}
      modes={(['month', 'week', 'year'] as const).map(key => ({ mode: key, label: key, glyph: '', href: `#${key}` }))}
      icon={() => null} renderLink={(href, children, options) => <a href={href} data-calendar-mode={href.slice(1)}
        aria-current={options?.ariaCurrent} onClick={event => { event.preventDefault(); navigate(href); setMode(href.slice(1) as typeof mode); }}>{children}</a>} />
    </MinePickerGroupProvider>;
  }
  render(<Calendar />);
  const trigger = await screen.findByTestId('mine-calendar-modes-trigger');
  expect(trigger.closest('[data-mine-calendar-tab-slot]')).not.toBeNull();
  expect(trigger.textContent).toBe('month');
  expect(screen.queryByRole('link', { name: 'week' })).toBeNull();
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('link', { name: 'week' }));
  expect(navigate).toHaveBeenCalledWith('#week');
  expect(trigger.textContent).toBe('week');
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  await waitFor(() => expect(document.activeElement?.getAttribute('data-calendar-mode')).toBe('month'));
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(document.activeElement).toBe(trigger);
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
});
