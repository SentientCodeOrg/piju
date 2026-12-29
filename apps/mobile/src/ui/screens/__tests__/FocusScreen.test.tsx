// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { freshDb } from '@piju/core/store/node';
import { fixedClock } from '@piju/core/when/clock';
import { rememberMe, rememberWorkspaces, saveFocusRun, storedFocusRun } from '@piju/core/store/store';
import { saveFocusPreferences } from '@piju/core/actions/write';
import { startRun } from '@piju/core/when/focusRun';
import { focusLabels } from '@piju/ui/focus-labels';
import type { Db } from '@piju/core/store/db';

const CLOCK = fixedClock('2026-09-23');
const TENANT = 1;
const ME = 4;

let db: Db;
let revision = 0;
let bump: (() => void) | null = null;
let doneNews: unknown = null;
let timerSays: ((event: 'settled' | 'phase', early: boolean) => void) | undefined;
/** What the mocked `useFocusTimer` hands back as `running` — a test sets this before rendering to draw the Stop button. */
let runningValue: { clock: string; phase: string } | null = null;
const { alert } = vi.hoisted(() => ({ alert: vi.fn() }));

const touch = () => {
  revision += 1;
  bump?.();
};

// react-native-web under @piju/ui for the deck's Animated/PanResponder; with no
// matchMedia in jsdom its Reduce Motion reads true, so the deck moves nothing here.
vi.mock('react-native', async () => ({ ...(await import('react-native-web' as string)), ...(await import('@piju/ui')), Alert: { alert } }));
// No `<SafeAreaProvider>` in this harness — the real module throws without one.
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }) }));
const { noIcon } = vi.hoisted(() => ({ noIcon: () => null }));

vi.mock('phosphor-react-native', () => ({
  ArrowLeft: noIcon, ArrowRight: noIcon, Coffee: noIcon, Play: noIcon, Check: noIcon, Clock: noIcon, ArrowsClockwise: noIcon, CheckSquare: noIcon, Square: noIcon,
  ArrowSquareOut: noIcon, CheckCircle: noIcon,
}));
vi.mock('../../theme', () => ({
  colour: new Proxy({}, { get: () => '#000' }),
  font: new Proxy({}, { get: () => 'serif' }),
  space: new Proxy({}, { get: () => 8 }),
  text: new Proxy({}, { get: () => ({}) }),
  themed: (factory: () => unknown) => factory(),
  textFactor: () => 1,
}));
vi.mock('../../icons', () => ({ Glyph: () => null, ICON: { rail: 24, inline: 16 } }));
const material = vi.hoisted(() => ({ value: 'opaque' as 'glass' | 'blur' | 'opaque' }));

vi.mock('../../surface', () => ({ RAIL_CLEARANCE: 80, useMaterial: () => material.value }));
// The SwiftUI piece as a stub: this file tests the WIRING; `FocusTimerGlass.test.tsx` the tree.
vi.mock('../../FocusTimerGlass', () => ({
  FocusTimerGlass: (props: { running: { clock: string } | null; immersed: boolean; startLabel: string; stopLabel: string; onStart: () => void; onStop: () => void }) => (
    <div data-testid="glass-timer" data-immersed={String(props.immersed)}>
      {props.running === null
        ? <button onClick={props.onStart}>{props.startLabel}</button>
        : <button onClick={props.onStop}>{props.stopLabel} {props.running.clock}</button>}
    </div>
  ),
}));
vi.mock('../../SharedTokens', () => ({ SharedTokens: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../../parts', () => ({
  AppBar: ({ title }: { title: string }) => <h1>{title}</h1>,
  useDone: () => (news: unknown) => { doneNews = news; },
}));
vi.mock('../../Prose', () => ({
  Prose: ({ source, onToggleTask }: { source: string; onToggleTask?: (index: number) => void }) => (
    <div data-testid="prose" onClick={() => onToggleTask?.(0)}>{source}</div>
  ),
}));
vi.mock('../../platform', () => ({ deviceRandomBytes: (n: number) => new Uint8Array(n) }));
const { knock } = vi.hoisted(() => ({ knock: vi.fn() }));

vi.mock('../../haptics', () => ({ knock }));
/** The real deck, with `finish` and the gesture it is handed recorded. */
const deckSeen = vi.hoisted(() => ({ finishes: [] as boolean[], gesture: null as null | { hasPrevious: boolean; hasNext: boolean; previousLabel: string; onNext(): Promise<boolean>; onPrevious(): Promise<boolean> } }));

vi.mock('../../FocusDeck', async (original) => {
  const real = await original<typeof import('../../FocusDeck')>();

  return {
    ...real,
    useFocusDeck: (slot?: number) => {
      const deck = real.useFocusDeck(slot);

      return {
        ...deck,
        finish: (more: boolean) => { deckSeen.finishes.push(more); deck.finish(more); },
        hold: (view: React.ReactNode, gesture: Parameters<typeof deck.hold>[1]) => { deckSeen.gesture = gesture; return deck.hold(view, gesture); },
      };
    },
  };
});
// Outside a navigator: the screen is the focused route unless a test covers it (D4).
const nav = vi.hoisted(() => ({ focused: true }));

vi.mock('@react-navigation/native', () => ({ useIsFocused: () => nav.focused }));

const { keepAwake } = vi.hoisted(() => ({
  keepAwake: { activate: vi.fn(async (_tag?: string) => {}), deactivate: vi.fn(async (_tag?: string) => {}) },
}));

vi.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: (tag?: string) => keepAwake.activate(tag),
  deactivateKeepAwake: (tag?: string) => keepAwake.deactivate(tag),
}));

const { push, notify } = vi.hoisted(() => ({
  push: { ensureFocusPermission: vi.fn(async () => false), mounted: [] as boolean[] },
  notify: {
    schedule: vi.fn(async (..._args: unknown[]) => {}),
    cancel: vi.fn(async () => {}),
    sync: vi.fn(async (..._args: unknown[]) => {}),
  },
}));

vi.mock('../../push', () => ({
  ensureFocusPermission: push.ensureFocusPermission,
  setFocusScreenMounted: (mounted: boolean) => push.mounted.push(mounted),
}));
vi.mock('../../focus-notify', () => ({
  scheduleFocus: notify.schedule,
  cancelFocus: notify.cancel,
  syncFocusNotifications: notify.sync,
}));
vi.mock('../../focus-timer', () => ({
  useFocusTimer: (says?: typeof timerSays) => { timerSays = says; return { running: runningValue }; },
}));

vi.mock('../../state', () => ({
  useApp: () => ({ db, clock: CLOCK, today: '2026-09-23', locale: 'en', clockFormat: '24h', revision, touch }),
  useView: (read: (app: { db: Db; today: string }) => Promise<unknown>, deps: unknown[] = []) => {
    const [value, setValue] = React.useState<unknown>(null);

    React.useEffect(() => {
      let alive = true;

      void read({ db, today: '2026-09-23' }).then((answer) => { if (alive) setValue(answer); });

      return () => { alive = false; };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [revision, ...deps]);

    return value;
  },
}));

import { FocusScreen } from '../FocusScreen';

/** Bumps this test's own render on `touch()`, mirroring `App.revision`. */
function Harness(props: React.ComponentProps<typeof FocusScreen>): React.ReactElement {
  const [, force] = React.useState(0);

  bump = () => force((n) => n + 1);

  return <FocusScreen {...props} />;
}

const seedTask = async (
  id: number, title: string, over: { spaceId?: number; due?: string; priority?: string; token?: string } = {}
): Promise<void> => {
  const spaceId = over.spaceId ?? 10;

  await db.run(
    "insert or ignore into spaces (tenant_id, id, name, visibility) values (?, ?, 'Board', 'team')",
    [TENANT, spaceId]
  );
  await db.run(
    "insert into tasks (tenant_id, id, space_id, title, type, priority, assigned_to, due_date, client_token) values (?, ?, ?, ?, 'task', ?, ?, ?, ?)",
    [TENANT, id, spaceId, title, over.priority ?? 'medium', ME, over.due ?? null, over.token ?? null]
  );
};

const boot = async (): Promise<void> => {
  db = await freshDb();
  revision = 0;
  bump = null;
  doneNews = null;
  timerSays = undefined;
  runningValue = null;
  material.value = 'opaque';
  nav.focused = true;
  alert.mockClear();
  knock.mockClear();
  deckSeen.finishes.length = 0;
  deckSeen.gesture = null;
  keepAwake.activate.mockClear();
  keepAwake.deactivate.mockClear();
  push.ensureFocusPermission.mockClear();
  push.mounted.length = 0;
  notify.schedule.mockClear();
  notify.cancel.mockClear();
  notify.sync.mockClear();
  await rememberMe(db, { id: ME, name: 'Reader', initials: 'R' });
  await rememberWorkspaces(db, [{ id: TENANT, name: 'Workspace', is_default: true }]);
};

afterEach(() => {
  cleanup();
});

it('draws the empty state with nothing on the plate', async () => {
  await boot();

  render(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  expect(await screen.findByText(focusLabels('en').focusNone)).toBeTruthy();
});

it('opens on a named task, and Not now keeps it asked while it reschedules', async () => {
  await boot();
  await seedTask(100, 'Write the brief');
  await seedTask(101, 'File the report');

  render(<Harness task={{ tenantId: TENANT, id: 100 }} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Write the brief');

  const notNow = screen.getByTestId('focus-not-now');

  fireEvent.click(notNow);
  fireEvent.click(screen.getByText(focusLabels('en').focusDeferToday));

  // Not now keeps `asked` (D5): the same named task is drawn again, not task 101.
  await waitFor(() => expect(screen.getByTestId('focus-title').textContent).toBe('Write the brief'));

  const row = await db.get<{ due_date: string }>('select due_date from tasks where tenant_id = ? and id = 100', [TENANT]);

  expect(row?.due_date).toBe('2026-09-23');
});

it('next skips the shown task and drops asked, wrapping once every candidate is skipped', async () => {
  await boot();
  await seedTask(100, 'Alpha', { due: '2026-09-20' });
  await seedTask(101, 'Beta', { due: '2026-09-25' });

  render(<Harness task={{ tenantId: TENANT, id: 100 }} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Alpha');
  expect(deckSeen.gesture?.hasNext).toBe(true);

  await act(async () => { await deckSeen.gesture!.onNext(); });
  await waitFor(() => expect(screen.getByTestId('focus-title').textContent).toBe('Beta'));

  await act(async () => { await deckSeen.gesture!.onNext(); });

  // Every candidate skipped: the first again, with `wrapped`.
  await waitFor(() => expect(screen.getByTestId('focus-wrapped')).toBeTruthy());
  expect(screen.getByTestId('focus-title').textContent).toBe('Alpha');
});

it('with no other task there is no next and the swipe has nothing to go to (the web\'s rule)', async () => {
  await boot();
  await seedTask(100, 'Alone');

  render(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Alone');
  expect(deckSeen.gesture?.hasNext).toBe(false);
  expect(screen.queryByTestId('focus-another')).toBeNull();
});

it('Done settles the run kept, completes the task, and files nothing when logging is off', async () => {
  await boot();
  await seedTask(100, 'Ship it');

  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() - 60_000 });

  await saveFocusRun(db, run);

  render(<Harness task={{ tenantId: TENANT, id: 100 }} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Ship it');
  await act(async () => { fireEvent.click(screen.getByTestId('focus-done')); await Promise.resolve(); });

  await waitFor(async () => {
    const task = await db.get<{ completed_at: string | null }>('select completed_at from tasks where tenant_id = ? and id = 100', [TENANT]);

    expect(task?.completed_at).not.toBeNull();
  });

  expect(await storedFocusRun(db)).toBeNull();

  const filed = await db.get<{ n: number }>("select count(*) as n from queue where type = 'task.log_time'");

  expect(Number(filed?.n ?? 0)).toBe(0);
  expect(doneNews).toMatchObject({ tenantId: TENANT, id: 100 });
});

it('Done plays the deck finish only once the write landed, with a success buzz, and the next card follows', async () => {
  await boot();
  await seedTask(100, 'First', { due: '2026-09-20' });
  await seedTask(101, 'Second', { due: '2026-09-25' });

  render(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('First');
  await act(async () => { fireEvent.click(screen.getByTestId('focus-done')); await Promise.resolve(); });

  await waitFor(() => expect(screen.getByTestId('focus-title').textContent).toBe('Second'));
  // `more` was true: another candidate sat under the done card.
  expect(deckSeen.finishes).toEqual([true]);
  expect(knock).toHaveBeenCalledWith('success');
});

it('the swipe: left is Show me another, right brings back exactly the card it put away', async () => {
  await boot();
  await seedTask(100, 'Named', { due: '2026-09-25' });
  await seedTask(101, 'Top ranked', { due: '2026-09-20' });

  render(<Harness task={{ tenantId: TENANT, id: 100 }} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Named');
  expect(deckSeen.gesture?.hasPrevious).toBe(false);
  // The screen-reader action's name — `focus_previous`, not the raw key.
  expect(deckSeen.gesture?.previousLabel).toBe('Previous task');

  await act(async () => { expect(await deckSeen.gesture!.onNext()).toBe(true); });
  await waitFor(() => expect(screen.getByTestId('focus-title').textContent).toBe('Top ranked'));
  expect(deckSeen.gesture?.hasPrevious).toBe(true);

  // Not the top-ranked unskipped one: the named card the swipe put away.
  await act(async () => { expect(await deckSeen.gesture!.onPrevious()).toBe(true); });
  await waitFor(() => expect(screen.getByTestId('focus-title').textContent).toBe('Named'));
  expect(deckSeen.gesture?.hasPrevious).toBe(false);
});

it('after the queue wraps, the swipe right still brings back the card shown last', async () => {
  await boot();
  await seedTask(100, 'Alpha', { due: '2026-09-20' });
  await seedTask(101, 'Beta', { due: '2026-09-25' });

  render(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  const title = () => screen.getByTestId('focus-title').textContent;

  await screen.findByText('Alpha');
  await act(async () => { await deckSeen.gesture!.onNext(); });
  await waitFor(() => expect(title()).toBe('Beta'));
  await act(async () => { await deckSeen.gesture!.onNext(); });
  // Wrapped: Alpha again.
  await waitFor(() => expect(screen.getByTestId('focus-wrapped')).toBeTruthy());
  await act(async () => { await deckSeen.gesture!.onNext(); });
  // A wrap restarts the cycle (7b0d68ff): the skip list starts over, so Beta comes next.
  await waitFor(() => expect(title()).toBe('Beta'));

  // Shown: Alpha, Beta, Alpha, Beta — so back is Alpha, Beta, Alpha, popped from `back`, newest first.
  for (const expected of ['Alpha', 'Beta', 'Alpha']) {
    await act(async () => { await deckSeen.gesture!.onPrevious(); });
    await waitFor(() => expect(title()).toBe(expected));
  }

  await waitFor(() => expect(deckSeen.gesture?.hasPrevious).toBe(false));
});

it('Done files a time entry once logging is on', async () => {
  await boot();
  await seedTask(100, 'Ship it');
  await saveFocusPreferences(db, { focusMinutes: 25, breakMinutes: 5, logTime: true });

  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() - 60_000 });

  await saveFocusRun(db, run);

  render(<Harness task={{ tenantId: TENANT, id: 100 }} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Ship it');
  await act(async () => { fireEvent.click(screen.getByTestId('focus-done')); await Promise.resolve(); });

  await waitFor(async () => {
    const filed = await db.get<{ n: number }>("select count(*) as n from queue where type = 'task.log_time'");

    expect(Number(filed?.n ?? 0)).toBe(1);
  });
});

it('a step ticks in place and stays drawn — a re-read never drops it (D26)', async () => {
  await boot();
  await seedTask(100, 'Parent');
  await db.run(
    "insert into tasks (tenant_id, id, space_id, parent_task_id, title, type, priority, assigned_to) values (?, 101, 10, 100, 'Step one', 'task', 'medium', ?)",
    [TENANT, ME]
  );

  render(<Harness task={{ tenantId: TENANT, id: 100 }} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByTestId('focus-step-101');
  fireEvent.click(screen.getByTestId('focus-step-101'));

  await waitFor(async () => {
    const step = await db.get<{ completed_at: string | null }>('select completed_at from tasks where tenant_id = ? and id = 101', [TENANT]);

    expect(step?.completed_at).not.toBeNull();
  });

  // Struck, not removed.
  expect(screen.getByTestId('focus-step-101')).toBeTruthy();
  // The web's `step()` word, still under Reduce Motion (jsdom has no matchMedia).
  expect(await screen.findByText(focusLabels('en').focusCheer[0])).toBeTruthy();

  // Reopening is a correction: no second word.
  await waitFor(() => expect((screen.getByTestId('focus-step-101') as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByTestId('focus-step-101'));
  await waitFor(async () => {
    const step = await db.get<{ completed_at: string | null }>('select completed_at from tasks where tenant_id = ? and id = 101', [TENANT]);

    expect(step?.completed_at).toBeNull();
  });
  expect(screen.queryByText(focusLabels('en').focusCheer[1])).toBeNull();
});

it('remounting on a live run resumes it rather than starting a new one', async () => {
  await boot();
  await seedTask(100, 'Ongoing');

  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() });

  await saveFocusRun(db, run);

  const { unmount } = render(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Ongoing');
  unmount();

  render(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);
  await screen.findByText('Ongoing');

  expect((await storedFocusRun(db))?.clientToken).toBe(run.clientToken);
});

const words = focusLabels('en');
const queued = async (type: string): Promise<number> =>
  Number((await db.get<{ n: number }>('select count(*) as n from queue where type = ?', [type]))?.n ?? 0);

it('draws nothing until the first read lands — no frame of the empty state', async () => {
  await boot();
  await seedTask(100, 'Loaded');

  render(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  expect(screen.queryByText(words.focusNone)).toBeNull();
  await screen.findByText('Loaded');
  expect(screen.queryByText(words.focusNone)).toBeNull();
});

it('words the due chip with the phone’s day label, not the raw date', async () => {
  await boot();
  await seedTask(100, 'Due today', { due: '2026-09-23' });

  render(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Due today');
  expect(screen.getByTestId('focus-meta-due').textContent).toBe('Today');
});

it('the open link says the shared focus_open_task label and opens the task’s drawer', async () => {
  await boot();
  await seedTask(100, 'Openable');

  const onOpenDrawer = vi.fn();

  render(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={onOpenDrawer} />);

  await screen.findByText('Openable');
  fireEvent.click(screen.getByText(words.focusOpenTask));
  expect(onOpenDrawer).toHaveBeenCalledWith({ tenantId: TENANT, id: 100 });
  expect(screen.queryByText(words.openInPage)).toBeNull();
});

it('a double-tapped Done completes once: busy holds until the shown task changes', async () => {
  await boot();
  await seedTask(100, 'Once');
  await seedTask(101, 'Next');

  render(<Harness task={{ tenantId: TENANT, id: 100 }} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Once');
  // A device's reads take real time; the node store answers within the same tick, which hides the gap.
  const all = db.all.bind(db);

  vi.spyOn(db, 'all').mockImplementation(async (...args: Parameters<Db['all']>) => {
    await new Promise((resolve) => setTimeout(resolve, 5));

    return all(...args);
  });
  // Keep tapping until the next task is drawn: any gap between the write and the re-read would take a second tap.
  for (let tap = 0; tap < 200 && screen.getByTestId('focus-title').textContent === 'Once'; tap += 1) {
    await act(async () => {
      fireEvent.click(screen.getByTestId('focus-done'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  expect(screen.getByTestId('focus-title').textContent).toBe('Next');
  expect(await queued('task.complete')).toBe(1);
});

it('a failed Done says focus_failed and gives the buttons back', async () => {
  await boot();
  await seedTask(100, 'Refused');

  render(<Harness task={{ tenantId: TENANT, id: 100 }} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Refused');
  const tx = vi.spyOn(db, 'tx').mockRejectedValue(new Error('A transaction is already open'));

  await act(async () => { fireEvent.click(screen.getByTestId('focus-done')); });
  await waitFor(() => expect(alert).toHaveBeenCalledWith(words.focusFailed));
  // The deck plays on a write that landed, never on the press.
  expect(deckSeen.finishes).toEqual([]);

  tx.mockRestore();
  await act(async () => { fireEvent.click(screen.getByTestId('focus-done')); });
  await waitFor(async () => expect(await queued('task.complete')).toBe(1));
});

it('a failed Not now and a failed step both say focus_failed and stay pressable', async () => {
  await boot();
  await seedTask(100, 'Parent');
  await db.run(
    "insert into tasks (tenant_id, id, space_id, parent_task_id, title, type, priority, assigned_to) values (?, 101, 10, 100, 'Step one', 'task', 'medium', ?)",
    [TENANT, ME]
  );

  render(<Harness task={{ tenantId: TENANT, id: 100 }} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Step one');
  const tx = vi.spyOn(db, 'tx').mockRejectedValue(new Error('refused'));

  fireEvent.click(screen.getByTestId('focus-not-now'));
  await act(async () => { fireEvent.click(screen.getByText(words.focusDeferToday)); });
  await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));

  await act(async () => { fireEvent.click(screen.getByTestId('focus-step-101')); });
  await waitFor(() => expect(alert).toHaveBeenCalledTimes(2));

  tx.mockRestore();
  await act(async () => { fireEvent.click(screen.getByTestId('focus-step-101')); });
  await waitFor(async () => expect(await queued('task.complete')).toBe(1));
});

it('Start names the run’s task, so finishing it elsewhere says focus_asked_done (D16)', async () => {
  await boot();
  await seedTask(100, 'Started');
  await seedTask(101, 'Other');

  render(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  const title = (await screen.findByTestId('focus-title')).textContent;
  const id = title === 'Started' ? 100 : 101;

  await act(async () => { fireEvent.click(screen.getByTestId('focus-timer-start')); });
  await waitFor(async () => expect(await storedFocusRun(db)).not.toBeNull());

  // D18: asked on the first Start press. D17: the two banners are scheduled
  // for the same run that was just saved.
  expect(push.ensureFocusPermission).toHaveBeenCalledTimes(1);
  expect(notify.schedule).toHaveBeenCalledTimes(1);
  expect(notify.schedule.mock.calls[0]?.[0]).toMatchObject({ tenantId: TENANT, taskId: id });

  await db.run('update tasks set completed_at = ? where tenant_id = ? and id = ?', ['2026-09-23 09:00:00', TENANT, id]);
  await act(async () => { touch(); });

  await screen.findByTestId('focus-asked-done');
});

it('a failed schedule does not say focus_failed — the run itself already started', async () => {
  await boot();
  await seedTask(100, 'Started anyway');
  notify.schedule.mockRejectedValueOnce(new Error('native scheduling failed'));

  render(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Started anyway');
  await act(async () => { fireEvent.click(screen.getByTestId('focus-timer-start')); });

  await waitFor(async () => expect(await storedFocusRun(db)).not.toBeNull());
  expect(alert).not.toHaveBeenCalled();
});

it('a double press on Start starts the run once, not twice (in-flight guard)', async () => {
  await boot();
  await seedTask(100, 'Double tap');

  render(<Harness task={{ tenantId: TENANT, id: 100 }} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Double tap');
  const start = screen.getByTestId('focus-timer-start');

  // Both clicks land before the first `await saveFocusRun` resolves — the
  // guard, not a re-render, is what stops the second one.
  await act(async () => {
    fireEvent.click(start);
    fireEvent.click(start);
  });

  await waitFor(async () => expect(await storedFocusRun(db)).not.toBeNull());
  expect(notify.schedule).toHaveBeenCalledTimes(1);
  expect(push.ensureFocusPermission).toHaveBeenCalledTimes(1);
});

it('Stop cancels the notifications along with the run', async () => {
  await boot();
  await seedTask(100, 'Ticking');

  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() });

  await saveFocusRun(db, run);
  runningValue = { clock: '24:59', phase: words.focusTimerFocusPhase };

  render(<Harness task={{ tenantId: TENANT, id: 100 }} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Ticking');
  await act(async () => { fireEvent.click(screen.getByTestId('focus-timer-stop')); });

  await waitFor(() => expect(notify.cancel).toHaveBeenCalledTimes(1));
  expect(await storedFocusRun(db)).toBeNull();
});

it('a double press on Stop settles the run once (in-flight guard)', async () => {
  await boot();
  await seedTask(100, 'Double stop');

  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() });

  await saveFocusRun(db, run);
  runningValue = { clock: '24:59', phase: words.focusTimerFocusPhase };

  render(<Harness task={{ tenantId: TENANT, id: 100 }} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Double stop');
  const stop = screen.getByTestId('focus-timer-stop');

  await act(async () => {
    fireEvent.click(stop);
    fireEvent.click(stop);
  });

  await waitFor(() => expect(notify.cancel).toHaveBeenCalledTimes(1));
  expect(await storedFocusRun(db)).toBeNull();
});

it('Not now cancels the notifications along with the run', async () => {
  await boot();
  await seedTask(100, 'Deferrable');
  await saveFocusRun(db, startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() }));

  render(<Harness task={{ tenantId: TENANT, id: 100 }} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Deferrable');
  fireEvent.click(screen.getByTestId('focus-not-now'));
  await act(async () => { fireEvent.click(screen.getByText(words.focusDeferToday)); });

  await waitFor(() => expect(notify.cancel).toHaveBeenCalledTimes(1));
});

it('Show me another cancels the notifications along with the run', async () => {
  await boot();
  await seedTask(100, 'Skippable');
  await seedTask(101, 'Another one');
  await saveFocusRun(db, startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() }));

  render(<Harness task={{ tenantId: TENANT, id: 100 }} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Skippable');
  await act(async () => { await deckSeen.gesture!.onNext(); });

  await waitFor(() => expect(notify.cancel).toHaveBeenCalledTimes(1));
});

it('Done cancels the notifications too', async () => {
  await boot();
  await seedTask(100, 'Finishable');
  await saveFocusRun(db, startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() }));

  render(<Harness task={{ tenantId: TENANT, id: 100 }} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Finishable');
  await act(async () => { fireEvent.click(screen.getByTestId('focus-done')); });

  await waitFor(() => expect(notify.cancel).toHaveBeenCalledTimes(1));
});

it('every phase-change the timer reports is synced to the notifications, through the one shared function', async () => {
  await boot();
  await seedTask(100, 'Watched');

  render(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Watched');
  act(() => timerSays?.('phase', false));

  expect(notify.sync).toHaveBeenCalledWith(
    db, expect.any(Number), 'phase', expect.objectContaining({ focusTimerNote: expect.any(String) }), '24h'
  );
});

it('sets the screen-mounted flag on mount and clears it on unmount (D17)', async () => {
  await boot();
  await seedTask(100, 'Watched');

  const { unmount } = render(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Watched');
  expect(push.mounted).toEqual([true]);

  unmount();
  expect(push.mounted).toEqual([true, false]);
});

it('keeps the screen awake only while a focus phase is actually running (D20)', async () => {
  await boot();
  await seedTask(100, 'Awake');

  const { rerender } = render(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Awake');
  expect(keepAwake.activate).not.toHaveBeenCalled();

  runningValue = { clock: '24:59', phase: words.focusTimerFocusPhase };
  await act(async () => { rerender(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />); });

  expect(keepAwake.activate).toHaveBeenCalledWith('piju.focus');

  runningValue = { clock: '4:59', phase: words.focusTimerBreakPhase };
  await act(async () => { rerender(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />); });

  // The break phase is not "immersed" (D20 says the FOCUS phase, not the break).
  expect(keepAwake.deactivate).toHaveBeenCalledWith('piju.focus');
});

it('covered by another route, it releases the banner flag and keep-awake, and takes them back on return (D4)', async () => {
  await boot();
  await seedTask(100, 'Covered');
  runningValue = { clock: '24:59', phase: words.focusTimerFocusPhase };

  const { rerender } = render(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Covered');
  expect(push.mounted).toEqual([true]);
  expect(keepAwake.activate).toHaveBeenCalledTimes(1);

  nav.focused = false;
  await act(async () => { rerender(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />); });

  expect(push.mounted).toEqual([true, false]);
  expect(keepAwake.deactivate).toHaveBeenCalledWith('piju.focus');
  expect(keepAwake.activate).toHaveBeenCalledTimes(1);

  nav.focused = true;
  await act(async () => { rerender(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />); });

  expect(push.mounted).toEqual([true, false, true]);
  expect(keepAwake.activate).toHaveBeenCalledTimes(2);
});

/** A promise that reports whether anything ever called `.catch` on it — a precise stand-in for "would this be an unhandled rejection". */
function trackedRejection(): { promise: Promise<void>; caught: () => number } {
  let count = 0;
  const promise: Promise<void> = Promise.reject(new Error('no activity'));

  // Silences Node's own unhandled-rejection warning for this promise — test
  // plumbing, not part of what `caught()` reports below.
  promise.catch(() => {});

  const originalCatch = promise.catch.bind(promise);

  promise.catch = ((...args: Parameters<typeof originalCatch>) => {
    count += 1;

    return originalCatch(...args);
  }) as typeof promise.catch;

  return { promise, caught: () => count };
}

it('a rejected keep-awake call (Android, no foreground activity) is caught at the call site, not left unhandled', async () => {
  await boot();
  await seedTask(100, 'Backgrounded');

  const activating = trackedRejection();
  const deactivating = trackedRejection();

  keepAwake.activate.mockReturnValueOnce(activating.promise);
  keepAwake.deactivate.mockReturnValueOnce(deactivating.promise);

  const { unmount, rerender } = render(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Backgrounded');

  runningValue = { clock: '24:59', phase: words.focusTimerFocusPhase };
  await act(async () => { rerender(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />); });

  expect(activating.caught()).toBeGreaterThan(0);

  runningValue = null;
  await act(async () => { rerender(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />); });

  expect(deactivating.caught()).toBeGreaterThan(0);

  unmount();
});

it('a run that the timer settles early (task gone) says focus_asked_done too', async () => {
  await boot();
  await seedTask(100, 'Still here');

  render(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Still here');
  expect(screen.queryByTestId('focus-asked-done')).toBeNull();

  act(() => timerSays?.('settled', false));
  expect(screen.queryByTestId('focus-asked-done')).toBeNull();

  act(() => timerSays?.('settled', true));
  expect(screen.getByTestId('focus-asked-done')).toBeTruthy();
});

it('follows a named phone-made task past its adoption rather than silently showing another', async () => {
  await boot();
  await seedTask(-5, 'Made offline', { token: 'tok-5' });
  await seedTask(101, 'Urgent other', { due: '2026-09-20', priority: 'urgent' });

  render(<Harness task={{ tenantId: TENANT, id: -5 }} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Made offline');
  await new Promise((resolve) => setTimeout(resolve, 10));

  await db.run('update tasks set id = 50 where tenant_id = ? and id = -5', [TENANT]);
  await act(async () => { touch(); });
  await act(async () => { touch(); });

  await waitFor(() => expect(screen.getByTestId('focus-title').textContent).toBe('Made offline'));
  // The other task is only the peeking card, never the one shown.
  expect(screen.getByTestId('focus-title').textContent).not.toBe('Urgent other');
});

it('the brief is not clipped — the card scrolls, so there is no more/less toggle', async () => {
  await boot();
  await seedTask(100, 'Long brief');
  await db.run("update tasks set description = 'Many lines' where id = 100");

  render(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Many lines');
  expect(screen.queryByTestId('focus-description-toggle')).toBeNull();
});

it('there are no arrows or Show me another button; the deck next and previous step through the queue', async () => {
  await boot();
  await seedTask(100, 'Named', { due: '2026-09-25' });
  await seedTask(101, 'Top ranked', { due: '2026-09-20' });

  render(<Harness task={{ tenantId: TENANT, id: 100 }} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Named');
  expect(screen.queryByText(words.focusAnother)).toBeNull();
  expect(screen.queryByTestId('focus-previous')).toBeNull();
  expect(screen.queryByTestId('focus-another')).toBeNull();
  expect(deckSeen.gesture?.hasPrevious).toBe(false);

  await act(async () => { await deckSeen.gesture!.onNext(); });
  await waitFor(() => expect(screen.getByTestId('focus-title').textContent).toBe('Top ranked'));

  await waitFor(() => expect(deckSeen.gesture?.hasPrevious).toBe(true));
  await act(async () => { await deckSeen.gesture!.onPrevious(); });
  await waitFor(() => expect(screen.getByTestId('focus-title').textContent).toBe('Named'));
});

it('the next card peeks with its real title, and the run duration is passed to Start', async () => {
  await boot();
  await seedTask(100, 'Named', { due: '2026-09-25' });
  await seedTask(101, 'Top ranked', { due: '2026-09-20' });

  render(<Harness task={{ tenantId: TENANT, id: 100 }} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Named');
  expect(screen.getByTestId('focus-next-title').textContent).toBe('Top ranked');

  fireEvent.click(screen.getByTestId('focus-run-custom'));
  fireEvent.change(screen.getByTestId('focus-run-duration'), { target: { value: '40' } });
  await act(async () => { fireEvent.click(screen.getByTestId('focus-timer-start')); });
  await waitFor(async () => expect(await storedFocusRun(db)).not.toBeNull());
  expect((await storedFocusRun(db))?.minutes).toBe(40);
});

it('with Liquid Glass, the glass Start sits in the footer, carries the typed minutes, and is the same view once running (D14)', async () => {
  await boot();
  await seedTask(100, 'Glassy');
  material.value = 'glass';

  render(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Glassy');
  expect(screen.queryByTestId('focus-timer-start')).toBeNull();
  const glass = screen.getByTestId('glass-timer');

  expect(screen.getByTestId('focus-acts').contains(glass)).toBe(true);
  expect(screen.getByTestId('focus-run-45')).toBeTruthy();
  fireEvent.click(screen.getByTestId('focus-run-custom'));
  expect(screen.getByTestId('focus-run-duration')).toBeTruthy();

  fireEvent.click(screen.getByTestId('focus-run-custom'));
  fireEvent.change(screen.getByTestId('focus-run-duration'), { target: { value: '40' } });
  await screen.findByText('Start 40 min');
  await act(async () => { fireEvent.click(screen.getByText('Start 40 min')); });

  await waitFor(async () => expect(await storedFocusRun(db)).not.toBeNull());
  expect((await storedFocusRun(db))?.minutes).toBe(40);
});

it('with Liquid Glass, a running phase hands the clock over and Stop really settles it', async () => {
  await boot();
  await seedTask(100, 'Glassy');
  await saveFocusRun(db, startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() }));
  runningValue = { clock: '24:59', phase: words.focusTimerFocusPhase };
  material.value = 'glass';

  render(<Harness task={{ tenantId: TENANT, id: 100 }} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  await screen.findByText('Glassy');
  expect(screen.getByTestId('glass-timer').getAttribute('data-immersed')).toBe('true');
  await act(async () => { fireEvent.click(screen.getByText(`${words.focusTimerStop} 24:59`)); });

  await waitFor(async () => expect(await storedFocusRun(db)).toBeNull());
});

it('without Liquid Glass (blur, opaque), FocusView keeps its own buttons', async () => {
  await boot();
  await seedTask(100, 'Plain');

  for (const value of ['blur', 'opaque'] as const) {
    material.value = value;
    const { unmount } = render(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

    await screen.findByText('Plain');
    expect(screen.getByTestId('focus-timer-start')).toBeTruthy();
    expect(screen.queryByTestId('glass-timer')).toBeNull();
    unmount();
  }
});

it('the back button is named for a screen reader', async () => {
  await boot();

  render(<Harness task={undefined} onBack={vi.fn()} onOpenDrawer={vi.fn()} />);

  expect(await screen.findByRole('button', { name: 'Back' })).toBeTruthy();
});
