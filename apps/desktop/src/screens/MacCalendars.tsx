/**
 * Settings › Desktop › Mac calendars — S1a of
 * `dev-docs/2026-09-25-desktop-os-integration.md`. Off until the reader opts
 * in; on, Rust lists the Mac's calendars (asking for access the first time)
 * and the reader ticks the ones to show. Both are this profile's, in Rust's
 * config (`chrome/localEvents.ts`). Refused or restricted access says why,
 * beside a button to the Calendars privacy pane. macOS only (`Shortcuts.tsx`).
 */
import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { openUrl } from '@tauri-apps/plugin-opener';
import { Text, View } from '@piju/ui';
import { SettingsGroup } from '@piju/ui/components/settings/SettingsGroup';
import { Toggle } from '@piju/ui/components/settings/Toggle';
import { t } from '../../../../resources/js/lang/store.js';
import { coalesce, LOCAL_EVENTS_CHANGED, savePick, usePick, type LocalPick } from '../chrome/localEvents';
import { Button, useWorkStyles } from '../views/shared';

/** Privacy & Security › Calendars — granted to main by this exact URL (`capabilities/default.json`). */
export const CALENDAR_PRIVACY = 'x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars';

interface Found {
  status: 'granted' | 'ask' | 'denied' | 'restricted' | 'unavailable';
  calendars: { id: string; title: string; color: string | null; source: string }[];
}

export function MacCalendars() {
  const styles = useWorkStyles();
  const pick = usePick();
  const [found, setFound] = useState<Found | null>(null);
  const [said, setSaid] = useState<string | null>(null);

  // On: the calendars, again when access is answered or the Mac's store changes.
  useEffect(() => {
    if (!pick.on) return undefined;
    let alive = true;
    const read = coalesce(() => invoke<Found>('local_calendars').then(next => { if (alive) setFound(next); }));
    read();
    let stop: (() => void) | undefined;
    void listen(LOCAL_EVENTS_CHANGED, read).then(off => { if (alive) stop = off; else off(); }).catch(() => undefined);
    return () => { alive = false; stop?.(); };
  }, [pick.on]);

  async function save(change: (pick: LocalPick) => LocalPick): Promise<void> {
    try {
      await savePick(change);
      setSaid(null);
    } catch {
      setSaid(t('focus_alerts_failed'));
    }
  }

  const blocked = found?.status === 'denied' || found?.status === 'restricted' || found?.status === 'unavailable' ? found.status : null;
  return <SettingsGroup testID="mac-calendars" title={t('desktop_mac_calendars')} hint={t('desktop_mac_calendars_hint', { app: 'PiJu' })}>
    <Toggle testID="mac-calendars-toggle" label={t('desktop_mac_calendars')} value={pick.on}
      onChange={next => { void save(was => ({ on: next, ids: was.ids })); }} />
    {said !== null && <Text role="alert" style={styles.text}>{said}</Text>}
    {pick.on && blocked !== null && <View style={styles.stack} testID="mac-calendars-blocked">
      <Text role="alert" style={styles.text}>{t(blocked === 'denied' ? 'desktop_mac_calendars_denied' : blocked === 'restricted' ? 'desktop_mac_calendars_restricted' : 'desktop_mac_calendars_unavailable', { app: 'PiJu' })}</Text>
      {blocked !== 'unavailable' && <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button onPress={() => { void openUrl(CALENDAR_PRIVACY).catch(() => undefined); }}>{t('desktop_mac_calendars_settings')}</Button>
      </View>}
    </View>}
    {pick.on && found?.status === 'granted' && (found.calendars.length === 0
      ? <Text style={styles.text}>{t('desktop_mac_calendars_none')}</Text>
      : <View style={styles.stack} testID="mac-calendars-list">{found.calendars.map(calendar => <label key={calendar.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input type="checkbox" checked={pick.ids.includes(calendar.id)}
          onChange={() => { void save(was => ({ on: true, ids: was.ids.includes(calendar.id) ? was.ids.filter(id => id !== calendar.id) : [...was.ids, calendar.id] })); }} />
        <span aria-hidden="true" style={{ color: calendar.color ?? undefined }}>●</span>
        <Text style={styles.text}>{calendar.title}{calendar.source ? ` — ${calendar.source}` : ''}</Text>
      </label>)}</View>)}
  </SettingsGroup>;
}
