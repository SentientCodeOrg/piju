/**
 * The one place the board/`/mine` fork is decided — `minePlacement.ts`.
 *
 * ⚠️ TWO THINGS ARE PINNED HERE AND THEY FAIL DIFFERENTLY. The recogniser
 * (`mineSurfaceOf`) must agree with `App\Support\SpacePath::isBoardPath()`
 * exactly, because a path it wrongly calls a board turns every `/mine` write
 * into a 422 and a path it wrongly calls `/mine` turns every board write into
 * a personal row nobody else can see. The weld (`minePlaceWrite`) must answer
 * the path and `space_id` TOGETHER, because a `/items/{id}/move` posted without
 * a `space_id` is answered 200 while reordering the task's HOME board
 * (`board-dnd.js:76-85`) — the silent failure this module exists to make
 * impossible.
 */

import { describe, expect, it } from 'vitest';

import { MINE_PLACEMENT, minePlacement, minePlaceWrite, mineSurfaceOf } from '../minePlacement';

describe('mineSurfaceOf — SpacePath::isBoardPath() ported', () => {
  it.each([
    ['/spaces/13'],
    ['/spaces/13-marketing-site'],
    ['/spaces/13-marketing-site/'],
    ['/spaces/13-marketing-site?view=list'],
    ['/spaces/13?view=board&sort=due'],
    ['/spaces/13-a%20b'],
  ])('%s is a board', (path) => {
    expect(mineSurfaceOf(path)).toBe('board');
  });

  it.each([
    // The page this screen has always served.
    ['/mine'],
    ['/mine?view=board'],
    // `SpacePath::isBoardPath()`'s own three counter-examples, kept verbatim:
    // the board LIST, a path whose first segment is not an id, and a board's
    // own settings page — which is a DIFFERENT screen and must never be swept
    // in by a careless prefix.
    ['/spaces'],
    ['/spaces/new'],
    ['/spaces/13-marketing-site/settings'],
    ['/spaces/13/files'],
    // Nothing else on the product, and no path at all.
    ['/plan'],
    ['/'],
    [''],
  ])('%s is not', (path) => {
    expect(mineSurfaceOf(path)).toBe('mine');
  });

  it('answers mine for an absent url rather than throwing — a fixture, or a response older than the key', () => {
    expect(mineSurfaceOf(undefined)).toBe('mine');
    expect(mineSurfaceOf(null)).toBe('mine');
  });
});

describe('minePlacement — normalising the board id', () => {
  it.each([
    [7, 7],
    ['7', 7],
    [0, null],
    ['', null],
    [null, null],
    [undefined, null],
    ['not a number', null],
    [-3, null],
  ] as const)('%s becomes %s', (given, expected) => {
    expect(minePlacement('board', given).spaceId).toBe(expected);
  });

  it('MINE_PLACEMENT is /mine naming no board', () => {
    expect(MINE_PLACEMENT).toEqual({ surface: 'mine', spaceId: null });
  });
});

describe('minePlaceWrite — the path and space_id as ONE answer', () => {
  it('on /mine a top-level placement is the person-scoped endpoint and names no board', () => {
    expect(minePlaceWrite(minePlacement('mine', 7), 42)).toEqual({
      path: '/mine/items/42/place',
      keys: {},
    });
  });

  it('on /mine a children: sibling reorder is still the board endpoint, and DOES name the board', () => {
    // `useMineRowMove.ts`'s own rule: a sub-task's order among its siblings is
    // a fact about the parent's board, never about the reader's list.
    expect(minePlaceWrite(minePlacement('mine', 7), 42, true)).toEqual({
      path: '/items/42/move',
      keys: { space_id: 7 },
    });
  });

  it('on a board EVERY placement is the board endpoint and carries space_id', () => {
    expect(minePlaceWrite(minePlacement('board', 13), 42)).toEqual({
      path: '/items/42/move',
      keys: { space_id: 13 },
    });
    expect(minePlaceWrite(minePlacement('board', 13), 42, true)).toEqual({
      path: '/items/42/move',
      keys: { space_id: 13 },
    });
  });

  it('never sends space_id to the personal endpoint, whatever board the page names', () => {
    // `MineItemController::place()` has no `space_id` in its request rules at
    // all; a personal place follows the person, not a board.
    expect(minePlaceWrite(minePlacement('mine', 99), 1).keys).toEqual({});
  });

  it('omits space_id rather than sending 0 when the page names no usable board', () => {
    // `movePayload()`'s own `Number(spaceId) > 0` guard, kept: the server reads
    // an absent key as "the task's home space", which is at least a decision it
    // can make; `space_id: 0` is a board that does not exist.
    expect(minePlaceWrite(minePlacement('board', 0), 1)).toEqual({ path: '/items/1/move', keys: {} });
  });

  it('accepts a string id, as the DOM hands them over', () => {
    expect(minePlaceWrite(minePlacement('board', 13), '42')).toEqual({
      path: '/items/42/move',
      keys: { space_id: 13 },
    });
  });
});
