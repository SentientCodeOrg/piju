/**
 * The phone's rich-editor page — D4 of
 * `dev-docs/2026-09-23-rich-editor-on-every-client.md`. The web's editor
 * (`web/rich/host.ts` + `editor.ts`) on the shared shell (`shell.ts`): the page
 * `editor=rich` serves, the kill switch, the comment composer and the templates
 * (plan M2, M3 of `dev-docs/2026-10-06-phone-live-editing-plan.md`).
 */
import { mountRichBox } from '../../../resources/js/web/rich/host';
// ⚠️ STATIC, SO `host.ts`'s `import('./editor')` IS THIS SAME MODULE, IN THIS SAME ONE SCRIPT.
import { checkOf, renderPastesWith } from '../../../resources/js/web/rich/editor';
import type { Command } from '../src/ui/editor/bridge';
import { host, startShell } from './shell';

/**
 * The formats the caret stands in, for the full-page editor's native bar —
 * read off the box's own markup (what the serialiser reads too), posted only
 * when the set changes.
 */
const TAGS: Record<string, Command> = {
  STRONG: 'bold', B: 'bold', EM: 'italic', I: 'italic', U: 'underline', S: 'strikeThrough', STRIKE: 'strikeThrough',
  DEL: 'strikeThrough', CODE: 'code', A: 'link', H1: 'h1', H2: 'h2', H3: 'h3', BLOCKQUOTE: 'quote',
  UL: 'insertUnorderedList', OL: 'insertOrderedList', MARK: 'highlight',
};
/** A collapsed caret's typing style: `execCommand('bold')` there writes no `<b>` until a key is typed. */
const TYPING = ['bold', 'italic', 'underline', 'strikeThrough'] as const;

function formats(): Set<Command> {
  const input = host.querySelector('[data-rich-input]');
  const node = window.getSelection()?.focusNode ?? null;
  const found = new Set<Command>();
  let listed = false;

  for (let at = node instanceof Element ? node : node?.parentElement ?? null; at && input?.contains(at) && at !== input; at = at.parentElement) {
    // The nearest item decides the list: a box in it is a checklist, never a bullet too.
    if (at.tagName === 'LI' && !listed) {
      listed = true;
      if (checkOf(at)) found.add('checklist');
      else if (at.parentElement) { const list = TAGS[at.parentElement.tagName]; if (list) found.add(list); }
      continue;
    }
    if (at.tagName === 'UL' || at.tagName === 'OL') continue;
    // A code block's `<code>` is not inline code.
    if (at.tagName === 'CODE' && at.closest('pre')) continue;
    const one = TAGS[at.tagName];
    if (one) found.add(one);
  }
  if (input && document.activeElement === input && typeof document.queryCommandState === 'function') {
    for (const one of TYPING) if (document.queryCommandState(one)) found.add(one);
  }

  return found;
}

startShell({
  renderPastes: renderPastesWith,
  mount: (island, ports) => mountRichBox(host, island, ports),
  formats,
  mention(input) {
    input.focus();
    document.execCommand('insertText', false, '@');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  },
});
