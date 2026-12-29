/**
 * A React screen's half of the application bar.
 *
 * ⚠️ A PORTAL, BECAUSE THE BAR IS DRAWN ONCE AND OWNED BY TWO PEOPLE. To the
 * right of its rule sits the account menu — the application's, drawn by the
 * persistent shell (`AppBar.tsx`) and untouched by a visit. To the left sits
 * this page's title, its chips and its actions, which change with every
 * visit. The shell renders two empty anchors and this portals into them, so
 * a screen never reaches into the bar and the bar never knows the screen.
 * The same two anchors are in `components/app-bar.blade.php`, which is the
 * bar's Blade first paint — the shell clears it on mount, and the ids match
 * so this finds the React pair.
 *
 * ⚠️ THE ANCHORS ARE FOUND, NOT CREATED, AND MAY BE ABSENT. A screen rendered
 * without the shell (a test, a screen that opted out of the layout) draws no
 * masthead rather than throwing. Absent is a layout mistake, not a runtime
 * state — but a blank bar is a better way to discover it than a white page.
 *
 * ⚠️ AND THE ANCHORS ARE FOUND IN A LAYOUT EFFECT, NOT DURING RENDER. They
 * belong to a document that outlives the React tree, so they must be re-read
 * rather than held from the first mount — but `document.getElementById()` in
 * the render body is a read of mutable outside state, which React is entitled
 * to run twice, discard, or replay: under Strict Mode and under any concurrent
 * render the value the committed tree portals into need not be the one the
 * render saw. An effect runs after commit, once, with the document as it
 * actually is. It costs one extra pass on mount and nothing afterwards.
 *
 * ⚠️ `heading`, ADDED FOR THE FILES PAGE'S MASTHEAD — `space-identity.blade.php`'s
 * `<x-slot:heading>` was never plain text, and neither is its React twin
 * (`MastHeading`, drawn through `MastHost`). Where given, `heading` stands
 * where the `<h1>`'s TEXT would — the `<h1>` element itself is not drawn at
 * all — while `title` keeps meaning only the document title (`useChrome`'s
 * own concern). Additive: every other screen names no `heading` and keeps
 * drawing the plain `<h1>{title}</h1>` it always has.
 */

import React, { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';

export interface AppBarPageProps {
  /** The page's own name. Drawn as the `<h1>` the Blade bar would have drawn, unless `heading` is given. Always the document title, either way. */
  title: string;
  /** Stands where the `<h1>`'s text goes when a screen's masthead is more than a string — Files' `MastHeading`. Additive; `title` still names the document. */
  heading?: React.ReactNode;
  /** The dateline facts beside the name — counts, retention, who can see this. */
  chips?: React.ReactNode;
  /** Controls that act on this page. They sit outside the lead, as the slot did. */
  actions?: React.ReactNode;
  /**
   * The one step out of this page — `app-bar.blade.php`'s own `$back` slot,
   * drawn at the head of the lead where that template prints it (line 110,
   * before the page anchor).
   *
   * ⚠️ IT IS A CONTROL, NOT DECORATION. `files.blade.php` drew a chevron here
   * and the React port dropped it, because this component had no slot to draw
   * it in: a board opened from a link had no route back to the boards list
   * except the rail. Screens that want none pass none, exactly as the Blade
   * slot was optional.
   */
  back?: React.ReactNode;
}

function anchor(id: string): HTMLElement | null {
  return typeof document === 'undefined' ? null : document.getElementById(id);
}

interface Anchors {
  lead: HTMLElement | null;
  tail: HTMLElement | null;
}

const NONE: Anchors = { lead: null, tail: null };

export function AppBarPage({ title, heading, chips, actions, back }: AppBarPageProps): React.ReactElement | null {
  const [{ lead, tail }, setAnchors] = useState<Anchors>(NONE);

  // ⚠️ `useLayoutEffect`, SO THE MASTHEAD IS THERE BEFORE THE PAINT. With a
  // plain effect the bar is empty for one frame on every visit, which on the
  // one element that names the page reads as a flicker rather than as a load.
  //
  // ⚠️ AND THE STATE IS ONLY WRITTEN WHEN IT CHANGED. This runs after every
  // render; setting a fresh object each time would schedule another render,
  // which would run it again.
  useLayoutEffect(() => {
    const found = { lead: anchor('app-bar-page'), tail: anchor('app-bar-page-actions') };

    setAnchors((was) => (was.lead === found.lead && was.tail === found.tail ? was : found));
  });

  return (
    <>
      {lead !== null &&
        createPortal(
          <>
            {back}
            {heading !== undefined ? heading : <h1 className="app-bar-title">{title}</h1>}
            {chips !== undefined && <div className="app-bar-chips">{chips}</div>}
          </>,
          lead
        )}

      {tail !== null && actions !== undefined && createPortal(actions, tail)}
    </>
  );
}
