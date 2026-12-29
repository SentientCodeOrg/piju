/**
 * The REAL widget function (`TodayWidget.tsx`) over stub views: a tick's
 * handler appends its key in the format `drainTicks` reads, ticked rows hide,
 * "more" and the empty line follow what is left after ticks, the tick names
 * its row, and a row links by ids (plus a made-here task's token).
 */
import { expect, it, vi } from 'vitest';

import { freshDb } from '@piju/core/store/node';
import { rememberWorkspaces } from '@piju/core/store/store';

import { drainTicks, type TodayRow, type WidgetSnapshot } from '../today';

vi.mock('@expo/ui/swift-ui', () => Object.fromEntries(['AccessoryWidgetBackground', 'Button', 'HStack', 'Image', 'Link', 'Spacer', 'Text', 'VStack', 'ZStack'].map((name) => [name, name])));
vi.mock('@expo/ui/swift-ui/modifiers', () => Object.fromEntries([
  'accessibilityLabel', 'buttonStyle', 'containerBackground', 'font', 'foregroundStyle', 'frame', 'lineLimit', 'padding', 'privacySensitive', 'truncationMode', 'widgetURL',
].map((name) => [name, (...args: unknown[]) => ({ [name]: args })])));
vi.mock('expo-widgets', () => ({ createWidget: (_name: string, layout: unknown) => ({ layout }) }));

const { default: widget } = await import('../TodayWidget');

type Node = { type: string; props: Record<string, unknown> & { children?: unknown } };
const layout = (widget as unknown as { layout: (props: WidgetSnapshot, env: object) => Node }).layout;

function all(node: unknown, found: Node[] = []): Node[] {
  if (Array.isArray(node)) node.forEach((one) => all(one, found));
  else if (node && typeof node === 'object' && 'props' in node) {
    found.push(node as Node);
    all((node as Node).props.children, found);
  }

  return found;
}

const row = (id: number, over: Partial<TodayRow> = {}): TodayRow => ({ tenantId: 1, id, clientToken: null, title: `Task ${id}`, due: null, late: false, ...over });

const props = (rows: TodayRow[], total: number, ticked: string[] = []): WidgetSnapshot => ({
  v: 1, owner: 'A', locale: 'en', at: 0, ticked,
  kinds: { today: { title: 'Today', empty: 'Nothing due', total, more: { one: 'Show :count more', many: 'Show :count more' }, late: 'Overdue', tick: 'Mark complete', rows } },
});

const draw = (snapshot: WidgetSnapshot, family = 'systemLarge'): Node[] => all(layout(snapshot, { widgetFamily: family, colorScheme: 'light' }));
const texts = (nodes: Node[]): unknown[] => nodes.filter((one) => one.type === 'Text').map((one) => one.props.children);

it('a tick appends its key to the ticked ones, in the format the drain queues', async () => {
  const nodes = draw(props([row(1), row(2)], 2, ['1:1']));
  const tick = nodes.find((one) => one.type === 'Button' && one.props.target === 'tick-1:2')!;
  const next = (tick.props.onPress as () => { ticked: string[] })();

  expect(next).toEqual({ ticked: ['1:1', '1:2'] });

  const db = await freshDb();

  await rememberWorkspaces(db, [{ id: 1, name: 'W', is_default: true }]);
  await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority) values (1, 2, 10, 'T', 'task', 'medium')");
  expect((await drainTicks(db, [{ owner: 'A', ...next }], 'A')).queued).toBe(1);
});

it('ticked rows hide; "more" counts what is left of the total; the tick is labelled with its row', () => {
  const nodes = draw(props([row(1), row(2), row(3), row(4), row(5)], 9, ['1:1']), 'systemMedium');

  expect(texts(nodes)).toEqual(['Today', 'Task 2', 'Task 3', 'Task 4', 'Show 5 more']);
  expect(nodes.find((one) => one.props.target === 'tick-1:2')!.props.modifiers).toContainEqual({ accessibilityLabel: ['Mark complete: Task 2'] });
});

it('the empty line shows only when nothing is left, never beside "more"', () => {
  expect(texts(draw(props([row(1)], 1, ['1:1'])))).toEqual(['Today', 'Nothing due']);
  expect(texts(draw(props([row(1)], 3, ['1:1'])))).toEqual(['Today', 'Show 2 more']);
});

it('a row links by ids, with a made-here task’s token; the small family links nowhere but Home', () => {
  const nodes = draw(props([row(-5, { clientToken: 'a b' }), row(7)], 2));

  expect(nodes.filter((one) => one.type === 'Link').map((one) => one.props.destination)).toEqual([
    'piju://task?t=1&id=-5&ct=a%20b', 'piju://task?t=1&id=7',
  ]);
  expect(draw(props([row(7)], 1), 'systemSmall').filter((one) => one.type === 'Link')).toEqual([]);
});

it('draws with no entry yet: SDK 58 hands the layout `undefined` props, not `{}`', () => {
  expect(texts(draw(undefined as unknown as WidgetSnapshot))).toEqual(['PiJu']);
});

it('the Lock Screen families count what is left after ticks, show no tick, and redact titles', () => {
  const snapshot = props([row(1), row(2), row(3)], 4, ['1:1']);

  expect(texts(draw(snapshot, 'accessoryInline'))).toEqual(['Today · 3']);
  expect(texts(draw(snapshot, 'accessoryCircular'))).toEqual(['3']);
  const rect = draw(snapshot, 'accessoryRectangular');
  expect(texts(rect)).toEqual(['Today · 3', 'Task 2', 'Task 3']);
  expect(rect.filter((one) => one.props.children === 'Task 2')[0].props.modifiers).toContainEqual({ privacySensitive: [] });
  expect(rect.some((one) => one.type === 'Button' || one.type === 'Link')).toBe(false);
  expect(texts(draw(props([row(1)], 1, ['1:1']), 'accessoryInline'))).toEqual(['Nothing due']);
});
