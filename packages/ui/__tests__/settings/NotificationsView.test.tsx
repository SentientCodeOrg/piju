/**
 * The notifications tab's Tier A view: the matrix reaches `onToggleMatrix`
 * per cell, the batched column reaches `onToggleBatched` and is disabled for
 * exempt events, and the two time fields are drawn as the node props they
 * are handed rather than built here.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { HIGHLIGHTS, NotificationsView, type NotificationsLabels } from '../../components/settings/NotificationsView';

const LABELS: NotificationsLabels = {
  eventsHeading: 'What reaches you',
  eventsHint: 'You are only ever told about work in spaces you can already read.',
  eventColumn: 'Event',
  batchedColumn: 'Together',
  batchedHint: 'Ticked, that event waits and arrives with the others.',
  batchedNever: 'Reminders always arrive on their own, at the time you set.',
  quietHeading: 'Quiet hours',
  quietHint: 'The grid above says whether you are told. This says when.',
  quietLabel: 'Hold email during these hours',
  quietFromLabel: 'From',
  quietToLabel: 'Until',
  quietHeld: 'Nothing is dropped.',
  quietReminder: 'Reminders are the exception.',
  liveHeading: 'Updates on screen',
  liveHint: 'The page normally redraws itself as it happens.',
  liveLabel: 'Let me decide when the screen redraws',
  liveHeld: 'Nothing is missed.',
  liveDrawer: 'A task you have open still keeps up on its own.',
  digestHeading: 'Daily digest',
  digestHint: 'One email each morning.',
  digestLabel: 'Send me the daily digest',
  save: 'Save',
};

const EVENTS = [
  { key: 'assigned', label: 'A task is assigned to you' },
  { key: 'reminder', label: 'A reminder for one of your tasks is due' },
];

const CHANNELS = [
  { key: 'internal', label: 'In the app' },
  { key: 'email', label: 'Email' },
];

function draw(over: Partial<React.ComponentProps<typeof NotificationsView>> = {}) {
  return render(
    <NotificationsView
      events={EVENTS}
      channels={CHANNELS}
      matrix={{ assigned: { internal: true, email: true }, reminder: { internal: true, email: true } }}
      batched={{ assigned: false, reminder: false }}
      batchExempt={['reminder']}
      quietOn={false}
      liveHold={false}
      digestEnabled={true}
      labels={LABELS}
      quietFromField={<span data-testid="from-field-stub">from</span>}
      quietToField={<span data-testid="to-field-stub">to</span>}
      onToggleMatrix={vi.fn()}
      onToggleBatched={vi.fn()}
      onQuietOnChange={vi.fn()}
      onLiveHoldChange={vi.fn()}
      onDigestChange={vi.fn()}
      onSave={vi.fn()}
      {...over}
    />
  );
}

describe('HIGHLIGHTS', () => {
  it('names the three anchors TasksSettingsIndex indexes for this tab', () => {
    expect(HIGHLIGHTS).toEqual(['notify-events', 'notify-quiet', 'notify-digest']);
  });
});

describe('the matrix', () => {
  it('draws a switch for every event and channel', () => {
    draw();

    expect(screen.getByTestId('notify-matrix-assigned-internal')).toBeTruthy();
    expect(screen.getByTestId('notify-matrix-assigned-email')).toBeTruthy();
    expect(screen.getByTestId('notify-matrix-reminder-internal')).toBeTruthy();
  });

  // ⚠️ `getByRole('switch', {name})`, NOT `getByTestId('…')`. `Matrix` sets
  // each cell's `testID` on `Switch`, and — the same as `Toggle.test.tsx` and
  // `AppearanceView.test.tsx`'s own note — react-native-web's `Switch`
  // forwards an unrecognised prop like `testID` to the WRAPPING `View`, not
  // to the real `<input type="checkbox" role="switch">`; only a role query
  // reaches the element a click can actually toggle.
  it('calls onToggleMatrix with the event and the channel', () => {
    const onToggleMatrix = vi.fn();

    draw({ onToggleMatrix, matrix: { assigned: { internal: false, email: true }, reminder: { internal: true, email: true } } });
    fireEvent.click(screen.getByRole('switch', { name: 'A task is assigned to you — In the app' }));

    expect(onToggleMatrix).toHaveBeenCalledWith('assigned', 'internal', true);
  });

  it('calls onToggleBatched for the batched column of an ordinary event', () => {
    const onToggleBatched = vi.fn();

    draw({ onToggleBatched });
    fireEvent.click(screen.getByRole('switch', { name: 'A task is assigned to you — Together' }));

    expect(onToggleBatched).toHaveBeenCalledWith('assigned', true);
  });

  it('disables the batched cell for an exempt event', () => {
    draw();

    const cell = screen.getByRole('switch', {
      name: 'A reminder for one of your tasks is due — Reminders always arrive on their own, at the time you set.',
    }) as HTMLInputElement;

    expect(cell.disabled).toBe(true);
  });
});

describe('quiet hours', () => {
  it('draws the two time-field node props rather than building its own', () => {
    draw();

    expect(screen.getByTestId('from-field-stub')).toBeTruthy();
    expect(screen.getByTestId('to-field-stub')).toBeTruthy();
  });

  it('reaches onQuietOnChange from the switch', () => {
    const onQuietOnChange = vi.fn();

    draw({ onQuietOnChange });
    fireEvent.click(screen.getByRole('switch', { name: LABELS.quietLabel }));

    expect(onQuietOnChange).toHaveBeenCalledWith(true);
  });
});

describe('live updates and the digest', () => {
  it('reaches onLiveHoldChange', () => {
    const onLiveHoldChange = vi.fn();

    draw({ onLiveHoldChange });
    fireEvent.click(screen.getByRole('switch', { name: LABELS.liveLabel }));

    expect(onLiveHoldChange).toHaveBeenCalledWith(true);
  });

  it('reaches onDigestChange', () => {
    const onDigestChange = vi.fn();

    draw({ onDigestChange, digestEnabled: false });
    fireEvent.click(screen.getByRole('switch', { name: LABELS.digestLabel }));

    expect(onDigestChange).toHaveBeenCalledWith(true);
  });
});

describe('save', () => {
  it('calls onSave when pressed', () => {
    const onSave = vi.fn();

    draw({ onSave });
    fireEvent.click(screen.getByTestId('notifications-save'));

    expect(onSave).toHaveBeenCalled();
  });
});
