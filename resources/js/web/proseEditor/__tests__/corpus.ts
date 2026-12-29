/**
 * Spike S2's synthetic corpus and its mark-tie probe, verbatim
 * (`spike/collab-s2:spikes/collab-s2/src/corpus.ts`). Deterministic: a fixed
 * seed, so `fidelity.test.ts` can pin S2's counts. Not a test file.
 */
// A production-shaped synthetic corpus, deterministic (mulberry32, fixed seed).
let seed = 0x5eed;
function rnd(): number {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
// A doc may hold raw HTML only when this is set: 10% of docs, an assumption, not a measurement.
let raw = false;
const pick = <T>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)];
const chance = (p: number) => rnd() < p;
const many = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));

const WORDS = ['ship', 'the', 'newsletter', 'rota', 'budget', 'call', 'Bea', 'Q3', 'invoice', 'draft', 'review', 'café', 'naïve', 'résumé',
  'x', 'and', 'then', 'deploy', 'v2.1', '10%', '(maybe)', 'e.g.', 'Mon', 'Tue', '🎉', '日本語', 'C++', 'x == y', '~/Downloads', 'a_b_c', '2*3', 'R&D', 'AT&T'];

function words(lo = 1, hi = 6): string {
  return Array.from({ length: many(lo, hi) }, () => pick(WORDS)).join(' ');
}

function inlineBit(): string {
  const w = () => words(1, 3);
  return pick<() => string>([
    () => w(), () => w(), () => w(),
    () => '*' + w() + '*', () => '_' + w() + '_', () => '**' + w() + '**', () => '__' + w() + '__', () => '***' + w() + '***',
    () => '~~' + w() + '~~', () => '==' + w() + '==', () => '++' + w() + '++', () => '`' + w() + '`', () => '`` a `tick` ``',
    () => '[' + w() + '](https://example.com/' + pick(['a', 'b?q=1', 'wiki/Foo_(bar)', 'x y']) + ')',
    () => '[' + w() + '](https://example.com "A title")', () => '[' + w() + '](/notes/3/open)',
    () => '![' + w() + '](/attachments/1/pic.png)', () => '![alt](https://example.com/i.png "Caption")',
    () => '<@' + many(1, 40) + '>', () => '@legacy_handle', () => '[[' + pick(['Rota', 'Cash-up plan', 'Unwritten note', 'Q3 plan']) + ']]',
    () => 'https://example.com/path_with_underscores', () => 'www.example.org', () => '<https://example.com/auto>',
    () => '\\*not em\\*', () => '\\_x\\_', () => '1\\. not a list', () => '\\# not a heading', () => '&amp; &copy; &#169;',
    () => '**bold _and em_ inside**', () => '_em **and bold** inside_', () => '**[link in bold](https://e.com)**',
    () => 'snake_case_word', () => 'a * b * c', () => '[not a link]', () => 'x < y and y > z',
    () => (raw ? pick(['<b>raw inline</b>', 'line<br>break', '<span style="color:red">red</span>', '<!-- note -->', 'x<y and y>z']) : w()),
  ])();
}

function para(): string {
  const parts = Array.from({ length: many(1, 5) }, inlineBit);
  let s = parts.join(' ');
  if (chance(0.15)) s += pick(['  \n', '\\\n', '\n']) + words();
  return s;
}

function listBlock(depth = 0): string {
  const ordered = chance(0.4);
  const marker = ordered ? pick(['1.', '1)', '3.']) : pick(['-', '*', '+']);
  const task = !ordered && chance(0.35);
  const loose = chance(0.25);
  const ind = '  '.repeat(depth) + (depth && ordered ? ' ' : '');
  const n = many(1, 4);
  const items: string[] = [];
  for (let i = 0; i < n; i++) {
    const m = ordered ? (parseInt(marker, 10) + i) + marker.slice(-1) : marker;
    const box = task ? pick(['[ ] ', '[x] ', '[X] ']) : '';
    let item = ind + m + ' ' + box + para().replace(/\n/g, '\n' + ind + '   ');
    const width = ind + ' '.repeat(m.length + 1);
    if (depth < 2 && chance(0.25)) item += '\n' + listBlock(depth + 1).split('\n').map((l) => (l ? width.slice(ind.length) + l : l)).join('\n');
    if (chance(0.08)) item += '\n\n' + width + para().split('\n')[0];
    items.push(item);
  }
  return items.join(loose ? '\n\n' : '\n');
}

function block(): string {
  return pick<() => string>([
    para, para, para, para,
    () => '#'.repeat(many(1, 6)) + ' ' + words(1, 4) + (chance(0.1) ? ' ##' : ''),
    () => words(1, 4) + '\n' + pick(['===', '---']),
    listBlock, listBlock, listBlock,
    () => para().split('\n').map((l) => '> ' + l).join('\n') + (chance(0.3) ? '\n>\n> - quoted item\n> - another' : ''),
    () => { const f = pick(['```', '~~~', '````']); return f + pick(['', 'js', 'php', 'sql', 'text']) + '\nconst a = 1;\n\nif (a) {\n  return `x`;\n}\n' + f; },
    () => '    indented code\n    more',
    () => pick(['---', '***', '___', '- - -']),
    () => '| ' + words(1, 1) + ' | ' + words(1, 1) + ' |\n|' + pick([' --- ', ' :-- ', ' :-: ', ' --: ']) + '|' + pick([' --- ', ' --: ']) + '|\n'
      + Array.from({ length: many(1, 3) }, () => '| ' + inlineBit() + ' | ' + pick(['a \\| b', words(1, 2), '<@3>', '`c`']) + ' |').join('\n'),
    () => (!raw ? para() : pick(['<div>raw block</div>', '<details>\n<summary>More</summary>\n\nhidden words\n</details>', '<!-- a comment -->', '<p align="center">centred</p>', '<table><tr><td>x</td></tr></table>'])),
  ])();
}

export function synthetic(n: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    raw = chance(0.1);
    const blocks = Array.from({ length: many(1, 8) }, block);
    out.push(blocks.join(chance(0.1) ? '\n\n\n' : '\n\n'));
  }
  return out;
}

/** Stress probe, not production-shaped: every ordered pair of two marks over the same range (30 docs). */
export function ties(): string[] {
  const w: Record<string, (x: string) => string> = {
    strong: (x) => '**' + x + '**', em: (x) => '_' + x + '_', del: (x) => '~~' + x + '~~',
    mark: (x) => '==' + x + '==', u: (x) => '++' + x + '++', link: (x) => '[' + x + '](https://e.com)',
  };
  return Object.keys(w).flatMap((a) => Object.keys(w).filter((b) => b !== a).map((b) => 'a ' + w[a](w[b]('x')) + ' b'));
}
