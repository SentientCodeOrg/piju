/**
 * The REAL Android widget function (`TodayWidget.android.tsx`) over stub
 * views — but the REAL `@expo/ui` Button over a stubbed `requireNativeView`
 * (as expo-widgets' `bundle/expo-stub.ts`), pressed the way the widget runtime
 * presses it (`bundle/index.ts`: the native `onButtonPressed` under its
 * `target`): a tick appends its key in the format `drainTicks` reads, ticked rows hide, "more" and the empty line follow
 * what is left after ticks, a late row wears its word, the tick names its row,
 * and past `next.at` the layout draws tomorrow's entry.
 */
import { afterEach, expect, it, vi } from 'vitest';

import type { AndroidSnapshot } from '../TodayWidget.android';
import type { TodayKind, TodayRow } from '../today';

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
vi.mock('expo-widgets', () => ({ createWidget: (_name: string, layout: unknown) => ({ layout }) }));

const { default: widget } = await import('../TodayWidget.android');

type Node = { type: string; props: Record<string, unknown> & { children?: unknown } };
const layout = (widget as unknown as { layout: (props: AndroidSnapshot, env: object) => Node }).layout;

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

const row = (id: number, over: Partial<TodayRow> = {}): TodayRow => ({ tenantId: 1, id, clientToken: null, title: `Task ${id}`, due: null, late: false, ...over });

const kind = (rows: TodayRow[], total: number, title = 'Today'): TodayKind => ({
  title, empty: 'Nothing due', total, more: { one: 'Show :count more', many: 'Show :count more' }, late: 'Overdue', tick: 'Mark complete', rows,
});

const props = (rows: TodayRow[], total: number, ticked: string[] = []): AndroidSnapshot => ({
  v: 1, owner: 'A', locale: 'en', at: 0, ticked, kinds: { today: kind(rows, total) },
});

const draw = (snapshot: AndroidSnapshot): Node[] => all(layout(snapshot, { colorScheme: 'light' }));
const texts = (nodes: Node[]): unknown[] => nodes.filter((one) => one.type === 'Text').map((one) => one.props.children);

afterEach(() => { vi.useRealTimers(); });

/** `__expoWidgetHandlePress`: the Android handler is the native Button's `onButtonPressed`, found by `target`. */
const press = (nodes: Node[], target: string): unknown =>
  (nodes.find((one) => one.props.target === target)?.props.onButtonPressed as (() => unknown) | undefined)?.();

it('a tick appends its key to the ticked ones, under its own target', () => {
  const nodes = draw(props([row(1), row(2)], 2, ['1:1']));

  expect(nodes.filter((one) => one.type === 'Button').map((one) => one.props.target)).toEqual(['tick-1:2']);
  expect(press(nodes, 'tick-1:2')).toEqual({ ticked: ['1:1', '1:2'] });
});

it('three rows; ticked rows hide; "more" counts what is left of the total; the tick is labelled with its row', () => {
  const nodes = draw(props([row(1), row(2), row(3), row(4), row(5)], 9, ['1:1']));

  expect(texts(nodes)).toEqual(['Today', 'Task 2', 'Task 3', 'Task 4', 'Show 5 more']);
  expect(nodes.filter((one) => one.type === 'Image').map((one) => one.props.contentDescription)).toEqual([
    'Mark complete: Task 2', 'Mark complete: Task 3', 'Mark complete: Task 4',
  ]);
});

it('a late row wears the late word before its title, and a late-coloured tick', () => {
  const nodes = draw(props([row(1, { late: true }), row(2)], 2));

  expect(texts(nodes)).toEqual(['Today', 'Overdue', 'Task 1', 'Task 2']);
  expect(nodes.filter((one) => one.type === 'Image').map((one) => one.props.tint)).toEqual(['#d93025', '#667eea']);
});

it('the empty line shows only when nothing is left, never beside "more"', () => {
  expect(texts(draw(props([row(1)], 1, ['1:1'])))).toEqual(['Today', 'Nothing due']);
  expect(texts(draw(props([row(1)], 5, ['1:1'])))).toEqual(['Today', 'Show 4 more']);
});

it('past `next.at` it draws tomorrow’s entry, keeping the ticks stored at the top level', () => {
  const snapshot = { ...props([row(1)], 1, ['1:2']), next: { v: 1 as const, owner: 'A', locale: 'en', at: 1000, kinds: { today: kind([row(2), row(3)], 2, 'Tomorrow') } } };

  vi.useFakeTimers();
  vi.setSystemTime(999);
  expect(texts(draw(snapshot))).toEqual(['Today', 'Task 1']);

  vi.setSystemTime(1000);
  expect(texts(draw(snapshot))).toEqual(['Tomorrow', 'Task 3']);
});

it('draws with no entry yet: the layout is handed `undefined` props', () => {
  expect(texts(draw(undefined as unknown as AndroidSnapshot))).toEqual(['PiJu']);
});
