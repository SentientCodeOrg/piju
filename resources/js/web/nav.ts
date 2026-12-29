/**
 * One guard for "this press is the browser's, not React's", and the factory
 * that turns a finished `href` into a visit.
 *
 * ⚠️ FOUR COPIES BECAME ONE. `SearchToolbar.tsx` and `SearchFilters.tsx` each
 * carried a byte-identical `handleVisit`, with a comment calling the
 * duplication deliberate; `Files.tsx` (page 4, already shipped) called
 * `preventDefault()` UNCONDITIONALLY on three real anchors — the picker's ✕,
 * every choice inside a picker panel, and the toolbar's clear — so on that
 * page a ⌘-click, a ctrl-click and a shift-click were dead. Page 7 would have
 * made it five copies. This module is the fifth site's answer written once.
 *
 * ⚠️ WHAT WAS ACTUALLY LOST, SAID PRECISELY. Only the MODIFIER clicks. A
 * middle-click was never broken: browsers raise `auxclick`, not `click`, for
 * the middle button, so a `click` handler never sees it and `preventDefault()`
 * there cannot suppress it. "Copy link address" was never broken either: a
 * context-menu entry is not reached through `click` at all. What an
 * unconditional `preventDefault()` DOES kill is ⌘-click / ctrl-click (open in
 * a new tab), shift-click (open in a new window) and alt-click (download the
 * target) — three real, everyday gestures on a real `<a href>`. The button
 * test below is kept regardless, because a `click` synthesised with a
 * non-primary `button` is cheap to answer and costs nothing to keep.
 *
 * ⚠️ `toolbar-picker.js:438`'s OWN `navigates()`, PORTED. The vanilla toolbar
 * has answered this exact question since long before React: the same five
 * fields, in the same order. Two implementations of one rule is how they come
 * to disagree, so this reads as that one does — including `button > 0` rather
 * than `button !== 0`, because a synthesised click (a keyboard shortcut, a
 * test calling `element.click()`) can carry no `button` at all and is a plain
 * press, not a modified one.
 */

import type React from 'react';

/** The fields of a click this rule reads — a React `MouseEvent`, or a DOM one. */
export interface NavigablePress {
  defaultPrevented: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  button?: number;
}

/**
 * Whether the browser's own navigation should be left to happen.
 *
 * `false` means this press is React's to take over — an unmodified primary
 * click that nothing else has already answered.
 *
 * ⚠️ `defaultPrevented` MAKES THIS `false`, AND THE CALLER STILL DOES NOTHING.
 * A press somebody else has already answered is neither the browser's nor
 * ours; the early return that follows a `false` here leaves an
 * already-prevented anchor exactly as it was found.
 */
export function navigates(event: NavigablePress): boolean {
  return (
    event.defaultPrevented ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    (event.button ?? 0) > 0
  );
}

/**
 * A finished `href` and what to do with it, as an anchor's `onClick`.
 *
 * A plain left click becomes `go(href)` and the anchor's own navigation is
 * suppressed; anything else is left to the browser. `go` is the container's —
 * `router.visit` for a React destination, `window.location.assign` for a Blade
 * one — and this module knows neither.
 */
export function handleVisit(
  href: string,
  go: (href: string) => void
): (event: React.MouseEvent<HTMLAnchorElement>) => void {
  return (event: React.MouseEvent<HTMLAnchorElement>): void => {
    if (navigates(event)) {
      return;
    }

    event.preventDefault();
    go(href);
  };
}
