// @vitest-environment node
/**
 * Node's half of the one serialiser (plan §5.4, P0 fidelity "linkedom in P4"): the room
 * seeds and materialises under linkedom exactly as the browser editor does under a real
 * DOM (jsdom here), over the 197-case fixture, S2's synthetic corpus and the D3 ties; the
 * seed names nobody; a fold keeps unstored typing and reports a hunk it cannot place.
 */
import { JSDOM } from 'jsdom';
import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { yXmlFragmentToProseMirrorRootNode } from 'y-prosemirror';

import fixture from '../../packages/core/prose/fixtures/markdown.json';
import { contentOf } from '../../resources/js/web/proseEditor/content';
import { toDoc, toMarkdownOf } from '../../resources/js/web/proseEditor/markdown';
import { schema } from '../../resources/js/web/proseEditor/schema';
import { synthetic, ties } from '../../resources/js/web/proseEditor/__tests__/corpus';
import { FRAGMENT, SEED_CTX, fold, materialise, respell, seed } from '../src/prose';

const browser = new JSDOM('<!doctype html><html><body></body></html>').window.document as unknown as Document;
const tidyB = (md: string, dom: Document): string => toMarkdownOf(toDoc(md, SEED_CTX, dom), dom).replace(/\r\n/g, '\n').trim();
const inBrowser = (md: string): string => tidyB(md, browser);
const document = (): Document => (parseHTML('<!doctype html><html><body></body></html>') as unknown as { document: Document }).document;
const bodies = [...(fixture.cases as Array<{ md: string }>).map((c) => c.md), ...synthetic(600), ...ties()];

function room(md: string): Y.Doc {
  const doc = new Y.Doc();

  expect(seed(doc, md)).toBe(true);

  return doc;
}

function typeAt(doc: Y.Doc, block: number, text: string, at?: number): void {
  const p = doc.getXmlFragment(FRAGMENT).get(block) as Y.XmlElement;
  const t = p.get(0) as Y.XmlText;

  t.insert(at ?? t.length, text);
}

describe('linkedom says what the browser says', () => {
  it('the PM bridge under linkedom equals it under a browser DOM on every body', () => {
    const differ = bodies.filter((md) => tidyB(md, document()) !== inBrowser(md));

    expect({ bodies: bodies.length, differ }).toEqual({ bodies: fixture.cases.length + 630, differ: [] });
  }, 30_000);

  it('the Y round trip respells one body and loses no word of any', () => {
    const sayable = bodies.filter((md) => contentOf(md) === contentOf(inBrowser(md)));
    const respelled = sayable.filter((md) => respell(md) !== inBrowser(md));

    // y-prosemirror drops a mark from an inline atom: `*a  \nb*` comes back `*a*  \n*b*`.
    expect(respelled).toHaveLength(1);
    expect(respelled[0]).toMatch(/\*[^*]+ {2}\n[^*]+\*/);
    const lost = sayable.filter((md) => contentOf(materialise(room(md))) !== contentOf(md));

    expect(lost).toEqual([]);
  }, 30_000);

  it('refuses to seed a body B would lose words of (unsayable), writing nothing', () => {
    const unsayable = bodies.filter((md) => contentOf(md) !== contentOf(inBrowser(md)));
    const doc = new Y.Doc();

    expect(unsayable.length).toBeGreaterThan(0);
    unsayable.forEach((md) => expect(seed(doc, md)).toBe(false));
    expect(doc.getXmlFragment(FRAGMENT).length).toBe(0);
  });
});

describe('the seed names nobody', () => {
  it('writes [[X]] as wiki {title: X} and a mention as {id}, and the state holds no name', () => {
    const doc = room('Ask <@18> about [[Rota]].');
    const json = yXmlFragmentToProseMirrorRootNode(doc.getXmlFragment(FRAGMENT), schema).toJSON();
    const inline = json.content[0].content as Array<{ type: string; attrs?: Record<string, unknown> }>;

    expect(inline.filter((n) => n.type !== 'text')).toEqual([
      { type: 'mention', attrs: { id: '18' } },
      { type: 'wiki', attrs: { title: 'Rota' } },
    ]);
    expect(materialise(doc)).toBe('Ask <@18> about [[Rota]].');
    expect(Buffer.from(Y.encodeStateAsUpdate(doc)).toString('latin1')).not.toMatch(/someone|Person|href/);
  });
});

describe('fold', () => {
  it('lands an outside edit and keeps the typing the room has not stored', () => {
    const doc = room('alpha\n\nbeta');
    const last = materialise(doc);

    typeAt(doc, 1, ' typed');
    expect(fold(doc, last, respell('alpha agent\n\nbeta'))).toBe(true);
    expect(materialise(doc)).toBe('alpha agent\n\nbeta typed');
  });

  it('is idempotent: a column the doc already says, whole or as a past state of it, folds to nothing (P5 review 2)', () => {
    const doc = room('alpha');
    const last = materialise(doc);

    typeAt(doc, 0, ' beta');
    expect(fold(doc, last, respell('alpha beta'))).toBe(true);
    expect(materialise(doc)).toBe('alpha beta');

    // The column caught up with an older room text while the room typed on.
    typeAt(doc, 0, ' gamma');
    expect(fold(doc, last, respell('alpha beta'))).toBe(true);
    expect(materialise(doc)).toBe('alpha beta gamma');

    // A genuine outside edit beside it still lands.
    expect(fold(doc, 'alpha beta', respell('omega alpha beta'))).toBe(true);
    expect(materialise(doc)).toBe('omega alpha beta gamma');
  });

  // P8 writers.mjs: an agent appends to a column that lacks the typist's unstored words.
  it.each([
    ['a note (update_note)', 'Intro line.\n\n- [ ] one\n- [ ] two\n\nTail line.', 2, ' t0 t1 t19 t', '20'],
    ['a description (update_task)', 'One.\n\nTail line.', 1, ' t0 t1 t19 t', '20'],
    // The space just typed stands at the end of the doc, where Markdown cannot say it: the fold must not delete it.
    ['a space just typed (the lost space)', 'One.\n\nTail line.', 1, ' t0 t1 t19 ', 't20'],
  ])('an appended paragraph lands after the typist\'s unstored words on its line, and a keystroke in flight follows them: %s', (_, md, n, stored, flight) => {
    const server = room(md);
    const typist = new Y.Doc();
    const last = materialise(server);

    Y.applyUpdate(typist, Y.encodeStateAsUpdate(server));
    typeAt(typist, n, stored);
    Y.applyUpdate(server, Y.encodeStateAsUpdate(typist, Y.encodeStateVector(server)));
    typeAt(typist, n, flight); // in flight: typed before the fold reached this client

    expect(fold(server, last, respell(md + '\n\nAgent line.'))).toBe(true);
    Y.applyUpdate(typist, Y.encodeStateAsUpdate(server, Y.encodeStateVector(typist)));
    Y.applyUpdate(server, Y.encodeStateAsUpdate(typist, Y.encodeStateVector(server)));

    expect(materialise(server)).toBe(materialise(typist));
    expect(materialise(server)).toBe(respell(md.replace('Tail line.', 'Tail line. t0 t1 t19 t20') + '\n\nAgent line.'));
  });

  it('a paragraph an agent puts BETWEEN two lines on purpose still splits nothing it should not, and one inside a line stays inside it', () => {
    const doc = room('alpha\n\nbeta');

    typeAt(doc, 0, ' typed');
    expect(fold(doc, 'alpha\n\nbeta', respell('alpha\n\nagent\n\nbeta'))).toBe(true);
    expect(materialise(doc)).toBe('alpha typed\n\nagent\n\nbeta');

    const cut = room('hello world');

    expect(fold(cut, 'hello world', respell('hello\n\nworld'))).toBe(true);
    expect(materialise(cut)).toBe('hello\n\nworld');
  });

  // P8 review B1/B2: a deletion beside the typist's line was undone, a move doubled a paragraph, a swap garbled words.
  it('lands an outside delete beside the typing, and refuses a reorder rather than garble it', () => {
    const del = room('Plan the offsite.\n\nBook the venue.\n\nOld idea to drop.');

    typeAt(del, 1, ' Call them Monday.');
    expect(fold(del, 'Plan the offsite.\n\nBook the venue.\n\nOld idea to drop.', respell('Plan the offsite.\n\nBook the venue.'))).toBe(true);
    expect(materialise(del)).toBe('Plan the offsite.\n\nBook the venue. Call them Monday.');

    const swap = room('first para\n\nsecond para');

    typeAt(swap, 0, ' typed');
    expect(fold(swap, 'first para\n\nsecond para', respell('second para\n\nfirst para'))).toBe(false);
    expect(materialise(swap)).toBe('first para typed\n\nsecond para');
  });

  it('an agent\'s line that begins the room\'s new line is still added (P8 review nit)', () => {
    const doc = room('a\n\nb');
    const p = new Y.XmlElement('paragraph');

    p.insert(0, [new Y.XmlText('Call Bob tomorrow')]);
    doc.getXmlFragment(FRAGMENT).insert(2, [p]);
    expect(fold(doc, 'a\n\nb', respell('a\n\nb\n\nCall Bob'))).toBe(true);
    expect(materialise(doc)).toBe('a\n\nb\n\nCall Bob\n\nCall Bob tomorrow');
  });

  // The P8 review's fuzzer, fixed seeds: the room types a token on one block, an outside writer moves,
  // deletes, inserts, appends or edits. A fold that lands says exactly the column's words plus the token.
  it.each([7, 11])('folds random outside writes without losing, doubling or garbling a word (seed %i)', (start) => {
    let s = start;
    const rnd = (): number => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const pick = <T>(a: T[]): T => a[Math.floor(rnd() * a.length)];
    const vocab = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega'.split(' ');
    const para = (): string => Array.from({ length: 2 + Math.floor(rnd() * 6) }, () => pick(vocab)).join(' ');
    const words = (md: string): string => md.split(/\s+/).filter(Boolean).sort().join(' ');
    const wrong: unknown[] = [];
    const refused: Record<string, number> = {};
    let uid = 0;

    for (let i = 0; i < 600; i++) {
      const n = 2 + Math.floor(rnd() * 4);
      const paras = Array.from({ length: n }, para);
      const doc = room(paras.join('\n\n'));
      const last = materialise(doc);
      const k = Math.floor(rnd() * n);
      const tok = `T${++uid}x`;
      const t = (doc.getXmlFragment(FRAGMENT).get(k) as Y.XmlElement).get(0) as Y.XmlText;
      const sp = t.toString().indexOf(' ');

      if (rnd() < 0.3 && sp > 0) {
        t.insert(sp + 1, tok + ' ');
      } else {
        t.insert(t.length, ' ' + tok);
      }

      const op = pick(['move', 'delete', 'insert', 'append', 'edit']);
      const p = [...paras];
      let j = Math.floor(rnd() * n);

      if (op === 'move') {
        const [b] = p.splice(j, 1);
        let to = Math.floor(rnd() * p.length + 1);

        to = to === j ? (to + 1) % (p.length + 1) : to;
        p.splice(to, 0, b);
      } else if (op === 'delete' || op === 'edit') {
        j = j === k ? (k + 1) % n : j;
        op === 'delete' ? p.splice(j, 1) : (p[j] += ` E${++uid}e`);
      } else {
        op === 'insert' ? p.splice(j, 0, `N${++uid}n ${para()}`) : p.push(`A${++uid}a ${para()}`);
      }

      const to = p.join('\n\n');

      if (!fold(doc, last, respell(to))) {
        refused[op] = (refused[op] ?? 0) + 1;
      } else if (words(materialise(doc)) !== words(`${to} ${tok}`)) {
        wrong.push({ op, md: last, to, got: materialise(doc) });
      }
    }

    expect(wrong).toEqual([]);
    // A move may be refused (to the copy or comment path); so may the rare insert diff-match-patch would
    // place inside a repeated word (`sigmaN481n`). Everything else lands.
    expect(Object.entries(refused).reduce((n, [op, c]) => n + (op === 'move' ? 0 : c), 0)).toBeLessThan(5);
  });

  // 2026-10-06 restart: the column moved while Node was down, the room loaded the older state, and the fold was refused
  // (the column became a false copy) because a hunk's context cut `日本語大和` and the insert touched the cut word.
  it('folds an insert into text with no spaces, at load and with the room\'s own typing elsewhere', () => {
    const from = '東京Peer line here ABOVE\n\nAlphaXY beta 日本語大和\n\no水f桜fice caffèZZ\n\n- item one 漢字';
    const to = '東京東京Peer line here ABOVE\n\nAlphaXY beta 日本語大和日本語大和\n\no水水桜f桜fice caffèZZ\n\n- item one 漢字漢字';
    const loaded = room(from);

    expect(fold(loaded, materialise(loaded), to)).toBe(true);
    expect(materialise(loaded)).toBe(to);

    const typing = room('日本語の段落です。\n\n二つ目');

    typeAt(typing, 1, 'の行');
    expect(fold(typing, '日本語の段落です。\n\n二つ目', respell('日本語の段落です。追記\n\n二つ目'))).toBe(true);
    expect(materialise(typing)).toBe('日本語の段落です。追記\n\n二つ目の行');
  });

  it('reports a hunk it cannot place and writes nothing', () => {
    const doc = room('the quick brown fox jumps over the lazy dog');
    const last = materialise(doc);
    const frag = doc.getXmlFragment(FRAGMENT);
    const t = (frag.get(0) as Y.XmlElement).get(0) as Y.XmlText;

    t.delete(0, t.length);
    t.insert(0, 'nothing of the sort remains here at all');
    const before = materialise(doc);

    expect(fold(doc, last, respell('the quick brown cat jumps over the lazy dog'))).toBe(false);
    expect(materialise(doc)).toBe(before);
  });
});
