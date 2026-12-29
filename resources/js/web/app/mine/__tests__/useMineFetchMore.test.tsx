/**
 * `useMineFetchMore` — `/mine`'s fetch-more, which `MineWire`'s own container
 * contract has specified since stage 0c and nothing implemented until stage
 * 5b.
 *
 * Two suites, and the split is the point. The first exercises
 * `foldFetchedPage()` as a PURE FUNCTION over the five `APPENDED_KEYS` and the
 * three merge families beside them — `MERGED_KEYS` (dictionaries),
 * `UNIONED_KEYS` (a list of scalars) and `UNIONED_BY_ID_KEYS` (a list of
 * records) — because every one of them has its own rule and a single wrong one
 * is a row drawn twice, a lane silently dropped, or a `TypeError` in a
 * browser: `spaces` and `repeats` were folded as dictionaries until
 * `t.spaces.map is not a function` proved they are lists. The second drives the
 * hook through a probe component and asserts the REQUEST — url, `only`, `data`
 * — and the three guards, because "a visit happened" is not what any of them is
 * about.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { visit } = vi.hoisted(() => ({ visit: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { visit } }));

import { foldFetchedPage, useMineFetchMore, type MineFetchMorePage } from '../useMineFetchMore';
import type { MineTaskRow } from '../props';

/** Only `id` matters to every rule below; the rest of a wire row is never read by the fold. */
function row(id: number, title = `Task ${id}`): MineTaskRow {
  return { id, title } as unknown as MineTaskRow;
}

function ids(rows: readonly MineTaskRow[]): number[] {
  return rows.map((entry) => entry.id);
}

interface FoldPage {
  cursor: string | null;
  hasMore: boolean;
  fetchMoreOnly: string[];
  tasks: MineTaskRow[];
  [key: string]: unknown;
}

function page(overrides: Partial<FoldPage> = {}): FoldPage {
  return {
    cursor: 'page-2',
    hasMore: true,
    fetchMoreOnly: ['tasks', 'cursor', 'hasMore'],
    tasks: [],
    ...overrides,
  };
}

/** Every key the fold may touch, so `resent` is never the thing under test unless it is. */
const EVERYTHING = [
  'tasks', 'assignedGroup', 'byArea', 'listGroups', 'laneOrder',
  'people', 'fieldValues', 'spaces', 'sectionNames',
  'subtasks', 'subtasksByParent', 'allSubtasksByParent',
  'promotedParents', 'promotedIds', 'repeats', 'blocked', 'subtreeHeights',
  'nestedSubtaskCounts', 'subtasksDeeper',
  'cursor', 'hasMore', 'truncated', 'total', 'ceiling', 'displayCap',
];

describe('foldFetchedPage — MineWire::APPENDED_KEYS, one rule each', () => {
  it('`tasks` APPENDS page 2 after page 1, in the wire’s own order', () => {
    const folded = foldFetchedPage(
      page({ tasks: [row(1), row(2)] }),
      page({ tasks: [row(3), row(4)] }),
      EVERYTHING
    );

    // If this regresses: page 2 REPLACES page 1 and a reader who asks for more
    // watches the list they were reading disappear.
    expect(ids(folded.tasks)).toEqual([1, 2, 3, 4]);
  });

  it('refuses an id it already holds — the deleted pager’s own 257-duplicate defect', () => {
    const folded = foldFetchedPage(
      page({ tasks: [row(1), row(2)] }),
      page({ tasks: [row(2, 'Task 2 again'), row(3)] }),
      EVERYTHING
    );

    // If this regresses: a duplicate React key, a row drawn twice, and a drag
    // identity that matches two places at once.
    expect(ids(folded.tasks)).toEqual([1, 2, 3]);
    expect(folded.tasks[1].title).toBe('Task 2');
  });

  it('`assignedGroup` appends its own tasks rather than replacing the arm', () => {
    const folded = foldFetchedPage(
      page({ assignedGroup: { tasks: [row(10)] } }),
      page({ assignedGroup: { tasks: [row(11)] } }),
      EVERYTHING
    );

    // If this regresses: "assigned to me" empties itself every time the reader
    // pages the list.
    expect(ids((folded.assignedGroup as { tasks: MineTaskRow[] }).tasks)).toEqual([10, 11]);
  });

  it('`byArea` merges LANE BY LANE — ids appended, total replaced, an unseen lane added', () => {
    const folded = foldFetchedPage(
      page({ byArea: { '7': { ids: [1, 2], total: null }, '8': { ids: [5], total: null } } }),
      page({ byArea: { '7': { ids: [3], total: 9 }, '9': { ids: [6], total: null } } }),
      EVERYTHING
    );
    const lanes = folded.byArea as Record<string, { ids: number[]; total: number | null }>;

    // If this regresses: a shallow object merge throws lane 7's page-1 cards
    // away, and lane 8 — untouched by page 2 — vanishes entirely.
    expect(lanes['7'].ids).toEqual([1, 2, 3]);
    expect(lanes['7'].total).toBe(9);
    expect(lanes['8'].ids).toEqual([5]);
    expect(lanes['9'].ids).toEqual([6]);
  });

  it('`byArea` never SUMS a total — "a heading printing 5 over 15 rows on screen"', () => {
    const folded = foldFetchedPage(
      page({ byArea: { '7': { ids: [1], total: 10 } } }),
      page({ byArea: { '7': { ids: [2], total: null } } }),
      EVERYTHING
    );

    // If this regresses: the lane heading claims a number no page of the
    // sequence ever stated.
    expect((folded.byArea as Record<string, { total: number | null }>)['7'].total).toBeNull();
  });

  it('`listGroups` matches BY id — the same heading on both pages is ONE heading', () => {
    const folded = foldFetchedPage(
      page({ listGroups: [{ id: 'g:overdue', name: 'Overdue', ids: [1], total: null }] }),
      page({ listGroups: [{ id: 'g:overdue', name: 'Overdue', ids: [2], total: null }] }),
      EVERYTHING
    );
    const groups = folded.listGroups as Array<{ id: string; ids: number[] }>;

    // If this regresses: "Overdue" is drawn twice, once per page fetched.
    expect(groups).toHaveLength(1);
    expect(groups[0].ids).toEqual([1, 2]);
  });

  it('`listGroups` appends a bucket page 1 never reached, at the END', () => {
    const folded = foldFetchedPage(
      page({ listGroups: [{ id: 'g:today', name: 'Today', ids: [1], total: null }] }),
      page({ listGroups: [{ id: 'g:later', name: 'Later', ids: [2], total: null }] }),
      EVERYTHING
    );
    const groups = folded.listGroups as Array<{ id: string }>;

    // If this regresses: a page-2 row falls into a bucket with no heading and
    // is never drawn at all.
    expect(groups.map((group) => group.id)).toEqual(['g:today', 'g:later']);
  });

  it('`laneOrder` is an ORDER-PRESERVING, DE-DUPLICATED union', () => {
    const folded = foldFetchedPage(
      page({ laneOrder: ['', '7', '8'] }),
      page({ laneOrder: ['', '8', '9'] }),
      EVERYTHING
    );

    // If this regresses: a board grows a second copy of every column each time
    // the reader pages.
    expect(folded.laneOrder).toEqual(['', '7', '8', '9']);
  });
});

describe('foldFetchedPage — MineWire::MERGED_KEYS and REPLACED_KEYS', () => {
  it('merges a dictionary KEY BY KEY, keeping page 1’s entries', () => {
    const folded = foldFetchedPage(
      page({ people: { '4': { name: 'Ada' } } }),
      page({ people: { '5': { name: 'Grace' } } }),
      EVERYTHING
    );

    // If this regresses: "a page-2 assignee absent from page 1's `people` is
    // an id nothing can resolve a name for" — in reverse. Page 1's rows lose
    // their avatars the moment page 2 lands.
    expect(folded.people).toEqual({ '4': { name: 'Ada' }, '5': { name: 'Grace' } });
  });

  it('treats the empty-array form of a dictionary as the empty map it means', () => {
    const folded = foldFetchedPage(
      page({ sectionNames: [] }),
      page({ sectionNames: { '3': 'Backlog' } }),
      EVERYTHING
    );

    // If this regresses: `{...[], ...{3:'Backlog'}}` is still right by luck,
    // but the reverse (`{...{3:…}, ...[]}`) would spread an array's indices
    // over the map. `MineWire`'s own rule: "shaped like a map, ships as an
    // array when empty".
    expect(folded.sectionNames).toEqual({ '3': 'Backlog' });
  });

  it('refuses to spread a POPULATED list into a dictionary — `asRecord`’s only behavioural branch', () => {
    const folded = foldFetchedPage(
      page({ sectionNames: { '3': 'Backlog' } }),
      page({ sectionNames: ['Backlog', 'Doing'] }),
      EVERYTHING
    );

    // The test above passes with `asRecord()` deleted outright — `{...[]}` is
    // already `{}` — so it covers the guard's name and not its behaviour.
    // THIS is the branch that fires: a non-empty list spread into a map
    // becomes `{0: …, 1: …}`, which is exactly what `spaces` and `repeats`
    // did to their consumers before they were moved off `MERGED_KEYS`.
    expect(folded.sectionNames).toEqual({ '3': 'Backlog' });
  });

  it('merges `nestedSubtaskCounts` KEY BY KEY — a badge does not vanish when page 2 lands', () => {
    const folded = foldFetchedPage(
      page({ nestedSubtaskCounts: { '11': { done: 1, total: 3 } } }),
      page({ nestedSubtaskCounts: { '42': { done: 0, total: 2 } } }),
      EVERYTHING
    );

    // If this regresses: the key is in `PROPS_BY_VIEW['list']` (so a
    // fetch-more asks for it) and in no merge list (so it is REPLACED), and it
    // is built from THIS page's kept parents — a reader who opens a branch on
    // page 1 and then appends loses its "N deeper" badge, silently, behind
    // `ListHost.tsx`'s own `?? subCountOf(grandchildIds)` over a wire that
    // ships one level of children.
    expect(folded.nestedSubtaskCounts).toEqual({
      '11': { done: 1, total: 3 },
      '42': { done: 0, total: 2 },
    });
  });

  it('REPLACES the page’s own facts with the newest response’s', () => {
    const folded = foldFetchedPage(
      page({ cursor: 'page-2', hasMore: true, ceiling: 258 }),
      page({ cursor: null, hasMore: false, ceiling: 42 }),
      EVERYTHING
    );

    // If this regresses: the container keeps offering "more" after the server
    // said there is none, and describes the final page as bigger than it is.
    expect(folded.cursor).toBeNull();
    expect(folded.hasMore).toBe(false);
    expect(folded.ceiling).toBe(42);
  });

  it('folds ONLY the keys the fetch asked for — an unasked prop is taken as it stands', () => {
    // A partial response does not arrive partial: Inertia merges it into the
    // props it already holds, so `next` carries every key — the re-sent ones
    // at their new values and the rest at the values they already had.
    //
    // ⚠️ ASSERTED ON `byArea`, NOT ON `tasks`. This test used to hand the
    // SAME row array in as both halves, which proves nothing: every rule in
    // this file is idempotent by construction (`appendRows`, `appendUnique`
    // and `unionById` all de-duplicate), so folding a value onto itself is a
    // no-op and the assertion held with the `asked()` guard disabled
    // outright. A lane whose `ids` DIFFER between the page as drawn and the
    // props Inertia holds is where the guard actually decides something.
    const folded = foldFetchedPage(
      page({ byArea: { '7': { ids: [1, 2], total: null } } }),
      page({ byArea: { '7': { ids: [3], total: null } } }),
      ['cursor', 'hasMore']
    );

    // If this regresses: a fetch that asked for nothing but the page's own
    // facts silently appends a lane's cards to what is on screen, and every
    // key that is neither appended nor merged stops meaning "the newest
    // response's value".
    expect((folded.byArea as Record<string, { ids: number[] }>)['7'].ids).toEqual([3]);
  });

  it('folds every key when the fetch asked for the WHOLE page (`only` omitted)', () => {
    const folded = foldFetchedPage(page({ tasks: [row(1)] }), page({ tasks: [row(2)] }), null);

    expect(ids(folded.tasks)).toEqual([1, 2]);
  });
});

describe('foldFetchedPage — MineWire::UNIONED_KEYS and UNIONED_BY_ID_KEYS, which are LISTS', () => {
  it('`spaces` stays a LIST and is unioned BY id — the browser threw `spaces.map is not a function`', () => {
    const folded = foldFetchedPage(
      page({ spaces: [{ id: 4, name: 'Marketing' }, { id: 5, name: 'Ops' }] }),
      page({ spaces: [{ id: 5, name: 'Ops' }, { id: 9, name: 'A board I cannot see' }] }),
      EVERYTHING
    );

    // If this regresses: `{...[a,b], ...[b,c]}` is `{0:…, 1:…}`, and
    // `ListHost.tsx`'s `page.spaces.map(...)` / `TimelineHost.tsx`'s
    // `page.spaces.find(...)` throw on the first fetch-more a reader ever
    // asks for. Confirmed in a browser on `/mine?view=list`.
    expect(Array.isArray(folded.spaces)).toBe(true);
    expect(folded.spaces).toEqual([
      { id: 4, name: 'Marketing' },
      { id: 5, name: 'Ops' },
      { id: 9, name: 'A board I cannot see' },
    ]);
  });

  it('`spaces` keeps the FIRST spelling of a board a later page re-states', () => {
    const folded = foldFetchedPage(
      page({ spaces: [{ id: 4, name: 'Marketing' }] }),
      page({ spaces: [{ id: 4, name: 'Marketing (renamed mid-scroll)' }] }),
      EVERYTHING
    );

    // If this regresses: a board's name changes under a reader because a later
    // page re-stated it, and `spaces` grows a second entry for every board on
    // every page (a `Set` of RECORDS de-duplicates nothing — two responses
    // deserialise two different objects).
    expect(folded.spaces).toEqual([{ id: 4, name: 'Marketing' }]);
  });

  it('`repeats` stays a LIST and is an order-preserving, de-duplicated union', () => {
    const folded = foldFetchedPage(
      page({ repeats: [3, 7] }),
      page({ repeats: [7, 11] }),
      EVERYTHING
    );

    // If this regresses: `BoardHost.tsx:1114` / `ListHost.tsx`'s
    // `page.repeats.includes(row.id)` throws — `{...[3,7], ...[7,11]}` has no
    // `includes`. Confirmed in a browser on `/mine?view=board`.
    expect(Array.isArray(folded.repeats)).toBe(true);
    expect(folded.repeats).toEqual([3, 7, 11]);
  });

  it('treats a MISSING list as empty rather than folding `undefined`', () => {
    const folded = foldFetchedPage(page({}), page({ repeats: [3] }), EVERYTHING);

    expect(folded.repeats).toEqual([3]);
  });
});

describe('foldFetchedPage — the canonical order of a bucket page 1 never reached', () => {
  /** `MineWire::listGroupsDerived()`'s own entry shape, cut to what the fold reads. */
  function group(id: string, order: number | string, ids: number[], orderLast = false): Record<string, unknown> {
    return orderLast ? { id, order, orderLast, ids, total: null } : { id, order, ids, total: null };
  }

  it('SEATS a bucket page 2 introduces by its `order`, above the ones already drawn', () => {
    const folded = foldFetchedPage(
      page({
        listGroups: [
          group('g:high', 1, [1]),
          group('g:medium', 2, [2]),
          group('g:none', 4, [3], true),
        ],
      }),
      page({ listGroups: [group('g:urgent', 0, [9])] }),
      EVERYTHING
    );
    const groups = folded.listGroups as Array<{ id: string }>;

    // If this regresses: `?group=priority&sort=label` over 600 rows draws
    // "Urgent" UNDER "No priority", because page 1's alphabetical slice held
    // no urgent task and TaskGrouping::inOrder() emits only the NON-EMPTY
    // buckets — measured in a browser, which is why the server states `order`.
    expect(groups.map((entry) => entry.id)).toEqual(['g:urgent', 'g:high', 'g:medium', 'g:none']);
  });

  it('keeps the appended sentinel LAST — `orderLast`, not "the last index"', () => {
    const folded = foldFetchedPage(
      page({ listGroups: [group('g:ada', 'ada', [1]), group('g:none', 'none', [2], true)] }),
      page({ listGroups: [group('g:zoe', 'zoe', [3])] }),
      EVERYTHING
    );
    const groups = folded.listGroups as Array<{ id: string }>;

    // If this regresses: "No assignee" sorts alphabetically among real names
    // and "Zoe" is drawn under it — TaskGrouping appends the nameless bucket
    // AFTER its own sort, so its key would file under 'n'.
    expect(groups.map((entry) => entry.id)).toEqual(['g:ada', 'g:zoe', 'g:none']);
  });

  it('compares a number field NUMERICALLY, not as text — "10" is not before "9"', () => {
    const folded = foldFetchedPage(
      page({ listGroups: [group('g:9', 9, [1]), group('g:10', 10, [2])] }),
      page({ listGroups: [group('g:2', 2, [3])] }),
      EVERYTHING
    );
    const groups = folded.listGroups as Array<{ id: string }>;

    expect(groups.map((entry) => entry.id)).toEqual(['g:2', 'g:9', 'g:10']);
  });

  it('APPENDS where no order is stated — a SECTION board is the reader’s own arrangement', () => {
    const folded = foldFetchedPage(
      page({ listGroups: [{ id: '', ids: [1] }, { id: '7', ids: [2] }] }),
      page({ listGroups: [{ id: '3', ids: [3] }] }),
      EVERYTHING
    );
    const groups = folded.listGroups as Array<{ id: string }>;

    // If this regresses: this wire starts re-sorting a board the reader
    // arranged by hand.
    expect(groups.map((entry) => entry.id)).toEqual(['', '7', '3']);
  });

  it('`laneOrder` seats a new key by the MERGED `byArea` lane’s own order', () => {
    const folded = foldFetchedPage(
      page({
        laneOrder: ['high', 'medium'],
        byArea: { high: { ids: [1], order: 1 }, medium: { ids: [2], order: 2 } },
      }),
      page({ laneOrder: ['urgent', 'medium'], byArea: { urgent: { ids: [9], order: 0 } } }),
      EVERYTHING
    );

    // If this regresses: the board grows an "Urgent" column to the RIGHT of
    // "No priority" the first time a reader pages — a lane key is a bare
    // string, so the only place its order can be read is the lane itself, and
    // that is why `byArea` is folded before `laneOrder`.
    expect(folded.laneOrder).toEqual(['urgent', 'high', 'medium']);
  });

  it('`laneOrder` appends a key whose lane states no order — section grouping', () => {
    const folded = foldFetchedPage(
      page({ laneOrder: ['', '7'], byArea: { '': { ids: [1] }, '7': { ids: [2] } } }),
      page({ laneOrder: ['', '9'], byArea: { '9': { ids: [3] } } }),
      EVERYTHING
    );

    expect(folded.laneOrder).toEqual(['', '7', '9']);
  });
});

/**
 * The hook itself. `Probe` is the smallest thing that can hold it: it draws
 * the ids it would render and a button per action, so every assertion below is
 * about what a screen would actually show.
 */
function Probe(props: { page: MineFetchMorePage & Record<string, unknown> }): React.ReactElement {
  const fetch = useMineFetchMore(props.page);

  return (
    <>
      <span data-testid="rows">{ids(fetch.page.tasks).join(',')}</span>
      <span data-testid="appended">{String(fetch.appended)}</span>
      <span data-testid="can">{String(fetch.canFetchMore)}</span>
      <span data-testid="loading">{String(fetch.loading)}</span>
      <button data-testid="more" onClick={fetch.fetchMore}>more</button>
    </>
  );
}

interface SentOptions {
  only?: string[];
  data?: Record<string, unknown>;
  preserveUrl?: boolean;
  preserveScroll?: boolean;
  preserveState?: boolean;
  onSuccess: (response: { props: unknown }) => void;
  onFinish: () => void;
}

function options(call = 0): SentOptions {
  return (visit.mock.calls[call] as [string, SentOptions])[1];
}

describe('useMineFetchMore — the request', () => {
  beforeEach(() => visit.mockClear());

  it('asks THIS url with the response’s own `only` and the PREVIOUS response’s cursor', () => {
    render(<Probe page={page({ tasks: [row(1)], cursor: 'after-258', fetchMoreOnly: ['tasks', 'listGroups', 'cursor'] })} />);

    fireEvent.click(screen.getByTestId('more'));

    expect(visit).toHaveBeenCalledTimes(1);

    const [url, sent] = visit.mock.calls[0] as [string, Record<string, unknown>];

    // If this regresses: the contract's four points, each of which this
    // project has already paid for once elsewhere — a bare `reload()` that
    // cannot be interrupted, an `only` list hand-written without `spaces`, a
    // fetch with no cursor that re-asks for page 1, or an address bar that
    // jumps to `?cursor=…` so a reader's back button reopens mid-list.
    expect(url).toBe(window.location.href);
    expect(sent.only).toEqual(['tasks', 'listGroups', 'cursor']);
    expect(sent.data).toEqual({ cursor: 'after-258' });
    expect(sent.preserveUrl).toBe(true);
    expect(sent.preserveScroll).toBe(true);
    expect(sent.preserveState).toBe(true);
  });

  it('asks for the WHOLE page where the response named no `only` — `only: []` would mean nothing at all', () => {
    render(<Probe page={page({ tasks: [row(1)], fetchMoreOnly: [] })} />);

    fireEvent.click(screen.getByTestId('more'));

    expect(options()).not.toHaveProperty('only');
    expect(options().data).toEqual({ cursor: 'page-2' });
  });
});

describe('useMineFetchMore — the guards', () => {
  beforeEach(() => visit.mockClear());

  it('sends NOTHING while one is already in flight', () => {
    render(<Probe page={page({ tasks: [row(1)] })} />);

    fireEvent.click(screen.getByTestId('more'));
    fireEvent.click(screen.getByTestId('more'));
    fireEvent.click(screen.getByTestId('more'));

    // If this regresses: three presses fetch the SAME cursor three times and
    // fold the same page in three times. The de-duplication would hide the
    // duplicate rows and the reader would simply never advance.
    expect(visit).toHaveBeenCalledTimes(1);
  });

  it('fetches again once the first has finished', () => {
    render(<Probe page={page({ tasks: [row(1)] })} />);

    fireEvent.click(screen.getByTestId('more'));
    act(() => options().onFinish());
    fireEvent.click(screen.getByTestId('more'));

    // If this regresses: the control wedges after one page — the in-flight
    // guard latched and never released.
    expect(visit).toHaveBeenCalledTimes(2);
  });

  it('sends nothing once `hasMore` is false, cursor or no cursor', () => {
    render(<Probe page={page({ tasks: [row(1)], hasMore: false, cursor: 'stale' })} />);

    fireEvent.click(screen.getByTestId('more'));

    expect(visit).not.toHaveBeenCalled();
    expect(screen.getByTestId('can').textContent).toBe('false');
  });

  it('sends nothing when the cursor is null — `truncated`, the display cap', () => {
    render(<Probe page={page({ tasks: [row(1)], hasMore: true, cursor: null })} />);

    fireEvent.click(screen.getByTestId('more'));

    // If this regresses: asking with a null cursor re-fetches page 1 and
    // appends the list to itself.
    expect(visit).not.toHaveBeenCalled();
    expect(screen.getByTestId('can').textContent).toBe('false');
  });

  it('releases `loading` on a CANCELLED visit — a cancel fires onFinish, never onNetworkError', () => {
    render(<Probe page={page({ tasks: [row(1)] })} />);

    fireEvent.click(screen.getByTestId('more'));
    expect(screen.getByTestId('loading').textContent).toBe('true');

    act(() => options().onFinish());

    // If this regresses: a reader who changes sort mid-fetch is left with a
    // control disabled for the life of the page.
    expect(screen.getByTestId('loading').textContent).toBe('false');
  });
});

describe('useMineFetchMore — what lands on screen', () => {
  beforeEach(() => visit.mockClear());

  /**
   * One response, delivered the way Inertia delivers one: `setPage()` swaps
   * the props FIRST — which is a render, with the new page's rows and none of
   * the old ones — and the visit's own `onSuccess` fires after it, carrying
   * that same page object.
   *
   * ⚠️ BOTH HALVES, NEVER JUST `onSuccess`. A fold asserted without the props
   * swap is a fold whose anchor can never match what the screen is holding,
   * so it proves the merge arithmetic and nothing about the container. The
   * first draft of this file did exactly that and passed four tests that were
   * measuring nothing.
   */
  function land(
    rerender: (ui: React.ReactElement) => void,
    next: FoldPage,
    call = 0
  ): void {
    act(() => {
      rerender(<Probe page={next} />);
      options(call).onSuccess({ props: next });
    });
  }

  it('appends the fetched page to the rows already drawn', () => {
    const first = page({ tasks: [row(1), row(2)], cursor: 'after-2' });
    const { rerender } = render(<Probe page={first} />);

    fireEvent.click(screen.getByTestId('more'));
    land(rerender, page({ tasks: [row(3), row(4)], cursor: 'after-4' }));

    // If this regresses: this whole batch bought nothing — the reader presses
    // "more" and the rows they were reading are replaced by the next page.
    expect(screen.getByTestId('rows').textContent).toBe('1,2,3,4');
    expect(screen.getByTestId('appended').textContent).toBe('1');
  });

  it('keeps accumulating across a third page', () => {
    const { rerender } = render(<Probe page={page({ tasks: [row(1)] })} />);

    fireEvent.click(screen.getByTestId('more'));
    land(rerender, page({ tasks: [row(2)] }), 0);
    act(() => options(0).onFinish());

    fireEvent.click(screen.getByTestId('more'));
    land(rerender, page({ tasks: [row(3)] }), 1);

    expect(screen.getByTestId('rows').textContent).toBe('1,2,3');
    expect(screen.getByTestId('appended').textContent).toBe('2');
  });

  it('stops offering more the moment the cursor comes back null', () => {
    const { rerender } = render(<Probe page={page({ tasks: [row(1)] })} />);

    fireEvent.click(screen.getByTestId('more'));
    land(rerender, page({ tasks: [row(2)], cursor: null, hasMore: false }));
    act(() => options().onFinish());

    // If this regresses: the control keeps offering a page the server has
    // already said does not exist, and every press re-fetches the last one.
    expect(screen.getByTestId('rows').textContent).toBe('1,2');
    expect(screen.getByTestId('can').textContent).toBe('false');
  });

  it('DROPS everything accumulated when a redraw re-cuts page 1 underneath it', () => {
    const { rerender } = render(<Probe page={page({ tasks: [row(1)] })} />);

    fireEvent.click(screen.getByTestId('more'));
    land(rerender, page({ tasks: [row(2)] }));
    expect(screen.getByTestId('rows').textContent).toBe('1,2');

    // A redraw — `ListHost`'s own, which asks for the list FROM THE TOP with
    // no cursor. Inertia replaces `tasks` with a freshly cut page 1.
    rerender(<Probe page={page({ tasks: [row(9), row(8)] })} />);

    // If this regresses: rows cut under the OLD order are drawn beneath rows
    // cut under the new one, in an order neither query ever produced.
    expect(screen.getByTestId('rows').textContent).toBe('9,8');
    expect(screen.getByTestId('appended').textContent).toBe('0');
  });

  it('refuses a response that answers after the reader changed the query underneath it', () => {
    const { rerender } = render(<Probe page={page({ tasks: [row(1)] })} />);

    fireEvent.click(screen.getByTestId('more'));

    // The reader re-sorts mid-flight: a new response lands and the page this
    // hook was paging is gone.
    rerender(<Probe page={page({ tasks: [row(50)] })} />);

    // ...and only THEN does the abandoned fetch answer. (In a browser
    // `router.visit`'s sync stream would have cancelled it outright — this is
    // the same refusal one layer lower, where no cancellation is assumed.)
    act(() => options().onSuccess({ props: page({ tasks: [row(2)] }) }));

    // If this regresses: rows from the old sort/filter/grouping are appended
    // under the new query's list — `response.ts`'s own `shouldSetPage()`
    // compares origin and pathname only and would let it through.
    expect(screen.getByTestId('rows').textContent).toBe('50');
    expect(screen.getByTestId('appended').textContent).toBe('0');
  });

  it('is the SAME object as the prop until something is actually appended', () => {
    const held = page({ tasks: [row(1)] });
    let seen: unknown = null;

    function Identity(): React.ReactElement {
      seen = useMineFetchMore(held).page;

      return <span />;
    }

    render(<Identity />);

    // If this regresses: every `useMemo`/`useEffect` in both hosts that lists
    // a slice of `page` re-runs on every render of a live screen, because the
    // container hands them a fresh object each time.
    expect(seen).toBe(held);
  });
});

/**
 * `redrawToken` — the promise the fold broke and this restores.
 *
 * `useMineLanes.ts:155` states the contract both hosts read: "Any value whose
 * REFERENCE changes exactly when a genuine redraw has landed … the caller's OWN
 * `page`". `page` is a fresh object on every append, so an offline-queued card
 * delete — one deliberately not redrawn — was cleared on the next "fetch more"
 * and the card reappeared with the delete still in the outbox. Both directions
 * are asserted below, because a token that never changes passes the first test
 * and a token that always changes passes the second — and the append is
 * asserted under BOTH legal orderings of `setPage()` and `onSuccess`, because
 * `BoardHost.tsx:769` reads this token in the RENDER PHASE, so a single commit
 * at which it has wrongly changed has already thrown the reader's queued
 * delete away.
 */
describe('useMineFetchMore — redrawToken', () => {
  beforeEach(() => visit.mockClear());

  /** Records every DISTINCT token this hook has handed out, in order. */
  function TokenProbe(props: {
    page: MineFetchMorePage & Record<string, unknown>;
    seen: object[];
  }): React.ReactElement {
    const fetch = useMineFetchMore(props.page);

    if (props.seen[props.seen.length - 1] !== fetch.redrawToken) props.seen.push(fetch.redrawToken);

    return <button data-testid="more" onClick={fetch.fetchMore}>more</button>;
  }

  it('does NOT change when a page this hook asked for is appended', () => {
    const seen: object[] = [];
    const next = page({ tasks: [row(2)], cursor: 'after-2' });
    const { rerender } = render(<TokenProbe page={page({ tasks: [row(1)] })} seen={seen} />);

    expect(seen).toHaveLength(1);

    fireEvent.click(screen.getByTestId('more'));
    act(() => {
      rerender(<TokenProbe page={next} seen={seen} />);
      options().onSuccess({ props: next });
    });

    // If this regresses: every "fetch more" reads as a redraw, and both hosts
    // throw away the optimistic state a redraw is supposed to settle — the
    // offline-queued delete that came back as a live card.
    expect(seen).toHaveLength(1);
  });

  it('does NOT change when our own response is OBSERVED before `onSuccess` folds it', () => {
    const seen: object[] = [];
    const next = page({ tasks: [row(2)], cursor: 'after-2' });
    const { rerender } = render(<TokenProbe page={page({ tasks: [row(1)] })} seen={seen} />);

    fireEvent.click(screen.getByTestId('more'));

    // ⚠️ THE OTHER LEGAL ORDERING, AND THE ONE THE TEST ABOVE CANNOT REACH.
    // `setPage()` lands page 2's props and React COMMITS that render before
    // the visit's `onSuccess` has folded them — so at this commit
    // `accumulated` is still the old value and the anchor alone answers "not
    // ours" about a page this hook asked for. Committed on its own here,
    // exactly as the abandoned-response test above separates the two halves.
    rerender(<TokenProbe page={next} seen={seen} />);

    // ...and only THEN does our own fold run.
    act(() => options().onSuccess({ props: next }));

    // If this regresses: `BoardHost.tsx:769` reads this token IN THE RENDER
    // PHASE — `if (lastToken !== fetch.redrawToken) { setDeletedIds(new
    // Set()); … }` — so one commit with a fresh token has already destroyed a
    // reader's queued offline delete, which is the defect this whole round
    // exists to fix. `inFlight` is what closes it: only `onFinish` clears it
    // and `onFinish` runs after `onSuccess`.
    expect(seen).toHaveLength(1);
  });

  it('DOES change when a response this hook did not ask for lands', () => {
    const seen: object[] = [];
    const next = page({ tasks: [row(2)], cursor: 'after-2' });
    const { rerender } = render(<TokenProbe page={page({ tasks: [row(1)] })} seen={seen} />);

    fireEvent.click(screen.getByTestId('more'));
    act(() => {
      rerender(<TokenProbe page={next} seen={seen} />);
      options().onSuccess({ props: next });
    });
    // ⚠️ THE FETCH FINISHES, because in a browser it does — `onFinish` fires on
    // every path, including a cancel, and nothing about the redraw below is
    // true of a reader whose fetch-more is still in the air. A response
    // landing DURING one is the case `redrawToken`'s docblock names as
    // deliberately unreported.
    act(() => options().onFinish());
    expect(seen).toHaveLength(1);

    // A redraw — `ListHost`'s own, which asks for the list FROM THE TOP with
    // no cursor. Inertia replaces `tasks` with a freshly cut page 1.
    rerender(<TokenProbe page={page({ tasks: [row(9), row(8)] })} seen={seen} />);

    // If this regresses: a sort, a filter, a grouping change or a live-update
    // re-ask leaves a stale optimistic mark on screen forever — the exact
    // state `useMineLanes`' own `pendingOrder` note describes.
    expect(seen).toHaveLength(2);
  });

  it('changes on a redraw even though nothing was ever accumulated', () => {
    const seen: object[] = [];
    const { rerender } = render(<TokenProbe page={page({ tasks: [row(1)] })} seen={seen} />);

    rerender(<TokenProbe page={page({ tasks: [row(2)] })} seen={seen} />);

    // If this regresses: the token only speaks for readers who had already
    // pressed "fetch more", which is almost none of them.
    expect(seen).toHaveLength(2);
  });
});
