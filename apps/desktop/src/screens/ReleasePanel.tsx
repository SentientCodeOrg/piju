import { useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { clockLabel, localMoment } from '@piju/core/when/format';
import type { DesktopUpdater, UpdateState } from '../platform/updater';
import { t } from '../../../../resources/js/web/t';
import { desktopLocale } from '../locale';
import changelog from '../../CHANGELOG.md?raw';
import mark from '../../../../public/icon-512.png';

export interface ReleaseMetadata {
  version: string;
  deviceName: string;
  account?: string;
  localDataBytes: number | null;
  enabled: boolean;
}

/** `512 B`, `48.0 KB`, `1.2 MB` — no formatter for this already exists in the repo. */
export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return unit === 0 ? `${value} ${units[unit]}` : `${value.toFixed(1)} ${units[unit]}`;
}

export function formatSync(iso: string | null, clock: '24h' | '12h'): string {
  const moment = localMoment(iso);
  return moment ? `${moment.day} ${clockLabel(moment.time, clock)}` : t('desktop_not_yet_synced');
}

export function diagnosticsHref(diagnostics: string): string {
  return `data:application/json;charset=utf-8,${encodeURIComponent(diagnostics)}`;
}

/** What "Export Diagnostics…" in the Help menu runs directly, with no modal in between. */
export function downloadDiagnostics(diagnostics: string): void {
  const a = document.createElement('a');
  a.href = diagnosticsHref(diagnostics);
  a.download = 'piju-diagnostics.json';
  a.click();
}

/** The changelog's bullets, its hard-wrapped continuation lines joined back — the panel reflows them itself. */
export function releaseNoteItems(notes: string): string[] {
  const items: string[] = [];
  for (const line of notes.split('\n')) {
    const text = line.trim();
    if (text === '') continue;
    if (text.startsWith('- ') || items.length === 0) items.push(text.replace(/^- /, ''));
    else items[items.length - 1] += ` ${text}`;
  }
  return items;
}

/** `## 0.1.4 - 2026-09-30` and the bullets under it, from the changelog bundled into this build. */
export function releaseEntry(markdown: string, version: string): { date: string; notes: string } | null {
  const lines = markdown.split('\n');
  const at = lines.findIndex(line => line.startsWith(`## ${version} - `));
  if (at < 0) return null;
  const end = lines.findIndex((line, i) => i > at && line.startsWith('## '));
  return { date: lines[at].slice(`## ${version} - `.length).replace('(urgent)', '').trim(), notes: lines.slice(at + 1, end < 0 ? undefined : end).join('\n') };
}

/** `30 Sep 2026 · 3 days ago`, in the app's own language. */
export function releasedLabel(date: string, now = new Date()): string {
  const locale = desktopLocale();
  const day = new Date(`${date}T00:00:00`);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((day.getTime() - today.getTime()) / 86_400_000);
  const ago = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(days, 'day');
  return `${new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(day)} · ${ago}`;
}

const DISMISSED_KEY = 'piju.update.dismissed';

/** A quiet corner notice once a background check finds a version the reader has not dismissed. An urgent one cannot be dismissed. */
export function UpdateNotice({ updater, hidden, onView }: { updater: DesktopUpdater; hidden: boolean; onView(): void }) {
  const state = useSyncExternalStore(updater.subscribe, () => updater.state);
  const [dismissed, setDismissed] = useState<string | null>(() => { try { return localStorage.getItem(DISMISSED_KEY); } catch { return null; } });
  if (hidden || state.kind !== 'available' || (state.version === dismissed && !state.urgent)) return null;
  if (state.urgent) return createPortal(<div role="alert" className="desktop-update-notice is-urgent" data-testid="desktop-update-notice">
    <span>{t('desktop_update_urgent', { app: 'PiJu', version: state.version })}</span>
    <button type="button" onClick={onView}>{t('desktop_update_notice_view')}</button>
  </div>, document.body);
  const dismiss = () => {
    try { localStorage.setItem(DISMISSED_KEY, state.version); } catch { /* per-device convenience only */ }
    setDismissed(state.version);
  };
  return createPortal(<div role="status" className="desktop-update-notice" data-testid="desktop-update-notice">
    <span>{t('desktop_update_notice', { app: 'PiJu', version: state.version })}</span>
    <button type="button" onClick={onView}>{t('desktop_update_notice_view')}</button>
    <button type="button" aria-label={t('close')} onClick={dismiss}>✕</button>
  </div>, document.body);
}

/** The About window's whole content (`about.tsx`) — the updater's state in, three intents out. */
export function AboutView({ update, metadata, confirm = false, onCheck, onInstall, onRestart, onDismiss }: { update: UpdateState; metadata: ReleaseMetadata; confirm?: boolean; onCheck(): void; onInstall(): void; onRestart(): void; onDismiss?(): void }) {
  const current = releaseEntry(changelog, metadata.version);
  const notes = update.kind === 'available' && update.notes ? releaseNoteItems(update.notes) : update.kind !== 'available' && current ? releaseNoteItems(current.notes) : [];
  const busy = ['checking', 'downloading', 'installing', 'installed', 'restart-failed'].includes(update.kind);
  return <main className="desktop-about">
    <img className="desktop-about-mark" src={mark} alt="" width={96} height={96} />
    <h1>PiJu</h1>
    <p className="desktop-about-version">{t('desktop_version_label')} {metadata.version}</p>
    {current && <p className="desktop-about-released">{releasedLabel(current.date)}</p>}
    <div className="desktop-about-actions">
      {!metadata.enabled && <p>{t('desktop_updates_signed_builds')}</p>}
      <button type="button" disabled={!metadata.enabled || busy} onClick={onCheck}>{t('desktop_check_for_updates')}</button>
      {['available', 'deferred'].includes(update.kind) && <button type="button" onClick={onInstall}>{t('desktop_update_and_restart')}</button>}
      {(update.kind === 'installed' || update.kind === 'restart-failed') && <button type="button" onClick={onRestart}>{t('desktop_restart_app', { app: 'PiJu' })}</button>}
      {update.kind === 'available' && <p>{t(confirm ? 'desktop_update_confirm' : 'desktop_update_version_available', { app: 'PiJu', version: update.version })}</p>}
      {update.kind === 'available' && update.urgent && <p role="alert">{t('desktop_update_urgent', { app: 'PiJu', version: update.version })}</p>}
      {confirm && ['available', 'deferred', 'failed'].includes(update.kind) && <button type="button" onClick={onDismiss}>{t('desktop_update_not_now')}</button>}
      {update.kind === 'deferred' && <p>{t('desktop_update_deferred')}</p>}
      {update.kind === 'current' && <p>{t('desktop_up_to_date', { app: 'PiJu' })}</p>}
      {update.kind === 'failed' && <p role="alert">{t('desktop_update_failed')}</p>}
      {(update.kind === 'downloading' || update.kind === 'installing' || update.kind === 'checking') && <p role="status">{update.kind === 'checking' ? t('desktop_checking_for_updates') : update.kind === 'downloading' ? t('desktop_downloading_update') : t('desktop_installing_update')}</p>}
      {update.kind === 'downloading' && update.bytes > 0 && <p className="desktop-about-progress">
        <progress value={update.bytes} max={update.total ?? undefined} />
        {update.total ? `${formatBytes(update.bytes)} / ${formatBytes(update.total)}` : formatBytes(update.bytes)}
      </p>}
      {update.kind === 'restart-failed' && <p role="alert">{t('desktop_restart_failed', { app: 'PiJu' })}</p>}
      {navigator.userAgent.includes('Windows') && <p>{t('desktop_windows_install_note', { app: 'PiJu' })}</p>}
    </div>
    {notes.length > 0 && <section className="desktop-release-notes"><h2>{t('desktop_release_notes')}</h2><ul>{notes.map((item, i) => <li key={i}>{item}</li>)}</ul></section>}
    <dl className="desktop-about-details"><dt>{t('desktop_device_label')}</dt><dd>{metadata.deviceName}</dd>
      <dt>{t('desktop_local_data_label')}</dt><dd>{metadata.localDataBytes === null ? t('desktop_unavailable_label') : formatBytes(metadata.localDataBytes)}</dd></dl>
  </main>;
}
