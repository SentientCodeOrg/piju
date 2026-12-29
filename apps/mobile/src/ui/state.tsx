/**
 * What the whole app knows: a database, a pairing, and today.
 *
 * ⚠️ THE SCREENS RE-QUERY; NOTHING IS MIRRORED INTO REACT STATE. The store is
 * the truth and it is already on this device — a second copy in a reducer is a
 * second thing to invalidate, and the first write it misses is a card that does
 * not change under the thumb that just tapped it. So every write bumps
 * {@link App.revision} and every screen reads its view model again. On a phone
 * holding a capture-and-triage store that is a handful of milliseconds against
 * a class of bug that is very hard to see.
 *
 * ⚠️ AND A SYNC IS NEVER ON THE PATH OF A TAP. Writes land in the queue and
 * draw immediately; the drain follows on its own. Nothing on any screen waits
 * for the network, which is the property the whole client exists to have.
 *
 * ⚠️ SYNCING IS THE APP'S JOB AND NOT THE READER'S. Nobody presses a button in
 * Todoist, Asana or TickTick, and a product that asks somebody to remember to
 * save is a product that will one day lose their work because they forgot.
 * Four things start one — {@link SYNC_AFTER_WRITE_MS} after a write settles,
 * whenever the app comes back to the foreground, every
 * {@link SYNC_EVERY_MS} while it is in front, and at the moment the queue's own
 * backoff says a held write may be tried again. The button on the Sync screen
 * stays, because a screen about the network with nothing to press on it reads
 * as broken, but it is a shortcut rather than the mechanism.
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Appearance, AppState, useColorScheme, View } from 'react-native';

import {
  applyPalette, colour, DEFAULT_ACCENT, type Density, type TextSize, type ThemeChoice,
} from './theme';
import { useOSHighContrast } from './highContrast';
import { setStoredReduceMotion } from './reduceMotion';
import { deviceClock, type Clock } from '@piju/core/when/clock';
import { setDateLocale } from '@piju/core/when/format';
import { forgetPairing, loadPairing, readPairingLink, savePairing, type Pairing } from '../session/secure';
import {
  answerCode, authUrlFor, exchange, mailCode, pkce, readAuthCode, signIn, type NeedsCode,
} from '../session/signin';
import { httpTransport, publicTransport } from '@piju/core/wire/transport';
import * as WebBrowser from 'expo-web-browser';
import { nextAttemptAt, queuedProfilePreferences } from '@piju/core/store/queue';
import {
  clearUnsentLook, forgetEverything, holdUnsentLook, rememberAppearance, rememberMe, storedAppearance,
  storedMe, storedWorkspaces, unsentLook,
} from '@piju/core/store/store';
import { drawNotificationsInForeground, enablePush, reportPush } from './push';
import { cancelReminders, planReminders, reportReminders } from './reminder-notify';
import { syncFocusNotifications } from './focus-notify';
import { reconcileRun, saveProfilePreferences, type ProfilePreferenceEdits } from '@piju/core/actions/write';
import { focusLabels } from '@piju/ui/focus-labels';
import { scheduleLabels } from '@piju/ui/schedule-labels';
import { sync } from '@piju/core/sync/sync';
import { chooseAppearance } from '@piju/core/wire/appearance';
import { prefetchCalendarFeed } from '@piju/core/wire/calendarFeed';
import type { Db } from '@piju/core/store/db';
import type { Transport } from '@piju/core/wire/types';
import { AUTH_BASE_URL, DEFAULT_BASE_URL, appClient, deviceLabel, deviceLanguage, deviceRandomBytes, deviceSha256, deviceTimezone, forgetCachedPhotos, keychain, openStore } from './platform';
import { strings, deviceLocale, setNativeLocale } from './strings';
import { setAiConsentAsker } from '@piju/core/wire/aiConsent';
import { askAiConsent } from './aiConsent';
import { profileLocale, withProfileLocale, type ProfileRegion } from '../session/locale';
import { isoDayOf, profile, saveProfile, type TimeFormat, type WeekStart } from '@piju/core/wire/profile';
import { learnSuggestions } from '@piju/core/view/suggest';
import { resolveClock } from '@piju/core/when/format';
import { phoneEdits } from './follow-the-phone';
import { forgetImages } from './editor/images';
import { configureLive } from './live/socket';
import { confirmationAware, createSignOutGate, EmailUnconfirmed, signOutDevice } from '../session/runtime';
// ⚠️ STATIC AND SAFE — unlike `backgroundTask.ts` below, this file names no
// native module (see its own docblock), so importing it here does not drag
// `expo-task-manager` into every test that renders `AppProvider`.
import { syncRunning, syncSettled, withSyncLock } from '../session/backgroundSync';

/**
 * ⚠️ DYNAMIC, NOT A STATIC IMPORT. `../session/backgroundTask` names
 * `expo-task-manager`/`expo-background-task`, which throw at module load off
 * a real Expo runtime (no `__DEV__`) — a static import here would drag that
 * into every test that renders `AppProvider`. Best-effort either way: a phone
 * that cannot schedule background work still works with the app open.
 */
// ⚠️ `typeof __DEV__` GUARDED, UNLIKE `syncNow`'s OWN `if (__DEV__)` BELOW.
// Those never reach a real device off-Metro (a plain-Node test never drives
// them there); THIS path is the dynamic import's own failure mode and DOES
// run under vitest, off-Metro, where the bare global does not exist at all.
const warnBackgroundSync = (error: unknown): void => {
  if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn('[backgroundSync]', error);
};

const backgroundSync = {
  register: () => {
    void import('../session/backgroundTask').then((mod) => mod.registerBackgroundSync()).catch(warnBackgroundSync);
  },
  unregister: () => {
    void import('../session/backgroundTask').then((mod) => mod.unregisterBackgroundSync()).catch(warnBackgroundSync);
  },
};

export interface App {
  db: Db;
  clock: Clock;
  today: string;
  pairing: Pairing | null;
  /** Explicit language for shared views, available on an offline restart. */
  locale: string;
  /**
   * The reader's first day of the week, as an ISO weekday (1|6|7) —
   * `dev-docs/2026-09-25-week-start-and-time-format.md` §6/D6. Pass to every
   * calendar grid and date picker; Plan, week close, Home "done this week",
   * stats and habits stay ISO Monday (D13) and never read this.
   */
  first: 1 | 6 | 7;
  /**
   * The reader's resolved clock, `24h` or `12h` — plan D3/D6/D9. Named
   * `clockFormat` rather than `clock` because {@link App.clock} already is
   * the `Clock` that answers "what time is it"; this is "how a time is
   * drawn". Re-resolves on its own the moment {@link App.locale} changes
   * (`auto` follows the language), offline included.
   */
  clockFormat: '24h' | '12h';
  /** The two stored choices behind {@link App.first} and {@link App.clockFormat}; `auto` is only here. */
  weekStart: WeekStart;
  timeFormat: TimeFormat;
  /** The language tags the server last said it accepts; undefined before the first read. */
  languages: string[] | undefined;
  /**
   * Queue language / region / zone edits as one `profile.preferences` command
   * and draw the language, week and clock at once — offline included.
   *
   * ⚠️ A SERVER ANSWER NEVER OVERWRITES WHAT IS STILL QUEUED (the revert trap,
   * `dev-docs/2026-10-04-offline-profile-preferences.md` §4): the profile
   * reads are dropped while the queue holds the command, and one is repeated
   * once it has drained, so a refusal brings the server's values back.
   */
  savePreferences: (edits: ProfilePreferenceEdits & { weekStart?: WeekStart; timeFormat?: TimeFormat }) => Promise<void>;
  /** Bumped by every write and every sync. Screens read it as "ask again". */
  revision: number;
  /**
   * Whether this account is in more than one workspace.
   *
   * ⚠️ HELD HERE RATHER THAN ASKED PER ROW, WHICH IS WHY IT IS ON THE CONTEXT
   * AND NOT A HOOK. Every card, every board header and the composer's "lands
   * on" wants the answer, and a list is two hundred rows — a `useView` inside
   * `TaskRow` would be two hundred queries against a one-row table on the JS
   * thread, every redraw. It changes only when the workspace list is
   * reconciled, which is once a sync.
   *
   * ⚠️ AND IT IS FALSE UNTIL THE FIRST READ ANSWERS, ON PURPOSE. Drawing the
   * workspace and then removing it is worse than the other way round: the line
   * that appears is the one somebody reads, and a header that reflows a beat
   * after it is drawn reads as a bug.
   */
  manyWorkspaces: boolean;
  /** The reader's own person id, or `null` until it is read — lists that are all theirs hide their own face by it. */
  me: number | null;
  touch(): void;
  syncing: boolean;
  /** The last thing that went wrong, in words a reader can act on. */
  trouble: string | null;
  confirmationEmail: string | null;
  /**
   * Whether the last attempt reached the server at all.
   *
   * ⚠️ THIS IS "THE SERVER DID NOT ANSWER", NOT "THE RADIO IS OFF", and the
   * difference is why there is no `expo-network` in this client. What a reader
   * needs to know is whether their work is going anywhere, and a phone showing
   * four bars behind a hotel captive portal, or on a wifi with no route out,
   * is offline in every sense this app has an opinion about. The transport
   * already answers exactly that question — it throws only when nothing came
   * back — so the honest signal is the one we already had.
   *
   * ⚠️ AND IT IS FALSE UNTIL SOMETHING HAS ACTUALLY FAILED. A bar drawn on a
   * launch that has not finished its first sync accuses the network of
   * something it has not done yet.
   */
  offline: boolean;
  /** When the last sync finished, successfully or not. */
  syncedAt: number | null;
  syncNow(): Promise<void>;
  /**
   * A pull that STARTS after this call — waiting out one already running.
   *
   * ⚠️ `syncNow` RETURNS AT ONCE WHILE ANOTHER RUN IS IN FLIGHT, and that run
   * began before the server made whatever the caller is waiting to see.
   */
  syncAfter(): Promise<void>;
  /**
   * The transport this pairing speaks through, or null while there is none.
   *
   * ⚠️ EXPOSED FOR THE FEW CALLS THAT ARE NOT SYNCING. Everything about tasks
   * goes through the store and the queue and never touches the network from a
   * screen — that rule is what makes the whole app work with no signal. An
   * account read and an attachment upload are the exceptions by nature: neither
   * has a queue, a `base` map or a replay story, and both are meaningless
   * offline. Reaching for this from anything about a TASK is the mistake it is
   * worth naming here.
   */
  transport: Transport | null;

  /**
   * The look, as this device last heard it — the row the web's Appearance tab
   * writes, mirrored locally so the app opens dark rather than flashing white
   * and correcting itself.
   */
  look: {
    theme: ThemeChoice; accent: string; highContrast: boolean;
    density: Density; muteColours: boolean; reduceMotion: boolean; textSize: TextSize;
    pureBlack: boolean;
  };
  /**
   * Choose a theme, an accent, or any mix of the eight fields.
   *
   * ⚠️ IT REPAINTS BEFORE IT ASKS THE SERVER, and the write is best-effort. A
   * theme is not work: nothing is lost if the PATCH never lands, the next sync
   * brings the server's answer back, and a switch that waited for a round trip
   * would be a switch that does nothing in a lift.
   */
  setLook(wanted: {
    theme?: ThemeChoice; accent?: string; highContrast?: boolean;
    density?: Density; muteColours?: boolean; reduceMotion?: boolean; textSize?: TextSize;
    pureBlack?: boolean;
  }): Promise<void>;

  // ------------------------------------------------------------- signing in
  /**
   * Where this app SIGNS IN. The build's own address, always.
   *
   * ⚠️ NOT WHERE THE ACCOUNT LIVES — that is {@link serverUrl}, and the two
   * differ for every phone paired by QR against another deployment. Anything
   * that speaks to the signed-in account (an upload, a file's bytes, a link
   * into the web app) wants the pairing's address; only the sign-in doors,
   * which run before there is a pairing, want this one.
   */
  baseUrl: string;
  /**
   * Where this phone's account lives: the pairing's address, or the build's
   * own until there is one.
   *
   * ⚠️ THE BUG THIS EXISTS TO PREVENT WAS SILENT ON THE ONLY SERVER MOST
   * PEOPLE USE. A phone paired against a local or self-hosted deployment sent
   * its uploads and its attachment fetches to `web.piju.app` with a token that
   * server has never issued — a 401 or a 404 about a file that was never
   * missing — while every phone paired against the product itself worked,
   * because the two addresses happened to be the same string.
   */
  serverUrl: string;
  /** The second factor, while one stands between a password and a token. */
  awaiting: NeedsCode | null;
  signInWithPassword(email: string, password: string): Promise<void>;
  answerTwoFactor(code: string, recovery?: boolean): Promise<void>;
  mailTwoFactorCode(): Promise<void>;
  /** Google or Apple, through the system browser. Never an id_token in here. */
  signInWith(provider: string): Promise<void>;
  /** The same browser door, asking the page to lead with the passkey. */
  signInWithPasskey(): Promise<void>;
  /** The other door: a `piju://pair?…` link, scanned or pasted. */
  pair(link: string): Promise<void>;
  unpair(): Promise<void>;
}

/**
 * ⚠️ A DEBOUNCE, NOT A DELAY. A swipe down a list is five writes in two
 * seconds, and one batch of five is one round trip where five batches are five
 * — under the same idempotency rules either way, but on a phone's radio the
 * difference is real. Each write pushes the send out again; the burst settles,
 * then it goes.
 */
export const SYNC_AFTER_WRITE_MS = 1_500;

/**
 * ⚠️ FIVE MINUTES, WHICH IS A POLLING INTERVAL AND SAYS SO. Phase 6's push is
 * what makes an inbound change arrive at once; until then this is the ceiling
 * on how stale a foregrounded phone can be, and it is deliberately not thirty
 * seconds — a pull per workspace per interval is a request somebody's data plan
 * pays for, and nothing on these screens is worth that.
 */
export const SYNC_EVERY_MS = 300_000;

/**
 * ⚠️ HOW OFTEN A PHONE THAT GOT NO ANSWER ASKS AGAIN, and it is twenty seconds
 * rather than five minutes because the offline bar is on screen while it waits.
 * This is not a second polling interval: it runs only while {@link App.offline}
 * is true and the app is in front, and the first answer ends it.
 */
export const OFFLINE_RETRY_MS = 20_000;

const Context = createContext<App | null>(null);

export function useApp(): App {
  const app = useContext(Context);

  if (!app) {
    throw new Error('useApp outside AppProvider.');
  }

  return app;
}

// The first AI send asks for the person's yes (App Store 5.1.2(i)) — `aiConsent.ts`.
setAiConsentAsker(askAiConsent);

export function AppProvider({ children }: { children: React.ReactNode }): React.ReactElement | null {
  const [db, setDb] = useState<Db | null>(null);
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [locale, setLocale] = useState(() => deviceLocale(deviceLanguage()));
  const [weekStart, setWeekStart] = useState<WeekStart>('monday');
  const [timeFormat, setTimeFormat] = useState<TimeFormat>('auto');
  const [languages, setLanguages] = useState<string[] | undefined>(undefined);
  const languagesNow = useRef<string[] | undefined>(undefined);
  // ⚠️ RE-RESOLVED FROM THE TWO STORED CHOICES, NEVER STORED ITSELF — plan
  // D6/D9. `clockFormat` follows `locale` the moment a language switch lands,
  // offline included, exactly like the server's own `RegionPreference::clock()`.
  const first = useMemo(() => isoDayOf(weekStart), [weekStart]);
  const clockFormat = useMemo(() => resolveClock(timeFormat, locale), [timeFormat, locale]);
  // Before children render, so the cards a screen builds in this pass already speak the account's language.
  setDateLocale(locale);
  setNativeLocale(locale);
  const localeWrites = useRef<Promise<void>>(Promise.resolve());
  const currentPairing = useRef<Pairing | null>(null);
  currentPairing.current = pairing;
  /**
   * ⚠️ FINDING 6: A SCREEN ALREADY OPEN DOES NOT REDRAW ON ITS OWN. `useView`
   * re-runs only on `[app.revision, app.today, ...deps]` — `setWeekStart`/
   * `setTimeFormat` below change what a NEW render reads, but an open
   * `DrawerSheet` or `HomeScreen` widget keeps whatever it already fetched
   * until something bumps `revision`. This ref is the "did it actually
   * change" comparison a stale closure over `weekStart`/`timeFormat` could
   * not make safely (the transport below is memoised on `[pairing, store]`
   * alone); `remember` below bumps `revision` — never `touch()`, which also
   * signals "something was WRITTEN" and would start a needless sync on every
   * ordinary profile read.
   */
  const currentRegion = useRef({ locale: 'en', weekStart: 'monday' as WeekStart, timeFormat: 'auto' as TimeFormat });
  const [revision, setRevision] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  const clock = useMemo(() => deviceClock(), []);
  const [today, setToday] = useState(() => clock.today());
  const store = useKeychain();

  const [syncedAt, setSyncedAt] = useState<number | null>(null);
  const [wrote, setWrote] = useState(0);
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null);
  const signingOut = useRef(false);
  const signOutGate = useRef(createSignOutGate()).current;
  const syncDone = useRef<(() => void)[]>([]);
  const [manyWorkspaces, setManyWorkspaces] = useState(false);
  const [me, setMe] = useState<number | null>(null);
  const [look, setLookState] = useState<{
    theme: ThemeChoice; accent: string; highContrast: boolean;
    density: Density; muteColours: boolean; reduceMotion: boolean; textSize: TextSize;
    pureBlack: boolean;
  }>({
    theme: 'system',
    accent: DEFAULT_ACCENT,
    highContrast: false,
    density: 'comfortable',
    muteColours: false,
    reduceMotion: false,
    textSize: 'default',
    pureBlack: false,
  });

  // ⚠️ THE OS'S OWN READ, ORED WITH THE STORED SETTING BELOW — never the
  // stored setting alone, the same rule the web states for `prefers-contrast`.
  const osHighContrast = useOSHighContrast();

  // ⚠️ THE DEVICE'S OWN ANSWER, WHICH IS ONLY HALF OF "SYSTEM". `useColorScheme`
  // reports what the phone is set to; whether the app follows it is the
  // reader's choice, and `applyPalette` is where the two meet.
  const systemScheme = useColorScheme() === 'dark' ? 'dark' : 'light';

  // ⚠️ `touch()` MEANS "SOMETHING WAS WRITTEN", NOT MERELY "REDRAW". Every
  // caller of it is a write, so it is also the signal that starts a sync —
  // which is what keeps the two from drifting apart the day somebody adds a
  // screen and forgets to say so.
  const touch = useCallback(() => {
    setRevision((at) => at + 1);
    setWrote((at) => at + 1);
  }, []);

  useEffect(() => {
    let alive = true;

    void (async () => {
      const opened = await openStore();
      const held = await loadPairing(store);
      const queued = await queuedProfilePreferences(opened).then((q) => q !== null, () => false);

      // ⚠️ NO `await` BELOW: the store and the pairing must land in one render,
      // or `Shell` draws the sign-in screen in between on every cold start.
      if (alive) {
        setDb(opened);
        setLocale(held?.locale ?? (held ? 'en' : deviceLocale(deviceLanguage())));
        setWeekStart(held?.weekStart ?? 'monday');
        setTimeFormat(held?.timeFormat ?? 'auto');
        currentRegion.current = { locale: held?.locale ?? 'en', weekStart: held?.weekStart ?? 'monday', timeFormat: held?.timeFormat ?? 'auto' };
        languagesNow.current = held?.languages;
        setLanguages(held?.languages);
        // A restart with a preference still queued: whatever the server answers meanwhile is dropped, so ask again once it has drained.
        if (queued) owed.current = true;
        setPairing(held);
        if (held) {
          backgroundSync.register();
          // ⚠️ MIGRATES A PAIRING WRITTEN UNDER THE OLD, LOCKED-OUT KEYCHAIN
          // ACCESSIBILITY (`platform.ts`'s `keychain()`) — an ordinary
          // `savePairing` carries the current default, and iOS applies a
          // changed `keychainAccessible` to an item that already exists.
          // Every launch, not once, because there is nowhere durable to mark
          // "already migrated" that is not itself this same keychain entry.
          void savePairing(store, held).catch(() => {});
        }
        touch();
      }
    })();

    return () => {
      alive = false;
    };
  }, [store, touch]);

  // ⚠️ RE-ASKED ON EVERY REVISION, BECAUSE A SECOND WORKSPACE ARRIVES WITHOUT
  // A REINSTALL — that is Phase 3's own gate. A value read once at launch would
  // leave every board title ambiguous until the app was killed, on the exact
  // account the ambiguity is about.
  useEffect(() => {
    if (!db) {
      return;
    }

    let alive = true;

    void storedWorkspaces(db).then((rows) => {
      if (alive) {
        setManyWorkspaces(rows.length > 1);
      }
    });

    void storedMe(db).then((person) => {
      if (alive) {
        setMe(person?.id ?? null);
      }
    });

    return () => {
      alive = false;
    };
  }, [db, revision]);

  // ⚠️ READ ON EVERY REVISION, LIKE THE WORKSPACE COUNT — a sync is what brings
  // a look chosen at a desk, and the app must follow it without a restart.
  useEffect(() => {
    if (!db) {
      return;
    }

    let alive = true;

    void storedAppearance(db).then((held) => {
      if (alive && held) {
        setLookState({
          theme: (held.theme === 'light' || held.theme === 'dark' ? held.theme : 'system'),
          accent: held.accent,
          highContrast: held.highContrast,
          density: held.density === 'compact' ? 'compact' : 'comfortable',
          muteColours: held.muteColours,
          reduceMotion: held.reduceMotion,
          textSize: ['small', 'large', 'larger'].includes(held.textSize) ? held.textSize as TextSize : 'default',
          pureBlack: held.pureBlack,
        });
      }
    });

    return () => {
      alive = false;
    };
  }, [db, revision]);

  // ⚠️ THE ONE PLACE THE PALETTE IS SET. Everything else — a sync, a tap on the
  // Appearance screen, the phone going dark at sunset — changes one of these
  // three values and this follows.
  //
  // ⚠️ AND THE SYSTEM IS TOLD FIRST (D8): RN Modals, page sheets, alerts, menus,
  // glass and the native tab bar draw in the WINDOW's style, not this palette's.
  // `unspecified` hands the window back to the phone's own setting. Under a
  // forced theme `useColorScheme()` answers the override, so the palette and
  // the platform's materials always agree.
  useEffect(() => {
    Appearance.setColorScheme(look.theme === 'system' ? 'unspecified' : look.theme);
    // Handing the window back emits no change, so `systemScheme` still holds
    // the override for a frame: ask the window what it is now.
    applyPalette(
      look.theme, look.accent,
      look.theme === 'system' ? (Appearance.getColorScheme() === 'dark' ? 'dark' : 'light') : systemScheme,
      look.highContrast || osHighContrast ? 'high' : 'standard',
      look.density, look.textSize, look.muteColours, look.pureBlack
    );
  }, [look, systemScheme, osHighContrast]);

  // ⚠️ THE STORED HALF OF THE OR — `reduceMotion.ts`'s own module keeps the
  // OS half; this is the one place `app.look.reduceMotion` reaches it. Every
  // caller of `useReduceMotion()` reads that shared store directly, never
  // `app.look`, so a screen showing neither `useApp()` nor a rebuild would
  // otherwise never learn the account turned this on.
  useEffect(() => {
    setStoredReduceMotion(look.reduceMotion);
  }, [look.reduceMotion]);

  // ⚠️ THE DAY IS RE-ASKED, BECAUSE A PHONE IS LEFT OPEN OVERNIGHT. Every group
  // on My tasks and every "Today" on a card is computed against this string; a
  // value read once at launch turns yesterday's list into today's silently, at
  // midnight, on a screen nobody is looking at.
  useEffect(() => {
    const timer = setInterval(() => {
      const now = clock.today();

      setToday((was) => (was === now ? was : now));
    }, 60_000);

    return () => clearInterval(timer);
  }, [clock]);

  const dbNow = useRef<Db | null>(null);
  dbNow.current = db;
  /** Set when a server answer was dropped or a save queued: the next empty queue re-reads the profile. */
  const owed = useRef(false);

  const adoptRegion = useCallback((from: Pairing, region: ProfileRegion): Promise<void> => {
    localeWrites.current = localeWrites.current.catch(() => undefined).then(async () => {
      if (signingOut.current || currentPairing.current !== from) return;
      const languages = region.languages ?? languagesNow.current;

      await savePairing(store, { ...from, locale: region.locale, weekStart: region.weekStart, timeFormat: region.timeFormat, languages });
      if (!signingOut.current && currentPairing.current === from) {
        languagesNow.current = languages;
        setLanguages(languages);
        const changed = currentRegion.current.locale !== region.locale
          || currentRegion.current.weekStart !== region.weekStart
          || currentRegion.current.timeFormat !== region.timeFormat;

        currentRegion.current = { locale: region.locale, weekStart: region.weekStart, timeFormat: region.timeFormat };
        setLocale(region.locale);
        setWeekStart(region.weekStart);
        setTimeFormat(region.timeFormat);

        if (changed) {
          setRevision((at) => at + 1);
        }
      }
    });
    return localeWrites.current;
  }, [store]);

  const transport = useMemo<Transport | null>(
    () => (pairing ? withProfileLocale(
      confirmationAware(httpTransport({ baseUrl: pairing.baseUrl, token: pairing.token, client: appClient() })),
      async (region) => {
        // ⚠️ PENDING WINS: a read landing while a preference is still owed to the server would put the old value back on screen. A throw counts as pending.
        const pending = dbNow.current ? await queuedProfilePreferences(dbNow.current).then((q) => q !== null, () => true) : false;

        if (pending) {
          owed.current = true;
          return;
        }

        return adoptRegion(pairing, region);
      }
    ) : null),
    [pairing, adoptRegion]
  );

  const savePreferences = useCallback(async (edits: ProfilePreferenceEdits & { weekStart?: WeekStart; timeFormat?: TimeFormat }) => {
    const from = currentPairing.current;

    if (!db || !from) throw new Error('Not signed in.');

    await saveProfilePreferences(db, edits);
    owed.current = true;
    await adoptRegion(from, {
      locale: edits.language === undefined ? currentRegion.current.locale : profileLocale(edits.language),
      weekStart: edits.weekStart ?? currentRegion.current.weekStart,
      timeFormat: edits.timeFormat ?? currentRegion.current.timeFormat,
    });
    touch();
  }, [db, adoptRegion, touch]);

  // The live notices' socket speaks through this pairing's transport and says it is this pairing's server (`live/socket.ts`).
  useEffect(() => {
    configureLive(transport, pairing?.baseUrl);
    return () => configureLive(null);
  }, [transport, pairing?.baseUrl]);

  // Refresh once per paired session. Offline failures preserve the stored language.
  //
  // ⚠️ AND IT IS WHERE THE HANDSET'S OWN ANSWERS LAND. The Profile screen
  // offers no "follow the product" any more, on the grounds that a phone
  // follows the phone — which is a promise something has to keep. This is it:
  // a zone nobody ever chose, or one explicitly left following this device,
  // is brought into step, and so is the language of somebody who never picked
  // one. `phoneEdits` carries the whole of the reasoning, including what it
  // refuses to touch.
  //
  // ⚠️ AND A FAILURE HERE IS SILENT ON PURPOSE. This runs unasked, behind a
  // screen the reader did not open; a read-only pairing, a 422 or a tunnel
  // must not produce a message about a request nobody made.
  //
  // ⚠️ AND IT IS WHERE `identity` IS HEALED TOO — the same profile answer,
  // never a second fetch. `packages/core/sync/sync.ts`'s own directory pull
  // already writes it from `people()`'s `me`, but that is best-effort (an
  // older server without `/api/v1/people`, or a workspace whose pull hasn't
  // landed yet, skips it silently) and waits on a full sync. This mirrors the
  // desktop's `expose()` (`apps/desktop/src/session/runtime.ts`): the moment a
  // paired session has a profile answer, write it through the same writer
  // sync uses, `rememberMe` — never a second one — unless the device already
  // knows who it is. Runs once per paired session: after a fresh sign-in
  // (`pairing` changes under `held()`) and on every launch with a session
  // already held (`pairing` is set from storage before this effect first runs).
  useEffect(() => {
    if (!transport || !db) {
      return;
    }

    void profile(transport).then(async (row) => {
      if (!(await storedMe(db))) {
        await rememberMe(db, { id: row.id, name: row.name, initials: row.initials });
      }

      await learnSuggestions(db, row.quickAddSuggestions);

      const edits = phoneEdits(row, deviceTimezone(), deviceLanguage());

      // ⚠️ NOT OVER A PICK STILL QUEUED: this PATCH skips the queue, so it would land first and the queued row would then be re-read as a revert.
      if (edits && await queuedProfilePreferences(db).then((q) => q === null, () => false)) {
        await saveProfile(transport, edits);
      }
    }).catch(() => undefined);
  }, [transport, db]);

  // ⚠️ REGISTERED AFTER PAIRING AND ON EVERY LAUNCH, NEVER ONCE. Both platforms
  // reissue a push token without warning — a reinstall, an OS restore, a
  // refresh the system decides on — and the server upserts on
  // `(platform, device_token)`, so registering twice updates one row. A phone
  // that registered at pairing and never again is one that silently stops
  // ringing, months later, with nothing to look at.
  //
  // ⚠️ AND IT IS DELIBERATELY NOT AT LAUNCH. iOS shows the permission dialog
  // exactly once per install; a reader who sees it on a cold first screen,
  // before they know what the app is, says no on behalf of everybody who would
  // have said yes. There is a pairing by the time this runs, so there is
  // something to be notified about.
  useEffect(() => {
    if (!transport) {
      return;
    }

    drawNotificationsInForeground();

    // ⚠️ NOT AWAITED AND NEVER THROWN OUT OF. Notifications are an enhancement
    // to an app whose whole argument is that it works with no network; a
    // failure here must not stop a sync or reach a reader as an error.
    // Every registration carries this phone's local reminders
    // (`reminder-notify.ts`), so the server's view of them is never older.
    void (db ? reportReminders(db, (tags) => enablePush(transport, tags), true) : enablePush(transport));
  }, [transport, db]);

  // ⚠️ THE IN-FLIGHT GUARD IS A REF, NOT THE `syncing` STATE. Keeping it in the
  // dependency list would give `syncNow` a new identity on every sync, which
  // re-runs every effect below — including the interval, which would then be
  // torn down and rebuilt around each run and never actually fire on its own
  // schedule.
  const running = useRef(false);
  /** Syncs failed in a row, for the back-off below; an answer resets it. */
  const failures = useRef(0);

  const syncNow = useCallback(async () => {
    // ⚠️ `syncRunning()` TOO, NOT ONLY THE LOCAL REF — `running` is a
    // `useRef`, invisible to a background launch (`session/backgroundTask.ts`)
    // that mounts no `AppProvider`. `withSyncLock` below is what makes THIS
    // run visible back to it, and to `unpair()`'s `syncSettled()`.
    if (!db || !transport || running.current || signingOut.current || syncRunning()) {
      return;
    }

    running.current = true;
    setSyncing(true);

    try {
      const report = await withSyncLock(async () => {
        // ⚠️ BEFORE THE OUTBOX DRAINS: a reminder that rang offline is known
        // to the server before the write that arms it arrives.
        await reportReminders(db, (tags) => reportPush(transport, tags));

        // Phase P: note files (V43+) and note templates (V44+) — the phone draws both now.
        const pulled = await sync(db, transport, { random: deviceRandomBytes, noteFiles: true, noteTemplates: true });
        // And again after the plan the pull changes, if the set moved.
        const said = scheduleLabels(currentRegion.current.locale);

        await planReminders(db, { title: said.reminderTitle, channel: said.reminderChannel });
        await reportReminders(db, (tags) => reportPush(transport, tags));

        return pulled;
      });

      // ⚠️ A LAPSED CREDENTIAL IS NEWS, NOT AN ERROR. `parked` means the token
      // was refused and NOTHING was sent and nothing was lost — the queue is
      // intact and waiting for a pairing that works. Reporting it as a failure
      // would send somebody looking for the write that broke.
      // ⚠️ AND A WORKSPACE THAT REFUSES THIS DEVICE'S WRITES IS NEWS TOO. Its
      // queue is intact and goes out the moment the refusal stops, but a phone
      // that has been silently unable to save for a week is a phone somebody is
      // about to lose faith in. `parked` wins when both are true: a credential
      // that is gone entirely is the bigger fact and the one with an action.
      setTrouble(
        report.parked ? strings.credentialLapsed
          : report.refused.length > 0 ? strings.cannotWriteHere
            : null
      );
      setOffline(false);
      setConfirmationEmail(null);
      failures.current = 0;

      // Drained (or refused): the server's own language and region come back, whichever way it went.
      if (owed.current && await queuedProfilePreferences(db) === null) {
        owed.current = false;
        await profile(transport).catch(() => { owed.current = true; });
      }
      // Google / subscribed events, by month, so the calendar has them offline; not awaited, never fails the sync.
      void prefetchCalendarFeed(transport, db, clock.today()).catch(() => undefined);
    } catch (error) {
      failures.current += 1;
      if (error instanceof EmailUnconfirmed) setConfirmationEmail(error.email);
      // ⚠️ NO ANSWER IS NOT A FAULT, AND IT IS NO LONGER REPORTED AS ONE. The
      // transport throws only when nothing came back, which on a phone is an
      // ordinary condition — a lift, a tunnel, a train through a cutting — so
      // it raises the flag the offline bar reads and says nothing else. Writing
      // it into `trouble` made "you are underground" and "something is broken"
      // one sentence, in one place, in one colour, and the reader could not
      // tell which they were looking at.
      const noAnswer = error instanceof Error && error.name === 'TransportError';

      setOffline(noAnswer);

      if (!noAnswer) {
        // The reader gets the sentence below; a developer needs the cause.
        if (__DEV__) console.warn('[sync]', error);
        // ⚠️ AND ANYTHING ELSE IS SAID IN WORDS A PERSON CAN READ. `String(error)`
        // stood here, which puts `SyncError: Asked for workspace 3 and the server
        // answered for 4` in front of somebody who cannot act on it — and the
        // per-write detail is already on the Sync screen's own "Could not be
        // sent" list, which is where a failure that lost something belongs.
        setTrouble(strings.syncFailed);
      }
    } finally {
      running.current = false;
      syncDone.current.splice(0).forEach((done) => done());
      setSyncing(false);
      setSyncedAt(Date.now());
      setRevision((at) => at + 1);
    }
  }, [db, transport, clock]);

  const syncAfter = useCallback(async () => {
    const finished = () => new Promise<void>((resolve) => syncDone.current.push(resolve));

    if (running.current) await finished();
    // Another waiter may have started the next run already; it began after us too.
    if (running.current) return finished();
    await syncNow();
  }, [syncNow]);

  // The first sync after the app opens, and after a fresh pairing.
  const opened = useRef(false);

  useEffect(() => {
    if (db && transport && !opened.current) {
      opened.current = true;
      void syncNow();
    }
  }, [db, transport, syncNow]);

  // ⚠️ FOCUS'S OWN RECONCILE, AT LAUNCH, ON EVERY REVISION AND ON FOREGROUND
  // (D15). Unlike a sync this needs no transport — the run and its filing
  // rules are entirely local (`focus_run`, D12) — so it runs the moment the
  // store opens, paired or not, again every time the app comes back (below),
  // and again on every revision: `unpair()` and `forgetWorkspace` clear
  // `focus_run` directly, with no `cancelFocus` of their own, and both
  // `touch()` on their way out — this is what catches that, on the very next
  // revision, rather than waiting for a foreground that may be minutes away.
  // `syncFocusNotifications` is cheap when there is nothing left to cancel
  // (see its own docblock), which is what keeps running it on every write and
  // every sync from costing anything for the ordinary case where Focus was
  // never touched. `reconcileRun` owns the filing rules; this only asks for
  // it and syncs the notifications to whatever it answers (`focus-notify.ts`).
  const reconcileFocus = useCallback(async () => {
    if (!db) {
      return;
    }

    const at = Date.now();
    const labels = focusLabels(locale);

    try {
      const answer = await reconcileRun(db, clock, at, labels.focusTimerNote);

      await syncFocusNotifications(db, at, answer, labels, clockFormat);
    } catch {
      // A refused tx (a pull mid-write) is retried by the next revision or foreground.
    }
  }, [db, clock, locale, clockFormat]);

  useEffect(() => {
    void reconcileFocus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, revision]);

  useEffect(() => {
    const watch = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        void reconcileFocus();
      }
    });

    return () => watch.remove();
  }, [reconcileFocus]);

  // ⚠️ LOCAL REMINDERS, ON FOCUS'S TRIGGERS: every revision (each pull and
  // each local write) and every foreground. `reminder-notify.ts` diffs, so
  // an unchanged store costs a read and nothing else.
  // See dev-docs/2026-09-25-phone-local-reminders.md.
  const planLocalReminders = useCallback(() => {
    if (!db) return;

    const labels = scheduleLabels(locale);

    void planReminders(db, { title: labels.reminderTitle, channel: labels.reminderChannel });
  }, [db, locale]);

  useEffect(() => {
    planLocalReminders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, revision]);

  useEffect(() => {
    const watch = AppState.addEventListener('change', (next) => {
      if (next === 'active') planLocalReminders();
    });

    return () => watch.remove();
  }, [planLocalReminders]);

  // ⚠️ AFTER A WRITE, DEBOUNCED. Every `touch()` is a write, and a swipe down a
  // list is several in a couple of seconds; each one pushes the send out again
  // so the burst goes as one batch rather than as five.
  useEffect(() => {
    if (!transport || wrote === 0) {
      return;
    }

    const timer = setTimeout(() => void syncNow(), SYNC_AFTER_WRITE_MS);

    return () => clearTimeout(timer);
  }, [wrote, transport, syncNow]);

  // ⚠️ AND WHEN THE APP COMES BACK. A phone that has been in a pocket has
  // missed every interval below, and the moment somebody looks at it is exactly
  // when a stale list is most expensive.
  useEffect(() => {
    if (!transport) {
      return;
    }

    const watch = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        void syncNow();
      }
    });

    return () => watch.remove();
  }, [transport, syncNow]);

  // While it is in front. Phase 6's push is what replaces this.
  useEffect(() => {
    if (!transport) {
      return;
    }

    const timer = setInterval(() => {
      if (AppState.currentState === 'active') {
        void syncNow();
      }
    }, SYNC_EVERY_MS);

    return () => clearInterval(timer);
  }, [transport, syncNow]);

  // ⚠️ AND FASTER WHILE THERE IS NO ANSWER, BECAUSE THE BAR IS A CLAIM ABOUT
  // NOW. Five minutes is the right cadence for "has anything changed"; it is
  // the wrong one for "am I back", which is what somebody stepping out of a
  // lift is watching the top of the screen for — a bar that outlives the
  // condition by four minutes is a bar people learn to disbelieve. A request
  // with no route behind it fails in milliseconds and costs nothing, and this
  // stops the moment one succeeds.
  useEffect(() => {
    if (!transport || !offline) {
      return;
    }

    const timer = setInterval(() => {
      if (AppState.currentState === 'active') {
        void syncNow();
      }
    }, OFFLINE_RETRY_MS);

    return () => clearInterval(timer);
  }, [transport, offline, syncNow]);

  // ⚠️ AND AT THE MOMENT THE QUEUE'S OWN BACKOFF SAYS A HELD WRITE MAY GO
  // AGAIN. Without this a write that failed while the app was open waits for
  // the five-minute interval however short its backoff was, which makes the
  // first retry — the one most likely to succeed — the slowest.
  useEffect(() => {
    if (!db || !transport || syncing) {
      return;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    let alive = true;

    void nextAttemptAt(db).then((at) => {
      if (!alive || at === null) {
        return;
      }

      // A floor, so a queue whose head is already due cannot spin: `syncNow`
      // has just run, and anything still held is held for a reason.
      // ⚠️ AND IT DOUBLES WHILE SYNCS FAIL. A pull that throws before the
      // push leaves the head due forever, and a one-second floor then asked
      // the server for the same full page every 1.5s, measured on production.
      const floor = Math.min(300_000, 1_000 * 2 ** failures.current);
      timer = setTimeout(() => void syncNow(), Math.max(floor, at - Date.now()));
    });

    return () => {
      alive = false;

      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [db, transport, syncing, revision, syncNow]);

  const setLook = useCallback(async (wanted: {
    theme?: ThemeChoice; accent?: string; highContrast?: boolean;
    density?: Density; muteColours?: boolean; reduceMotion?: boolean; textSize?: TextSize;
    pureBlack?: boolean;
  }) => {
    // ⚠️ FOR THE SCREEN ONLY. Every optional field falls back to what this
    // device already knew so the palette does not flicker back to a default
    // on an unrelated tap — but that fallback must never reach the database
    // or the server, which is why `rememberAppearance`/`holdUnsentLook`/`sent`
    // below all read `wanted.<field>` (or `owed`'s own answer), never `next.<field>`.
    const next = {
      theme: wanted.theme ?? look.theme,
      accent: wanted.accent ?? look.accent,
      highContrast: wanted.highContrast ?? look.highContrast,
      density: wanted.density ?? look.density,
      muteColours: wanted.muteColours ?? look.muteColours,
      reduceMotion: wanted.reduceMotion ?? look.reduceMotion,
      textSize: wanted.textSize ?? look.textSize,
      pureBlack: wanted.pureBlack ?? look.pureBlack,
    };

    setLookState(next);

    if (db) {
      await rememberAppearance(db, {
        theme: next.theme, accent: next.accent, highContrast: wanted.highContrast,
        density: wanted.density, muteColours: wanted.muteColours, reduceMotion: wanted.reduceMotion, textSize: wanted.textSize,
        pureBlack: wanted.pureBlack,
      });
    }

    if (!transport) {
      // ⚠️ NOT PAIRED, SO NOTHING IS OWED. There is no server to tell, and a
      // row held now would be sent to whatever account pairs next.
      return;
    }

    // ⚠️ IF SOMETHING IS STILL OWED FROM AN EARLIER TAP, THE WHOLE LOOK GOES.
    // A theme chosen in a tunnel and an accent chosen on the platform are one
    // answer by now; sending only the accent would land it and leave the theme
    // to be undone by the ask that follows a successful send.
    const owed = db ? await unsentLook(db) : null;
    // Each field: this tap's own answer if it gave one; otherwise whatever is
    // still owed from before — never `next.<field>`, which would invent one.
    const highContrast = wanted.highContrast ?? owed?.highContrast;
    const density = wanted.density ?? owed?.density;
    const muteColours = wanted.muteColours ?? owed?.muteColours;
    const reduceMotion = wanted.reduceMotion ?? owed?.reduceMotion;
    const textSize = wanted.textSize ?? owed?.textSize;
    const pureBlack = wanted.pureBlack ?? owed?.pureBlack;
    const sent = {
      theme: owed ? next.theme : wanted.theme,
      accent: owed ? next.accent : wanted.accent,
      ...(highContrast !== undefined ? { high_contrast: highContrast } : {}),
      ...(density !== undefined ? { density } : {}),
      ...(muteColours !== undefined ? { mute_colours: muteColours } : {}),
      ...(reduceMotion !== undefined ? { reduce_motion: reduceMotion } : {}),
      ...(textSize !== undefined ? { text_size: textSize } : {}),
      ...(pureBlack !== undefined ? { pure_black: pureBlack } : {}),
    };

    try {
      await chooseAppearance(transport, sent);

      if (db) {
        await clearUnsentLook(db);
      }
    } catch (error) {
      if (error instanceof EmailUnconfirmed) setConfirmationEmail(error.email);
      // ⚠️ NO ANSWER IS HELD; A REFUSAL IS NOT. The screen is already right
      // either way. What a lost request costs is the desk not hearing about it
      // yet — and worse, the next sync answering with the desk's OLD look and
      // undoing the tap — so the choice is written down for that sync to send
      // before it asks. A 403 or a 422 would be the same answer next time, and
      // holding it would only stop the app ever following the server again.
      if (db && error instanceof Error && error.name === 'TransportError') {
        await holdUnsentLook(db, {
          theme: next.theme, accent: next.accent, highContrast, density, muteColours, reduceMotion, textSize, pureBlack,
        });
      }
    }
  }, [db, look, transport]);

  const baseUrl = DEFAULT_BASE_URL;
  const serverUrl = pairing?.baseUrl ?? DEFAULT_BASE_URL;
  const [awaiting, setAwaiting] = useState<NeedsCode | null>(null);

  const held = useCallback(async (pairing: Pairing) => {
    await signOutGate.wait();
    currentPairing.current = pairing;
    signingOut.current = false;
    await localeWrites.current.catch(() => undefined);
    setLocale(pairing.locale ?? 'en');
    setWeekStart(pairing.weekStart ?? 'monday');
    setTimeFormat(pairing.timeFormat ?? 'auto');
    languagesNow.current = pairing.languages;
    setLanguages(pairing.languages);
    currentRegion.current = { locale: pairing.locale ?? 'en', weekStart: pairing.weekStart ?? 'monday', timeFormat: pairing.timeFormat ?? 'auto' };
    const saved = await savePairing(store, pairing);
    currentPairing.current = saved;
    setPairing(saved);
    setAwaiting(null);
    opened.current = false;
    backgroundSync.register();
    touch();
  }, [store, touch, signOutGate]);

  const signInWithPassword = useCallback(async (email: string, password: string) => {
    const answer = await signIn(publicTransport({ baseUrl: AUTH_BASE_URL }), baseUrl, {
      email,
      password,
      deviceName: deviceLabel(),
    });

    if (answer.kind === 'two-factor') {
      setAwaiting(answer);

      return;
    }

    await held(answer.pairing);
  }, [baseUrl, held]);

  const answerTwoFactor = useCallback(async (code: string, recovery = false) => {
    if (!awaiting) {
      return;
    }

    const answer = await answerCode(publicTransport({ baseUrl: AUTH_BASE_URL }), baseUrl, awaiting.challenge, code, recovery);

    await held(answer.pairing);
  }, [awaiting, baseUrl, held]);

  const mailTwoFactorCode = useCallback(async () => {
    if (awaiting) {
      await mailCode(publicTransport({ baseUrl: AUTH_BASE_URL }), awaiting.challenge);
    }
  }, [awaiting, baseUrl]);

  /**
   * ⚠️ THE SYSTEM BROWSER, AND AN EPHEMERAL ONE. `preferEphemeralSession` means
   * the sheet starts with no cookies and leaves none behind, which is what keeps
   * the mobile plan's rule true — this app holds a bearer token precisely so it
   * does not hold a session cookie on the sign-in host. It also means the person
   * types their password rather than being silently signed in as whoever the
   * browser last was, which for a credential-minting flow is the right default.
   *
   * ⚠️ AND THE VERIFIER NEVER LEAVES THIS FUNCTION. Only its hash goes out; what
   * comes back on the `piju://` redirect is a code that is worth nothing without
   * the value held here.
   */
  const openSignIn = useCallback(async (door: string) => {
    const { verifier, challenge } = await pkce(deviceRandomBytes, deviceSha256);

    const answer = await WebBrowser.openAuthSessionAsync(
      `${authUrlFor(baseUrl, challenge)}${door}`,
      'piju://auth',
      { preferEphemeralSession: true }
    );

    // Dismissed, cancelled, or the sheet closed by the person. Not a failure to
    // report — they are back where they started.
    if (answer.type !== 'success') {
      return;
    }

    const traded = await exchange(
      publicTransport({ baseUrl: AUTH_BASE_URL }),
      baseUrl,
      readAuthCode(answer.url),
      verifier,
      deviceLabel()
    );

    await held(traded.pairing);
  }, [baseUrl, held]);

  /**
   * ⚠️ THE DOOR IS A QUERY, AND THE SERVER DECIDES WHAT IT MEANS. `&provider=`
   * is resolved against the slugs that deployment declares; `&hint=passkey` is
   * matched against a literal. An unknown value of either is the ordinary
   * sign-in page rather than an error, which is what lets this app ship a
   * button for a door a given server may not have.
   */
  const signInWith = useCallback(
    (provider: string) => openSignIn(`&provider=${encodeURIComponent(provider)}`),
    [openSignIn]
  );

  /**
   * ⚠️ NOT A NATIVE CEREMONY, AND THAT IS THE WHOLE SAVING. iOS runs the
   * platform's own passkey sheet inside `ASWebAuthenticationSession`, so the
   * person sees Face ID and not a web form — while the assertion is verified by
   * `PasskeyLoginController`, the one implementation this product already has.
   * The native route would want an Associated Domains entitlement, an
   * `apple-app-site-association` file, and a second pair of ceremony endpoints
   * to keep in step with the first.
   */
  const signInWithPasskey = useCallback(() => openSignIn('&hint=passkey'), [openSignIn]);

  const pair = useCallback(async (link: string) => {
    // ⚠️ THIS BUILD'S OWN ADDRESS IS THE FALLBACK, so a bare pairing code — what
    // the web now shows a person, rather than sixty characters of deep link —
    // pairs against the product. A scanned QR still carries its own address and
    // wins, which is what keeps a local run against `localhost:8100` working.
    await held(readPairingLink(link, baseUrl));
  }, [held, baseUrl]);

  const unpair = useCallback(async () => {
    try {
      await signOutGate.run(async () => {
        signingOut.current = true;
        await localeWrites.current.catch(() => undefined);
        // Finish any existing pull before erasing; new sync requests are blocked.
        if (running.current) await new Promise<void>((resolve) => syncDone.current.push(resolve));
        // ⚠️ AND A BACKGROUND ONE TOO — `running` is this `AppProvider`'s own
        // ref, invisible to a pull `session/backgroundTask.ts` started. Without
        // this a background run finishing AFTER erasure writes the wiped
        // account's rows and cursor back, and redraws the widget with them.
        await syncSettled();
        try {
          await signOutDevice(transport, async () => {
            // ⚠️ THE CACHED FACES TOO, NOT ONLY THE DATABASE. A phone re-paired
            // to a different account reuses the same numeric ids; a face left
            // on disk under one of them would draw as whoever it belonged to
            // last, on this device, under a name it no longer means.
            forgetCachedPhotos();
            forgetImages();
            // The next account must not be reminded of this one's tasks.
            await cancelReminders();

            if (db) await forgetEverything(db);
            // Again: a plan queued between the two found no reader, but one
            // already running may have scheduled before the store emptied.
            await cancelReminders();
          }, () => forgetPairing(store));
        } catch (error) {
          signingOut.current = false;
          throw error;
        }
        setPairing(null);
        setLocale(deviceLocale(deviceLanguage()));
        setWeekStart('monday');
        setTimeFormat('auto');
        currentRegion.current = { locale: 'en', weekStart: 'monday', timeFormat: 'auto' };
        languagesNow.current = undefined;
        setLanguages(undefined);
        setAwaiting(null);
        setConfirmationEmail(null);
        setTrouble(null);
        setOffline(false);
        opened.current = false;
        backgroundSync.unregister();
        touch();
      });
    } catch {
      Alert.alert(strings.signOutFailed);
    }
  }, [db, store, touch, transport, signOutGate]);

  const value = useMemo<App | null>(
    () => (db
      ? {
        db, clock, today, pairing, locale, first, clockFormat, weekStart, timeFormat, languages, savePreferences, revision, touch, syncing, trouble, confirmationEmail, offline, syncedAt, syncNow, syncAfter,
        manyWorkspaces, me, transport, look, setLook,
        baseUrl, serverUrl, awaiting, signInWithPassword, answerTwoFactor, mailTwoFactorCode,
        signInWith, signInWithPasskey, pair, unpair,
      }
      : null),
    [
      db, clock, today, pairing, locale, first, clockFormat, weekStart, timeFormat, languages, savePreferences, revision, touch, syncing, trouble, confirmationEmail, offline, syncedAt, syncNow, syncAfter, manyWorkspaces, me,
      transport, look, setLook, baseUrl, serverUrl, awaiting, signInWithPassword, answerTwoFactor, mailTwoFactorCode, signInWith, signInWithPasskey, pair, unpair,
    ]
  );

  // ⚠️ A GROUND, NOT `null`, WHILE THE FILE IS OPENING. Returning nothing
  // paints whatever the launch screen left behind, which on Android is white
  // and on iOS is the splash — a flash of a different colour on every cold
  // start, for the few milliseconds `migrate()` takes.
  if (!value) {
    return <View style={{ flex: 1, backgroundColor: colour.paper }} />;
  }

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

function useKeychain() {
  return useMemo(() => keychain(), []);
}

/**
 * Read a view model, and read it again whenever anything has been written.
 *
 * ⚠️ THE LAST ANSWER IS KEPT WHILE THE NEXT ONE IS FETCHED. Clearing it would
 * flash an empty list on every tap, which on a store this size is a flicker
 * rather than a load — the reader would see their own list disappear and come
 * back for no reason.
 */
export function useView<T>(read: (app: App) => Promise<T>, deps: readonly unknown[] = []): T | null {
  const app = useApp();
  const [value, setValue] = useState<T | null>(null);

  useEffect(() => {
    let alive = true;

    void read(app).then((answer) => {
      if (alive) {
        setValue(answer);
      }
    });

    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.revision, app.today, ...deps]);

  return value;
}
