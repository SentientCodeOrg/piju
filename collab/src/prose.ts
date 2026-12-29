/**
 * The document side of a room: seed, materialise and fold, through the SAME bridge the
 * editor uses (`proseEditor/{schema,markdown,content}.ts`, read-only here) over a linkedom
 * document. Plan dev-docs/2026-10-05-collaborative-editing-build-plan.md §5.4.
 *
 * A room's Y doc holds one `Y.XmlFragment` named {@link FRAGMENT}, bound by y-prosemirror
 * on every client.
 */
import { parseHTML } from 'linkedom';
import { Fragment, type Node as PMNode } from 'prosemirror-model';
import { DIFF_EQUAL, DIFF_INSERT, diffText1, diffText2, patchApply, patchMake, type Patch } from 'diff-match-patch-es';
import { prosemirrorToYXmlFragment, updateYFragment, yXmlFragmentToProseMirrorRootNode } from 'y-prosemirror';
import * as Y from 'yjs';

import type { HtmlContext } from '@piju/core/prose/html';
import { contentOf } from '../../resources/js/web/proseEditor/content';
import { toDoc, toMarkdownOf } from '../../resources/js/web/proseEditor/markdown';
import { schema } from '../../resources/js/web/proseEditor/schema';

/** The fragment every client's `ySyncPlugin` binds. */
export const FRAGMENT = 'prosemirror';

/** The transaction origin of a server-side fold: a remote change to every client. */
export const FOLD = 'fold';

const { document } = parseHTML('<!doctype html><html><body></body></html>') as unknown as { document: Document };

/**
 * §5.4: names nobody, writes every `[[…]]` as `wiki {title}` (the web renders both kinds with
 * wiki on), and keeps every href as the server does (the fidelity test's context).
 */
export const SEED_CTX: HtmlContext = { mention: () => null, unknown: '', wiki: () => null, hrefs: 'server' };

/** D3: trimmed exactly as `TaskNoteService::bodyOf` compares. */
const tidy = (md: string): string => md.replace(/\r\n/g, '\n').trim();

/** What the doc saves as. */
export function materialise(doc: Y.Doc): string {
  return tidy(toMarkdownOf(yXmlFragmentToProseMirrorRootNode(doc.getXmlFragment(FRAGMENT), schema), document));
}

/**
 * What a room seeded from `markdown` would save as: B's spelling, through the Y round trip
 * too (y-prosemirror drops a mark from an inline atom, so `*a  \nb*` comes back as
 * `*a*  \n*b*` — measured on one synthetic body).
 */
export function respell(markdown: string): string {
  const doc = new Y.Doc();

  prosemirrorToYXmlFragment(toDoc(markdown, SEED_CTX, document), doc.getXmlFragment(FRAGMENT));

  return materialise(doc);
}

/** Would a doc seeded from `markdown` keep everything it says? (§5.4 `unsayable`) */
export const sayable = (markdown: string, spelled = respell(markdown)): boolean => contentOf(markdown) === contentOf(spelled);

/** Each of `md`'s content tokens, counted, minus those of `spelled`: what B drops of it (a negative count is one B adds). */
function dropped(md: string, spelled: string): Map<string, number> {
  const n = new Map<string, number>();

  contentOf(md).split('\u0001').forEach((t) => n.set(t, (n.get(t) ?? 0) + 1));
  contentOf(spelled).split('\u0001').forEach((t) => n.set(t, (n.get(t) ?? 0) - 1));

  return n;
}

/**
 * Can a room take the outside write `before` → `after`? {@link sayable} of `after`, or, when `before`
 * was itself unsayable, B dropping nothing of `after` it did not already drop of `before`.
 *
 * ⚠️ THE WRITE, NOT THE WHOLE BODY (note 27, 2026-10-20): one link written twice back to back, which B
 * merges into one, made every later outside write to that note "unsayable" — each kept as a copy while
 * the room's close put its older text back. A sayable `before` keeps the exact check, order included.
 */
export function sayableEdit(before: string, after: string, spelled = respell(after)): boolean {
  if (sayable(after, spelled)) {
    return true;
  }

  const was = respell(before);

  if (sayable(before, was)) {
    return false;
  }

  const lost = dropped(before, was);

  return [...dropped(after, spelled)].every(([token, n]) => n <= (lost.get(token) ?? 0) || n <= 0);
}

/**
 * Write `markdown` into an empty doc. False, and nothing written, when B would lose
 * something the body says (`unsayable`, §5.4).
 */
export function seed(doc: Y.Doc, markdown: string): boolean {
  if (!sayable(markdown)) {
    return false;
  }

  doc.transact(() => prosemirrorToYXmlFragment(toDoc(markdown, SEED_CTX, document), doc.getXmlFragment(FRAGMENT)), 'seed');

  return true;
}

/** How far from its own place a hunk's text may stand and still count as there (diff-match-patch's `Match_Distance`). */
const NEAR = 1000;

/** How far `pattern`'s nearest occurrence stands from `at`; Infinity beyond {@link NEAR}. */
function distance(text: string, pattern: string, at: number): number {
  let best = Infinity;

  for (let i = text.indexOf(pattern, Math.max(0, at - NEAR)); i !== -1 && i <= at + NEAR; i = text.indexOf(pattern, i + 1)) {
    best = Math.min(best, Math.abs(i - at));
  }

  return best;
}

/**
 * The doc already says what this hunk would write, at least as near its place as what it would replace.
 * ⚠️ A PURE DELETION IS NEVER THERE: its `text2` is bare context, which the room's typing inside it
 * moved, so both distances were Infinity and the outside writer's delete was silently undone (P8 review B1).
 * A new block is there only where its line ends as it does in `to`: an agent's `Call Bob` is not the
 * room's `Call Bob tomorrow`. `ponytail:` a past room text that is a prefix of the room's new line folds
 * as an addition; `room.offered` (`server.ts`) covers the flush, the one writer of the room's own past text.
 */
function landed(current: string, to: string, hunk: Patch): boolean {
  const ins = hunk.diffs.find(([op]) => op === DIFF_INSERT)?.[1];

  if (ins === undefined) {
    return false;
  }

  const text2 = diffText2(hunk.diffs) + (ins.startsWith('\n') ? `${to}\n`[hunk.start2 + hunk.length2] : '');
  const after = distance(`${current}\n`, text2, hunk.start2);

  return after !== Infinity && after <= distance(current, diffText1(hunk.diffs), hunk.start2);
}

/** Each word's count. */
function bag(text: string, sign = 1, into = new Map<string, number>()): Map<string, number> {
  for (const w of text.split(/\s+/).filter(Boolean)) {
    into.set(w, (into.get(w) ?? 0) + sign);
  }

  return into;
}

/**
 * P8 review B1/B2: the fold changed exactly the words its hunks change — `current`, minus `from`'s words,
 * plus those of `from` with the hunks applied. diff-match-patch's own placement fails that on a reorder
 * (`firstond para`) or a move next to the typist's line (a paragraph twice); refused, the outside text
 * takes the copy or comment path (D13) instead of being garbled into the room.
 * ⚠️ WHOLE WORDS, NEVER A HUNK'S OWN TEXT: its context cuts the word at its edge, and an insert touching
 * that word never cancels (`日本語大和` cut to `本語大和`). Text with no spaces is one word a line, so every
 * CJK fold was refused and its column kept as a false copy (the restart of 2026-10-06, plan §11).
 */
function sane(patches: Patch[], from: string, current: string, next: string): boolean {
  const want = bag(patchApply(patches, from)[0] as string, 1, bag(from, -1, bag(current)));
  const got = bag(next);

  // A word the room had already removed (want < 0) is no evidence either way.
  return [...new Set([...want.keys(), ...got.keys()])].every((w) => (want.get(w) ?? 0) < 0 || (want.get(w) ?? 0) === (got.get(w) ?? 0));
}

/**
 * P8: blocks added at the END of a line of `from` (an agent appending a paragraph: `update_note`,
 * `update_task`) land at the end of that line in the doc too. diff-match-patch places them right
 * after the line's old end, so words the room typed onto that line since its last store were cut
 * off it into the new block: the paragraph under the typist's caret was split, and their next
 * keystrokes (in flight, anchored in the old half) landed on the wrong side of the agent's line.
 * Moving the rest of the line back in front keeps that paragraph whole and its Y items untouched.
 * `ponytail:` line ends only; blocks added at a line START where the room typed are the mirror case.
 */
function atLineEnds(patches: Patch[], next: string): string {
  for (const { diffs, start2 } of patches) {
    const at = diffs.findIndex(([op]) => op !== DIFF_EQUAL);
    const ins = diffs[at];
    const pre = diffs.slice(0, at).map(([, t]) => t).join('');
    const post = diffs.slice(at + 1).map(([op, t]) => (op === DIFF_EQUAL ? t : '\0')).join('');

    if (ins?.[0] !== DIFF_INSERT || !ins[1].startsWith('\n') || !(post === '' || post.startsWith('\n'))) {
      continue;
    }

    const needle = pre + ins[1];
    let q = -1;

    for (let i = next.indexOf(needle); i !== -1; i = next.indexOf(needle, i + 1)) {
      q = q === -1 || Math.abs(i - start2) < Math.abs(q - start2) ? i : q;
    }

    const cut = q + needle.length;
    const end = next.indexOf('\n', cut) === -1 ? next.length : next.indexOf('\n', cut);

    if (q !== -1 && cut < end && next.slice(end).startsWith(post)) {
      next = next.slice(0, q + pre.length) + next.slice(cut, end) + ins[1] + next.slice(end);
    }
  }

  return next;
}

/**
 * P8: a top-level block whose Markdown the fold leaves as it was keeps the room's own node.
 * The round trip through Markdown drops what it cannot say — a space just typed at the end of
 * the doc — and `updateYFragment` would then delete it from the room (`t19 t20` became `t19t20`).
 */
function keepUnchanged(now: PMNode, next: PMNode): PMNode {
  const said = (block: PMNode): string => tidy(toMarkdownOf(schema.topNodeType.create(null, block), document));
  const old = new Map<string, PMNode[]>();

  now.forEach((block) => old.set(said(block), [...(old.get(said(block)) ?? []), block]));

  const blocks: PMNode[] = [];

  next.forEach((block) => blocks.push(old.get(said(block))?.shift() ?? block));

  return next.copy(Fragment.from(blocks));
}

/**
 * A fold (A§6.3): the patch from what the room last knew the column said (`from`, in B's
 * spelling) to what it says now, applied to the CURRENT doc in one server transaction, so
 * every keystroke not yet stored survives. False when a hunk could not be placed: nothing
 * was written and the caller decides (§5.4).
 *
 * ⚠️ IDEMPOTENT (P5 review 2): an outside writer may save the room's OWN text (a client
 * leaving with its field ahead of the last store). A column the doc already says folds to
 * nothing, and so does every hunk whose result already stands at its place; re-applying
 * either would insert that text a second time (`alpha beta` → `alpha beta beta`).
 */
export function fold(doc: Y.Doc, from: string, to: string): boolean {
  if (from === to) {
    return true;
  }

  const current = materialise(doc);

  if (current === to) {
    return true;
  }

  const patches = patchMake(from, to).filter((hunk) => !landed(current, to, hunk));

  if (patches.length === 0) {
    return true;
  }

  const [applied, hunks] = patchApply(patches, current) as [string, boolean[]];

  if (!hunks.every(Boolean)) {
    return false;
  }

  const next = atLineEnds(patches, applied);

  if (!sane(patches, from, current, next)) {
    return false;
  }

  if (next !== current) {
    adopt(doc, next);
  }

  return true;
}

/** Write `markdown` over the doc in one {@link FOLD} transaction, keeping the node of every block it leaves as it was. */
export function adopt(doc: Y.Doc, markdown: string): void {
  const pm = keepUnchanged(yXmlFragmentToProseMirrorRootNode(doc.getXmlFragment(FRAGMENT), schema), toDoc(markdown, SEED_CTX, document));

  doc.transact(() => updateYFragment(doc, doc.getXmlFragment(FRAGMENT), pm, { mapping: new Map(), isOMark: new Map() }), FOLD);
}
