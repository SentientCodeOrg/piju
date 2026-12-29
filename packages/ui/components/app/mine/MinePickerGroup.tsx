/**
 * The toolbar's one-open-at-a-time coordinator —
 * dev-docs/vanilla-maps/stage6-build-plan.md §1, the React twin of
 * `resources/js/app/toolbar-picker.js`'s `closeOthers()`.
 *
 * ⚠️ THE PERIMETER IS EIGHT, NOT FIVE (§1.1). Saved views, filters, sort,
 * group and the search box are new this stage; the phone view dropdown
 * (`ViewSwitch.tsx`, since removed) and the board's and the calendar's own view tools
 * (`MineBoardDetails.tsx`, `MineCalendarDetails.tsx`) already held a private
 * `open` before this file existed. All eight join, because the board's and
 * the calendar's panels portal into the SAME toolbar slot every other picker
 * renders inline into — leaving either out would let two panels stand open
 * at once, which no width of the vanilla page can do.
 *
 * ⚠️ TIER A, PURE REACT, NO REACHING FOR THE BROWSER. This is the state half
 * of the same split `../spaceSettings/pointer.tsx` already draws for an
 * identical reason: deciding what Escape should do needs a keyboard listener
 * and a read of which element is focused, and only a Tier B file may do
 * either. Rather than one file with a carve-out for that single concern,
 * the state (here) and the browser-facing half
 * (`resources/js/web/app/mine/useMinePickerEscape.ts`) are two files — that
 * file's own docblock is the other half of this one.
 *
 * ⚠️ THE DEFAULT IS `null`, AND EVERY CONSUMER FALLS BACK TO ITS OWN STATE
 * (§1.2). `useMinePickerGroup()` answers `null` wherever no
 * `MinePickerGroupProvider` is an ancestor — every existing test of
 * `ViewSwitch`/`MineBoardDetails`/`MineCalendarDetails` renders the
 * component alone, and all of them keep passing unmodified because each one
 * reads `null` and manages its own `open` exactly as it always did. Joining
 * the coordinator cost those three files a handful of lines each, not a
 * rewrite.
 *
 * ⚠️ WHY A CONTEXT AND NOT A PROP. `Toolbar` and the board/calendar/agenda
 * hosts are SIBLINGS under `Mine.tsx`; the board and calendar panels reach
 * the toolbar only through a portal into `Toolbar`'s own view-tool slot. A
 * prop would have to be threaded between two components that deliberately do
 * not know about each other. A context crosses the portal — it follows the
 * component tree, not the rendered one — and needs no change to
 * `BoardHost.tsx`/`CalendarHost.tsx`/`AgendaHost.tsx` at all.
 *
 * ⚠️ `register`/`focusTrigger` EXIST FOR ESCAPE'S SAKE, AND THE HANDLE IS
 * NEVER A DOM TYPE. `useMinePickerEscape.ts` is the one caller of
 * `focusTrigger`: on Escape it has to move focus back to whichever trigger
 * owned the panel the reader was in, and the only route from a trigger drawn
 * in this tier to that imperative call is a handle it registers itself —
 * the same shape `MineBoardDetails.tsx`'s own local `FocusHandle` already
 * is, `{ focus: () => void }`, satisfied by whatever node a `Pressable`'s
 * `ref` forwards without this file ever naming what kind of node that is.
 * `register` is fed straight off a ref callback (`register(id, node)`,
 * `node` being `null` on unmount), so the last call for an id always wins
 * and a removed picker cannot leave a stale handle behind.
 *
 * ⚠️ THE HANDLE MAP IS A REF, NEVER STATE. Registering a trigger is
 * bookkeeping for a later imperative call, not something any panel renders
 * differently over — a state write here would re-render every consumer on
 * every mount and unmount of every picker for a change nothing on screen
 * reflects.
 */

import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';

/**
 * The members of the toolbar's one-open-at-a-time rule —
 * stage6-build-plan.md §1.1's table, id column. The phone's view dropdown
 * (`tasks-view-btn`) left it on 2026-09-29, when the tab strip became the
 * only shape; the calendar tab's own dropdown is `tasks-calendar-modes`.
 */
export type MinePickerId =
  | 'tasks-saved-btn'
  | 'tasks-filters-btn'
  | 'tasks-sort-btn'
  | 'tasks-group-btn'
  | 'tasks-search-box'
  | 'tasks-card-details'
  | 'tasks-calendar-details'
  | 'tasks-calendar-modes';

export interface MinePickerGroup {
  /** The one open id, or none. */
  openId: MinePickerId | null;
  isOpen(id: MinePickerId): boolean;
  /** Sets `openId` to `id` — closing every other member by construction; there is no loop to get wrong. */
  open(id: MinePickerId): void;
  /** A no-op unless `id` is the one currently open. */
  close(id: MinePickerId): void;
  /** Opens `id` if it is not the open one; closes it if it is. */
  toggle(id: MinePickerId): void;
  closeAll(): void;
  /**
   * A focus handle, never a DOM type — see this file's own top docblock.
   * Pass `null` to withdraw a registration (a picker unmounting, or its
   * trigger's ref detaching); the most recent call for an id is the one
   * `focusTrigger` will use.
   */
  register(id: MinePickerId, handle: { focus: () => void } | null): void;
  /** Calls the registered handle's own `focus()`. Does nothing where none is registered for `id`. */
  focusTrigger(id: MinePickerId): void;
}

const Context = createContext<MinePickerGroup | null>(null);

/** `null` outside a `MinePickerGroupProvider` — see this file's own top docblock on what that default buys every consumer. */
export function useMinePickerGroup(): MinePickerGroup | null {
  return useContext(Context);
}

export function MinePickerGroupProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const [openId, setOpenId] = useState<MinePickerId | null>(null);
  const handles = useRef<Partial<Record<MinePickerId, { focus: () => void }>>>({});

  const isOpen = useCallback((id: MinePickerId): boolean => openId === id, [openId]);

  const open = useCallback((id: MinePickerId): void => {
    setOpenId(id);
  }, []);

  const close = useCallback((id: MinePickerId): void => {
    setOpenId((current) => (current === id ? null : current));
  }, []);

  const toggle = useCallback((id: MinePickerId): void => {
    setOpenId((current) => (current === id ? null : id));
  }, []);

  const closeAll = useCallback((): void => {
    setOpenId(null);
  }, []);

  const register = useCallback((id: MinePickerId, handle: { focus: () => void } | null): void => {
    if (handle === null) {
      delete handles.current[id];
    } else {
      handles.current[id] = handle;
    }
  }, []);

  const focusTrigger = useCallback((id: MinePickerId): void => {
    handles.current[id]?.focus();
  }, []);

  const value = useMemo<MinePickerGroup>(
    () => ({ openId, isOpen, open, close, toggle, closeAll, register, focusTrigger }),
    [openId, isOpen, open, close, toggle, closeAll, register, focusTrigger]
  );

  return <Context.Provider value={value}>{children}</Context.Provider>;
}
