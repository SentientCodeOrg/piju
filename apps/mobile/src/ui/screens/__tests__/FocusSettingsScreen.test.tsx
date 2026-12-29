// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { freshDb } from '@piju/core/store/node';
import { rememberWorkspaces, storedFocusPrefs } from '@piju/core/store/store';
import { focusLabels } from '@piju/ui/focus-labels';
import type { Db } from '@piju/core/store/db';

const TENANT = 1;

let db: Db;
let revision = 0;
let bump: (() => void) | null = null;

const touch = () => {
  revision += 1;
  bump?.();
};

const os = vi.hoisted(() => ({ name: 'ios' }));
vi.mock('react-native', async () => ({ ...(await import('@piju/ui')), Platform: { get OS() { return os.name; } } }));
const { setOptions } = vi.hoisted(() => ({ setOptions: vi.fn() }));
vi.mock('@react-navigation/native', () => ({ useNavigation: () => ({ setOptions }) }));
vi.mock('phosphor-react-native', () => ({ ArrowsClockwise: () => null }));
vi.mock('../../theme', () => ({
  colour: new Proxy({}, { get: () => '#000' }),
  space: new Proxy({}, { get: () => 8 }),
  text: new Proxy({}, { get: () => ({}) }),
  themed: (factory: () => unknown) => factory(),
}));
vi.mock('../../icons', () => ({ Glyph: () => null, ICON: { rail: 24, inline: 16 } }));
vi.mock('../../surface', () => ({ RAIL_CLEARANCE: 80 }));
vi.mock('../../SharedTokens', () => ({ SharedTokens: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../../parts', () => ({
  AppBar: ({ title }: { title: string }) => <h1>{title}</h1>,
  Muted: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
}));

vi.mock('../../state', () => ({
  useApp: () => ({ db, locale: 'en', revision, touch }),
  useView: (read: (app: { db: Db }) => Promise<unknown>, deps: unknown[] = []) => {
    const [value, setValue] = React.useState<unknown>(null);

    React.useEffect(() => {
      let alive = true;

      void read({ db }).then((answer) => { if (alive) setValue(answer); });

      return () => { alive = false; };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [revision, ...deps]);

    return value;
  },
}));

import { FocusSettingsScreen } from '../FocusSettingsScreen';

function Harness(): React.ReactElement {
  const [, force] = React.useState(0);

  bump = () => force((n) => n + 1);

  return <FocusSettingsScreen />;
}

afterEach(() => { cleanup(); os.name = 'ios'; });

const boot = async (): Promise<void> => {
  db = await freshDb();
  revision = 0;
  bump = null;
  await rememberWorkspaces(db, [{ id: TENANT, name: 'Workspace', is_default: true }]);
};

it('defaults to 25/5/off when nothing has been chosen', async () => {
  await boot();

  render(<Harness />);

  const focusField = await screen.findByTestId('tasks-focus-minutes');

  expect((focusField as HTMLInputElement).value ?? focusField.getAttribute('value')).toBe('25');
});

it('refuses an out-of-range run length, with the server’s own clamps in the message, and saves nothing', async () => {
  await boot();

  render(<Harness />);
  await screen.findByTestId('tasks-focus-minutes');

  fireEvent.change(screen.getByTestId('tasks-focus-minutes'), { target: { value: '999' } });
  await act(async () => { (setOptions.mock.calls.at(-1)![0] as any).unstable_headerRightItems()[0].onPress(); await Promise.resolve(); });

  expect(screen.getByText(focusLabels('en').focusMinutesInvalid.replaceAll(':min', '5').replaceAll(':max', '90'))).toBeTruthy();
  expect(await storedFocusPrefs(db)).toBeNull();
});

it('saves from the header, with no button of its own at the foot', async () => {
  await boot();

  render(<Harness />);
  await screen.findByTestId('tasks-focus-minutes');

  expect(screen.queryByTestId('tasks-focus-save')).toBeNull();

  const item = () => (setOptions.mock.calls.at(-1)![0] as any).unstable_headerRightItems()[0];

  // Pressable untouched: saving the defaults as they stand makes them the reader's own.
  expect(item().disabled).toBe(false);

  fireEvent.change(screen.getByTestId('tasks-focus-minutes'), { target: { value: '30' } });
  expect(item()).toMatchObject({ label: focusLabels('en').focusSettingsSave, variant: 'done', disabled: false });

  await act(async () => { item().onPress(); await Promise.resolve(); });

  await waitFor(async () => expect((await storedFocusPrefs(db))?.focusMinutes).toBe(30));
});

it('saves valid values, and reset goes back to the defaults', async () => {
  await boot();

  render(<Harness />);
  await screen.findByTestId('tasks-focus-minutes');

  fireEvent.change(screen.getByTestId('tasks-focus-minutes'), { target: { value: '45' } });
  fireEvent.change(screen.getByTestId('tasks-focus-break'), { target: { value: '10' } });
  await act(async () => { (setOptions.mock.calls.at(-1)![0] as any).unstable_headerRightItems()[0].onPress(); await Promise.resolve(); });

  await waitFor(async () => {
    const prefs = await storedFocusPrefs(db);

    expect(prefs?.focusMinutes).toBe(45);
    expect(prefs?.breakMinutes).toBe(10);
    expect(prefs?.chosen).toBe(true);
  });

  await act(async () => { fireEvent.click(screen.getByTestId('tasks-focus-reset')); await Promise.resolve(); });

  await waitFor(async () => {
    const prefs = await storedFocusPrefs(db);

    expect(prefs?.chosen).toBe(false);
    expect(prefs?.logTime).toBe(false);
  });
});

it('fills the hints with the clamps, and joins the log warning to its hint', async () => {
  await boot();

  render(<Harness />);
  await screen.findByTestId('tasks-focus-minutes');

  const words = focusLabels('en');
  const page = document.body.textContent ?? '';

  expect(page).toContain(words.focusMinutesHint.replaceAll(':min', '5').replaceAll(':max', '90'));
  expect(page).toContain(words.focusBreakHint.replaceAll(':max', '60'));
  expect(page).toContain(`${words.focusLogHint} ${words.focusLogWarning}`);
  expect(page).not.toMatch(/:min|:max/);
});

it.each(['', '  ', '12.5', '1e1'])('refuses %j rather than coercing it, as the server’s integer rule does', async (raw) => {
  await boot();

  render(<Harness />);
  await screen.findByTestId('tasks-focus-minutes');

  fireEvent.change(screen.getByTestId('tasks-focus-minutes'), { target: { value: raw } });
  await act(async () => { (setOptions.mock.calls.at(-1)![0] as any).unstable_headerRightItems()[0].onPress(); await Promise.resolve(); });

  expect(screen.getByText(focusLabels('en').focusMinutesInvalid.replaceAll(':min', '5').replaceAll(':max', '90'))).toBeTruthy();
  expect(await storedFocusPrefs(db)).toBeNull();
});

it('saves the untouched defaults as the reader\'s choice', async () => {
  await boot();

  render(<Harness />);
  await screen.findByTestId('tasks-focus-minutes');
  await act(async () => { (setOptions.mock.calls.at(-1)![0] as any).unstable_headerRightItems()[0].onPress(); await Promise.resolve(); });

  await waitFor(async () => expect((await storedFocusPrefs(db))?.chosen).toBe(true));
});

it('on Android saves from the header Pressable', async () => {
  os.name = 'android';
  await boot();

  render(<Harness />);
  await screen.findByTestId('tasks-focus-minutes');

  const options = setOptions.mock.calls.at(-1)![0] as any;

  expect(options.unstable_headerRightItems).toBeUndefined();
  fireEvent.change(screen.getByTestId('tasks-focus-minutes'), { target: { value: '35' } });
  await act(async () => { (setOptions.mock.calls.at(-1)![0] as any).headerRight().props.onPress(); await Promise.resolve(); });

  await waitFor(async () => expect((await storedFocusPrefs(db))?.focusMinutes).toBe(35));
});
