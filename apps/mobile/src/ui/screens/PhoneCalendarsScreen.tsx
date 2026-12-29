/**
 * The phone's own calendars — L18 of dev-docs/2026-09-25-phone-device-calendars.md.
 * Reached from More, under Google Calendar, and separate from it: Google is
 * connected on the server, these are read on this phone and never leave it.
 *
 * The master switch, "Show on Home", and each calendar the phone lists, grouped
 * by account, each with its colour and its own switch. Everything here is the
 * one mark, `device_calendars`; the Calendar and Home read it again on return.
 */

import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { SettingsGroup } from '@piju/ui/components/settings/SettingsGroup';
import { Toggle } from '@piju/ui/components/settings/Toggle';
import { surfaceLabels } from '@piju/ui/surface-labels';

import { Button, Muted } from '../parts';
import { SharedTokens } from '../SharedTokens';
import { calendars as deviceCalendars } from '../deviceCalendar';
import { readDeviceCalendarsMark, writeDeviceCalendarsMark } from '../deviceCalendarMark';
import { calendarColour, isShown, listedCalendars, type DeviceCalendarsMark, type RawCalendar } from '../deviceEvents';
import { useDeviceEvents } from '../useDeviceEvents';
import { colour, radius, space, themed } from '../theme';
import { useApp } from '../state';

export function PhoneCalendarsScreen(): React.ReactElement {
  const app = useApp();
  const words = surfaceLabels(app.locale).phoneCalendars;
  const device = useDeviceEvents(null);
  const [mark, setMark] = useState<DeviceCalendarsMark | null>(null);
  const [listed, setListed] = useState<RawCalendar[]>([]);

  useEffect(() => { void readDeviceCalendarsMark(app.db).then(setMark); }, [app.db, device.state]);
  useEffect(() => {
    if (device.state !== 'on') return;
    void deviceCalendars().then((all) => setListed(listedCalendars(all)), () => setListed([]));
  }, [device.state]);

  /**
   * From the stored mark, never this screen's copy (the switch above writes `on`
   * behind it), and one write after another: two quick taps are two changes.
   */
  const writes = useRef<Promise<void>>(Promise.resolve());
  const change = (edit: (was: DeviceCalendarsMark) => DeviceCalendarsMark): void => {
    writes.current = writes.current.then(async () => {
      const next = edit(await readDeviceCalendarsMark(app.db));

      await writeDeviceCalendarsMark(app.db, next);
      setMark(next);
    }).catch(() => undefined);
  };
  const pick = (id: string, on: boolean): void => change((was) => {
    const without = (list: string[]) => list.filter((one) => one !== id);

    return on ? { ...was, shown: [...without(was.shown), id], hidden: without(was.hidden) } : { ...was, hidden: [...without(was.hidden), id], shown: without(was.shown) };
  });

  // The stored switch, whatever the read answered (loading, or a read that threw).
  const on = mark?.on === true;
  const accounts = [...new Set(listed.map((one) => one.source?.name ?? ''))];

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.body} contentInsetAdjustmentBehavior="automatic">
      <SharedTokens>
        <View style={styles.stack}>
          <Muted>{words.privacy}</Muted>

          <Toggle
            label={words.switch}
            value={on}
            onChange={(next) => (next ? device.turnOn() : device.dismiss())}
            testID="phone-calendars-switch"
          />

          {device.state === 'ask' || device.state === 'settings' ? (
            <View style={styles.access} testID="phone-calendars-off">
              <Muted>{words.off}</Muted>
              <Button tone="solid" label={device.state === 'ask' ? words.allow : words.openSettings} onPress={device.turnOn} testID="phone-calendars-allow" />
            </View>
          ) : null}

          {on && mark ? (
            <Toggle label={words.home} value={mark.home} onChange={(home) => change((was) => ({ ...was, home }))} testID="phone-calendars-home" />
          ) : null}

          {device.state === 'on' && mark ? accounts.map((account) => (
            <SettingsGroup key={account} title={account} testID={`phone-calendars-account-${account}`}>
              <View style={styles.list}>
                {listed.filter((one) => (one.source?.name ?? '') === account).map((calendar) => (
                  <Toggle
                    key={calendar.id}
                    label={calendar.title ?? ''}
                    icon={<View style={[styles.dot, { backgroundColor: calendarColour(calendar.color) ?? colour.lineStrong }]} />}
                    value={isShown(calendar, mark)}
                    onChange={(next) => pick(calendar.id, next)}
                    testID={`phone-calendars-calendar-${calendar.id}`}
                  />
                ))}
              </View>
            </SettingsGroup>
          )) : null}

          {device.state === 'on' && mark && listed.length > 0 && !listed.some((one) => isShown(one, mark))
            ? <Muted>{words.allHidden}</Muted> : null}
        </View>
      </SharedTokens>
    </ScrollView>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  body: { padding: space.lg },
  stack: { gap: space.md },
  access: { gap: space.sm, alignItems: 'flex-start' },
  list: { gap: space.md, paddingHorizontal: space.lg, paddingBottom: space.md },
  dot: { width: 10, height: 10, borderRadius: radius.pill },
}));
