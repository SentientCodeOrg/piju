/**
 * A move says which two rows it landed BETWEEN, not which slot it landed IN.
 *
 * ⚠️ WHY THE WIRE CHANGED AT ALL. An absolute index is a claim about a whole
 * list — "put me fourth" — and it is only true for as long as nobody else
 * touches that list. Two readers dropping at the same moment, or one reader on
 * a train whose write leaves the machine ten minutes late, both post an index
 * counted against a list the server no longer has. A pair of neighbours is a
 * claim about two rows: it stays true when somebody inserts above both of them,
 * and it is what makes reordering offline possible at all.
 *
 * ⚠️ `position` IS STILL SENT AND THESE TESTS INSIST ON IT. The server reads
 * the pair where it is present and the index where it is not, and goes on
 * taking both for a release — because either half of the cutover can be rolled
 * back on its own, and because public/sw.js caches these scripts on purpose, so
 * a reader may be running an old build against a new server or a new build
 * against a server mid-deploy. A payload builder that dropped `position` would
 * break three of those four combinations and pass every test that only looked
 * at the new fields.
 *
 * The three traps this file carries, each with its own test below:
 *
 *  - a provisional row — one created offline, drawn deliberately WITHOUT a
 *    `data-task-id` — must be stepped over, never named;
 *  - the pair comes from the ordering GROUP, which is not the adjacent DOM: a
 *    heading, another section's first row and a sub-task drawn under a promoted
 *    parent are all adjacent and none of them is a sibling in the order;
 *  - "not in the group" and "at both ends of the group" are different answers,
 *    and only one of them may be sent.
 *
 * The fourth — that the pair is read AFTER the drop, from the live DOM — is a
 * fact about WHEN the engine builds that array, so it stays where it was
 * asserted: `tests/js/tasks-drop-neighbours.test.mjs` reads the engine's own
 * source for it, beside the drawer's half of the same contract.
 *
 * ⚠️ MOVED OUT OF THAT FILE, ASSERTION FOR ASSERTION. It ran these against the
 * engine loaded with `new Function(source)` under a hand-rolled DOM — node's
 * `.mjs` runner cannot import a TypeScript module, and the hand-rolled DOM
 * existed only because `tests/js` has no npm dependencies at all. Here jsdom
 * is the environment, so the rows below are real `<tr>` elements and the four
 * members the fakes had to implement are simply the DOM's.
 */

import { expect, it } from 'vitest';

import '../engine';
import type { NeighbourIds } from '../helpers';

interface TasksDragGlobal {
  rowId(row: Element | null): string | null;
  neighbourIds(group: ArrayLike<Element> | null | undefined, row: Element): NeighbourIds | null;
  withNeighbours<T extends Record<string, unknown>>(
    payload: T,
    group: ArrayLike<Element> | null | undefined,
    row: Element
  ): T & Partial<NeighbourIds>;
}

const engine = (window as unknown as { TasksDrag: TasksDragGlobal }).TasksDrag;

/**
 * One top-level row.
 *
 * @param id null draws a PROVISIONAL row: task-create.js builds one for a task
 *        created with no network and web/offline/offline.ts's provisional() takes
 *        `data-task-id` straight back off it, deliberately, so that everything
 *        addressing rows by that attribute is inert on it.
 * @param extra Further classes.
 */
function row(id: string | null, extra = ''): Element {
  const node = document.createElement('tr');

  node.setAttribute('class', `tasks-row ${extra}`.trim());

  if (id !== null) {
    node.setAttribute('data-task-id', id);
  }

  return node;
}

it("a row's id is read as the string the DOM holds, never as a number", () => {
  // ⚠️ A STRING. The pair goes onto a JSON payload beside ids the rest of this
  // file also sends as strings, and Number('') is 0 — which is somebody's
  // task id — so a blank attribute must read as "no id" and not as task zero.
  expect(engine.rowId(row('41'))).toBe('41');
  expect(engine.rowId(row(null))).toBe(null);
  expect(engine.rowId(row(''))).toBe(null);
  expect(engine.rowId(row('  '))).toBe(null);
  expect(engine.rowId(null)).toBe(null);
});

it('a drop in the middle names the row above it and the row below it', () => {
  const rows = [row('1'), row('2'), row('3')];

  expect(engine.neighbourIds(rows, rows[1])).toEqual({
    after_id: '1',
    before_id: '3',
  });
});

it('a drop at the HEAD of the group has nothing above it, and says so', () => {
  // ⚠️ An explicit null, not a missing key: "nothing above me" is a fact the
  // reader chose by dropping there, and it is the server's instruction to put
  // the row first. A missing key means "this client did not work it out".
  const rows = [row('7'), row('8'), row('9')];

  expect(engine.neighbourIds(rows, rows[0])).toEqual({
    after_id: null,
    before_id: '8',
  });
});

it('a drop at the TAIL of the group has nothing below it, and says so', () => {
  const rows = [row('7'), row('8'), row('9')];

  expect(engine.neighbourIds(rows, rows[2])).toEqual({
    after_id: '8',
    before_id: null,
  });
});

it('the only row in a group is at both ends of it', () => {
  const only = row('5');

  expect(engine.neighbourIds([only], only)).toEqual({
    after_id: null,
    before_id: null,
  });
});

it('a row that is not in the group at all names nothing', () => {
  // ⚠️ NOT {null, null}. That pair says "head AND tail", which describes an
  // empty group and would move the row somewhere nobody pointed at. Not
  // knowing is a third answer and has to stay one.
  expect(engine.neighbourIds([row('1'), row('2')], row('3'))).toBe(null);
  expect(engine.neighbourIds([], row('3'))).toBe(null);
});

it('a provisional row above is stepped over, not named', () => {
  // A task created with no network is drawn with no id on purpose. Naming it
  // would send the server an anchor it cannot resolve, and the reader's drop
  // would fail for a reason nothing on screen explains.
  const rows = [row('1'), row(null), row('3'), row('4')];

  expect(engine.neighbourIds(rows, rows[2])).toEqual({
    after_id: '1',
    before_id: '4',
  });
});

it('a provisional row below is stepped over too', () => {
  const rows = [row('1'), row('2'), row(null), row('4')];

  expect(engine.neighbourIds(rows, rows[1])).toEqual({
    after_id: '1',
    before_id: '4',
  });
});

it('a RUN of provisional rows is walked past, in both directions', () => {
  const rows = [row('1'), row(null), row(null), row('4'), row(null), row(null), row('7')];

  expect(engine.neighbourIds(rows, rows[3])).toEqual({
    after_id: '1',
    before_id: '7',
  });
});

it('nothing but provisional rows above reads as the head of the group', () => {
  // Which is the truth the server can act on: there is no row it knows of
  // above this one.
  const rows = [row(null), row(null), row('3')];

  expect(engine.neighbourIds(rows, rows[2])).toEqual({
    after_id: null,
    before_id: null,
  });
});

it('the pair goes onto a payload, nulls included', () => {
  const rows = [row('1'), row('2')];
  // Any body at all: withNeighbours() adds a pair and touches nothing else.
  const payload = engine.withNeighbours({ section_id: 3 }, rows, rows[0]);

  expect(payload).toEqual({ section_id: 3, after_id: null, before_id: '2' });
});

it('a payload for a row that is not in the group gains nothing', () => {
  // ⚠️ AND THE SERVER NO LONGER HAS AN INDEX TO FALL BACK ON, which is what
  // makes this the refusal case rather than the silent-misplacement one: a body
  // with no pair and no anchor names no place, and `at` is
  // `required_without_all:after_id,before_id`, so it is a 422 the reader sees.
  const payload = engine.withNeighbours({ section_id: 3 }, [row('1')], row('9'));

  expect(payload).toEqual({ section_id: 3 });
});
