import { describe, expect, it } from 'vitest';
import { historyFeed, type HistoryComment, type HistoryRow } from '../historyFeed';

type Comment = HistoryComment & { id: number };
type Row = HistoryRow;

describe('historyFeed — the pure order, folds and cut', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 8, 3, 10, minute)).toISOString();
  const said = (id: number, minute: number, over: Partial<Comment> = {}): Comment => ({ id, created_at: at(minute), ...over });
  const did = (text: string, minute: number | null, over: Partial<Row> = {}): Row => ({
    text, actor: 'Priya Patel', stamp: minute === null ? null : at(minute), type: 'updated', ...over,
  });
  /** The server sends newest first. */
  const wire = (...rows: Row[]) => [...rows].reverse();
  const feed = (over: Partial<Parameters<typeof historyFeed<Comment, Row>>[0]> = {}) =>
    historyFeed<Comment, Row>({ comments: [], timeline: [], filter: 'all', newestFirst: false, showAll: false, ...over });
  const shape = (entries: ReturnType<typeof historyFeed<Comment, Row>>['entries']) =>
    entries.map((entry) =>
      entry.kind === 'comment' ? `c${entry.comment.id}` : entry.kind === 'change' ? entry.change.row.text : `run(${entry.changes.length})`
    );

  it('merges comments and rows by time, oldest first', () => {
    const { entries } = feed({
      comments: [said(1, 5), said(2, 30)],
      timeline: wire(did('a', 1), did('b', 10), did('c', 40)),
    });

    expect(shape(entries)).toEqual(['a', 'c1', 'b', 'c2', 'c']);
  });

  it('flips the whole feed, folded runs included', () => {
    const { entries } = feed({
      comments: [said(1, 5)],
      timeline: wire(did('a', 1), did('b', 10)),
      newestFirst: true,
    });

    expect(shape(entries)).toEqual(['b', 'c1', 'a']);
  });

  it('drops `commented` rows — the comment card is already in the feed', () => {
    const { entries } = feed({
      comments: [said(1, 5)],
      timeline: wire(did('a', 1), did('said something', 5, { type: 'commented' })),
    });

    expect(shape(entries)).toEqual(['a', 'c1']);
  });

  it('keeps rows that share a stamp in the order they happened', () => {
    const { entries } = feed({ timeline: wire(did('first', 3), did('second', 3), did('third', 3)) });

    expect(shape(entries)).toEqual(['first', 'second', 'third']);
  });

  it('sorts a missing or unparsable stamp as the oldest', () => {
    const { entries } = feed({
      comments: [said(1, 5)],
      timeline: wire(did('lost', null), did('garbled', 9, { stamp: 'not a date' }), did('b', 10)),
    });

    expect(shape(entries)).toEqual(['lost', 'garbled', 'c1', 'b']);
  });

  it('hoists pinned comments in both orders and does not repeat them in place', () => {
    const comments = [said(1, 5), said(2, 6, { pinned: true }), said(3, 7)];

    expect(feed({ comments }).pinned.map((one) => one.id)).toEqual([2]);
    expect(shape(feed({ comments }).entries)).toEqual(['c1', 'c3']);
    expect(feed({ comments, newestFirst: true }).pinned.map((one) => one.id)).toEqual([2]);
    expect(shape(feed({ comments, newestFirst: true }).entries)).toEqual(['c3', 'c1']);
  });

  it('draws only the comments under the Comments filter', () => {
    const { entries } = feed({ comments: [said(1, 5)], timeline: wire(did('a', 1)), filter: 'comments' });

    expect(shape(entries)).toEqual(['c1']);
  });

  it('folds a run of three or more to its latest change, and leaves one or two inline', () => {
    const { entries } = feed({
      comments: [said(1, 20), said(2, 40)],
      timeline: wire(did('a', 1), did('b', 2), did('c', 3), did('d', 25), did('e', 26)),
    });

    expect(shape(entries)).toEqual(['run(3)', 'c1', 'd', 'e', 'c2']);

    const [run] = entries;

    expect(run.kind === 'run' && run.shown.map((change) => change.row.text)).toEqual(['c']);
  });

  it('leaves the run nearest the newest end three changes, even with a comment after it', () => {
    const three = feed({ comments: [said(1, 50)], timeline: wire(did('a', 1), did('b', 2), did('c', 3)) });

    expect(shape(three.entries)).toEqual(['a', 'b', 'c', 'c1']);

    const { entries } = feed({
      comments: [said(1, 50)],
      timeline: wire(did('a', 1), did('b', 2), did('c', 3), did('d', 11), did('e', 12), did('f', 13)),
    });

    expect(shape(entries)).toEqual(['run(6)', 'c1']);

    const [run] = entries;

    expect(run.kind === 'run' && run.shown.map((change) => change.row.text)).toEqual(['d', 'e', 'f']);
  });

  it('does not bury the comments under a long newest run', () => {
    const comments = Array.from({ length: 8 }, (_, i) => said(i + 1, i * 2));
    const edits = Array.from({ length: 30 }, (_, i) => did(`edit ${i}`, 100 + i));
    const { entries, hidden } = feed({ comments, timeline: wire(...edits) });

    expect(hidden).toBe(0);
    expect(shape(entries)).toEqual([...comments.map((one) => `c${one.id}`), 'run(30)']);
  });

  it('keeps a run and its changes under the same ids when the window slides', () => {
    const comments = [said(1, 20), said(2, 40)];
    const rows = [did('a', 1), did('b', 2), did('c', 3), did('d', 31), did('e', 32), did('f', 33), did('g', 50), did('h', 51)];
    const second = (timeline: Row[]) => {
      const run = feed({ comments, timeline: wire(...timeline), showAll: true }).entries.filter((entry) => entry.kind === 'run').pop()!;

      return run.kind === 'run' ? [run.id, ...run.changes.map((change) => change.id)] : [];
    };

    // The window lost `a` and gained `i`: the run that did not move kept its id, and its rows theirs.
    const before = second(rows);

    expect(before).toHaveLength(4);
    expect(second([...rows.slice(1), did('i', 52)])).toEqual(before);
  });

  it('places the cap notice on the older side of the oldest kept change', () => {
    const base = { comments: [said(1, 1), said(2, 20)], timeline: wire(did('a', 10), did('b', 30)), capped: true };

    expect(feed(base).capAt).toBe(1);
    expect(shape(feed(base).entries)[feed(base).capAt]).toBe('a');
    // Reading newest first the older side is after it.
    const flipped = feed({ ...base, newestFirst: true });

    expect(shape(flipped.entries)[flipped.capAt]).toBe('a');
    expect(shape(flipped.entries)).toEqual(['b', 'c2', 'a', 'c1']);
    expect(feed({ ...base, capped: false }).capAt).toBe(-1);
    expect(feed({ ...base, filter: 'comments' }).capAt).toBe(-1);
  });

  it('draws no cap notice when the oldest change, or what lies just older than it, is behind "Show N more"', () => {
    // Twelve comments (minutes 10 to 21) and one change: thirteen entries, three cut.
    const comments = Array.from({ length: 12 }, (_, i) => said(i + 1, i + 10));
    const capped = (timeline: Row[], showAll = false) => feed({ comments, timeline: wire(...timeline), capped: true, showAll });

    expect(capped([did('oldest', 1)]).hidden).toBe(3);
    expect(capped([did('oldest', 1)]).capAt).toBe(-1);
    // Among the visible ones, with a visible comment just older than it.
    expect(capped([did('middle', 17)]).capAt).toBe(5);
    // Everything shown: the notice sits at the very top.
    expect(capped([did('oldest', 1)], true).capAt).toBe(0);
  });

  it('numbers runs from the oldest, whichever way the feed reads', () => {
    const timeline = wire(did('a', 1), did('b', 2), did('c', 3), did('d', 31), did('e', 32), did('f', 33), did('g', 61), did('h', 62), did('i', 63));
    const comments = [said(1, 20), said(2, 50)];
    const runs = (newestFirst: boolean) =>
      feed({ comments, timeline, newestFirst }).entries.flatMap((entry) => (entry.kind === 'run' ? [entry.run] : []));

    expect(runs(false)).toEqual([0, 1]);
    expect(runs(true)).toEqual([1, 0]);
  });

  it('keeps the newest ten entries and counts a folded run as one', () => {
    const comments = Array.from({ length: 12 }, (_, i) => said(i + 1, i * 2));
    const all = feed({ comments });

    expect(all.hidden).toBe(2);
    expect(shape(all.entries)).toEqual(comments.slice(2).map((one) => `c${one.id}`));
    expect(shape(feed({ comments, newestFirst: true }).entries)).toEqual(comments.slice(2).reverse().map((one) => `c${one.id}`));
    expect(feed({ comments, showAll: true }).hidden).toBe(0);
    expect(feed({ comments, showAll: true }).entries).toHaveLength(12);

    // A run of three that is not the newest, eleven comments and one change: thirteen units.
    const folded = feed({
      comments: comments.slice(0, 11).map((one) => ({ ...one, created_at: at(10 + one.id) })),
      timeline: wire(did('a', 1), did('b', 2), did('c', 3), did('newest', 59)),
    });

    expect(folded.hidden).toBe(3);
    expect(shape(folded.entries)[0]).toBe('c3');
  });

  it('names a change by the event id when the server sent one, and by content otherwise', () => {
    const { entries } = feed({ timeline: wire(did('a', 1, { id: 41 }), did('b', 2, { id: 42 }), did('same', 3), did('same', 3)) });
    const ids = entries.flatMap((entry) => (entry.kind === 'change' ? [entry.change.id] : entry.kind === 'run' ? entry.changes.map((c) => c.id) : []));

    expect(ids.slice(0, 2)).toEqual(['41', '42']);
    expect(ids[2]).toMatch(/\|same#0$/);
    expect(ids[3]).toMatch(/\|same#1$/);
  });

  it('keeps every change id of a run when older rows join it', () => {
    const rows = [5, 4, 3, 2, 1].map((n) => did(`r${n}`, n, { id: n }));
    const before = feed({ timeline: rows, showAll: true }).entries.find((entry) => entry.kind === 'run');
    const after = feed({ timeline: [...rows, did('r0', 0, { id: 0 })], showAll: true }).entries.find((entry) => entry.kind === 'run');

    expect(before?.kind === 'run' && after?.kind === 'run' && before.id !== after.id).toBe(true);
    expect(after?.kind === 'run' && before?.kind === 'run' && before.changes.every((c) => after.changes.some((a) => a.id === c.id))).toBe(true);
  });
});

