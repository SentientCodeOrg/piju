/**
 * The Calendars tab's Tier B container: the transport, the clipboard, the
 * links, and one `useSettingsForm` per form on screen.
 *
 * ⚠️ EVERY WRITE IS `useSettingsForm`'s `fetch`, NEVER `useForm` AND NEVER
 * `router.post` — dev-docs/2026-09-05-react-settings-dialog.md §3.3. An
 * Inertia post carries `X-Inertia`, which `App\Http\Requests\FormRequest::
 * wantsJsonFailure()` reads first to force a redirect-back: right for a screen
 * with an Inertia app around it, wrong for the same container drawn inside a
 * dialog on a Blade page, where there is none.
 *
 * ⚠️ EXCEPT THE TWO THAT CAN NEVER BE A FETCH. Google's consent screen is a
 * CROSS-ORIGIN redirect and `fetch` follows a 302 silently, so Connect and
 * Reconnect are plain links this container renders outside the write path —
 * and `callback()` comes back as a whole page for the same reason from the
 * other side. `webcal://` and "Add to Google Calendar" are links for the
 * ordinary reason. All four are Tier B nodes handed to the Tier A view.
 *
 * ⚠️ ONE HOOK PER FORM MEANS ONE COMPONENT PER ROW. A rename-plus-two-switches
 * form exists once per feed and once per subscription, and a hook cannot be
 * called inside a `.map()`; `FeedRow` and `SubscriptionRow` below are that map
 * turned into components, each rendering the Tier A card. Nothing about the
 * markup moves out of Tier A.
 *
 * ⚠️ THE SECTION IS A MOVE, NOT A TAB. Only the section on screen is built by
 * the server, so switching one is a real request: the Inertia screen hands
 * `onSection` down (a `router.get`), and inside the dialog — which has no
 * router and whose own loader cannot be reached from here — this container
 * re-fetches the tab's own JSON with `?section=…`. The same re-fetch redraws
 * the section after any write that landed, which is what the `section` extra
 * on every one of the three controllers' `back()` helpers is for.
 *
 * ⚠️ THREE DESKTOP PORTS, EVERY ONE OPTIONAL — A3 of dev-docs/2026-09-24-
 * desktop-settings-and-language.md. Absent, this container is exactly what it
 * was: the page's own `fetch` for the section GET (`pageReader` below) and
 * for every `useSettingsForm` write, and a real `<a href>` for webcal, "Add to
 * Google Calendar" and Google connect/reconnect. The desktop's host
 * (`apps/desktop/src/screens/SettingsCalendarFeeds.tsx`) passes `sender`
 * (`bearerSender`, A1) into every one of the ten `useSettingsForm` calls
 * below, `reader` so the section switch goes through the bearer GET instead
 * of a same-origin `fetch`, and `openUrl` so every link opens in the real
 * browser instead of navigating the Tauri window.
 *
 * ⚠️ FEED CREATE AND REGENERATE HAVE NO `/api/v1` MIRROR — A3's server half
 * (`fa52d7cc`) deliberately did not add one, alongside Google connect, which
 * never had one. `openUrl` being present is exactly the signal that this host
 * cannot POST either action, so both open the tab's own web page there
 * instead of submitting — the same "finish this one in the browser" shape
 * `SettingsEmail.tsx`'s regenerate row already uses for a different reason.
 * Every OTHER write here (rename, toggles, revoke; every subscription action;
 * Google's calendar choice, refresh and disconnect) IS mirrored, so `sender`
 * alone is enough for those.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';

import {
  CalendarFeedsView,
  FeedCard,
  SubscriptionCard,
  type CalendarLabels,
  type CalendarSectionTab,
} from '@piju/ui/components/settings/CalendarFeedsView';
import { useSettingsForm, type SettingsAnswer, type SettingsSender } from '../useSettingsForm';
import { t } from '../../t';

/** The tab key `TasksNavigation::groups()['account']` gives this surface. */
const TAB = 'account-calendar-feeds';
const PATH = '/account/calendar-feeds';

// ------------------------------------------------------- the server's shape

export interface CalendarFeedRow {
  id: number;
  name: string;
  summary: string;
  /** Absent on a bearer read (A3, server) — `api.*` never sends an address. */
  url?: string;
  webcal?: string;
  googleUrl?: string;
  includeCompleted: boolean;
  includeTimeBlocks: boolean;
  updateUrl: string;
  regenerateUrl: string;
  deleteUrl: string;
}

export interface CalendarFeedsFeedsProps {
  intro: string;
  securityNote: string;
  empty: string;
  addressLabel: string;
  subscribeHint: string;
  subscribeLabel: string;
  googleLabel: string;
  nameLabel: string;
  includeCompletedLabel: string;
  timeBlocksLabel: string;
  timeBlocksHint: string;
  timeBlocksAvailable: boolean;
  regenerateLabel: string;
  regenerateHint: string;
  revokeLabel: string;
  revokeConfirm: string;
  atLimit: boolean;
  limitReached: string;
  rows: CalendarFeedRow[];
  create: {
    heading: string;
    action: string;
    kindLabel: string;
    kinds: { value: string; label: string }[];
    scopeLabel: string;
    scopes: { value: string; label: string }[];
    spaceLabel: string;
    spaces: { value: string; label: string }[];
    namePlaceholder: string;
    nameHint: string;
    includeCompletedHint: string;
    submitLabel: string;
  } | null;
}

export interface CalendarSubscriptionRow {
  id: number;
  name: string;
  host: string | null;
  hostNote: string | null;
  colour: string | null;
  isShown: boolean;
  error: string | null;
  synced: string;
  updateUrl: string;
  refreshUrl: string;
  deleteUrl: string;
}

export interface CalendarSubscribeProps {
  intro: string;
  securityNote: string;
  empty: string;
  autoNote: string;
  nameLabel: string;
  colourLabel: string;
  colours: string[];
  shownLabel: string;
  shownHint: string;
  refreshLabel: string;
  deleteLabel: string;
  deleteConfirm: string;
  atLimit: boolean;
  limitReached: string;
  rows: CalendarSubscriptionRow[];
  create: {
    heading: string;
    action: string;
    urlLabel: string;
    urlPlaceholder: string;
    urlHint: string;
    nameLabel: string;
    nameHint: string;
    whereToFind: string;
    submitLabel: string;
  } | null;
}

export interface CalendarGoogleCalendarRow {
  id: number;
  name: string;
  colour: string | null;
  isShown: boolean;
  tag: string | null;
}

export interface CalendarGoogleAccountRow {
  id: number;
  email: string;
  summary: string | null;
  usable: boolean;
  reconnectNeeded: string | null;
  error: string | null;
  calendars: CalendarGoogleCalendarRow[];
}

export interface CalendarGoogleProps {
  heading: string;
  anchor: string;
  intro: string;
  configured: boolean;
  notConfigured: string | null;
  connectUrl: string;
  connectLabel: string;
  addLabel: string;
  reconnectLabel: string;
  atLimit: boolean;
  atLimitNote: string | null;
  accounts: CalendarGoogleAccountRow[];
  calendarsLabel: string;
  calendarsHint: string;
  calendarsSave: string;
  calendarsAction: string;
  autoNote: string;
  refreshLabel: string;
  refreshAction: string;
  disconnectLabel: string;
  disconnectConfirm: string;
  disconnectAction: string;
  revokeNote: string;
}

/** Everything `CalendarFeedController::show()` puts in `$props`. */
export interface CalendarFeedsProps {
  title: string;
  dateline: string;
  url: string;
  bodyClass: string;
  flash: { message: string; type: string } | null;
  section: string;
  sections: { key: string; label: string; icon: string }[];
  labels: CalendarLabels;
  feeds: CalendarFeedsFeedsProps | null;
  subscribe: CalendarSubscribeProps | null;
  google: CalendarGoogleProps | null;
}

export interface CalendarFeedsContainerProps {
  /** The tab's JSON props. `unknown` is the registry's contract; narrowed here. */
  props: unknown;
  onAnswer: (answer: SettingsAnswer) => void;
  /**
   * How a section switch is made when the host can make one itself. The
   * Inertia screen passes a `router.get`; the dialog passes nothing and this
   * container re-fetches its own JSON instead.
   */
  onSection?: (section: string) => void;
  /** An anchor from the settings index — `CalendarFeedsView.HIGHLIGHTS`. */
  highlight?: string;
  /** Absent: every `useSettingsForm` below sends through the page's own `fetch`. The desktop's bearer transport, A3 — see the class docblock. */
  sender?: SettingsSender;
  /** Absent: this container's own `fetch(PATH + '?section=')` (`pageReader`). The desktop's bearer GET, A3. */
  reader?: (section: string) => Promise<CalendarFeedsProps | undefined>;
  /** Absent: every link below is a real `<a href>`. Present (the desktop, A3): every link, and the two unmirrored writes, open through this instead. */
  openUrl?: (url: string) => void;
}

/** The page's own section GET — see the class docblock's note on `reader`. */
async function pageReader(section: string): Promise<CalendarFeedsProps | undefined> {
  const response = await fetch(`${PATH}?section=${encodeURIComponent(section)}`, {
    headers: { 'X-Tasks-Panel': '1', 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' },
    credentials: 'same-origin',
  });

  if (!response.ok) return undefined;

  return (await response.json()) as CalendarFeedsProps;
}

// ------------------------------------------------------------------- leaves

/** The clipboard is DOM, so it lives here and the view only swaps a label. */
function useCopy(): { copied: boolean; copy: (value: string) => void } {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(
    () => () => {
      if (timer.current !== undefined) clearTimeout(timer.current);
    },
    []
  );

  const copy = useCallback((value: string): void => {
    // ⚠️ A REFUSED CLIPBOARD LEAVES THE LABEL ALONE. The address is on screen,
    // selectable and read-only — which is the whole reason the Blade's input
    // was `readonly` rather than `disabled` — so there is always a way to take
    // it by hand; a "could not copy" sentence would need a string this batch
    // may not add.
    const clipboard = navigator.clipboard;

    if (clipboard === undefined) return;

    clipboard
      .writeText(value)
      .then(() => {
        setCopied(true);

        if (timer.current !== undefined) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => undefined);
  }, []);

  return { copied, copy };
}

interface FeedRowProps {
  row: CalendarFeedRow;
  feeds: CalendarFeedsFeedsProps;
  labels: CalendarLabels;
  onAnswer: (answer: SettingsAnswer) => void;
  sender?: SettingsSender;
  openUrl?: (url: string) => void;
}

function FeedRow({ row, feeds, labels, onAnswer, sender, openUrl }: FeedRowProps): React.ReactElement {
  const { copied, copy } = useCopy();
  const [confirming, setConfirming] = useState(false);
  const hasAddress = row.url !== undefined && row.webcal !== undefined && row.googleUrl !== undefined;

  const save = useSettingsForm({
    tab: `${TAB}:feed:${row.id}`,
    initial: {
      name: row.name,
      include_completed: row.includeCompleted,
      include_time_blocks: row.includeTimeBlocks,
    },
    action: row.updateUrl,
    onAnswer,
    send: sender,
  });

  const regenerate = useSettingsForm({
    tab: `${TAB}:feed:${row.id}:regenerate`,
    initial: {},
    action: row.regenerateUrl,
    onAnswer,
    send: sender,
  });

  const revoke = useSettingsForm({
    tab: `${TAB}:feed:${row.id}:revoke`,
    initial: {},
    action: row.deleteUrl,
    onAnswer,
    send: sender,
  });

  return (
    <FeedCard
      name={row.name}
      summary={row.summary}
      addressLabel={feeds.addressLabel}
      url={hasAddress ? row.url : undefined}
      subscribeHint={feeds.subscribeHint}
      links={
        !hasAddress ? undefined : openUrl === undefined ? (
          <>
            <a className="nl-btn nl-btn-primary nl-btn-sm" href={row.webcal}>
              <i className="fas fa-square-plus" aria-hidden="true" />
              {feeds.subscribeLabel}
            </a>
            <a
              className="nl-btn nl-btn-ghost nl-btn-sm"
              href={row.googleUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <i className="fab fa-google" aria-hidden="true" />
              {feeds.googleLabel}
            </a>
          </>
        ) : (
          <>
            <button type="button" className="nl-btn nl-btn-primary nl-btn-sm" onClick={() => openUrl(row.webcal as string)}>
              <i className="fas fa-square-plus" aria-hidden="true" />
              {feeds.subscribeLabel}
            </button>
            <button type="button" className="nl-btn nl-btn-ghost nl-btn-sm" onClick={() => openUrl(row.googleUrl as string)}>
              <i className="fab fa-google" aria-hidden="true" />
              {feeds.googleLabel}
            </button>
          </>
        )
      }
      // ⚠️ L7 OF THE A3 REVIEW: ONLY WHEN `openUrl` IS PRESENT. `hasAddress` is
      // false only on a bearer read, which only ever happens with `openUrl`
      // supplied alongside it — but that coupling is implicit, and a stray web
      // caller with no address and no `openUrl` must never get a button whose
      // `onClick` does nothing when pressed.
      browserFallback={
        hasAddress || openUrl === undefined ? undefined : (
          <button type="button" className="nl-btn nl-btn-ghost nl-btn-sm" data-testid={`calendar-feed-${row.id}-browser-fallback`} onClick={() => openUrl(PATH)}>
            <i className="fas fa-arrow-up-right-from-square" aria-hidden="true" />
            {t('desktop_settings_calendars_show_in_browser')}
          </button>
        )
      }
      copyLabel={labels.copy}
      copiedLabel={labels.copied}
      copied={copied}
      onCopy={hasAddress ? () => copy(row.url as string) : undefined}
      nameLabel={feeds.nameLabel}
      includeCompletedLabel={feeds.includeCompletedLabel}
      timeBlocksLabel={feeds.timeBlocksLabel}
      timeBlocksHint={feeds.timeBlocksHint}
      timeBlocksAvailable={feeds.timeBlocksAvailable}
      values={save.values}
      errors={save.errors}
      onName={(next) => save.setData('name', next)}
      onIncludeCompleted={(next) => save.setData('include_completed', next)}
      onIncludeTimeBlocks={(next) => save.setData('include_time_blocks', next)}
      saveLabel={labels.save}
      onSave={() => void save.submit()}
      processing={save.processing}
      // ⚠️ THE TRAILING ARROW IS THE ONLY MARK THAT THIS BUTTON LEAVES THE APP
      // — L7 of the A3 review. `Button.label` is plain text (no icon slot), so
      // a locale-neutral "↗" stands in for one; it costs no new translation.
      regenerateLabel={openUrl === undefined ? feeds.regenerateLabel : `${feeds.regenerateLabel} ↗`}
      regenerateHint={feeds.regenerateHint}
      // ⚠️ NO `/api/v1` MIRROR FOR REGENERATE (A3's server half never added
      // one) — `openUrl`'s presence is the desktop signal, and the button
      // opens the web tab there instead of posting a write this host cannot
      // make.
      onRegenerate={() => (openUrl !== undefined ? openUrl(PATH) : void regenerate.submit())}
      revokeLabel={feeds.revokeLabel}
      revokeConfirm={feeds.revokeConfirm}
      confirmTitle={labels.confirmTitle}
      confirmCancel={labels.confirmCancel}
      confirming={confirming}
      onAskRevoke={() => setConfirming(true)}
      onRevoke={() => {
        setConfirming(false);
        void revoke.submit();
      }}
      onCancelRevoke={() => setConfirming(false)}
      testID={`calendar-feed-${row.id}`}
    />
  );
}

interface SubscriptionRowProps {
  row: CalendarSubscriptionRow;
  subscribe: CalendarSubscribeProps;
  labels: CalendarLabels;
  onAnswer: (answer: SettingsAnswer) => void;
  sender?: SettingsSender;
}

/** Every subscription action is mirrored on `/api/v1` (A3's server half) — `sender` alone is enough here, no `openUrl` branch. */
function SubscriptionRow({ row, subscribe, labels, onAnswer, sender }: SubscriptionRowProps): React.ReactElement {
  const [confirming, setConfirming] = useState(false);

  const save = useSettingsForm({
    tab: `${TAB}:sub:${row.id}`,
    initial: { name: row.name, color: row.colour ?? '', is_shown: row.isShown },
    action: row.updateUrl,
    onAnswer,
    send: sender,
  });

  const refresh = useSettingsForm({
    tab: `${TAB}:sub:${row.id}:refresh`,
    initial: {},
    action: row.refreshUrl,
    onAnswer,
    send: sender,
  });

  const remove = useSettingsForm({
    tab: `${TAB}:sub:${row.id}:delete`,
    initial: {},
    action: row.deleteUrl,
    onAnswer,
    send: sender,
  });

  return (
    <SubscriptionCard
      name={row.name}
      host={row.host}
      hostNote={row.hostNote}
      synced={row.synced}
      error={row.error}
      nameLabel={subscribe.nameLabel}
      colourLabel={subscribe.colourLabel}
      colours={subscribe.colours}
      shownLabel={subscribe.shownLabel}
      shownHint={subscribe.shownHint}
      values={save.values}
      errors={save.errors}
      onName={(next) => save.setData('name', next)}
      onColour={(next) => save.setData('color', next)}
      onShown={(next) => save.setData('is_shown', next)}
      saveLabel={labels.save}
      onSave={() => void save.submit()}
      processing={save.processing}
      refreshLabel={subscribe.refreshLabel}
      onRefresh={() => void refresh.submit()}
      deleteLabel={subscribe.deleteLabel}
      deleteConfirm={subscribe.deleteConfirm}
      confirmTitle={labels.confirmTitle}
      confirmCancel={labels.confirmCancel}
      confirming={confirming}
      onAskDelete={() => setConfirming(true)}
      onDelete={() => {
        setConfirming(false);
        void remove.submit();
      }}
      onCancelDelete={() => setConfirming(false)}
      testID={`calendar-subscription-${row.id}`}
    />
  );
}

// ---------------------------------------------------------------- container

export default function CalendarFeeds({
  props,
  onAnswer,
  onSection,
  highlight,
  sender,
  reader,
  openUrl,
}: CalendarFeedsContainerProps): React.ReactElement | null {
  const incoming = props as CalendarFeedsProps | null;

  const [data, setData] = useState<CalendarFeedsProps | null>(incoming);
  const [resetKey, setResetKey] = useState(0);
  // ⚠️ PER-ACCOUNT BUSY STATE, NOT THE HOOK'S SINGLE `processing`. One
  // `useSettingsForm` serves every account's refresh (and every account's
  // disconnect) because a hook cannot be called inside a `.map()` — the id
  // travelling in `submit(extra)`'s FormData is exactly why — so which
  // account is mid-flight has to live here instead.
  //
  // ⚠️ A SET OF IDS, NOT ONE. Two accounts can be mid-refresh at once — press
  // Refresh on account 1 while account 2 is still in flight — and a single
  // `number | null` let the second press overwrite the first's id, so
  // whichever request's `.finally()` landed first cleared BOTH buttons' busy
  // state, re-enabling one whose own request was still running. Every update
  // below replaces the set rather than mutating it, the way React state
  // should change.
  const [refreshingIds, setRefreshingIds] = useState<ReadonlySet<number>>(() => new Set());
  const [confirmingId, setConfirmingId] = useState<number | null>(null);

  // The host handed down a fresh payload (an Inertia visit, or the dialog
  // loading this tab again). Its own fetches below replace `data` without
  // touching this identity, so they do not fight.
  useEffect(() => {
    setData(incoming);
  }, [incoming]);

  /** Re-read one section of this tab, as JSON, on either host. */
  const reload = useCallback((section: string): void => {
    (reader ?? pageReader)(section)
      .then((payload) => {
        // ⚠️ THE SHAPE IS CHECKED BEFORE IT IS DRAWN. A tab payload always
        // names its three sections; anything else — an error page that
        // happened to parse, a proxy's own JSON — would blank the pane rather
        // than leave the reader looking at what was already there.
        if (payload === undefined || !Array.isArray(payload.sections)) return;

        setData(payload);
        setResetKey((was) => was + 1);
      })
      .catch(() => undefined);
  }, [reader]);

  const current = data?.section ?? 'feeds';

  /**
   * ⚠️ THE SECTION IN THE ANSWER, NOT THE ONE ON SCREEN. Each of the three
   * controllers' `back()` helpers names the panel its write belongs to —
   * `feeds`, `subscribe`, `google` — so a save made from the Google section
   * redraws the Google section rather than the tab's default.
   */
  const answer = useCallback(
    (a: SettingsAnswer): void => {
      onAnswer(a);

      if (a.ok) reload(typeof a.section === 'string' ? a.section : current);
    },
    [onAnswer, reload, current]
  );

  const handleSection = useCallback(
    (section: string): void => {
      if (onSection !== undefined) {
        onSection(section);

        return;
      }

      reload(section);
    },
    [onSection, reload]
  );

  const feeds = data?.feeds ?? null;
  const subscribe = data?.subscribe ?? null;
  const google = data?.google ?? null;

  const createFeed = useSettingsForm({
    tab: `${TAB}:new-feed`,
    initial: {
      kind: 'mine',
      scope: feeds?.create?.scopes[0]?.value ?? 'all',
      space_id: feeds?.create?.spaces[0]?.value ?? '',
      name: '',
      include_completed: false,
      // ⚠️ OFF, ALWAYS. A block goes out OPAQUE, so this is a change to what
      // somebody's published week says about them — never a default.
      include_time_blocks: false,
    },
    action: feeds?.create?.action ?? PATH,
    onAnswer: answer,
    // ⚠️ NOT `sender` — there is no `/api/v1` mirror for `store` (A3's server
    // half never added one), so passing it would have this 404 through the
    // bearer transport instead of the page's own `fetch`. `onSubmit` below
    // never calls `.submit()` when `openUrl` is present, which is what makes
    // that moot in practice; left off anyway so a future call site cannot
    // wire it back in by habit.
  });

  const createSub = useSettingsForm({
    tab: `${TAB}:new-subscription`,
    initial: { url: '', name: '' },
    action: subscribe?.create?.action ?? '/account/calendar-subscriptions',
    onAnswer: answer,
    send: sender,
  });

  const googleCalendars = useSettingsForm({
    tab: `${TAB}:google-calendars`,
    initial: { calendars: [] as number[] },
    action: google?.calendarsAction ?? '/account/google-calendar/calendars',
    onAnswer: answer,
    send: sender,
  });

  const googleRefresh = useSettingsForm({
    tab: `${TAB}:google-refresh`,
    initial: {},
    action: google?.refreshAction ?? '/account/google-calendar/refresh',
    onAnswer: answer,
    send: sender,
  });

  const googleDisconnect = useSettingsForm({
    tab: `${TAB}:google-disconnect`,
    initial: {},
    action: google?.disconnectAction ?? '/account/google-calendar/disconnect',
    onAnswer: answer,
    send: sender,
  });

  // The switches start where the server says they are, and are re-seeded
  // whenever a fresh payload arrives (a save, a section switch, a visit).
  // ⚠️ FLATTENED ACROSS EVERY ACCOUNT. `shown` is one flat list for the whole
  // section (decision 5) — the calendar ids it carries are already unique
  // across accounts, so there is nothing account-shaped left to preserve here.
  const seededFor = useRef<CalendarGoogleProps | null>(null);
  const setCalendars = googleCalendars.setData;

  useEffect(() => {
    if (google === null || seededFor.current === google) return;

    seededFor.current = google;
    setCalendars(
      'calendars',
      google.accounts
        .flatMap((account) => account.calendars)
        .filter((calendar) => calendar.isShown)
        .map((calendar) => calendar.id)
    );
  }, [google, setCalendars]);

  /**
   * Refresh and disconnect both carry `account` in the POST body, never the
   * path — contract decision 4 — because `useSettingsForm` binds one `action`
   * per hook and a hook cannot be called inside the accounts `.map()`.
   */
  const onRefresh = useCallback(
    (accountId: number): void => {
      setRefreshingIds((was) => new Set(was).add(accountId));

      const extra = new FormData();
      extra.append('account', String(accountId));

      void googleRefresh.submit(extra).finally(() =>
        setRefreshingIds((was) => {
          if (!was.has(accountId)) return was;

          const next = new Set(was);
          next.delete(accountId);

          return next;
        })
      );
    },
    [googleRefresh]
  );

  const isRefreshing = useCallback((accountId: number): boolean => refreshingIds.has(accountId), [refreshingIds]);

  const onAskDisconnect = useCallback((accountId: number): void => setConfirmingId(accountId), []);
  const onCancelDisconnect = useCallback((): void => setConfirmingId(null), []);

  const onDisconnect = useCallback(
    (accountId: number): void => {
      setConfirmingId(null);

      const extra = new FormData();
      extra.append('account', String(accountId));

      void googleDisconnect.submit(extra);
    },
    [googleDisconnect]
  );

  if (data === null) return null;

  const sections: CalendarSectionTab[] = data.sections.map((tab) => ({
    key: tab.key,
    label: tab.label,
    icon: <i className={tab.icon} aria-hidden="true" />,
  }));

  const shown = googleCalendars.values.calendars;

  return (
    <CalendarFeedsView
      section={current}
      sections={sections}
      labels={data.labels}
      onSection={handleSection}
      highlight={highlight}
      feeds={
        feeds === null
          ? null
          : {
              intro: feeds.intro,
              securityNote: feeds.securityNote,
              empty: feeds.empty,
              atLimit: feeds.atLimit,
              limitReached: feeds.limitReached,
              cards: feeds.rows.map((row) => (
                <FeedRow key={row.id} row={row} feeds={feeds} labels={data.labels} onAnswer={answer} sender={sender} openUrl={openUrl} />
              )),
              create:
                feeds.create === null
                  ? null
                  : {
                      heading: feeds.create.heading,
                      kindLabel: feeds.create.kindLabel,
                      kinds: feeds.create.kinds,
                      scopeLabel: feeds.create.scopeLabel,
                      scopes: feeds.create.scopes,
                      spaceLabel: feeds.create.spaceLabel,
                      spaces: feeds.create.spaces,
                      nameLabel: feeds.nameLabel,
                      namePlaceholder: feeds.create.namePlaceholder,
                      nameHint: feeds.create.nameHint,
                      includeCompletedLabel: feeds.includeCompletedLabel,
                      includeCompletedHint: feeds.create.includeCompletedHint,
                      timeBlocksLabel: feeds.timeBlocksLabel,
                      timeBlocksHint: feeds.timeBlocksHint,
                      timeBlocksAvailable: feeds.timeBlocksAvailable,
                      // See `FeedRow`'s own `regenerateLabel` for why this is a plain-text arrow rather than an icon.
                      submitLabel: openUrl === undefined ? feeds.create.submitLabel : `${feeds.create.submitLabel} ↗`,
                      values: createFeed.values,
                      errors: createFeed.errors,
                      onKind: (next) => createFeed.setData('kind', next),
                      onScope: (next) => createFeed.setData('scope', next),
                      onSpace: (next) => createFeed.setData('space_id', next),
                      onName: (next) => createFeed.setData('name', next),
                      onIncludeCompleted: (next) => createFeed.setData('include_completed', next),
                      onIncludeTimeBlocks: (next) => createFeed.setData('include_time_blocks', next),
                      // ⚠️ NO `/api/v1` MIRROR FOR `store` EITHER — see
                      // `createFeed`'s own `useSettingsForm` call above.
                      // `openUrl`'s presence is the desktop signal; there,
                      // Submit opens the tab's own web page instead of
                      // posting a write this host cannot make.
                      onSubmit: () => {
                        if (openUrl !== undefined) { openUrl(PATH); return; }

                        void createFeed.submit().then((a) => {
                          if (a.ok) createFeed.reset();
                        });
                      },
                      processing: createFeed.processing,
                      resetKey,
                    },
            }
      }
      subscribe={
        subscribe === null
          ? null
          : {
              intro: subscribe.intro,
              securityNote: subscribe.securityNote,
              empty: subscribe.empty,
              autoNote: subscribe.autoNote,
              atLimit: subscribe.atLimit,
              limitReached: subscribe.limitReached,
              cards: subscribe.rows.map((row) => (
                <SubscriptionRow
                  key={row.id}
                  row={row}
                  subscribe={subscribe}
                  labels={data.labels}
                  onAnswer={answer}
                  sender={sender}
                />
              )),
              create:
                subscribe.create === null
                  ? null
                  : {
                      heading: subscribe.create.heading,
                      urlLabel: subscribe.create.urlLabel,
                      urlPlaceholder: subscribe.create.urlPlaceholder,
                      urlHint: subscribe.create.urlHint,
                      nameLabel: subscribe.create.nameLabel,
                      nameHint: subscribe.create.nameHint,
                      whereToFind: subscribe.create.whereToFind,
                      submitLabel: subscribe.create.submitLabel,
                      values: createSub.values,
                      errors: createSub.errors,
                      onUrl: (next) => createSub.setData('url', next),
                      onName: (next) => createSub.setData('name', next),
                      onSubmit: () => {
                        void createSub.submit().then((a) => {
                          // ⚠️ CLEARED THE MOMENT IT LANDS, WHATEVER ELSE
                          // HAPPENS. The value is a bearer credential; leaving
                          // it in a module-level draft after it has been stored
                          // is the one place this container could keep one.
                          if (a.ok) createSub.reset();
                        });
                      },
                      processing: createSub.processing,
                      resetKey,
                    },
            }
      }
      google={
        google === null
          ? null
          : {
              heading: google.heading,
              anchor: google.anchor,
              intro: google.intro,
              configured: google.configured,
              notConfigured: google.notConfigured,
              // ⚠️ THE SAME LINK FOR EVERY ACCOUNT. There is one `connectUrl`
              // — Google's own callback resolves which email came back and
              // the service decides whether that adds a row or updates one in
              // place (contract decision 1), so "reconnect this one" and
              // "link another" both start at the identical consent screen.
              //
              // ⚠️ THE WORDS ARE NOT THE SAME, THOUGH. The first connect and
              // the fourth are the same address and a different sentence, and
              // "Link another Google account" over an empty section names an
              // "other" account the reader does not have.
              // ⚠️ A REAL `<a>` ON THE WEB; A `PRESSABLE` VIA `openUrl` ON THE
              // DESKTOP (A3). Google's own consent screen is a cross-origin
              // redirect either way — connect and reconnect were never a
              // `useSettingsForm` write to begin with — so the only change
              // here is what the click does, never what the button says.
              //
              // ⚠️ M2 OF THE A3 REVIEW: A WARNING, NOT THE BEARER-BOUND DEVICE
              // FLOW. This consent screen is a BROWSER session — it binds
              // whichever PiJu account the reader's own browser happens to be
              // signed into, which need not be this desktop account. The phone
              // avoids exactly this with `GoogleCalendarDeviceController`
              // (`connect`/`finish`, bound to the device's own bearer token);
              // wiring the same flow into the desktop needs an app-global
              // deep-link consumer for `piju://google-connected` alongside the
              // one `session.ts` already runs for sign-in, and this pass had no
              // way to exercise a real browser-and-deep-link round trip to
              // verify it. Warning instead, until that lands.
              connect:
                openUrl === undefined ? (
                  <a className="nl-btn nl-btn-primary nl-btn-sm" href={google.connectUrl}>
                    <i className="fab fa-google" aria-hidden="true" />
                    {google.accounts.length === 0 ? google.connectLabel : google.addLabel}
                  </a>
                ) : (
                  <div className="nl-stack" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span className="nl-hint">{t('desktop_settings_calendars_google_connect_warning', { app: 'PiJu' })}</span>
                    <button type="button" className="nl-btn nl-btn-primary nl-btn-sm" onClick={() => openUrl(google.connectUrl)}>
                      <i className="fab fa-google" aria-hidden="true" />
                      {google.accounts.length === 0 ? google.connectLabel : google.addLabel}
                    </button>
                  </div>
                ),
              reconnect: (accountId: number) => {
                const account = google.accounts.find((one) => one.id === accountId);
                const label = account === undefined ? google.reconnectLabel : `${google.reconnectLabel} ${account.email}`;

                return openUrl === undefined ? (
                  <a
                    className="nl-btn nl-btn-ghost nl-btn-sm"
                    href={google.connectUrl}
                    aria-label={label}
                  >
                    <i className="fab fa-google" aria-hidden="true" />
                    {google.reconnectLabel}
                  </a>
                ) : (
                  <button
                    type="button"
                    className="nl-btn nl-btn-ghost nl-btn-sm"
                    onClick={() => openUrl(google.connectUrl)}
                    aria-label={label}
                  >
                    <i className="fab fa-google" aria-hidden="true" />
                    {google.reconnectLabel}
                  </button>
                );
              },
              accounts: google.accounts,
              atLimit: google.atLimit,
              atLimitNote: google.atLimitNote,
              calendarsLabel: google.calendarsLabel,
              calendarsHint: google.calendarsHint,
              calendarsSave: google.calendarsSave,
              shown,
              onToggleCalendar: (id, next) =>
                googleCalendars.setData(
                  'calendars',
                  next ? [...shown, id] : shown.filter((one) => one !== id)
                ),
              onSaveCalendars: () => void googleCalendars.submit(),
              savingCalendars: googleCalendars.processing,
              autoNote: google.autoNote,
              refreshLabel: google.refreshLabel,
              onRefresh,
              isRefreshing,
              disconnectLabel: google.disconnectLabel,
              disconnectConfirm: google.disconnectConfirm,
              confirmingId,
              onAskDisconnect,
              onDisconnect,
              onCancelDisconnect,
              revokeNote: google.revokeNote,
            }
      }
    />
  );
}
