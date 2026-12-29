/**
 * This device's {@link WidgetHost}: the `expo-widgets` "Today" widget — with
 * "Latest tasks" and "Spaces" (`HomeWidgets.tsx`) written the SAME entries
 * beside it, read-only, so Today's stored props are the ones read — or
 * null — web, and a binary built without the native modules (a peer's dev
 * client on a shared Metro), where importing `expo-widgets` would throw.
 * Looked up, never assumed, as `focus-notify.ts` looks up the Live Activity.
 *
 * The pending ticks live IN the widget's stored props (`ticked`), because that
 * is where expo-widgets merges what a Button's `onPress` returns — see
 * `TodayWidget.tsx`. So `write` re-reads them just before it writes and carries
 * over every key it was not told it drained. Props go through `plist()`:
 * UserDefaults holds no null.
 * ⚠️ A TICK IS A READ-RENDER-WRITE OF ITS OWN: expo-widgets reads the props,
 * re-renders the whole layout (in the widget's Hermes runtime on Android, the
 * extension on iOS) to find the button, then writes props + `{ ticked }` back
 * (`WidgetInteractionAction.kt:27-33`, `AppIntent.swift`). A snapshot or a
 * sign-out clear written inside that render is overwritten with the old props.
 * So `useTodayWidget` refreshes on the widget's own interaction event: the
 * next refresh drains the tick and writes the right entries (or clears) again.
 * ponytail: the window stays open when no JS is alive to hear the event (only
 * our own writes race it, and those need JS), and on iOS, where the event is
 * posted in the extension's process and only reaches the app if iOS ran the
 * intent there; the next launch or foreground refresh repairs either. Closing
 * it for good needs a per-key store both writers lock.
 *
 * ⚠️ ANDROID HAS ONE STORED ENTRY AND NO READER. `updateTimeline` is a no-op
 * there and `getTimeline` is missing, so the host stores today's entry with
 * tomorrow's as `next` (the layout switches at `next.at`), reads the props back
 * through `modules/today-widget` (`PijuTodayWidget`), and asks it to redraw
 * the widget at `next.at`. Without that module there is no Android host: an
 * `updateSnapshot` that cannot read first would drop the pending ticks.
 */
import { Platform } from 'react-native';

import type { AndroidSnapshot } from './TodayWidget.android';
import { pendingTicks, plist, type WidgetHost, type WidgetSnapshot } from './today';

type TodayWidget = typeof import('./TodayWidget').default;

/** `modules/today-widget`. */
export interface TodayStore {
  /** The widget's stored props as JSON, or null before the first write. */
  props(): string | null;
  /** Sets (or clears) the alarm that redraws the widget at the stored `next.at`. */
  scheduleRedraw(): void;
}

const modules = (): Record<string, unknown> | undefined =>
  (globalThis as { expo?: { modules?: Record<string, unknown> } }).expo?.modules;

let widget: Promise<TodayWidget[] | null> | null = null;

/** Today first, then the two read-only kinds. */
function widgets(): Promise<TodayWidget[] | null> {
  const native = modules();
  const supported = Platform.OS === 'ios' || (Platform.OS === 'android' && native?.PijuTodayWidget);

  if (!supported || !native?.ExpoWidgets) return Promise.resolve(null);

  widget ??= Promise.all([import('./TodayWidget'), import('./HomeWidgets')])
    .then(([today, home]) => [today.default, home.LatestTasksWidget, home.SpacesWidget], () => null);

  return widget;
}

const CLEARED: WidgetSnapshot = { v: 1, owner: null, locale: 'en', at: 0, kinds: {}, ticked: [] };

export function iosWidgetHost(one: TodayWidget, ...more: TodayWidget[]): WidgetHost {
  const read = async (): Promise<Partial<WidgetSnapshot>[]> => (await one.getTimeline()).map((entry) => entry.props as Partial<WidgetSnapshot>);

  return {
    read,
    write: async (entries, drained) => {
      if (!entries) {
        [one, ...more].forEach((each) => each.updateSnapshot(plist(CLEARED)));

        return;
      }

      // A tick lands in whichever entry was on screen: carry every undrained one onto every entry.
      const still = pendingTicks(await read()).filter((key) => !drained.includes(key));
      const timeline = entries.map((entry) => ({ date: new Date(entry.at), props: plist({ ...entry, ticked: still }) }));

      [one, ...more].forEach((each) => each.updateTimeline(timeline));
    },
  };
}

export function androidWidgetHost(one: TodayWidget, store: TodayStore, ...more: TodayWidget[]): WidgetHost {
  const read = async (): Promise<Partial<WidgetSnapshot>[]> => {
    const stored = store.props();

    if (!stored) return [];

    const { next, ...entry } = JSON.parse(stored) as Partial<AndroidSnapshot>;

    return next ? [entry, next] : [entry];
  };
  // Every refresh re-arms the midnight redraw: a force-stop cancels the app's
  // alarms, and a refresh over unchanged entries writes nothing.
  const readAndArm = async (): Promise<Partial<WidgetSnapshot>[]> => {
    const entries = await read();

    store.scheduleRedraw();

    return entries;
  };

  return {
    read: readAndArm,
    write: async (entries, drained) => {
      let props = plist(CLEARED);

      if (entries) {
        const still = pendingTicks(await read()).filter((key) => !drained.includes(key));
        const [first, second] = entries;
        // `ticked` lives only at the top level, where a tick's return is merged.
        const next = second && { ...second, ticked: undefined };

        props = plist<AndroidSnapshot>({ ...first, ticked: still, next });
      }

      [one, ...more].forEach((each) => each.updateSnapshot(props));

      store.scheduleRedraw();
    },
  };
}

/**
 * Calls `listener` after each tap on the widget while this JS is alive (a tick
 * lands, see the docblock); a no-op on a binary without expo-widgets.
 */
export function onWidgetInteraction(listener: () => void): () => void {
  if (!modules()?.ExpoWidgets) return () => {};

  let sub: { remove(): void } | null = null;
  let gone = false;

  import('expo-widgets').then((widgets) => { if (!gone) sub = widgets.addUserInteractionListener(listener); }, () => {});

  return () => {
    gone = true;
    sub?.remove();
  };
}

/**
 * Redraws the Android widgets as they are stored — for a light/dark switch, which
 * expo-widgets does not redraw on its own (its colours are the layout's own
 * pairs, picked from `colorScheme` at render). iOS redraws itself.
 */
export async function redrawWidget(): Promise<void> {
  if (Platform.OS === 'android') (await widgets())?.forEach((one) => one.reload());
}

/** The host for this binary, or null when it has none. */
export async function deviceWidgetHost(): Promise<WidgetHost | null> {
  const all = await widgets();

  if (!all) return null;

  const [one, ...more] = all;

  return Platform.OS === 'android' ? androidWidgetHost(one, modules()!.PijuTodayWidget as TodayStore, ...more) : iosWidgetHost(one, ...more);
}
