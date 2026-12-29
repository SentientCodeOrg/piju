/**
 * The notifications tab's container: every submit carries the whole matrix
 * (never a diff), the batched column is skipped for exempt events, the two
 * time fields stay live while quiet hours are off, and a partial-failure
 * message (the quiet-hours refusal) still reaches `onAnswer`.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearAllDrafts } from '../../drafts';
import { forgetSettingsOpen } from '../../open';
import Notifications, { type NotificationsTabProps } from '../Notifications';

function jsonResponse(body: unknown, init: { status?: number } = {}) {
  return {
    status: init.status ?? 200,
    statusText: 'OK',
    json: () => Promise.resolve(body),
  };
}

const PROPS: NotificationsTabProps = {
  events: [
    { key: 'assigned', label: 'A task is assigned to you' },
    { key: 'reminder', label: 'A reminder for one of your tasks is due' },
  ],
  channels: [
    { key: 'internal', label: 'In the app' },
    { key: 'email', label: 'Email' },
  ],
  matrix: {
    assigned: { internal: true, email: true },
    reminder: { internal: true, email: true },
  },
  batched: { assigned: false, reminder: false },
  batchExempt: ['reminder'],
  digestEnabled: true,
  quietHours: null,
  liveHold: false,
  labels: {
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
  },
};

beforeEach(() => {
  clearAllDrafts();
  forgetSettingsOpen();
  document.head.innerHTML = '<meta name="csrf-token" content="the-csrf-token">';
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function draw(props: Partial<NotificationsTabProps> = {}) {
  const onAnswer = vi.fn();
  const merged = { ...PROPS, ...props };

  const utils = render(<Notifications props={merged} onAnswer={onAnswer} />);

  return { onAnswer, ...utils };
}

describe('saving', () => {
  it('posts every event/channel key on every save, never a diff', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: 'Your notification settings are saved.' }));
    vi.stubGlobal('fetch', fetchMock);

    draw();

    await act(async () => {
      fireEvent.click(screen.getByTestId('notifications-save'));
      await Promise.resolve();
    });

    const body = fetchMock.mock.calls[0]?.[1]?.body as FormData;

    expect(body.get('notify[assigned][internal]')).toBe('1');
    expect(body.get('notify[assigned][email]')).toBe('1');
    expect(body.get('notify[reminder][internal]')).toBe('1');
    expect(body.get('digest')).toBe('1');
    expect(body.get('live_hold')).toBe('0');
    expect(body.get('quiet_on')).toBe('0');
  });

  // ⚠️ `getByRole('switch', {name})`, NOT `getByTestId(…)` — see
  // `NotificationsView.test.tsx`'s own note: react-native-web's `Switch`
  // forwards `testID` to the wrapping `View`, not the real checkbox.
  it('sends an unticked cell as an explicit "0", not an omitted key', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: null }));
    vi.stubGlobal('fetch', fetchMock);

    draw();

    fireEvent.click(screen.getByRole('switch', { name: 'A task is assigned to you — In the app' }));

    await act(async () => {
      fireEvent.click(screen.getByTestId('notifications-save'));
      await Promise.resolve();
    });

    const body = fetchMock.mock.calls[0]?.[1]?.body as FormData;

    expect(body.get('notify[assigned][internal]')).toBe('0');
  });

  it('sends no batched key for an exempt event', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: null }));
    vi.stubGlobal('fetch', fetchMock);

    draw();

    await act(async () => {
      fireEvent.click(screen.getByTestId('notifications-save'));
      await Promise.resolve();
    });

    const body = fetchMock.mock.calls[0]?.[1]?.body as FormData;

    expect(body.has('batched[reminder]')).toBe(false);
    expect(body.has('batched[assigned]')).toBe(true);
  });

  it('forwards a partial-failure message (the quiet-hours refusal) to onAnswer', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ ok: false, message: 'Everything else was saved. Quiet hours were not: the two times have to be different.', status: 'danger' })
    );
    vi.stubGlobal('fetch', fetchMock);

    const { onAnswer } = draw();

    await act(async () => {
      fireEvent.click(screen.getByTestId('notifications-save'));
      await Promise.resolve();
    });

    expect(onAnswer).toHaveBeenCalledWith(
      expect.objectContaining({ ok: false, message: 'Everything else was saved. Quiet hours were not: the two times have to be different.' })
    );
  });
});

describe('quiet hours', () => {
  it('sends the default times and quiet_on=0 when nothing is stored', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: null }));
    vi.stubGlobal('fetch', fetchMock);

    draw({ quietHours: null });

    await act(async () => {
      fireEvent.click(screen.getByTestId('notifications-save'));
      await Promise.resolve();
    });

    const body = fetchMock.mock.calls[0]?.[1]?.body as FormData;

    expect(body.get('quiet_from')).toBe('22:00');
    expect(body.get('quiet_to')).toBe('08:00');
    expect(body.get('quiet_on')).toBe('0');
  });

  it('keeps the typed times in the payload once the switch is on', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: null }));
    vi.stubGlobal('fetch', fetchMock);

    draw({ quietHours: { from: '21:00', to: '07:00' } });

    await act(async () => {
      fireEvent.click(screen.getByTestId('notifications-save'));
      await Promise.resolve();
    });

    const body = fetchMock.mock.calls[0]?.[1]?.body as FormData;

    expect(body.get('quiet_from')).toBe('21:00');
    expect(body.get('quiet_to')).toBe('07:00');
    expect(body.get('quiet_on')).toBe('1');
  });

  // ⚠️ `getByRole('switch', {name})` — see the "saving" describe block's own
  // note on why `getByTestId` cannot reach the real checkbox here.
  it('reads quiet_on as true once the reader has a stored window', () => {
    draw({ quietHours: { from: '21:00', to: '07:00' } });

    expect((screen.getByRole('switch', { name: PROPS.labels.quietLabel }) as HTMLInputElement).checked).toBe(true);
  });
});
