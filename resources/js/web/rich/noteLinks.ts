/**
 * A link to a NOTE, anywhere it is read rather than edited.
 *
 * A press on one shows the same small popover the editor shows (`.tasks-rich-link-menu`)
 * with "Open in new tab" and "Open as post-it" — never a navigation, because the
 * reader is usually in the middle of a task. The editor's own popover
 * (`editor.ts`) handles links inside a contenteditable and only borrows `noteIdOf`.
 *
 * Tier B (DOM, no React).
 */

import { t } from '../t';

export interface NoteLinkOptions {
  /** Replaces `window.open(href, '_blank', 'noopener')` — the desktop passes its own. */
  open?(id: number, href: string): void;
  /** Replaces the first row's text (default: "Open in new tab"). */
  label?: string;
  /** An extra origin (e.g. the hosted web app) whose absolute note URLs also count. */
  origin?: string;
}

/**
 * The note an address points at, or null.
 *
 * ⚠️ RELATIVE, OR THIS ORIGIN'S OWN. A post-it is a fetch to OUR endpoint, so an
 * address on another host that happens to end `/notes/5/open` must not match.
 */
export function noteIdOf(href: string | null | undefined, extra?: string): number | null {
  let path = String(href || '');

  for (const origin of [typeof window !== 'undefined' ? window.location.origin : '', extra || '']) {
    if (origin !== '' && path.startsWith(origin + '/')) {
      path = path.slice(origin.length);
    }
  }

  const found = /^\/notes\/(\d+)\/open(?:[?#]|$)/.exec(path);

  return found ? Number(found[1]) : null;
}

let current: { menu: HTMLElement; close(): void } | null = null;

function closeNoteLinkMenu(): void {
  current?.close();
}

export function openNoteLinkMenu(anchor: HTMLAnchorElement, options?: NoteLinkOptions): void {
  const href = anchor.getAttribute('href') || '';
  const id = noteIdOf(href, options?.origin);

  closeNoteLinkMenu();

  if (id === null) {
    return;
  }

  const menu = document.createElement('div');

  menu.className = 'tasks-rich-link-menu';
  menu.setAttribute('data-note-link-menu', '');
  menu.setAttribute('role', 'menu');
  menu.style.cssText = 'position:fixed;z-index:100000;left:0;top:0;';

  const rows = document.createElement('div');

  rows.className = 'tasks-rich-link-menu-actions';
  menu.appendChild(rows);

  const buttons: HTMLButtonElement[] = [];
  const row = (glyph: string, word: string, go: () => void): void => {
    const button = document.createElement('button');
    const icon = document.createElement('i');
    const text = document.createElement('span');

    button.type = 'button';
    button.className = 'tasks-rich-link-menu-item';
    button.setAttribute('role', 'menuitem');
    icon.className = 'fas ' + glyph;
    text.textContent = word;
    button.append(icon, text);
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      close();
      go();
      // Back to the link, unless a new tab took focus.
      if (document.hasFocus()) {
        anchor.focus();
      }
    });
    rows.appendChild(button);
    buttons.push(button);
  };

  row('fa-arrow-up-right-from-square', options?.label ?? t('open_in_new_tab'), () => {
    if (options?.open) {
      options.open(id, href);
    } else {
      window.open(href, '_blank', 'noopener');
    }
  });

  const postIt = window.TasksNotePostIt;

  if (postIt !== undefined && !postIt.tooNarrow()) {
    const pane = window.TasksNotesPane;
    const editing = postIt.beingEdited(id);

    // Same decision as `noteMenu.ts`: a note the Notes pane is editing closes there first.
    if (!editing || pane !== undefined) {
      row('fa-note-sticky', t('note_postit'), () => {
        if (editing && pane !== undefined) {
          pane.closeThenOpenPostIt(id);
        } else {
          postIt.show(id);
        }
      });
    }
  }

  document.body.appendChild(menu);

  const at = anchor.getBoundingClientRect();
  const box = menu.getBoundingClientRect();
  const left = Math.max(8, Math.min(at.left, window.innerWidth - box.width - 8));
  const below = at.bottom + 4;
  const top = below + box.height > window.innerHeight - 8 ? Math.max(8, at.top - box.height - 4) : below;

  // RTL mirrors: the menu's trailing edge meets the link's.
  const rtl = getComputedStyle(document.documentElement).direction === 'rtl' || document.documentElement.dir === 'rtl';
  const placed = rtl ? Math.max(8, Math.min(at.right - box.width, window.innerWidth - box.width - 8)) : left;

  menu.style.left = placed + 'px';
  menu.style.top = top + 'px';

  const away = (event: Event): void => {
    if (!(event.target instanceof Node) || !menu.contains(event.target)) {
      close();
    }
  };
  // ⚠️ EVERY KEY THE MENU HANDLES IS STOPPED HERE (capture on window, before the
  // page's own listeners): Escape must not also close the task panel, arrows must not
  // move the list cursor.
  const keys = (event: KeyboardEvent): void => {
    const stop = (): void => { event.preventDefault(); event.stopImmediatePropagation(); };
    const key = event.key;
    const now = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const focusAt = (n: number): void => buttons[(n + buttons.length) % buttons.length].focus();

    if (key === 'Escape') {
      stop();
      close();
      anchor.focus();
    } else if (key === 'Tab') {
      close();
    } else if (key === 'ArrowDown' || key === 'ArrowRight') {
      stop();
      focusAt(now + 1);
    } else if (key === 'ArrowUp' || key === 'ArrowLeft') {
      stop();
      focusAt(now - 1);
    } else if (key === 'Home' || key === 'End') {
      stop();
      focusAt(key === 'Home' ? 0 : -1);
    } else if ((key === 'Enter' || key === ' ') && now >= 0) {
      stop();
      buttons[now].click();
    }
  };

  function close(): void {
    menu.remove();
    document.removeEventListener('pointerdown', away, true);
    window.removeEventListener('keydown', keys, true);
    document.removeEventListener('scroll', close, true);
    window.removeEventListener('resize', close);

    if (current?.menu === menu) {
      current = null;
    }
  }

  document.addEventListener('pointerdown', away, true);
  window.addEventListener('keydown', keys, true);
  document.addEventListener('scroll', close, true);
  window.addEventListener('resize', close);
  current = { menu, close };
  buttons[0].focus();
}

const wired = new WeakSet<object>();

/**
 * One delegated capture listener: a plain primary press on a note link outside
 * a contenteditable and outside a post-it/feed row that already opens a post-it
 * (`[data-postit-note]`) or the Notes pane's "Linked from" list (navigation, not prose) shows the menu. ⌘/ctrl/shift/alt/middle keep the browser's own.
 */
export function wireNoteLinks(root: Document | HTMLElement, options?: NoteLinkOptions): void {
  if (wired.has(root)) {
    return;
  }

  wired.add(root);
  root.addEventListener('click', (raw) => {
    const event = raw as MouseEvent;
    const target = event.target;

    if (event.defaultPrevented || event.button !== 0
      || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
      || !(target instanceof Element)) {
      return;
    }

    const anchor = target.closest<HTMLAnchorElement>('a[href]');

    if (anchor === null || noteIdOf(anchor.getAttribute('href'), options?.origin) === null
      || anchor.closest('[contenteditable="true"], [data-postit-note], [data-testid$="-backlinks"]') !== null) {
      return;
    }

    event.preventDefault();
    openNoteLinkMenu(anchor, options);
  }, true);
}
