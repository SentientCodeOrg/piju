/**
 * B2 (collaborative-editing plan §7 P1): R1–R3, the typing rules.
 *
 * `inlineRule()` and `blockRule()` (`rich/text.ts`) are the recognisers, exactly
 * as the old editor's `runRules` (`editor.ts:1122-1160`) used them; this file
 * only says what each one does to a PM document and when it may fire.
 *
 * ⚠️ TWO TRANSACTIONS PER FIRE, NOT ONE. The old rule ran after the keystroke,
 * so the typed character and the rule were two edits: ⌘Z gives the characters
 * back, and hosts saw two `input` events. `handleTextInput` inserts the
 * character, then applies the rule in a second dispatch.
 *
 * ⚠️ R3, THE GUARDS: a collapsed selection, text before the caret in ITS OWN
 * text node (`inlineRule`'s contract), a block marker only at the start of the
 * block's first node and never in a table cell, and no heading or quote
 * inside an item (`formatBlock` renamed the whole `ul`, `editor.ts:1141`).
 */
import { Plugin, Selection, TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { Mark, type ResolvedPos } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';

import { blockRule, inlineRule } from '../rich/text';
import { ruleList } from './lists';
import { schema } from './schema';
import { REMOTE_META, type ChromeHandlersOf, type PluginsOf } from './types';

const { heading, blockquote, list_item: item } = schema.nodes;

/** `INLINE_TAGS` (`editor.ts:243`): the rule's command, as the mark it makes. */
const MARKS: Record<string, string> = { bold: 'strong', italic: 'em', strikeThrough: 'del', underline: 'u', highlight: 'mark', code: 'code' };

/** The caret's text before it, in its own text node — and whether that node starts the block. */
function before($from: ResolvedPos, marks: readonly Mark[]): { text: string; first: boolean } | null {
  if (!$from.parent.isTextblock || $from.parent.type.spec.code === true) {
    return null;
  }

  const node = $from.nodeBefore;

  // "Its own text node": what was typed joins the one before only when the marks agree.
  return { text: node?.isText && Mark.sameSet(node.marks, marks) ? node.text! : '', first: $from.parentOffset - (node?.nodeSize ?? 0) === 0 };
}

/** `trs`, which each start where the one before ends, as one transaction on `state`. */
function chain(state: EditorState, ...trs: Transaction[]): Transaction {
  const one = state.tr;

  for (const tr of trs) {
    tr.steps.forEach((step) => one.step(step));
  }

  return one.setSelection(Selection.fromJSON(one.doc, trs[trs.length - 1].selection.toJSON()));
}

/**
 * What a block rule does to the line, as the edits the old editor made of it —
 * each starting where the one before ended, `null` when the line may not take
 * it (a heading or quote inside an item). `state` has the marker already out.
 */
function blockTrs(state: EditorState, rule: NonNullable<ReturnType<typeof blockRule>>, typed: number, at: number): Transaction[] | null {
  const $at = state.doc.resolve(at);
  const inItem = Array.from({ length: $at.depth + 1 }, (_v, d) => $at.node(d)).some((node) => node.type === item);

  if (rule.command === 'formatBlock') {
    if (inItem) {
      return null;
    }

    if (rule.value === '<blockquote>') {
      const range = $at.blockRange();

      return range === null ? null : [state.tr.wrap(range, [{ type: blockquote }])];
    }

    return [state.tr.setBlockType(at, at, heading, { level: parseInt(rule.value.slice(2), 10) })];
  }

  if (rule.command === 'insertCheck') {
    // A box only exists on an item: a line that is not one becomes a bullet first (its own edit, then the box's).
    const made = inItem ? [] : [ruleList(state, 'bullet', 1)];
    const next = made.length ? state.apply(made[0]) : state;
    const head = next.selection.$from;

    for (let d = head.depth; d > 0; d--) {
      if (head.node(d).type === item) {
        return head.node(d).attrs.checked === null ? [...made, next.tr.setNodeMarkup(head.before(d), undefined, { checked: rule.value === 'x' })] : made;
      }
    }

    return made;
  }

  return [ruleList(state, rule.command === 'insertOrderedList' ? 'ordered' : 'bullet', typed)];
}

/**
 * The rules run on what the person types, as a second edit after the
 * character — also when it replaces a selection: the old editor ruled on the
 * caret the keystroke left behind.
 *
 * ⚠️ THE EDITS ARE THE OLD EDITOR'S, because hosts count `input`: a heading or
 * quote is one more, except in a box with nothing else in it, where it is part
 * of the keystroke's own edit; a list is one more, and a box on a line that was
 * not an item is one more again.
 *
 * ⚠️ A SPACE TYPED STRAIGHT AFTER A MARK ENDS arrives as a no-break space,
 * and in a text node of its own the browser never rebalances it once a letter
 * follows (the old editor's zero-width tail hid this): `unbreak` does, so
 * `**hi** there` does not save with one.
 */
function rules(view: EditorView, from: number, to: number, text: string): boolean {
  const { state } = view;
  const $at = state.doc.resolve(from);
  const marks = state.storedMarks ?? $at.marks();
  const seen = before($at, marks);

  if (seen === null) {
    return false;
  }

  const head = text === ' ' && from === to && !marks.some((mark) => mark.type === schema.marks.code)
    ? /(^|\n)?([ \u00a0]*)$/.exec(state.doc.textBetween($at.start(), from, '', (node) => (node.type === schema.nodes.hard_break ? '\n' : 'x')))
    : null;

  // ⚠️ A SPACE AT A LINE'S START OR AFTER A SPACE: the old editor's browser (`white-space: normal`) typed the run as
  // no-break and plain spaces in turn, no-break first, and `text.ts` stored it so. PM's `pre-wrap` types plain ones,
  // which Markdown strips at a line's start (four make a code block) and a reader collapses inside one. Typed, not
  // respelled on the way out: a stored `a  b` is the text's own and must save as it came (B == A).
  if (head !== null && (head[1] !== undefined || head[2] !== '')) {
    view.dispatch(state.tr.insertText('\u00a0 '.repeat(head[2].length + 1).slice(0, head[2].length + 1), from - head[2].length, to));

    return true;
  }

  const line = seen.text + text;
  const cell = $at.parent.type.spec.tableRole !== undefined;
  const block = seen.first && !cell ? blockRule(line) : null;
  const inline = block === null ? inlineRule(line) : null;

  if (block === null && inline === null) {
    return false;
  }

  const typed = state.tr.insertText(text, from, to);
  const next = state.apply(typed);
  const { $from } = next.selection;

  if (block !== null) {
    const at = $from.pos - block.length;
    const clear = next.tr.delete(at, $from.pos);
    const trs = blockTrs(next.apply(clear), block, parseInt(next.doc.textBetween(at, $from.pos), 10), at);

    // The old editor made a heading in a box with nothing else in it by hand (`openBlock`: no event),
    // and anywhere else by `execCommand`, which fires one.
    const fresh = next.apply(clear).doc.children.every((child) => child.isTextblock && child.content.size === 0);

    if (block.command === 'formatBlock' && fresh) {
      view.dispatch(trs === null ? typed : chain(state, typed, clear, trs[0]));

      return true;
    }

    view.dispatch(typed);

    if (trs !== null) {
      view.dispatch(chain(next, clear, trs[0]));
      trs.slice(1).forEach((tr) => view.dispatch(tr));
    }

    return true;
  }

  view.dispatch(typed);

  const type = schema.marks[MARKS[inline!.command] ?? 'strong'];
  const start = $from.pos - inline!.length;
  const rest = $from.marks().filter((mark) => mark.type !== type);
  const tr = next.tr.replaceWith(start, $from.pos, schema.text(inline!.text, rest.concat(type.create())));

  // ⚠️ THE CARET LEAVES THE MARK, or `**hi** there` would bold the rest of the line (the old ZWSP).
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, start + inline!.text.length)).setStoredMarks(rest));

  return true;
}

/** What the browser does itself inside one text node as you TYPE: a lone no-break space followed by a letter is a space. A paste keeps its own (`10\u00a0€`), a typed run its alternation. */
const unbreak = (trs: readonly Transaction[], _old: EditorState, state: EditorState): Transaction | null => {
  const { $head, empty } = state.selection;
  const node = $head.nodeBefore;

  // Not a peer's edit: a fix here would be a local edit, broadcast back (collab).
  if (!trs.some((tr) => tr.docChanged) || trs.some((tr) => tr.getMeta(REMOTE_META) || tr.getMeta('paste')) || !empty || !node?.isText || !/\u00a0[^\s\u00a0]$/.test(node.text!)) {
    return null;
  }

  // ⚠️ NOT ONE THAT STARTS A LINE OR ENDS A RUN: those are the browser's own no-break spaces, kept (see `rules`).
  if ($head.parentOffset < 3 || /^\s$/.test(state.doc.textBetween($head.pos - 3, $head.pos - 2, '', (leaf) => (leaf.type === schema.nodes.hard_break ? '\n' : 'x')))) {
    return null;
  }

  return state.tr.replaceWith($head.pos - 2, $head.pos - 1, schema.text(' ', node.marks));
};

export const plugins: PluginsOf = () => [new Plugin({ props: { handleTextInput: rules }, appendTransaction: unbreak })];

export const chromeHandlers: ChromeHandlersOf = () => [];
