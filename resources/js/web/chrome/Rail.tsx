/**
 * The web's rail: the band it sits in, the transport behind every row, and the
 * shared Tier A drawing in between.
 *
 * ⚠️ THE RAIL ITSELF IS `@piju/ui/components/app/chrome/Rail` NOW, AND THIS
 * FILE IS ITS HOST. The 960 lines that used to draw rows here are React Native
 * over `@piju/ui`, so one drawing serves the web, the desktop and a phone; what
 * is left in this file is everything a portable component may not have —
 * Inertia, `fetch`, a CSRF token, the pointer stream the reorder follows and
 * a portal.
 * `ChromeRail` is unchanged and so is the prop shape `Shell.tsx` passes.
 *
 * ⚠️ THE `<aside>` AND ITS STICKY CHILD STAY HERE, AND THAT IS NOT LAZINESS.
 * `position: sticky` is refused by `@piju/ui`'s own style guard (React Native
 * has `relative` and `absolute`), and the band's width, its 0.18s width
 * transition, its `z-index: 30` and the whole `.app-shell.is-rail-collapsed`
 * cascade are `app-sidebar.css`'s, hand-measured over a year. The portable
 * component draws the COLUMN inside them; these two elements keep every rule
 * that was ever written against them, `app-chrome.css`'s work-surface
 * overrides included.
 *
 * ⚠️ THE FIRST PAINT IS AN EMPTY BAND, so the interior's markup changing costs
 * nothing on a cold load. `resources/views/inertia.blade.php:701` draws
 * `<aside class="app-sidebar"></aside>` and nothing inside it — the reservation
 * is the WIDTH, which this file still carries class for class. (An older
 * docblock here claimed the Blade painted the rows too; it has not since the
 * shell became React.)
 *
 * ⚠️ THE ATTRIBUTES THE VANILLA ACTED ON ARE STILL DELIBERATELY ABSENT.
 * `space-pin.js` acted on `[data-pin-id]`, `[data-pin-reorder]` and
 * `[data-unpin]` through listeners delegated on the DOCUMENT, and
 * `space-identity.js` repainted any `[data-identity-space]` it was told about.
 * Both are deleted; the names stay off because they mean "a document-level
 * script owns this row", and the pin, the ✕, the drag and Alt+↑/↓ are all this
 * tree's. The portable component's own marks (`data-rail-pin`,
 * `data-rail-pin-reorder`) are what anything that needs a handle uses.
 *
 * ⚠️ AND EVERY SENTENCE STILL ARRIVES FINISHED. `rail.labels`, every item's
 * `label`, the badge's `:count` template: all built by `App\Services\Chrome`
 * with `__()`. There is no `t()` in this file and no English in the markup.
 */

import { Link, router } from '@inertiajs/react';
import { Rail as PortableRail } from '@piju/ui/components/app/chrome/Rail';
import type { RailLink as PortableLink, RailPin as PortablePin } from '@piju/ui/components/app/chrome/Rail';
import type { RailLayout } from '@piju/core/view/railLayout';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { RailLayoutDialog, useRailCustomise } from './RailLayoutDialog';
import { LensPanel, PanelHost } from './RailPanels';
import { useRailGroups } from './useRailGroups';
import { useRailPinOrder } from './useRailPinOrder';
import { UserMenu } from './UserMenu';
import { isSearchLink } from './searchModal';
import { openSearchModal } from '../seams';
import { t } from '../t';
import type { ChromeBadge, ChromeBrand, ChromeLink, ChromePin, ChromeRail, ChromeUser, Lit } from './types';

export interface RailProps {
  rail: ChromeRail;
  brand: ChromeBrand;
  lit: Lit;
  collapsed: boolean;
  user: ChromeUser;
}

/** What the badge shows when the server names no ceiling. `activity-badge.js`'s nine. */
const CAP = 9;

/** ⌘ or Ctrl, for a shortcut's `mod` — the same either-key `web/shortcuts.ts` answers. */
const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/**
 * Say what went wrong, in the product's own notification.
 *
 * ⚠️ READ OFF `window`, NEVER IMPORTED. UIkit is a global the layout loads for
 * every page in the product; a React page has it because it is a page in the
 * product, and a test does not, which is exactly the right shape — a rail that
 * fails to warn is better than a rail that fails to draw.
 */
function notify(message: string): void {
  const uikit = (window as unknown as { UIkit?: { notification?: (options: Record<string, string>) => void } }).UIkit;

  uikit?.notification?.({ message, status: 'danger', pos: 'bottom-right' });
}

/**
 * What to put in front of the reader when a save failed.
 *
 * ⚠️ THE SERVER'S OWN SENTENCE FIRST, THEN THE ONE THE CHROME WAS GIVEN. A
 * network failure has no sentence at all and gets the fallback too — never a
 * bare status code.
 */
function reason(error: unknown, fallback: string): string {
  return error instanceof Error && error.message !== '' ? error.message : fallback;
}

/**
 * The session's CSRF token, for the two writes this rail makes.
 *
 * ⚠️ LARAVEL 13 ACCEPTS A SAME-ORIGIN `fetch` BY ITS FETCH METADATA
 * (`Sec-Fetch-Site: same-origin`) — that is why `space-pin.js` never sent a
 * token and still worked, and why a wrong token passes too. The header is
 * belt and braces for a browser that sends no metadata, read from the
 * `<meta>` the layout writes exactly as `screens/Trash.tsx` reads it.
 */
function csrfHeaders(): Record<string, string> {
  const token = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content ?? '';

  return token === '' ? {} : { 'X-CSRF-TOKEN': token };
}

/** Read a JSON answer and insist it said yes; `fallback` is what a refusal with no reason says. */
async function agreed(response: Response, fallback: string): Promise<void> {
  const parsed = (await response.json().catch(() => null)) as { success?: unknown; error?: unknown } | null;

  if (parsed !== null && parsed.success === true) return;

  throw new Error(parsed !== null && typeof parsed.error === 'string' && parsed.error !== '' ? parsed.error : fallback);
}

/**
 * How much of the record this reader has not seen, asked once per mount.
 *
 * ⚠️ IT ASKS HERE RATHER THAN IN THE PORTABLE COMPONENT, which now takes a
 * count that has already been counted. `badge.url` is transport and transport
 * does not cross the tier line; what the rail draws is `{ text, title }`.
 *
 * ⚠️ AND A FAILURE DRAWS NOTHING, exactly as the deleted `activity-badge.js`
 * said and as this file's own tests pin: every path out of here that is not a
 * number leaves the pill undrawn, and nought is absence rather than an empty
 * pill to read on every page for ever.
 *
 * ⚠️ `lit` IS IN THE DEPENDENCIES BECAUSE THE RAIL MARKS THE PAGE YOU ARE ON:
 * opening Activity moves the mark, so the answer there is nought by
 * construction, and leaving it is the moment the question is worth asking
 * again.
 */
export function useUnseen(badge: ChromeBadge | null, lit: boolean): { text: string; title: string } | null {
  const [shown, setShown] = useState<{ text: string; title: string } | null>(null);
  const url = badge?.url ?? '';
  const title = badge?.title ?? '';

  useEffect(() => {
    if (url === '' || lit) return;

    // Nothing to ask on a page drawn from the offline cache, and the answer
    // would be about the moment the network died anyway.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    let alive = true;

    void (async () => {
      try {
        const response = await fetch(url, {
          headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
          credentials: 'same-origin',
        });

        if (!response.ok) return;

        const payload = (await response.json()) as { count?: unknown; cap?: unknown } | null;

        if (!alive || payload === null || typeof payload.count !== 'number' || !(payload.count > 0)) return;

        const cap = typeof payload.cap === 'number' ? payload.cap : CAP;
        const text = payload.count >= cap ? `${String(cap)}+` : String(payload.count);

        setShown({ text, title: title.replace(':count', text) });
      } catch {
        /* The pill stays undrawn. */
      }
    })();

    return () => {
      alive = false;
    };
  }, [url, title, lit]);

  return shown;
}

/** What the portable rail draws a Font Awesome class list as, on this host. */
function icon(glyph: string): React.ReactNode {
  return <i className={glyph} aria-hidden="true" />;
}

export function Rail({ rail, brand, lit, collapsed, user }: RailProps): React.ReactElement {
  const { labels, lens } = rail;
  const [openGroups, toggleGroup] = useRailGroups(['more']);
  const band = useRef<HTMLElement | null>(null);

  // ⚠️ 'account' AND 'workspace' ARE DROPPED HERE, NOT ON THE SERVER, AND THE
  // DROP IS PRESENTATIONAL. `TasksNavigation::items()` still emits both keys
  // unchanged — the phone's separate "More" sheet (`Chrome::bottom()`) still
  // renders them as rows — this filter only keeps them out of the RAIL, whose
  // foot now says the same two things through the identity card mounted below
  // instead of as icon rows.
  const footLinks = rail.bottom.filter((link) => link.key !== 'account' && link.key !== 'workspace');

  const [unpinning, setUnpinning] = useState<number | null>(null);
  const arrangeable = rail.reorderUrl !== '';

  /**
   * Send the order the rail is in now.
   *
   * ⚠️ AND IT RE-ASKS ON FAILURE, which is the one case that has to. The rows
   * have already moved on screen; leaving them where the reader dropped them
   * after the server refused is a rail that lies until the next navigation.
   * `only: ['chrome']` because the rail IS the server's list and the screen
   * underneath has not changed.
   */
  const revertOrder = useRef<() => void>(() => undefined);
  const saveOrder = useCallback(
    async (ids: number[]): Promise<void> => {
      try {
        const response = await fetch(rail.reorderUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...csrfHeaders() },
          body: JSON.stringify({ space_ids: ids }),
        });

        await agreed(response, rail.labels.saveFailed);
      } catch (error) {
        notify(reason(error, rail.labels.saveFailed));
        // The server's order, at once: a reload that answers the same order
        // changes no signature, so it alone would leave the drop on screen.
        revertOrder.current();
        router.reload({ only: ['chrome'] });
      }
    },
    [rail.reorderUrl, rail.labels.saveFailed]
  );

  // The order, the drag and Alt+↑/↓'s answer — `useRailPinOrder.ts`, shared
  // with the desktop's rail host.
  const save = useCallback((ids: number[]): void => { void saveOrder(ids); }, [saveOrder]);
  const clearUnpinning = useCallback((): void => { setUnpinning(null); }, []);
  const { order, dragging, reorder, revert } = useRailPinOrder({
    band,
    ids: rail.pins.map((pin) => pin.id),
    arrangeable,
    save,
    // A ✕ whose row survived the reload gets its button back; one whose row is
    // gone takes the state with it.
    onFresh: clearUnpinning,
  });
  revertOrder.current = revert;

  const byId = new Map(rail.pins.map((pin) => [pin.id, pin]));
  const pins = order.map((id) => byId.get(id)).filter((pin): pin is ChromePin => pin !== undefined);

  /**
   * Take a board back out of the rail.
   *
   * ⚠️ A RELOAD, NOT A ROW REMOVED HERE. The rail is scoped per reader and
   * ordered by the server; a control that redrew it in the browser would be a
   * second copy of both rules.
   */
  const unpin = useCallback(
    async (pin: ChromePin): Promise<void> => {
      setUnpinning(pin.id);

      try {
        const response = await fetch(pin.unpinUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...csrfHeaders() },
          body: JSON.stringify({ pinned: false }),
        });

        await agreed(response, rail.labels.saveFailed);
        router.reload({ only: ['chrome'] });
      } catch (error) {
        setUnpinning(null);
        notify(reason(error, rail.labels.saveFailed));
      }
    },
    [rail.labels.saveFailed]
  );

  // ------------------------------------------------------ customise sidebar

  /**
   * Save the arrangement, then re-ask for the rail.
   *
   * ⚠️ IT REJECTS ON A REFUSAL, which is how the dialog knows to stay open: the
   * reader's arrangement is still in it, and the notification says why.
   */
  const customise = rail.customise;
  const customising = useRailCustomise(customise !== undefined);
  const saveLayout = useCallback(
    async (layout: RailLayout | null): Promise<void> => {
      try {
        const response = await fetch(customise?.url ?? '', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...csrfHeaders() },
          body: JSON.stringify({ rail_layout: layout }),
        });

        await agreed(response, rail.labels.saveFailed);
      } catch (error) {
        notify(reason(error, rail.labels.saveFailed));
        throw error;
      }

      router.reload({ only: ['chrome'] });
    },
    [customise?.url, rail.labels.saveFailed]
  );

  // ------------------------------------------------------- claiming a press

  /**
   * Which destination each row leads to, by the key it carries.
   *
   * ⚠️ READ BY THE LISTENER BELOW RATHER THAN CLOSED OVER, so a rail that
   * changes between renders does not need the listener rebound.
   */
  const routes = useRef(new Map<string, ChromeLink>());

  routes.current = new Map([...rail.primary.flatMap((link) => link.children ?? [link]), ...rail.more, ...footLinks].map((link) => [link.key, link]));

  const pinRoutes = useRef(new Map<number, ChromePin>());

  pinRoutes.current = new Map(rail.pins.map((pin) => [pin.id, pin]));

  /**
   * ⚠️ THE PRESS IS CLAIMED HERE, NOT HANDED TO THE PORTABLE COMPONENT'S
   * `onSelect`, AND THE REASON IS A MEASURED ONE. `@piju/ui`'s `Pressable`
   * calls `onPress` with no event — its own docblock says so — so a row wired
   * to BOTH an `href` and a callback cannot `preventDefault()` the anchor
   * underneath it, and a ⌘-press would open a tab AND run the callback. The
   * rows therefore carry `href` alone, which keeps middle click, ⌘-click, "copy
   * link address" and a script-free load exactly as they were, and this
   * listener decides — on the real event, with its modifier keys — which
   * presses the shell answers itself.
   *
   * ⚠️ AND IT IS THE SAME THREE RULES THE `<Link>`/`<a>` SPLIT USED TO ENCODE:
   * a destination the server marked `inertia` is an Inertia visit (the shell
   * stays mounted), one it did not is a full load, and the Search row opens the
   * quick box over this page instead of leaving it — `searchModal.ts` for why
   * that row cannot simply be matched by href.
   *
   * ⚠️ BOUND ON THE BAND, IN THE BUBBLE PHASE, WHICH IS AHEAD OF REACT'S OWN.
   * React delegates its listeners to the root container; a native listener on
   * a node inside it therefore runs first, so the default is already prevented
   * by the time anything else looks at the click.
   */
  useEffect(() => {
    const node = band.current;

    if (node === null) return undefined;

    const claim = (event: MouseEvent): void => {
      // Somebody nearer the row has already answered it — the drop's swallowed
      // click, a sheet closing over it — so it is not ours to claim.
      if (event.defaultPrevented) return;

      // "Open it over there", which no visit and no dialog can honour.
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (event.button !== 0) return;

      const target = event.target as Element | null;

      if (target === null) return;

      const row = target.closest<HTMLElement>('[data-nav-key]');

      if (row !== null) {
        const link = routes.current.get(row.dataset.navKey ?? '');

        if (link === undefined) return;

        if (isSearchLink(link)) {
          // ⚠️ THE ORDER IS THE CONTRACT. Ask first, suppress only on a yes: a
          // document without the overlay must go to the page.
          if (openSearchModal()) event.preventDefault();

          return;
        }

        if (!link.inertia) return;

        event.preventDefault();
        router.visit(link.href);

        return;
      }

      const pinRow = target.closest<HTMLElement>('[data-rail-pin]');

      if (pinRow === null) return;

      const pin = pinRoutes.current.get(Number(pinRow.dataset.railPin));

      // ⚠️ `pin.inertia` IS `Chrome::isReact(space_path($pin))` AND IS `false`
      // FOR EVERY PIN UNTIL THE BOARD PORT FLIPS ONE — see `ChromePin.inertia`
      // in `types.ts`. The arm exists so the day it goes true the row does not
      // silently start tearing the shell down.
      if (pin === undefined || !pin.inertia) return;

      event.preventDefault();
      router.visit(pin.url);
    };

    node.addEventListener('click', claim);

    return () => {
      node.removeEventListener('click', claim);
    };
  }, []);

  // ⚠️ THE DRAG GUARD, AFTER EVERY COMMIT: rows come and go with the pins.
  useEffect(() => {
    const node = band.current;

    if (node === null) return;

    // ⚠️ THE OTHER HALF OF THE DRAG GUARD, which is a PROPERTY and not a
    // style. `draggable` is not a React Native prop, so the portable rail
    // cannot set it and an `<a href>` is draggable by default: the browser's
    // own link drag starts before the reorder gesture's 5px threshold and eats
    // the pointer stream. The companion CSS rule on `[data-rail-pin-reorder]`
    // carries `-webkit-user-drag: none`, which is the same guard — in Blink
    // and WebKit only. Firefox has no such property and needs this.
    node
      .querySelectorAll<HTMLAnchorElement>('[data-rail-pin-reorder] [data-rail-pin-link]')
      .forEach((anchor) => {
        anchor.draggable = false;
      });
  });

  // ------------------------------------------------------------- the badges

  // ⚠️ ONE HOOK, NOT ONE PER ROW. Exactly one item in this product carries a
  // badge (Activity), and a hook cannot be called in a loop — so the rail asks
  // for the one it finds and the map is keyed so a second would be a prop
  // change rather than a rewrite.
  const counted = rail.primary.find((link) => link.badge !== null) ?? null;
  const unseen = useUnseen(counted?.badge ?? null, counted !== null && lit.keys.has(counted.key));

  // -------------------------------------------------------------- the props

  const asLink: (link: ChromeLink) => PortableLink = useCallback(
    (link: ChromeLink): PortableLink => ({
      key: link.key,
      label: link.label,
      icon: link.icon,
      href: link.href,
      external: link.external,
      // Search answers to keys as well as to a press, and its tip — at every
      // width — is where that is written down. `mod` is ⌘ on a Mac.
      shortcut: link.shortcut == null ? undefined : link.shortcut.replace(/mod\+/g, MAC ? '⌘' : 'Ctrl+'),
      badge: link.badge !== null && unseen !== null && link.key === counted?.key ? unseen : null,
      children: link.children?.map(asLink),
    }),
    [unseen, counted?.key]
  );

  const portablePins = useMemo(
    (): PortablePin[] =>
      pins.map((pin) => ({
        id: pin.id,
        name: pin.name,
        workspace: pin.workspace,
        href: pin.url,
        icon: pin.icon,
        emoji: pin.emoji,
        image: pin.image,
        color: pin.color,
        onUnpin: () => {
          void unpin(pin);
        },
        unpinning: unpinning === pin.id,
      })),
    [pins, unpin, unpinning]
  );

  const litForRail = useMemo(
    () => ({ keys: lit.keys, pins: lit.pins, more: lit.railMore }),
    [lit.keys, lit.pins, lit.railMore]
  );

  const lensPanel = useCallback(
    (open: boolean, close: () => void): React.ReactNode =>
      lens === null ? null : (
        <LensPanel band={band} open={open} onClose={close} options={lens.options} />
      ),
    [lens]
  );

  const morePanel = useCallback(
    (open: boolean, close: () => void): React.ReactNode => (
      <PanelHost band={band} mark="data-rail-more" open={open} onClose={close}>
        <ul className="uk-nav uk-dropdown-nav">
          {rail.more.map((link) => (
            <li key={link.key} className={lit.keys.has(link.key) ? 'uk-active' : undefined}>
              {/* ⚠️ THE PANEL IS PORTALLED TO `<body>`, SO THE PRESS-CLAIMING
                  LISTENER ON THE BAND NEVER SEES THESE ROWS. They keep the
                  `<Link>`/`<a>` split the rail's own rows used to carry, for
                  exactly the reason `types.ts` gives it: a React destination
                  must not tear the shell down, and a Blade one must. */}
              {link.inertia ? (
                <Link href={link.href} data-nav-key={link.key}>
                  <i className={link.icon} /> {link.label}
                </Link>
              ) : (
                <a href={link.href} data-nav-key={link.key} target={link.external ? '_blank' : undefined}>
                  <i className={link.icon} /> {link.label}
                </a>
              )}
            </li>
          ))}
        </ul>
      </PanelHost>
    ),
    [rail.more, lit.keys]
  );

  return (
    <aside className="app-sidebar" ref={band}>
      {/* ⚠️ THE RAIL IS FULL-PAGE-TALL, SO THE STICKY LIVES IN HERE — see
          app-sidebar.css, which explains at length why the <aside> is the band
          and this wrapper is the part that sticks and the flex column. */}
      <div className="app-sidebar-sticky">
        <PortableRail
          brand={
            <a className="app-sidebar-brand" href={brand.href} aria-label={brand.label}>
              <img className="app-sidebar-brand-wide" src={brand.wide} alt="" aria-hidden="true" />
              {/* ⚠️ BOTH IMAGES IN THE MARKUP, AND THE RAIL'S STATE PICKS ONE IN
                  CSS — and the square one only where a workspace HAS one,
                  because without it app-sidebar.css crops the wide mark to its
                  left square, which is the behaviour this replaces rather than
                  removes. */}
              {brand.square !== '' && (
                <img className="app-sidebar-brand-square" src={brand.square} alt="" aria-hidden="true" />
              )}
            </a>
          }
          icon={icon}
          primary={rail.primary.map(asLink)}
          foot={footLinks.map(asLink)}
          pins={portablePins}
          lens={
            lens === null
              ? null
              : {
                  label: lens.label,
                  said: lens.said,
                  tooltip: lens.tooltip,
                  image: lens.image,
                  narrowed: lens.narrowed,
                  panel: lensPanel,
                  disabled: lens.disabled,
                }
          }
          more={rail.more.length > 0 ? { label: labels.more, panel: morePanel } : null}
          openGroups={openGroups}
          onToggleGroup={toggleGroup}
          onCustomise={customise === undefined ? undefined : customising.show}
          lit={litForRail}
          collapsed={collapsed}
          labels={{
            collapse: labels.collapse,
            expand: labels.expand,
            pinned: labels.pinned,
            pinnedEmpty: labels.pinnedEmpty,
            unpin: labels.unpin,
            reorderHint: labels.reorderHint,
            customise: customise === undefined ? undefined : t('rail_customise'),
          }}
          onReorder={arrangeable ? reorder : undefined}
          draggingPin={dragging}
          userSlot={<UserMenu user={user} card idSuffix="-rail" />}
        />
      </div>

      {customise !== undefined && customising.open && (
        <RailLayoutDialog
          rows={rail.primary
            .flatMap((link) => link.children ?? [link])
            .filter((link) => customise.layout.order.includes(link.key))
            .map((link) => ({ key: link.key, label: link.label, icon: link.icon }))}
          layout={customise.layout}
          defaults={customise.defaults}
          onSave={saveLayout}
          onClose={customising.hide}
        />
      )}
    </aside>
  );
}
