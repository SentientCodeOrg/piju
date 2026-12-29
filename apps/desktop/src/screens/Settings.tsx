/**
 * Settings — A1 of `dev-docs/2026-09-24-desktop-settings-and-language.md`:
 * the web's own `SettingsDialog` — its rail beside a pane — as a modal over the
 * page, without Inertia (`web/settings/Dialog.tsx` and `answers.ts` import it,
 * so this is their thin host).
 *
 * ⚠️ EVERY TAB OF THE WEB'S RAIL, IN ITS ORDER (`TasksNavigation::groups()
 * ['account']`), PLUS THE DESKTOP'S OWN. A tab this app draws opens here; the
 * rest open the web's page in the browser — Security for good (decision 8),
 * the others until A2–A3 mirror them. Hiding them would leave a rail that
 * says less than the web's, and a reader with no way to reach them.
 *
 * ⚠️ OFFLINE, A MIRRORED TAB SHOWS ITS LAST VALUES GREYED AND INERT, under
 * `mobile_needs_connection`. Appearance is not mirrored — `saveLook()` holds
 * a change and sends it later — and the Desktop tab is this computer's own:
 * both stay live.
 */

import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { openUrl } from '@tauri-apps/plugin-opener';
import { Text } from '@piju/ui';
import { SettingsDialog } from '@piju/ui/components/settings/SettingsDialog';
import type { SettingsRailTab } from '@piju/ui/components/settings/SettingsRail';
import type { SearchEntry } from '@piju/core/settings/search';
import { IDEMPOTENCY_HEADER, type Transport } from '@piju/core/wire/types';
import type { FlashStatus } from '@piju/ui/components/app/Flash';
import type { SettingsAnswer, SettingsSender } from '../../../../resources/js/web/settings/useSettingsForm';
import { t } from '../../../../resources/js/lang/store.js';
import { DESKTOP_BASE_URL } from '../session/session';
import { OVERLAY_ATTR, releaseInert, sweepInert } from '../../../../resources/js/web/chrome/overlayInert';
import { flash } from '../chrome/FlashHost';
import { useWorkStyles } from '../views/shared';
import { WORKSPACE_PAGES } from './SettingsWorkspace';
import type { WorkspaceTab } from './workspaceWire';

export type SettingsTab =
  | 'account-profile' | 'account-appearance' | 'desktop'
  | 'account-notifications' | 'account-new-tasks' | 'account-goals' | 'account-focus' | 'account-habits' | 'account-email'
  | 'account-calendar-feeds';

/** `dateline`: the web's pane head line under the title (`TasksNavigation::groups()['account']`). */
interface RailRow { key: string; section: string; label: () => string; icon: string; web?: string; dateline?: () => string }

const RAIL: RailRow[] = [
  { key: 'account-profile', section: 'account', label: () => t('desktop_account_profile'), icon: 'fas fa-user', dateline: () => t('desktop_settings_dateline_profile') },
  { key: 'account-security', section: 'account', label: () => t('desktop_account_security'), icon: 'fas fa-shield-halved', web: '/account/security' },
  { key: 'account-appearance', section: 'preferences', label: () => t('desktop_appearance'), icon: 'fas fa-sliders', dateline: () => t('desktop_settings_dateline_appearance') },
  { key: 'account-notifications', section: 'preferences', label: () => t('desktop_settings_notifications'), icon: 'fas fa-bell', dateline: () => t('desktop_settings_dateline_notifications') },
  { key: 'account-new-tasks', section: 'preferences', label: () => t('desktop_settings_new_tasks'), icon: 'fas fa-circle-plus', dateline: () => t('desktop_settings_dateline_new_tasks') },
  { key: 'account-goals', section: 'preferences', label: () => t('desktop_settings_goals'), icon: 'fas fa-bullseye' },
  { key: 'account-focus', section: 'preferences', label: () => t('desktop_settings_focus'), icon: 'fas fa-stopwatch', dateline: () => t('desktop_settings_dateline_focus') },
  { key: 'account-habits', section: 'preferences', label: () => t('habits'), icon: 'fas fa-calendar-check', dateline: () => t('desktop_settings_dateline_habits') },
  { key: 'desktop', section: 'preferences', label: () => t('desktop_settings_desktop'), icon: 'fas fa-desktop' },
  { key: 'account-calendar-feeds', section: 'connections', label: () => t('desktop_settings_calendars'), icon: 'fas fa-calendar-days', dateline: () => t('desktop_settings_dateline_calendars') },
  { key: 'account-email', section: 'connections', label: () => t('desktop_settings_mail_to_task'), icon: 'fas fa-envelope', dateline: () => t('desktop_settings_dateline_email') },
];

/**
 * Tabs whose values are the server's: offline, greyed under
 * `mobile_needs_connection`. Focus is not here — `focus.preferences`/
 * `.reset` are queued commands (`SettingsFocus.tsx`), live offline like the
 * rest of the queue.
 */
const MIRRORED = new Set<SettingsTab>(['account-notifications', 'account-new-tasks', 'account-goals', 'account-habits', 'account-email', 'account-calendar-feeds']);

export function settingsTitle(tab: SettingsTab): string {
  return RAIL.find(row => row.key === tab)!.label();
}

/**
 * The account's transport as Settings uses it: a 401 or 419 PARKS, as sync's
 * own does (`sync/coordinator.ts`) — the data kept, writes locked, re-pairing
 * asked for. Never a sign-out: that erases the profile and its unsent queue.
 */
export function settingsTransport(transport: Transport, park: () => void): Transport {
  return async request => {
    const answer = await transport(request);
    if (answer.status === 401 || answer.status === 419) park();
    return answer;
  };
}

/**
 * One `FormData` key — `notify[assigned][email]`, `days[]` or a plain
 * `digest` — laid onto `body`, Laravel's own bracket convention read the
 * other way round.
 *
 * ⚠️ A JSON BODY HAS NO BRACKET SYNTAX. `$request->input('notify')` reads a
 * BRACKETED FIELD NAME NESTED — `form.append('notify[assigned][email]', …)`
 * is how a real `<form>`/`FormData` post always meant "put this under
 * `notify.assigned.email`" — but a JSON body has no such convention: sending
 * the literal string `"notify[assigned][email]"` as a top-level key answers
 * `input('notify')` with `null`, and every bracketed field this product has
 * (`Notifications.tsx`'s matrix) turns itself off on every desktop save
 * while `useSettingsForm` still reports `ok: true`. `[]` is `toFormData()`'s
 * own array convention and stays a push, never a nested `{}`.
 */
function assignBracketed(body: Record<string, unknown>, key: string, value: unknown): void {
  if (key.endsWith('[]')) {
    ((body[key.slice(0, -2)] ??= []) as unknown[]).push(value);
    return;
  }
  const [, base, bracketsStr] = key.match(/^([^[\]]+)((?:\[[^[\]]*\])+)$/) ?? [];
  if (base === undefined) { body[key] = value; return; }
  const path = [...bracketsStr.matchAll(/\[([^[\]]*)\]/g)].map(m => m[1]);
  let node = (body[base] ??= {}) as Record<string, unknown>;
  for (const segment of path.slice(0, -1)) node = (node[segment] ??= {}) as Record<string, unknown>;
  node[path[path.length - 1]] = value;
}

/**
 * `useSettingsForm`'s sender over that transport: `/api/v1` + the web path and
 * query (A0 answers a mirror's save as JSON there) — never the action's host,
 * whatever it names. The form's fields become a JSON body, bracketed names
 * nested (`assignBracketed`'s own docblock), `name[]` entries an array. Every
 * send is a write, so it carries an idempotency key, as the photo upload does.
 */
export function bearerSender(transport: Transport): (action: string, form: FormData | Record<string, unknown>) => ReturnType<SettingsSender> {
  return async (action, form) => {
    // A plain object is already the JSON body (A4's workspace writes send
    // booleans, arrays and maps, which a `FormData` would flatten to strings).
    let body: Record<string, unknown> = {};
    if (form instanceof FormData) for (const [key, value] of form.entries()) assignBracketed(body, key, value);
    else body = form;
    const url = new URL(action, DESKTOP_BASE_URL);
    const answer = await transport({
      method: 'POST',
      path: url.pathname.startsWith('/api/v1/') ? url.pathname : `/api/v1${url.pathname}`,
      query: url.search ? Object.fromEntries(url.searchParams) : undefined,
      headers: { Accept: 'application/json', [IDEMPOTENCY_HEADER]: crypto.randomUUID() },
      body,
    });
    // `useSettingsForm` says a 403 (and a body that is not JSON) by this line alone.
    const statusText = answer.status === 403 ? t('desktop_settings_read_only') : t('settings_save_failed');
    return { status: answer.status, statusText, json: async () => {
      // The transport hands back a body that is not JSON as its raw text: that is `fetch`'s throw here.
      if (typeof answer.body !== 'object' || answer.body === null) throw new SyntaxError('not JSON');
      return answer.body;
    } };
  };
}

const FLASH_STATUSES: readonly FlashStatus[] = ['primary', 'success', 'warning', 'danger'];

/**
 * Every mirrored tab's `onAnswer` — H1 of the A3 review. The SERVER'S OWN
 * sentence and tone, never a fixed "Saved"/"Could not save" that throws away
 * a throttled refresh's `status: 'warning'` and its own wording (`Focus.tsx`'s
 * `answer.message` already carries one on the web). Only a network failure or
 * a body with no message at all falls back to a fixed sentence, and only an
 * unrecognised status word falls back to `ok ? 'success' : 'danger'`.
 */
export function flashAnswer(answer: SettingsAnswer): void {
  const status = typeof answer.status === 'string' && FLASH_STATUSES.includes(answer.status as FlashStatus)
    ? (answer.status as FlashStatus)
    : (answer.ok ? 'success' : 'danger');
  flash(answer.message ?? (answer.ok ? t('saved') : t('settings_save_failed')), status);
}

/** `web/settings/Host.tsx`'s own. */
const FOCUSABLE = 'a[href], button:not([disabled]), textarea, input:not([disabled]), select, [tabindex]:not([tabindex="-1"])';

/**
 * ⚠️ A MODAL OVER THE PAGE, AS THE WEB'S IS (S0 of `dev-docs/2026-09-25-
 * desktop-os-integration.md`): the web's Tier A `SettingsDialog` inside
 * `web/settings/Host.tsx`'s two classes, with Host's own open sequence —
 * focus in, Escape and a backdrop press close, Tab stays inside, everything
 * else on `<body>` inert, and focus back on the opener once that is released.
 * Mounted only while open, so the mount IS the open. Host itself is not
 * reused: it reads the web's `open` store and mounts `Dialog.tsx`, Inertia's
 * container.
 */
export function Settings({ tab, onTab, online, panes, onClose, onWorkspace, personal = false, closing = false }: {
  tab: SettingsTab;
  onTab(tab: SettingsTab): void;
  online: boolean;
  panes: Record<SettingsTab, ReactNode>;
  onClose(): void;
  closing?: boolean;
  /** A search hit on a workspace page — the web's page entries (`TasksSettingsIndex`). Absent: none offered. */
  onWorkspace?(tab: WorkspaceTab): void;
  /** The workspace a hit opens is the reader's personal one: no People or Teams pages to find. */
  personal?: boolean;
}) {
  const styles = useWorkStyles();
  const backdrop = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const opener = document.activeElement;
    const box = overlay.current!;
    box.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKeyDown(event: KeyboardEvent): void {
      // ⚠️ IN CAPTURE, AND ONLY FOR A KEY LANDING IN THE BOX (or on nothing). RNW's
      // `TextInput` stops every keydown it sees (`handleKeyDown`'s "#612"), and the
      // rail's search box is what takes focus on open, so a bubbling listener never
      // heard Escape there. A dialog drawn over this one (a confirm, a prompt) holds
      // the focus, so its key is left to it.
      if (event.key === 'Escape') {
        if (event.target !== document.body && !box.contains(event.target as Node)) return;
        // ⚠️ AN OPEN POPUP (ZonePicker's listbox) CLAIMS ITS OWN ESCAPE FIRST.
        // `ZonePicker.tsx`'s input carries `aria-expanded="true"` while its
        // list is open and closes only the list on Escape; without this
        // guard the capture-phase listener here beat it to the key and
        // closed the whole modal — losing an unsaved Profile edit — before
        // the input's own handler ever ran. A second Escape, with the list
        // already shut, finds no such element and closes the modal.
        if ((event.target as Element | null)?.closest?.('[aria-expanded="true"]')) return;
        event.preventDefault();
        // Stops Habits'/ReleasePanel's own document-capture Escape listeners
        // underneath this modal from also firing on the same keystroke.
        event.stopImmediatePropagation();
        close.current();
        return;
      }
      if (event.key !== 'Tab') return;
      // Offline, a mirrored pane's stale values sit under `inert` (this
      // file's own `stale` prop below) — jsdom does not implement `inert`'s
      // focus blocking, but a real browser refuses to focus anything inside
      // it, so the trap must not name one of those elements `first`/`last`.
      const focusable = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(el => !el.closest('[inert]'));
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
    document.addEventListener('keydown', onKeyDown, true);
    const inerted = sweepInert(backdrop.current);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.body.style.overflow = overflow;
      // After the release, as Host.tsx's own note says: an inert opener takes no focus.
      releaseInert(inerted);
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  const tabs: SettingsRailTab[] = RAIL.map(row => ({
    key: row.key, section: row.section, label: row.label(), title: row.label(), dateline: row.dateline?.() ?? null,
    icon: <i className={row.icon} aria-hidden="true" />,
  }));
  const index: SearchEntry[] = [
    ...tabs.map(row => ({ kind: 'tab' as const, tab: row.key, label: row.label, hint: '', where: '' })),
    ...(onWorkspace ? WORKSPACE_PAGES.filter(row => !personal || (row.key !== 'people' && row.key !== 'teams')).map(row => ({ kind: 'page' as const, href: row.key, label: row.label(), hint: '', where: t('desktop_settings_workspace') })) : []),
  ];
  const select = (key: string) => {
    const row = RAIL.find(one => one.key === key);
    if (!row) return;
    if (row.web) void openUrl(`${DESKTOP_BASE_URL}${row.web}`).catch(() => undefined);
    else onTab(row.key as SettingsTab);
  };
  const stale = !online && MIRRORED.has(tab);
  const title = settingsTitle(tab);

  return createPortal(
    <div className={`piju-settings-backdrop${closing ? ' is-closing' : ''}`} ref={backdrop} {...{ [OVERLAY_ATTR]: '' }}
      onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="piju-settings-overlay" role="dialog" aria-modal="true" aria-label={title} ref={overlay} data-testid="desktop-settings">
        <SettingsDialog
          sections={[
            { key: 'account', label: t('desktop_settings_section_account') },
            { key: 'preferences', label: t('desktop_settings_section_preferences') },
            { key: 'connections', label: t('desktop_settings_section_connections') },
          ]}
          tabs={tabs}
          current={tab}
          index={index}
          head={{ title, dateline: tabs.find(row => row.key === tab)?.dateline ?? null }}
          state="ready"
          labels={{
            searchLabel: t('desktop_settings_search_label'), searchPlaceholder: t('desktop_settings_search_placeholder'),
            noHits: t('desktop_settings_search_none'), close: t('close'), openInPage: t('open_in_page'),
            loading: t('loading'), failed: t('load_failed'), retry: t('desktop_retry'),
            // Never drawn: the window is never narrower than `tauri.conf.json`'s 960px minimum.
            back: '',
          }}
          icons={{
            close: <i className="fas fa-xmark" aria-hidden="true" />,
            search: <i className="fas fa-magnifying-glass" aria-hidden="true" />,
          }}
          onSelect={select}
          onOpenPage={href => onWorkspace?.(href as WorkspaceTab)}
          onClose={onClose}
          onRetry={() => undefined}
          testID="settings"
        >
          {stale && <Text role="status" style={styles.text}>{t('mobile_needs_connection')}</Text>}
          <div inert={stale} aria-disabled={stale || undefined} style={stale ? { opacity: 0.5 } : undefined} data-settings-pane={tab}>
            {panes[tab]}
          </div>
        </SettingsDialog>
      </div>
    </div>,
    document.body,
  );
}
