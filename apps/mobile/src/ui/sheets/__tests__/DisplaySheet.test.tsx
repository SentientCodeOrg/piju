// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

afterEach(cleanup);

vi.mock('react-native', async () => ({
  ...(await vi.importActual<object>('react-native-web')),
  ...await import('@piju/ui'),
}));
vi.mock('../../icons', () => ({ Glyph: () => null, ICON: { inline: 16, rail: 24, tiny: 12 } }));
// `SheetHeader`'s own `Chrome` reaches `expo-blur`, which wants a bare `__DEV__`.
vi.mock('../../surface', () => ({ Chrome: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../../theme', () => ({
  colour: {}, radius: {}, space: {}, text: {},
  themed: (factory: () => unknown) => factory(),
}));

import { DisplaySheet } from '../DisplaySheet';

const base = {
  locale: 'en',
  showCompleted: false,
  sorting: { current: 'when', options: [{ value: 'when', label: 'Due date' }, { value: 'title', label: 'Title' }] },
  filters: [{ key: 'priority', label: 'Priority', icon: 'priority' as const, value: '', options: [{ value: 'high', label: 'High' }] }],
  onApply: vi.fn(),
  onClose: vi.fn(),
};

/**
 * Device report (owner, this round): Display… opened on a real iPhone
 * simulator showed the header only — no rows at all, on real react-native's
 * Yoga layout. jsdom draws every element regardless of its computed height
 * (there is no layout engine backing these assertions — `full-res-screenshot
 * -sweeps.md`'s own reminder), so a plain `getByTestId` below would have
 * passed even with the defect live; this first assertion is the one that
 * pins the actual root cause instead.
 *
 * ⚠️ THE ROOT CAUSE: `styles.sheet` (the outermost `View`) had `maxHeight`
 * but no `flex: 1` — inside a route screen's own full-height container, a
 * content-sized parent gives ITS `flex: 1` child (the `ScrollView` wrapper)
 * no definite cross-axis size to fill, and Yoga resolves that to a ZERO
 * height. `WhenSheet`'s own sheet never hits this because nothing inside it
 * needs to fill remaining space; this one's scrollable body does.
 */
it('gives the sheet root flex:1, so the ScrollView wrapper has a real height to fill', () => {
  const { container } = render(<DisplaySheet {...base} />);
  const root = container.firstElementChild as HTMLElement;

  expect(getComputedStyle(root).flexGrow).toBe('1');
});

it('renders every main-page row: Show completed, Sorting and each filter', () => {
  render(<DisplaySheet {...base} grouping={{ current: 'date', options: [{ value: 'date', label: 'Date' }] }} />);

  expect(screen.getByTestId('display-show-completed')).toBeTruthy();
  expect(screen.getByTestId('display-grouping')).toBeTruthy();
  expect(screen.getByTestId('display-sorting')).toBeTruthy();
  expect(screen.getByTestId('display-filter-priority')).toBeTruthy();
});

/** D-phone-redesign: "Show on rows" — a switch per key the answer carried, drafted like every other row. */
it('draws a switch per row column, toggles the draft, and applies the whole set on ✓', async () => {
  const { fireEvent } = await import('@testing-library/react');
  const onApply = vi.fn();

  render(<DisplaySheet {...base} onApply={onApply} rowColumns={{
    label: 'Show on rows',
    items: [{ key: 'due', label: 'Date', icon: 'when' }, { key: 'priority', label: 'Priority', icon: 'priority' }],
    hidden: new Set(['priority']),
  }} />);

  expect(screen.getByText('Show on rows')).toBeTruthy();

  // Nothing changed yet — Apply is disabled and does nothing.
  fireEvent.click(screen.getByTestId('display-apply'));
  expect(onApply).not.toHaveBeenCalled();

  fireEvent.click(screen.getByTestId('display-row-column-priority'));
  fireEvent.click(screen.getByTestId('display-apply'));
  expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ hidden: new Set() }));
});

it('draws no "Show on rows" section when rowColumns is absent', () => {
  render(<DisplaySheet {...base} />);

  expect(screen.queryByText('Show on rows')).toBeNull();
});

/** Owner request (fix round, finding 3): a filter/sort change alone must not
 * also PATCH the (unchanged) column set — `onApply`'s own `hidden` is only
 * ever the whole draft, so an unconditional pass-through saved it every time. */
it('omits hidden from onApply when only a filter changed, not the row columns', async () => {
  const { fireEvent } = await import('@testing-library/react');
  const onApply = vi.fn();

  render(<DisplaySheet {...base} onApply={onApply} rowColumns={{
    label: 'Show on rows',
    items: [{ key: 'due', label: 'Date', icon: 'when' }],
    hidden: new Set(),
  }} />);

  fireEvent.click(screen.getByTestId('display-filter-priority'));
  fireEvent.click(screen.getByTestId('display-option-filter:priority-high'));
  fireEvent.click(screen.getByTestId('display-apply'));

  expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ hidden: undefined }));
});

/** Owner request: "Show sub-tasks" sits in Show completed's card, drafted and applied like it. */
it('toggles Show sub-tasks as a draft and applies it on ✓; absent draws no row', async () => {
  const { fireEvent } = await import('@testing-library/react');
  const onApply = vi.fn();

  render(<DisplaySheet {...base} showSubtasks onApply={onApply} />);

  expect(screen.getByText('Show sub-tasks')).toBeTruthy();
  fireEvent.click(screen.getByTestId('display-show-subtasks'));
  fireEvent.click(screen.getByTestId('display-apply'));
  expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ showSubtasks: false }));

  cleanup();
  render(<DisplaySheet {...base} />);
  expect(screen.queryByTestId('display-show-subtasks')).toBeNull();
});

/** Owner request: "Save this view" in Display — hands over the drafted choices; absent draws no row. */
it('hands the drafted choices to onSaveView; absent draws no row', async () => {
  const { fireEvent } = await import('@testing-library/react');
  const onSaveView = vi.fn();

  render(<DisplaySheet {...base} />);
  expect(screen.queryByTestId('display-save-view')).toBeNull();
  cleanup();

  render(<DisplaySheet {...base} onSaveView={onSaveView} />);
  fireEvent.click(screen.getByTestId('display-filter-priority'));
  fireEvent.click(screen.getByTestId('display-option-filter:priority-high'));
  fireEvent.click(screen.getByTestId('display-save-view'));

  expect(onSaveView).toHaveBeenCalledWith(expect.objectContaining({ filters: expect.objectContaining({ priority: 'high' }) }));
});
