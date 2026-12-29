/**
 * The REAL "Latest tasks" and "Spaces" widget functions (`HomeWidgets.tsx`)
 * over stub views: each draws only its own kind, rows link by ids, the small
 * family links through `widgetURL` alone, and there is no button anywhere.
 */
import { expect, it, vi } from 'vitest';

import type { LatestRow, SpaceRow, WidgetSnapshot } from '../today';

vi.mock('@expo/ui/swift-ui', () => Object.fromEntries(['Button', 'HStack', 'Image', 'Link', 'Spacer', 'Text', 'VStack'].map((name) => [name, name])));
vi.mock('@expo/ui/swift-ui/modifiers', () => Object.fromEntries([
  'containerBackground', 'font', 'foregroundStyle', 'frame', 'lineLimit', 'truncationMode', 'widgetURL',
].map((name) => [name, (...args: unknown[]) => ({ [name]: args })])));
vi.mock('expo-widgets', () => ({ createWidget: (name: string, layout: unknown) => ({ name, layout }) }));

const { LatestTasksWidget, SpacesWidget } = await import('../HomeWidgets');

type Node = { type: string; props: Record<string, unknown> & { children?: unknown } };
type Layout = (props: WidgetSnapshot, env: object) => Node;

function all(node: unknown, found: Node[] = []): Node[] {
  if (Array.isArray(node)) node.forEach((one) => all(one, found));
  else if (node && typeof node === 'object' && 'props' in node) {
    found.push(node as Node);
    all((node as Node).props.children, found);
  }

  return found;
}

const task = (id: number, over: Partial<LatestRow> = {}): LatestRow => ({ tenantId: 1, id, clientToken: null, title: `Task ${id}`, space: 'Board', done: false, ...over });
const space = (id: number, over: Partial<SpaceRow> = {}): SpaceRow => ({ tenantId: 2, id, name: `Space ${id}`, emoji: null, open: 3, late: 1, soon: 2, ...over });

const snapshot = (latest: LatestRow[], spaces: SpaceRow[]): WidgetSnapshot => ({
  v: 1, owner: 'A', locale: 'en', at: 0, ticked: [],
  kinds: {
    today: { title: 'Today', empty: '', total: 0, more: { one: '', many: '' }, late: '', tick: '', rows: [] },
    latest: { title: 'Latest tasks', subtitle: 'Assigned to you', empty: 'Nothing new', rows: latest },
    spaces: { title: 'Spaces', empty: 'No spaces yet.', open: 'Open', late: 'Late', soon: 'Next 7 days', rows: spaces },
  },
});

const draw = (widget: unknown, props: WidgetSnapshot, family = 'systemLarge'): Node[] =>
  all((widget as { layout: Layout }).layout(props, { widgetFamily: family, colorScheme: 'light' }));
const texts = (nodes: Node[]): unknown[] => nodes.filter((one) => one.type === 'Text').map((one) => one.props.children);
const links = (nodes: Node[]): unknown[] => nodes.filter((one) => one.type === 'Link').map((one) => one.props.destination);
const url = (nodes: Node[]): unknown => (nodes[0].props.modifiers as Record<string, unknown[]>[]).find((one) => 'widgetURL' in one)!.widgetURL[0];

it('registers under the names app.json declares', () => {
  expect([(LatestTasksWidget as unknown as { name: string }).name, (SpacesWidget as unknown as { name: string }).name]).toEqual(['LatestTasks', 'Spaces']);
});

it('Latest tasks: its title and list, a row per task with its board, linked by ids (and a made-here token); no button', () => {
  const nodes = draw(LatestTasksWidget, snapshot([task(-5, { clientToken: 'a b' }), task(7, { space: '' })], [space(1)]));

  expect(texts(nodes)).toEqual(['Latest tasks', 'Assigned to you', 'Task -5', 'Board', 'Task 7']);
  expect(links(nodes)).toEqual(['piju://task?t=1&id=-5&ct=a%20b', 'piju://task?t=1&id=7']);
  expect(url(nodes)).toBe('piju://home');
  expect(nodes.filter((one) => one.type === 'Button')).toEqual([]);
});

it('Latest tasks: rows per family, a done one muted, the empty line only when none, no link in the small family', () => {
  const six = [1, 2, 3, 4, 5, 6].map((id) => task(id, { done: id === 1 }));

  expect(links(draw(LatestTasksWidget, snapshot(six, []), 'systemMedium'))).toHaveLength(3);
  expect(links(draw(LatestTasksWidget, snapshot(six, [])))).toHaveLength(5);

  const small = draw(LatestTasksWidget, snapshot(six, []), 'systemSmall');

  expect(texts(small)).toEqual(['Latest tasks', 'Task 1', 'Task 2']);
  expect(links(small)).toEqual([]);
  expect(small.find((one) => one.props.children === 'Task 1')!.props.modifiers).toContainEqual({ foregroundStyle: ['#5b6477'] });
  expect(texts(draw(LatestTasksWidget, snapshot([], [])))).toEqual(['Latest tasks', 'Assigned to you', 'Nothing new']);
});

it('Spaces: a row per space with its counts in Home’s words, linked by ids; no button', () => {
  const nodes = draw(SpacesWidget, snapshot([task(1)], [space(10, { emoji: '🎨' }), space(11)]));

  expect(texts(nodes)).toEqual(['Spaces', '🎨 Space 10', 'Open 3 · Late 1 · Next 7 days 2', 'Space 11', 'Open 3 · Late 1 · Next 7 days 2']);
  expect(links(nodes)).toEqual(['piju://space?t=2&id=10', 'piju://space?t=2&id=11']);
  expect(url(nodes)).toBe('piju://home');
  expect(nodes.filter((one) => one.type === 'Button')).toEqual([]);
});

it('Spaces: two in the medium family; the small one shows one space and opens it', () => {
  const three = [space(10), space(11), space(12)];

  expect(links(draw(SpacesWidget, snapshot([], three), 'systemMedium'))).toEqual(['piju://space?t=2&id=10', 'piju://space?t=2&id=11']);

  const small = draw(SpacesWidget, snapshot([], three), 'systemSmall');

  expect(texts(small)).toEqual(['Spaces', 'Space 10', 'Open 3\nLate 1\nNext 7 days 2']);
  expect(links(small)).toEqual([]);
  expect(url(small)).toBe('piju://space?t=2&id=10');
});

it('Spaces: the empty line only when none', () => {
  expect(texts(draw(SpacesWidget, snapshot([], [])))).toEqual(['Spaces', 'No spaces yet.']);
});

it('both draw with no entry yet: SDK 58 hands the layout `undefined` props', () => {
  expect(texts(draw(LatestTasksWidget, undefined as unknown as WidgetSnapshot))).toEqual(['PiJu']);
  expect(texts(draw(SpacesWidget, undefined as unknown as WidgetSnapshot, 'systemSmall'))).toEqual(['PiJu']);
});
