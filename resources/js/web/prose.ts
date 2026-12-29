/**
 * The web's way into `toHtml()`: the server's `prose` wire → an `HtmlContext`.
 *
 * ⚠️ MAPS ARE READ WITH `Object.hasOwn`, never `wire.wiki?.[key]`: that is a
 * function for `[[constructor]]`, and a bare lookup would draw it as a link.
 */

import { foldTitle } from '@piju/core/view/wikiTargets';
import { toHtml as coreToHtml, renderWithHeadings as coreRenderWithHeadings, type HtmlContext, type HtmlHeading, type ProseWire } from '@piju/core/prose/html';
import { domEntity } from './entity';
import { read } from './write';
import { t } from './t';

/** The text as the one paragraph it is — never markup, whatever it held. */
function plain(source: string | null): string {
  const text = (source ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  return text === '' ? '' : '<p>' + text + '</p>';
}

/**
 * ⚠️ EVERY WEB CALL SITE GOES THROUGH THESE TWO, NEVER THE CORE'S. The parse
 * is pure but recursive: a body nested past the engine's stack throws during
 * render, and an unguarded throw makes the page unopenable for everyone —
 * including whoever could delete the comment. A throw falls back to the escaped
 * text, which is always safe and always readable.
 */
export function toHtml(source: string | null, ctx: HtmlContext): string {
  try {
    return coreToHtml(source, ctx);
  } catch {
    return plain(source);
  }
}

export function renderWithHeadings(source: string | null, ctx: HtmlContext): { html: string; headings: HtmlHeading[] } {
  try {
    return coreRenderWithHeadings(source, ctx);
  } catch {
    return { html: plain(source), headings: [] };
  }
}

/** Every name any wire has told this page — what a paste resolves against. */
const known: Record<string, string> = {};

export function contextFor(wire: ProseWire, opts: { wiki?: boolean; anchorPrefix?: string } = {}): HtmlContext {
  Object.assign(known, wire.people);

  const wiki = wire.wiki;
  const ctx: HtmlContext = {
    mention: (id) => (Object.hasOwn(wire.people, id) ? wire.people[id] : null),
    unknown: wire.unknown,
    hrefs: 'server',
    entity: domEntity,
  };

  if (opts.wiki && wiki !== null) {
    ctx.wiki = (title) => (Object.hasOwn(wiki, foldTitle(title)) ? wiki[foldTitle(title)] : null);
  }

  if (opts.anchorPrefix !== undefined) {
    ctx.anchorPrefix = opts.anchorPrefix;
  }

  return ctx;
}

/** A pasted body has no wire of its own: the merged names, no wiki. */
export function pasteContext(): HtmlContext {
  return {
    mention: (id) => (Object.hasOwn(known, id) ? known[id] : null),
    unknown: t('mention_unknown'),
    hrefs: 'server',
    entity: domEntity,
  };
}

/** Ask `/mentions/names` only for ids no wire has named yet. */
export async function ensureNames(ids: number[]): Promise<void> {
  const missing = [...new Set(ids)].filter((id) => !Object.hasOwn(known, id));

  if (missing.length === 0) {
    return;
  }

  const result = await read('/mentions/names?ids=' + missing.join(','));

  if (result.kind === 'ok' && result.body.people !== null && typeof result.body.people === 'object') {
    Object.assign(known, result.body.people);
  }
}

/** The `names` port of a prose box: this reader's name for each mention id, asking only for ids no wire has named. */
export async function namesFor(ids: number[]): Promise<Record<number, string>> {
  await ensureNames(ids);

  return Object.fromEntries(ids.filter((id) => Object.hasOwn(known, id)).map((id) => [id, known[id]]));
}

/**
 * `editor.renderPastesWith()`'s renderer on the web: name every `<@id>` the
 * paste carries, then draw it. A rejected lookup rejects the paste, which the
 * editor answers with the plain text.
 */
export async function renderPaste(markdown: string): Promise<string> {
  await ensureNames([...markdown.matchAll(/<@(\d{1,18})>/g)].map((m) => Number(m[1])));

  return toHtml(markdown, pasteContext());
}
