/**
 * Escape's document-level half of the toolbar's one-open-at-a-time
 * coordinator — dev-docs/vanilla-maps/stage6-build-plan.md §1.3 row 5.
 * `../../../ui/app/mine/MinePickerGroup.tsx` (Tier A) holds which picker is
 * open and a map of focus handles; deciding WHEN to act needs a
 * document-wide keydown listener and a read of which element has focus,
 * neither of which that file may do — see its own top docblock for the
 * split and its precedent (`ui/app/spaceSettings/pointer.tsx`).
 *
 * Ported from `resources/js/app/toolbar-picker.js:484-503,505-530`, with the
 * loop over every toggle button replaced by the coordinator's own
 * `closeAll` plus a single lookup of which panel contains the focused
 * element.
 *
 * ⚠️ THE TYPING GUARD COVERS EVERY KEY, NOT JUST THE PICKERS'. Escape inside
 * a `<textarea>` or a text-shaped `<input>` (an absent `type` counts as
 * `text`) is the reflex for "clear what I just typed", not "close whatever
 * is around me" — closing on it would take the field the reader was
 * correcting off the screen mid-correction. `search-box.js`'s own handler is
 * the only one that may still act while typing there
 * (`toolbar-picker.js:501` lists `search` literally so the two never race);
 * this hook does nothing at all in that case, matching the vanilla
 * behaviour rather than special-casing the search field itself.
 *
 * ⚠️ `event.defaultPrevented` IS A THIRD GUARD, ADDED IN THE STAGE 6 FIX
 * ROUND — beside `typing()`, not folded into it, because it answers a
 * different question. `MineInlinePicker.tsx`'s own Escape branch closes its
 * OPEN LISTBOX and calls `preventDefault()`, but never `stopPropagation()`
 * (nothing in that Tier A component may reach for a DOM method with that
 * name — `TierAStaysPortableTest`), so the native keydown still bubbles here
 * once the inline picker has already answered it. Before this guard, a
 * reader closing an assignee/priority/section dropdown INSIDE an open
 * filter panel got `closeAll()` on top of it: the whole panel slammed shut
 * and focus jumped away to the panel's own trigger, for an Escape the inline
 * picker had already handled one layer down. `nav.ts:56-65`'s own
 * `navigates()` reads the identical field for the identical reason ("a
 * press somebody else has already answered is neither the browser's nor
 * ours") — this adopts that existing rule rather than inventing a second
 * one. `event.target` stays inside the picker's own trigger the whole time
 * (a `Pressable`, never a text-shaped control), so `typing()` alone could
 * never have caught this.
 *
 * ⚠️ OUTSIDE PRESS CLOSES NOW — REVERSED ON PURPOSE, 2026-09-26
 * (`dev-docs/2026-09-26-toolbar-popovers.md` decision B). The paragraph this
 * replaces argued a panel here was part of the page, not a floating
 * dropdown; step 1 (decision A) makes every panel an anchored popover, so
 * that argument no longer holds — a popover left open by a press elsewhere
 * is the one thing every comparable picker in this product refuses to do.
 * `useMinePickerOutsidePress()`, below, is the new second listener this file
 * was once written to never need:
 * - `document`, `pointerdown`, the CAPTURE phase — RNW `Pressable` stops a
 *   plain `click` from ever reaching a document-level bubble listener, so
 *   capture is the only phase that still sees the press.
 * - Acts only while a picker is open, and never for `tasks-search-box` —
 *   `MineSearchField` keeps its own open/blur policy.
 * - Ignored when `readPendingConfirm()` is non-null, or the press lands
 *   inside `[aria-modal="true"]` — a Cancel or Confirm press must leave the
 *   panel open, since Saved's `statusMessage` and Board's live sentence land
 *   there.
 * - Ignored when the press lands inside any `.tasks-picker` — trigger, ✕
 *   chip, panel or a nested menu. The coordinator's own `toggle()` already
 *   answers a press on the open panel's own trigger, so this hook staying
 *   out of the way is what keeps that a single close rather than a close
 *   immediately followed by a reopen.
 * - Also ignored inside `[data-mine-floating]` — step 9's Filter hoist.
 *   `HoistedPanel` portals the Add-filter menu and every inline listbox to
 *   `<body>`, so a press on one no longer lands inside `.tasks-picker` at
 *   all; without this a pick from a hoisted listbox would close the whole
 *   Filter panel before `onChange` even fired.
 *
 *   ⚠️ NOT `[data-popover-open]` — REVIEW ROUND. `HoistedPanel` itself is
 *   shared with the task panel's own popovers (`drawerHost.ts`'s
 *   `triggerOfOpenPopover()` and outside-press guard both key off that
 *   marker), so reading it here exempted every OPEN TASK-PANEL POPOVER from
 *   this hook too, not only Filter's hoist — too broad. `FilterPicker.tsx`'s
 *   `hoistFloating` wraps its own node in an inner `data-mine-floating` div,
 *   scoped to exactly what this file hoists; `insideAnyPicker` below reads
 *   that instead.
 *
 *   ⚠️ AND `drawerHost.ts`'s OWN `document.querySelector('[data-popover-
 *   open]')` STILL SEES BOTH. If a task-panel popover and a hoisted Filter
 *   float are ever open at once, that bare query (not scoped to either
 *   feature) can return either one's wrap — `HoistedPanel` is the shared
 *   mechanism, and re-scoping ITS marker is out of this file's reach (it has
 *   no owner here and the task panel depends on it as-is). Noted, not fixed:
 *   the two features are not known to open together today.
 * - Never calls `focusTrigger` and never `preventDefault()` — unlike Escape,
 *   an outside press is not "return me to where I was"; focus goes wherever
 *   the press itself puts it.
 */

import { useEffect } from 'react';

import { useMinePickerGroup, type MinePickerId } from '@piju/ui/components/app/mine/MinePickerGroup';
import { readPendingConfirm } from '../../chrome/confirmStore';

/**
 * Whether Escape belongs to the control the reader is typing into rather
 * than to whatever is open around it — a straight port of
 * `toolbar-picker.js`'s own `typing()`.
 */
function typing(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }

  const tag = target.tagName.toLowerCase();

  if (tag === 'textarea') {
    return true;
  }

  if (tag !== 'input') {
    return false;
  }

  const type = (target.getAttribute('type') ?? 'text').toLowerCase();

  return ['text', 'search', 'url', 'email', 'tel', 'number', 'password'].includes(type);
}

/** The coordinator id of the panel containing `node`, or `null` where none does. */
function panelIdContaining(node: Element | null): MinePickerId | null {
  const panel = node?.closest('[data-picker-panel]') ?? null;

  return panel === null ? null : (panel.getAttribute('data-picker-panel') as MinePickerId | null);
}

/**
 * Attach once, from a component guaranteed to render inside a
 * `MinePickerGroupProvider` (`Toolbar.tsx`, this batch). Does nothing at all
 * where no provider is an ancestor, so a test that renders `Toolbar` alone
 * keeps passing unmodified.
 */
export function useMinePickerEscape(): void {
  const group = useMinePickerGroup();

  useEffect(() => {
    if (group === null) {
      return undefined;
    }

    const handler = (event: KeyboardEvent): void => {
      // See this file's own top docblock — a press an inline picker already
      // answered (`preventDefault()`, no `stopPropagation()` to reach for)
      // is neither the browser's nor the coordinator's to act on again.
      if (event.defaultPrevented) {
        return;
      }

      if (event.key !== 'Escape' || typing(event.target)) {
        return;
      }

      const id = panelIdContaining(document.activeElement);

      group.closeAll();

      if (id !== null) {
        group.focusTrigger(id);
      }
    };

    document.addEventListener('keydown', handler);

    return () => {
      document.removeEventListener('keydown', handler);
    };
  }, [group]);
}

/** `openId`s this hook never closes on an outside press — see this file's own top docblock. */
const OUTSIDE_PRESS_EXEMPT: readonly MinePickerId[] = ['tasks-search-box'];

function insideAnyPicker(target: EventTarget | null): boolean {
  return target instanceof Element && (target.closest('.tasks-picker') !== null || target.closest('[data-mine-floating]') !== null);
}

function insideModal(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[aria-modal="true"]') !== null;
}

/**
 * Attach once, from a component guaranteed to render inside a
 * `MinePickerGroupProvider` — `Toolbar.tsx`, beside `useMinePickerEscape()`.
 * See this file's own top docblock ("OUTSIDE PRESS CLOSES NOW") for the
 * policy and every exemption.
 */
export function useMinePickerOutsidePress(): void {
  const group = useMinePickerGroup();

  useEffect(() => {
    if (group === null) {
      return undefined;
    }

    const handler = (event: PointerEvent): void => {
      const openId = group.openId;

      if (openId === null || OUTSIDE_PRESS_EXEMPT.includes(openId)) {
        return;
      }

      if (readPendingConfirm() !== null || insideModal(event.target) || insideAnyPicker(event.target)) {
        return;
      }

      group.closeAll();
    };

    document.addEventListener('pointerdown', handler, true);

    return () => {
      document.removeEventListener('pointerdown', handler, true);
    };
  }, [group]);
}
