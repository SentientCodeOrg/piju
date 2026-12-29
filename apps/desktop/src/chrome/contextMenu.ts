/**
 * Right-click in the desktop window — the web's `web/contextMenu.ts` policy
 * and `web/menu/row.ts`'s row rule, for a window with no tabs.
 *
 * - A surface that answered the press itself (My Tasks' list) has prevented
 *   it; nothing here runs.
 * - A text field keeps the WebView's own menu, for copy and paste.
 * - A task, note or file row with a ⋯ opens THAT menu. An opener that
 *   places at the pointer asks `contextPoint()` while the press is in flight.
 * - A link out of the app offers the web's link menu, one item: "Open in new
 *   tab", which is a tab in the reader's browser. "Open in new window" is not
 *   offered — the OS opener cannot ask for one, and a second app window is not
 *   a thing here. An in-app link (`/items/…/open`) gets no link menu: there is
 *   no second tab to open it in, and handing it to the browser is wrong.
 * - A Google event chip (`[data-mine-cal-chip][data-event-id]`) has no ⋯ on a timed block, so it
 *   raises `EVENT_MENU` on the document with its id and the pointer; the screen drawing the chip
 *   (`useGoogleEvents()`) opens the meeting menu. Home's Today row answers its own React handler.
 * - A rail row (a destination or a pinned space) offers "Open in the web app" for its page on the
 *   web — the rail draws no anchor here, so its URL is built. A destination or the More group (not a
 *   pin) also offers "Customise sidebar…" while the rail can be arranged (`data-rail-customisable`).
 * - Everything else gets nothing — never the WebView's Reload / Inspect Element.
 */

import { contextLinkFor, contextTakesTyping, RAIL_CUSTOMISE } from '../../../../resources/js/web/contextMenu';
import { place } from '../../../../resources/js/web/float';
import { t } from '../../../../resources/js/lang/store.js';
import { follow } from '../rich/links';
import { DESKTOP_BASE_URL } from '../session/session';

/** Raised on `document` for a Google event chip, `detail: { eventId, x, y }`. */
export const EVENT_MENU = 'piju:event-menu';

/** Raised on `document` for a time block's chip in the Agenda list, which draws no ⋯, `detail: { blockId, x, y }`. */
export const BLOCK_MENU = 'piju:block-menu';

let point: { x: number; y: number } | null = null;

/** Where the right-click pressing a row's ⋯ happened — null for any other press. */
export function contextPoint(): { x: number; y: number } | null {
  return point;
}

/**
 * A Google event chip's ⋯ — the same menu a right-click raises, from the button's corner.
 * One handler for every screen drawing the chip: the grid, the Agenda list and Arrange.
 */
export function openEventMenu(eventId: string): void {
  const active = document.activeElement?.closest('[data-row-menu-for]');
  const button = active?.getAttribute('data-row-menu-for') === eventId ? active : [...document.querySelectorAll('[data-row-menu-for]')].find(one => one.getAttribute('data-row-menu-for') === eventId);
  const rect = button?.getBoundingClientRect();
  document.dispatchEvent(new CustomEvent(EVENT_MENU, { detail: { eventId, x: point?.x ?? rect?.left ?? 0, y: point?.y ?? rect?.bottom ?? 0 } }));
}

/** Every row kind the web's two menu modules answer — `row.ts`'s MENU_TARGETS and FILE_TARGETS, and `noteMenu.ts`'s row. */
const ROWS = '[data-task-row][data-task-id], [data-today-row][data-task-id], [data-file-row][data-file-id], [data-note-row], [data-mine-cal-chip]';

/** A timed block wraps its chip AND its ⋯, so the wrapper is the row; a band or month chip is its own. */
const rowOf = (node: Element | null): Element | null => node?.closest('[data-mine-agenda-block]') ?? node?.closest(ROWS) ?? null;

/** The web path of each rail destination (`TasksNavigation::items()`), keyed by `RailLink.key`. */
const RAIL_PATHS: Record<string, string> = {
  search: '/search', home: '/', mine: '/mine', notes: '/notes', boards: '/spaces', plan: '/plan', focus: '/focus', habits: '/habits', trash: '/trash',
};

/** The web URL of the rail row under the pointer, or ''. A pin's bare id matches `SpacePath::PATTERN`. */
function railUrlFor(target: Element | null): string {
  const pin = target?.closest('[data-rail-pin]')?.getAttribute('data-rail-pin');
  if (pin) return `${DESKTOP_BASE_URL}/spaces/${pin}`;
  const path = RAIL_PATHS[target?.closest('[data-nav-key]')?.getAttribute('data-nav-key') ?? ''];
  return path === undefined ? '' : `${DESKTOP_BASE_URL}${path}`;
}

/** A destination or group row of a rail that can be arranged. */
const CUSTOMISABLE = '.app-sidebar[data-rail-customisable] [data-nav-key], .app-sidebar[data-rail-customisable] [data-rail-group]';

/** The row's own ⋯, unless the press landed on a field or a link that keeps its own (`row.ts`'s `standsDownFor`). */
function dotsFor(target: Element | null): HTMLElement | null {
  const row = rowOf(target);
  if (!row) return null;
  // A note row opens wherever it has a ⋯, link or not — `noteMenu.ts`'s own listener.
  const passive = row.matches('[data-note-row], [data-subtask-row]') ? null : target!.closest('input, textarea, select, a');
  if (passive && !(passive.hasAttribute('data-menu-through') && row.contains(passive))) return null;
  return [...row.querySelectorAll<HTMLElement>('[data-row-menu], [data-note-menu-open]')].find(dots => rowOf(dots) === row) ?? null;
}

export function installDesktopContextMenu(doc: Document = document): void {
  let panel: HTMLElement | null = null;
  const close = (): void => { panel?.remove(); panel = null; };
  doc.addEventListener('contextmenu', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    // The sub-task title is an inline input, but the row's context action is
    // the task menu. Keep ordinary text-field editing menus everywhere else.
    if (event.defaultPrevented || (contextTakesTyping(target) && !target?.closest('[data-subtask-row]'))) return;
    event.preventDefault();
    close();
    const meeting = target?.closest<HTMLElement>('[data-mine-cal-chip][data-event-id]');
    if (meeting) {
      doc.dispatchEvent(new CustomEvent(EVENT_MENU, { detail: { eventId: meeting.dataset.eventId, x: event.clientX, y: event.clientY } }));
      return;
    }
    const dots = dotsFor(target);
    if (dots) {
      point = { x: event.clientX, y: event.clientY };
      try { dots.click(); } finally { point = null; }
      return;
    }
    const block = target?.closest<HTMLElement>('[data-mine-cal-chip][data-block-id]');
    if (block) {
      doc.dispatchEvent(new CustomEvent(BLOCK_MENU, { detail: { blockId: block.dataset.blockId, x: event.clientX, y: event.clientY } }));
      return;
    }
    const rail = railUrlFor(target);
    const url = rail || contextLinkFor(target);
    const items: [string, string, () => void][] = [];
    if (/^https?:/i.test(url) && new URL(url).origin !== doc.defaultView?.location.origin) {
      items.push(['fa-up-right-from-square', t(rail ? 'open_in_web_app' : 'open_in_new_tab'), () => follow(url)]);
    }
    if (target?.closest(CUSTOMISABLE)) items.push(['fa-sliders', t('rail_customise'), () => doc.dispatchEvent(new CustomEvent(RAIL_CUSTOMISE))]);
    if (items.length === 0) return;
    panel = doc.createElement('div');
    panel.className = 'tasks-menu tasks-link-menu';
    panel.setAttribute('role', 'menu');
    panel.setAttribute('aria-label', t('link_menu'));
    for (const [glyph, label, go] of items) {
      const item = doc.createElement('button');
      item.type = 'button'; item.className = 'tasks-menu-item'; item.setAttribute('role', 'menuitem');
      item.innerHTML = `<i class="fas ${glyph}" aria-hidden="true"></i><span></span>`;
      (item.lastElementChild as HTMLElement).textContent = label;
      item.addEventListener('click', () => { close(); go(); });
      panel.append(item);
    }
    doc.body.append(panel);
    place(panel, event.clientX, event.clientY);
    panel.querySelector<HTMLElement>('.tasks-menu-item')?.focus();
  });
  doc.addEventListener('pointerdown', (event) => { if (panel && !(event.target instanceof Node && panel.contains(event.target))) close(); }, true);
  doc.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });
  doc.defaultView?.addEventListener('scroll', close, true);
}
