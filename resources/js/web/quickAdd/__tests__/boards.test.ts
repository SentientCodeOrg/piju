/**
 * How the add-task box's space panel is ordered and bucketed.
 *
 * "My tasks" is one row above every workspace. Company boards sit under
 * workspace headings, with the workspace the reader is looking at drawn
 * first among those.
 *
 * ⚠️ THIS FILE WAS `tests/js/tasks-quick-add-boards.test.mjs`, THEN
 * `web/quickAdd/box.ts`'s, AND IS NOW `ui/app/quickAdd/quickAddCalc.ts`'s.
 * The three functions moved renderer and did not change a line — `quickAddCalc`
 * is the pure half of `box.ts`, copied — so every question below is asked of
 * the file that answers it now. `quickAddCalc.test.ts` asks a handful of these
 * too; what is kept here is what it does NOT ask, plus the shapes this suite
 * was written around (a nameless group, two workspaces of one name, a filter
 * that must not hand back the fetched list itself).
 *
 * ⚠️ AND THE LAST BLOCK IS ABOUT THE SEAM, NOT THE ARITHMETIC. `box.ts`
 * published thirty members onto `window.TasksQuickAdd` from above its own DOM
 * guard; `quickAddStore.ts` publishes TWO, and the publisher is
 * `QuickAddHost.tsx`'s module scope rather than a module every page loads. That
 * is a narrowing, so the block asks what the narrowing left standing.
 */

import { beforeAll, describe, expect, it } from 'vitest';

import { RANKS, destinationName, filterBoards, groupBoards } from '@piju/ui/components/app/quickAdd/quickAddCalc';

/** One My tasks above two workspaces. */
const BOARDS = [
  { id: 'personal', name: 'My tasks', workspace: '', tenantId: null },
  { id: 10, name: 'Marketing', workspace: 'Alpha Org', tenantId: 1 },
  { id: 11, name: 'Marketing', workspace: 'Beta Org', tenantId: 2 },
];

describe('the space panel', () => {
  it('puts My tasks above every workspace group', () => {
    const groups = groupBoards(BOARDS, null);

    expect(groups.map((group) => group.name)).toEqual(['', 'Alpha Org', 'Beta Org']);
    expect(groups.map((group) => group.boards.map((board) => board.name))).toEqual([
      ['My tasks'],
      ['Marketing'],
      ['Marketing'],
    ]);
  });

  it('draws the workspace being looked at first among company groups', () => {
    const groups = groupBoards(BOARDS, 2);

    // Personal stays on top; preferred only rearranges the company headings.
    expect(groups.map((group) => group.name)).toEqual(['', 'Beta Org', 'Alpha Org']);
    // ⚠️ A MOVE, NOT A SORT: everything else keeps the order it arrived in, so
    // the list a reader learned does not reshuffle around the group that moved.
    expect(
      groupBoards(
        BOARDS.concat([{ id: 12, name: 'Ops', workspace: 'Gamma Org', tenantId: 3 }]),
        3,
      ).map((group) => group.name),
    ).toEqual(['', 'Gamma Org', 'Alpha Org', 'Beta Org']);
  });

  it('changes nothing for a workspace that is not in the list', () => {
    expect(groupBoards(BOARDS, 999).map((group) => group.name)).toEqual(['', 'Alpha Org', 'Beta Org']);
  });

  /**
   * ⚠️ THE COMMONEST ACCOUNT IS IN ONE WORKSPACE, and the server names none
   * for it. One nameless group means the panel draws no heading at all — the
   * flat list it has always been.
   */
  it('gives a reader in one workspace one nameless group', () => {
    const groups = groupBoards(
      [
        { id: 'personal', name: 'My tasks', workspace: '', tenantId: null },
        { id: 10, name: 'Marketing', workspace: '', tenantId: null },
      ],
      null,
    );

    expect(groups).toHaveLength(1);
    expect(groups[0].name).toBe('');
    expect(groups[0].boards).toHaveLength(2);
  });

  /**
   * ⚠️ KEYED BY THE ID, NOT THE NAME. Nothing stops two workspaces sharing a
   * name, and bucketing by the string merges them under one heading — the
   * merger the spaces page's team headings are keyed by id to avoid.
   */
  it('keeps two workspaces of the same name as two groups', () => {
    const groups = groupBoards(
      [
        { id: 10, name: 'Marketing', workspace: 'Acme', tenantId: 1 },
        { id: 11, name: 'Sales', workspace: 'Acme', tenantId: 2 },
      ],
      null,
    );

    expect(groups).toHaveLength(2);
    expect(groups.map((group) => group.key)).toEqual(['1', '2']);
  });

  it('answers no boards at all with no groups', () => {
    expect(groupBoards([], 1)).toEqual([]);
    expect(groupBoards(null, null)).toEqual([]);
  });
});

/**
 * And how a typed term narrows the same list.
 *
 * The panel grew a field of its own once the list grew headings: a reader in
 * several workspaces has every board in it, and scrolling forty rows to file
 * one sentence is what the `/` sigil has always saved anybody who knew it was
 * there. filterBoards() is the half of that with no DOM.
 *
 * ⚠️ AND THE BOX IS WHERE IT IS CALLED NOW, NOT THE STORE — `quickAddStore.ts`
 * hands `QuickAddBox` every board it may write to and the box holds the term,
 * so this function has exactly one caller and it is a React one.
 */
describe('the panel filter', () => {
  it('keeps the boards whose name holds the term', () => {
    expect(filterBoards(BOARDS, 'market').map((board) => board.id)).toEqual([10, 11]);
  });

  /**
   * ⚠️ THE WORKSPACE MATCHES TOO, which is the question the headings invite:
   * typing one narrows the panel to its boards. My tasks has no workspace, so
   * a company name leaves it out.
   */
  it('matches the workspace as well as the board', () => {
    expect(filterBoards(BOARDS, 'Beta').map((board) => board.id)).toEqual([11]);
  });

  it('case-folds and trims, and answers nothing with all of them', () => {
    expect(filterBoards(BOARDS, '  MARKETING ').map((board) => board.id)).toEqual([10, 11]);
    expect(filterBoards(BOARDS, '')).toHaveLength(BOARDS.length);
    expect(filterBoards(BOARDS, null)).toHaveLength(BOARDS.length);
  });

  it('leaves nothing for a term nothing answers', () => {
    expect(filterBoards(BOARDS, 'zzz')).toEqual([]);
    expect(filterBoards(null, 'zzz')).toEqual([]);
  });

  /**
   * ⚠️ A COPY, NOT THE LIST ITSELF. The board panel's rows are built from the
   * answer and `QuickAddBox` re-filters on every keystroke of the panel's own
   * term; handing back the array the store holds would put the panel one
   * mistake away from editing the fetched list under `quickAddBoardGroups()`.
   */
  it('answers an empty term with a copy rather than the list', () => {
    const all = filterBoards(BOARDS, '');

    expect(all).not.toBe(BOARDS);
    expect(all).toEqual(BOARDS);
  });
});

describe('the destination pill', () => {
  it('says the board name, and the workspace when present', () => {
    expect(destinationName(null)).toBeNull();
    expect(destinationName({ name: 'My tasks', workspace: '' })).toBe('My tasks');
    expect(destinationName({ name: 'My tasks', workspace: 'Alpha Org' })).toBe('My tasks · Alpha Org');
    expect(destinationName({ name: 'Marketing', workspace: 'Beta Org' })).toBe('Marketing · Beta Org');
  });
});

/**
 * What importing the host leaves behind — the seam, after the narrowing.
 *
 * ⚠️ THE PUBLISHER IS AN IMPORT, WHICH IS THE WHOLE OF "QUICK ADD IS REACT
 * NOW". `box.ts` was on every document that included the Blade partial and
 * published from above its own `#tasks-quick-add` guard; `publishQuickAdd()`
 * runs at `QuickAddHost.tsx`'s module scope instead, so the seam exists from
 * the moment anything imports that host — before any effect, before the box is
 * rendered, and on a page that will never open one. `web/shortcuts.ts:359`
 * reads the global for the `q` key and `web/menu/row.ts:2094` reads `RANKS` at
 * render time, and neither waits for a mount.
 */
describe('what importing the host leaves behind', () => {
  interface Seam {
    open?(text?: string): void;
    RANKS?: unknown;
  }

  function published(): Seam | undefined {
    return (window as unknown as { TasksQuickAdd?: Seam }).TasksQuickAdd;
  }

  /**
   * What the window held before the host was imported, and whether the document
   * had a box in it at that moment — read ONCE, because the publish is a module
   * side effect and a second `import()` of a module already in the registry is
   * not a second publish. Reading it here rather than inside the first `it` is
   * what keeps these three independent of the order they run in.
   */
  let before: Seam | undefined;
  let hadBox = true;

  beforeAll(async () => {
    before = published();
    hadBox = document.querySelector('[data-testid="piju-quick-add-backdrop"]') !== null;

    await import('../../chrome/QuickAddHost');
  });

  it('publishes the seam on a document with no box in it, from the import alone', () => {
    // Nothing has been rendered and nothing has mounted; jsdom's document held
    // no quick-add box at all, which is every page in this product that never
    // opens one — and the point of publishing at module scope.
    expect(hadBox).toBe(false);
    expect(before).toBeUndefined();

    expect(published()).toBeTruthy();
  });

  /**
   * ⚠️ TWO MEMBERS, NOT THIRTY, AND THE NARROWING IS THE ASSERTION.
   * `box.ts` hung its whole pure half on this global — `groupBoards`,
   * `filterBoards`, `destinationName`, `payloadFor`, `EVENING`, `PERSONAL` and
   * the rest — and not one of them had a reader outside that module's own
   * suites. `open` (`web/seams.ts:1507`, `web/shortcuts.ts:359`) and `RANKS`
   * (`web/menu/row.ts:2094`) are the two with a live consumer, so they are the
   * two that ship. A member growing back here is dead weight on every page.
   *
   * ⚠️ `RANKS` BY IDENTITY, NOT BY SHAPE — the array the right-click priority
   * submenu draws is `quickAddCalc.ts`'s own, so the two lists rank the same
   * task and a reader meets both. (`quickAddStore.test.ts:332` asks the same
   * of `publishQuickAdd()` called directly; this asks it of the seam a page
   * gets from importing the host.)
   */
  it('publishes those two and nothing else', () => {
    const seam = published();

    expect(Object.keys(seam as object).sort()).toEqual(['RANKS', 'open']);
    expect(typeof seam?.open).toBe('function');
    expect(seam?.RANKS).toBe(RANKS);
  });

  /**
   * ⚠️ AND THE DOOR IS ALWAYS ON IT NOW, WHICH IS THE OPPOSITE OF WHAT THIS
   * FILE USED TO SAY. `box.ts`'s `wire()` returned at its first guard on a
   * document with no box and never assigned `open` at all, so a document could
   * carry this global and still lack the door — the second reason
   * `web/seams.ts:838`'s `open` is optional and every caller optional-chains
   * it. `publishQuickAdd()` assigns both members unconditionally, so the only
   * reason left is deploy skew: a cached bundle from before the host existed.
   * What answers "not yet" is the CALL — `openQuickAdd()` returns without
   * opening anything until a host has handed the words over
   * (`quickAddStore.test.ts:314`) — not the member's absence.
   */
  it('leaves the door on the seam whether or not a box is up', () => {
    expect(published()?.open).toBeTypeOf('function');
    expect(() => published()?.open?.()).not.toThrow();
    expect(document.querySelector('[data-testid="piju-quick-add-backdrop"]')).toBeNull();
  });
});
