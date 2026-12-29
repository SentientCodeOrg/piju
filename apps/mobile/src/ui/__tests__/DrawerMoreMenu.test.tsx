// @vitest-environment jsdom
/**
 * The drawer's ⋯ as `MoreMenu`, fed by `useTaskActionGroups`'s own `groups`
 * with `externalMenu: true` — the exact wiring `DrawerSheet.tsx` uses. Proven
 * here at the hook+`MoreMenu` level directly rather than through the whole
 * `DrawerSheet` component (which `DrawerSheet.test.tsx` fully mocks this hook
 * away in, for its own, much larger surface): Android's real click-through
 * and a follow-up picker's anchor, and iOS's real `@expo/ui` item tree.
 */
import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const platform = vi.hoisted(() => ({ OS: 'android', select: (options: Record<string, unknown>) => options.android ?? options.default }));
const held = vi.hoisted(() => ({ edit: vi.fn(async () => {}), touch: vi.fn(), done: vi.fn(), openFocus: vi.fn() }));

vi.mock('react-native', async () => ({
  ...(await import('react-native-web' as string)), ...(await import('@piju/ui')), Platform: platform,
  Alert: { alert: vi.fn() }, Share: { share: vi.fn() },
}));
vi.mock('../icons', () => ({ Glyph: () => null, ICON: {} }));
vi.mock('@expo/ui/community/datetime-picker', () => ({ DateTimePicker: () => null }));
// Same clickable stand-in `TaskActions.test.tsx` uses — real enough to prove
// a row's press runs its handler and that the anchor `MoreMenu` measured
// (never a press point) reaches the follow-up picker too.
vi.mock('../sheets/ContextMenu', () => ({
  CORNER: { x: 0, y: 0 },
  ContextMenu: ({ groups, at, onClose }: {
    groups: Array<{ items: Array<{ key: string; label: string; onPress: () => void }> }>;
    at: { x: number; y: number };
    onClose: () => void;
  }) => (
    <div data-testid="context-menu" data-at={`${at.x},${at.y}`}>
      {groups.flatMap((group) => group.items).map((one) => (
        <button key={one.key} data-key={one.key} onClick={() => { onClose(); one.onPress(); }}>{one.label}</button>
      ))}
    </div>
  ),
  ChoiceMenu: ({ choices, at, onChoose, onClose }: {
    choices: Array<{ value: string | number; label: string }>;
    at: { x: number; y: number };
    onChoose: (value: string | number) => void;
    onClose: () => void;
  }) => (
    <div data-testid="choice-menu" data-at={`${at.x},${at.y}`}>
      {choices.map((one) => <button key={one.value} onClick={() => { onClose(); onChoose(one.value); }}>{one.label}</button>)}
    </div>
  ),
}));
// `useNotice` (the merge row's confirm/undo line, TaskActions.tsx's own
// import) was missing from this stand-in — pre-existing since the merge
// sheet landed, unrelated to the drawer's own layout round.
vi.mock('../parts', () => ({ useDone: () => held.done, useOpenFocus: () => held.openFocus, useNotice: () => vi.fn(), Chip: () => null }));
vi.mock('../surface', () => ({ Chrome: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../platform', () => ({ deviceRandomBytes: vi.fn() }));
// `WhenSheet`'s local-reminder note names `expo-notifications`; reminder-notify.test.ts covers it.
vi.mock('../reminder-notify', () => ({ reminderEnvironment: async () => ({ note: null, zone: null, allDayHour: null }), openReminderSettings: vi.fn() }));
vi.mock('../theme', () => ({
  colour: new Proxy({}, { get: (_t, key) => `colour.${String(key)}` }), radius: {}, space: {}, text: {}, shadow: {},
  themed: (factory: () => unknown) => factory(), activeScheme: () => 'light',
}));
const db = { get: vi.fn(async () => null) };
vi.mock('../state', () => ({
  useApp: () => ({
    db, today: '2026-09-22', locale: 'en', touch: held.touch, offline: false, manyWorkspaces: false,
    transport: vi.fn(), syncNow: vi.fn(async () => {}), syncAfter: vi.fn(async () => {}),
    pairing: { baseUrl: 'https://piju.test' }, serverUrl: 'https://x.test',
  }),
  useView: () => [],
}));
vi.mock('@piju/core/store/store', () => ({ sections: vi.fn(), storedPeople: vi.fn(), spaces: vi.fn() }));
vi.mock('@piju/core/view/drawer', () => ({ deletePreview: vi.fn(), linkTargets: vi.fn() }));
vi.mock('@piju/core/store/apply', () => ({ forgetDepartedTask: vi.fn() }));
vi.mock('@piju/core/view/notes', () => ({ boardNotes: vi.fn(async () => ({ groups: [] })) }));
vi.mock('@piju/core/wire/batch', () => ({ mintIdempotencyKey: () => 'key-1' }));
vi.mock('@piju/core/actions/write', () => ({
  assignTask: vi.fn(), completeTask: vi.fn(), reopenTask: vi.fn(async () => {}), scheduleTask: vi.fn(), moveTask: vi.fn(),
  editTask: held.edit, deleteTask: vi.fn(), convertType: vi.fn(), linkSpace: vi.fn(), unlinkSpace: vi.fn(), setHomeSpace: vi.fn(),
}));
// The native menu as plain DOM — `MoreMenu.test.tsx`'s own stand-in.
vi.mock('@expo/ui/swift-ui', () => ({
  Host: ({ children, testID }: { children: React.ReactNode; testID?: string }) => <div data-testid={testID ?? 'swift-host'}>{children}</div>,
  Menu: ({ label, children }: { label: React.ReactNode; children: React.ReactNode }) => <div data-testid="swift-menu">{label}{children}</div>,
  Section: ({ children }: { children: React.ReactNode }) => <section>{children}</section>,
  Button: ({ label, systemImage, onPress, children }: { label?: string; systemImage?: string; onPress?: () => void; children?: React.ReactNode }) => (
    <button data-symbol={systemImage} onClick={onPress}>{label}{children}</button>
  ),
  Toggle: ({ label, isOn, onIsOnChange }: { label?: string; isOn?: boolean; onIsOnChange?: (on: boolean) => void }) => <button aria-pressed={isOn} onClick={() => onIsOnChange?.(true)}>{label}</button>,
  Text: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
  Image: ({ systemName }: { systemName?: string }) => <i data-symbol={systemName} />,
}));
vi.mock('@expo/ui/swift-ui/modifiers', () => {
  const mod = (m: string) => (v?: unknown) => ({ m, v });

  return {
    accessibilityLabel: mod('a11y'), buttonStyle: mod('buttonStyle'), disabled: mod('disabled'), frame: mod('frame'),
    menuIndicator: mod('menuIndicator'), menuOrder: mod('menuOrder'), menuStyle: mod('menuStyle'), glassEffect: mod('glassEffect'),
  };
});

import { useTaskActionGroups } from '../TaskActions';
import { MoreMenu } from '../MoreMenu';
import { strings } from '../strings';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import type { Card } from '@piju/core/view/cards';

afterEach(() => { cleanup(); platform.OS = 'android'; });

const card = { id: 12, tenantId: 7, title: 'Launch', priority: 'medium', done: false, when: null } as unknown as Card;

/** The drawer's own wiring, in miniature: the hook, `MoreMenu` off its `groups`, and its own `render()` for follow-ups — anchored at a MEASURED point, never a press. */
function Harness(): React.ReactElement {
  const ref = useRef<{ measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null>(null);
  const [at, setAt] = useState({ x: 0, y: 0 });
  const measure = () => { if (ref.current?.measureInWindow) ref.current.measureInWindow((x, y, w, h) => setAt({ x: x + w, y: y + h })); };
  const moreMenu = useTaskActionGroups({ card, at, externalMenu: true, onClose: () => {} });

  return (
    <>
      <View ref={ref as never} onLayout={measure}>
        <MoreMenu groups={moreMenu.groups} accessibilityLabel="More actions" testID="more" />
      </View>
      {moreMenu.render()}
    </>
  );
}

it('Android: MoreMenu draws the real groups, a row runs its handler, and a follow-up picker opens at the SAME measured anchor', async () => {
  render(<Harness />);

  expect(screen.queryByTestId('context-menu')).toBeNull();
  fireEvent.click(screen.getByTestId('more'));

  const menu = await waitFor(() => screen.getByTestId('context-menu'));
  expect(menu.getAttribute('data-at')).toBe('0,0');

  fireEvent.click(screen.getByText(strings.priority));
  expect(screen.queryByTestId('context-menu')).toBeNull();

  // The follow-up picker (Priority) opens at the SAME anchor MoreMenu itself used.
  const picker = await waitFor(() => screen.getByTestId('choice-menu'));
  expect(picker.getAttribute('data-at')).toBe('0,0');

  fireEvent.click(screen.getByText('High'));
  expect(held.edit).toHaveBeenCalledWith(db, 7, 12, { priority: 'high' });
});

it('iOS: the expo/ui tree carries the expected item labels, off the same groups', () => {
  platform.OS = 'ios';
  render(<Harness />);

  const [menu] = screen.getAllByTestId('swift-menu');
  expect(menu.textContent).toContain(strings.priority);
  expect(menu.textContent).toContain(strings.markDone);
  expect(menu.textContent).toContain(strings.deleteTask);
});

// iOS: Priority is the system's own submenu — no JS picker after the menu closes.
it('iOS: Priority is a native submenu, the current one ticked, and a row writes', () => {
  platform.OS = 'ios';
  render(<Harness />);

  const priority = screen.getAllByTestId('swift-menu').find((one) => one.firstChild?.textContent === strings.priority)!;
  expect(priority.textContent).toContain('High');
  expect(priority.querySelector('[aria-pressed="true"]')!.textContent).toBe('Medium');

  fireEvent.click(within(priority).getByText('High'));
  expect(held.edit).toHaveBeenCalledWith(db, 7, 12, { priority: 'high' });
  expect(screen.queryByTestId('choice-menu')).toBeNull();
});

// iOS: Convert to and Add to space are the drawer ⋯'s own submenus — the kinds ticked, a link's Make home in place.
it('iOS: Convert to and Add to space open as native submenus, and a link is made home from its own submenu', async () => {
  platform.OS = 'ios';
  const { setHomeSpace } = await import('@piju/core/actions/write');
  const drawer = {
    canEdit: true, subtasks: [], links: [
      { spaceId: 1, name: 'Home board', isHome: true, isListed: true },
      { spaceId: 2, name: 'Second board', isHome: false, isListed: true },
    ],
  };
  function Drawer(): React.ReactElement {
    const more = useTaskActionGroups({ card, drawer: drawer as never, externalMenu: true, onClose: () => {} });

    return <MoreMenu groups={more.groups} accessibilityLabel="More actions" testID="more" />;
  }
  render(<Drawer />);

  const menus = screen.getAllByTestId('swift-menu');
  const convert = menus.find((one) => one.firstChild?.textContent === taskDetailLabels('en').convertTo)!;
  expect(convert.querySelector('[aria-pressed="true"]')!.textContent).toBe(taskDetailLabels('en').typeTask);

  const second = menus.find((one) => one.firstChild?.textContent === 'Second board')!;
  fireEvent.click(within(second).getAllByRole('button')[0]);
  await waitFor(() => expect(setHomeSpace).toHaveBeenCalledWith(db, 7, 12, 2));
});
