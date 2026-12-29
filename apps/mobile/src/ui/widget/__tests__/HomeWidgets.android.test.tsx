/**
 * The REAL Android "Latest tasks" and "Spaces" widget functions
 * (`HomeWidgets.android.tsx`) over stub views, with the REAL `@expo/ui` Button
 * over a stubbed `requireNativeView` as `TodayWidget.android.test.tsx` has it —
 * so a button slipping into a read-only layout would show here. Each draws its
 * own kind, three rows, and past `next.at` tomorrow's entry.
 */
import { afterEach, expect, it, vi } from 'vitest';

import type { AndroidSnapshot } from '../TodayWidget.android';
import type { LatestRow, SpaceRow, WidgetSnapshot } from '../today';

vi.mock('expo', () => ({
  requireNativeView: (_module: string, name: string) => (props?: Record<string, unknown>) => ({ type: name, props: props ?? {} }),
}));
vi.mock('react-native', () => ({}));
vi.mock('@expo/ui/jetpack-compose', async () => {
  const { createRequire } = await import('node:module');
  const ui = createRequire(import.meta.url).resolve('@expo/ui/package.json').replace(/package\.json$/, '');
  const { Button } = await import(`${ui}src/jetpack-compose/Button/index.tsx`);

  return { ...Object.fromEntries(['Box', 'Column', 'Image', 'Row', 'Text'].map((name) => [name, name])), Button };
});
vi.mock('@expo/ui/jetpack-compose/modifiers', () => Object.fromEntries([
  'background', 'cornerRadius', 'fillMaxSize', 'fillMaxWidth', 'padding', 'paddingAll', 'size',
].map((name) => [name, (...args: unknown[]) => ({ [name]: args })])));
vi.mock('expo-widgets', () => ({ createWidget: (name: string, layout: unknown) => ({ name, layout }) }));

const { LatestTasksWidget, SpacesWidget } = await import('../HomeWidgets.android');

type Node = { type: string; props: Record<string, unknown> & { children?: unknown } };
type Layout = (props: AndroidSnapshot, env: object) => Node;

/** Every native node, function components resolved as the widget runtime's `normalizeWidgetTree` does. */
function all(node: unknown, found: Node[] = []): Node[] {
  if (Array.isArray(node)) node.forEach((one) => all(one, found));
  else if (node && typeof node === 'object' && 'props' in node && typeof (node as Node).type === 'function') {
    all(((node as Node).type as unknown as (props: object) => unknown)((node as Node).props), found);
  } else if (node && typeof node === 'object' && 'props' in node) {
    found.push(node as Node);
    all((node as Node).props.children, found);
  }

  return found;
}

const task = (id: number, over: Partial<LatestRow> = {}): LatestRow => ({ tenantId: 1, id, clientToken: null, title: `Task ${id}`, space: 'Board', done: false, ...over });
const space = (id: number, over: Partial<SpaceRow> = {}): SpaceRow => ({ tenantId: 2, id, name: `Space ${id}`, emoji: null, open: 3, late: 1, soon: 2, ...over });

const kinds = (latest: LatestRow[], spaces: SpaceRow[], title = 'Latest tasks'): WidgetSnapshot['kinds'] => ({
  latest: { title, subtitle: 'Assigned to you', empty: 'Nothing new', rows: latest },
  spaces: { title: title === 'Latest tasks' ? 'Spaces' : title, empty: 'No spaces yet.', open: 'Open', late: 'Late', soon: 'Next 7 days', rows: spaces },
});
const snapshot = (latest: LatestRow[], spaces: SpaceRow[]): AndroidSnapshot => ({ v: 1, owner: 'A', locale: 'en', at: 0, ticked: [], kinds: kinds(latest, spaces) });

const draw = (widget: unknown, props: AndroidSnapshot): Node[] => all((widget as { layout: Layout }).layout(props, { colorScheme: 'light' }));
const texts = (nodes: Node[]): unknown[] => nodes.filter((one) => one.type === 'Text').map((one) => one.props.children);

afterEach(() => { vi.useRealTimers(); });

it('registers under the names app.json declares', () => {
  expect([(LatestTasksWidget as unknown as { name: string }).name, (SpacesWidget as unknown as { name: string }).name]).toEqual(['LatestTasks', 'Spaces']);
});

it('Latest tasks: its title and list, three task titles, a done one muted; no button', () => {
  const nodes = draw(LatestTasksWidget, snapshot([1, 2, 3, 4].map((id) => task(id, { done: id === 2 })), [space(1)]));

  expect(texts(nodes)).toEqual(['Latest tasks', 'Assigned to you', 'Task 1', 'Task 2', 'Task 3']);
  expect(nodes.filter((one) => one.type === 'Text').map((one) => one.props.color).slice(2)).toEqual(['#1b1f2a', '#5b6477', '#1b1f2a']);
  expect(nodes.filter((one) => one.type === 'Button')).toEqual([]);
  expect(texts(draw(LatestTasksWidget, snapshot([], [])))).toEqual(['Latest tasks', 'Assigned to you', 'Nothing new']);
});

it('Spaces: up to three, each its name and its counts in Home’s words; no button', () => {
  const nodes = draw(SpacesWidget, snapshot([], [space(10, { emoji: '🎨' }), space(11), space(12), space(13)]));

  expect(texts(nodes)).toEqual([
    'Spaces', '🎨 Space 10', 'Open 3 · Late 1 · Next 7 days 2', 'Space 11', 'Open 3 · Late 1 · Next 7 days 2', 'Space 12', 'Open 3 · Late 1 · Next 7 days 2',
  ]);
  expect(nodes.filter((one) => one.type === 'Button')).toEqual([]);
});

it('Spaces: the empty line only when none', () => {
  expect(texts(draw(SpacesWidget, snapshot([], [])))).toEqual(['Spaces', 'No spaces yet.']);
});

it('past `next.at` both draw tomorrow’s entry', () => {
  const props = { ...snapshot([task(1)], [space(10)]), next: { v: 1 as const, owner: 'A', locale: 'en', at: 1000, kinds: kinds([task(2)], [space(20)], 'Tomorrow') } };

  vi.useFakeTimers();
  vi.setSystemTime(1000);
  expect(texts(draw(LatestTasksWidget, props))).toEqual(['Tomorrow', 'Assigned to you', 'Task 2']);
  expect(texts(draw(SpacesWidget, props))).toEqual(['Tomorrow', 'Space 20', 'Open 3 · Late 1 · Next 7 days 2']);
});

it('both draw with no entry yet: the layout is handed `undefined` props', () => {
  expect(texts(draw(LatestTasksWidget, undefined as unknown as AndroidSnapshot))).toEqual(['PiJu']);
  expect(texts(draw(SpacesWidget, undefined as unknown as AndroidSnapshot))).toEqual(['PiJu']);
});
