/**
 * The global shortcuts, one row each — Q2 of
 * `dev-docs/2026-09-24-desktop-post-its.md`. Change records the next keys
 * pressed, and Rust re-registers them at once
 * (`shortcut_set`): the new keys are taken first, so keys another app holds
 * keep the old binding, and the row says so. Turn off lets the keys go.
 *
 * ⚠️ WHILE RECORDING, a press of a live global shortcut (⌃⌥T, ⌃⌥N) goes to
 * the OS, not here — accepted. The menu's own accelerators, which Windows may
 * fire first, are refused by Rust as `reserved`, so none can be bound.
 * Stored by Rust in the app's own config, whoever is signed in.
 *
 * ⚠️ FOUR SUB-TABS, the owner's split (too much for one page): Shortcuts (this
 * row set), Notifications ("Remind me on this Mac" (S2a) with its status and
 * settings link (S2b), focus/break alerts (Q3), the Dock's overdue count and
 * the tray's Today rows — all Rust's config, `glance_on`), Calendars &
 * Reminders (Mac calendars, Import from Reminders — macOS only, so the
 * sub-tab itself is hidden on Windows) and General (Open at Login (A1): the
 * tray's and the app menu's own switch, read from the OS each time and
 * followed while this tab is open). The chosen sub-tab is kept module-level
 * (`lastSection`) so it survives switching away to another Settings tab and
 * back, within the running app.
 */

import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { openUrl } from '@tauri-apps/plugin-opener';
import { Text, View } from '@piju/ui';
import { deviceClock } from '@piju/core/when/clock';
import type { Db } from '@piju/core/store/db';
import { SectionTabs, type SectionTab } from '@piju/ui/components/settings/SectionTabs';
import { SettingsGroup } from '@piju/ui/components/settings/SettingsGroup';
import { Toggle } from '@piju/ui/components/settings/Toggle';
import { t } from '../../../../resources/js/lang/store.js';
import { notesInWindow, setNotesInWindow } from '../platform/notesInWindow';
import { setSpotlightOn, spotlightOn } from '../chrome/spotlight';
import { isMac, keysLabel, SHORTCUT_NAMES as NAMES, shortcutProblem, type ShortcutRow } from '../chrome/quickRelay';
import { Button, useWorkStyles } from '../views/shared';
import { MacCalendars } from './MacCalendars';
import { RemindersImport } from './RemindersImport';

/**
 * The tab's own four sub-tabs (too much for one page — the owner's split).
 * "Calendars & Reminders" is macOS-only, since neither Mac calendars nor
 * Reminders import exists on Windows.
 */
type Section = 'shortcuts' | 'notifications' | 'calendars' | 'general';

/**
 * The last sub-tab chosen, held module-level the way `profilePhoto.ts`'s
 * cache is: switching to another Settings tab and back unmounts this one
 * (`Settings.tsx` renders only the current pane), so a plain `useState`
 * would forget it. Reset on reload, same as every other module cache here.
 */
let lastSection: Section = 'shortcuts';

/** Help → Keyboard Shortcuts (and tests) opens the first sub-tab. */
export function forgetSection(): void {
  lastSection = 'shortcuts';
}

/** `reminders::Status`: run from a real `.app`, the centre's authorization, our pending count, its last refusal. */
export interface ReminderStatus {
  bundled: boolean;
  auth: 'notAsked' | 'allowed' | 'blocked' | 'unknown';
  pending: number | null;
  lastError: string | null;
}

/** The system's Notifications settings — granted to main by URL (`capabilities/default.json`), nothing wider. */
export const NOTIFICATION_SETTINGS = {
  mac: 'x-apple.systempreferences:com.apple.Notifications-Settings.extension',
  windows: 'ms-settings:notifications',
};

const MODIFIER_KEYS = new Set(['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'CapsLock', 'Fn']);

/** A keydown as the accelerator Rust parses: `Ctrl+Alt+KeyN`. */
export function accelerator(event: KeyboardEvent): string {
  const mods = [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', event.metaKey && 'Super'].filter(Boolean);
  return [...mods, event.code].join('+');
}

export interface ShortcutsProps {
  db?: Db;
  profileId?: string;
  locked?: boolean;
  onImported?: () => void;
}

export function Shortcuts({ db, profileId, locked = false, onImported }: ShortcutsProps = {}) {
  const styles = useWorkStyles();
  const [rows, setRows] = useState<ShortcutRow[]>([]);
  const [recording, setRecording] = useState<ShortcutRow['which'] | null>(null);
  const [said, setSaid] = useState<{ which: ShortcutRow['which']; text: string } | null>(null);

  const [alerts, setAlerts] = useState<boolean | null>(null);
  const [alertsSaid, setAlertsSaid] = useState<string | null>(null);

  const [reminders, setReminders] = useState<boolean | null>(null);
  /** S2b (macOS): the notification centre's answer and why nothing rings (`reminders::Status`), read on open, on focus and once a request is answered. */
  const [notes, setNotes] = useState<ReminderStatus | null>(null);
  const [remindersSaid, setRemindersSaid] = useState<string | null>(null);

  /** S2b: [the Dock's overdue count, the tray's Today rows]. */
  const [glance, setGlance] = useState<[boolean, boolean] | null>(null);
  const [glanceSaid, setGlanceSaid] = useState<string | null>(null);

  const [login, setLogin] = useState<boolean | null>(null);
  const [loginSaid, setLoginSaid] = useState<string | null>(null);
  const [cache, setCache] = useState<[number, number, Array<unknown>] | null>(null);
  const [cacheSaid, setCacheSaid] = useState<string | null>(null);
  const [inWindow, setInWindow] = useState(notesInWindow);
  const [spotlight, setSpotlight] = useState(spotlightOn);

  const mac = isMac();
  const [section, setSection] = useState<Section>(() => (mac || lastSection !== 'calendars' ? lastSection : 'shortcuts'));
  useEffect(() => { lastSection = section; }, [section]);

  const load = () => invoke<ShortcutRow[]>('shortcuts').then(found => setRows(Array.isArray(found) ? found : [])).catch(() => undefined);
  useEffect(() => {
    void invoke<[number, number, Array<unknown>]>('attachment_cache_status').then(setCache).catch(() => undefined);
    void load();
    void invoke<boolean>('focus_alerts').then(on => setAlerts(on === true)).catch(() => undefined);
    void invoke<[boolean, boolean]>('reminders_on').then(on => setReminders(on?.[0] === true)).catch(() => undefined);
    void invoke<[boolean, boolean]>('glance_on').then(on => setGlance([on?.[0] === true, on?.[1] === true])).catch(() => undefined);
    void invoke<boolean>('autostart_get').then(on => setLogin(on === true)).catch(() => undefined);
    let alive = true;
    let stop: (() => void) | undefined;
    // The tray's or the app menu's toggle, while this tab is open.
    void listen<boolean>('autostart:changed', event => setLogin(event.payload === true))
      .then(off => { if (alive) stop = off; else off(); }).catch(() => undefined);
    if (!isMac()) return () => { alive = false; stop?.(); };
    const readNotes = () => { void invoke<ReminderStatus>('reminders_status').then(found => { if (alive && found) setNotes(found); }).catch(() => undefined); };
    readNotes();
    // Back from System Settings, or the Allow prompt answered.
    let unhear: (() => void) | undefined;
    void listen('reminders:status', readNotes).then(off => { if (alive) unhear = off; else off(); }).catch(() => undefined);
    window.addEventListener('focus', readNotes);
    return () => { alive = false; stop?.(); unhear?.(); window.removeEventListener('focus', readNotes); };
  }, []);

  async function loginTo(on: boolean): Promise<void> {
    try {
      setLogin(await invoke<boolean>('autostart_set', { on }) === true);
      setLoginSaid(null);
    } catch {
      // Refused by the OS: say so, and show the state it actually kept.
      setLoginSaid(t('focus_alerts_failed'));
      void invoke<boolean>('autostart_get').then(held => setLogin(held === true)).catch(() => undefined);
    }
  }

  /** Q3: the phase-end notification, saved by Rust. */
  async function alertsTo(on: boolean): Promise<void> {
    try {
      await invoke('focus_alerts_set', { on });
      setAlerts(on);
      setAlertsSaid(null);
    } catch {
      setAlertsSaid(t('focus_alerts_failed'));
    }
  }

  /** S2a: whether this computer rings task reminders itself, saved by Rust. */
  async function remindersTo(on: boolean): Promise<void> {
    try {
      await invoke('reminders_on_set', { on });
      setReminders(on);
      setRemindersSaid(null);
    } catch {
      setRemindersSaid(t('focus_alerts_failed'));
    }
  }

  /** S2b: the badge and the Today rows, saved (and applied at once) by Rust. */
  async function glanceTo(badge: boolean, tray: boolean): Promise<void> {
    try {
      await invoke('glance_on_set', { badge, tray });
      setGlance([badge, tray]);
      setGlanceSaid(null);
    } catch {
      setGlanceSaid(t('focus_alerts_failed'));
    }
  }

  async function save(which: ShortcutRow['which'], keys: string): Promise<void> {
    setRecording(null);
    try {
      await invoke('shortcut_set', { which, keys });
      setSaid(null);
    } catch (error) {
      setSaid({ which, text: shortcutProblem(String(error), keys) });
    }
    await load();
  }

  // Recording: the next keys pressed, ahead of every other handler. Escape stops.
  useEffect(() => {
    if (recording === null) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.isComposing || MODIFIER_KEYS.has(event.key)) return;
      if (event.key === 'Escape' && !event.ctrlKey && !event.altKey && !event.metaKey) { setRecording(null); return; }
      void save(recording, accelerator(event));
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  });

  const sections: SectionTab[] = [
    { key: 'shortcuts', label: t('desktop_settings_desktop_shortcuts') },
    { key: 'notifications', label: t('desktop_settings_notifications') },
    ...(mac ? [{ key: 'calendars', label: t('desktop_settings_desktop_calendars') }] : []),
    { key: 'general', label: t('desktop_settings_workspace_general') },
  ];

  return <View style={styles.stack} testID="shortcuts">
    <SectionTabs
      sections={sections}
      current={section}
      onSelect={key => setSection(key as Section)}
      ariaLabel={t('desktop_settings_desktop')}
      testIDPrefix="desktop-section"
    />

    {section === 'shortcuts' && <View style={styles.stack} testID="shortcuts-section">
      <SettingsGroup title={t('desktop_settings_desktop_shortcuts')} hint={t('shortcuts_hint')}>
        {rows.map(row => <View key={row.which} style={styles.stack} testID={`shortcut-${row.which}`}>
          <Text style={styles.text}>
            {t(NAMES[row.which])}: {recording === row.which ? t('shortcut_recording') : row.keys ? keysLabel(row.keys) : t('shortcut_none')}
          </Text>
          {row.problem && <Text role="alert" style={styles.text}>{shortcutProblem(row.problem, row.keys)}</Text>}
          {said?.which === row.which && <Text role="alert" style={styles.text}>{said.text}</Text>}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button onPress={() => { setSaid(null); setRecording(row.which); }}>{t('shortcut_change')}</Button>
            {row.keys !== '' && <Button onPress={() => { void save(row.which, ''); }}>{t('shortcut_turn_off')}</Button>}
          </View>
        </View>)}
      </SettingsGroup>
    </View>}

    {section === 'notifications' && <View style={styles.stack} testID="notifications-section">
      {reminders !== null && <SettingsGroup testID="reminders-on" title={t(mac ? 'desktop_reminders_on' : 'desktop_reminders_on_windows')}
        hint={t(mac ? 'desktop_reminders_on_hint' : 'desktop_reminders_on_hint_windows', { app: 'PiJu' })}>
        <Toggle testID="reminders-on-toggle" label={t(mac ? 'desktop_reminders_on' : 'desktop_reminders_on_windows')}
          value={reminders} onChange={next => { void remindersTo(next); }} />
        {remindersSaid !== null && <Text role="alert" style={styles.text}>{remindersSaid}</Text>}
        <Text style={styles.text}>{t('desktop_reminders_on_zone', { zone: deviceClock().zone })}</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button onPress={() => { void openUrl(NOTIFICATION_SETTINGS[mac ? 'mac' : 'windows']).catch(() => undefined); }}>{t('desktop_reminders_settings')}</Button>
          {notes?.auth === 'blocked' && <Text style={styles.text}>{t('desktop_reminders_blocked')}</Text>}
        </View>
        {notes !== null && <View style={styles.stack} testID="reminders-status">
          {notes.auth === 'notAsked' && <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <Text style={styles.text}>{t('desktop_reminders_not_asked')}</Text>
            <Button onPress={() => { void invoke('reminders_allow').catch(() => undefined); }}>{t('desktop_reminders_allow')}</Button>
          </View>}
          {notes.auth === 'allowed' && <Text style={styles.text}>{t('desktop_reminders_allowed')}</Text>}
          <Text style={styles.meta}>{notes.bundled
            ? t('desktop_reminders_diagnostic', { pending: notes.pending ?? '–', error: notes.lastError ?? t('desktop_reminders_no_error') })
            : t('desktop_reminders_unbundled', { app: 'PiJu' })}</Text>
        </View>}
      </SettingsGroup>}
      {alerts !== null && <SettingsGroup testID="focus-alerts" title={t('focus_alerts')} hint={t('focus_alerts_hint', { app: 'PiJu' })}>
        <Toggle testID="focus-alerts-toggle" label={t('focus_alerts')} value={alerts} onChange={next => { void alertsTo(next); }} />
        {alertsSaid !== null && <Text role="alert" style={styles.text}>{alertsSaid}</Text>}
      </SettingsGroup>}
      {glance !== null && mac && <SettingsGroup testID="dock-badge" title={t('desktop_badge_on')}>
        <Toggle testID="dock-badge-toggle" label={t('desktop_badge_on')} value={glance[0]}
          onChange={next => { void glanceTo(next, glance[1]); }} />
        {glanceSaid !== null && <Text role="alert" style={styles.text}>{glanceSaid}</Text>}
      </SettingsGroup>}
      {glance !== null && <SettingsGroup testID="tray-today" title={t(mac ? 'desktop_tray_today_on' : 'desktop_tray_today_on_windows')}>
        <Toggle testID="tray-today-toggle" label={t(mac ? 'desktop_tray_today_on' : 'desktop_tray_today_on_windows')} value={glance[1]}
          onChange={next => { void glanceTo(glance[0], next); }} />
        {glanceSaid !== null && !mac && <Text role="alert" style={styles.text}>{glanceSaid}</Text>}
      </SettingsGroup>}
    </View>}

    {section === 'calendars' && mac && <View style={styles.stack} testID="calendars-section">
      <MacCalendars />
      {db !== undefined && <RemindersImport db={db} profileId={profileId} locked={locked} onImported={onImported} />}
    </View>}

    {section === 'general' && <View style={styles.stack} testID="general-section">
      <SettingsGroup testID="notes-in-window" title={t('desktop_setting_notes_in_window')} hint={t('desktop_setting_notes_in_window_hint')}>
        <Toggle testID="notes-in-window-toggle" label={t('desktop_setting_notes_in_window')} value={inWindow}
          onChange={next => { setNotesInWindow(next); setInWindow(next); }} />
      </SettingsGroup>
      {mac && <SettingsGroup testID="spotlight" title={t('desktop_setting_spotlight')} hint={t('desktop_setting_spotlight_hint')}>
        <Toggle testID="spotlight-toggle" label={t('desktop_setting_spotlight')} value={spotlight}
          onChange={next => { setSpotlightOn(next); setSpotlight(next); }} />
      </SettingsGroup>}
      {login !== null && <SettingsGroup testID="open-at-login" title={t('desktop_menu_open_at_login')}
        hint={t('desktop_settings_open_at_login_hint', { app: 'PiJu' })}>
        <Toggle testID="open-at-login-toggle" label={t('desktop_menu_open_at_login')} value={login}
          onChange={next => { void loginTo(next); }} />
        {loginSaid !== null && <Text role="alert" style={styles.text}>{loginSaid}</Text>}
      </SettingsGroup>}
      {cache !== null && <SettingsGroup title={t('desktop_file_cache_title')} hint={t('desktop_file_cache_hint')}>
        <Text style={styles.text}>{t('desktop_file_cache_used', { size: `${(cache[1] / 1024 / 1024).toFixed(1)} MB` })}</Text>
        <select aria-label={t('desktop_file_cache_limit')} value={cache[0]} onChange={event => {
          const mb = Number(event.target.value);
          void invoke('attachment_cache_limit_set', { mb }).then(() => invoke<[number, number, Array<unknown>]>('attachment_cache_status'))
            .then(setCache).catch(() => setCacheSaid(t('settings_save_failed')));
        }}>
          {[100, 250, 500].map(mb => <option key={mb} value={mb}>{mb} MB</option>)}
        </select>
        <Button onPress={() => { void invoke('attachment_cache_clear')
          .then(() => invoke<[number, number, Array<unknown>]>('attachment_cache_status'))
          .then(found => { setCache(found); setCacheSaid(t('desktop_file_cache_cleared')); })
          .catch(() => setCacheSaid(t('settings_save_failed'))); }}>{t('desktop_file_cache_clear')}</Button>
        {cacheSaid !== null && <Text role="status" style={styles.text}>{cacheSaid}</Text>}
      </SettingsGroup>}
    </View>}
  </View>;
}
