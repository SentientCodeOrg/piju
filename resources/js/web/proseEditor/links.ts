/**
 * B5 (collaborative-editing plan §7 P1): L1 the link panel, L2 the link popover,
 * L3 a pasted address, K8 the panel's keys.
 *
 * Reference: `rich/editor.ts` `openLink`/`applyLink`/`removeLink`/`markTarget`
 * (`:3469-3990`), `openLinkMenu` (`:3652`), the click on a link (`:5357`), the
 * panel's keydown (`:5036`), `insertPastedLink` (`:1893`).
 *
 * ⚠️ THE PANEL REMEMBERS A RANGE, NOT A MARKER SPAN. The old editor had to put a
 * `span` in the document because a DOM Range did not survive focus moving into
 * the panel's fields. A ProseMirror selection does, but the range is also kept
 * in plugin state (mapped through every transaction, remote ones included) so a
 * peer's edit while the panel is open moves the link with the words.
 *
 * ⚠️ `ANNOUNCED, NOT CALLED`: B1's `format()` dispatches `prose:do` with
 * `detail.action === 'link'` for the bar button, ⌘K and the Format menu; this
 * module listens ONCE (plugin view, taken back on destroy).
 *
 * ⚠️ B6's ENTRY POINT is {@link pasteLink}: `paste.ts` calls it with
 * `soleUrl(text)` for a `text/plain` paste, and falls back to its own handling
 * when it answers false.
 */
import { Fragment, type Mark } from 'prosemirror-model';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

import { resolve, soleUrl } from '../linkTitle';
import { noteIdOf } from '../rich/noteLinks';
import { safeHref } from '../rich/text';
import { DO_EVENT, wordsBetween } from './commands';
import { schema } from './schema';
import { dismissPanels } from './toolbar';
import { mappingOf, QUIET_META, type BoxContext, type ChromeHandlersOf, type PluginsOf } from './types';

export { soleUrl };

interface Span {
  from: number;
  to: number;
  /** The panel/popover is about an existing link, not a selection. */
  existing?: boolean;
}

type Spans = Record<string, Span>;

/** What the box remembers: `panel`, `menu`, and one `link-N` per pasted address awaiting its title. */
const spans = new PluginKey<Spans>('links');

const LINK = schema.marks.link;
let pendingLinks = 0;

/** Each span through the transaction: `mappingOf`, so a peer's edit (one whole-doc replace) keeps it on its words. */
function track(tr: Transaction, value: Spans): Spans {
  const next: Spans = {};
  const mapping = mappingOf(tr);

  for (const [key, span] of Object.entries(value)) {
    const from = mapping.map(span.from, 1);

    next[key] = { ...span, from, to: Math.max(from, mapping.map(span.to, -1)) };
  }

  return next;
}

/** Remember (or with null, forget) one span; `extra` rides in the same transaction. */
function put(view: EditorView, key: string, span: Span | null, tr = view.state.tr): void {
  view.dispatch(tr.setMeta(spans, { [key]: span }));
}

function spanOf(state: EditorState, key: string): Span | undefined {
  return spans.getState(state)?.[key];
}

/** The run of one link mark around `pos`, or null when `pos` is not in a link. */
function linkAt(state: EditorState, pos: number): (Span & { href: string }) | null {
  const $pos = state.doc.resolve(pos);
  const mark: Mark | undefined = [$pos.nodeAfter, $pos.nodeBefore]
    .map((node) => node?.marks.find((m) => m.type === LINK))
    .find((m) => m !== undefined);

  if (mark === undefined) {
    return null;
  }

  const base = $pos.start();
  let start = -1;
  let found: Span | null = null;

  const close = (end: number): void => {
    if (start >= 0 && found === null && start <= pos && pos <= end) {
      found = { from: start, to: end, existing: true };
    }

    start = -1;
  };

  $pos.parent.forEach((child, offset) => {
    if (child.marks.some((m) => m.eq(mark))) {
      start = start < 0 ? base + offset : start;
    } else {
      close(base + offset);
    }
  });
  close($pos.end());

  return found === null ? null : { ...(found as Span), href: String(mark.attrs.href ?? '') };
}

/**
 * The wiki atom at exactly `pos` as a one-position run, its href the reader's
 * own (empty when no note has the title yet). A `[[title]]` is an atom, not a
 * link mark, so `linkAt` never sees it.
 */
function wikiAt(state: EditorState, pos: number): (Span & { href: string; title: string }) | null {
  const node = pos >= 0 && pos < state.doc.content.size ? state.doc.nodeAt(pos) : null;

  return node === null || node.type !== schema.nodes.wiki
    ? null
    : { from: pos, to: pos + 1, existing: true, href: '', title: String(node.attrs.title) };
}

/** `placeMenu`: below the caret (or the named rectangle), above when the window has no room, never over the bar. */
function place(ctx: BoxContext, menu: HTMLElement, at?: { top: number; bottom: number; left: number }): void {
  try {
    const { box, view } = ctx;
    let caret = at ?? view.coordsAtPos(view.state.selection.head);

    if (!caret.top && !caret.bottom) {
      const field = box.querySelector('[data-rich-input]')!.getBoundingClientRect();

      caret = { top: field.top, bottom: field.top + 20, left: field.left };
    }

    const boxAt = box.getBoundingClientRect();
    const height = menu.offsetHeight || 0;
    const above = caret.top - boxAt.top - height - 4;
    let top = caret.bottom - boxAt.top + 4;

    if (window.innerHeight && caret.bottom + height + 8 > window.innerHeight) {
      top = above;
    }

    if (at) {
      const bar = box.querySelector('.tasks-rich-bar')?.getBoundingClientRect();

      if (bar?.height && caret.bottom + height + 8 > bar.top) {
        top = above;
      }
    }

    menu.style.top = (at ? top : Math.max(0, top)) + 'px';
    menu.style.bottom = 'auto';

    if (at) {
      const room = Math.max(4, (box.clientWidth || 0) - (menu.offsetWidth || 0) - 4);

      menu.style.left = Math.max(4, Math.min(caret.left - boxAt.left, room)) + 'px';
    }
  } catch {
    // The sheet's placement stands.
  }
}

const part = <T extends HTMLElement>(root: ParentNode, selector: string): T | null => root.querySelector<T>(selector);

// ------------------------------------------------------------ L1: the panel

/** Open the panel over the link the caret is in, or the selected words, or a bare caret. */
function openLink(ctx: BoxContext, edit?: Span & { href: string }): void {
  const { box, view } = ctx;
  const panel = part<HTMLElement>(box, '[data-rich-link]');

  if (panel === null) {
    return;
  }

  dismissPanels(ctx);

  const { selection } = view.state;
  const existing = edit ?? linkAt(view.state, selection.from);
  // A selection across blocks has no one run of words to link: the caret stands in for it.
  const target: Span = existing ?? (selection.$from.sameParent(selection.$to)
    ? { from: selection.from, to: selection.to }
    : { from: selection.from, to: selection.from });

  put(view, 'panel', { from: target.from, to: target.to, existing: existing !== null });

  const text = part<HTMLInputElement>(panel, '[data-rich-link-text]')!;
  const url = part<HTMLInputElement>(panel, '[data-rich-link-url]')!;
  const remove = part<HTMLElement>(panel, '[data-rich-link-remove]');

  text.value = wordsBetween(ctx, target.from, target.to);
  url.value = existing === null ? '' : existing.href;

  if (remove !== null) {
    remove.hidden = existing === null;
  }

  panel.hidden = false;
  place(ctx, panel);
  url.focus();
  url.select();
}

/** Take the link off `span`, keeping the words. */
function unlink(ctx: BoxContext, span: Span): void {
  const { view } = ctx;
  const wiki = wikiAt(view.state, span.from);

  view.focus();
  // A wiki link comes off as its title in plain text, in the marks around it.
  view.dispatch(wiki === null
    ? view.state.tr.removeMark(span.from, span.to, LINK)
    : view.state.tr.replaceWith(wiki.from, wiki.to, schema.text(wiki.title, view.state.doc.resolve(wiki.from).marks())));
}

/** Make the link the panel describes, or take the existing one off. */
function applyLink(ctx: BoxContext, remove: boolean): void {
  const { box, view } = ctx;
  const panel = part<HTMLElement>(box, '[data-rich-link]');
  const target = spanOf(view.state, 'panel');

  if (panel === null) {
    return;
  }

  const words = part<HTMLInputElement>(panel, '[data-rich-link-text]')!.value;
  const href = safeHref(part<HTMLInputElement>(panel, '[data-rich-link-url]')!.value);

  panel.hidden = true;
  put(view, 'panel', null);
  view.focus();

  if (target === undefined) {
    return;
  }

  // ⚠️ REMOVE IS NOT CANCEL: it takes the link off an existing one and does nothing to a selection.
  if (remove) {
    if (target.existing) {
      unlink(ctx, target);
    }

    return;
  }

  // ⚠️ AN EMPTY OR REFUSED ADDRESS LEAVES THE PROSE ALONE: a link to nowhere is worse than none.
  if (href === '') {
    return;
  }

  const { doc } = view.state;
  const $from = doc.resolve(target.from);

  if (!$from.parent.type.allowsMarkType(LINK)) {
    return;
  }

  const text = words.trim() === '' ? href : words;
  const link = LINK.create({ href });
  const tr = view.state.tr;

  if (target.from < target.to && text === wordsBetween(ctx, target.from, target.to)) {
    // Same words: only the mark changes, so bold, highlight and the rest stay.
    tr.removeMark(target.from, target.to, LINK).addMark(target.from, target.to, link);
  } else {
    const marks = (doc.resolve(target.from).nodeAfter?.marks ?? $from.marks()).filter((m) => m.type !== LINK);

    tr.replaceWith(target.from, target.to, schema.text(text, link.addToSet(marks)));
  }

  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, target.from + text.length)));
}

// ------------------------------------------------------------ L2: the popover

function closeMenu(box: Element): void {
  const pop = part<HTMLElement>(box, '[data-rich-link-menu]');

  if (pop !== null) {
    pop.hidden = true;
  }
}

/** Answer a press on a link with what can be done to it. */
function openMenu(ctx: BoxContext, run: Span & { href: string }, anchor: Element, wiki = false): void {
  const { box, view } = ctx;
  const pop = part<HTMLElement>(box, '[data-rich-link-menu]');

  if (pop === null) {
    return;
  }

  dismissPanels(ctx);
  put(view, 'menu', run);

  // ⚠️ EVERY ROW IS SET ON EVERY OPEN: this popover is one element reused for every link in the box.
  const isNote = noteIdOf(run.href) !== null;
  const postit = part<HTMLElement>(pop, '[data-rich-link-postit]');
  const going = part<HTMLElement>(pop, '[data-rich-link-go]');
  const shown = part<HTMLElement>(pop, '[data-rich-link-menu-url]');
  const edit = part<HTMLElement>(pop, '[data-rich-link-edit]');

  // A wiki link has no address to edit: Remove turns it back into text, Open follows it once its note exists.
  if (edit !== null) {
    edit.hidden = wiki;
  }

  if (postit !== null) {
    postit.hidden = !(isNote && window.TasksNotePostIt && !window.TasksNotePostIt.tooNarrow());
  }

  if (going !== null) {
    going.hidden = wiki && run.href === '';
  }

  if (shown !== null) {
    shown.hidden = isNote || wiki;
    shown.textContent = run.href;
    shown.setAttribute('title', run.href);
  }

  pop.hidden = false;
  place(ctx, pop, anchor.getBoundingClientRect());
}

/** Run one of the popover's rows on the link it was opened for. */
function menuRow(ctx: BoxContext, row: string): void {
  const { box, view } = ctx;
  const run = spanOf(view.state, 'menu');
  const wiki = run === undefined ? null : wikiAt(view.state, run.from);
  const link = run === undefined ? null : wiki === null ? linkAt(view.state, run.from) : { ...wiki, href: ctx.wikis.get(wiki.title) ?? '' };

  if (row === 'edit') {
    if (link !== null) {
      openLink(ctx, link);
    }

    return;
  }

  closeMenu(box);

  if (link === null) {
    return;
  }

  if (row === 'off') {
    unlink(ctx, link);
  } else if (row === 'postit') {
    const note = noteIdOf(link.href) ?? 0;

    if (note > 0 && window.TasksNotePostIt) {
      window.TasksNotePostIt.show(note);
    }
  } else {
    // ⚠️ `safeHref` ON THE WAY OUT TOO: the popover cannot open a scheme the prose cannot hold.
    const where = safeHref(link.href);

    if (where !== '') {
      window.open(where, '_blank', 'noopener');
    }
  }
}

// ------------------------------------------------------------ L3: a pasted address

/**
 * What B6's paste handler calls for a `text/plain` paste that is one address:
 * `pasteLink(ctx, soleUrl(text))`. Answers whether the paste was handled here
 * (false: not an address, a refused scheme, or no room for a link; B6 pastes it
 * as text). The address goes in AT ONCE as a link, and takes the page's title
 * when it resolves, a commit moment (§3.1 C2). Never loses the paste.
 */
export function pasteLink(ctx: BoxContext, url: string | null): boolean {
  const { view } = ctx;
  const href = url === null ? '' : safeHref(url);

  if (url === null || href === '' || !view.editable || !view.state.selection.$from.parent.type.allowsMarkType(LINK)) {
    return false;
  }

  const { from, to, $from } = view.state.selection;
  const marks = $from.marks().filter((m) => m.type !== LINK);
  const tr = view.state.tr.replaceWith(from, to, Fragment.from([
    schema.text(url, LINK.create({ href }).addToSet(marks)),
    // The zero-width space keeps the caret OUTSIDE the link, so what is typed next is not part of it.
    schema.text('​', marks),
  ]));
  const token = 'link-' + String(++pendingLinks);

  put(view, token, { from, to: from + url.length }, tr.setSelection(TextSelection.create(tr.doc, from + url.length + 1)));

  // The page's own resolver when it published one (the harness and the desktop do), the module's otherwise.
  void (window.TasksLinkTitle?.resolve ?? resolve)(url).then((found) => {
    if (view.isDestroyed) {
      return;
    }

    const span = spanOf(view.state, token);

    // Forgotten whatever happens: the reader deleted it or undid the paste, or it settled.
    put(view, token, null, undefined);

    if (span === undefined || span.from >= span.to || found === null || !view.state.doc.rangeHasMark(span.from, span.to, LINK)) {
      return;
    }

    const at = view.state.doc.resolve(span.from).nodeAfter?.marks ?? [];

    view.dispatch(view.state.tr.replaceWith(span.from, span.to, schema.text(found.title, at)).setMeta(QUIET_META, true));
    ctx.commit();
  });

  return true;
}

// ------------------------------------------------------------ the module

export const plugins: PluginsOf = (ctx) => [
  new Plugin<Spans>({
    key: spans,
    state: {
      init: () => ({}),
      apply(tr, value) {
        const next = tr.docChanged ? track(tr, value) : { ...value };
        const patch = tr.getMeta(spans) as Record<string, Span | null> | undefined;

        for (const [key, span] of Object.entries(patch ?? {})) {
          if (span === null) {
            delete next[key];
          } else {
            next[key] = span;
          }
        }

        return next;
      },
    },
    props: {
      handleDOMEvents: {
        // L2: a press on a link in an editable box. ⌘/⇧/⌥-click is the browser's own "open elsewhere".
        click(view, event) {
          const target = event.target as Element | null;
          const anchor = target?.closest?.('a') ?? null;
          const wikiDom = target?.closest?.('[data-wiki-title]') ?? null;

          // A `[[title]]` atom (an <a> when its note exists, a <span> when not) gets the same popover, without Edit.
          if (view.editable && !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
            && wikiDom !== null && view.dom.contains(wikiDom)) {
            const at = view.posAtDOM(wikiDom, 0);
            const wiki = wikiAt(view.state, at) ?? wikiAt(view.state, at - 1);

            if (wiki !== null) {
              event.preventDefault();
              openMenu(ctx, { ...wiki, href: ctx.wikis.get(wiki.title) ?? '' }, wikiDom, true);

              return true;
            }
          }

          // ⚠️ A READ-ONLY BOX LEAVES THE PRESS TO THE BROWSER, so the tap rule is applied here: the schema
          // keeps what the server keeps (a `data:image` href), which is more than a box should navigate to.
          if (!view.editable && anchor !== null && view.dom.contains(anchor) && anchor.hasAttribute('href')
            && safeHref(anchor.getAttribute('href')) === '') {
            event.preventDefault();

            return true;
          }

          if (!view.editable || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
            || anchor === null || !view.dom.contains(anchor) || anchor.hasAttribute('data-wiki-title')) {
            return false;
          }

          const run = linkAt(view.state, view.posAtDOM(anchor, 0));

          if (run === null) {
            return false;
          }

          event.preventDefault();
          openMenu(ctx, run, anchor);

          return true;
        },
      },
    },
    // Rebuilt when a fill swaps the state, so everything here is idempotent and taken back.
    view() {
      const { box } = ctx;
      const onDo = (event: Event): void => {
        if ((event as CustomEvent<{ action?: string }>).detail?.action === 'link') {
          openLink(ctx);
        }
      };
      // K8: ENTER APPLIES AND ESCAPE CANCELS, in the panel's own fields.
      const onKey = (event: KeyboardEvent): void => {
        if (!(event.target as Element | null)?.closest?.('[data-rich-link]')) {
          return;
        }

        if (event.key === 'Enter') {
          event.preventDefault();
          applyLink(ctx, false);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          // The drawer must survive it.
          event.stopPropagation();
          part<HTMLElement>(box, '[data-rich-link]')!.hidden = true;
          put(ctx.view, 'panel', null);
          ctx.view.focus();
        }
      };

      box.addEventListener(DO_EVENT, onDo);
      box.addEventListener('keydown', onKey);

      return {
        destroy() {
          box.removeEventListener(DO_EVENT, onDo);
          box.removeEventListener('keydown', onKey);
        },
      };
    },
  }),
];

export const chromeHandlers: ChromeHandlersOf = (ctx) => [
  { selector: '[data-rich-link-apply]', run: () => applyLink(ctx, false) },
  { selector: '[data-rich-link-remove]', run: () => applyLink(ctx, true) },
  { selector: '[data-rich-link-edit]', run: () => menuRow(ctx, 'edit') },
  { selector: '[data-rich-link-off]', run: () => menuRow(ctx, 'off') },
  { selector: '[data-rich-link-postit]', run: () => menuRow(ctx, 'postit') },
  { selector: '[data-rich-link-go]', run: () => menuRow(ctx, 'go') },
];
