/**
 * The settings dialog's transport and its tab registry — Tier B, feeding the
 * Tier A `SettingsDialog` from `App\Services\SettingsDialog::props()`'s own
 * shape. dev-docs/2026-09-05-react-settings-dialog.md §3.2/§3.3/§4.
 *
 * ⚠️ `icon` ARRIVES AS A FONT AWESOME CLASS STRING (`"fas fa-user"`), AND
 * TIER A'S `SettingsRailTab.icon` IS `React.ReactNode` — this batch's own
 * reconciliation note. Mapped here, once, to `<i className={tab.icon}
 * aria-hidden="true" />`; nothing downstream ever sees the raw string.
 *
 * ⚠️ ONE FETCH PER OPEN OR SELECT, NOT PER RENDER. A tab is loaded exactly
 * twice in this file's own logic: once on mount, for whatever tab
 * `capture.ts` (a later batch) or a phone's `MoreSheet` already opened before
 * this component existed, and once per `onSelect`, directly, because a
 * search hit choosing a tab this dialog is already showing — the calendar
 * tab's three panels are the case that proves it — changes the query string
 * without changing `current`, and a `useEffect` keyed on `current` alone
 * would never see that.
 *
 * ⚠️ AND NEITHER OF THOSE TWO IS A FETCH ANY MORE IF THE TAB (AT THAT QUERY)
 * IS ALREADY CACHED THIS OPEN — see `cacheRef`'s own docblock below. The
 * rule above is still "never fetch on a render this component did not ask
 * for"; the cache is what stops a re-select of a tab already shown this
 * session from asking again at all, which is the other half of "for each
 * page change the modal reloads and shrinks" (the CSS fix in
 * `settings-dialog.css` is the other half).
 *
 * ⚠️ AN UNKNOWN TAB RENDERS `Notice` RATHER THAN THROWING. `./tabs/index.ts`
 * holds all nine today, so the only way here is a blob naming a key the
 * bundle does not have — a half-deployed build, or a tab added to
 * `TasksNavigation::groups()['account']` before its container lands.
 *
 * ⚠️ `highlight` IS PASSED TO THE CONTAINER, NOT LEFT TO IT. `open.anchor` is
 * the block a settings-search hit asked for (plan §8's kept highlight), and
 * it cannot be stale here because `openSettings()` writes the tab and the
 * anchor together, in one store write — a rail click carries no anchor and
 * clears the last hit's. Four containers take this prop; five read the same
 * store themselves — both are correct, `./tabs/index.ts` says why.
 *
 * ⚠️ THE TWO DIRECTORY IMPORTS BELOW SPELL `/index` OUT, NOT AS STYLE. Both
 * `resources/js/ui/settings/` and `./tabs/` are real directories on disk;
 * `EveryViteEntryExistsTest::test_every_module_is_reached_by_some_entry`'s
 * own `candidates()` tries a bare specifier BEFORE trying it with an
 * extension, and `realpath()` happily resolves `'../../ui/settings'` to the
 * directory itself rather than failing — which the walker then tries to
 * `file_get_contents()` and gets a PHP notice for its trouble (harmless: the
 * very next candidate it tries is `.../index.ts`, which is the real file,
 * so nothing is missed — just noise in a shared test run). Bundlers resolve
 * an extensionless directory import correctly either way; spelling `/index`
 * here costs nothing and keeps that walk quiet.
 *
 * ⚠️ `paneShown` IS THIS FILE'S OWN STATE, NOT `open.ts`'S. `narrow` arrives
 * from `Host.tsx`'s `matchMedia` reading; `paneShown` says which of the Tier
 * A dialog's two halves is showing while narrow, and is kept here rather
 * than in the shared `open` store because nothing outside this component
 * needs to read it. It starts `true` (a tab is already open or about to be
 * loaded, the same moment this component mounts at all); to `false` only by
 * `onBack`, the narrow pane head's own control; and back to `true` two ways —
 * an effect keyed on `current`, for a phone's `MoreSheet`/`capture.ts`
 * calling `openSettings()` while this stays mounted, and `handleSelect`
 * below setting it directly, because a rail click or a search hit can name
 * the tab already `current` (the effect's dependency does not move, so it
 * would never fire) and a hit still has to show the pane, not only a miss.
 *
 * ⚠️ THE CONTAINER IS LAZY (`./tabs/index.ts`), AND `<Suspense>` HERE ONLY
 * EVER WAITS ON ITS CHUNK, NEVER ON THE TAB'S OWN DATA. `<SettingsDialog>`
 * (`../../ui/settings/SettingsDialog.tsx`) only renders `children` at all
 * when `state === 'ready'` — while `state` is `'loading'` or `'failed'` it
 * draws its own pane state instead and `body` below is never mounted — so by
 * the time a lazy `Container` is asked to render, `load()`'s fetch has
 * already resolved. The boundary below is only ever closing the gap between
 * "the JSON arrived" and "the tab's own JS chunk finished downloading and
 * evaluating", typically sub-frame on a warm cache and never the network
 * round trip already accounted for by `state`. Its fallback is a `Notice`
 * carrying `labels.loading` — the same component this file already renders
 * for the unknown-tab case below, and the same words `SettingsDialog`'s own
 * `state === 'loading'` branch shows — chosen over re-rendering a second,
 * nested `<SettingsDialog state="loading" .../>`: that component draws a
 * full rail and pane head of its own, and this fallback sits *inside* the
 * pane's body (`state.ready`'s `<ScrollView>{children}</ScrollView>`), where
 * a second rail would nest inside the first rather than replace it.
 *
 * ⚠️ AND THE CHUNK IS STARTED WITH THE FETCH, NOT AFTER IT. Because
 * `SettingsDialog` renders `children` only when `state === 'ready'`, a lazy
 * container is not asked to render — and its `import()` therefore not begun —
 * until the JSON has landed, which made the first open of every tab two
 * SERIAL round trips. `load()` below calls `TAB_LOADERS[tab]` (`./tabs/
 * index.ts`) in the same breath as `fetch`, so the two travel together; it is
 * the same function `lazy()` holds, so the chunk is requested once and the
 * boundary's fallback closes only whatever gap is left.
 *
 * ⚠️ `<Suspense>` CATCHES THE SUSPENSION, NOT THE REJECTION — THE CLASS
 * BELOW IS FOR THAT. A `public/build` rebuilt by a deploy rotates every
 * hashed chunk name, so a reader holding the page across one asks for a file
 * that no longer exists; `React.lazy()` rethrows that rejection during
 * render, and with nothing to catch it the throw escapes the dialog and
 * unmounts the whole Inertia app (`chrome/Shell.tsx` renders the host inside
 * the app tree). `TabChunkBoundary` reports it as this component's own
 * `state === 'failed'` instead — the pane's existing failure view, Retry
 * control and all, which is the shape the JSON fetch's own failure already
 * takes.
 *
 * ⚠️ A "PAGE" SEARCH HIT IS `router.visit` NOW, NOT A BARE `location.assign`
 * (work surfaces page 14 fix batch). `handleOpenPage`'s own docblock has the
 * reasoning; `scrollToAnchor` below is what a bare full navigation cannot do
 * for a page that is not server-rendered.
 */

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { router } from '@inertiajs/react';

import type { SearchEntry } from '@piju/core/settings/search';

import {
  SettingsDialog,
  type SettingsDialogHead,
  type SettingsDialogLabels,
  type SettingsRailSection,
  type SettingsRailTab,
} from '@piju/ui/components/settings/index';
import { Notice } from '../../ui/system/Notice';

import { applyAnswer, restoreAppearance, type SettingsAnswer } from './answers';
import { clearDraft } from './drafts';
import { closeSettings, openSettings, useSettingsOpen } from './open';
import { TABS, TAB_LOADERS } from './tabs/index';

/** One tab, as `App\Services\SettingsDialog::tabs()` serialises it. */
export interface SettingsDialogBlobTab {
  key: string;
  section: string;
  label: string;
  /** A Font Awesome class string — see this file's own docblock. */
  icon: string;
  title: string;
  dateline: string;
  path: string;
}

/** `App\Services\SettingsDialog::props()`'s whole shape. */
export interface SettingsDialogBlob {
  sections: SettingsRailSection[];
  tabs: SettingsDialogBlobTab[];
  index: SearchEntry[];
  /** The Tier A dialog's labels, plus the one only this host says. */
  labels: SettingsDialogLabels & { unavailable: string };
}

export interface DialogProps {
  settings: SettingsDialogBlob;
  host: 'blade' | 'inertia';
  /** `Host.tsx`'s own `matchMedia` reading — the phone layout. Default `false`. */
  narrow?: boolean;
  closingTab?: string | null;
}

type DialogState = 'ready' | 'loading' | 'failed';

/**
 * Every close path's own sequence, in one place — dev-docs/2026-09-05-react-
 * settings-dialog.md §8: "the restore is the HOST'S close, not the
 * container's unmount". The dialog's own close button and "open in page"
 * link (both below) call this; so does `Host.tsx`'s ESC and backdrop click,
 * so the appearance draft and the document's own attributes never disagree
 * about what should be showing between now and the next open.
 *
 * ⚠️ ONLY APPEARANCE'S OWN DRAFTS ARE CLEARED HERE — every other tab's draft
 * survives a close/reopen on purpose (`drafts.ts`'s own docblock, plan §8).
 * Appearance is the one tab whose unsaved choice is also a live, unsaved
 * preview written straight onto `<html>` (`restoreAppearance()` above puts
 * that back); its draft has to go with it, or the next open would repaint
 * the very preview this function just restored away from. `account-
 * appearance-reset` is the second form `tabs/Appearance.tsx` files its own
 * Reset button under — same live preview, same rule.
 */
export function closeAndRestore(): void {
  restoreAppearance();
  clearDraft('account-appearance');
  clearDraft('account-appearance-reset');
  closeSettings();
}

interface TabChunkBoundaryProps {
  children: React.ReactNode;
  /** `Dialog`'s own `setState('failed')`, called in the commit after a catch. */
  onError: () => void;
}

interface TabChunkBoundaryState {
  failed: boolean;
}

/**
 * The per-open cache's own key — `cacheRef`, inside `Dialog` below. `query`
 * folds in because a search hit can open a tab already showing at a
 * DIFFERENT query — the calendar tab's three panels (`?section=`) is the
 * case this file's own top docblock names — and that is a distinct view of
 * the same tab, not the same one fetched twice.
 */
function cacheKey(tab: string, query?: string): string {
  return query ? `${tab}?${query}` : tab;
}

/** How long {@link scrollToAnchor} watches for an anchor before giving up. */
const ANCHOR_SCROLL_TIMEOUT_MS = 2000;

/**
 * A "page" search hit's own anchor (`SettingsHeading`'s `id`, restored by
 * work surfaces page 14's fix batch), scrolled into view once the Inertia
 * screen that carries it has actually painted — `handleOpenPage`'s own
 * docblock says why this cannot be the browser's native fragment scroll.
 *
 * ⚠️ THE ELEMENT NEED NOT EXIST YET WHEN THIS IS CALLED. `router.visit`'s
 * `onSuccess` fires once Inertia has swapped in the new page's props; the
 * screen itself — for `/workspace`, `GeneralView`'s own tree — still has to
 * render before the id is in the document. A `MutationObserver` catches it
 * the moment it commits; `ANCHOR_SCROLL_TIMEOUT_MS` gives up rather than
 * watching forever, for an anchor that has moved or was never one a screen
 * actually draws.
 */
function scrollToAnchor(id: string): void {
  const already = document.getElementById(id);

  if (already !== null) {
    already.scrollIntoView();
    return;
  }

  const observer = new MutationObserver(() => {
    const found = document.getElementById(id);

    if (found === null) return;

    observer.disconnect();
    found.scrollIntoView();
  });

  observer.observe(document.body, { childList: true, subtree: true });

  window.setTimeout(() => observer.disconnect(), ANCHOR_SCROLL_TIMEOUT_MS);
}

/**
 * The one class component in this product, and it is a class because React
 * gives no other way — `getDerivedStateFromError` and `componentDidCatch`
 * exist only on a class, there is no `useErrorBoundary` hook, and a rejected
 * `React.lazy()` factory is thrown during render where no `try` of ours can
 * see it. It draws nothing of its own: on a catch it renders `null` and calls
 * `onError`, and the failure is then reported by the Tier A dialog's
 * `state === 'failed'` view, so the reader gets the same sentence and the
 * same Retry control a failed JSON fetch gives them.
 *
 * ⚠️ RETRY REMOUNTS IT, THROUGH A `key`. Its own `failed` flag is per
 * instance, and `Dialog`'s Retry bumps a counter in the key below so the
 * boundary — and the `<Suspense>` under it — start clean rather than
 * re-rendering a subtree this instance has already given up on. React's
 * `lazy()` caches a rejected factory for the life of the module, so a retry
 * against a chunk that is genuinely gone fails again and says so again; that
 * is the honest answer, and the reader's way out is the pane head's "open in
 * page", which is a full navigation and fetches a fresh document.
 */
class TabChunkBoundary extends React.Component<TabChunkBoundaryProps, TabChunkBoundaryState> {
  public constructor(props: TabChunkBoundaryProps) {
    super(props);

    this.state = { failed: false };
  }

  public static getDerivedStateFromError(): TabChunkBoundaryState {
    return { failed: true };
  }

  public componentDidCatch(): void {
    this.props.onError();
  }

  public render(): React.ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

export function Dialog(props: DialogProps): React.ReactElement {
  const open = useSettingsOpen();
  const current = open.tab ?? props.closingTab ?? null;

  const [state, setState] = useState<DialogState>('loading');
  const [tabProps, setTabProps] = useState<unknown>(null);
  const [paneShown, setPaneShown] = useState(true);
  // Bumped by Retry, and part of the boundary's `key` below — see
  // `TabChunkBoundary`'s own docblock.
  const [chunkAttempt, setChunkAttempt] = useState(0);

  const lastLoad = useRef<{ tab: string; query?: string } | undefined>(undefined);

  /**
   * Every tab already fetched at least once this open, by `cacheKey()` —
   * "for each page change the modal reloads" was the other half of the same
   * user report the CSS fix above answers: a re-select of a tab already
   * loaded threw its props away and re-fetched, so the pane blanked to the
   * loading notice and back on every switch, even a switch BACK.
   *
   * ⚠️ A `Map` IN A `useRef`, NOT `useState` — writing into it must never
   * itself cause a render. `setTabProps`/`setState` below are what render,
   * in the same call, for the miss (a real fetch, in `load()`) and the hit
   * (read straight back out, in `handleSelect`) alike.
   *
   * ⚠️ CLEARED ON CLOSE (the effect just below), NOT ON UNMOUNT. In
   * production `Host.tsx` unmounts this component entirely once `open.tab`
   * goes back to `null`, which would hand the next open a fresh `Map`
   * anyway — but this file's own tests mount `Dialog` directly, with no
   * `Host` to do that, and "the next open re-fetches everything" is true
   * regardless of which of the four paths closed it (the close button, ESC,
   * a backdrop click, "open in page" — `closeAndRestore`'s own docblock).
   * Keying the clear on `current` going back to `null`, below, covers all
   * four without this component needing to know which one fired.
   *
   * ⚠️ A CACHED TAB STILL RENDERS THROUGH `TabChunkBoundary`/`<Suspense>`
   * BELOW, AND A CHUNK FAILURE IS NEVER WHAT GETS CACHED. Only a `load()`
   * that reached the `.then(payload)` branch writes here — never the
   * chunk's own `TAB_LOADERS` promise, which this file already swallows
   * failures from on purpose. `body` (below) mounts the exact same
   * `Container` through the exact same boundary whether `state` turned
   * `'ready'` by a fetch or by a cache hit, so a tab whose JSON is fine but
   * whose chunk is genuinely gone still fails, and still offers Retry, the
   * second time exactly as loudly as the first.
   *
   * ⚠️ THE INVARIANT `handleAnswer` BELOW DEPENDS ON: a tab's props may
   * depend on no other tab's writes; a write that changes another tab must
   * answer `reload`.
   */
  const cacheRef = useRef<Map<string, unknown>>(new Map());

  // A tab opening or being selected shows the pane again — see this file's
  // own docblock. `onBack` (below) is the only thing that hides it.
  useEffect(() => {
    if (current !== null) setPaneShown(true);
  }, [current]);

  // The cache above is for one open of the dialog — see its own docblock.
  useEffect(() => {
    if (current === null) cacheRef.current.clear();
  }, [current]);

  const load = useCallback(
    (tab: string, query?: string): void => {
      lastLoad.current = { tab, query };

      const found = props.settings.tabs.find((candidate) => candidate.key === tab);

      if (found === undefined) {
        // Not in this reader's own permitted list — nothing to fetch; the
        // unknown-tab Notice below is what renders instead.
        setTabProps(null);
        setState('ready');

        return;
      }

      setState('loading');

      // ⚠️ THE CHUNK GOES OUT WITH THE JSON, NOT AFTER IT — this file's own
      // docblock. The rejection is swallowed here on purpose: this call is a
      // head start, and the same failure is reported properly by `lazy()`
      // when the container is rendered, through `TabChunkBoundary` below.
      // Left unhandled it would be a bare unhandled rejection in the console
      // for a failure the reader is already being told about on screen.
      void TAB_LOADERS[tab]?.().catch(() => undefined);

      const url = query ? `${found.path}?${query}` : found.path;

      fetch(url, {
        headers: {
          'X-Tasks-Panel': '1',
          'X-Requested-With': 'XMLHttpRequest',
          Accept: 'application/json',
        },
        credentials: 'same-origin',
      })
        .then((response) => {
          // ⚠️ NOT A FAILED LOAD — the session is gone; leave for `/login`
          // before anything paints as a failure, the same rule
          // `useSettingsForm.ts`'s own submit() states for a write.
          if (response.status === 401 || response.status === 419) {
            window.location.assign('/login');

            return undefined;
          }

          if (!response.ok) {
            throw new Error(`${tab}: HTTP ${response.status}`);
          }

          return response.json() as Promise<unknown>;
        })
        .then((payload) => {
          if (payload === undefined) return; // navigating to /login already

          cacheRef.current.set(cacheKey(tab, query), payload);

          // ⚠️ STALE-RESPONSE GUARD. `lastLoad` moves the instant a NEWER
          // select starts — another `load()` call, or a cache hit in
          // `handleSelect` below, both write it — so if it no longer names
          // THIS request, the dialog has already moved on to another tab (or
          // back to a cached one) while this fetch was in flight. The payload
          // is still cached above, which is always safe and lets a later
          // select of this same tab hit; only the paint is skipped, so a slow
          // Notifications fetch can never clobber a Profile the reader
          // switched to (and got instantly, from the cache) in the meantime.
          if (lastLoad.current?.tab !== tab || lastLoad.current?.query !== query) return;

          setTabProps(payload);
          setState('ready');
        })
        .catch(() => {
          // Same guard, same reason — a late rejection for an abandoned
          // request must not flip a tab that is already showing (from a
          // cache hit, or from its own successful fetch) to `'failed'`.
          if (lastLoad.current?.tab !== tab || lastLoad.current?.query !== query) return;

          setState('failed');
        });
    },
    [props.settings.tabs]
  );

  useEffect(() => {
    // Only for a tab already open when this component mounts — a rail click
    // or a search hit calls `load()` itself, directly, from `handleSelect`
    // below, in the same breath as `openSettings()`. This effect exists for
    // the tab `capture.ts` (a later batch) or a phone's `MoreSheet` opened
    // before there was a Dialog subscribed to react to it, so it runs once,
    // deliberately with no dependency on `current`.
    if (current !== null) load(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelect = (tabKey: string, opts?: { query?: string; anchor?: string }): void => {
    openSettings(tabKey, opts?.anchor);

    // ⚠️ SET DIRECTLY, NOT LEFT TO THE `current`-KEYED EFFECT ABOVE. On a
    // phone, a search hit or a rail select can name the tab already
    // `current` — the effect's dependency does not change, so it never
    // fires, and the pane (hidden by a prior `onBack`) would stay hidden
    // over a tab that just loaded or hit the cache. Both paths below still
    // need this: a hit still needs to show the pane, not only the rare miss.
    setPaneShown(true);

    const cached = cacheRef.current.get(cacheKey(tabKey, opts?.query));

    if (cached !== undefined) {
      // ⚠️ A HIT SKIPS `load()` ENTIRELY, NOT ONLY ITS `fetch`. Re-running
      // `TAB_LOADERS[tabKey]` here would cost nothing extra — the chunk is
      // already resolved (or already failing) and `import()` of the same
      // specifier returns the very same promise either way — but nothing
      // calls for it: `body` below mounts the same `Container` through the
      // same `<Suspense>` whether this tab arrived by a fetch or a cache
      // hit, and that is what would have asked for the chunk regardless.
      // `lastLoad` still needs updating, cache hit or not — it is what
      // `handleAnswer` (below) reads to know which cache entry a write just
      // answered for, and a cache hit is as much "the view now showing" as
      // a fetch is.
      lastLoad.current = { tab: tabKey, query: opts?.query };
      setTabProps(cached);
      setState('ready');

      return;
    }

    load(tabKey, opts?.query);
  };

  const handleRetry = (): void => {
    // Both halves of a tab can have failed — the JSON and the chunk — and
    // Retry is the one control for both: `load()` re-requests the JSON (and
    // re-starts the chunk beside it), and the bump remounts the boundary so
    // the container is rendered afresh rather than left in its failed state.
    setChunkAttempt((attempt) => attempt + 1);

    if (lastLoad.current !== undefined) load(lastLoad.current.tab, lastLoad.current.query);
  };

  const handleChunkFailure = useCallback((): void => setState('failed'), []);

  const handleOpenPage = (href: string): void => {
    // "Open in page" and any navigation away restore too — plan §8.
    closeAndRestore();

    // ⚠️ `#anchor` DOES NOT SCROLL ITSELF ON THE INERTIA HOST, AND THAT IS
    // WHY THIS BRANCHES (work surfaces page 14 fix batch, Half 2 of the
    // "search finds Plan but does not scroll" defect). `href` already carries
    // the anchor — `SettingsDialog::index()`'s own Half 1 puts it there,
    // exactly as the vanilla modal's `settings-modal.js:378` (deleted at
    // `8cb4aeb`) did — but a browser only scrolls to a URL fragment against
    // whatever its INITIAL response body held, and `/workspace` and its six
    // siblings are not SSR'd (`resources/js/ssr.tsx`'s own glob names `Auth`
    // screens only): a bare `location.assign` lands on a cold document whose
    // first paint has no `id="workspace-plan"` to find. `handleOpenInPage`
    // below already knows every one of these paths is an Inertia screen now
    // (`Chrome::REACT`'s own note on the `/workspace` entry, work surfaces
    // page 14) — this takes the same `router.visit` branch it does, so the
    // persistent shell survives too, and scrolls by hand once `onSuccess`
    // says the new screen is in, through `scrollToAnchor` below.
    const hashAt = href.indexOf('#');
    const path = hashAt === -1 ? href : href.slice(0, hashAt);
    const anchor = hashAt === -1 ? '' : href.slice(hashAt + 1);

    if (props.host === 'inertia') {
      router.visit(path, {
        onSuccess: () => {
          if (anchor !== '') scrollToAnchor(anchor);
        },
      });

      return;
    }

    // The Blade host has no persistent shell to protect and no live Inertia
    // router to ask — the same fallback `handleOpenInPage` takes below. Its
    // one built-in advantage stays: the browser's own fragment scroll fires
    // if the destination happens to answer with the id already in its first
    // paint.
    window.location.assign(href);
  };

  const currentTab = current !== null ? (props.settings.tabs.find((tab) => tab.key === current) ?? null) : null;

  const handleOpenInPage = (): void => {
    closeAndRestore();

    if (currentTab === null) return;

    // ⚠️ EVERY TAB PATH IS AN INERTIA SCREEN ON THE INERTIA HOST. All nine
    // `/account/*` destinations `props.settings.tabs` can carry are exactly
    // the nine entries `Chrome::REACT` lists for account
    // (`app/Services/Chrome.php`) — there is no tenth, Blade-only tab this
    // dialog serves — so a bare `location.assign` would tear the persistent
    // shell down and rebuild it from a cold document for nothing, the same
    // defect §3.4 fixed for the account menu. `router.visit` swaps just the
    // screen instead. The Blade host has no persistent shell to protect, so
    // it keeps the full navigation.
    if (props.host === 'inertia') {
      router.visit(currentTab.path);
    } else {
      window.location.assign(currentTab.path);
    }
  };

  const handleAnswer = (answer: SettingsAnswer): void => {
    applyAnswer(answer, { host: props.host, currentTab: current });

    // ⚠️ EVERY ANSWER DROPS THE CACHE, NOT ONLY `ok: true` — an `ok: false`
    // does not mean "nothing changed server-side". `useSettingsForm.ts`
    // answers `ok: false` on a rejected `fetch` (the write may have reached
    // the server and committed; only the response was lost), a body that did
    // not parse as JSON (a 500 page, a proxy's HTML), and a genuine refusal
    // alike — only the `payload.errors` branch is a guaranteed no-op, and
    // this file has no way to tell that branch apart from the other two by
    // the time it sees `answer`. The containers hold their own optimistic
    // local state between a submit and the next full re-fetch — `chosen`, a
    // spliced list — and serving stale cached props back on the next visit
    // would silently undo that; the cost of dropping unconditionally is one
    // extra re-fetch on the next select of a tab that turned out fine.
    //
    // ⚠️ EVERY KEY STARTING WITH THE TAB, NOT ONLY THE ONE QUERY THIS VIEW
    // WAS AT (`lastLoad`, kept current by both `load()` and a cache hit in
    // `handleSelect` above). `cacheKey()`'s own docblock names the reason:
    // the bare tab and a `tab?query` entry can render the identical view —
    // `CalendarFeedController::section()` defaults an absent/unknown
    // `?section=` to the same payload the bare path answers — so a write
    // from either cached entry must invalidate both, or the other is served
    // back stale from its own, untouched key.
    if (lastLoad.current !== undefined) {
      const tab = lastLoad.current.tab;

      for (const key of Array.from(cacheRef.current.keys())) {
        if (key === tab || key.startsWith(`${tab}?`)) {
          cacheRef.current.delete(key);
        }
      }
    }
  };

  const handleBack = (): void => setPaneShown(false);

  const railTabs: SettingsRailTab[] = props.settings.tabs.map((tab) => ({
    key: tab.key,
    section: tab.section,
    label: tab.label,
    icon: <i className={tab.icon} aria-hidden="true" />,
    title: tab.title,
    dateline: tab.dateline === '' ? null : tab.dateline,
  }));

  const head: SettingsDialogHead = {
    title: currentTab?.title ?? '',
    dateline: currentTab !== null && currentTab.dateline !== '' ? currentTab.dateline : null,
  };

  const Container = current !== null ? TABS[current] : undefined;

  const body =
    Container !== undefined ? (
      // ⚠️ `open.anchor` NEEDS NO `open.tab === current` GUARD HERE, and
      // adding one would be a tautology: `current` IS `open.tab` (above), so
      // the anchor this reads always belongs to the tab being drawn. The
      // guard the containers write for themselves (`open.tab === TAB` in
      // `Appearance`, `Notifications`, `Security`) is a real one — a
      // container knows only its OWN key and is also mounted by a screen.
      //
      // The Suspense boundary is this file's own docblock, above: `Container`
      // is one of `./tabs/index.ts`'s nine lazy entries, and the fallback
      // only ever shows for the chunk load, never the fetch above.
      // The boundary is keyed by the tab AND by the retry counter, so both a
      // switch to another tab and a Retry on this one start it clean.
      <TabChunkBoundary key={`${current ?? ''}:${chunkAttempt}`} onError={handleChunkFailure}>
        <Suspense fallback={<Notice tone="info">{props.settings.labels.loading}</Notice>}>
          <Container props={tabProps} onAnswer={handleAnswer} highlight={open.anchor} />
        </Suspense>
      </TabChunkBoundary>
    ) : (
      <Notice tone="info">{props.settings.labels.unavailable}</Notice>
    );

  return (
    <SettingsDialog
      sections={props.settings.sections}
      tabs={railTabs}
      current={current}
      index={props.settings.index}
      head={head}
      state={state}
      labels={props.settings.labels}
      // Icons are DOM nodes, so they are this host's to supply — the same
      // rule the rail's tab icons follow. Font Awesome 7 class names, the
      // ones every Blade partial already uses (`fa-xmark`, not `fa-times`).
      icons={{
        close: <i className="fas fa-xmark" aria-hidden="true" />,
        openInPage: <i className="fas fa-arrow-up-right-from-square" aria-hidden="true" />,
        search: <i className="fas fa-magnifying-glass" aria-hidden="true" />,
      }}
      onSelect={handleSelect}
      onOpenPage={handleOpenPage}
      onOpenInPage={handleOpenInPage}
      onClose={closeAndRestore}
      onRetry={handleRetry}
      narrow={props.narrow ?? false}
      paneShown={paneShown}
      onBack={handleBack}
    >
      {body}
    </SettingsDialog>
  );
}
