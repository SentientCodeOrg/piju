/**
 * The application bar: the page's half, the application's half, and the
 * module's own tab strip under both.
 *
 * ⚠️ SPLIT IN TWO, AND ONLY ONE HALF IS THIS COMPONENT'S TO DRAW. Left of the
 * rule sits `.app-bar-lead` (the `#app-bar-page` span) and
 * `#app-bar-page-actions` — two anchors `AppBarPage` portals a screen's
 * title, chips and actions into, because a screen changes with every Inertia
 * visit and this tree does not re-render for one. Right of the rule sits
 * `.app-bar-global`, drawn once here and never by the screen: the account
 * menu, which must survive a visit untouched exactly as
 * `components/app-bar.blade.php`'s own note says. The module name and the
 * breadcrumb rule that Blade draws beside the title are never drawn here —
 * PiJu is one product, not the seventy Sentient OS modules that markup was
 * written for, so there is no module name to say (see that file's own note).
 *
 * ⚠️ THIS COMPONENT PUBLISHES ITS OWN HEIGHT, A JOB `chrome-height.js` USED TO
 * DO. That file rode in `app-layouts-admin-6.js`, which the layout pushed on
 * EVERY page, React ones included — and on a React page the `.app-bar` it
 * found at load was the Blade first paint inside the Inertia root, cleared
 * when the shell mounts; its observer then fired once more on the detached
 * element, at a height of nought, over whatever this wrote. It was taught to
 * return at once on a page carrying Inertia's page script, and round 6
 * (2026-09-18) deleted it outright: `inertia.blade.php` emits that script on
 * every document that ever loaded the module, so the guard could not fail to
 * fire and nothing below it had run since the last Blade page went.
 *
 * So this effect is the only writer of `--tasks-chrome-h`, `--app-confirm-h`
 * and `--app-confirm-only-h`. The bar survives Inertia visits, but each screen
 * can replace its toolbar, so the observed bands must follow those
 * replacements as well as changes in their height.
 */

import { Link } from '@inertiajs/react';
import React, { useLayoutEffect, useRef, useState } from 'react';

import { useUnseen } from './Rail';
import { Subnav } from './Subnav';
import { UserMenu } from './UserMenu';
import type { ChromeBar, ChromeBrand, ChromeLink, ChromeUser, Lit } from './types';

export interface AppBarProps {
  brand: ChromeBrand;
  bar: ChromeBar;
  user: ChromeUser;
  lit: Lit;
  /** The work rail's collapse toggle, first in the bar as petlaw.it has it. Null on a section page, which has no toggle. */
  railToggle?: { collapsed: boolean; collapse: string; expand: string; onToggle: () => void } | null;
}

/**
 * ⚠️ THE SAME 960px THE SIDEBAR ITSELF HIDES AT (`app-sidebar.css`). Below it
 * there is no sidebar and this bar's own `UserMenu` is the only account menu
 * on the page; at or above it the sidebar's own identity card is, and this
 * one is not rendered AT ALL — not CSS-hidden. A `display: none` copy was
 * tried first and rejected: the whole panel (avatar button, three account
 * links, the locale list, the theme `<form>`, two CSRF-carrying POST forms)
 * stayed in the DOM and mounted, on every desktop page, for a menu nobody
 * could reach — including its own `subscribeSettingsOpen` listener, doubled
 * for no reason. `createRoot()` draws this tree (`Shell.tsx`'s own docblock),
 * not `hydrateRoot()`, so there is no server-rendered markup to match on
 * first paint and no hydration mismatch to guard against — the initial
 * `useState` reads `matchMedia` directly rather than assuming a side to be
 * safe on.
 */
const DESKTOP_QUERY = '(min-width: 960px)';

function isDesktop(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(DESKTOP_QUERY).matches
    : false;
}

/** Where the height is published; read by app-shell.css, same property chrome-height.js used to write before round 6 (2026-09-18) deleted it. */
const CHROME_HEIGHT_PROPERTY = '--tasks-chrome-h';

/**
 * Where the two strips' TOTAL height is published for the scrolling-page
 * reservation — `body:not(.app) .app-sidebar`/`.app-sidebar-sticky` in
 * app.css — as opposed to `--tasks-chrome-h` above, which also folds in the
 * bar and the toolbar for the work-surface offset instead.
 *
 * ⚠️ app.css STILL CARRIES A STATIC `body:has(#confirm-email-banner)` FLOOR
 * FOR THE FIRST PAINT, BEFORE THIS RUNS — desktop resting heights, 58px and
 * 55px, the same numbers this replaced. What was wrong was treating those as
 * the only answer: on a phone `.piju-confirm`/`.piju-timezone`'s own
 * `@media (max-width: 640px)` wraps each strip's actions to their own line,
 * and the real height is nearer 90px. This writes the MEASURED one, an
 * inline style on `<body>` that beats every selector in the stylesheet on
 * specificity alone, off the same elements `bands()` already tracks for
 * `--tasks-chrome-h` — so it needs no ResizeObserver of its own, and stays
 * live through the one that already watches a strip wrap or unwrap.
 */
const STRIPS_HEIGHT_PROPERTY = '--app-confirm-h';

/**
 * Where the confirm strip's OWN height is published — never the zone
 * strip's. `#timezone-banner`'s sticky offset, when both strips draw, sticks
 * under exactly this, not under the pair's sum; see the rule beside
 * `top: var(--app-confirm-only-h, 58px)` in app.css.
 */
const CONFIRM_HEIGHT_PROPERTY = '--app-confirm-only-h';

/** The height of the strips above `#invitation-banner` — its sticky `top` on a scrolling page. */
const INVITE_TOP_PROPERTY = '--app-invite-top';

/**
 * Everything drawn above the pane: the confirm-email strip when an account has
 * one, the time-zone strip when the device has moved, this bar, and a toolbar
 * if the screen drew one. See `publish()` on why a strip belongs in the sum.
 *
 * ⚠️ EVERY STRIP `Shell` DRAWS ABOVE `.app-shell` HAS TO BE NAMED HERE, AND
 * THE MUTATION OBSERVER BELOW CANNOT RESCUE ONE THAT IS NOT. That observer
 * re-reads this list and returns early when the identities match — which they
 * always do for a band this function does not know about, however many times
 * the body changes. `#timezone-banner` made that concrete, and the reason it
 * has to be NAMED is not the reason it first looked like. That component
 * decides whether to draw synchronously, in a `useMemo`, so the strip is in
 * the DOM in the SAME COMMIT as this bar — a `MutationObserver` never sees it
 * arrive at all. What the observer does catch is the strip LEAVING, when the
 * reader presses Update or Not now. So the list carries it for the first
 * publish and the observer carries it for the last; neither half is optional,
 * and missing from the list it was worth ~55px of offset that nothing would
 * ever correct.
 *
 * ⚠️ DO NOT "RESTORE" AN EFFECT-BASED DECISION IN `TimezoneBanner` ON THE
 * STRENGTH OF AN EARLIER VERSION OF THIS NOTE. One drawn from a passive
 * `useEffect` really would land a commit late, after this component's
 * `useLayoutEffect` had already published — which is the offset bug, back.
 */
function bands(bar: HTMLElement): Element[] {
  const above = document.getElementById('confirm-email-banner');
  const zone = document.getElementById('timezone-banner');
  const invite = document.getElementById('invitation-banner');
  const toolbar = document.querySelector('.tasks-toolbar');

  return [above, zone, invite, bar, toolbar].filter((element): element is Element => element !== null);
}

/**
 * ⚠️ A STRIP COUNTS AS A BAND, AND THAT IS WHY BOTH ARE IN THE LIST ABOVE.
 * Every consumer reads this as a viewport OFFSET — `top:
 * var(--tasks-chrome-h)` on the fixed off-canvas container
 * (`app-shell.css`) and on the docked task panel (`task-panel.css`),
 * `calc(100dvh - var(--tasks-chrome-h) - …)` on the plan backlog — and a
 * sum of the two bands' heights only equalled one while `.app-shell`
 * started at the top of the window. The "Confirm your email address" strip
 * is drawn ABOVE the shell, so it did not: the bands sat 58px lower than
 * this claimed, the drawer's container re-covered the bottom of the
 * toolbar (the two-press bug `app-shell.css`'s own rule exists to
 * prevent), the panel drew over the toolbar's controls and the backlog ran
 * past its scrollport. `#timezone-banner` is drawn in the same slot by the
 * same `Shell` fragment and reproduced all four symptoms exactly, at its
 * own height, for every reader whose device had moved.
 *
 * ⚠️ COUNTED AS A HEIGHT RATHER THAN READ OFF `getBoundingClientRect()
 * .bottom`, WHICH WOULD ALSO BE CORRECT AND IS NOT SCROLL-INVARIANT. On a
 * work surface the two are identical, because `body.app` cannot scroll at
 * all. On a DOCUMENT page the bar scrolls with the page, so an edge would
 * go stale the moment the reader moved — and nothing re-measures on
 * scroll, only on resize. A sum of heights says the same thing everywhere
 * and needs no new listener.
 *
 * ⚠️ ROUNDED TO NEAREST, ERRING INTO THE CHROME — the same call
 * chrome-height.js made (deleted in round 6, 2026-09-18) and for the same reason: the two bands measure
 * fractionally, and rounding up would put a drawer a pixel below the pane and
 * leave a hairline of board showing above it, which reads as a rendering
 * fault; rounding down can overlap the toolbar's border by a sub-pixel, which
 * nobody sees.
 */
function publish(elements: Element[]): void {
  const total = elements.reduce((sum, element) => sum + element.getBoundingClientRect().height, 0);

  document.body.style.setProperty(CHROME_HEIGHT_PROPERTY, `${Math.round(total)}px`);
}

/**
 * The strips' own heights, read straight off the two ids rather than off
 * `publish()`'s flat `elements` list — which has already lost which entry
 * was the confirm strip and which was the bar, and `--app-confirm-h` needs
 * the pair's sum while `--app-confirm-only-h` needs the confirm strip alone.
 * Cheap to re-query: `bands()` already does the same two lookups on every
 * call this runs alongside.
 */
function publishStrips(): void {
  const above = document.getElementById('confirm-email-banner');
  const zone = document.getElementById('timezone-banner');
  const style = document.body.style;

  if (above === null) {
    style.removeProperty(CONFIRM_HEIGHT_PROPERTY);
  } else {
    style.setProperty(CONFIRM_HEIGHT_PROPERTY, `${Math.round(above.getBoundingClientRect().height)}px`);
  }

  const invite = document.getElementById('invitation-banner');

  if (above === null && zone === null && invite === null) {
    style.removeProperty(STRIPS_HEIGHT_PROPERTY);
    style.removeProperty(INVITE_TOP_PROPERTY);
    return;
  }

  // `#invitation-banner` is the LAST strip, so on a scrolling page it sticks
  // under the other two: their sum is its `top`.
  const over = (above?.getBoundingClientRect().height ?? 0) + (zone?.getBoundingClientRect().height ?? 0);
  style.setProperty(INVITE_TOP_PROPERTY, `${Math.round(over)}px`);

  const total = over + (invite?.getBoundingClientRect().height ?? 0);
  style.setProperty(STRIPS_HEIGHT_PROPERTY, `${Math.round(total)}px`);
}

/**
 * One icon at the right of the bar — Activity, with the unseen count the rail
 * row used to carry (`useUnseen`, same endpoint, same rules).
 */
function BarAction({ link, lit }: { link: ChromeLink; lit: Lit }): React.ReactElement {
  const current = lit.keys.has(link.key);
  const unseen = useUnseen(link.badge, current);
  const name = unseen === null ? link.label : `${link.label} — ${unseen.title}`;
  const inner = (
    <>
      <i className={link.icon} aria-hidden="true" />
      {unseen !== null && <span className="app-bar-icon-badge" aria-hidden="true">{unseen.text}</span>}
    </>
  );
  const props = {
    className: current ? 'app-bar-icon is-current' : 'app-bar-icon',
    'aria-label': name,
    'aria-current': current ? ('page' as const) : undefined,
    'data-tip': name,
    'data-tip-pos': 'bottom',
  };

  return link.inertia
    ? <Link href={link.href} {...props}>{inner}</Link>
    : <a href={link.href} {...props}>{inner}</a>;
}

export function AppBar({ brand, bar, user, lit, railToggle = null }: AppBarProps): React.ReactElement {
  const barRef = useRef<HTMLElement>(null);
  const [desktop, setDesktop] = useState(isDesktop);

  // Resized across 960px (a maximized window dragged narrower, a rotated
  // tablet) rather than just read once — the sidebar's own `display` rule
  // reacts to the same resize, so this has to as well or the two disagree
  // mid-session, one account menu short.
  useLayoutEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;

    const mq = window.matchMedia(DESKTOP_QUERY);
    const update = (): void => setDesktop(mq.matches);

    update();
    mq.addEventListener('change', update);

    return () => mq.removeEventListener('change', update);
  }, []);

  useLayoutEffect(() => {
    const element = barRef.current;

    if (element === null) return undefined;

    let elements = bands(element);
    const observer = typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => { publish(elements); publishStrips(); })
      : null;

    publish(elements);
    publishStrips();
    elements.forEach(el => observer?.observe(el));

    // Inertia keeps this bar mounted while replacing the screen below it.
    // ResizeObserver alone keeps watching a detached toolbar after a visit.
    // Only remeasure when the band identities change; task/content mutations
    // should not trigger layout reads on the whole chrome.
    //
    // ⚠️ THE EARLY RETURN IS EXACTLY AS GOOD AS `bands()` IS COMPLETE. A strip
    // appearing or vanishing changes the list's LENGTH, so this catches it and
    // publishes again — but only for a strip `bands()` looks for. For one it
    // does not, `next` is identical to `elements` on every mutation the strip
    // causes, and the height is never republished. That is the whole defect
    // `#timezone-banner` had, and it is why the list is the fix rather than
    // anything here.
    const replacements = new MutationObserver(() => {
      const next = bands(element);
      if (next.length === elements.length && next.every((band, index) => band === elements[index])) return;

      elements.filter(band => !next.includes(band)).forEach(band => observer?.unobserve(band));
      next.filter(band => !elements.includes(band)).forEach(band => observer?.observe(band));
      elements = next;
      publish(elements);
      publishStrips();
    });
    replacements.observe(document.body, { childList: true, subtree: true });

    return () => {
      replacements.disconnect();
      observer?.disconnect();
    };
  }, []);

  return (
    <header className="app-bar" ref={barRef}>
      <a className="app-bar-org" href={brand.href} aria-label={brand.label}>
        <img src={brand.wide} alt="" aria-hidden="true" />
      </a>

      <div className="app-bar-lead">
        {railToggle !== null && (
          <button
            type="button"
            className="app-bar-icon app-bar-rail-toggle"
            aria-expanded={!railToggle.collapsed}
            aria-label={railToggle.collapsed ? railToggle.expand : railToggle.collapse}
            data-tip={railToggle.collapsed ? railToggle.expand : railToggle.collapse}
            data-tip-pos="bottom"
            data-rail-toggle=""
            onClick={railToggle.onToggle}
          >
            <i className="piju-icon-sidebar" aria-hidden="true" />
          </button>
        )}
        <span id="app-bar-page" data-app-bar-page />
      </div>

      <div className="app-bar-actions" id="app-bar-page-actions" data-app-bar-page-actions />

      {(!desktop || (bar.actions ?? []).length > 0) && (
        <div className="app-bar-global">
          {(bar.actions ?? []).map((link) => <BarAction key={link.key} link={link} lit={lit} />)}
          {!desktop && <UserMenu user={user} />}
        </div>
      )}

      {bar.subnav.length > 0 && (
        <div className="app-bar-nav">
          <Subnav tabs={bar.subnav} lit={lit} />
        </div>
      )}
    </header>
  );
}
