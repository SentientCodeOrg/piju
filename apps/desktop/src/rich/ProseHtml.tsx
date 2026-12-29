/**
 * Read-only prose as the web draws it — D5 of
 * `dev-docs/2026-09-23-rich-editor-on-every-client.md`: `toHtml()` into a
 * `div.tasks-markdown`, the web's own CSS (`shared/rich.css`) on it, and
 * `links.tsx`'s click rule.
 *
 * ⚠️ ONLY `toHtml()`'s OUTPUT REACHES `innerHTML` (the plan's Constraints).
 * It escapes every text node and attribute itself; nothing else is ever
 * written here.
 *
 * ⚠️ `image: 'attachments'`: the CSP (`img-src 'self' asset:`) loads no
 * remote image, so one reads as its alt text — but this app's own
 * `/attachments/{id}/preview` stays an image, drawn from the cache by
 * `rich/images.ts` (a stand-in until then, or for good offline).
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Db } from '@piju/core/store/db';
import { SEES_BOARD } from '@piju/core/store/store';
import { toHtml, type HtmlContext } from '@piju/core/prose/html';
import { linkOptions } from '@piju/core/view/linkOptions';
import { foldTitle, wikiTargets } from '@piju/core/view/wikiTargets';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import type { LinkGroup } from '../../../../resources/js/web/rich/host';
import { domEntity } from '../../../../resources/js/web/entity';
import { desktopLocale } from '../screens/workLabels';
import { useLinkClicks } from './links';
import { imageFor, standInImages } from './images';

export const richWords = () => richEditorChrome[desktopLocale()] ?? richEditorChrome.en;

/** What a board's prose needs from this device's mirror: names, notes, and the `/` search. */
export interface DesktopProse {
  /** The whole roster names a mention; only `onBoard` people are offered (the web's `/assignable`). */
  people: { id: number; name: string; onBoard?: boolean }[];
  wiki: Map<string, number>;
  links(query: string, exclude?: number): Promise<LinkGroup[]>;
  /** An `/attachments/N/preview` image's drawable URL; null (or absent) keeps the stand-in. */
  image?(attachmentId: number): Promise<string | null>;
}

export function htmlContext(prose: DesktopProse): HtmlContext {
  return {
    mention: id => prose.people.find(person => person.id === id)?.name ?? null,
    unknown: richWords().mentionUnknown,
    wiki: title => prose.wiki.get(foldTitle(title)) ?? null,
    entity: domEntity,
  };
}

/** What an editor is seeded with: every href the server keeps, so the save writes it back (`html.ts`'s `hrefs`). */
export function seedContext(prose: DesktopProse): HtmlContext {
  return { ...htmlContext(prose), hrefs: 'server' };
}

/**
 * One board's names, notes and `/` search — a failed read still edits: nobody to name and no `/` search, never no box.
 * `exclude`: the open note, whose `[[Own title]]` must not link itself (`wikiTargets`).
 */
export async function readProse(db: Db, tenantId: number, spaceId: number, exclude?: number): Promise<DesktopProse> {
  try {
    const [people, wiki] = await Promise.all([
      db.all<{ id: number; name: string; on_board: number }>(
        `select id, name, (${SEES_BOARD}) as on_board from people where tenant_id = ? order by name`,
        [spaceId, tenantId, spaceId, tenantId]),
      wikiTargets(db, tenantId, spaceId, exclude),
    ]);
    return {
      people: people.map(person => ({ id: Number(person.id), name: person.name, onBoard: Boolean(person.on_board) })), wiki,
      links: async (query, exclude) => (await linkOptions(db, { tenantId, spaceId, query, exclude }))
        .map(group => ({ ...group, label: richWords().linkGroups[group.key] })),
      image: imageFor(tenantId),
    };
  } catch {
    return { people: [], wiki: new Map(), links: async () => [], image: imageFor(tenantId) };
  }
}

/**
 * Read once per board, re-read on each revision; the last answer stays drawn
 * while the next is in flight. Null until the first one lands, so an editor
 * is never seeded with nobody to name. A new `exclude` (another note of the
 * same board) keeps the previous read mounted while the next is in flight.
 * ⚠️ That read excluded the PREVIOUS note, so until its own read lands the
 * current note is dropped from its `wiki`: it draws unwritten, never self-linked.
 */
export function useDesktopProse(db: Db, at: { tenantId: number; spaceId: number; exclude?: number } | null, revision: number): DesktopProse | null {
  const [loaded, setLoaded] = useState<{ board: string; exclude?: number; prose: DesktopProse } | null>(null);
  const board = at ? `${at.tenantId}:${at.spaceId}` : null;
  const key = at ? `${board}:${at.exclude ?? ''}` : null;
  useEffect(() => {
    if (!at) return undefined;
    let active = true;
    const { tenantId, spaceId, exclude } = at;
    void readProse(db, tenantId, spaceId, exclude).then(prose => { if (active) setLoaded({ board: `${tenantId}:${spaceId}`, exclude, prose }); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is `at`
  }, [db, key, revision]);
  if (loaded === null || loaded.board !== board) return null;
  if (loaded.exclude === at?.exclude) return loaded.prose;
  const open = at?.exclude;
  return open === undefined ? loaded.prose : { ...loaded.prose, wiki: new Map([...loaded.prose.wiki].filter(([, id]) => id !== open)) };
}

/** What the read view renders with — `Notes.tsx` renders the same to list the headings it gives ids. */
export function readContext(prose: DesktopProse | null): HtmlContext {
  return prose
    ? { ...htmlContext(prose), image: 'attachments' }
    : { mention: () => null, unknown: richWords().mentionUnknown, image: 'attachments', entity: domEntity };
}

/** `anchorPrefix`: headings get `HeadingAnchors`' ids, so a contents list can jump to them. */
export function ProseHtml({ markdown, prose, anchorPrefix }: { markdown: string; prose: DesktopProse | null; anchorPrefix?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLinkClicks(ref);
  // Before paint, so a fresh body never shows a broken image first; again once the prose (its workspace) arrives.
  useLayoutEffect(() => standInImages(ref.current!, id => prose?.image?.(id)), [prose]);
  const html = toHtml(markdown, { ...readContext(prose), anchorPrefix });
  return <div ref={ref} className="tasks-markdown" dangerouslySetInnerHTML={{ __html: html }} />;
}
