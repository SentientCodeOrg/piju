// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const platform = vi.hoisted(() => ({ OS: 'android', Version: '26' as string }));

vi.mock('react-native', async () => ({
  ...await import('@piju/ui'), Platform: platform, useWindowDimensions: () => ({ width: 400, height: 800 }),
  Modal: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  // `sheets/ContextMenu.tsx` reads Reduce Motion now; this menu's own tests
  // are not about that, so it always answers off.
  AccessibilityInfo: { isReduceMotionEnabled: () => Promise.resolve(false), addEventListener: () => ({ remove: () => {} }) },
}));
vi.mock('../parts', () => ({ Chip: () => null }));
vi.mock('../surface', () => ({ Chrome: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock('../icons', () => ({ Glyph: ({ name, weight }: { name: string; weight?: string }) => <i data-glyph={name} data-weight={weight} />, ICON: { inline: 14, rail: 26 } }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('../theme', () => ({
  activeScheme: () => 'light', colour: { inkSoft: '#555' }, radius: {}, shadow: {}, space: {}, text: {},
  themed: (factory: () => unknown) => factory(),
}));
// The native menu as plain DOM: a Menu is its label, then its rows.
vi.mock('@expo/ui/swift-ui', () => ({
  Host: ({ children }: { children: React.ReactNode }) => <div data-testid="swift-host">{children}</div>,
  Menu: ({ label, children, modifiers }: { label: React.ReactNode; children: React.ReactNode; modifiers?: Array<{ m: string; v?: unknown }> }) => (
    <div data-testid="swift-menu" data-mods={JSON.stringify(modifiers)}>{label}{children}</div>
  ),
  Section: ({ title, children }: { title?: string; children: React.ReactNode }) => <section data-title={title}>{children}</section>,
  Button: ({ label, systemImage, role, onPress, children }: { label?: string; systemImage?: string; role?: string; onPress?: () => void; children?: React.ReactNode }) => (
    <button data-symbol={systemImage} data-role={role} onClick={onPress}>{label}{children}</button>
  ),
  Toggle: ({ label, isOn, onIsOnChange }: { label?: string; isOn?: boolean; onIsOnChange?: (on: boolean) => void }) => (
    <button data-on={String(isOn)} onClick={() => onIsOnChange?.(!isOn)}>{label}</button>
  ),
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

// The native row's long-press menu, kept: what it was handed, and its action callback.
const hold = vi.hoisted(() => ({ props: null as null | { groups: Array<{ items: Array<{ key: string; items?: Array<{ key: string; on?: boolean }> }> }>; onAction: (event: { nativeEvent: { key: string } }) => void } }));
vi.mock('../../../modules/drag-menu', () => ({ DragMenuRow: (props: NonNullable<typeof hold.props> & { children: React.ReactNode }) => { hold.props = props; return <>{props.children}</>; } }));

import { HoldMenu, MoreMenu, displayHeaderItem, headerMenu } from '../MoreMenu';
import type { MenuGroup } from '../sheets/ContextMenu';

afterEach(() => { cleanup(); platform.OS = 'android'; platform.Version = '26'; });

const build = (share = vi.fn(), sort = vi.fn()): MenuGroup[] => [
  { key: 'acts', items: [
    { key: 'share', label: 'Share', glyph: 'share', onPress: share },
    { key: 'bin', label: 'Delete', glyph: 'bin', danger: true, onPress: vi.fn() },
    { key: 'dup', label: 'Duplicate', glyph: 'add', detail: 'Offline', disabled: true, onPress: vi.fn() },
  ] },
  { key: 'sort', title: 'Sort', items: [
    { key: 'title', label: 'Title', on: true, onPress: sort },
    { key: 'due', label: 'Due', on: false, onPress: sort },
  ] },
];

it('Android: filled draws the dots in the filled weight, as the header icons do', () => {
  const { rerender } = render(<MoreMenu groups={[]} accessibilityLabel="More" testID="more" />);

  expect(screen.getByTestId('more').querySelector('[data-glyph="more"]')?.getAttribute('data-weight')).toBe('regular');
  rerender(<MoreMenu groups={[]} accessibilityLabel="More" testID="more" filled />);
  expect(screen.getByTestId('more').querySelector('[data-glyph="more"]')?.getAttribute('data-weight')).toBe('fill');
});

it('Android: bare dots with no circle open the JS menu, and a row fires its action', async () => {
  const share = vi.fn();
  render(<MoreMenu groups={build(share)} accessibilityLabel="More actions" testID="more" />);

  const dots = screen.getByTestId('more');
  expect(dots.getAttribute('aria-label')).toBe('More actions');
  expect(dots.querySelector('[data-glyph="more"]')).toBeTruthy();
  const style = getComputedStyle(dots);
  expect(style.borderWidth === '' || style.borderWidth === '0px').toBe(true);
  expect(style.borderRadius === '' || style.borderRadius === '0px').toBe(true);
  expect(style.backgroundColor === '' || style.backgroundColor === 'rgba(0, 0, 0, 0)').toBe(true);
  expect(screen.queryByTestId('context-menu')).toBeNull();

  fireEvent.click(dots);
  await waitFor(() => expect(screen.getByTestId('context-menu')).toBeTruthy());
  fireEvent.click(screen.getByTestId('context-menu-share'));
  expect(share).toHaveBeenCalledOnce();
  expect(screen.queryByTestId('context-menu')).toBeNull();
});

it('iOS: a plain native Menu under a bare ellipsis, rows mapped to SF Symbols, roles and checkmarks', () => {
  platform.OS = 'ios';
  const share = vi.fn();
  const sort = vi.fn();
  render(<MoreMenu groups={build(share, sort)} accessibilityLabel="More actions" />);

  expect(screen.queryByTestId('context-menu')).toBeNull();
  const menu = screen.getByTestId('swift-menu');
  const mods = JSON.parse(menu.getAttribute('data-mods')!) as Array<{ m: string; v?: unknown }>;
  expect(mods).toEqual(expect.arrayContaining([
    { m: 'a11y', v: 'More actions' }, { m: 'menuStyle', v: 'button' }, { m: 'buttonStyle', v: 'plain' }, { m: 'menuIndicator', v: 'hidden' },
  ]));
  // The label is the bare glyph — never `ellipsis.circle`.
  expect(menu.firstElementChild!.getAttribute('data-symbol')).toBe('ellipsis');

  expect(screen.getByText('Share').getAttribute('data-symbol')).toBe('square.and.arrow.up');
  expect(screen.getByText('Delete').getAttribute('data-role')).toBe('destructive');
  expect(screen.getByText('Offline')).toBeTruthy();
  expect(menu.querySelector('section[data-title="Sort"]')).toBeTruthy();
  expect(screen.getByText('Title').getAttribute('data-on')).toBe('true');
  expect(screen.getByText('Due').getAttribute('data-on')).toBe('false');

  fireEvent.click(screen.getByText('Share'));
  fireEvent.click(screen.getByText('Due'));
  expect(share).toHaveBeenCalledOnce();
  expect(sort).toHaveBeenCalledOnce();
});

it('headerMenu: the same groups as a bar-button menu, in the system glass circle (its rim)', () => {
  const item = headerMenu(build(), 'View options');
  expect(item.icon).toEqual({ type: 'sfSymbol', name: 'ellipsis' });
  expect(item.hidesSharedBackground).toBeUndefined();
  const [acts, sort] = item.menu.items as Array<{ label: string; items: Array<Record<string, unknown>> }>;
  expect(acts.items[1]).toMatchObject({ label: 'Delete', destructive: true, icon: { name: 'trash' } });
  expect(acts.items[2]).toMatchObject({ description: 'Offline', disabled: true });
  expect(sort.label).toBe('Sort');
  expect(sort.items.map((one) => one.state)).toEqual(['on', 'off']);
});

it('headerMenu: an item with a submenu becomes a native submenu of actions', () => {
  const del = vi.fn();
  const item = headerMenu([{ key: 'g', items: [{ key: 'manage', label: 'Manage “Ale”', onPress: () => {}, submenu: [
    { key: 'delete', label: 'Delete', danger: true, onPress: del },
  ] }] }], 'Views');
  const [group] = item.menu.items as Array<{ items: Array<any> }>;

  expect(group.items[0]).toMatchObject({ type: 'submenu', label: 'Manage “Ale”' });
  expect(group.items[0].items[0]).toMatchObject({ type: 'action', label: 'Delete', destructive: true, onPress: del });
});

it('a disabled submenu row is a plain disabled row with its detail — on iOS the native menu and in the bar button menu', () => {
  platform.OS = 'ios';
  const groups: MenuGroup[] = [{ key: 'g', items: [
    { key: 'share', label: 'Share', detail: 'Needs a connection', disabled: true, onPress: () => {}, submenu: [{ key: 'a', label: 'Inner', onPress: () => {} }] },
    { key: 'live', label: 'Live', onPress: () => {}, submenu: [{ key: 'b', label: 'Inner live', onPress: () => {} }] },
  ] }];
  render(<MoreMenu groups={groups} accessibilityLabel="More" />);

  expect(screen.queryByText('Inner')).toBeNull();
  expect(screen.getByText('Needs a connection')).toBeTruthy();
  expect(screen.getByText('Inner live')).toBeTruthy();

  const [group] = headerMenu(groups, 'More').menu.items as Array<{ items: Array<any> }>;
  expect(group.items[0]).toMatchObject({ type: 'action', label: 'Share', description: 'Needs a connection', disabled: true });
  expect(group.items[1]).toMatchObject({ type: 'submenu', label: 'Live' });
});

it('displayHeaderItem: a button; the count is a badge on iOS 26+, a filled glyph and the label below it', () => {
  const onPress = vi.fn();

  platform.OS = 'ios';
  expect(displayHeaderItem('en', 2, onPress)).toMatchObject({
    type: 'button', badge: { value: 2 }, icon: { name: 'line.3.horizontal.decrease.circle' }, accessibilityLabel: 'Display, 2 on',
  });
  expect(displayHeaderItem('en', 0, onPress).badge).toBeUndefined();

  platform.Version = '18';
  const below = displayHeaderItem('en', 2, onPress);

  expect(below.badge).toBeUndefined();
  expect(below.icon).toEqual({ type: 'sfSymbol', name: 'line.3.horizontal.decrease.circle.fill' });
  expect(below.accessibilityLabel).toBe('Display, 2 on');
  below.onPress();
  expect(onPress).toHaveBeenCalledOnce();
});

// A row with a submenu reaches the native long-press menu as nested `items`; a pick reports `<group>/<item>/<child>`.
it('HoldMenu hands a submenu to the native menu, and a nested pick runs the child row', () => {
  const high = vi.fn();
  render(<HoldMenu groups={[{ key: 'acts', items: [{ key: 'priority', label: 'Priority', glyph: 'priority', onPress: vi.fn(), submenu: [
    { key: 'medium', label: 'Medium', on: true, onPress: vi.fn() },
    { key: 'high', label: 'High', on: false, onPress: high },
  ] }] }]}><span>row</span></HoldMenu>);

  expect(hold.props!.groups[0].items[0].items!.map((one) => [one.key, one.on])).toEqual([['medium', true], ['high', false]]);
  hold.props!.onAction({ nativeEvent: { key: 'acts/priority/high' } });
  expect(high).toHaveBeenCalledTimes(1);
});
