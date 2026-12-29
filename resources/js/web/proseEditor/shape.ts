/**
 * Spike S2's three adapters (S2 README "B, adapter by adapter"): the DOM shape
 * between `toHtml()` and the PM `DOMParser` on the way in, and between the PM
 * `DOMSerializer` and `text.ts`'s `toMarkdown()` on the way out. None of them
 * writes Markdown; every byte still comes from `text.ts`.
 *
 * Used by the browser AND Node: no `window` here.
 */
import { DOMSerializer, type Fragment, type Mark, type Node as PMNode, type Schema } from 'prosemirror-model';

/** The boxes a text node's trailing newline sits against: the browser draws no space before one. */
const BLOCK = /^(UL|OL|LI|P|DIV|H[1-6]|BLOCKQUOTE|PRE|HR|TABLE)$/;

/** A text node's own block: a newline ending its last text is the renderer's line end, not a space. Never an inline parent (`[foo\n](/url)bar`). */
const LINE = /^(LI|P|DIV|H[1-6]|BLOCKQUOTE|TD|TH)$/;

/** The element a `pre`'s text is in: the renderer's `code`, or the `pre` itself. */
const codeOf = (pre: Element): Element => pre.querySelector('code') ?? pre;

/**
 * `text.ts` `textOf()`'s whitespace rule, applied before PM reads a box: the
 * renderer's newline after a `<br>` is the break's own, and any other newline
 * is a space. PM's own modes cannot say it — collapse also folds `a  b` and a
 * code span's spaces, and `preserveWhitespace: true` turns the newline after a
 * `<br>` into a leading space.
 *
 * ⚠️ TWO NEWLINES ARE NOT TEXT. One ending a text node against a block (or the
 * end of its parent) is the renderer's own line end, not a space: kept, a
 * checklist item's strikethrough ran one space too far ("done task "). And the
 * one ending a `pre`'s code is `toHtml()`'s own: kept, PM draws a trailing
 * break under it (20px a block); `toHtmlShape` puts it back for `text.ts`.
 */
export function textOfPass(node: Node): void {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 3) {
      const prev = child.previousSibling as Element | null;
      const next = child.nextSibling;
      const value = child.nodeValue ?? '';
      const end = next === null ? LINE.test(node.nodeName) : BLOCK.test(next.nodeName);

      child.nodeValue = (prev?.nodeName === 'BR' ? value.replace(/^\s*\n\s*/, '') : value)
        .replace(/\s*\n\s*$/, end ? '' : ' ')
        .replace(/\s*\n\s*/g, ' ');
    } else if (child.nodeName === 'PRE') {
      const last = codeOf(child as Element).lastChild;

      if (last?.nodeType === 3) {
        last.nodeValue = (last.nodeValue ?? '').replace(/\n$/, '');
      }
    } else {
      textOfPass(child);
    }
  }
}

/**
 * The stock `DOMSerializer`, except inline content nests its marks by run
 * length (the mark covering the most following nodes opens first) instead of
 * by schema rank. PM keeps marks as a set, so `**a _b_ c**` comes back from
 * rank order as `**a** _**b**_ **c**`.
 *
 * ⚠️ A TIE IS D3: two marks over exactly the same range nest in schema rank,
 * link innermost. The document is the same either way; only the spelling is
 * fixed here (plan D3, `fidelity.test.ts` pins one case).
 */
export function spanSerializer(schema: Schema): DOMSerializer {
  const base = DOMSerializer.fromSchema(schema);

  class Span extends DOMSerializer {
    serializeFragment(fragment: Fragment, options: { document?: Document } = {}, target?: HTMLElement | DocumentFragment): HTMLElement | DocumentFragment {
      const nodes: PMNode[] = [];

      fragment.forEach((n) => {
        nodes.push(n);
      });

      if (!nodes.length || !nodes[0].isInline) {
        return super.serializeFragment(fragment, options, target);
      }

      const doc = options.document!;
      const out = target ?? doc.createDocumentFragment();
      // Both are PM internals the stock class calls the same way.
      const self = this as unknown as {
        serializeNodeInner(node: PMNode, options: { document?: Document }): Node;
        serializeMark(mark: Mark, inline: boolean, options: { document?: Document }): { dom: Node; contentDOM?: Node };
      };

      const emit = (from: number, to: number, open: readonly Mark[], into: Node): void => {
        let i = from;

        while (i < to) {
          const pending = nodes[i].marks.filter((m) => !m.isInSet(open));

          if (!pending.length) {
            into.appendChild(self.serializeNodeInner(nodes[i], options));
            i++;
            continue;
          }

          const runOf = (m: Mark): number => {
            let j = i;

            while (j < to && m.isInSet(nodes[j].marks)) {
              j++;
            }

            return j;
          };
          // `rank` is the mark type's place in the schema, internal to PM's typings.
          const tieRank = (m: Mark): number => (m.type.name === 'link' ? 100 : (m.type as unknown as { rank: number }).rank);
          const best = pending.slice().sort((a, b) => runOf(b) - runOf(a) || tieRank(a) - tieRank(b))[0];
          const end = runOf(best);
          const wrap = self.serializeMark(best, true, options);

          into.appendChild(wrap.dom);
          emit(i, end, best.addToSet(open), wrap.contentDOM ?? wrap.dom);
          i = end;
        }
      };

      emit(0, nodes.length, [], out);

      return out;
    }
  }

  return new Span(base.nodes, base.marks);
}

/**
 * After serialising, the places `toDOM` cannot reach `toHtml()`'s shape: a code block's last newline (see `textOfPass`), a
 * tight paragraph's wrapper goes (its children stay), and a loose item's box
 * moves into its first `p`, where text.ts reads it as a node before the words
 * (that changes how `C++` is escaped).
 */
export function toHtmlShape(root: Element): void {
  // `text.ts` drops one newline off the end of a `pre`; it was `textOfPass`'s to take, so it is given back here.
  for (const pre of Array.from(root.querySelectorAll('pre'))) {
    codeOf(pre).append('\n');
  }

  for (const span of Array.from(root.querySelectorAll('span[data-tight]'))) {
    span.replaceWith(...Array.from(span.childNodes));
  }

  for (const input of Array.from(root.querySelectorAll('li > input'))) {
    if (input.nextSibling?.nodeName === 'P') {
      input.nextSibling.insertBefore(input, input.nextSibling.firstChild);
    }
  }
}
