// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { freshDb } from '@piju/core/store/node';
import { fixedClock } from '@piju/core/when/clock';
import { saveFocusRun, storedFocusRun } from '@piju/core/store/store';
import { startRun } from '@piju/core/when/focusRun';
import type { Db } from '@piju/core/store/db';

const TENANT = 1;
const CLOCK = fixedClock('2026-09-23');

let db: Db;
let revision = 0;

vi.mock('../state', () => ({
  useApp: () => ({ db, clock: CLOCK, today: '2026-09-23', locale: 'en', revision, touch: () => { revision += 1; } }),
}));

import { useFocusTimer } from '../focus-timer';

function Probe({ onPhaseChange }: { onPhaseChange?: (event: 'settled' | 'phase') => void }): React.ReactElement {
  const { running } = useFocusTimer(onPhaseChange);

  return <div data-testid="running">{running ? `${running.clock}|${running.phase}` : 'none'}</div>;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

beforeEach(() => {
  revision = 0;
});

it('answers none with no stored run', async () => {
  db = await freshDb();

  render(<Probe />);

  expect(await screen.findByText('none')).toBeTruthy();
});

it('draws the countdown for a live run, and the phase word for the break', async () => {
  db = await freshDb();
  await db.run(
    "insert into spaces (tenant_id, id, name, visibility) values (?, 10, 'Board', 'team')", [TENANT]
  );
  await db.run(
    "insert into tasks (tenant_id, id, space_id, title, type, priority) values (?, 100, 10, 'Task', 'task', 'medium')", [TENANT]
  );

  const now = Date.now();
  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now });

  await saveFocusRun(db, run);

  render(<Probe />);

  await screen.findByText(/^(24:5\d|25:00)\|Focus/);
});

it('the 1 s tick settles a run once it reaches its end, and cancels through onPhaseChange', async () => {
  vi.useFakeTimers();
  db = await freshDb();
  await db.run(
    "insert into spaces (tenant_id, id, name, visibility) values (?, 10, 'Board', 'team')", [TENANT]
  );
  await db.run(
    "insert into tasks (tenant_id, id, space_id, title, type, priority) values (?, 100, 10, 'Task', 'task', 'medium')", [TENANT]
  );

  const now = Date.now();
  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 0, now: now - 25 * 60_000 + 500 });

  await saveFocusRun(db, run);

  const onPhaseChange = vi.fn();

  render(<Probe onPhaseChange={onPhaseChange} />);

  await act(async () => {
    vi.advanceTimersByTime(1000);
    await Promise.resolve();
    await Promise.resolve();
  });

  expect(onPhaseChange).toHaveBeenCalledWith('settled', false);
  expect(await storedFocusRun(db)).toBeNull();
});

const seed = async (): Promise<void> => {
  db = await freshDb();
  await db.run("insert into spaces (tenant_id, id, name, visibility) values (?, 10, 'Board', 'team')", [TENANT]);
  await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority) values (?, 100, 10, 'Task', 'task', 'medium')", [TENANT]);
};

it('rounds the countdown up: 0:01 in the last half second, never 0:00 early', async () => {
  await seed();
  await saveFocusRun(db, startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() - 25 * 60_000 + 400 }));

  render(<Probe />);

  expect(await screen.findByText('0:01|Focus')).toBeTruthy();
});

it('a run started after mount reads 25:00, not the mount-time clock (now moves on a revision too)', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  await seed();

  const { rerender } = render(<Probe />);

  await screen.findByText('none');
  vi.setSystemTime(Date.now() + 5_000);
  await saveFocusRun(db, startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() }));
  revision += 1;
  rerender(<Probe />);

  expect(await screen.findByText('25:00|Focus')).toBeTruthy();
});

it('answers early = true when the run settles before its end because its task was finished elsewhere (D16)', async () => {
  await seed();
  await saveFocusRun(db, startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() }));
  await db.run("update tasks set completed_at = '2026-09-23 09:00:00' where id = 100");

  const onPhaseChange = vi.fn();

  render(<Probe onPhaseChange={onPhaseChange} />);

  await vi.waitFor(() => expect(onPhaseChange).toHaveBeenCalledWith('settled', true));
});

it('a failing reconcile is caught, not an unhandled rejection every tick', async () => {
  await seed();
  vi.spyOn(db, 'get').mockRejectedValue(new Error('A transaction is already open'));

  render(<Probe />);

  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.getByText('none')).toBeTruthy();
});
