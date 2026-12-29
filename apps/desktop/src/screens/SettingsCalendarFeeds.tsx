/**
 * Account › Calendars — A3 of `dev-docs/2026-09-24-desktop-settings-and-
 * language.md`. `CalendarFeeds.tsx` imports no Inertia, so this mounts it
 * directly (the plan's "the containers then mount unchanged") with three
 * ports: `sender` (`bearerSender`, A1) for every write the mirror answers,
 * `reader` for the section GET, and `openUrl` so webcal, "Add to Google
 * Calendar", Google connect/reconnect and the two unmirrored writes (feed
 * create, regenerate — no `/api/v1` route for either) open in the real
 * browser instead of navigating the Tauri window.
 *
 * ⚠️ ONE GET PER SECTION, CACHED PER ACCOUNT AND SECTION — `SettingsMirror.
 * tsx`'s own `held` pattern, restated here because this tab's GET takes a
 * `section` the generic mirror does not know about. Offline shows the last
 * read; `Settings.tsx`'s `MIRRORED` set is what actually greys the pane.
 *
 * ⚠️ NARROWED AGAIN ON THE WAY IN, AS AN ALLOWLIST — L3 of the A3 review.
 * `/api/v1/account/calendar-feeds` never sends a feed's `url`/`webcal`/
 * `googleUrl` (A3's server half, `fa52d7cc`), but this file does not trust
 * that by DENYING those three keys and letting everything else in a row
 * through: it lists the fields each row type is allowed to keep, so a future
 * field this file has not been told about — on any of the three row shapes,
 * not only a feed's — is dropped by default rather than reaching the screen.
 *
 * ⚠️ EVERY LINK GOES THROUGH `openLink`, WHICH REFUSES A FOREIGN ORIGIN — L1.
 * The only absolute URLs this tab is ever handed are the account's own host's
 * (a feed's address, on the rare read that carries one) or a `webcal:`/
 * `mailto:`-style scheme with no HTTP origin at all; an `http(s)` URL whose
 * origin is not `DESKTOP_BASE_URL`'s is refused rather than opened, whatever
 * produced it.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { openUrl as openInBrowser } from '@tauri-apps/plugin-opener';
import { Text, View } from '@piju/ui';
import { Button } from '@piju/ui/components/system/Button';
import type { Transport } from '@piju/core/wire/types';
import CalendarFeeds, {
  type CalendarFeedRow,
  type CalendarFeedsProps,
  type CalendarGoogleAccountRow,
  type CalendarGoogleCalendarRow,
  type CalendarSubscriptionRow,
} from '../../../../resources/js/web/settings/tabs/CalendarFeeds';
import { t } from '../../../../resources/js/lang/store.js';
import { webUrl } from '../session/session';
import { bearerSender, flashAnswer } from './Settings';

const PATH = '/account/calendar-feeds';

/** L2 of the A3 review — the only three sections `CalendarFeedController::SECTIONS` answers; anything else falls back to `feeds`. */
const SECTIONS = new Set(['feeds', 'subscribe', 'google']);

function safeSection(section: string): string {
  return SECTIONS.has(section) ? section : 'feeds';
}

/** The last section each account read, keyed `${account}:${section}` — what an offline tab shows, greyed by `Settings.tsx`. */
const held = new Map<string, CalendarFeedsProps>();

/** L4 — the section each account was last on, so a reconnect re-reads that one rather than always `feeds`. */
const lastSection = new Map<string, string>();

/** L3: one allowlist, reused for every row type below. */
function pick<T extends object, K extends keyof T>(row: T, fields: readonly K[]): Pick<T, K> {
  const out = {} as Pick<T, K>;
  for (const field of fields) out[field] = row[field];
  return out;
}

const FEED_FIELDS = ['id', 'name', 'summary', 'includeCompleted', 'includeTimeBlocks', 'updateUrl', 'regenerateUrl', 'deleteUrl'] as const satisfies readonly (keyof CalendarFeedRow)[];
const SUBSCRIPTION_FIELDS = ['id', 'name', 'host', 'hostNote', 'colour', 'isShown', 'error', 'synced', 'updateUrl', 'refreshUrl', 'deleteUrl'] as const satisfies readonly (keyof CalendarSubscriptionRow)[];
const GOOGLE_CALENDAR_FIELDS = ['id', 'name', 'colour', 'isShown', 'tag'] as const satisfies readonly (keyof CalendarGoogleCalendarRow)[];
const GOOGLE_ACCOUNT_FIELDS = ['id', 'email', 'summary', 'usable', 'reconnectNeeded', 'error', 'calendars'] as const satisfies readonly (keyof CalendarGoogleAccountRow)[];

/** Only the allowlisted keys survive, on every row of every section — see the file's own docblock. */
function narrow(body: CalendarFeedsProps): CalendarFeedsProps {
  return {
    ...body,
    feeds: body.feeds === null ? null : {
      ...body.feeds,
      rows: body.feeds.rows.map((row) => pick(row, FEED_FIELDS)),
    },
    subscribe: body.subscribe === null ? null : {
      ...body.subscribe,
      rows: body.subscribe.rows.map((row) => pick(row, SUBSCRIPTION_FIELDS)),
    },
    google: body.google === null ? null : {
      ...body.google,
      accounts: body.google.accounts.map((account) => ({
        ...pick(account, GOOGLE_ACCOUNT_FIELDS),
        calendars: account.calendars.map((calendar) => pick(calendar, GOOGLE_CALENDAR_FIELDS)),
      })),
    },
  };
}

/** L1 — a `webcal:` feed opens as given; anything else only as a page of this account's own host (`webUrl`), never `mailto:`/`javascript:` or a foreign origin. */
function openLink(url: string): void {
  const href = /^webcal:/i.test(url) ? url : webUrl(url);
  if (href !== null) void openInBrowser(href).catch(() => undefined);
}

/** Clears every account's cached section — `settingsCache.ts`'s `forgetSettings()`. */
export function forgetCalendarFeedsCache(): void {
  held.clear();
  lastSection.clear();
}

/** Test-only: the raw cached entry for `${account}:${section}` — never read by production code, only by `SettingsA3.test.tsx`'s own inspection of what `held` actually stores. */
export function peekCalendarFeedsCache(accountSection: string): CalendarFeedsProps | undefined {
  return held.get(accountSection);
}

export function SettingsCalendarFeeds({ transport, online, account, onSaved }: {
  transport: Transport; online: boolean; account: string;
  /** A write that answered `ok` — wakes sync, `SettingsMirrorTab`'s own reason: Google and subscription rows ride the offline feed too. */
  onSaved?(): void;
}) {
  const key = useCallback((section: string) => `${account}:${section}`, [account]);
  // L4: seeded from whichever section this account was last on, not always `feeds`.
  const section = useRef(lastSection.get(account) ?? 'feeds');
  const [data, setData] = useState<CalendarFeedsProps | null>(held.get(key(section.current)) ?? null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  const reader = useCallback(async (rawSection: string): Promise<CalendarFeedsProps | undefined> => {
    const wanted = safeSection(rawSection);
    const answer = await transport({ method: 'GET', path: `/api/v1${PATH}`, query: { section: wanted }, headers: { Accept: 'application/json' } });
    if (answer.status !== 200 || typeof answer.body !== 'object' || answer.body === null) throw new Error('calendar feeds read failed');
    const found = narrow(answer.body as CalendarFeedsProps);
    held.set(key(wanted), found);
    section.current = wanted;
    lastSection.set(account, wanted);
    return found;
  }, [transport, key, account]);

  useEffect(() => {
    if (!online) return undefined;
    let alive = true;
    reader(section.current).then(found => { if (alive) { setData(found ?? null); setFailed(false); } })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reader, online, retry]);

  if (data === null) {
    if (!failed) return null;
    return <View style={{ gap: 8 }} testID="calendar-feeds-failed">
      <Text role="status">{t('settings_save_failed')}</Text>
      <Button label={t('desktop_retry')} tone="ghost" onPress={() => setRetry(n => n + 1)} />
    </View>;
  }

  return <CalendarFeeds
    props={data}
    sender={bearerSender(transport)}
    reader={reader}
    openUrl={openLink}
    onAnswer={answer => {
      flashAnswer(answer);
      if (answer.ok) onSaved?.();
    }}
  />;
}
