/**
 * Settings › Profile — the web's own `ProfileView` (Tier A) over
 * `packages/core/wire/profile.ts`'s `/api/v1/profile`, the phone's route: the
 * web tab's GET has no bearer mirror, and needs none for these fields.
 *
 * ⚠️ WHAT THIS HOST CHANGES, AND WHAT IT SENDS TO THE BROWSER. Name, handle,
 * zone, language, week start, clock and the picture are written here; the
 * address (decision 3), removing the picture (no bearer route), the export and
 * the deletion (decision 8) open the web's page. The words are the web's own
 * (`profile.php`, through `packages/ui/generated/profile.ts`).
 *
 * ⚠️ THE PREFERENCES NEVER GO THROUGH THE PATCH. Language, zone, week start
 * and clock are one `onPreferences(edits)` — the session's `savePreferences`,
 * a queued `profile.preferences` command that works offline; a new locale is
 * saved, cached, loaded and remounted exactly as the account menu's submenu
 * does it, quick add's refusal included. Only name and handle PATCH, online.
 *
 * ⚠️ THE SHOWN ROW IS BASE ⊕ PENDING: the last answer (held, or `heldProfile()`
 * after a restart) with the queued preference keys over it, re-read on
 * `revision`. Offline the photo and identity group are greyed AND unreachable
 * (`identityLocked`); the preferences stay live.
 */

import { useEffect, useRef, useState } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { Text, View } from '@piju/ui';
import { Button } from '@piju/ui/components/system/Button';
import { ProfileView, type ProfileFormValues, type ProfileLabels } from '@piju/ui/components/settings/ProfileView';
import { profileStrings } from '@piju/ui/generated/profile';
import type { ProfilePreferenceEdits } from '@piju/core/actions/write';
import type { Db } from '@piju/core/store/db';
import { queuedProfilePreferences } from '@piju/core/store/queue';
import { learnSuggestions, rememberSuggestions } from '@piju/core/view/suggest';
import { deviceClock } from '@piju/core/when/clock';
import { clockLabel, resolveClock } from '@piju/core/when/format';
import { withdrawAiConsent } from '@piju/core/wire/aiConsent';
import { ProfileError, profile, saveProfile, type ProfileEdits, type ProfileRow, type TimeFormat, type WeekStart } from '@piju/core/wire/profile';
import type { Pickable } from '@piju/core/wire/attachments';
import type { Transport } from '@piju/core/wire/types';
import { AvatarPicker, AvatarUploadButton } from '../../../../resources/js/web/settings/leaves/AvatarPicker';
import { ZonePicker, type ZoneOption } from '../../../../resources/js/web/settings/leaves/ZonePicker';
import { t } from '../../../../resources/js/lang/store.js';
import type { LocaleSwitch } from '../App';
import { desktopLocale } from '../locale';
import { filePickable } from '../platform/attachments';
import { DESKTOP_BASE_URL } from '../session/session';
import { replaceProfilePhoto, useProfilePhoto } from '../chrome/profilePhoto';
import { flash } from '../chrome/FlashHost';
import { useWorkStyles } from '../views/shared';

/** The last profile each account read (keyed on its profile id) — what an offline tab shows, greyed. */
const held = new Map<string, ProfileRow>();

/** Clears every account's cached profile — `settingsCache.ts`'s `forgetSettings()`. */
export function forgetProfileCache(): void {
  held.clear();
}

/** `SquarePhoto::MAX_BYTES`: refused here before a byte is read. */
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

/** `AvatarService::acceptAttribute()`'s usual answer. ponytail: a server whose GD lacks WebP refuses one, with its own sentence. */
const ACCEPT = 'image/jpeg,image/png,image/webp';

const browser = (path: string) => { void openUrl(`${DESKTOP_BASE_URL}${path}`).catch(() => undefined); };

/** `ProfileController::zoneOptions()`, from the runtime's own list: grouped by region, today's offset. */
function zoneOptions(first: string): ZoneOption[] {
  const now = new Date();
  const zones = Intl.supportedValuesOf('timeZone').map(value => {
    const offset = new Intl.DateTimeFormat('en', { timeZone: value, timeZoneName: 'longOffset' }).formatToParts(now)
      .find(part => part.type === 'timeZoneName')?.value.replace('GMT', '') || '+00:00';
    return { value, label: `${value.replaceAll('_', ' ')} (UTC${offset})`, region: value.split('/')[0] };
  });
  zones.sort((a, b) => (a.region < b.region ? -1 : a.region > b.region ? 1 : 0));
  return [{ value: '', label: first, region: '' }, ...zones];
}

const SNAKE = { language: 'language', timezone: 'timezone', timezoneAuto: 'timezone_auto', weekStart: 'week_start', timeFormat: 'time_format', quickAddSuggestions: 'quick_add_suggestions', railLayout: 'rail_layout' } as const;

function valuesOf(row: ProfileRow): ProfileFormValues {
  return {
    full_name: row.name, email: row.email, username: row.username ?? '', language_preference: row.language ?? '',
    timezone: row.timezone ?? '', timezone_auto: row.timezoneAuto, week_start: row.weekStart, time_format: row.timeFormat,
    quick_add_suggestions: row.quickAddSuggestions,
  };
}

/** The queued `profile.preferences` keys laid over a row (§6: base ⊕ pending), the clock re-resolved. */
function withPending(row: ProfileRow, pending: Record<string, unknown> | null | undefined): ProfileRow {
  if (!pending) return row;
  const next: ProfileRow = {
    ...row,
    ...('language' in pending ? { language: pending.language as string | null } : {}),
    ...('timezone' in pending ? { timezone: pending.timezone as string | null } : {}),
    ...('timezone_auto' in pending ? { timezoneAuto: pending.timezone_auto === true } : {}),
    ...('week_start' in pending ? { weekStart: pending.week_start as WeekStart } : {}),
    ...('time_format' in pending ? { timeFormat: pending.time_format as TimeFormat } : {}),
    ...('quick_add_suggestions' in pending ? { quickAddSuggestions: pending.quick_add_suggestions !== false } : {}),
  };
  return { ...next, clock: resolveClock(next.timeFormat, desktopLocale()) };
}

export function SettingsProfile({ transport, account, online, languages, onPreferences, uploadPhoto, loadPhoto, db, revision = 0, heldProfile, locked = false }: {
  transport: Transport;
  /** The profile's id (`account-{id}`) — whose last values `held` keeps. */
  account: string;
  /** Read again whenever the connection returns. */
  online: boolean;
  /** The account menu's own list (the cached `locale-{id}`), after the web's "follow the workspace". */
  languages: { value: string; label: string }[];
  /** The session's `savePreferences`: queued, so it answers offline too. */
  onPreferences?(edits: ProfilePreferenceEdits): Promise<LocaleSwitch>;
  uploadPhoto?(file: Pickable): Promise<ProfileRow>;
  loadPhoto?(): Promise<Blob | null>;
  /** The queue the pending preferences are read from, re-read on `revision`. */
  db?: Db;
  revision?: number;
  /** After a restart `held` is empty: the vault's last answer (`session.heldProfile`). */
  heldProfile?(): Promise<ProfileRow | null>;
  /** Parked (`mutationsLocked`): every field greyed, like `SettingsFocus`. */
  locked?: boolean;
}) {
  const styles = useWorkStyles();
  const [row, setRow] = useState<ProfileRow | null>(held.get(account) ?? null);
  const [seeded, setSeeded] = useState(row !== null || !heldProfile);
  // undefined until the queue was read once: the form is seeded from base ⊕ pending, never from the base alone.
  const [pending, setPending] = useState<Record<string, unknown> | null | undefined>(db ? undefined : null);
  useEffect(() => {
    if (!db) return undefined;
    let alive = true;
    void queuedProfilePreferences(db).then(found => { if (alive) setPending(found); }).catch(() => undefined);
    return () => { alive = false; };
  }, [db, revision]);
  useEffect(() => {
    if (row || !heldProfile) return undefined;
    let alive = true;
    void heldProfile().then(found => { if (alive && found) setRow(was => was ?? found); }).catch(() => undefined).finally(() => { if (alive) setSeeded(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per account: the seed is the fallback for an empty `held`
  }, [account]);
  // Bumped by a READ only: a fresh read re-seeds the form, a save or an upload keeps what the reader picked.
  const [reads, setReads] = useState(0);
  // A queued save that drained (or was refused) leaves the base stale: the queue going empty online reads the profile again.
  const [again, setAgain] = useState(0);
  const was = useRef(pending);
  useEffect(() => {
    if (was.current && !pending && online) setAgain(n => n + 1);
    was.current = pending;
  }, [pending, online]);
  useEffect(() => {
    if (!online) return undefined;
    let alive = true;
    void profile(transport).then(found => {
      held.set(account, found);
      // The quick-add box suggests offline too: it learns the switch from here.
      if (db) void learnSuggestions(db, found.quickAddSuggestions).catch(() => undefined);
      if (alive) { setRow(found); setReads(n => n + 1); }
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [transport, account, online, again, db]);
  if (pending === undefined) return null;
  /** A saved preference is the new base, so the next diff compares against what was saved. */
  const fold = (edits: ProfilePreferenceEdits) => {
    const next = withPending(row!, Object.fromEntries(Object.entries(edits).map(([key, value]) => [SNAKE[key as keyof ProfilePreferenceEdits], value])));
    held.set(account, next);
    setRow(next);
    if (db && edits.quickAddSuggestions !== undefined) void rememberSuggestions(db, edits.quickAddSuggestions).catch(() => undefined);
  };
  if (!row) return seeded && !online ? <Text role="status" style={styles.text}>{t('mobile_needs_connection')}</Text> : null;
  return <Loaded key={reads} row={withPending(row, pending)} online={online} locked={locked} transport={transport} languages={languages} onPreferences={onPreferences} onFold={fold}
    uploadPhoto={uploadPhoto} loadPhoto={loadPhoto} onRow={next => { held.set(account, next); setRow(next); }} />;
}

function Loaded({ row, online, locked, transport, languages, onPreferences, onFold, uploadPhoto, loadPhoto, onRow }: {
  row: ProfileRow; online: boolean; locked: boolean; transport: Transport; languages: { value: string; label: string }[];
  onPreferences?(edits: ProfilePreferenceEdits): Promise<LocaleSwitch>; onFold(edits: ProfilePreferenceEdits): void;
  uploadPhoto?(file: Pickable): Promise<ProfileRow>;
  loadPhoto?(): Promise<Blob | null>; onRow(row: ProfileRow): void;
}) {
  const styles = useWorkStyles();
  const words = profileStrings[desktopLocale()] ?? profileStrings.en;
  const w = (key: string) => words[key] ?? profileStrings.en[key] ?? key;
  const [values, setValues] = useState(() => valuesOf(row));
  const [errors, setErrors] = useState<Partial<Record<keyof ProfileFormValues, string>>>({});
  const [saving, setSaving] = useState(false);
  const [photoError, setPhotoError] = useState<string | undefined>();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const photo = useProfilePhoto(row.hasPhoto ? loadPhoto : undefined);
  const zones = useState(() => zoneOptions(w('timezone_default')))[0];
  const zone = row.timezone ?? '';

  const labels: ProfileLabels = {
    photo: w('photo'), photoUpload: w('photo_upload'), photoRemove: w('photo_remove'),
    photoHint: w('photo_hint').replace(':formats', new Intl.ListFormat(desktopLocale(), { type: 'disjunction' }).format(['JPEG', 'PNG', 'WebP'])).replace(':mb', '5'),
    you: w('you'), fullName: w('full_name'), email: w('email'), emailHint: w('email_hint'),
    username: w('username'), usernameHint: w('username_hint'), usernameChange: w('username_change'), usernameNone: w('username_none'),
    language: w('language'), languageHint: w('language_hint'),
    timezone: w('timezone'), timezoneHint: w('timezone_hint'), timezoneSearch: w('timezone_search'), timezoneDefault: w('timezone_default'),
    // The zone answering is the one chosen; with none, the server's fallback is not this app's to guess.
    timezoneInEffect: zone === '' ? '' : w('timezone_in_effect')
      .replace(':zone', zones.find(one => one.value === zone)?.label ?? zone)
      .replace(':time', clockLabel(deviceClock(zone).time(), row.clock)),
    timezoneAuto: w('timezone_auto'), timezoneAutoHint: w('timezone_auto_hint'),
    weekStart: w('week_start'), weekStartHint: w('week_start_hint'), timeFormat: w('time_format'), timeFormatHint: w('time_format_hint'),
    quickAddSuggestions: w('quick_add_suggestions'), quickAddSuggestionsHint: w('quick_add_suggestions_hint'),
    aiConsent: w('ai_consent'), aiConsentOn: w('ai_consent_on'), aiConsentOff: w('ai_consent_off'), aiConsentWithdraw: w('ai_consent_withdraw'),
    save: t('desktop_settings_save'), emailPendingResend: '', emailPendingCancel: '',
    exportTitle: w('export_title'), exportBody: w('export_body'), exportButton: w('export_button'),
    deleteTitle: w('delete_account'), deleteBody: w('delete_account_body'), deleteWarning: '', deleteConfirm: '', deleteGo: '', cancel: '',
  };

  async function save() {
    setSaving(true);
    setErrors({});
    const edits: ProfileEdits = {};
    // Offline the identity fields are locked: whatever sat in them is not sent.
    if (online && values.full_name.trim() !== row.name) edits.name = values.full_name.trim();
    if (online && values.username.trim() !== (row.username ?? '')) edits.username = values.username.trim() || null;
    const prefs: ProfilePreferenceEdits = {};
    if (values.language_preference !== (row.language ?? '')) prefs.language = values.language_preference || null;
    if (values.timezone !== (row.timezone ?? '')) prefs.timezone = values.timezone || null;
    if (values.timezone_auto !== row.timezoneAuto) prefs.timezoneAuto = values.timezone_auto;
    if (values.week_start !== row.weekStart) prefs.weekStart = values.week_start;
    if (values.time_format !== row.timeFormat) prefs.timeFormat = values.time_format;
    if (values.quick_add_suggestions !== row.quickAddSuggestions) prefs.quickAddSuggestions = values.quick_add_suggestions;
    // Each part says how it went: the identity fields, then the preferences, each on its own.
    if (Object.keys(edits).length > 0) {
      try {
        onRow(await saveProfile(transport, edits));
        flash(w('saved'), 'success');
      } catch (error) {
        if (error instanceof ProfileError && Object.keys(error.fields).length > 0) {
          const { name, language: said, ...rest } = error.fields;
          setErrors({ ...rest, full_name: name, language_preference: said });
        } else flash(t('settings_save_failed'), 'danger');
        setSaving(false);
        return;
      }
    }
    if (Object.keys(prefs).length > 0) {
      // B3's own sequence (queued, cached, loaded, remounted — this screen with it). Busy or failed, the pick stays.
      const ended = await onPreferences?.(prefs) ?? 'failed';
      if (ended === 'busy') flash(t('desktop_language_busy'), 'danger');
      else if (ended === 'failed') flash(t('settings_save_failed'), 'danger');
      else {
        onFold(prefs);
        if (Object.keys(edits).length === 0) flash(w('saved'), 'success');
      }
    }
    setSaving(false);
  }

  async function withdraw() {
    if (await withdrawAiConsent(transport).catch(() => false)) onRow({ ...row, aiConsent: false });
    else flash(t('settings_save_failed'), 'danger');
  }

  async function pick(file: File) {
    if (!uploadPhoto) return;
    setPhotoError(undefined);
    if (file.size > MAX_PHOTO_BYTES) { setPhotoError(w('avatar_too_large')); return; }
    try {
      const next = await uploadPhoto(await filePickable(file));
      // A face that could not be fetched back keeps the one on screen — never blanked to initials.
      const blob = loadPhoto ? await loadPhoto().catch(() => null) : null;
      if (blob) replaceProfilePhoto(blob);
      flash(w('saved'), 'success');
      onRow(next);
    } catch (error) {
      // The server's own sentence for a refused picture (413/422); anything else, the generic line.
      setPhotoError(error instanceof ProfileError && error.fields.file ? error.fields.file : t('settings_save_failed'));
    }
  }

  // `Select` has no disabled option, and no workspace language is stored to resolve "follow the workspace" with: offline it is offered only when it is already the value.
  const locales = online || (row.language ?? '') === '' ? [{ value: '', label: w('language_default') }, ...languages] : languages;
  const identityLocked = online ? undefined : t('mobile_needs_connection');

  const view = <ProfileView
    person={{
      fullName: row.name, email: row.email, username: row.username ?? '', language: row.language ?? '',
      timezone: row.timezone ?? '', timezoneAuto: row.timezoneAuto, weekStart: row.weekStart, timeFormat: row.timeFormat,
      quickAddSuggestions: row.quickAddSuggestions, aiConsent: row.aiConsent === true, emailVerified: true, displayName: row.name || row.email,
    }}
    onWithdrawAiConsent={() => { void withdraw(); }}
    labels={labels}
    identityLocked={identityLocked}
    locales={locales}
    weekStarts={(['monday', 'sunday', 'saturday'] as const).map(value => ({ value, label: w(`week_start_${value}`) }))}
    timeFormats={(['auto', '24h', '12h'] as const).map(value => ({ value, label: w(`time_format_${value}`) }))}
    values={values}
    errors={errors}
    onChange={(field, value) => setValues(was => ({ ...was, [field]: value }))}
    onSave={() => { void save(); }}
    saving={saving}
    // Offline the photo is a picture and a disabled button: no file input for the keyboard to reach.
    avatarPicker={identityLocked
      ? (photo ? <img className="profile-avatar" src={photo} alt="" width={72} height={72} /> : <span className="profile-avatar profile-avatar--letters">{row.initials}</span>)
      : <AvatarPicker url={photo} initials={row.initials} accept={ACCEPT} uploadLabel={labels.photoUpload} inputRef={fileRef} onPick={file => { void pick(file); }} />}
    avatarUpload={identityLocked ? <Button label={labels.photoUpload} tone="ghost" disabled onPress={() => undefined} testID="account-profile-photo-upload" /> : <AvatarUploadButton label={labels.photoUpload} inputRef={fileRef} />}
    hasAvatar={row.hasPhoto && !identityLocked}
    onRemoveAvatar={() => browser('/account/profile')}
    avatarError={photoError}
    zonePicker={<ZonePicker label={labels.timezone} hint={labels.timezoneHint} searchPlaceholder={labels.timezoneSearch}
      narrowLabel={t('desktop_settings_timezone_narrow')} options={zones} value={values.timezone}
      onChange={next => setValues(was => ({ ...was, timezone: next }))} />}
    emailLink={<View style={{ gap: 6 }} testID="desktop-profile-email">
      <Text style={styles.text}>{labels.email}: {row.email}</Text>
      {!identityLocked && <View style={{ flexDirection: 'row' }}>
        <Button label={t('desktop_settings_email_browser')} tone="ghost" onPress={() => browser('/account/profile')} />
      </View>}
    </View>}
    exportLink={<View style={{ flexDirection: 'row' }}>
      <Button label={labels.exportButton} tone="ghost" onPress={() => browser('/account/profile')} />
    </View>}
    deleteOpen={false}
    onDeleteOpen={() => browser('/account/profile')}
    onDeleteCancel={() => undefined}
    onDelete={() => undefined}
  />;
  return locked ? <div inert aria-disabled style={{ opacity: 0.5 }}>{view}</div> : view;
}
