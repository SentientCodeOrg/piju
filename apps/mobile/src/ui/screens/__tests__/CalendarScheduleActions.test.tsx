// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

// The Agenda list's long press through the REAL `TaskActions` (the other suite stubs it): Mark done writes THAT task.
vi.mock('../../icons', () => ({ Glyph: () => null, ICON: { inline: 16 } }));
vi.mock('@expo/ui/community/datetime-picker', () => ({ DateTimePicker: () => null }));
vi.mock('../../surface', () => ({ RAIL_CLEARANCE: 80, Chrome: ({ children }: any) => children }));
vi.mock('../../theme', () => ({
  colour: {}, radius: {}, space: {}, text: {}, themed: (factory: () => unknown) => factory(),
  muteColour: (hex: string | null) => hex, densityFactor: () => 1, priorityStripe: () => null,
}));
vi.mock('../../SharedTokens', () => ({ SharedTokens: ({ children }: any) => children }));
vi.mock('../../parts', () => ({
  useDone: () => vi.fn(), useOpenFocus: () => vi.fn(), useNotice: () => vi.fn(),
  completedTaskNews: async (_app: any, task: any) => task,
  Button: ({ label, onPress }: any) => <button onClick={onPress}>{label}</button>,
  Chip: ({ label, onPress }: any) => <button onClick={onPress}>{label}</button>,
}));
vi.mock('../../haptics', () => ({ knock: vi.fn() }));
vi.mock('../../reminder-notify', () => ({ reminderEnvironment: async () => ({ note: null, zone: null, allDayHour: null }), openReminderSettings: vi.fn() }));
vi.mock('../../sheets/ContextMenu', () => ({ CORNER: { x: 0, y: 0 }, ContextMenu: () => null, ChoiceMenu: () => null }));
vi.mock('../../platform', () => ({ deviceRandomBytes: vi.fn() }));
vi.mock('../../deviceCalendar', () => ({
  status: async () => ({ status: 'denied', canAskAgain: false }), ask: async () => ({}), openSettings: async () => {},
  calendars: async () => [], events: async () => [], open: async () => {},
}));
vi.mock('../../TaskHold', () => ({ NATIVE_HOLD: false, TaskHold: (props: any) => props.children }));
vi.mock('../../sheets/CaptureSheet', () => ({ openCapture: vi.fn() }));
vi.mock('../../../../modules/drag-menu', () => ({ DragMenuRow: null, DropZone: (props: any) => props.children }));
vi.mock('@piju/ui/components/app/mine/MineCalendarChip', async (original) => {
  const real: any = await original();

  return { ...real, MineCalendarChip: (props: any) => { if (props.testID) held.chips[props.testID] = props; return real.MineCalendarChip(props); } };
});
vi.mock('react-native', async () => { const ui: any = await import('@piju/ui'); return {
  ...(await import('react-native-web' as string)), ...ui,
  useWindowDimensions: () => ({ width: 390, height: 800 }),
  Alert: { alert: vi.fn() }, Share: { share: vi.fn() },
}; });

const held = vi.hoisted(() => ({ app: null as any, chips: {} as Record<string, any> }));

vi.mock('../../state', async () => {
  const ReactModule = await vi.importActual<typeof import('react')>('react');

  return {
    useApp: () => held.app,
    useView: (read: (app: unknown) => Promise<unknown>, deps: readonly unknown[] = []) => {
      const [value, setValue] = ReactModule.useState<unknown>(null);

      ReactModule.useEffect(() => {
        let alive = true;

        void read(held.app).then((answer) => { if (alive) setValue(answer); });

        return () => { alive = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps);

      return value;
    },
  };
});

import { freshDb } from '@piju/core/store/node';
import { CalendarScreen } from '../CalendarScreen';

afterEach(() => { cleanup(); held.chips = {}; });

const ready = async (): Promise<void> => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };

it('long press on a list task, then Mark done, completes THAT task in its own workspace', async () => {
  const db = await freshDb();
  await db.run('insert into workspaces (tenant_id, name, is_default) values (7, ?, 1)', ['Workspace 7']);
  await db.run(`insert into tasks (tenant_id, id, space_id, title, type, priority, due_date) values (7, 50, 1, 'Finish me', 'task', 'medium', '2026-09-22')`);
  held.app = { db, today: '2026-09-20', locale: 'en', clock: { time: () => '09:00' }, first: 1, clockFormat: '24h', touch: vi.fn(), offline: true, transport: null, revision: 0 };

  render(<CalendarScreen onOpen={() => {}} mode="schedule" onMode={() => {}} />);
  await ready();

  act(() => { (Object.values(held.chips) as any[]).find((props) => props.chip.title === 'Finish me').onLongPress(); });
  await ready();
  fireEvent.click(screen.getByText('Mark done'));
  await ready();

  expect(((await db.get('select completed_at from tasks where tenant_id = 7 and id = 50')) as any).completed_at).not.toBeNull();
});
