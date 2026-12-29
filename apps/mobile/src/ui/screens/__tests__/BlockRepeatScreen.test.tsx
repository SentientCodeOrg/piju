// @vitest-environment jsdom
/**
 * D5: the block repeat screen. A new rule POSTs `blocks/{id}/repeat`, an
 * existing one `block-recurrences/{id}/update`, both with `payloadOf(draft)`;
 * a past `ends_on` is refused by `refusalOf` before any request; a 422's
 * `error` is shown; Until opens `whenSheet` `dateOnly`.
 */
import { datedDay } from '@piju/core/when/format';
import React from 'react';
import { act, cleanup, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { planCloseT } from '@piju/ui/plan-close-labels';

const held = vi.hoisted(() => ({
  offline: false,
  calls: [] as { method: string; path: string; body?: unknown }[],
  answer: { status: 200, body: { success: true } as unknown },
  dialog: null as null | Record<string, (...args: never[]) => unknown> & Record<string, unknown>,
  sheet: null as null | Record<string, unknown>,
  touched: 0,
  synced: 0,
}));

const transport = async (request: { method: string; path: string; body?: unknown }) => {
  held.calls.push({ method: request.method, path: request.path, body: request.body });

  return { status: held.answer.status, headers: {}, body: held.answer.body };
};

vi.mock('react-native', async () => ({ ...(await import('@piju/ui')) }));
vi.mock('react-native-keyboard-controller', () => ({ useKeyboardState: () => 0 }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('../../icons', () => ({ Glyph: () => <i />, ICON: { inline: 18, rail: 26 } }));
vi.mock('../../workspaceLens', () => ({ LensNote: () => null, useWorkspaceLens: () => null }));
vi.mock('../../platform', () => ({ deviceRandomBytes: (n: number) => new Uint8Array(n) }));
vi.mock('../../SharedTokens', () => ({ SharedTokens: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../../parts', () => ({
  Muted: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
  Button: ({ label }: { label: string }) => <button>{label}</button>,
}));
vi.mock('../../sheets/host', () => ({ useSheet: () => (props: Record<string, unknown>) => { held.sheet = props; return true; } }));
vi.mock('@piju/ui/components/app/BlockRepeatDialog', () => ({
  BlockRepeatDialog: (props: Record<string, never>) => {
    held.dialog = props;

    return <div data-testid="dialog">{props.error as string | null}{props.endsOnPicker as React.ReactNode}</div>;
  },
}));
vi.mock('../../state', () => ({
  useApp: () => ({
    locale: 'en', offline: held.offline, transport, today: '2026-09-24', first: 1,
    touch: () => { held.touched += 1; },
    syncNow: () => { held.synced += 1; return Promise.resolve(); },
  }),
}));

import { BlockRepeatScreen } from '../BlockRepeatScreen';

const LABELS = {
  repeat: 'Repeat', repeatDaily: 'Daily', repeatWeekly: 'Weekly', repeatMonthly: 'Monthly', repeatYearly: 'Yearly',
  repeatEvery: 'Every', repeatOnDays: 'On', repeatEndsOn: 'Until', repeatEndsNever: 'Never',
};

function mount(rule: Parameters<typeof BlockRepeatScreen>[0]['rule'] = null) {
  const done = vi.fn();

  render(<BlockRepeatScreen block={{ id: 9 }} rule={rule} labels={LABELS} onDone={done} />);

  return done;
}

const call = (name: string, ...args: unknown[]) => act(async () => { await (held.dialog![name] as (...a: unknown[]) => unknown)(...args); });

afterEach(() => {
  cleanup();
  held.calls = [];
  held.offline = false;
  held.answer = { status: 200, body: { success: true } };
  held.dialog = null;
  held.sheet = null;
  held.touched = 0;
  held.synced = 0;
});

it('posts a new rule to blocks/{id}/repeat with the draft payload, then syncs and closes', async () => {
  const done = mount();

  await call('onFrequencyChange', 'daily');
  await call('onIntervalCommit', '2');
  await call('onSubmit');

  expect(held.calls).toEqual([{
    method: 'POST', path: '/api/v1/blocks/9/repeat', body: { frequency: 'daily', interval: 2, weekdays: '', ends_on: '' },
  }]);
  expect(held.touched).toBe(1);
  expect(held.synced).toBe(1);
  expect(done).toHaveBeenCalledWith(true);
});

it('posts an existing rule to block-recurrences/{id}/update', async () => {
  mount({ id: 4, frequency: 'weekly', interval: 1, weekdays: '1,3', ends_on: null });

  await call('onToggleWeekday', 5);
  await call('onSubmit');

  expect(held.calls).toEqual([{
    method: 'POST', path: '/api/v1/block-recurrences/4/update', body: { frequency: 'weekly', interval: 1, weekdays: '1,3,5', ends_on: '' },
  }]);
});

it('refuses a past ends_on before any request, and takes the sentence down when the date moves', async () => {
  mount();

  await call('onEndsCommit', '2026-09-24');
  await call('onSubmit');

  expect(held.calls).toEqual([]);
  expect(held.dialog!.error).toBe(planCloseT('en')('time_block_recur_err_ends_past'));

  await call('onEndsCommit', '2026-10-01');
  expect(held.dialog!.error).toBeNull();
});

it("shows a 422's own error and stays open", async () => {
  held.answer = { status: 422, body: { success: false, error: 'No such series.' } };
  const done = mount();

  await call('onSubmit');

  expect(held.dialog!.error).toBe('No such series.');
  expect(held.dialog!.busy).toBe(false);
  expect(done).not.toHaveBeenCalled();
});

it('opens whenSheet dateOnly on Until, and a picked day becomes ends_on', async () => {
  mount();

  fireEvent.click(screen.getByTestId('block-repeat-until'));

  expect(held.sheet).toMatchObject({ dateOnly: true, today: '2026-09-24', value: { due_date: null } });

  await act(async () => { await (held.sheet!.onSet as (s: unknown) => unknown)({ due_date: '2026-11-01' }); });
  expect(screen.getByTestId('block-repeat-until').textContent).toBe(datedDay('2026-11-01', '2026-09-24'));
  await call('onSubmit');

  expect((held.calls[0].body as { ends_on: string }).ends_on).toBe('2026-11-01');
});

it('is a connection line, with no request, offline', () => {
  held.offline = true;
  mount();

  expect(screen.getByTestId('block-repeat-unavailable')).toBeTruthy();
  expect(held.dialog).toBeNull();
});
