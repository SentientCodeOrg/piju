/**
 * Space settings — the container half, less its page chrome, and free of
 * Inertia so the desktop mounts it too. `SpaceSettingsController::settingsProps()`
 * (`<SCRATCH>/space-settings-props-contract-v2.md`) has already built every
 * sentence, cap and colour this screen draws; `SpaceSettingsView` (Tier A,
 * batches 9b1/9b2) draws the six panes and their tab strip, and
 * `useSpaceSettingsHandlers` (shared with the phone) holds the twenty writes'
 * handlers, their drafts and reset keys — the notes below live on in it. What
 * is left here is what Tier A cannot own: `post()`, the confirm dialog and the
 * flash it is handed, the colour popover's document listeners and custom input,
 * copy, the tab's hash/sessionStorage memory, and `window.TASKS_SPACE_ID`. The web page (`screens/App/
 * SpaceSettings.tsx`) adds Inertia, the app bar and the reload; the desktop
 * (`apps/desktop/src/screens/SpaceSettingsHost.tsx`) its bearer mirrors — both
 * through `SpaceSettingsPorts`.
 *
 * ⚠️ AMENDMENT 3 — reordering a section is QUIET, not a RELOAD. `onSectionMove`
 * applies the move to local state, POSTs the whole new order, and restores the
 * previous order on a refusal. It never visits.
 *
 * ⚠️ LOCAL STATE, RE-SYNCED FROM FRESH PROPS. `sections`/`labels`/`fields`/
 * `publication` are copied into `useState` once and re-synced whenever Inertia
 * hands this screen a fresh array for one of them (a RELOAD always does,
 * because the server rebuilds the whole prop tree on every visit) — the same
 * `useEffect(() => setX(props.x), [props.x])` idiom `Files.tsx` uses for its
 * own `search.value`. Between two RELOADs, a QUIET write mutates the local
 * copy directly (optimistic on success, reverted on refusal) — nothing else on
 * this screen needs a local copy: `viewTabs`, `space.archived` and the tab list
 * are only ever changed by a RELOAD, so they are read straight off `props`.
 *
 * ⚠️ `renderGen` — THE ONE THING THIS FILE INVENTS BEYOND THE CONTRACT'S OWN
 * WORDING, AND WHY. Every name field on this screen (`SectionsPane`,
 * `LabelsPane`, `FieldsPane`, `ChoiceEditor`) is an uncontrolled
 * `TextInput` seeded once from `defaultValue` — the same reason the three add
 * forms need a reset key. A revert after a REFUSED rename has nowhere else to
 * land: the row's own React key (`row.id`) does not change, so a plain state
 * update leaves the rejected text sitting in the box forever. `renderGen`,
 * bumped on such a refusal and worn as `<SpaceSettingsView key={renderGen}>`,
 * remounts the whole tree fresh from the now-reverted local state — the only
 * lever available from outside Tier A for a row that has no reset key of its
 * own. Colour reverts need none of this: `ColourDot` is controlled, so
 * reverting the local array alone repaints it for free.
 *
 * ⚠️ AND IT IS BUMPED AFTER EVERY ACCEPTED RELOAD TOO, DELIBERATELY — this was
 * questioned in review as "wider than the problem" and kept. A RELOAD is this
 * screen's stand-in for the full document load Blade did, and the whole point
 * of a full load is that every field on the page comes back saying what the
 * SERVER says. Without the bump, a row whose name the server changed under us
 * — another session's rename, a name the server normalised, a template that
 * rewrote a field — arrives in `props` and repaints nothing, because the
 * mounted `<input>` was seeded once. What the bump costs is a component's own
 * ephemeral state, and the two candidates were both checked: `ChoiceEditor`'s
 * `warned` flag (redrawn by the next refused removal) and an OPEN section-note
 * editor (a press on any control blurs the textarea first, which commits it —
 * there is no path to a RELOAD that leaves one open). The choice editor's own
 * put-it-back is now `fieldChoicesResetKeys`, narrower than this and used
 * instead of it.
 *
 * ⚠️ F8 — `window.TASKS_SPACE_ID` IS SET ON MOUNT, DELETED ON UNMOUNT.
 * `web/app/plan/PlanWithAiHost.tsx:313` reads it to default a plan's board
 * picker to THIS board — `web/planWithAi.ts` read it the same way, loaded by
 * the layout on every page, until round 6 (2026-09-18) deleted it;
 * `web/quickAdd/box.ts` read it the same way for quick-add's destination
 * until round 4b-ii (2026-09-18) deleted it — `web/chrome/quickAddStore.ts`
 * reads it now, off `Shell.tsx`'s own bundle rather than the layout's script
 * list. The deleted `space-settings.blade.php` was the only thing that ever
 * set it.
 */

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { SpaceSettingsView } from '@piju/ui/components/app/spaceSettings/SpaceSettingsView';
import { CoarsePointerProvider } from '@piju/ui/components/app/spaceSettings/pointer';
import { useSpaceSettingsHandlers, type Wrote } from '@piju/ui/components/app/spaceSettings/useSpaceSettingsHandlers';
import type { SpaceSettingsData, SpaceSettingsTabKey } from '@piju/ui/components/app/spaceSettings/types';
import { confirmThen, flash } from '../../seams';
import { post, type Json, type WriteResult } from '../../write';

/**
 * What the host supplies — the web page over Inertia, or the desktop over its
 * bearer mirrors. ⚠️ NO INERTIA IN THIS FILE: the desktop bundle mounts it,
 * and `apps/desktop/src/__tests__/noInertia.test.ts` builds that bundle to
 * prove it carries no `@inertiajs` module.
 */
export interface SpaceSettingsPorts {
  /** Ask for the props again; resolves once the fresh ones have landed. */
  reload: () => Promise<void>;
  /** Every write. Absent: the web's own `post()`. */
  send?: (url: string, body: Json) => Promise<WriteResult>;
  /** Any accepted write. */
  onChanged?: () => void;
  /** The board is gone. Absent: a document load of `/spaces`. */
  onDeleted?: () => void;
  /** The copy exists. Absent: a document load of its `href`. */
  onDuplicated?: (space: { id?: number; href: string }) => void;
  /**
   * The Share pane's address when this host was not handed one (the desktop's
   * read withholds it — a standing read key): a press that shows it elsewhere.
   */
  shareAddressElsewhere?: { label: string; onPress: () => void };
}

export interface SpaceSettingsPanesProps extends SpaceSettingsData, SpaceSettingsPorts {
  /**
   * Fragment from the opener's href (`#tasks-field-list`, `#tasks-publish-url`,
   * …). The modal never changes `window.location`, so `tabFromHash` would
   * otherwise only see the board's own hash — and "Publish to the web" would
   * open Settings on whatever tab sessionStorage last remembered.
   */
  focusHash?: string;
}

/** The address input's own id — the copy button `.select()`s it by this. */
const SHARE_URL_DOM_ID = 'tasks-publish-url';

/** Where the tab strip's memory lives — `space-settings.js`'s own key. */
const TAB_STORAGE_KEY = 'tasks-settings-tab';

function tabFromHash(validKeys: ReadonlySet<SpaceSettingsTabKey>, focusHash?: string): SpaceSettingsTabKey | null {
  const hash = focusHash !== undefined && focusHash !== '' ? focusHash : window.location.hash;

  if (hash === '' || hash === '#') return null;
  // The URL field exists only after publication; this opener must also work
  // when the space has never been published.
  if (hash === `#${SHARE_URL_DOM_ID}` && validKeys.has('share')) return 'share';

  let target: Element | null;

  try {
    target = document.querySelector(hash);
  } catch {
    return null;
  }

  const key = target?.closest('[data-settings-pane]')?.getAttribute('data-settings-pane') ?? null;

  return key !== null && validKeys.has(key as SpaceSettingsTabKey) ? (key as SpaceSettingsTabKey) : null;
}

function tabFromStorage(validKeys: ReadonlySet<SpaceSettingsTabKey>): SpaceSettingsTabKey | null {
  try {
    const stored = window.sessionStorage.getItem(TAB_STORAGE_KEY);

    return stored !== null && validKeys.has(stored as SpaceSettingsTabKey) ? (stored as SpaceSettingsTabKey) : null;
  } catch {
    return null;
  }
}

function rememberTab(key: SpaceSettingsTabKey): void {
  try {
    window.sessionStorage.setItem(TAB_STORAGE_KEY, key);
  } catch {
    // Private browsing, or storage disabled — the tab still works for this visit.
  }
}

/**
 * The native `<input type="color">` escape hatch — the one DOM element Tier A
 * cannot render.
 *
 * ⚠️ `change`, NEVER REACT'S `onChange` — React's `onChange` for a colour
 * input is the DOM `input` event, which fires for every shade the OS picker's
 * pointer crosses. `colour-pick.js` binds `change` for exactly this reason, so
 * this file does too, through a ref.
 */
function CustomColourInput({
  hex,
  label,
  onPick,
}: {
  hex: string;
  label: string;
  onPick: (hex: string) => void;
}): React.ReactElement {
  const ref = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const node = ref.current;

    if (node === null) return undefined;

    function onChange(): void {
      if (node !== null) onPick(node.value);
    }

    node.addEventListener('change', onChange);

    return () => node.removeEventListener('change', onChange);
  }, [onPick]);

  useEffect(() => {
    if (ref.current && hex) {
      ref.current.value = hex;
    }
  }, [hex]);

  return (
    <label className="tasks-identity-swatch tasks-identity-swatch--custom" title={label}>
      <i className="fas fa-plus" aria-hidden="true" style={{ pointerEvents: 'none' }} />
      <input
        ref={ref}
        type="color"
        defaultValue={hex}
        aria-label={label}
      />
    </label>
  );
}

export function SpaceSettingsPanes(props: SpaceSettingsPanesProps): React.ReactElement {
  const { text } = props;

  /**
   * One write, read the way every vanilla module on this screen reads one.
   *
   * ⚠️ `queued` COUNTS AS ACCEPTED — see `write.ts`'s own docblock. None of
   * this page's endpoints is reachable through the offline outbox, so the
   * branch exists only so a future one cannot become a silent false refusal.
   */
  async function wrote(url: string, body: Json = {}): Promise<Wrote> {
    const answer = await (props.send ?? post)(url, body);

    if (answer.kind === 'ok' || answer.kind === 'queued') props.onChanged?.();
    if (answer.kind === 'ok') return { ok: true, body: answer.body };
    if (answer.kind === 'queued') return { ok: true, body: {} };

    return { ok: false, error: answer.error ?? text.warn.saveFailed };
  }

  // Every handler, drafts and reset keys: shared with the phone. What stays
  // here is the DOM — the colour listener, the custom input, copy, the tab memory.
  const handlers = useSpaceSettingsHandlers(props, {
    wrote,
    confirm: confirmThen,
    flash,
    reload: props.reload,
    // ⚠️ `window.location.assign`, NEVER `router.visit` — the page is gone
    // once the board is; the vanilla line is the same act.
    onDeleted: props.onDeleted ?? (() => window.location.assign('/spaces')),
    onDuplicated: props.onDuplicated ?? ((space) => window.location.assign(space.href)),
    focus: (domId) => document.getElementById(domId)?.focus(),
  });
  const { closeColour } = handlers;
  const openColour = handlers.openColourSlot;
  const publication = handlers.data.publication;

  const [active, setActive] = useState<SpaceSettingsTabKey>(() => props.tabs[0]?.key ?? 'sections');

  useLayoutEffect(() => {
    const validKeys = new Set(props.tabs.map((tab) => tab.key));
    const resolved = tabFromHash(validKeys, props.focusHash) ?? tabFromStorage(validKeys) ?? props.tabs[0]?.key ?? 'sections';

    setActive(resolved);
    rememberTab(resolved);
    // Resolved once, from the document as it is right after mount — not on
    // every prop churn. See item 22/22a of the props contract.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onSelectTab = (key: SpaceSettingsTabKey): void => {
    setActive(key);
    rememberTab(key);
  };

  /* ----------------------------------------------------- the pointer's kind */

  /**
   * ⚠️ THE ONE THING `@media (pointer: coarse)` NEEDS THAT TIER A CANNOT ASK.
   * Nine controls on this screen take a 40px target on a thumb and their
   * drawn density with a mouse (`app-nav.css:138-142`,
   * `app.css:11257-11366`); `StyleSheet.create` has no media query and
   * `useTokens()` no pointer, so the reader lives here and the answer goes
   * down through `CoarsePointerProvider`. See `ui/app/spaceSettings/pointer`.
   *
   * ⚠️ SUBSCRIBED, NOT READ ONCE. A tablet with a keyboard case attached and
   * detached changes the answer without a reload, which is the case
   * `matchMedia`'s own `change` event exists for.
   */
  const [coarsePointer, setCoarsePointer] = useState(false);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;

    const query = window.matchMedia('(pointer: coarse)');
    const read = (): void => setCoarsePointer(query.matches);

    read();
    query.addEventListener('change', read);

    return () => query.removeEventListener('change', read);
  }, []);

  /* ------------------------------------------------------- colour popover */

  // ⚠️ CAPTURE PHASE — react-native-web's `Pressable` calls `stopPropagation()`
  // on click and keydown, so a bubble-phase document listener never fires.
  useEffect(() => {
    if (openColour === null) return undefined;

    const domId = openColour.domId;

    function onDocClick(event: MouseEvent): void {
      const target = event.target;

      if (target instanceof Element && target.closest('#tasks-colour-pop, [data-colour-open]') !== null) return;

      closeColour();
    }

    function onDocKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Escape') return;

      closeColour();
      document.getElementById(domId)?.focus();
    }

    document.addEventListener('click', onDocClick, true);
    document.addEventListener('keydown', onDocKeyDown, true);

    return () => {
      document.removeEventListener('click', onDocClick, true);
      document.removeEventListener('keydown', onDocKeyDown, true);
    };
  }, [openColour]);

  const renderCustom = (hex: string, onPick: (hex: string) => void): React.ReactElement => (
    <CustomColourInput hex={hex} label={text.colour.custom} onPick={onPick} />
  );

  /* ------------------------------------------------------- F8 — quick-add */

  useEffect(() => {
    (window as unknown as { TASKS_SPACE_ID?: number }).TASKS_SPACE_ID = props.space.id;

    return () => {
      delete (window as unknown as { TASKS_SPACE_ID?: number }).TASKS_SPACE_ID;
    };
  }, [props.space.id]);

  /* -------------------------------------------------------------- Share */

  /**
   * ⚠️ SELECT THEN COPY, THE CLIPBOARD API FALLING BACK TO `execCommand` —
   * item 52. The Clipboard API is HTTPS-only, so the fallback is not dead
   * code.
   */
  const onShareCopy = (): void => {
    const input = document.getElementById(SHARE_URL_DOM_ID) as HTMLInputElement | null;

    input?.select();

    const value = publication?.url ?? input?.value ?? '';
    const said = (): void => flash(text.share.copied, 'success');
    const failed = (): void => flash(text.share.copyFailed, 'danger');
    const tryLegacy = (): void => {
      try {
        if (document.execCommand('copy')) said();
        else failed();
      } catch {
        failed();
      }
    };

    if (navigator.clipboard?.writeText !== undefined) {
      navigator.clipboard.writeText(value).then(said, tryLegacy);
    } else {
      tryLegacy();
    }
  };

  /* -------------------------------------------------------------- Render */

  const icon = (glyph: string): React.ReactNode => <i className={/\b(fas|far|fab|fa-solid)\b/.test(glyph) ? glyph : `fas ${glyph}`} aria-hidden="true" />;

  return (
    <CoarsePointerProvider coarse={coarsePointer}>
    <SpaceSettingsView
      key={handlers.renderGen}
      {...handlers.view}
      data={handlers.data}
      active={active}
      icon={icon}
      renderCustom={renderCustom}
      onSelectTab={onSelectTab}
      shareUrlDomId={SHARE_URL_DOM_ID}
      onShareCopy={onShareCopy}
      shareAddressElsewhere={props.shareAddressElsewhere}
      testID="space-settings"
    />
    </CoarsePointerProvider>
  );
}
