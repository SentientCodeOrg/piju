/**
 * The phone's calendar events for the days on screen — L11, L13 and L15 of
 * dev-docs/2026-09-25-phone-device-calendars.md.
 *
 * ⚠️ ONE READ PER LOADED WINDOW (L11): six weeks from `anchor`'s week, padded
 * four weeks either side, read again only when the anchor's six weeks leave it —
 * and on screen focus, on the app coming back (`AppState` `active`) and on a
 * change this hook makes to the mark (L13). There is no OS change listener: an
 * edit in another app means leaving PiJu, and a revoked permission relaunches it.
 *
 * ⚠️ IN MEMORY ONLY (L5). What is read is held in this hook's state and nowhere
 * else.
 */

import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { NavigationContext } from '@react-navigation/native';

import { surfaceLabels } from '@piju/ui/surface-labels';
import { addDays, weekStart } from '@piju/core/when/day';

import * as device from './deviceCalendar';
import { readDeviceCalendarsMark, writeDeviceCalendarsMark } from './deviceCalendarMark';
import { toChips, visibleCalendars, type DayWindow, type DeviceCalendarsMark, type DeviceEvent, type RawCalendar, type RawEvent } from './deviceEvents';
import { colour, muteColour } from './theme';
import { useApp } from './state';

/**
 * The state table (L15): `offer` is `on` unset — "Show your phone's calendars
 * here"; `ask` and `settings` are "Calendar access is off" with [Allow] or
 * [Open Settings]; `off` draws nothing; `on` draws the events; `error` is a
 * read that threw ("Couldn't read your calendars" on the Agenda).
 */
export type DeviceCalendarsState = 'loading' | 'off' | 'offer' | 'ask' | 'settings' | 'on' | 'error';

const NONE: DeviceEvent[] = [];
const WEEKS_SHOWN = 6;
const PAD_DAYS = 28;

/** Local midnight of a `Y-m-d`, in epoch ms. */
function midnight(ymd: string): number {
  const [year, month, day] = ymd.split('-').map(Number);

  return new Date(year!, month! - 1, day!).getTime();
}

/**
 * @param anchor The day the view is on (the Agenda's day, the Month's first) —
 *   `null` answers the state alone and reads no calendar or event.
 * @param forHome Home draws nothing but events, and nothing at all when the
 *   mark says "not on Home" (L16). It reads the anchor's one day, unpadded.
 */
export function useDeviceEvents(anchor: string | null, forHome = false): {
  state: DeviceCalendarsState;
  chipsFor: (ymd: string) => DeviceEvent[];
  open: (eventId: string) => void;
  /** [Show], [Allow] and [Open Settings]: whichever the state table says. */
  turnOn: () => void;
  /** ✕ on the offer: never again, until sign-out. */
  dismiss: () => void;
} {
  const app = useApp();
  const need: DayWindow | null = anchor === null ? null : forHome ? { from: anchor, to: anchor } : (() => {
    const from = weekStart(anchor, app.first);

    return { from, to: addDays(from, WEEKS_SHOWN * 7 - 1) };
  })();
  const pad = forHome ? 0 : PAD_DAYS;
  const [loaded, setLoaded] = useState<DayWindow | null>(null);

  if (need !== null && (loaded === null || need.from < loaded.from || need.to > loaded.to)) {
    // Adjusted during render, as `CalendarScreen`'s own week window is.
    setLoaded({ from: addDays(need.from, -pad), to: addDays(need.to, pad) });
  }

  const [asked, setAsked] = useState(0);
  const again = useCallback(() => setAsked((was) => was + 1), []);
  const [answer, setAnswer] = useState<{
    state: DeviceCalendarsState; mark: DeviceCalendarsMark | null; window: DayWindow | null;
    calendars: RawCalendar[]; events: RawEvent[];
  }>({ state: 'loading', mark: null, window: null, calendars: [], events: [] });

  // Focus (`NavigationContext`, not `useIsFocused`: a screen drawn outside a navigator reads nothing extra) and foreground.
  const navigation = useContext(NavigationContext);

  useEffect(() => {
    if (!navigation) return undefined;

    // Only a RETURN re-reads: a focus with no blur before it is the one the mount already read.
    let away = !navigation.isFocused();
    const offBlur = navigation.addListener('blur', () => { away = true; });
    const offFocus = navigation.addListener('focus', () => { if (away) { away = false; again(); } });

    return () => { offBlur(); offFocus(); };
  }, [navigation, again]);
  useEffect(() => {
    // A screen in the background of a navigator waits for its own focus.
    const watch = AppState.addEventListener('change', (next) => { if (next === 'active' && navigation?.isFocused() !== false) again(); });

    return () => watch.remove();
  }, [again, navigation]);

  useEffect(() => {
    let alive = true;
    const settle = (next: typeof answer): void => { if (alive) setAnswer(next); };

    void (async () => {
      const mark = await readDeviceCalendarsMark(app.db);
      const quiet = { mark, window: loaded, calendars: [], events: [] };

      // `on: false` (and Home told to stay out of it) makes no calendar call at all.
      if (mark.on === false || (forHome && !mark.home)) return settle({ state: 'off', ...quiet });
      // Never asked: the Agenda offers; Home says nothing.
      if (mark.on === undefined) return settle({ state: forHome ? 'off' : 'offer', ...quiet });

      // Re-read every time: a revoked permission is a relaunch, a granted one in Settings is not.
      const access = await device.status();

      if (access.status !== 'granted') return settle({ state: forHome ? 'off' : access.canAskAgain ? 'ask' : 'settings', ...quiet });

      // No anchor (the settings screen): the state and its actions, no events.
      const calendars = loaded === null ? [] : visibleCalendars(await device.calendars(), mark);
      const events = loaded === null ? [] : await device.events(calendars.map((one) => one.id), midnight(loaded.from), midnight(addDays(loaded.to, 1)));

      settle({ state: 'on', mark, window: loaded, calendars, events });
    })().catch(() => settle({ state: forHome ? 'off' : 'error', mark: null, window: loaded, calendars: [], events: [] }));

    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded?.from, loaded?.to, asked, forHome, app.db]);

  const untitled = surfaceLabels(app.locale).phoneCalendars.untitled;
  const muted = muteColour('#000000') !== '#000000';
  const days = useMemo(
    () => (answer.window === null ? new Map<string, DeviceEvent[]>() : toChips(
      answer.events, answer.calendars, answer.window, Platform.OS === 'android' ? 'android' : 'ios', app.clock.zone,
      { untitled }, { mute: muteColour, fallback: colour.lineStrong },
    )),
    // `muted` re-shapes on the reader's mute switch; the rest is `answer`'s.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [answer, untitled, muted, app.clock.zone],
  );
  const byKey = useMemo(() => new Map([...days.values()].flat().map((one) => [one.key, one])), [days]);

  const writeOn = async (on: boolean): Promise<void> => {
    const mark = await readDeviceCalendarsMark(app.db);

    if (mark.on !== on) await writeDeviceCalendarsMark(app.db, { ...mark, on });
  };

  // Stable until the events change, so a list can take it as `extraData`.
  const chipsFor = useCallback((ymd: string) => days.get(ymd) ?? NONE, [days]);

  return {
    state: answer.state,
    chipsFor,
    open: (eventId) => {
      const event = byKey.get(eventId);

      if (event) void device.open(event);
    },
    turnOn: () => {
      void (async () => {
        await writeOn(true);

        const access = await device.status();

        // Granted: nothing to ask. Undetermined, or denied and askable: the system asks. Denied for good: Settings.
        if (access.status !== 'granted') {
          if (access.canAskAgain) await device.ask();
          else await device.openSettings();
        }
      })().catch(() => undefined).finally(again);
    },
    dismiss: () => { void writeOn(false).catch(() => undefined).finally(again); },
  };
}
