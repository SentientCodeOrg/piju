/**
 * The five writes behind `/mine`'s saved-views picker — the Tier B twin of
 * `resources/js/app/saved-views.js`, for stage 6's Batch 2
 * (dev-docs/vanilla-maps/stage6-build-plan.md §6, Batch 2).
 *
 * ⚠️ OPENING A SAVED VIEW NEEDS NONE OF THIS. Every row in the picker is a
 * real `<a href>` (`MineSavedViews.tsx`, §2.0a), so `SavedViewsPicker.tsx`'s
 * own `usePickerLinks()` — not this file — is what turns a press into a
 * visit. What lives here is the five POSTS: save, rename, overwrite, star,
 * delete.
 *
 * ⚠️ FIVE BODIES, BYTE FOR BYTE — `saved-views.js:256-260,364,471,503,524`:
 *
 *     POST /mine/views            {name, view, state, scope}   create
 *     POST /mine/views/{id}       {name}                       rename
 *     POST /mine/views/{id}       {is_default}                 star
 *     POST /mine/views/{id}       {view, state}                overwrite
 *     POST /mine/views/{id}/delete {}                          delete
 *
 * ⚠️ THE ENDPOINT IS THE SURFACE'S, AND IT COMES FROM THE SERVER — no longer
 * hard-coded to `/mine/views`. `saved-views.blade.php:160` has always forked
 * (`/mine/views` against `/spaces/{id}/views`, two separate route families —
 * `routes/app.php:2029-2058`, `SavedViewController::store()`/`storeMine()`),
 * and its own comment states the rule this hook now keeps: "the page states
 * which one it posts to, and the script never infers it." It arrives as
 * `toolbarChrome.savedViews.endpoint` (`MineScreen::savedViewsChrome()`'s
 * `$base . '/views'`) and the five writes below hang off it, verbatim — this
 * file parses none of it and rebuilds no id.
 *
 * ⚠️ ABSENT IS `/mine/views`, WHICH IS WHAT THIS FILE SENT BEFORE. The two
 * halves of the board port land in separate commits, so an older response with
 * no `endpoint` key must keep working exactly as it does today rather than
 * post to `undefined/views` — {@link ENDPOINT} below is that fallback, and the
 * board cannot reach this picker until the flip, so it is never the wrong
 * answer for a surface actually on screen.
 *
 * ⚠️ CREATE AND OVERWRITE RELOAD; STAR AND RENAME DO NOT — the contract's own
 * asymmetry, `saved-views.js:26-31`'s own reasoning kept verbatim: creating
 * or overwriting moves what the picker holds AND which row is current, and
 * redrawing that by hand would be this file knowing the panel's own markup.
 * Starring and renaming change one row each, and reloading either would
 * throw away the reader's scroll position and every other picker's open
 * state to move a star. `window.location.reload()`, not `router.reload()` —
 * this project's own rule (`ListHost.tsx:436` and a dozen files beside it:
 * "`router.visit`, NEVER `router.reload()`") is about the Inertia call
 * forcing an uninterruptible async visit; a real document reload is a
 * different thing, and it is what `saved-views.js` itself does and what
 * `TaskPanelHost.tsx`'s own `onLeave()` still does today for the identical
 * reason — matching the vanilla behaviour rather than inventing a third one.
 *
 * ⚠️ TWO WRITES ASK FIRST, through `confirmThen` (`web/seams.ts`) — deleting
 * a name, and overwriting one with what is on screen now (which discards an
 * arrangement the reader cannot see from here). `:name` is substituted at
 * the press, off whatever name is on screen right now (a local rename
 * override included), never off a copy taken when the panel opened.
 *
 * ⚠️ NO RELOAD MEANS THIS FILE OWNS THE OPTIMISTIC STATE. A successful
 * rename or star has to show on screen with no round trip to the server for
 * new props, so this hook keeps a small local override map (name/isDefault
 * per id) seeded from `savedViews` and corrected the moment a write
 * succeeds — exactly `useMineCardDetails.ts`'s own `chosen` pattern, one
 * scope over. A delete removes the row from view the same way, by id, since
 * `savedViews` itself does not change until the next real navigation.
 *
 * ⚠️ DELETING THE CURRENT ROW CAN RELIGHT A STOCK PRESET, WITHOUT A RELOAD —
 * `saved-views.js`'s own `forget()`, ported. Deleting a row that was a twin
 * of one of the five stock arrangements (reachable: the ⟳ can repoint any
 * row onto one) leaves the on-screen state matching that preset again, and
 * only under the default workload (`scope === 'all'` — `MyTaskQuery::
 * queryScope()` answers `null`, "no narrowing", for exactly that value among
 * the three `MineScope` carries; the other two narrow and light no preset
 * server-side either). This hook relights that preset locally in exactly the
 * same case vanilla's own comment names, never otherwise.
 */

import { useMemo, useState } from 'react';

import { confirmThen } from '../../seams';
import { post, type WriteResult } from '../../write';
import type { MineSavedView, MineSavedViewChrome, MineSavedViewPreset, MineScope, MineView } from './props';

/** What `toolbarChrome.savedViews.endpoint` falls back to — see this file's own docblock. */
const ENDPOINT = '/mine/views';

/** A write this hook made succeeded (`ok`/`queued` alike — `useMineRowEdit.ts`'s own `toResult()` precedent: a queued write still reads as accepted here). */
function succeeded(result: WriteResult): boolean {
  return result.kind !== 'refused';
}

function errorFrom(result: WriteResult, fallback: string): string {
  return result.kind === 'refused' ? (result.error ?? fallback) : fallback;
}

export interface UseSavedViewsOptions {
  view: MineView;
  scope: MineScope;
  /** `savedViewState` — the canonical state a Save/Overwrite from here would write. */
  state: string;
  /** The calendar mode on screen, or null off calendar — sent as `mode` on create/overwrite, `TaskSavedViewService::mode()`'s own rule: it is not this arrangement's to keep off calendar. */
  calendarMode: string | null;
  savedViews: readonly MineSavedView[];
  /** `savedViewCurrent?.id ?? null`. */
  savedViewCurrentId: number | null;
  chrome: MineSavedViewChrome;
}

export interface SavedViewRowKind {
  icon: string;
  label: string;
}

export interface SavedViewRowState {
  id: number;
  name: string;
  href: string | null;
  unavailable: boolean;
  isCurrent: boolean;
  isDefault: boolean;
  /** `chrome.kinds[saved.view]` — `null` only defensively, for a `view` the catalogue does not name (`saved-views.blade.php`'s own `isset()` guard, ported). */
  kind: SavedViewRowKind | null;
}

export interface SavedViewPresetState {
  key: string;
  icon: string;
  name: string;
  state: string;
  href: string;
  isOn: boolean;
}

export interface UseSavedViewsResult {
  label: string;
  isOn: boolean;
  presets: SavedViewPresetState[];
  rows: SavedViewRowState[];
  showAddBox: boolean;
  showHint: boolean;
  /** Only meaningful while `showHint` — which of `chrome.how`/`chrome.stockHow`. */
  hintText: string;
  createBusy: boolean;
  /** ids currently mid-flight for star, overwrite or delete — never for rename, which tracks its own row-local `busy` in `MineSavedViews.tsx`. */
  busyIds: ReadonlySet<number>;
  statusMessage: string | null;
  create: (name: string) => void;
  rename: (id: number, name: string) => Promise<{ ok: boolean; error?: string }>;
  toggleDefault: (id: number, nextOn: boolean) => void;
  requestOverwrite: (id: number) => void;
  requestDelete: (id: number) => void;
}

export function useSavedViews(options: UseSavedViewsOptions): UseSavedViewsResult {
  // See this file's own docblock: the surface's own route family, stated by the
  // server. An empty string is treated as absent too — a chrome builder that
  // resolved nothing must not turn every write into a POST to the page itself.
  const endpoint = options.chrome.endpoint !== undefined && options.chrome.endpoint !== '' ? options.chrome.endpoint : ENDPOINT;
  const [busyIds, setBusyIds] = useState<ReadonlySet<number>>(new Set());
  const [createBusy, setCreateBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [nameOverrides, setNameOverrides] = useState<ReadonlyMap<number, string>>(new Map());
  const [defaultId, setDefaultId] = useState<number | null>(
    options.savedViews.find((saved) => saved.is_default)?.id ?? null
  );
  const [deletedIds, setDeletedIds] = useState<ReadonlySet<number>>(new Set());
  /**
   * Deleting the current saved view locally lights its matching stock preset
   * until fresh server props arrive. Filters and workload alone cannot identify
   * that response: another saved view can have exactly the same arrangement.
   * Keep the originating chrome object and saved-view id as well. The host
   * passes the server's chrome straight through, so local renders retain it,
   * while a new response (even with identical values) supersedes the override.
   * A delete that finishes after navigation carries its old snapshot too.
   */
  const [relight, setRelight] = useState<{
    key: string | null;
    state: string;
    scope: MineScope;
    chrome: MineSavedViewChrome;
    savedViewCurrentId: number | null;
  } | null>(null);
  const relitPresetKey =
    relight !== null &&
    relight.state === options.state &&
    relight.scope === options.scope &&
    relight.chrome === options.chrome &&
    relight.savedViewCurrentId === options.savedViewCurrentId
      ? relight.key
      : null;

  function markBusy(id: number, busy: boolean): void {
    setBusyIds((prev) => {
      const next = new Set(prev);

      if (busy) {
        next.add(id);
      } else {
        next.delete(id);
      }

      return next;
    });
  }

  const rowsById = useMemo(
    () => new Map(options.chrome.rows.map((row) => [row.id, row])),
    [options.chrome.rows]
  );

  // A row just deleted is no longer "current" for any purpose below — the
  // page has not reloaded, but the reader's own action already answered the
  // question a stale prop would get wrong.
  const effectiveCurrentId =
    options.savedViewCurrentId !== null && !deletedIds.has(options.savedViewCurrentId)
      ? options.savedViewCurrentId
      : null;

  const rows: SavedViewRowState[] = options.savedViews
    .filter((saved) => !deletedIds.has(saved.id))
    .map((saved) => {
      const chromeRow = rowsById.get(saved.id);

      return {
        id: saved.id,
        name: nameOverrides.get(saved.id) ?? saved.name,
        href: chromeRow?.href ?? null,
        unavailable: chromeRow?.unavailable ?? false,
        isCurrent: effectiveCurrentId === saved.id,
        isDefault: defaultId === saved.id,
        kind: options.chrome.kinds[saved.view] ?? null,
      };
    });

  const presets: SavedViewPresetState[] = options.chrome.presets.map((preset: MineSavedViewPreset) => ({
    key: preset.key,
    icon: preset.icon,
    name: preset.name,
    state: preset.state,
    href: preset.href,
    // The server's own `isOn` is right until a relight happens — see this
    // file's own top docblock. Once one has, exactly one preset (or none)
    // is lit, on this hook's own say-so rather than the page load's.
    isOn: relitPresetKey !== null ? preset.key === relitPresetKey : preset.isOn,
  }));

  const litPreset = presets.find((preset) => preset.isOn) ?? null;
  const currentRow = effectiveCurrentId !== null ? rows.find((row) => row.id === effectiveCurrentId) ?? null : null;

  const label = currentRow !== null ? currentRow.name : litPreset !== null ? litPreset.name : options.chrome.title;
  const isOn = currentRow !== null || litPreset !== null;

  // `MyTaskQuery::queryScope()` answers `null` — "no narrowing" — for
  // exactly `'all'` among the three `MineScope` carries; `'assigned'` and
  // `'personal'` both narrow. `saved-views.blade.php`'s own
  // `$savedScopeNarrows`.
  const scopeNarrows = options.scope !== 'all';

  // `saved-views.blade.php`'s own `$stockState` — independent of whether a
  // personal row is current, unlike `litPreset` above (which a relight can
  // override). The add box/hint below read THIS, matching the partial.
  const stockState = scopeNarrows ? null : presets.find((preset) => preset.state === options.state) ?? null;

  const showAddBox = (options.state !== '' || scopeNarrows) && stockState === null && currentRow === null;
  const showHint = !showAddBox && currentRow === null && (options.state === '' || stockState !== null);
  const hintText = stockState !== null ? options.chrome.stockHow : options.chrome.how;

  function create(name: string): void {
    setStatusMessage(null);
    setCreateBusy(true);

    const body: Record<string, unknown> = { name, view: options.view, state: options.state, scope: options.scope };

    if (options.view === 'calendar' && options.calendarMode !== null) {
      body.mode = options.calendarMode;
    }

    void post(endpoint, body).then((result) => {
      if (succeeded(result)) {
        window.location.reload();

        return;
      }

      setCreateBusy(false);
      setStatusMessage(errorFrom(result, options.chrome.failed));
    });
  }

  function rename(id: number, name: string): Promise<{ ok: boolean; error?: string }> {
    setStatusMessage(null);

    return post(`${endpoint}/${id}`, { name }).then((result) => {
      if (succeeded(result)) {
        setNameOverrides((prev) => new Map(prev).set(id, name));

        return { ok: true };
      }

      const error = errorFrom(result, options.chrome.failed);

      setStatusMessage(error);

      return { ok: false, error };
    });
  }

  function toggleDefault(id: number, nextOn: boolean): void {
    setStatusMessage(null);
    markBusy(id, true);

    void post(`${endpoint}/${id}`, { is_default: nextOn ? 1 : 0 }).then((result) => {
      markBusy(id, false);

      if (succeeded(result)) {
        // One default per reader per board — the others go out the moment
        // this one comes on, `saved-views.js:472-482`'s own rule.
        setDefaultId(nextOn ? id : null);

        return;
      }

      setStatusMessage(errorFrom(result, options.chrome.failed));
    });
  }

  function requestOverwrite(id: number): void {
    const target = rows.find((row) => row.id === id);
    const name = target?.name ?? '';

    confirmThen({
      title: options.chrome.overwriteTitle.replace(':name', name),
      body: options.chrome.overwriteBody,
      confirm: options.chrome.overwriteConfirm,
      danger: true,
      icon: 'fa-arrows-rotate',
      onConfirm: (): void => {
        setStatusMessage(null);

        const body: Record<string, unknown> = { view: options.view, state: options.state };

        if (options.view === 'calendar' && options.calendarMode !== null) {
          body.mode = options.calendarMode;
        }

        void post(`${endpoint}/${id}`, body).then((result) => {
          if (succeeded(result)) {
            window.location.reload();

            return;
          }

          setStatusMessage(errorFrom(result, options.chrome.failed));
        });
      },
    });
  }

  function requestDelete(id: number): void {
    const target = rows.find((row) => row.id === id);
    const name = target?.name ?? '';
    const wasCurrent = target?.isCurrent ?? false;

    confirmThen({
      title: options.chrome.deleteTitle.replace(':name', name),
      body: options.chrome.deleteBody,
      confirm: options.chrome.deleteConfirm,
      danger: true,
      icon: 'fa-xmark',
      onConfirm: (): void => {
        setStatusMessage(null);
        markBusy(id, true);

        void post(`${endpoint}/${id}/delete`, {}).then((result) => {
          markBusy(id, false);

          if (!succeeded(result)) {
            setStatusMessage(errorFrom(result, options.chrome.failed));

            return;
          }

          setDeletedIds((prev) => new Set(prev).add(id));

          // `forget()`, ported — see this file's own top docblock. Only
          // when the row that went was the one on screen, and only under
          // the default workload.
          if (wasCurrent && options.scope === 'all') {
            const twin = options.chrome.presets.find((preset) => preset.state === options.state) ?? null;

            setRelight({
              key: twin?.key ?? null,
              state: options.state,
              scope: options.scope,
              chrome: options.chrome,
              savedViewCurrentId: options.savedViewCurrentId,
            });
          }
        });
      },
    });
  }

  return {
    label,
    isOn,
    presets,
    rows,
    showAddBox,
    showHint,
    hintText,
    createBusy,
    busyIds,
    statusMessage,
    create,
    rename,
    toggleDefault,
    requestOverwrite,
    requestDelete,
  };
}
