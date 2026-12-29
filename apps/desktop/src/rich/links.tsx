/**
 * Where a link in prose goes — D3 "Links" of
 * `dev-docs/2026-09-23-rich-editor-on-every-client.md`.
 *
 * ⚠️ THIS IS THE MAIN WINDOW'S ONLY NAVIGATION GUARD. `src-tauri/src/lib.rs`
 * guards the pane window alone, so a followed `<a href>` here would navigate
 * the whole app away. Every prose link goes through `follow()`: the two
 * in-app shapes route inside the app, `http(s)`/`mailto`/`tel` open in the
 * OS's own handler after the editor's own `safeHref` rule (`keep()`), and
 * anything else does nothing.
 *
 * ⚠️ INSIDE A `[contenteditable="true"]` A PLAIN CLICK ONLY `preventDefault()`s, so
 * it places the caret and the editor's own link popover opens. Its "Open
 * link" calls `window.open`, which `main.tsx` (and `linksViaMain()`) replaces with `follow()`.
 *
 * A plain click on a NOTE link outside an editor asks first (`web/rich/noteLinks.ts`):
 * "Open" follows it — main's `routeInApp` opens the note in its own window
 * (`chrome/noteWindows.ts`) — and "Open as post-it" pops it out. ⌘/Ctrl opens at once.
 */

import { useEffect, type RefObject } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { keep } from '@piju/core/prose/html';
import { openNoteLinkMenu } from '../../../../resources/js/web/rich/noteLinks';
import { DESKTOP_BASE_URL } from '../session/session';
import { t } from '../../../../resources/js/lang/store.js';

/** `false` (or a rejection): this app does not hold it, so the link goes to the browser. `void`: handled elsewhere. */
type InApp = (kind: 'task' | 'note', id: number) => Promise<boolean> | void;

let inApp: InApp | null = null;

/** `DesktopWork` answers the in-app shapes for the route it is on. */
export function routeInApp(fn: InApp): () => void {
  inApp = fn;
  return () => { if (inApp === fn) inApp = null; };
}

/** The web's `noteIn()` shapes and the phone's `linkIn()`; a full URL counts only on the paired server. */
function linkIn(href: string): { kind: 'task' | 'note'; id: number; path: string } | null {
  let path = href;
  if (!href.startsWith('/')) {
    try {
      const url = new URL(href);
      if (url.origin !== new URL(DESKTOP_BASE_URL).origin) return null;
      path = url.pathname + url.search + url.hash;
    } catch { return null; }
  }
  const note = /^\/notes\/(\d+)\/open(?:[?#]|$)/.exec(path);
  // `/t/{id}` (the short link), `/items/{id}/open`, and the legacy `/tasks/items/{id}/open`.
  const task = /^\/(?:t\/(\d+)|(?:tasks\/)?items\/(\d+)\/open)(?:[?#]|$)/.exec(path);
  if (note) return { kind: 'note', id: Number(note[1]), path };
  return task ? { kind: 'task', id: Number(task[1] ?? task[2]), path } : null;
}

export function follow(href: string): void {
  const link = linkIn(href);
  if (link) {
    const out = () => { void openUrl(`${DESKTOP_BASE_URL}${link.path}`).catch(() => {}); };
    if (!inApp) return out();
    Promise.resolve(inApp(link.kind, link.id)).then(held => { if (held === false) out(); }, out);
    return;
  }
  const safe = keep(href);
  if (/^(https?|mailto|tel):/i.test(safe)) void openUrl(safe).catch(() => {});
}

/**
 * A window that owns no database (a task's, a note's): the editor's "Open
 * link" (`window.open`) goes where a clicked link goes, and a note link's
 * "Open as post-it" (`window.TasksNotePostIt`, `web/rich/globals.d.ts`'s three)
 * asks main, which owns the post-its.
 */
export function linksViaMain(postIt: (id: number) => void): void {
  window.open = (url?: string | URL) => { follow(String(url ?? '')); return null; };
  window.TasksNotePostIt = { tooNarrow: () => false, beingEdited: () => false, show: postIt };
}

/**
 * A plain press on a NOTE link outside an editor asks first — the web's popover:
 * "Open note" (`open`, `follow()` unless a window says otherwise) and "Open as
 * post-it" (`window.TasksNotePostIt`). `true` when it asked; ⌘/Ctrl, Shift, Alt,
 * a middle press, or a link inside an editor go on as before.
 */
export function askNoteLink(event: MouseEvent, link: Element, open: (href: string) => void = follow): boolean {
  if (event.type !== 'click' || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  if (link.closest('[contenteditable="true"], [data-postit-note]') || linkIn(link.getAttribute('href') ?? '')?.kind !== 'note') return false;
  openNoteLinkMenu(link as HTMLAnchorElement, { open: (_id, href) => open(href), label: t('note_open'), origin: new URL(DESKTOP_BASE_URL).origin });
  return true;
}

/** One capture-phase click handler on `a[href]` under `ref`. */
export function useLinkClicks(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const root = ref.current;
    if (root === null) return undefined;
    function onClick(event: MouseEvent) {
      const link = (event.target as Element | null)?.closest?.('a[href]');
      if (!link || !root!.contains(link)) return;
      event.preventDefault();
      // ⌘/Ctrl-click opens it even while editing, as the web's browser does.
      if (link.closest('[contenteditable="true"]') && !(event.metaKey || event.ctrlKey)) return;
      if (!askNoteLink(event, link)) follow(link.getAttribute('href') ?? '');
    }
    // `auxclick` too: a middle click fires no `click`, and the WebView's own
    // "open in a new window" is not a guard to rely on.
    root.addEventListener('click', onClick, true);
    root.addEventListener('auxclick', onClick, true);
    return () => {
      root.removeEventListener('click', onClick, true);
      root.removeEventListener('auxclick', onClick, true);
    };
  }, [ref]);
}
