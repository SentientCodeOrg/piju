const TEXTUAL = /^(?:text|search|url|tel|email|password|number|month|week|date|time|datetime-local)$/;
const HANDED_OVER = /^(?:javascript|mailto|tel|sms|data|blob):/i;
const TOUCH_QUIET = 1200;
/** The event the rail's "Customise sidebar…" menu item raises on `document`; the rail host listens. */
export const RAIL_CUSTOMISE = 'piju:rail-customise';
/** A press on one of these opens the menu even where there is no URL to open (the More group has none). */
const RAIL_ROW = '.app-sidebar [data-nav-key], .app-sidebar [data-rail-group]';

export function contextTakesTyping(node: Element | null): boolean {
  if (node === null) return false;
  if (node.closest('textarea') !== null) return true;
  const writable = node.closest('[contenteditable]');
  if (writable !== null) return String(writable.getAttribute('contenteditable') ?? '').toLowerCase() !== 'false';
  const field = node.closest<HTMLInputElement>('input');
  return field !== null && TEXTUAL.test(String(field.type || field.getAttribute('type') || 'text').toLowerCase());
}

export function contextLinkFor(node: Element | null): string {
  const link = node?.closest<HTMLAnchorElement>('a[href]');
  const href = String(link?.getAttribute('href') ?? '');
  return !link || href === '' || href.startsWith('#') || HANDED_OVER.test(href) ? '' : link.href || href;
}

type ContextWindow = Window & { TasksContextMenu?: unknown; PijuT?: (key: string) => string; TasksFloat?: { place(element: Element, x: number, y: number): void } };

export function installContextMenu(host: ContextWindow = window, doc: Document = document): void {
  if (host.TasksContextMenu !== undefined || doc.body === null) return;
  const t = typeof host.PijuT === 'function' ? host.PijuT : (key: string): string => key;
  let lastTouch = 0;
  let panel: HTMLElement | null = null;
  const close = (): void => { panel?.remove(); panel = null; };
  const item = (icon: string, label: string, go: () => void): HTMLButtonElement => {
    const button = doc.createElement('button');
    button.type = 'button'; button.className = 'tasks-menu-item'; button.setAttribute('role', 'menuitem');
    button.innerHTML = `<i class="fas ${icon}" aria-hidden="true"></i><span></span>`;
    (button.lastElementChild as HTMLElement).textContent = label;
    button.addEventListener('click', (event) => { event.preventDefault(); event.stopPropagation(); go(); });
    return button;
  };
  const open = (url: string, inRail: boolean, x: number, y: number): void => {
    close(); panel = doc.createElement('div'); panel.className = 'tasks-menu tasks-link-menu'; panel.setAttribute('role', 'menu'); panel.setAttribute('aria-label', t('link_menu'));
    if (url !== '') {
      panel.append(item('fa-up-right-from-square', t('open_in_new_tab'), () => { close(); host.open(url, '_blank', 'noopener'); }));
      panel.append(item('fa-window-restore', t('open_in_new_window'), () => { close(); host.open(url, '_blank', 'noopener,width=1100,height=900'); }));
    }
    if (inRail) panel.append(item('fa-sliders', t('rail_customise'), () => { close(); doc.dispatchEvent(new CustomEvent(RAIL_CUSTOMISE)); }));
    doc.body?.appendChild(panel); host.TasksFloat?.place(panel, x, y); panel.querySelector<HTMLElement>('.tasks-menu-item')?.focus();
  };
  host.TasksContextMenu = { TOUCH_QUIET, fromTouch: (): boolean => Date.now() - lastTouch < TOUCH_QUIET, takesTyping: contextTakesTyping, linkFor: contextLinkFor, close };
  doc.addEventListener('touchstart', () => { lastTouch = Date.now(); }, { passive: true });
  doc.addEventListener('contextmenu', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (event.defaultPrevented || contextTakesTyping(target)) return;
    event.preventDefault();
    if (Date.now() - lastTouch < TOUCH_QUIET) return;
    const url = contextLinkFor(target); const inRail = target?.closest(RAIL_ROW) != null;
    if (url !== '' || inRail) open(url, inRail, event.clientX, event.clientY); else close();
  });
  doc.addEventListener('click', (event) => { if (panel !== null && event.target instanceof Node && !panel.contains(event.target)) close(); });
  doc.addEventListener('keydown', (event) => {
    if (panel === null) return;
    if (event.key === 'Escape') { close(); return; }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault(); const items = Array.from(panel.querySelectorAll<HTMLElement>('.tasks-menu-item')); const at = items.indexOf(doc.activeElement as HTMLElement);
    items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  });
  host.addEventListener('scroll', close, true);
}

