/**
 * The product's Markdown, read on the phone.
 *
 * ⚠️ THIS READS WHAT `App\Services\TaskMarkdown` WRITES, AND INVENTS NOTHING.
 * A task description, a comment and a note are stored as Markdown — GitHub
 * Flavored, through league/commonmark, plus two marks of the product's own:
 * `==highlight==` and `++underline++`, both exactly two characters, because a
 * single `=` is arithmetic and a single `+` opens a list. Until this file the
 * phone showed the source: a list written at a desk arrived as `- ` and `**`,
 * and was re-saved that way if the reader touched it. Nothing was lost, and
 * nothing was rendered either.
 *
 * ⚠️ A SUBSET, READ FAITHFULLY, IS BETTER THAN A DIALECT. This is not a whole
 * CommonMark implementation (its block layer is markdown-it's, ported; see
 * "blocks" below) and does not claim to be: it is the constructs the
 * product's own editor emits — paragraphs, headings, bullet and numbered lists,
 * task boxes, quotes, fenced code, tables, emphasis, links, code spans — and
 * whatever it does not understand is left as the text it was, never guessed
 * at. The one rule is that no line of prose may disappear on the way through.
 *
 * ⚠️ THE SAME TWO SECURITY DECISIONS AS THE SERVER, MADE HERE FOR THE SAME
 * REASON. `TaskMarkdown` strips raw HTML (`html_input: strip`) and refuses
 * `javascript:`, `data:` and `vbscript:` hrefs; a phone that rendered a
 * `<Text>` tree is not an `innerHTML` and cannot execute anything — but a link
 * is a link, and a tag that the web would have swallowed must not show up here
 * as angle brackets. Tags are dropped, and an href that is not `http(s):`,
 * `mailto:`, `tel:` or a path on the product's own host is rendered as its
 * text and not as a link.
 *
 * Stored `<@id>` mentions retain their identity for renderer-side directory
 * lookup. Their unresolved text is a readable placeholder, never a raw ID.
 * Legacy `@handle` mentions remain readable too.
 *
 * ⚠️ NO REACT, NO NATIVE MODULE, SO THE SUITE STAYS HEADLESS. This file turns
 * a string into a tree; `ui/Prose.tsx` turns the tree into `<Text>`.
 */

// ------------------------------------------------------------------ the tree

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'strong'; children: Inline[] }
  | { kind: 'em'; children: Inline[] }
  | { kind: 'del'; children: Inline[] }
  | { kind: 'mark'; children: Inline[] }
  | { kind: 'u'; children: Inline[] }
  | { kind: 'code'; text: string }
  // `auto`: a bare URL the server links as written — its href is printed unencoded ({@link trimUrl}).
  | { kind: 'link'; href: string; title?: string; auto?: true; children: Inline[] }
  | { kind: 'mention'; text: string; userId?: number }
  | { kind: 'break' }
  // The two below only under `raw` (and `wiki`); see ParseOptions.
  | { kind: 'image'; src: string; title?: string; alt: Inline[] }
  | { kind: 'wiki'; title: string };

/** A link destination and its optional title, as `[t](href "title")` or a definition writes them. */
export interface Dest {
  href: string;
  title?: string;
}

/**
 * ⚠️ OFF FOR `Prose`, ON FOR `html.ts` ONLY. `Prose` hands every href to
 * another app, so it keeps the tap rule in `safeHref()` and draws an image as a
 * link. `html.ts` feeds the editor, whose save must write back every link and
 * image the server keeps, so under `raw` a link carries its destination
 * unfiltered (the renderer applies the editor's own rule), an image is an
 * image, a soft break stays a newline and a tab inside a line stays a tab.
 * `wiki` reads `[[Title]]` as the server does when a resolver is passed; with
 * no resolver the server leaves the brackets as prose, and so does this.
 */
export interface ParseOptions {
  raw?: boolean;
  wiki?: boolean;
  /**
   * The characters an entity name outside {@link NAMED}'s 261 stands for, for a
   * host that can ask a full HTML5 table (the web: a detached `<textarea>`).
   * Given the name alone — `half` for `&half;` — it returns the decoded string,
   * or null when the name is no entity (`ampx`, which a browser reads as `&x`,
   * is null). The answer is text, escaped like any other: never markup. Absent
   * (the phone, which has no DOM): such a name stays as typed.
   */
  entity?: (name: string) => string | null;
  /** Internal: how many links deep this run sits — {@link MAX_NESTING}. */
  depth?: number;
  /** Internal: an image's alt text keeps a tag as its characters, as CommonMark's does. */
  alt?: boolean;
  /** Internal: the reference definitions `raw` took out of the document, by folded label. */
  refs?: Map<string, Dest>;
  /** Internal: labels already read for a link inside them ({@link holdsLink}), and the flag a link inside sets. */
  nested?: Map<string, boolean | number>;
  /** `capped`: the read met {@link MAX_NESTING}, so a miss holds only from as deep. */
  probe?: { hit: boolean; capped?: boolean };
}

export interface ListItem {
  /** `null` for an ordinary item; a task box otherwise. */
  checked: boolean | null;
  /**
   * A task box's position among every box in the document, stamped by
   * `parse()` — `taskStates()`'s index and `toggleTaskItem()`'s; absent on an
   * ordinary item. ⚠️ Read this; never count boxes while rendering, which
   * numbers a nested box after its parent's later siblings.
   */
  task?: number;
  children: Block[];
}

export type Block =
  | { kind: 'paragraph'; children: Inline[] }
  | { kind: 'heading'; level: number; children: Inline[] }
  | { kind: 'list'; ordered: boolean; start: number; items: ListItem[]; loose?: true }
  | { kind: 'quote'; children: Block[] }
  | { kind: 'code'; text: string; lang: string | null }
  | { kind: 'rule' }
  // `align`, one per column, only when a delimiter row set one (`:--`, `:-:`, `--:`); the phone ignores it.
  | { kind: 'table'; head: Inline[][]; rows: Inline[][][]; align?: Align[] };

export type Align = 'left' | 'center' | 'right' | null;

/** The same shape `App\Services\TaskMentions` matches. Kept in step by hand. */
export const MENTION = /(?<![\w@])@[A-Za-z0-9_.-]{1,50}/g;

// -------------------------------------------------------------------- blocks

/*! Parts of this file are ported from markdown-it 15.0.2 (each names its file).
 *
 * Copyright (c) 2014 Vitaly Puzrin, Alex Kocharin.
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

// ⚠️ PORTED FROM markdown-it 15.0.2, MIT licence, Copyright (c) 2014 Vitaly
// Puzrin, Alex Kocharin: lib/rules_block/state_block.ts, lib/parser_block.ts
// (tokenize), lib/rules_block/{list,blockquote,paragraph,lheading,fence,code}.ts
// — the same line arithmetic, emitting this file's Block tree instead of tokens.
// Each ported function names its file, as do the inline ports further down
// (reference definitions, raw-tag grammar, links that do not nest). Tables,
// ATX headings, rules and comments are this file's own, run as rules of the
// same loop.
//
// ⚠️ WHY THE WHOLE LAYER, NOT LISTS ALONE. A list and a quote rewrite the
// per-line state every rule reads (`bMarks`/`tShift`/`sCount`, a lazy line as
// `sCount = -1`), lazy continuation lives in the paragraph rule, and every
// container ends where another rule would start. A list rule on a private
// line model drifted from the server in a third of random list documents
// (dev-docs/2026-10-04-markdown-one-renderer.md §9, Port B).

// The body is optional and lazy, so `### ###` is an empty heading, as markdown-it's heading.ts cuts it.
const HEADING = /^(#{1,6})(?:[ \t]+(.*?))??(?:[ \t]+#+)?[ \t]*$/;
const RULE = /^(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;
// Whitespace must follow the box (GFM; league since 2.10.5): `- [x]done` is the characters.
const TASK = /^\[([ xX])\](?=[ \t\n\v\f\r])[ \t]*/;
const TABLE_DELIM = /^\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
/** PHP's `trim()` set: the server trims before it parses, so this does too. */
const TRIM = /^[ \t\n\r\0\x0B]+|[ \t\n\r\0\x0B]+$/g;

/** Where a task box's `[` sits in the source: line and column, after `\r\n` is one break. */
export interface BoxAt { line: number; col: number }
const boxes = new WeakMap<ListItem, BoxAt>();

/** A block rule: `silent` only asks whether one starts at `start` (markdown-it's terminator check). */
type Rule = (s: State, start: number, end: number, silent: boolean) => boolean;

const sp = (c: number): boolean => c === 0x20 || c === 0x09;

/** markdown-it 15.0.2 lib/rules_block/state_block.ts (MIT): the per-line state every rule reads and rewrites. */
class State {
  bMarks: number[] = [];
  eMarks: number[] = [];
  tShift: number[] = [];
  sCount: number[] = [];
  bsCount: number[] = [];
  /** Each line's first character, never moved by a quote — for a box's column. */
  starts: number[] = [];
  blkIndent = 0;
  line = 0;
  lineMax = 0;
  tight = false;
  listIndent = -1;
  parentType = 'root';
  level = 0;
  out: Block[] = [];
  later: (() => void)[] = [];
  /** The content columns of the items open around this line, innermost last. */
  indents: number[] = [];
  paras = new WeakMap<Block, { text: string; at: number; line: number }>();
  src: string;
  /** `refs` always set: the definitions `raw` takes out land in it. */
  opts: ParseOptions & { refs: Map<string, Dest> };

  constructor(src: string, opts: ParseOptions & { refs: Map<string, Dest> }) {
    this.src = src;
    this.opts = opts;

    for (let start = 0, pos = 0, indent = 0, offset = 0, len = src.length, found = false; pos < len; pos++) {
      const ch = src.charCodeAt(pos);

      if (!found) {
        if (sp(ch)) {
          indent++;
          offset += ch === 0x09 ? 4 - (offset % 4) : 1;
          continue;
        }
        found = true;
      }

      if (ch === 0x0a || pos === len - 1) {
        if (ch !== 0x0a) pos++;
        this.bMarks.push(start);
        this.eMarks.push(pos);
        this.tShift.push(indent);
        this.sCount.push(offset);
        this.bsCount.push(0);
        found = false;
        indent = 0;
        offset = 0;
        start = pos + 1;
      }
    }

    this.bMarks.push(src.length);
    this.eMarks.push(src.length);
    this.tShift.push(0);
    this.sCount.push(0);
    this.bsCount.push(0);
    this.lineMax = this.bMarks.length - 1;
    this.starts = this.bMarks.slice();
  }

  isEmpty(line: number): boolean {
    return this.bMarks[line] + this.tShift[line] >= this.eMarks[line];
  }

  skipEmptyLines(from: number): number {
    while (from < this.lineMax && this.isEmpty(from)) from++;

    return from;
  }

  skipSpaces(pos: number): number {
    while (pos < this.src.length && sp(this.src.charCodeAt(pos))) pos++;

    return pos;
  }

  skipChars(pos: number, code: number): number {
    while (pos < this.src.length && this.src.charCodeAt(pos) === code) pos++;

    return pos;
  }

  /** The line from its first non-blank character. */
  text(line: number): string {
    return this.src.slice(this.bMarks[line] + this.tShift[line], this.eMarks[line]);
  }

  /** markdown-it's `StateBlock.getLines()`. */
  getLines(begin: number, end: number, indent: number, keepLastLF: boolean): string {
    const queue: string[] = [];

    for (let line = begin; line < end; line++) {
      let lineIndent = 0;
      const lineStart = this.bMarks[line];
      let first = lineStart;
      const last = line + 1 < end || keepLastLF ? this.eMarks[line] + 1 : this.eMarks[line];

      // ⚠️ A BLANK LINE INSIDE AN ITEM IS EMPTY, HOWEVER INDENTED: league's list
      // item takes all its whitespace before code sees it (`- a\n\n      x\n        \n      y`).
      if (this.indents.length > 0 && this.isEmpty(line)) {
        queue.push(this.src.slice(this.eMarks[line], last));
        continue;
      }

      while (first < last && lineIndent < indent) {
        const ch = this.src.charCodeAt(first);

        if (sp(ch)) {
          lineIndent += ch === 0x09 ? 4 - ((lineIndent + this.bsCount[line]) % 4) : 1;
        } else if (first - lineStart < this.tShift[line]) {
          lineIndent++;
        } else {
          break;
        }

        first++;
      }

      // A tab only partly inside the indent leaves its remainder as spaces.
      queue.push((lineIndent > indent ? ' '.repeat(lineIndent - indent) : '') + this.src.slice(first, last));
    }

    return queue.join('');
  }
}

/** A leaf's inline text: its lines' own indents dropped; its inlines are read once every definition is in. */
function leaf(s: State, block: Block & { children: Inline[] }, text: string, line: number): void {
  const meta = { text: text.split('\n').map((one) => one.replace(/^[ \t]+/, '')).join('\n').replace(/[ \t\n]+$/, ''), at: s.bMarks[line] + s.tShift[line], line };
  s.paras.set(block, meta);
  s.out.push(block);
  s.later.push(() => {
    block.children = inline(s.opts.raw ? meta.text : meta.text.replace(/\t/g, '    '), s.opts);
  });
}

/** markdown-it 15.0.2 lib/rules_block/code.ts (MIT): indented code. */
function code(s: State, start: number, end: number): boolean {
  if (s.sCount[start] - s.blkIndent < 4) return false;

  let next = start + 1;
  let last = next;

  while (next < end) {
    if (s.isEmpty(next)) {
      next++;
    } else if (s.sCount[next] - s.blkIndent >= 4) {
      last = ++next;
    } else {
      break;
    }
  }

  s.line = last;
  const text = s.getLines(start, last, 4 + s.blkIndent, false);
  s.out.push({ kind: 'code', text: s.opts.raw ? text : text.replace(/\t/g, '    '), lang: null });

  return true;
}

/** markdown-it 15.0.2 lib/rules_block/fence.ts (MIT). */
function fence(s: State, start: number, end: number, silent: boolean): boolean {
  let pos = s.bMarks[start] + s.tShift[start];
  let max = s.eMarks[start];

  if (s.sCount[start] - s.blkIndent >= 4 || pos + 3 > max) return false;

  const marker = s.src.charCodeAt(pos);

  if (marker !== 0x7e && marker !== 0x60) return false;

  let mem = pos;
  pos = s.skipChars(pos, marker);
  const len = pos - mem;

  if (len < 3) return false;

  const params = s.src.slice(pos, max);

  if (marker === 0x60 && params.includes('`')) return false;
  if (silent) return true;

  let next = start;
  let closed = false;

  for (;;) {
    next++;

    if (next >= end) break;

    pos = mem = s.bMarks[next] + s.tShift[next];
    max = s.eMarks[next];

    // A non-empty line outdented past the item ends the fence with it.
    if (pos < max && s.sCount[next] < s.blkIndent) break;
    if (s.src.charCodeAt(pos) !== marker || s.sCount[next] - s.blkIndent >= 4) continue;

    pos = s.skipChars(pos, marker);

    if (pos - mem < len || s.skipSpaces(pos) < max) continue;

    closed = true;
    break;
  }

  s.line = next + (closed ? 1 : 0);
  const text = s.getLines(start + 1, next, s.sCount[start], true).replace(/\n$/, '');
  s.out.push({ kind: 'code', text: s.opts.raw ? text : text.replace(/\t/g, '    '), lang: unescape(params, s.opts).trim().split(/\s+/)[0] || null });

  return true;
}

/**
 * markdown-it 15.0.2 lib/rules_block/blockquote.ts (MIT), with two upstream
 * bugs patched where marked ⚠️.
 */
function blockquote(s: State, start: number, end: number, silent: boolean): boolean {
  let pos = s.bMarks[start] + s.tShift[start];
  let max = s.eMarks[start];
  const oldLineMax = s.lineMax;

  if (s.sCount[start] - s.blkIndent >= 4 || s.src.charCodeAt(pos) !== 0x3e) return false;
  if (silent) return true;

  const oldBMarks: number[] = [];
  const oldBSCount: number[] = [];
  const oldSCount: number[] = [];
  const oldTShift: number[] = [];
  const oldParentType = s.parentType;
  s.parentType = 'blockquote';
  let lastLineEmpty = false;
  let next: number;

  for (next = start; next < end; next++) {
    const isOutdented = s.sCount[next] < s.blkIndent;
    pos = s.bMarks[next] + s.tShift[next];
    max = s.eMarks[next];

    // A blank line outside the quote ends it.
    if (pos >= max) break;

    // ⚠️ A `>` indented four past the quote is code, not a continuation (markdown-it reads it as one).
    if (s.src.charCodeAt(pos++) === 0x3e && !isOutdented && s.sCount[next] - s.blkIndent < 4) {
      let initial = s.sCount[next] + 1;
      let spaceAfterMarker = false;
      let adjustTab = false;

      if (s.src.charCodeAt(pos) === 0x20) {
        pos++;
        initial++;
        spaceAfterMarker = true;
      } else if (s.src.charCodeAt(pos) === 0x09) {
        spaceAfterMarker = true;

        if ((s.bsCount[next] + initial) % 4 === 3) {
          pos++;
          initial++;
        } else {
          adjustTab = true;
        }
      }

      let offset = initial;
      oldBMarks.push(s.bMarks[next]);
      s.bMarks[next] = pos;

      while (pos < max) {
        const ch = s.src.charCodeAt(pos);

        if (!sp(ch)) break;

        offset += ch === 0x09 ? 4 - ((offset + s.bsCount[next] + (adjustTab ? 1 : 0)) % 4) : 1;
        pos++;
      }

      lastLineEmpty = pos >= max;
      oldBSCount.push(s.bsCount[next]);
      s.bsCount[next] = s.sCount[next] + 1 + (spaceAfterMarker ? 1 : 0);
      oldSCount.push(s.sCount[next]);
      s.sCount[next] = offset - initial;
      oldTShift.push(s.tShift[next]);
      s.tShift[next] = pos - s.bMarks[next];
      continue;
    }

    // A line with no `>` after an empty quoted one is outside.
    if (lastLineEmpty) break;

    // A line an outer quote already found lazy stays lazy here (markdown-it ended the inner quote on its `>`).
    if (s.sCount[next] >= 0 && terminates(QUOTE_ENDS, s, next, end)) {
      // Paragraphs inside may not look past the line that ended the quote.
      s.lineMax = next;

      if (s.blkIndent !== 0) {
        oldBMarks.push(s.bMarks[next]);
        oldBSCount.push(s.bsCount[next]);
        oldTShift.push(s.tShift[next]);
        oldSCount.push(s.sCount[next]);
        s.sCount[next] -= s.blkIndent;
      }

      break;
    }

    oldBMarks.push(s.bMarks[next]);
    oldBSCount.push(s.bsCount[next]);
    oldTShift.push(s.tShift[next]);
    oldSCount.push(s.sCount[next]);
    // A lazy line: only a paragraph inside may take it.
    s.sCount[next] = -1;
  }

  const oldIndent = s.blkIndent;
  s.blkIndent = 0;
  const quote: Block = { kind: 'quote', children: [] };
  const indents = s.indents;
  s.indents = [];
  inside(s, quote.children, () => tokenize(s, start, next));
  s.indents = indents;
  s.out.push(quote);
  s.lineMax = oldLineMax;
  s.parentType = oldParentType;

  for (let i = 0; i < oldTShift.length; i++) {
    s.bMarks[i + start] = oldBMarks[i];
    s.tShift[i + start] = oldTShift[i];
    s.sCount[i + start] = oldSCount[i];
    s.bsCount[i + start] = oldBSCount[i];
  }

  s.blkIndent = oldIndent;

  return true;
}

function hr(s: State, start: number, end: number, silent: boolean): boolean {
  if (s.sCount[start] - s.blkIndent >= 4 || !RULE.test(s.text(start))) return false;

  if (!silent) {
    s.line = start + 1;
    s.out.push({ kind: 'rule' });
  }

  return true;
}

/** markdown-it's `skipBulletListMarker`/`skipOrderedListMarker`: past `[-+*]` or `\d{1,9}[.)]`, or -1. */
function marker(s: State, line: number, ordered: boolean): number {
  const max = s.eMarks[line];
  const from = s.bMarks[line] + s.tShift[line];
  const m = (ordered ? /^\d{1,9}[.)]/ : /^[-+*]/).exec(s.src.slice(from, Math.min(max, from + 10)));

  if (!m) return -1;

  const pos = from + m[0].length;

  return pos < max && !sp(s.src.charCodeAt(pos)) ? -1 : pos;
}

/** markdown-it 15.0.2 lib/rules_block/list.ts (MIT). The box is read once the item is built ({@link task}). */
function list(s: State, start: number, end: number, silent: boolean): boolean {
  let next = start;
  let tight = true;

  if (s.sCount[next] - s.blkIndent >= 4) return false;

  // `- a\n - b\n  - c\n   - d\n    - e`: the last is the paragraph's.
  if (s.listIndent >= 0 && s.sCount[next] - s.listIndent >= 4 && s.sCount[next] < s.blkIndent) return false;

  const interrupting = silent && s.parentType === 'paragraph' && s.sCount[next] >= s.blkIndent;
  let after = marker(s, next, true);
  const ordered = after >= 0;
  let from = s.bMarks[next] + s.tShift[next];
  const value = ordered ? Number(s.src.slice(from, after - 1)) : 1;

  if (!ordered && (after = marker(s, next, false)) < 0) return false;

  // ⚠️ AN EMPTY ITEM CANNOT INTERRUPT A PARAGRAPH, nor a number but 1 — so "2019. A year" stays a sentence.
  if (interrupting && ((ordered && value !== 1) || s.skipSpaces(after) >= s.eMarks[next])) return false;
  if (silent) return true;

  const kind = s.src.charCodeAt(after - 1);
  const block: Extract<Block, { kind: 'list' }> = { kind: 'list', ordered, start: value, items: [] };
  s.out.push(block);
  let prevEmptyEnd = false;
  const oldParentType = s.parentType;
  s.parentType = 'list';

  while (next < end) {
    let pos = after;
    const max = s.eMarks[next];
    const initial = s.sCount[next] + after - (s.bMarks[next] + s.tShift[next]);
    let offset = initial;

    while (pos < max) {
      const ch = s.src.charCodeAt(pos);

      if (ch === 0x09) {
        offset += 4 - ((offset + s.bsCount[next]) % 4);
      } else if (ch === 0x20) {
        offset++;
      } else {
        break;
      }

      pos++;
    }

    const contentStart = pos;
    // Five or more spaces after the marker: the content is one space in, the rest is indented code.
    let gap = contentStart >= max ? 1 : offset - initial;

    if (gap > 4) gap = 1;

    const item: ListItem = { checked: null, children: [] };
    block.items.push(item);
    const oldTight = s.tight;
    const oldTShift = s.tShift[next];
    const oldSCount = s.sCount[next];
    const oldListIndent = s.listIndent;
    s.listIndent = s.blkIndent;
    s.blkIndent = initial + gap;
    s.indents.push(s.blkIndent);
    s.tight = true;
    s.tShift[next] = contentStart - s.bMarks[next];
    s.sCount[next] = offset;

    if (contentStart >= max && s.isEmpty(next + 1)) {
      // An empty item and a blank line: the list ends before what follows.
      s.line = Math.min(s.line + 2, end);
    } else {
      inside(s, item.children, () => tokenize(s, next, end));
    }

    task(s, item);

    if (!s.tight || prevEmptyEnd) tight = false;

    // An item ending in a blank line loosens the list, unless it is the last.
    prevEmptyEnd = s.line - next > 1 && s.isEmpty(s.line - 1);
    s.indents.pop();
    s.blkIndent = s.listIndent;
    s.listIndent = oldListIndent;
    s.tShift[next] = oldTShift;
    s.sCount[next] = oldSCount;
    s.tight = oldTight;
    next = s.line;

    if (next >= end || s.sCount[next] < s.blkIndent || s.sCount[next] - s.blkIndent >= 4) break;
    if (terminates(LIST_ENDS, s, next, end)) break;

    // Another marker starts another list.
    after = marker(s, next, ordered);

    if (after < 0 || s.src.charCodeAt(after - 1) !== kind) break;
  }

  if (!tight) block.loose = true;

  s.line = next;
  s.parentType = oldParentType;

  return true;
}

/**
 * ⚠️ A BOX IS THE ITEM'S FIRST PARAGRAPH OPENING `[ ]`/`[x]`, AND IT NEEDS
 * A GAP, THEN WORDS — league's rule: `- [ ]` alone, or `- [ ]x`, is the characters.
 * Under `raw` the gap after the box stays in the words, as the server keeps it.
 */
function task(s: State, item: ListItem): void {
  const first = item.children[0];
  const meta = first && first.kind === 'paragraph' ? s.paras.get(first) : undefined;
  const box = meta ? TASK.exec(meta.text) : null;

  if (!meta || !box || meta.text.length === box[0].length) return;

  item.checked = box[1] !== ' ';
  meta.text = s.opts.raw ? meta.text.slice(3) : meta.text.slice(box[0].length).replace(/^\s+/, '');
  boxes.set(item, { line: meta.line, col: meta.at - s.starts[meta.line] });
}

// ⚠️ PORTED FROM markdown-it 15.0.2, MIT licence, Copyright (c) 2014 Vitaly
// Puzrin, Alex Kocharin: lib/rules_block/reference.ts, with
// lib/helpers/parse_link_destination.ts and parse_link_title.ts below. A
// definition runs over as many lines as its label, destination and title take,
// until a blank line or another block starts.
function definition(s: State, start: number): boolean {
  if (s.sCount[start] - s.blkIndent >= 4 || s.src.charCodeAt(s.bMarks[start] + s.tShift[start]) !== 0x5b) return false;

  let next = start + 1;
  // The next line, newline included; null at a blank line, the end, or a line another block opens.
  const more = (): string | null => {
    if (next >= s.lineMax || s.isEmpty(next)) return null;

    if (s.sCount[next] - s.blkIndent <= 3 && s.sCount[next] >= 0) {
      const oldParentType = s.parentType;
      s.parentType = 'reference';
      const ends = terminates(PARAGRAPH_ENDS, s, next, s.lineMax);
      s.parentType = oldParentType;

      if (ends) return null;
    }

    return s.src.slice(s.bMarks[next] + s.tShift[next], s.eMarks[next] + 1);
  };
  let str = s.src.slice(s.bMarks[start] + s.tShift[start], s.eMarks[start] + 1);
  let max = str.length;
  const grow = (): void => {
    const line = more();

    if (line !== null) {
      str += line;
      max = str.length;
      next++;
    }
  };

  let labelEnd = -1;
  let pos = 1;

  for (; pos < max; pos++) {
    const ch = str.charCodeAt(pos);

    if (ch === 0x5b) return false;

    if (ch === 0x5d) {
      labelEnd = pos;
      break;
    }

    if (ch === 0x0a) grow();
    else if (ch === 0x5c && ++pos < max && str.charCodeAt(pos) === 0x0a) grow();
  }

  if (labelEnd < 0 || str.charCodeAt(labelEnd + 1) !== 0x3a) return false;

  for (pos = labelEnd + 2; pos < max; pos++) {
    const ch = str.charCodeAt(pos);

    if (ch === 0x0a) grow();
    else if (!sp(ch)) break;
  }

  const dest = linkDestination(str, pos, max, s.opts);

  if (!dest) return false;

  pos = dest.pos;
  const destEnd = pos;
  const destLine = next;
  const gap = pos;

  for (; pos < max; pos++) {
    const ch = str.charCodeAt(pos);

    if (ch === 0x0a) grow();
    else if (!sp(ch)) break;
  }

  let found = linkTitle(str, pos, max, s.opts);

  while (found.more) {
    const line = more();

    if (line === null) break;

    str += line;
    pos = max;
    max = str.length;
    next++;
    found = linkTitle(str, pos, max, s.opts, found);
  }

  let title = '';

  if (pos < max && gap !== pos && found.ok) {
    title = found.str;
    pos = found.pos;
  } else {
    pos = destEnd;
    next = destLine;
  }

  while (pos < max && sp(str.charCodeAt(pos))) pos++;

  if (pos < max && str.charCodeAt(pos) !== 0x0a && title) {
    // Words after the title: still a definition, without it, if the destination ends its line.
    title = '';
    pos = destEnd;
    next = destLine;

    while (pos < max && sp(str.charCodeAt(pos))) pos++;
  }

  const name = label(str.slice(1, labelEnd));

  if ((pos < max && str.charCodeAt(pos) !== 0x0a) || !name) return false;

  if (!s.opts.raw) {
    // The phone shows a definition as its words: no line of prose disappears.
    leaf(s, { kind: 'paragraph', children: [] }, s.getLines(start, next, s.blkIndent, false), start);
  } else if (!s.opts.refs.has(name)) {
    s.opts.refs.set(name, { href: dest.str, ...(title ? { title } : {}) });
  }

  s.line = next;

  return true;
}

/** markdown-it 15.0.2 lib/helpers/parse_link_destination.ts (MIT): `<a b>` or `a(b)`, unescaped; null if neither. */
function linkDestination(str: string, start: number, max: number, opts: ParseOptions): { pos: number; str: string } | null {
  let pos = start;

  if (str.charCodeAt(pos) === 0x3c) {
    for (pos++; pos < max; pos++) {
      const code = str.charCodeAt(pos);

      if (code === 0x0a || code === 0x3c) return null;
      if (code === 0x3e) return { pos: pos + 1, str: unescape(str.slice(start + 1, pos), opts) };
      if (code === 0x5c && pos + 1 < max) pos++;
    }

    return null;
  }

  let level = 0;

  while (pos < max) {
    const code = str.charCodeAt(pos);

    if (code <= 0x20 || code === 0x7f) break;

    if (code === 0x5c && pos + 1 < max) {
      pos += str.charCodeAt(pos + 1) === 0x20 ? 1 : 2;
      continue;
    }

    if (code === 0x28 && ++level > 32) return null;

    if (code === 0x29) {
      if (level === 0) break;
      level--;
    }

    pos++;
  }

  return start === pos || level !== 0 ? null : { pos, str: unescape(str.slice(start, pos), opts) };
}

interface Title { ok: boolean; more: boolean; pos: number; str: string; marker: number }

/** markdown-it 15.0.2 lib/helpers/parse_link_title.ts (MIT); `prev` carries a definition's title onto its next line. */
function linkTitle(str: string, start: number, max: number, opts: ParseOptions, prev?: Title): Title {
  const state: Title = { ok: false, more: false, pos: 0, str: prev?.str ?? '', marker: prev?.marker ?? 0 };
  let pos = start;

  if (!prev) {
    if (pos >= max) return state;

    const marker = str.charCodeAt(pos);

    if (marker !== 0x22 && marker !== 0x27 && marker !== 0x28) return state;

    start++;
    pos++;
    state.marker = marker === 0x28 ? 0x29 : marker;
  }

  for (; pos < max; pos++) {
    const code = str.charCodeAt(pos);

    if (code === state.marker) {
      return { ...state, ok: true, pos: pos + 1, str: state.str + unescape(str.slice(start, pos), opts) };
    }

    if (code === 0x28 && state.marker === 0x29) return state;
    if (code === 0x5c && pos + 1 < max) pos++;
  }

  return { ...state, more: true, str: state.str + unescape(str.slice(start, pos), opts) };
}

/** CommonMark's HTML block 2. The server strips it, and it still ends a paragraph or a quote. */
function comment(s: State, start: number, end: number, silent: boolean): boolean {
  if (s.sCount[start] - s.blkIndent >= 4 || !s.text(start).startsWith('<!--')) return false;
  if (silent) return true;

  let next = start;

  while (next < end && s.sCount[next] >= s.blkIndent && !s.text(next).includes('-->')) next++;

  s.line = Math.min(next + 1, end);

  return true;
}

function heading(s: State, start: number, end: number, silent: boolean): boolean {
  const m = s.sCount[start] - s.blkIndent < 4 ? HEADING.exec(s.text(start)) : null;

  if (!m) return false;

  if (!silent) {
    s.line = start + 1;
    leaf(s, { kind: 'heading', level: m[1].length, children: [] }, m[2] ?? '', start);
  }

  return true;
}

/** The cells of one table line, outer pipes optional, `\|` a literal pipe. */
function cells(line: string): string[] {
  let trimmed = line.trim();

  if (trimmed.startsWith('|')) {
    trimmed = trimmed.slice(1);
  }

  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) {
    trimmed = trimmed.slice(0, -1);
  }

  const out: string[] = [];
  let cell = '';

  for (let at = 0; at < trimmed.length; at += 1) {
    const c = trimmed[at];

    if (c === '\\' && trimmed[at + 1] === '|') {
      cell += '|';
      at += 1;
    } else if (c === '|') {
      out.push(cell.trim());
      cell = '';
    } else {
      cell += c;
    }
  }

  out.push(cell.trim());

  return out;
}

function table(s: State, start: number, end: number, silent: boolean): boolean {
  const next = start + 1;

  if (next >= end || s.sCount[next] < s.blkIndent || s.sCount[next] - s.blkIndent >= 4 || s.sCount[start] - s.blkIndent >= 4) return false;

  const top = s.text(start);

  if (!top.includes('|') || !TABLE_DELIM.test(s.text(next)) || cells(top).length !== cells(s.text(next)).length) return false;
  if (silent) return true;

  const align = cells(s.text(next)).map((rule): Align => (rule.startsWith(':') ? (rule.endsWith(':') ? 'center' : 'left') : rule.endsWith(':') ? 'right' : null));
  const block: Extract<Block, { kind: 'table' }> = { kind: 'table', head: [], rows: [], ...(align.some((one) => one !== null) ? { align } : {}) };
  const raw: string[][] = [cells(top)];
  let line = start + 2;

  for (; line < end && !s.isEmpty(line) && s.sCount[line] >= s.blkIndent && s.sCount[line] - s.blkIndent < 4; line++) {
    if (terminates(QUOTE_ENDS, s, line, end)) break;

    // Rows are squared to the header, as GFM squares them.
    const row = cells(s.text(line)).slice(0, raw[0].length);

    while (row.length < raw[0].length) row.push('');

    raw.push(row);
  }

  s.line = line;
  s.out.push(block);
  s.later.push(() => {
    const read = (cell: string): Inline[] => inline(s.opts.raw ? cell : cell.replace(/\t/g, '    '), s.opts);
    block.head = raw[0].map(read);
    block.rows = raw.slice(1).map((row) => row.map(read));
  });

  return true;
}

/** markdown-it 15.0.2 lib/rules_block/lheading.ts (MIT): a setext heading, else nothing (the paragraph rule runs next). */
function lheading(s: State, start: number, end: number): boolean {
  if (s.sCount[start] - s.blkIndent >= 4) return false;

  const oldParentType = s.parentType;
  s.parentType = 'paragraph';
  let level = 0;
  let next = start + 1;

  for (; next < end && !s.isEmpty(next); next++) {
    if (s.sCount[next] - s.blkIndent > 3) continue;

    if (s.sCount[next] >= s.blkIndent) {
      let pos = s.bMarks[next] + s.tShift[next];
      const ch = s.src.charCodeAt(pos);

      if (ch === 0x2d || ch === 0x3d) {
        pos = s.skipSpaces(s.skipChars(pos, ch));

        if (pos >= s.eMarks[next]) {
          level = ch === 0x3d ? 1 : 2;
          break;
        }
      }
    }

    if (s.sCount[next] < 0 || outdentedCode(s, next)) continue;
    if (terminates(PARAGRAPH_ENDS, s, next, end)) break;
  }

  s.parentType = oldParentType;

  if (!level) return false;

  leaf(s, { kind: 'heading', level, children: [] }, s.getLines(start, next, s.blkIndent, false), start);
  s.line = next + 1;

  return true;
}

/**
 * ⚠️ A LINE OUTDENTED FROM ITS ITEM IS MEASURED FROM THE ITEM IT STILL FITS:
 * four past that is a lazy continuation, never a quote or a fence. markdown-it
 * measured it from the inner item — `101. a\n    >` drew a code block.
 */
function outdentedCode(s: State, line: number): boolean {
  return s.sCount[line] < s.blkIndent && s.sCount[line] - Math.max(0, ...s.indents.filter((at) => at <= s.sCount[line])) >= 4;
}

/** markdown-it 15.0.2 lib/rules_block/paragraph.ts (MIT). */
function paragraph(s: State, start: number, end: number): boolean {
  const oldParentType = s.parentType;
  s.parentType = 'paragraph';
  let next = start + 1;

  for (; next < end && !s.isEmpty(next); next++) {
    // Indented past code, or lazy: either way a continuation.
    if (s.sCount[next] - s.blkIndent > 3 || s.sCount[next] < 0 || outdentedCode(s, next)) continue;
    if (terminates(PARAGRAPH_ENDS, s, next, end)) break;
  }

  leaf(s, { kind: 'paragraph', children: [] }, s.getLines(start, next, s.blkIndent, false), start);
  s.line = next;
  s.parentType = oldParentType;

  return true;
}

const RULES: Rule[] = [table, code, fence, blockquote, hr, list, definition, comment, heading, lheading, paragraph];
/** What may end a paragraph, a quote's lazy run, a list. markdown-it's `alt` lists. */
const PARAGRAPH_ENDS: Rule[] = [table, fence, blockquote, hr, list, comment, heading];
const QUOTE_ENDS: Rule[] = [fence, blockquote, hr, list, comment, heading];
const LIST_ENDS: Rule[] = [fence, blockquote, hr];

function terminates(rules: Rule[], s: State, line: number, end: number): boolean {
  return rules.some((rule) => rule(s, line, end, true));
}

function inside(s: State, into: Block[], run: () => void): void {
  const outer = s.out;
  s.out = into;
  s.level++;
  run();
  s.level--;
  s.out = outer;
}

/** markdown-it 15.0.2 lib/parser_block.ts `tokenize()` (MIT). */
function tokenize(s: State, startLine: number, endLine: number): void {
  let line = startLine;
  let hasEmptyLines = false;

  while (line < endLine) {
    s.line = line = s.skipEmptyLines(line);

    if (line >= endLine || s.sCount[line] < s.blkIndent) break;

    // ⚠️ PAST 100 LEVELS THE REST IS PROSE, never dropped as markdown-it drops it.
    for (const rule of s.level >= 100 ? [paragraph] : RULES) {
      if (rule(s, line, endLine, false)) break;
    }

    // A blank line before the item's next block makes it loose; a trailing one does not.
    s.tight = !hasEmptyLines;

    if (s.isEmpty(s.line - 1)) hasEmptyLines = true;

    line = s.line;

    if (line < endLine && s.isEmpty(line)) {
      hasEmptyLines = true;
      s.line = ++line;
    }
  }
}

/**
 * Turn the product's Markdown into blocks. Empty and null come back as none,
 * so a caller can map it without a check.
 *
 * ⚠️ TRIMMED FIRST, WITH PHP'S `trim()` SET, AS THE SERVER TRIMS. `html.ts`,
 * `taskStates()` and the phone's tree all count boxes in this one tree; a
 * body opening with four spaces is a paragraph to all three, never code to one.
 */
export function parse(source: string | null | undefined, opts: ParseOptions = {}): Block[] {
  return read(source, opts).tree;
}

/** The tree, and where each box's `[` sits in the UNTRIMMED source — the trimmed lead added back. */
function read(source: string | null | undefined, opts: ParseOptions): { tree: Block[]; at: (item: ListItem) => BoxAt | undefined } {
  const lead = /^[ \t\n\r\0\x0B]*/.exec(source ?? '')![0];
  // A NUL is U+FFFD, as CommonMark (and the server) read it.
  const src = (source ?? '').replace(TRIM, '').replace(/\r\n?/g, '\n').replace(/\0/g, '\uFFFD');
  const breaks = lead.replace(/\r\n?/g, '\n').split('\n');
  const s = new State(src, { ...opts, refs: new Map() });

  if (src !== '') {
    tokenize(s, 0, s.lineMax);
    s.later.forEach((run) => run());
  }

  let next = 0;
  eachItem(s.out, (item) => {
    if (item.checked !== null) {
      item.task = next++;
    }
  });

  return {
    tree: s.out,
    at: (item) => {
      const at = boxes.get(item);

      return at && { line: at.line + breaks.length - 1, col: at.col + (at.line === 0 ? breaks[breaks.length - 1].length : 0) };
    },
  };
}

/** Every task box, in index order: its state and where its `[` sits — the one parse both render and tick read. */
export function taskBoxes(source: string | null | undefined): (BoxAt & { checked: boolean })[] {
  const found = read(source, { raw: true });
  const out: (BoxAt & { checked: boolean })[] = [];
  eachItem(found.tree, (item) => {
    if (item.task !== undefined) {
      out[item.task] = { checked: item.checked === true, ...found.at(item)! };
    }
  });

  return out;
}

/** A reference label as CommonMark matches one: case and inner whitespace ignored. */
function label(text: string): string {
  // markdown-it's normalizeReference: lower then upper, so `ẞ` and `SS` are one label.
  return text.trim().replace(/\s+/g, ' ').toLowerCase().toUpperCase();
}

/** Every list item, depth first in document order — a box before its nested boxes. */
function eachItem(list: Block[], visit: (item: ListItem) => void): void {
  for (const block of list) {
    if (block.kind === 'list') {
      for (const item of block.items) {
        visit(item);
        eachItem(item.children, visit);
      }
    } else if (block.kind === 'quote') {
      eachItem(block.children, visit);
    }
  }
}

// ------------------------------------------------------------------- inlines

interface Delim {
  kind: 'delim';
  char: string;
  count: number;
  /** The run's length as written, for CommonMark's rule of three. */
  wrote: number;
  open: boolean;
  close: boolean;
}

type Node = Inline | Delim;

const PUNCT = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/;

const ENTITY = /^&(#\d{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});/;

function isSpace(c: string): boolean {
  return c === '' || /\s/.test(c);
}

/**
 * Punctuation for flanking — league's `REGEX_PUNCTUATION`, Unicode P and S, so
 * `£` and `€` flank emphasis as `!` does. An escape takes ASCII {@link PUNCT} only.
 */
function isPunct(c: string): boolean {
  return PUNCT.test(c) || /[\p{P}\p{S}]/u.test(c);
}

/**
 * Named character references, as `name` then its characters.
 *
 * ⚠️ NOT ALL 2,125 — THE SERVER DECODES EVERY HTML5 NAME, THIS KNOWS 261. The
 * list is HTML 4's 252 (Latin-1, symbols, Greek, typography — what people
 * type), plus `apos`, the three a hostile href spells a scheme with (`colon`,
 * `Tab`, `NewLine`) and the five more the CommonMark spec examples use, each
 * with its HTML5 value (HTML5's `lang`/`rang` differ from HTML 4's). An
 * unknown name goes to the host's `ParseOptions.entity` (the web asks the
 * browser's own table, so `&half;` is ½ there as on the server); with none, it
 * stays as typed, so the rest show their source and lose no text. The whole
 * table would be 99 kB; this is ~2 kB.
 */
const NAMED = new Map(Array.from((
  'nbsp\u{a0}iexcl¡cent¢pound£curren¤yen¥brvbar¦sect§uml¨copy©ordfªlaquo«not¬shy\u{ad}reg®macr¯deg°plusmn±'
  + 'sup2²sup3³acute´microµpara¶middot·cedil¸sup1¹ordmºraquo»frac14¼frac12½frac34¾iquest¿AgraveÀAacuteÁAcircÂ'
  + 'AtildeÃAumlÄAringÅAEligÆCcedilÇEgraveÈEacuteÉEcircÊEumlËIgraveÌIacuteÍIcircÎIumlÏETHÐNtildeÑOgraveÒ'
  + 'OacuteÓOcircÔOtildeÕOumlÖtimes×OslashØUgraveÙUacuteÚUcircÛUumlÜYacuteÝTHORNÞszligßagraveàaacuteáacircâ'
  + 'atildeãaumläaringåaeligæccedilçegraveèeacuteéecircêeumlëigraveìiacuteíicircîiumlïethðntildeñograveò'
  + 'oacuteóocircôotildeõoumlödivide÷oslashøugraveùuacuteúucircûuumlüyacuteýthornþyumlÿfnofƒAlphaΑBetaΒGammaΓ'
  + 'DeltaΔEpsilonΕZetaΖEtaΗThetaΘIotaΙKappaΚLambdaΛMuΜNuΝXiΞOmicronΟPiΠRhoΡSigmaΣTauΤUpsilonΥPhiΦChiΧPsiΨ'
  + 'OmegaΩalphaαbetaβgammaγdeltaδepsilonεzetaζetaηthetaθiotaιkappaκlambdaλmuμnuνxiξomicronοpiπrhoρsigmafς'
  + 'sigmaσtauτupsilonυphiφchiχpsiψomegaωthetasymϑupsihϒpivϖbull•hellip…prime′Prime″oline‾frasl⁄weierp℘imageℑ'
  + 'realℜtrade™alefsymℵlarr←uarr↑rarr→darr↓harr↔crarr↵lArr⇐uArr⇑rArr⇒dArr⇓hArr⇔forall∀part∂exist∃empty∅'
  + 'nabla∇isin∈notin∉ni∋prod∏sum∑minus−lowast∗radic√prop∝infin∞ang∠and∧or∨cap∩cup∪int∫there4∴sim∼cong≅asymp≈'
  + 'ne≠equiv≡le≤ge≥sub⊂sup⊃nsub⊄sube⊆supe⊇oplus⊕otimes⊗perp⊥sdot⋅lceil⌈rceil⌉lfloor⌊rfloor⌋lang⟨rang⟩loz◊'
  + 'spades♠clubs♣hearts♥diams♦quot"amp&lt<gt>OEligŒoeligœScaronŠscaronšYumlŸcircˆtilde˜ensp\u{2002}'
  + 'emsp\u{2003}thinsp\u{2009}zwnj\u{200c}zwj\u{200d}lrm\u{200e}rlm\u{200f}ndash–mdash—lsquo‘rsquo’sbquo‚'
  + 'ldquo“rdquo”bdquo„dagger†Dagger‡permil‰lsaquo‹rsaquo›euro€apos\u{27}colon:Tab\u{9}NewLine\u{a}DcaronĎ'
  + 'HilbertSpaceℋDifferentialDⅆClockwiseContourIntegral∲ngE≧\u{338}'
).matchAll(/([A-Za-z][A-Za-z0-9]*)([^A-Za-z0-9]+)/g), (m) => [m[1], m[2]]));

function entity(name: string, opts: ParseOptions): string | null {
  if (name[0] === '#') {
    const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);

    if (!Number.isFinite(code)) {
      return null;
    }

    // CommonMark's rule: NUL, a surrogate or past Unicode is U+FFFD.
    return code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) ? '\uFFFD' : String.fromCodePoint(code);
  }

  return NAMED.get(name) ?? opts.entity?.(name) ?? null;
}

/**
 * An href this client will follow.
 *
 * ⚠️ THE SERVER'S `allow_unsafe_links: false`, RESTATED. `javascript:`, `data:`
 * and `vbscript:` are what it refuses; here the list is the other way round —
 * what IS followed — because a phone hands a URL to another application, and
 * "anything but three schemes" is a wider promise than a Text tree needs to
 * make. A path on the product's own host is allowed and resolved by the
 * screen, which knows which server it is paired to.
 */
export function safeHref(raw: string): string | null {
  // Stripped as the URL parser strips, or `/<TAB>/x.test` passes as a path
  // and resolves as `//x.test` — another host.
  const href = raw
    .replace(/[\t\n\r]/g, '')
    .replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, '')
    .trim();

  if (/^(https?:|mailto:|tel:)/i.test(href)) {
    return href;
  }

  if (/^www\./i.test(href)) {
    return `https://${href}`;
  }

  // `/\x.test` is `//x.test` too: a special URL reads `\` as `/`.
  if (/^\/(?![/\\])/.test(href)) {
    return href;
  }

  return null;
}

// ⚠️ PORTED FROM markdown-it 15.0.2, MIT licence, Copyright (c) 2014 Vitaly
// Puzrin, Alex Kocharin: lib/common/html_re.ts. CommonMark's raw inline HTML —
// what the server strips. Anything else in angle brackets (`<a h*#ref>`,
// `< a>`, `</a href>`) is prose, and stays.
const ATTRIBUTE = `(?:\\s+[a-zA-Z_:][a-zA-Z0-9:._-]*(?:\\s*=\\s*(?:[^"'=<>\`\\x00-\\x20]+|'[^']*'|"[^"]*"))?)`;
const TAG = new RegExp(`^(?:<[A-Za-z][A-Za-z0-9\\-]*${ATTRIBUTE}*\\s*\\/?>|<\\/[A-Za-z][A-Za-z0-9\\-]*\\s*>`
  + '|<!---?>|<!--(?:[^-]|-[^-]|--[^>])*-->|<[?][\\s\\S]*?[?]>|<![A-Za-z][^>]*>|<!\\[CDATA\\[[\\s\\S]*?\\]\\]>)');
/** CommonMark's two autolinks, any scheme: what the server links, so what a `]` inside one cannot close. */
const URI = /^<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^<>\x00-\x20]*)>/;
const ADDRESS = /^<([a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*)>/;

/**
 * The index of the `]` that closes the `[` at `open`, or -1.
 *
 * ⚠️ A TAG AND AN AUTOLINK BIND TIGHTER THAN A LINK, as a code span does:
 * `[foo <bar attr="](baz)">` is no link, because its `]` sits inside a tag
 * (markdown-it's `parseLinkLabel` skips each inline token whole).
 */
function closingBracket(text: string, open: number): number {
  let depth = 0;

  for (let at = open; at < text.length; at += 1) {
    const c = text[at];

    if (c === '\\') {
      at += 1;
    } else if (c === '<') {
      const whole = TAG.exec(text.slice(at)) ?? URI.exec(text.slice(at)) ?? ADDRESS.exec(text.slice(at));
      at += whole ? whole[0].length - 1 : 0;
    } else if (c === '`') {
      // Skip a code span whole: a bracket inside one is code.
      let run = 0;

      while (text[at + run] === '`') {
        run += 1;
      }

      const end = text.indexOf('`'.repeat(run), at + run);
      at = end < 0 ? at + run - 1 : end + run - 1;
    } else if (c === '[') {
      depth += 1;
    } else if (c === ']') {
      depth -= 1;

      if (depth === 0) {
        return at;
      }
    }
  }

  return -1;
}

/** Backslash escapes and entities undone, as markdown-it's `unescapeAll` does to a title or a fence's info. */
function unescape(text: string, opts: ParseOptions): string {
  return text.replace(/\\([!-/:-@[-`{-~])|&[^;\s]{1,40};/g, (m, escaped) => escaped ?? (entity(ENTITY.exec(m)?.[1] ?? '', opts) ?? m));
}

/** The destination of a link whose `(` is at `at`: the href and where the `)` sits. */
function destination(text: string, at: number, opts: ParseOptions): (Dest & { end: number }) | null {
  let i = at;

  while (i < text.length && /[ \t\n]/.test(text[i])) {
    i += 1;
  }

  let href = '';

  if (text[i] === '<') {
    const close = text.indexOf('>', i + 1);

    if (close < 0 || text.slice(i, close).includes('\n')) {
      return null;
    }

    href = text.slice(i + 1, close).replace(/&[^;\s]{1,40};/g, (m) => {
      const found = ENTITY.exec(m);

      return (found && entity(found[1], opts)) ?? m;
    });
    i = close + 1;
  } else {
    let depth = 0;

    while (i < text.length) {
      const c = text[i];

      // CommonMark escapes punctuation only: `a\b` is a backslash.
      if (c === '\\' && i + 1 < text.length && PUNCT.test(text[i + 1])) {
        href += text[i + 1];
        i += 2;
        continue;
      }

      if (c === '&') {
        const found = ENTITY.exec(text.slice(i));
        const decoded = found ? entity(found[1], opts) : null;

        if (found && decoded !== null) {
          href += decoded;
          i += found[0].length;
          continue;
        }
      }

      // ASCII whitespace only: a U+2028 or an NBSP is part of the address.
      if (/[ \t\n\r\f\v]/.test(c)) {
        break;
      }

      // More than 32 open parentheses is no destination, as markdown-it's and league's limit.
      if (c === '(' && ++depth > 32) {
        return null;
      } else if (c === ')') {
        if (depth === 0) {
          break;
        }

        depth -= 1;
      }

      href += c;
      i += 1;
    }
  }

  while (i < text.length && /[ \t\n]/.test(text[i])) {
    i += 1;
  }

  let title: string | undefined;
  const quote = text[i];

  if (quote === '"' || quote === '\'' || quote === '(') {
    const closer = quote === '(' ? ')' : quote;
    let j = i + 1;

    while (j < text.length && text[j] !== closer) {
      j += text[j] === '\\' ? 2 : 1;
    }

    if (j >= text.length) {
      return null;
    }

    title = unescape(text.slice(i + 1, j), opts);
    i = j + 1;

    while (i < text.length && /[ \t\n]/.test(text[i])) {
      i += 1;
    }
  }

  return text[i] === ')' ? { href, ...(title ? { title } : {}), end: i } : null;
}

/** `[text][label]`, `[text][]` or `[text]` against the document's definitions: where the link ends, or null. */
function reference(text: string, open: number, close: number, refs: Map<string, Dest>): (Dest & { end: number }) | null {
  if (text[close + 1] === '[') {
    const end = text.indexOf(']', close + 2);
    const found = end < 0 ? undefined : refs.get(label(text.slice(close + 2, end) || text.slice(open + 1, close)));

    return found === undefined ? null : { ...found, end };
  }

  const found = refs.get(label(text.slice(open + 1, close)));

  return found === undefined ? null : { ...found, end: close };
}

/** CommonMark: a link holds no link. The text of `[https://x.com](…)` stays text, however it was autolinked. */
function unlink(nodes: Inline[]): Inline[] {
  const out: Inline[] = [];

  for (const node of nodes) {
    const flat = node.kind === 'link' ? unlink(node.children)
      : 'children' in node ? [{ ...node, children: unlink(node.children) } as Inline]
        : [node];

    for (const one of flat) {
      const last = out[out.length - 1];

      if (one.kind === 'text' && last && last.kind === 'text') {
        out[out.length - 1] = { kind: 'text', text: last.text + one.text };
      } else {
        out.push(one);
      }
    }
  }

  return out;
}

/*! AUTOLINK is ported from league/commonmark's UrlAutolinkParser.
 *
 * Copyright (c) 2014-2022, Colin O'Dell. All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * * Redistributions of source code must retain the above copyright notice, this
 *   list of conditions and the following disclaimer.
 *
 * * Redistributions in binary form must reproduce the above copyright notice,
 *   this list of conditions and the following disclaimer in the documentation
 *   and/or other materials provided with the distribution.
 *
 * * Neither the name of the copyright holder nor the names of its
 *   contributors may be used to endorse or promote products derived from
 *   this software without specific prior written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
 * AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
 * IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
 * FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
 * DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
 * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
 * CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
 * OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */

// ⚠️ PORTED FROM league/commonmark's `UrlAutolinkParser` (BSD-3-Clause, (c)
// Colin O'Dell), the GFM extended autolink exactly as the server reads it:
// its URL regex, then its three trims in its order. A `*`, `+` or entity in the
// middle of a path stays in the link, as it does there.
// ponytail: no bracketed IPv6 host (1.8 kB of pattern); `http://[::1]` stays text, and is saved back as typed.
const AUTOLINK = new RegExp('(?:(?:https?|ftp)://(?:(?:(?:[_.\\p{L}\\p{N}-]|%[0-9A-Fa-f]{2})+:)?(?:[_.\\p{L}\\p{N}-]|%[0-9A-Fa-f]{2})+@)?|www\\.)'
  // The host. `(?=(…))\1` is PCRE's possessive `(?:xn--…\.)*+`, which JavaScript lacks.
  + '(?:(?:(?=((?:xn--[a-z0-9-]+\\.)*))\\1xn--[a-z0-9-]+|(?:[\\p{L}\\p{N}\\p{S}\\p{M}_-]+\\.){1,127}[\\p{L}\\p{N}\\p{M}]+|[a-z0-9_-]+)\\.?'
  + '|\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3})(?::[0-9]+)?'
  + "(?:/(?:[\\p{L}\\p{N}\\-._~!$&'()*+,;=:@]|%[0-9A-Fa-f]{2})*)*"
  + "(?:\\?(?:[\\p{L}\\p{N}\\-._~!$&'\\[\\]()*+,;=:@/?]|%[0-9A-Fa-f]{2})*)?"
  + "(?:#(?:[\\p{L}\\p{N}\\-._~!$&'()*+,;=:@/?]|%[0-9A-Fa-f]{2})*)?", 'iuy');

/** `UrlAutolinkParser::parse()`'s trims: trailing `?!.,:*_~`, then one trailing entity, then as many characters as there are unmatched `)`. */
function trimUrl(url: string): string {
  let out = /^(.+?)[?!.,:*_~]+$/.exec(url)?.[1] ?? url;
  out = /^(.+)&[A-Za-z0-9]+;$/.exec(out)?.[1] ?? out;
  const diff = out.endsWith(')') ? (out.match(/\)/g) ?? []).length - (out.match(/\(/g) ?? []).length : 0;

  return diff > 0 ? out.slice(0, -diff) : out;
}

/**
 * Whether a link forms anywhere inside `label` — then the brackets around it
 * are text. Ported from markdown-it 15.0.2, MIT licence, Copyright (c) 2014
 * Vitaly Puzrin, Alex Kocharin: lib/helpers/parse_link_label.ts's
 * `disableNested`, which lib/rules_inline/link.ts passes.
 *
 * ⚠️ MEMOISED PER LABEL, AS markdown-it CACHES `skipToken`, AND A READ STOPS
 * AT THE FIRST LINK — a label holding brackets that hold a link holds one too.
 * Each failed outer label is read again from its next character, so without
 * both, nested brackets cost 2^depth reads, or depth³.
 */
function holdsLink(label: string, opts: ParseOptions): boolean {
  const depth = opts.depth ?? 0;
  // A number: no link, read from that depth with the cap in the way — a miss from there down only.
  const seen = opts.nested!.get(label);

  if (typeof seen === 'boolean' || (seen !== undefined && depth >= seen)) {
    if (seen !== false && seen !== true && opts.probe) {
      opts.probe.capped = true;
    }

    return seen === true;
  }

  const probe = { hit: false, capped: false };
  inline(label, { ...opts, probe, depth: depth + 1 });
  opts.nested!.set(label, probe.hit || (probe.capped ? depth : false));

  if (probe.capped && opts.probe) {
    opts.probe.capped = true;
  }

  return probe.hit;
}

/**
 * ⚠️ PAST 100 LEVELS THE REST IS PROSE, AS IT IS FOR BLOCKS — markdown-it's
 * `maxNesting`. A link reads its label one call deeper and every renderer walks
 * the tree recursively, so `*a ` × 2,216 … ` c*` × 2,216 (13 kB, a comment
 * allows 20,000) threw a RangeError and left the page unopenable. Past the cap
 * a `[` is text and an emphasis run does not close: every word is kept, only
 * the outer formatting is not drawn. The server draws it; nobody types it.
 */
const MAX_NESTING = 100;
const depths = new WeakMap<Inline, number>();

/** How deep a node nests, each wrapper's depth cached as it is read. */
function depthOf(one: Node): number {
  const kids = one.kind === 'image' ? one.alt : 'children' in one ? one.children : null;

  if (!kids) {
    return 0;
  }

  let at = depths.get(one as Inline);

  if (at === undefined) {
    at = 1 + kids.reduce((most, kid) => Math.max(most, depthOf(kid)), 0);
    depths.set(one as Inline, at);
  }

  return at;
}

export function inline(text: string, opts: ParseOptions = {}): Inline[] {
  opts = opts.nested ? opts : { ...opts, nested: new Map() };
  const nodes: Node[] = [];
  let buf = '';
  const n = text.length;
  let i = 0;

  const flush = (): void => {
    if (buf !== '') {
      nodes.push({ kind: 'text', text: buf });
      buf = '';
    }
  };

  // A probe stops at the first link it finds.
  while (i < n && !opts.probe?.hit) {
    const c = text[i];

    if (c === '\\' && i + 1 < n) {
      const d = text[i + 1];

      if (d === '\n') {
        flush();
        nodes.push({ kind: 'break' });
        i += 2;
        continue;
      }

      if (PUNCT.test(d)) {
        buf += ESCAPED.indexOf(d) < 0 ? d : String.fromCharCode(0xe000 + ESCAPED.indexOf(d));
        i += 2;
        continue;
      }

      buf += c;
      i += 1;
      continue;
    }

    if (c === '\n') {
      // ⚠️ A SOFT BREAK IS A SPACE, AS THE WEB DRAWS IT. league/commonmark
      // renders a lone newline as a newline inside `<p>`, which a browser shows
      // as a space; two trailing spaces are the hard break. The phone agrees,
      // or the same description would wrap differently on the two.
      const hard = / {2,}$/.test(buf);
      buf = buf.replace(/ +$/, '');

      if (hard) {
        flush();
        nodes.push({ kind: 'break' });
      } else {
        buf += opts.raw ? '\n' : ' ';
      }

      i += 1;

      while (i < n && text[i] === ' ') {
        i += 1;
      }

      continue;
    }

    if (c === '`') {
      let run = 0;

      while (text[i + run] === '`') {
        run += 1;
      }

      let j = i + run;
      let found = -1;

      while (j < n) {
        if (text[j] !== '`') {
          j += 1;
          continue;
        }

        let r = 0;

        while (text[j + r] === '`') {
          r += 1;
        }

        if (r === run) {
          found = j;
          break;
        }

        j += r;
      }

      if (found >= 0) {
        let code = text.slice(i + run, found).replace(/\n/g, ' ');

        if (code.length >= 2 && code.startsWith(' ') && code.endsWith(' ') && code.trim() !== '') {
          code = code.slice(1, -1);
        }

        flush();
        nodes.push({ kind: 'code', text: code });
        i = found + run;
        continue;
      }

      buf += text.slice(i, i + run);
      i += run;
      continue;
    }

    if (c === '<') {
      const rest = text.slice(i);
      // `MentionParser`'s bound: a longer run is text.
      const person = /^<@(\d{1,18})>/.exec(rest);

      if (person) {
        flush();
        nodes.push({ kind: 'mention', text: '@person', userId: Number(person[1]) });
        i += person[0].length;
        continue;
      }

      // CommonMark's two autolinks, as the server reads them: any scheme (the
      // renderer drops an unsafe href), and a bare address with `mailto:` added.
      const uri = opts.raw ? URI.exec(rest) : null;
      const email = opts.raw && !uri ? ADDRESS.exec(rest) : null;

      if (uri || email) {
        const found = (uri ?? email) as RegExpExecArray;
        flush();
        nodes.push({ kind: 'link', href: (email ? 'mailto:' : '') + found[1], children: [{ kind: 'text', text: found[1] }] });
        i += found[0].length;
        continue;
      }

      const auto = /^<((?:https?|mailto|tel):[^\s<>]*)>/i.exec(rest);

      if (auto) {
        flush();
        nodes.push({
          kind: 'link',
          href: auto[1],
          children: [{ kind: 'text', text: auto[1].replace(/^mailto:/i, '') }],
        });
        i += auto[0].length;
        continue;
      }

      // ⚠️ DROPPED, NOT SHOWN. The server strips raw HTML before it reaches a
      // browser; a phone that printed `<b>` where the web printed nothing
      // would be the one place the tag survived.
      const tag = TAG.exec(rest);

      if (tag) {
        if (opts.alt) {
          buf += tag[0];
        }

        i += tag[0].length;
        continue;
      }

      buf += c;
      i += 1;
      continue;
    }

    if (c === '&') {
      const m = ENTITY.exec(text.slice(i));
      const decoded = m ? entity(m[1], opts) : null;

      if (m && decoded !== null) {
        buf += decoded;
        i += m[0].length;
        continue;
      }

      buf += c;
      i += 1;
      continue;
    }

    if (c === '[' && opts.wiki) {
      // `WikiLinkParser`'s pattern and its trim; an empty title stays prose.
      const wiki = /^\[\[([^[\]\n]{1,160})\]\]/.exec(text.slice(i));
      const title = wiki ? wiki[1].replace(/^[ \t\n\r\0\x0B]+|[ \t\n\r\0\x0B]+$/g, '') : '';

      if (wiki && title !== '') {
        flush();
        nodes.push({ kind: 'wiki', title });
        i += wiki[0].length;
        continue;
      }
    }

    if ((c === '[' || (c === '!' && text[i + 1] === '[')) && (opts.depth ?? 0) >= MAX_NESTING && opts.probe) {
      opts.probe.capped = true;
    }

    if ((c === '[' || (c === '!' && text[i + 1] === '[')) && (opts.depth ?? 0) < MAX_NESTING) {
      const image = c === '!';
      const open = image ? i + 1 : i;
      const close = closingBracket(text, open);

      if (close > 0) {
        const dest = (text[close + 1] === '(' ? destination(text, close + 2, opts) : null)
          ?? (opts.refs && opts.refs.size > 0 ? reference(text, open, close, opts.refs) : null);

        // ⚠️ A LINK HOLDS NO LINK, AND THE INNER ONE WINS: `[a [b](u)](v)` links
        // `b`, and the outer brackets are text (CommonMark; an image may hold one).
        if (dest && !image && holdsLink(text.slice(open + 1, close), opts)) {
          if (opts.probe) {
            opts.probe.hit = true;
          }

          buf += c;
          i += 1;
          continue;
        }

        if (dest) {
          const label = text.slice(open + 1, close);

          if (!image && opts.probe) {
            opts.probe.hit = true;
          }
          const href = opts.raw ? dest.href : safeHref(dest.href);
          flush();

          if (image && opts.raw) {
            nodes.push({ kind: 'image', src: dest.href, ...(dest.title ? { title: dest.title } : {}), alt: inline(label, { ...opts, alt: true, depth: (opts.depth ?? 0) + 1 }) });
            i = dest.end + 1;
            continue;
          }

          // ⚠️ AN IMAGE IS A LINK TO ITSELF HERE. Fetching a picture from an
          // arbitrary address into a task's description is a decision about
          // storage and privacy this build has not made; the alt text, as a
          // link to the file, loses nothing the reader typed.
          const children: Inline[] = image
            ? [{ kind: 'text', text: label || dest.href }]
            : unlink(inline(label, { ...opts, depth: (opts.depth ?? 0) + 1 }));

          // Under `raw` an empty destination is still a link — `[x]()` is `<a href="">` on the server.
          if (href !== null && (href !== '' || opts.raw)) {
            nodes.push({ kind: 'link', href, ...(dest.title ? { title: dest.title } : {}), children });
          } else {
            nodes.push(...children);
          }

          i = dest.end + 1;
          continue;
        }
      }

      buf += c;
      i += 1;
      continue;
    }

    // `UrlAutolinkParser::ALLOWED_AFTER`: only at the start, after ASCII whitespace or one of `*_~(`.
    if ('hHwWfF'.includes(c) && (i === 0 || /[ \t\n\v\f\r*_~(]/.test(text[i - 1]))) {
      AUTOLINK.lastIndex = i;
      const m = AUTOLINK.exec(text);

      if (m) {
        const url = trimUrl(m[0]);

        if (url.length > 0) {
          flush();
          nodes.push({
            kind: 'link',
            // GFM's own autolink writes `http://`, and only before a lowercase `www.` (league's `substr` test); the tap rule upgrades it.
            href: opts.raw ? (url.startsWith('www.') ? `http://${url}` : url) : /^www\./i.test(url) ? `https://${url}` : url,
            auto: true,
            children: [{ kind: 'text', text: url }],
          });
          i += url.length;
          continue;
        }
      }
    }

    if (c === '*' || c === '_' || c === '~' || c === '=' || c === '+') {
      let run = 0;

      while (text[i + run] === c) {
        run += 1;
      }

      // ⚠️ `==` AND `++` ARE EXACTLY TWO, WHICH IS THE SERVER'S RULE. A lone `=`
      // is "2 = 2" and a lone `+` is prose or a list; `~` is GFM's and takes
      // one or two. Runs of three or more `~` are not strikethrough in GFM.
      const least = c === '~' ? 1 : (c === '=' || c === '+') ? 2 : 1;
      const most = c === '~' ? 2 : Number.POSITIVE_INFINITY;

      if (run < least || run > most) {
        buf += text.slice(i, i + run);
        i += run;
        continue;
      }

      // Whole code points: an emoji either side is one symbol, not two halves.
      const before = Array.from(text.slice(Math.max(0, i - 2), i)).pop() ?? '';
      const after = i + run >= n ? '' : String.fromCodePoint(text.codePointAt(i + run)!);
      const left = !isSpace(after) && (!isPunct(after) || isSpace(before) || isPunct(before));
      const right = !isSpace(before) && (!isPunct(before) || isSpace(after) || isPunct(after));

      // `_` will not open or close inside a word, so snake_case stays itself.
      const open = c === '_' ? left && (!right || isPunct(before)) : left;
      const close = c === '_' ? right && (!left || isPunct(after)) : right;

      flush();
      nodes.push({ kind: 'delim', char: c, count: run, wrote: run, open, close });
      i += run;
      continue;
    }

    buf += c;
    i += 1;
  }

  flush();
  emphasis(nodes, MAX_NESTING - (opts.depth ?? 0));

  return finish(nodes);
}

/**
 * CommonMark's "process emphasis", for five characters instead of two.
 *
 * ⚠️ A CLOSER LOOKS BACK FOR THE NEAREST OPENER OF ITS OWN CHARACTER, and the
 * pair takes two characters where both runs have two — `**strong**` — and one
 * otherwise. The "rule of three" is kept, so `***a**b*` nests the way it does
 * on the web. What is left unmatched is text, not a formatting error.
 */
function emphasis(nodes: Node[], room: number): void {
  let ci = 0;

  while (ci < nodes.length) {
    const closer = nodes[ci];

    if (closer.kind !== 'delim' || !closer.close) {
      ci += 1;
      continue;
    }

    let oi = ci - 1;

    while (oi >= 0) {
      const opener = nodes[oi];

      // GFM's `~` pairs only runs of one length: `~a~~` is text (league's StrikethroughDelimiterProcessor).
      if (opener.kind === 'delim' && opener.char === closer.char && opener.open && opener.count > 0
        && (closer.char !== '~' || opener.count === closer.count)) {
        const bothWays = (opener.open && opener.close) || (closer.open && closer.close);
        const ruleOfThree = (closer.char === '*' || closer.char === '_')
          && bothWays
          && (opener.wrote + closer.wrote) % 3 === 0
          && !(opener.wrote % 3 === 0 && closer.wrote % 3 === 0);

        if (!ruleOfThree) {
          break;
        }
      }

      oi -= 1;
    }

    if (oi < 0) {
      // Nothing opens it; it may still open something later, else it is text.
      if (!closer.open) {
        nodes[ci] = { kind: 'text', text: closer.char.repeat(closer.count) };
      }

      ci += 1;
      continue;
    }

    const opener = nodes[oi] as Delim;
    const two = opener.count >= 2 && closer.count >= 2;
    const use = closer.char === '=' || closer.char === '+' ? 2 : two ? 2 : 1;

    if ((closer.char === '=' || closer.char === '+') && !two) {
      nodes[ci] = { kind: 'text', text: closer.char.repeat(closer.count) };
      ci += 1;
      continue;
    }

    const kind: Inline['kind'] = closer.char === '~' ? 'del'
      : closer.char === '=' ? 'mark'
        : closer.char === '+' ? 'u'
          : use === 2 ? 'strong' : 'em';

    // Too deep to wrap: this run closes nothing, and its characters stay ({@link MAX_NESTING}).
    // Measured before `finish()`, which is the dear part: the walk is the one the opener search just made.
    let most = 0;

    for (let k = oi + 1; k < ci; k += 1) {
      most = Math.max(most, depthOf(nodes[k]));
    }

    if (most >= room) {
      closer.close = false;
      ci += 1;
      continue;
    }

    const inner = finish(nodes.slice(oi + 1, ci));
    const wrapped = { kind, children: inner } as Inline;

    nodes.splice(oi + 1, ci - oi - 1, wrapped);
    ci = oi + 2;

    opener.count -= use;
    closer.count -= use;

    if (opener.count === 0) {
      nodes.splice(oi, 1);
      ci -= 1;
    }

    if (closer.count === 0) {
      nodes.splice(ci, 1);
    }
  }
}

/** Leftover delimiters become text; adjacent text merges; mentions and addresses are found. */
function finish(nodes: Node[]): Inline[] {
  const flat: Inline[] = [];

  for (const node of nodes) {
    const one: Inline = node.kind === 'delim' ? { kind: 'text', text: node.char.repeat(node.count) } : node;
    const last = flat[flat.length - 1];

    if (one.kind === 'text' && last && last.kind === 'text') {
      last.text += one.text;
    } else {
      flat.push(one.kind === 'text' ? { ...one } : one);
    }
  }

  const out: Inline[] = [];

  for (const node of flat) {
    if (node.kind === 'text') {
      out.push(...addresses(node.text));
    } else {
      out.push(node);
    }
  }

  return out;
}

/**
 * ⚠️ AN ESCAPED `. _ + - @` IS KEPT AS A PRIVATE-USE CHARACTER until `addresses()`
 * has looked: the server links nothing across an escape, not even the half
 * after it (`a\_b@x.com` is text), and the merge of adjacent text would hide it.
 */
const ESCAPED = '._+-@';
// Starts only where a run starts: a match is leftmost anyway, and without it a long run with no `@` costs its length squared.
const EMAIL = /(?<![A-Za-z0-9._+\-\uE000-\uE003])[A-Za-z0-9._+\-\uE000-\uE003]+@[A-Za-z0-9_-]+(?:[.\uE000][A-Za-z0-9_-]+)+/g;
const restore = (text: string): string => text.replace(/[\uE000-\uE004]/g, (c) => ESCAPED[c.charCodeAt(0) - 0xe000]);

/** `@handle` and `ada@piju.test` out of a run of plain text. */
function addresses(text: string): Inline[] {
  const out: Inline[] = [];
  let at = 0;

  for (const m of text.matchAll(EMAIL)) {
    const start = m.index ?? 0;

    if (/[_-]$|[\uE000-\uE004]/.test(m[0])) {
      continue;
    }

    if (start > at) {
      out.push(...mentions(restore(text.slice(at, start))));
    }

    out.push({ kind: 'link', href: `mailto:${m[0]}`, children: [{ kind: 'text', text: m[0] }] });
    at = start + m[0].length;
  }

  if (at < text.length) {
    out.push(...mentions(restore(text.slice(at))));
  }

  return out;
}

function mentions(text: string): Inline[] {
  const out: Inline[] = [];
  let at = 0;

  for (const m of text.matchAll(MENTION)) {
    const start = m.index ?? 0;

    if (start > at) {
      out.push({ kind: 'text', text: text.slice(at, start) });
    }

    out.push({ kind: 'mention', text: m[0] });
    at = start + m[0].length;
  }

  if (at < text.length) {
    out.push({ kind: 'text', text: text.slice(at) });
  }

  return out;
}

/**
 * The checked state of every task-list box `parse` draws, in document order —
 * the same order `ui/Prose.tsx` renders them and the web's rendered HTML
 * counts real `<input type="checkbox">`s in (`RenderedProse.tsx`'s
 * `querySelectorAll`). Used by `edit.ts`'s `toggleTaskItem` to check its own
 * work, the way `App\Services\TaskChecklist::flip()` checks its own against
 * `TaskMarkdown::render()`.
 */
export function taskStates(source: string | null | undefined): boolean[] {
  return taskBoxes(source).map((box) => box.checked);
}

/** The words of an inline run, with no markup; `name` spells a mention (an image's alt, in `html.ts`). */
export function words(inlines: Inline[], name?: (id: number) => string): string {
  return inlines.map((one) => {
    switch (one.kind) {
      case 'mention':
        return name && one.userId !== undefined ? name(one.userId) : one.text;
      case 'text':
      case 'code':
        return one.text;
      case 'break':
        return ' ';
      case 'image':
        return words(one.alt, name);
      case 'wiki':
        return one.title;
      default:
        return words(one.children, name);
    }
  }).join('');
}

/**
 * The words alone, for a place that has room for one line — a card's preview,
 * a notification — where `**` and `- ` would be noise. `name` spells a mention, as in {@link words}.
 */
export function plain(source: string | null | undefined, name?: (id: number) => string): string {
  const walk = (list: Block[]): string => list.map((block) => {
    switch (block.kind) {
      case 'paragraph':
      case 'heading':
        return words(block.children, name);
      case 'list':
        return block.items.map((item) => walk(item.children)).join(' ');
      case 'quote':
        return walk(block.children);
      case 'code':
        return block.text;
      case 'table':
        return [block.head, ...block.rows].map((row) => row.map((cell) => words(cell, name)).join(' ')).join(' ');
      default:
        return '';
    }
  }).filter((s) => s !== '').join(' ');

  return walk(parse(source)).replace(/\s+/g, ' ').trim();
}
