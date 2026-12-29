// @vitest-environment jsdom
/**
 * `useTodayWidget`: the drain and snapshot run on launch and on every
 * foreground, a drain that queued something `touch()`es, a sign-out
 * clears the widget, a widget tap refreshes at once, and a light/dark switch
 * redraws it. Real store, real queue; the host is in memory.
 */
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { Db } from '@piju/core/store/db';
import { freshDb } from '@piju/core/store/node';
import { rememberMe, rememberWorkspaces } from '@piju/core/store/store';

import type { WidgetHost, WidgetSnapshot } from '../today';

const appState = vi.hoisted(() => ({ listener: null as ((next: string) => void) | null }));
const listeners = vi.hoisted(() => ({ tap: null as (() => void) | null, scheme: null as (() => void) | null, redraws: 0 }));
const box = vi.hoisted(() => ({ entries: [] as Partial<WidgetSnapshot>[], reads: 0 }));

vi.mock('react-native', () => ({
  Appearance: {
    addChangeListener: (listener: () => void) => {
      listeners.scheme = listener;

      return { remove: () => { listeners.scheme = null; } };
    },
  },
  AppState: {
    addEventListener: (_type: string, listener: (next: string) => void) => {
      appState.listener = listener;

      return { remove: () => { appState.listener = null; } };
    },
  },
}));
vi.mock('../host', async () => {
  const { pendingTicks } = await import('../today');

  return {
    onWidgetInteraction: (listener: () => void) => {
      listeners.tap = listener;

      return () => { listeners.tap = null; };
    },
    redrawWidget: async () => { listeners.redraws += 1; },
    deviceWidgetHost: async (): Promise<WidgetHost> => ({
      read: async () => { box.reads += 1; return box.entries.map((one) => ({ ...one, ticked: [...(one.ticked ?? [])] })); },
      write: async (entries, drained) => {
        const still = pendingTicks(box.entries).filter((key) => !drained.includes(key));

        box.entries = entries ? entries.map((one) => ({ ...one, ticked: still })) : [];
      },
    }),
  };
});

const { useTodayWidget } = await import('../useTodayWidget');
const { resetWidgetMemo } = await import('../today');

const PAIRING = { baseUrl: 'https://web.piju.app', token: '42|secret' };
const OWNER = 'https://web.piju.app#42';
let db: Db;

function Host(props: { pairing: typeof PAIRING | null; touch: () => void; revision?: number }): null {
  useTodayWidget({ db, pairing: props.pairing, today: '2026-09-24', locale: 'en', revision: props.revision ?? 0, touch: props.touch });

  return null;
}

const completes = async (): Promise<number> => (await db.all("select 1 from queue where type = 'task.complete'")).length;

beforeEach(async () => {
  resetWidgetMemo();
  box.entries = [];
  box.reads = 0;
  listeners.redraws = 0;
  db = await freshDb();
  await rememberWorkspaces(db, [{ id: 1, name: 'W', is_default: true }]);
  await rememberMe(db, { id: 7, name: 'Me', initials: 'M' });
  await db.run("insert into spaces (tenant_id, id, name, visibility) values (1, 10, 'Board', 'team')");
  for (const id of [1, 2]) {
    await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority, due_date, assigned_to) values (1, ?, 10, 'T', 'task', 'medium', '2026-09-24', 7)", [id]);
  }
});

afterEach(() => cleanup());

it('drains on launch and on every foreground, touching when it queued, and writes the snapshot', async () => {
  const touch = vi.fn();

  box.entries = [{ owner: OWNER, ticked: ['1:1'] }];
  render(<Host pairing={PAIRING} touch={touch} />);

  await vi.waitFor(() => expect(touch).toHaveBeenCalledTimes(1));
  expect(await completes()).toBe(1);
  await vi.waitFor(() => expect(box.entries[0]?.kinds?.today?.rows.map((row) => row.id)).toEqual([2]));

  box.entries[0].ticked = ['1:2'];
  await act(async () => { appState.listener!('active'); });

  await vi.waitFor(() => expect(touch).toHaveBeenCalledTimes(2));
  expect(await completes()).toBe(2);
});

it('signed out, the widget is cleared', async () => {
  box.entries = [{ owner: OWNER, ticked: ['1:1'], kinds: {} }];
  render(<Host pairing={null} touch={() => {}} />);

  await vi.waitFor(() => expect(box.entries).toEqual([]));
  expect(await completes()).toBe(0);
});

it('every revision (a sync, a write) refreshes again', async () => {
  const { rerender } = render(<Host pairing={PAIRING} touch={() => {}} revision={1} />);

  await vi.waitFor(() => expect(box.reads).toBe(1));
  box.entries[0].ticked = ['1:1'];
  rerender(<Host pairing={PAIRING} touch={() => {}} revision={2} />);

  await vi.waitFor(() => expect(box.reads).toBe(2));
  await vi.waitFor(async () => expect(await completes()).toBe(1));
});

it('a widget tap refreshes at once — the tick drains — and a light/dark switch redraws; both let go on unmount', async () => {
  const touch = vi.fn();
  const { unmount } = render(<Host pairing={PAIRING} touch={touch} />);

  await vi.waitFor(() => expect(box.reads).toBe(1));
  box.entries[0].ticked = ['1:1'];
  await act(async () => { listeners.tap!(); });

  await vi.waitFor(() => expect(touch).toHaveBeenCalledTimes(1));
  expect(await completes()).toBe(1);

  await act(async () => { listeners.scheme!(); });
  expect(listeners.redraws).toBe(1);

  unmount();
  expect(listeners.tap).toBeNull();
  expect(listeners.scheme).toBeNull();
});
