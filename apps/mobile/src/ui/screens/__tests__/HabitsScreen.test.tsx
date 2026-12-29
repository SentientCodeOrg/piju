// @vitest-environment jsdom
/**
 * C (D14/D15): the Habits tab over the real `HabitsView` and a real store —
 * a tap queues `habit.checkin` for the day tapped, past days included.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { freshDb } from '@piju/core/store/node';
import { applyPull, type Applicable } from '@piju/core/store/store';
import { entries } from '@piju/core/store/queue';
import type { Db } from '@piju/core/store/db';
import type { HabitWireRow, Transport } from '@piju/core/wire/types';
import { recorded, replaying } from '@piju/core/wire/__tests__/fixtures';

let db: Db;
/** The diary and ledger reads; null is offline. */
let transport: Transport | null = null;
let revision = 0;
let deviceToday = '2026-09-23';
let bump: (() => void) | null = null;
const opened = vi.fn();

const touch = () => {
  revision += 1;
  bump?.();
};

const alert = vi.hoisted(() => vi.fn());
let failCreate = false;
const platform = vi.hoisted(() => ({ OS: 'ios' }));
vi.mock('react-native', async () => ({ ...(await import('@piju/ui')), Alert: { alert }, Platform: platform, Keyboard: { addListener: () => ({ remove: () => {} }) } }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 40, bottom: 0, left: 0, right: 0 }) }));
/** What the screen set on its native header — `Harness` draws its `headerRight`. */
const header = vi.hoisted(() => ({ options: {} as { headerRight?: () => React.ReactNode } }));
// `FormSheetRoute`'s guard: no navigator here, and ✕ is what the tests press.
// One navigation object, as the real hook gives: a fresh one per call would re-run the header effect for ever.
const nav = vi.hoisted(() => ({ dispatch: () => {}, setOptions: (_options: object) => {} }));
vi.mock('@react-navigation/native', () => ({
  useNavigation: () => nav,
  usePreventRemove: () => {},
  useIsFocused: () => true,
}));
vi.mock('@piju/core/actions/write', async (importOriginal) => {
  const real = await importOriginal() as { createHabit: (...args: unknown[]) => Promise<unknown> };

  return { ...real, createHabit: (...args: unknown[]) => (failCreate ? Promise.reject(new Error('No workspace')) : real.createHabit(...args)) };
});
vi.mock('phosphor-react-native', () => ({ CalendarCheck: () => null, Fire: () => null, PencilSimple: () => null }));
vi.mock('@piju/ui/components/system/index', async () => ({ ...(await import('@piju/ui/components/system/index')) }));
vi.mock('../../theme', () => ({
  colour: new Proxy({}, { get: () => '#000' }),
  space: new Proxy({}, { get: () => 8 }),
  text: new Proxy({}, { get: () => ({}) }),
  themed: (factory: () => unknown) => factory(),
}));
vi.mock('../../surface', () => ({ RAIL_CLEARANCE: 80, Chrome: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../../icons', () => ({ Glyph: () => null, ICON: {} }));
// The form's own native sheet: `useControlledSheet` records the opener's
// props, and the REAL `FormSheetRoute` is drawn over them in `Harness`.
const sheetHost = vi.hoisted(() => ({ props: null as unknown, open: false, refuse: false, redraw: null as (() => void) | null }));
vi.mock('../../sheets/host', () => ({
  // The real one re-renders the route after every opener render; so does this.
  useControlledSheet: (_route: string, props: unknown) => {
    sheetHost.props = props;
    React.useEffect(() => sheetHost.redraw?.());

    // `host.ts` refuses while the last sheet is still animating out.
    return () => {
      if (sheetHost.refuse) return false;
      sheetHost.open = true;
      bump?.();

      return true;
    };
  },
  useSheetRoute: () => {
    const [, redraw] = React.useReducer((n: number) => n + 1, 0);

    React.useEffect(() => { sheetHost.redraw = redraw; return () => { sheetHost.redraw = null; }; }, []);

    return {
    props: sheetHost.props,
    settle: (then?: () => void) => { if (!sheetHost.open) return; sheetHost.open = false; then?.(); bump?.(); },
    hold: async <T,>(work: () => T | Promise<T>) => work(),
    };
  },
}));
vi.mock('../../SharedTokens', () => ({ SharedTokens: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../../parts', () => ({ Muted: ({ children }: { children: React.ReactNode }) => <p>{children}</p> }));
vi.mock('../../openHref', () => ({ openHref: (...args: unknown[]) => opened(...args) }));
vi.mock('../../state', () => ({
  useApp: () => ({ db, locale: 'en', revision, touch, today: deviceToday, serverUrl: 'https://piju.test', offline: transport === null, transport }),
  useView: (read: (app: { db: Db; today: string }) => Promise<unknown>, deps: unknown[] = []) => {
    const [value, setValue] = React.useState<unknown>(null);

    React.useEffect(() => {
      let alive = true;

      void read({ db, today: deviceToday }).then((answer) => { if (alive) setValue(answer); });

      return () => { alive = false; };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [revision, ...deps]);

    return value;
  },
}));

import { HabitsScreen, changedFields } from '../HabitsScreen';
import { FormSheetRoute } from '../../sheets/FormSheet';
import { emptyHabitDraft } from '@piju/ui/components/app/HabitsView';

nav.setOptions = (options: object) => { header.options = { ...header.options, ...options }; bump?.(); };

function Harness(): React.ReactElement {
  const [, force] = React.useState(0);

  bump = () => force((n) => n + 1);

  return <><header>{header.options.headerRight?.()}</header><HabitsScreen />{sheetHost.open ? <FormSheetRoute /> : null}</>;
}

// 12 Aug to Sun 27 Sep; Mon 21 and Tue 22 kept, today (Wed 23) untouched.
const stretch: HabitWireRow = {
  id: 9, title: 'Stretch', streak: 2,
  days: Array.from({ length: 42 }, (_, at) => (at === 40 || at === 41 ? 1 : 0)).join(','),
};

beforeEach(async () => {
  db = await freshDb();
  await applyPull(db, 1, {
    cursor: 'c', reset: false, personalSpaceId: null, spaces: [], sections: [], tasks: [], links: [], labels: [],
    tombstones: { space: [], section: [], task: [] }, habits: { from: '2026-08-12', rows: [stretch, { id: 10, title: 'Read', streak: 0, days: '' }] },
  } as Applicable);
});

afterEach(() => {
  cleanup();
  sheetHost.open = false;
  sheetHost.refuse = false;
  platform.OS = 'ios';
  header.options = {};
  failCreate = false;
  alert.mockClear();
  deviceToday = '2026-09-23';
  transport = null;
  opened.mockClear();
});

const queued = async () => (await entries(db)).map((entry) => [entry.type, entry.args]);

it('a past day queues its own day, and today its own', async () => {
  render(<Harness />);
  await screen.findByText('Stretch');

  fireEvent.click(screen.getByTestId('habit-day-9-2026-09-22'));
  await waitFor(async () => expect(await queued()).toHaveLength(1));
  fireEvent.click(screen.getByTestId('habit-day-9-2026-09-23'));

  await waitFor(async () => expect(await queued()).toEqual([
    ['habit.checkin', { habit_id: 9, day: '2026-09-22', amount: 0 }],
    ['habit.checkin', { habit_id: 9, day: '2026-09-23', amount: 1 }],
  ]));
});

it('a future day queues nothing', async () => {
  render(<Harness />);
  await screen.findByText('Stretch');

  fireEvent.click(screen.getByTestId('habit-day-9-2026-09-24'));
  fireEvent.click(screen.getByTestId('habit-day-9-2026-09-23'));

  // Today's tap is the control: once it lands, anything the future tap queued would have too.
  await waitFor(async () => expect(await queued()).toEqual([['habit.checkin', { habit_id: 9, day: '2026-09-23', amount: 1 }]]));
});

it.each(['2026-09-24', '2026-09-22'])("with the device clock on %s, today is still the reader's", async (clock) => {
  deviceToday = clock;
  render(<Harness />);
  await screen.findByText('Stretch');

  // The row menu's unskip and the stepper go through onToggleToday; the day
  // cell marked today is the reader's, whatever the device says.
  expect(screen.getByTestId('habit-day-9-2026-09-23')).toBeTruthy();
  fireEvent.click(screen.getByTestId('habit-day-9-2026-09-23'));

  await waitFor(async () => expect(await queued()).toEqual([['habit.checkin', { habit_id: 9, day: '2026-09-23', amount: 1 }]]));
});

const last = async () => (await entries(db)).at(-1);
const menu = (id: number, item: string) => {
  fireEvent.click(screen.getByTestId(`habit-menu-${id}-trigger`));
  fireEvent.click(screen.getByTestId(`habit-menu-${item}-${id}`));
};

it('New opens the web\'s sheet and queues habit.create from today, drawn at once', async () => {
  render(<Harness />);
  await screen.findByText('Stretch');

  fireEvent.click(screen.getByTestId('habits-new'));
  fireEvent.click(screen.getByTestId('form-sheet-apply'));
  // The web's own check: no title, ✓ dimmed, nothing queued, the sheet stays.
  expect(screen.getByTestId('habits-sheet')).toBeTruthy();
  // The phone's form is flat in its own sheet: never the web's card, nor its head.
  expect(screen.queryByTestId('habits-sheet-content')).toBeNull();
  expect(screen.getByTestId('habits-form')).toBeTruthy();

  fireEvent.change(screen.getByTestId('habits-field-title'), { target: { value: 'Walk' } });
  fireEvent.click(screen.getByTestId('form-sheet-apply'));

  await waitFor(async () => expect(await last()).toMatchObject({ type: 'habit.create', args: { title: 'Walk', starts_on: '2026-09-23', frequency: 'daily' } }));
  expect(typeof (await last())!.args.client_token).toBe('string');
  expect(await screen.findByText('Walk')).toBeTruthy();
});

it('Edit sends only what changed, never quotes', async () => {
  render(<Harness />);
  await screen.findByText('Stretch');

  menu(9, 'edit');
  // Quotes stay on the web: the feed carries none, so the phone offers no editor for them.
  expect(screen.queryByTestId('habits-quotes-editor')).toBeNull();
  fireEvent.change(screen.getByTestId('habits-field-title'), { target: { value: 'Stretch well' } });
  fireEvent.click(screen.getByTestId('form-sheet-apply'));

  await waitFor(async () => expect(await last()).toMatchObject({ type: 'habit.update', args: { habit_id: 9, title: 'Stretch well' } }));
  expect(Object.keys((await last())!.args).sort()).toEqual(['habit_id', 'title']);
});

it('✕ on a changed form asks first, and Discard closes it with nothing queued', async () => {
  render(<Harness />);
  await screen.findByText('Stretch');

  menu(9, 'edit');
  fireEvent.change(screen.getByTestId('habits-field-title'), { target: { value: 'Never saved' } });
  fireEvent.click(screen.getByTestId('form-sheet-cancel'));

  expect(alert).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('habits-sheet')).toBeTruthy();
  const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
  React.act(() => buttons.find((one) => one.text === 'Discard')!.onPress!());

  await waitFor(() => expect(screen.queryByTestId('habits-sheet')).toBeNull());
  expect(await entries(db)).toEqual([]);
});

it('✕ on an untouched form closes without asking', async () => {
  render(<Harness />);
  await screen.findByText('Stretch');

  menu(9, 'edit');
  fireEvent.click(screen.getByTestId('form-sheet-cancel'));

  await waitFor(() => expect(screen.queryByTestId('habits-sheet')).toBeNull());
  expect(alert).not.toHaveBeenCalled();
});

it('an open refused while the last sheet animates out leaves New working', async () => {
  render(<Harness />);
  await screen.findByText('Stretch');

  sheetHost.refuse = true;
  fireEvent.click(screen.getByTestId('habits-new'));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.queryByTestId('habits-sheet')).toBeNull();

  sheetHost.refuse = false;
  fireEvent.click(screen.getByTestId('habits-new'));
  expect(await screen.findByTestId('habits-sheet')).toBeTruthy();
});

it('a create that fails says so and keeps the draft open', async () => {
  render(<Harness />);
  await screen.findByText('Stretch');

  failCreate = true;
  fireEvent.click(screen.getByTestId('habits-new'));
  fireEvent.change(screen.getByTestId('habits-field-title'), { target: { value: 'Walk' } });
  fireEvent.click(screen.getByTestId('form-sheet-apply'));

  await waitFor(() => expect(alert).toHaveBeenCalledWith('Could not save that habit.', 'No workspace'));
  expect(screen.getByTestId('habits-sheet')).toBeTruthy();
  expect((screen.getByTestId('habits-field-title') as HTMLInputElement).value).toBe('Walk');
  expect(await entries(db)).toEqual([]);
});

it('archive from the sheet, then restore from Archived', async () => {
  render(<Harness />);
  await screen.findByText('Stretch');

  menu(9, 'edit');
  fireEvent.click(screen.getByTestId('habits-archive'));
  await waitFor(async () => expect(await last()).toMatchObject({ type: 'habit.archive', args: { habit_id: 9 } }));
  // Archive shuts the sheet from the opener's side.
  await waitFor(() => expect(screen.queryByTestId('habits-sheet')).toBeNull());

  fireEvent.click(await screen.findByTestId('habits-archived-toggle'));
  fireEvent.click(await screen.findByTestId('habit-restore-9'));
  await waitFor(async () => expect(await last()).toMatchObject({ type: 'habit.restore', args: { habit_id: 9 } }));
});

it('skip, pause, note and reorder each queue their verb for the reader\'s today', async () => {
  render(<Harness />);
  await screen.findByText('Stretch');

  menu(9, 'skip');
  await waitFor(async () => expect(await last()).toMatchObject({ type: 'habit.skip', args: { habit_id: 9, day: '2026-09-23' } }));

  menu(10, 'pause');
  fireEvent.change(screen.getByTestId('habits-field-pause-10'), { target: { value: '2026-10-01' } });
  fireEvent.click(screen.getByTestId('habit-pause-10'));
  await waitFor(async () => expect(await last()).toMatchObject({ type: 'habit.pause', args: { habit_id: 10, paused_until: '2026-10-01' } }));

  fireEvent.click(screen.getByTestId('habit-menu-9-trigger'));
  fireEvent.click(screen.getByTestId('habit-reorder-down-9'));
  await waitFor(async () => expect(await last()).toMatchObject({ type: 'habit.reorder', args: { habit_ids: [10, 9] } }));

  // Skipped today, so the view offers a note (it refuses one on an untouched day).
  menu(9, 'note');
  fireEvent.change(screen.getByTestId('habits-field-note-9'), { target: { value: 'Easy' } });
  fireEvent.click(screen.getByTestId('habit-note-modal-save'));
  await waitFor(async () => expect(await last()).toMatchObject({ type: 'habit.note', args: { habit_id: 9, day: '2026-09-23', note: 'Easy' } }));
});

it('an edit sends a changed field with its partners, and never quotes', () => {
  const was = { ...emptyHabitDraft(), title: 'Stretch' };

  expect(changedFields(was, { ...was, color: '#10b981' })).toEqual({ color: '#10b981' });
  expect(changedFields(was, { ...was, frequency: 'weekly', durationPreset: '30', quotes: [{ source: 'custom', body: 'Go', enabled: true }] })).toEqual({
    frequency: 'weekly', schedule: { times_per_week: 3 }, duration_kind: 'days', duration_days: 30, ends_on: null,
  });
});

it("today's note round-trips: saved, drawn at once, and a second save edits it", async () => {
  render(<Harness />);
  await screen.findByText('Stretch');

  // A note needs the day's check-in first.
  fireEvent.click(screen.getByTestId('habit-day-9-2026-09-23'));
  await waitFor(() => expect(screen.getByTestId('habit-day-9-2026-09-23').getAttribute('aria-label')).toBe('Undo check-in'));
  menu(9, 'note');
  fireEvent.change(screen.getByTestId('habits-field-note-9'), { target: { value: 'Easy' } });
  fireEvent.click(screen.getByTestId('habit-note-modal-save'));
  await waitFor(async () => expect(await last()).toMatchObject({ type: 'habit.note', args: { habit_id: 9, day: '2026-09-23', note: 'Easy' } }));

  // Reopened, from the store: the editor holds what was written.
  cleanup();
  render(<Harness />);
  await screen.findByText('Stretch');
  menu(9, 'note');
  expect((screen.getByTestId('habits-field-note-9') as HTMLTextAreaElement).value).toBe('Easy');

  fireEvent.change(screen.getByTestId('habits-field-note-9'), { target: { value: 'Easy, then hard' } });
  fireEvent.click(screen.getByTestId('habit-note-modal-save'));
  await waitFor(async () => expect(await last()).toMatchObject({ type: 'habit.note', args: { note: 'Easy, then hard' } }));
});

it('draws the online ledger and diary, and says so offline instead of an empty ledger', async () => {
  render(<Harness />);
  await screen.findByText('Stretch');
  expect(screen.queryByTestId('habits-ledger')).toBeNull();
  expect(screen.getByText(/connection/i)).toBeTruthy();
  cleanup();

  const day = { day: '2026-09-22', dayLabel: 'Tuesday 22 September 2026', note: 'Loose hips', kept: true, skipped: false, amount: 1 };
  transport = replaying([{ ...recorded.habitsDiary, body: { diary: { 9: [day] }, before: null } }, recorded.habitsLedger]).transport;
  render(<Harness />);

  await waitFor(() => expect(screen.getByTestId('habits-ledger')).toBeTruthy());
  expect(screen.getByText('€10')).toBeTruthy();
  expect(screen.queryByText(/connection/i)).toBeNull();
  expect(screen.getByTestId('habit-diary-entry-9-2026-09-22')).toBeTruthy();
  expect(screen.getByText('Loose hips')).toBeTruthy();
});

it("the diary's today keeps the server's note unless one is held here for today", async () => {
  const today = { day: '2026-09-23', dayLabel: 'Wednesday 23 September 2026', note: 'From the web', kept: true, skipped: false, amount: 1 };
  const answer = () => ({ ...recorded.habitsDiary, body: { diary: { 9: [today], 10: [today] }, before: null } });

  // Held for another day only: nothing overrides.
  await applyPull(db, 1, {
    cursor: 'c', reset: false, personalSpaceId: null, spaces: [], sections: [], tasks: [], links: [], labels: [],
    tombstones: { space: [], section: [], task: [] }, habitNotes: { day: '2026-09-22', notes: { 9: 'Stale' } },
  } as Applicable);
  transport = replaying([answer(), recorded.habitsLedger]).transport;
  render(<Harness />);
  await waitFor(() => expect(screen.getAllByText('From the web')).toHaveLength(2));
  cleanup();

  // Held for today on habit 9: 9 shows it, 10 keeps the server's.
  await applyPull(db, 1, {
    cursor: 'c', reset: false, personalSpaceId: null, spaces: [], sections: [], tasks: [], links: [], labels: [],
    tombstones: { space: [], section: [], task: [] }, habitNotes: { day: '2026-09-23', notes: { 9: 'Newer, here' } },
  } as Applicable);
  transport = replaying([answer(), recorded.habitsLedger]).transport;
  render(<Harness />);
  await waitFor(() => expect(screen.getAllByText('From the web')).toHaveLength(1));
  expect(screen.getByText('Newer, here')).toBeTruthy();
});


it('New is a native header "+", named for a screen reader', async () => {
  render(<Harness />);
  await screen.findByText('Stretch');

  const plus = screen.getByTestId('habits-new');
  expect(plus.getAttribute('aria-label')).toBe('New habit');
  expect(plus.closest('header')).not.toBeNull();
});

it('on Android the form\'s head starts below the status bar; iOS\'s sheet is left alone', async () => {
  render(<Harness />);
  await screen.findByText('Stretch');

  fireEvent.click(screen.getByTestId('habits-new'));
  expect(getComputedStyle(await screen.findByTestId('habits-sheet')).paddingTop).toBe('8px');
  fireEvent.click(screen.getByTestId('form-sheet-cancel'));
  await waitFor(() => expect(screen.queryByTestId('habits-sheet')).toBeNull());

  platform.OS = 'android';
  fireEvent.click(screen.getByTestId('habits-new'));
  // The inset (40) plus the sheet's own top space (8 here).
  await waitFor(async () => expect(getComputedStyle(await screen.findByTestId('habits-sheet')).paddingTop).toBe('48px'));
});
