/**
 * What a reader could miss in a body: its visible words, link and image targets
 * with their titles, mention ids, wiki titles, task-box states and code. Spike
 * S2's loss check (`spike/collab-s2:spikes/collab-s2/src/run.ts` `content()`).
 *
 * `contentOf(md) !== contentOf(toMarkdownOf(toDoc(md)))` is how Node refuses a
 * room whose seed would lose something (`unsayable`, plan §5.4), and the
 * fidelity test counts the same thing. There is no second copy of this rule.
 *
 * Words run across marks (`<em>2</em>3` is the word "23"); an atom is one token
 * of its own. Pure: no DOM.
 */
import { encodeUrl } from '@piju/core/prose/html';
import { parse, type Block, type Inline } from '@piju/core/prose/parse';

export function contentOf(md: string): string {
  const out: string[] = [];
  let line = '';

  const atom = (t: string): void => {
    line += '\u0002' + t + '\u0002';
  };

  const flush = (): void => {
    line.split('\u0002').forEach((part, i) => {
      if (i % 2) {
        out.push(part);
      } else {
        out.push(...part.split(/\s+/).filter(Boolean));
      }
    });
    line = '';
  };

  const inl = (list: Inline[]): void => list.forEach((n) => {
    switch (n.kind) {
      case 'text': line += n.text; break;
      case 'code': atom('`' + n.text.replace(/\s+/g, ' ').trim()); break;
      case 'link': atom('href:' + encodeUrl(n.href) + (n.title ? ' "' + n.title + '"' : '')); inl(n.children); break;
      case 'image': atom('img:' + encodeUrl(n.src) + (n.title ? ' "' + n.title + '"' : '')); inl(n.alt); break;
      case 'mention': atom(n.userId !== undefined ? '@' + n.userId : n.text); break;
      case 'wiki': atom('[[' + n.title); break;
      case 'break': line += ' '; break;
      default: inl(n.children);
    }
  });

  const blk = (list: Block[]): void => list.forEach((b) => {
    switch (b.kind) {
      case 'paragraph': case 'heading': inl(b.children); flush(); break;
      case 'quote': blk(b.children); break;
      case 'code': out.push('```' + (b.lang ?? '') + '\n' + b.text); break;
      case 'rule': break;
      case 'list': b.items.forEach((it) => {
        if (it.checked !== null) {
          out.push(it.checked ? '[x]' : '[ ]');
        }

        blk(it.children);
      }); break;
      case 'table': [b.head, ...b.rows].forEach((r) => r.forEach((cell) => {
        inl(cell);
        flush();
      })); break;
    }
  });

  blk(parse(md, { raw: true, wiki: true }));

  return out.join('\u0001');
}
