/**
 * The iOS host over the `expo-widgets` "Today" widget: the ticks live in the
 * stored entries' props (where a Button's `onPress` return is merged, into
 * whichever entry was on screen), a write keeps every tick it was not told it
 * drained on every entry and stores no null, a clear drops them all, and a
 * binary without the native module has no host at all. On Android there is
 * ONE stored entry with tomorrow's as `next`, read back through the
 * `PijuTodayWidget` module, and every write reschedules its midnight redraw.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';

import { freshDb } from '@piju/core/store/node';
import { rememberMe, rememberWorkspaces } from '@piju/core/store/store';

import { refreshWidget, resetWidgetMemo, type WidgetSnapshot } from '../today';

const platform = vi.hoisted(() => ({ OS: 'ios' as 'ios' | 'android' }));
/** One `expo-widgets` widget: Today, then the read-only Latest tasks and Spaces (`HomeWidgets.tsx`). */
const [widget, latest, spaces] = vi.hoisted(() => [0, 1, 2].map(() => {
  const state = {
    entries: [] as { date: Date; props: Record<string, unknown> }[],
    getTimeline: async () => state.entries,
    updateTimeline: (entries: { date: Date; props: Record<string, unknown> }[]) => { state.entries = entries; },
    updateSnapshot: (props: Record<string, unknown>) => { state.entries = [{ date: new Date(), props }]; },
    reloads: 0,
    reload: () => { state.reloads += 1; },
  };

  return state;
}));
/** `modules/today-widget` over the props Android's `updateSnapshot` stores (as JSON, in SharedPreferences). */
const store = vi.hoisted(() => {
  const state = {
    redraws: 0,
    props: (): string | null => (widget.entries[0] ? JSON.stringify(widget.entries[0].props) : null),
    scheduleRedraw: () => { state.redraws += 1; },
  };

  return state;
});

vi.mock('react-native', () => ({ Platform: platform }));
vi.mock('../TodayWidget', () => ({ default: widget }));
vi.mock('../HomeWidgets', () => ({ LatestTasksWidget: latest, SpacesWidget: spaces }));

const { deviceWidgetHost, onWidgetInteraction, redrawWidget } = await import('../host');
const expoGlobal = globalThis as { expo?: { modules?: Record<string, unknown> } };

const entry = (at: number): WidgetSnapshot => ({ v: 1, owner: 'A', locale: 'en', at, kinds: {}, ticked: [] });

beforeEach(() => {
  platform.OS = 'ios';
  expoGlobal.expo = { modules: { ExpoWidgets: {} } };
  for (const one of [widget, latest, spaces]) {
    one.entries = [];
    one.reloads = 0;
  }
  store.redraws = 0;
});

function android(): void {
  platform.OS = 'android';
  expoGlobal.expo = { modules: { ExpoWidgets: {}, PijuTodayWidget: store } };
}

it('reads every stored entry, nothing when never written', async () => {
  const host = (await deviceWidgetHost())!;

  expect(await host.read()).toEqual([]);

  widget.entries = [{ date: new Date(0), props: { owner: 'A', ticked: ['1:2'] } }, { date: new Date(1), props: { owner: 'A', ticked: [] } }];
  expect(await host.read()).toEqual([{ owner: 'A', ticked: ['1:2'] }, { owner: 'A', ticked: [] }]);
});

it('a write lays down every entry at its date, keeping each undrained tick on all of them, with no null left', async () => {
  const host = (await deviceWidgetHost())!;

  widget.entries = [{ date: new Date(0), props: { ticked: ['1:1'] } }, { date: new Date(1), props: { ticked: ['1:2'] } }];
  await host.write([{ ...entry(10), locale: null as unknown as string }, entry(20)], ['1:1']);

  expect(widget.entries.map((one) => one.date.getTime())).toEqual([10, 20]);
  expect(widget.entries.map((one) => one.props.ticked)).toEqual([['1:2'], ['1:2']]);
  expect('locale' in widget.entries[0].props).toBe(false);
  // The read-only kinds get the same entries; only Today's are read.
  expect(latest.entries).toEqual(widget.entries);
  expect(spaces.entries).toEqual(widget.entries);
});

it('a clear drops the rows, the owner and every tick', async () => {
  const host = (await deviceWidgetHost())!;

  widget.entries = [{ date: new Date(0), props: { owner: 'A', ticked: ['1:1'] } }];
  latest.entries = [{ date: new Date(0), props: { owner: 'A' } }];
  await host.write(null, []);

  for (const one of [widget, latest, spaces]) expect(one.entries.map((each) => each.props)).toEqual([{ v: 1, locale: 'en', at: 0, kinds: {}, ticked: [] }]);
});

it('no host on a binary built without the native modules: expo-widgets, or on Android the props reader', async () => {
  expoGlobal.expo = { modules: {} };
  expect(await deviceWidgetHost()).toBeNull();

  expoGlobal.expo = { modules: { ExpoWidgets: {} } };
  platform.OS = 'android';
  expect(await deviceWidgetHost()).toBeNull();

  android();
  expect(await deviceWidgetHost()).not.toBeNull();
});

it('Android reads today’s entry and tomorrow’s out of the one stored props, nothing when never written', async () => {
  android();
  const host = (await deviceWidgetHost())!;

  expect(await host.read()).toEqual([]);

  widget.entries = [{ date: new Date(0), props: { owner: 'A', ticked: ['1:2'], next: { owner: 'A', at: 20 } } }];
  expect(await host.read()).toEqual([{ owner: 'A', ticked: ['1:2'] }, { owner: 'A', at: 20 }]);
  // Every read re-arms the midnight redraw (a force-stop drops the alarm).
  expect(store.redraws).toBe(2);
});

it('an Android write stores tomorrow as `next`, keeps each undrained tick at the top level only, no null, and reschedules the redraw', async () => {
  android();
  const host = (await deviceWidgetHost())!;

  widget.entries = [{ date: new Date(0), props: { ticked: ['1:1', '1:2'] } }];
  await host.write([{ ...entry(10), locale: null as unknown as string }, { ...entry(20), ticked: ['9:9'] }], ['1:1']);

  expect(widget.entries).toHaveLength(1);
  expect(widget.entries[0].props).toEqual({ v: 1, owner: 'A', at: 10, kinds: {}, ticked: ['1:2'], next: { v: 1, owner: 'A', locale: 'en', at: 20, kinds: {} } });
  expect(latest.entries[0].props).toEqual(widget.entries[0].props);
  expect(spaces.entries[0].props).toEqual(widget.entries[0].props);
  expect(store.redraws).toBe(1);
});

it('an Android clear drops the rows, the owner, `next` and every tick, and cancels the redraw', async () => {
  android();
  const host = (await deviceWidgetHost())!;

  widget.entries = [{ date: new Date(0), props: { owner: 'A', ticked: ['1:1'], next: { owner: 'A', at: 20 } } }];
  await host.write(null, []);

  for (const one of [widget, latest, spaces]) expect(one.entries[0].props).toEqual({ v: 1, locale: 'en', at: 0, kinds: {}, ticked: [] });
  expect(store.redraws).toBe(1);
});

it('an Android refresh drains a tick into the queue, and over unchanged entries writes nothing', async () => {
  android();
  resetWidgetMemo();
  const host = (await deviceWidgetHost())!;
  const db = await freshDb();
  const account = { owner: 'A', today: '2026-09-24', locale: 'en' };
  const queued = async () => (await db.all("select 1 from queue where type = 'task.complete'")).length;

  await rememberWorkspaces(db, [{ id: 1, name: 'W', is_default: true }]);
  await rememberMe(db, { id: 7, name: 'Me', initials: 'M' });
  await db.run("insert into spaces (tenant_id, id, name, visibility) values (1, 10, 'Board', 'team')");
  await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority, due_date, assigned_to) values (1, 2, 10, 'T', 'task', 'medium', '2026-09-24', 7)");

  await refreshWidget(host, db, account);
  const first = widget.entries[0];

  expect((first.props as { next?: { at: number } }).next?.at).toBe(new Date(2026, 8, 25).getTime());

  // The widget's tick merges `{ ticked }` into the stored props, as `WidgetInteractionAction.kt` does.
  widget.entries = [{ ...first, props: { ...first.props, ticked: ['1:2'] } }];
  expect(await refreshWidget(host, db, account)).toBe(1);
  expect(await queued()).toBe(1);
  expect(widget.entries[0].props.ticked).toEqual([]);

  const written = widget.entries[0];
  const armed = store.redraws;

  await refreshWidget(host, db, account);
  expect(widget.entries[0]).toBe(written);
  // No write, and still the alarm is armed again.
  expect(store.redraws).toBe(armed + 1);
});

it('a light/dark redraw reloads the Android widgets only, every kind; with no expo-widgets, no tap listener', async () => {
  await redrawWidget();
  expect(widget.reloads).toBe(0);

  android();
  await redrawWidget();
  expect([widget, latest, spaces].map((one) => one.reloads)).toEqual([1, 1, 1]);

  expoGlobal.expo = { modules: {} };
  const listener = vi.fn();

  onWidgetInteraction(listener)();
  expect(listener).not.toHaveBeenCalled();
});

it('the props reader names the preferences file and key expo-widgets reads and writes them under', () => {
  const require = createRequire(import.meta.url);
  const kotlin = path.join(path.dirname(require.resolve('expo-widgets/package.json')), 'android/src/main/java/expo/modules/widgets');
  const module = readFileSync(new URL('../../../../modules/today-widget/android/src/main/java/app/piju/todaywidget/TodayWidgetModule.kt', import.meta.url), 'utf8');

  expect(readFileSync(path.join(kotlin, 'WidgetsStorage.kt'), 'utf8')).toContain('PREFERENCES_NAME = "expo.modules.widgets"');
  // Every writer and reader of the props: the app's snapshot, a tick's merge, the renderer's read.
  expect(readFileSync(path.join(kotlin, 'WidgetObject.kt'), 'utf8')).toContain('"__expo_widgets_${name}_props"');
  expect(readFileSync(path.join(kotlin, 'WidgetInteractionAction.kt'), 'utf8')).toContain('WidgetsStorage.set(context, "__expo_widgets_${source}_props"');
  const registry = readFileSync(path.join(kotlin, 'WidgetsLayoutRegistry.kt'), 'utf8');

  expect(registry).toContain('WIDGETS_KEY_PREFIX = "__expo_widgets_"');
  expect(registry).toContain('"$WIDGETS_KEY_PREFIX${name}_$suffix"');
  expect(registry).toContain('storageKey(name, "props")');
  expect(module).toContain('getSharedPreferences("expo.modules.widgets"');
  expect(module).toContain('"__expo_widgets_${NAME}_props"');
  // The midnight redraw reaches every Android kind app.json declares (`android: null` is iOS-only).
  const kinds = (JSON.parse(readFileSync(new URL('../../../../app.json', import.meta.url), 'utf8')).expo.plugins as unknown[])
    .flatMap((one) => (Array.isArray(one) && one[0] === 'expo-widgets' ? (one[1] as { widgets: { name: string; android?: null }[] }).widgets.filter((each) => each.android !== null).map((each) => each.name) : []));

  expect(kinds).toEqual(['Today', 'LatestTasks', 'Spaces']);
  expect(module).toContain('listOf(NAME, "LatestTasks", "Spaces")');
  // expo-widgets exports every provider with no permission: each gets the signature one.
  const manifest = readFileSync(new URL('../../../../modules/today-widget/android/src/main/AndroidManifest.xml', import.meta.url), 'utf8');

  for (const kind of kinds) {
    expect(manifest).toContain(`<receiver android:name="\${applicationId}.${kind}Provider" android:permission="\${applicationId}.WIDGET_INTERACTION" />`);
  }
});
