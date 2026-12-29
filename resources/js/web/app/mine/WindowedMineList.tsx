/**
 * `/mine`'s list, windowed — the half that is allowed to know there is a
 * browser. `MineListView` (Tier A) draws whatever slice it is told to; this
 * file works out which slice by watching the page's own scroll container, and
 * hands it down as `range`. Drop this component in where `MineListView` used
 * to be and nothing else about the list changes.
 *
 * ⚠️ `.tasks-pane` KEEPS THE SCROLL — see `MineListWindow.ts`'s own header for
 * the whole argument. `resources/css/app-shell.css:65-100` calls that element
 * "THE ONE SCROLL CONTAINER ON THE PAGE" and its `position: relative` is what
 * stops the window itself from scrolling; a `FlatList` would have had to take
 * the scroll off it. So nothing here scrolls anything — it reads.
 *
 * ⚠️ THE SCROLLER IS FOUND BY COMPUTED OVERFLOW, NEVER BY ITS CLASS NAME.
 * `web/drag/helpers.ts:709-730` already discovers its `scrollableAncestors` exactly this
 * way, and for the same reason: `/mine`'s list is drawn inside `.tasks-pane`
 * today, inside a split panel tomorrow, and inside whatever a test renders it
 * in. A walk up the parent chain for the first `overflow-y: auto|scroll`
 * answers all three; a `querySelector('.tasks-pane')` answers only the first
 * and silently windows against the wrong box in the other two.
 *
 * ⚠️ FOUND NOTHING → DRAW EVERYTHING, DELIBERATELY. No scroll container, a
 * viewport that measures zero (jsdom, an unattached tree, a hidden ancestor),
 * no flow marker: every one of those is a case where this file cannot know
 * which rows are the right ones, and it says so by passing no `range` at all.
 * A list that mounts more rows than it needed is slow; a list that mounts the
 * wrong ones is wrong. It is also what keeps `ListHost.test.tsx` — which
 * renders into a bare jsdom `<div>` — asserting on every row it always did.
 *
 * ⚠️ HEIGHTS ARE READ FROM THE DOM, NOT REPORTED BY THE VIEW. `onLayout` is
 * the portable way a Tier A component measures itself, and it is backed by a
 * `ResizeObserver` that jsdom does not implement (`react-native-web/dist/
 * modules/useElementLayout` warns and does nothing) — so a virtualiser whose
 * height table came in through `onLayout` would have its load-bearing half in
 * the one place `npm run test:web` cannot reach. Tier A marks its item
 * wrappers with a `testID` instead (`MINE_LIST_ITEM_TESTID`) and this file
 * reads their rectangles, which a test can stub.
 *
 * ⚠️ A HEIGHT IS REMEMBERED BY ITEM KEY, AND A MEASUREMENT OF 0 IS DISCARDED.
 * The first render of the list is unwindowed — the host has measured nothing
 * yet — which is not only harmless but useful: it is the pass that fills the
 * table with every row's REAL height, so the first windowed frame is already
 * exact rather than standing on estimates. `useLayoutEffect` does that before
 * the browser paints, so nobody ever sees the full list.
 */

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import {
  flattenMineList,
  mineListHeights,
  mineListWindow,
  MineListView,
  MINE_LIST_FLOW_TESTID,
  MINE_LIST_ITEM_TESTID,
  sameMineList,
  type MineListItem,
  type MineListViewProps,
  type MineListWindow,
} from '@piju/ui/components/app/index';

/** Every prop `MineListView` takes except the one this file exists to compute. */
export type WindowedMineListProps = Omit<MineListViewProps, 'range'> & {
  /**
   * The list's own wrapper, handed up as it mounts and again as `null` when it
   * goes — the door `ListHost` arms the ROW drag through.
   *
   * ⚠️ IT IS THE WRAPPER AND NOT THE GRID, because this file is the only thing
   * that holds a real node at all: everything under it is Tier A, which has no
   * DOM to hand out. `rowDrag.ts`'s `mineRowDragContainer()` walks down from
   * whatever it is given to the `[role="grid"]` the engine actually needs, the
   * same courtesy `sectionDrag.ts` does for a heading.
   *
   * ⚠️ AND IT IS A CALLBACK REF RATHER THAN A `RefObject`, so the caller is
   * told when the node arrives. A `ref` filled during commit is `null` for the
   * whole of the first effect pass on a caller that reads it in `useEffect`
   * with an empty dependency list — which is exactly when a list arms itself.
   */
  onHostNode?: (node: HTMLDivElement | null) => void;
};

/** The first ancestor that scrolls vertically, or `null` where nothing does. */
function scrollerAbove(node: HTMLElement): HTMLElement | null {
  let at: HTMLElement | null = node.parentElement;

  while (at !== null) {
    const overflow = window.getComputedStyle(at).overflowY;

    if (overflow === 'auto' || overflow === 'scroll') return at;

    at = at.parentElement;
  }

  return null;
}

/**
 * Read every mounted item's height into `into`; answer whether anything moved.
 *
 * A height of 0 is not a measurement — a hidden ancestor, a node read before
 * layout, jsdom's own answer to everything — and is left out so the estimate
 * stands instead. `FileGrid.tsx` guards its `onLayout` width the same way.
 */
function measureInto(host: HTMLElement, into: Map<string, number>): boolean {
  let moved = false;

  host.querySelectorAll<HTMLElement>(`[data-testid^="${MINE_LIST_ITEM_TESTID}"]`).forEach((node) => {
    const mark = node.getAttribute('data-testid');

    if (mark === null) return;

    const height = node.getBoundingClientRect().height;

    if (height <= 0) return;

    const key = mark.slice(MINE_LIST_ITEM_TESTID.length);
    const known = into.get(key);

    // Half a pixel of drift is a sub-pixel layout rounding, not a change; a
    // threshold of exactly 0 turns every render into another render.
    if (known === undefined || Math.abs(known - height) > 0.5) {
      into.set(key, height);
      moved = true;
    }
  });

  return moved;
}

/**
 * The visible band, in `MineListWindow.ts`'s coordinate space — zero is the
 * top of the first group box, which is where Tier A's flow marker sits.
 *
 * Positive `top` means the reader has scrolled the head of the list off the
 * top of the pane; negative means the list has not been reached yet (the
 * notices and the truncation note are still above it). Both are ordinary and
 * neither needs a guard here.
 */
function bandIn(host: HTMLElement, scroller: HTMLElement): { top: number; bottom: number } | null {
  const anchor = host.querySelector<HTMLElement>(`[data-testid="${MINE_LIST_FLOW_TESTID}"]`);

  if (anchor === null) return null;

  const box = scroller.getBoundingClientRect();
  // `clientHeight` is the padding box without a horizontal scrollbar, which is
  // what a reader can actually see; the rectangle is the fallback for a node
  // whose layout box a test has stubbed and whose `clientHeight` it has not.
  const viewport = scroller.clientHeight > 0 ? scroller.clientHeight : box.height;

  if (viewport <= 0) return null;

  const top = box.top - anchor.getBoundingClientRect().top;

  return { top, bottom: top + viewport };
}

/** Two windows that would draw the same thing — the test for "do not re-render". */
function sameRange(a: MineListWindow, b: MineListWindow): boolean {
  return (
    a.firstIndex === b.firstIndex &&
    a.lastIndex === b.lastIndex &&
    a.leading.length === b.leading.length &&
    a.leading.every((height, index) => height === b.leading[index]) &&
    a.trailing.every((height, index) => height === b.trailing[index])
  );
}

/** What the last measurement decided, tied to the item list it decided it FOR. */
interface Placed {
  items: MineListItem[];
  range: MineListWindow;
}

export function WindowedMineList({ onHostNode, ...props }: WindowedMineListProps): React.ReactElement {
  const hostRef = useRef<HTMLDivElement | null>(null);

  /**
   * ⚠️ STABLE, BECAUSE AN INLINE ARROW DETACHES AND RE-ATTACHES ON EVERY
   * RENDER — and `ListHost` re-renders on every keystroke in every inline
   * field. React calls a ref callback with `null` and then with the node each
   * time its identity changes, so an inline one ran `armMineRowDrag` between
   * keystrokes (harmless, because arming is idempotent) and, worse, would run
   * the first teardown anybody ever adds to that callback between them too.
   * Found by review, 2026-09-10.
   *
   * ⚠️ SPLIT OFF FROM THE PROPS THAT GO DOWN — `MineListView` is Tier A and
   * takes no callback that hands out a DOM node.
   */
  const setHost = useCallback(
    (node: HTMLDivElement | null): void => {
      hostRef.current = node;
      onHostNode?.(node);
    },
    [onHostNode]
  );
  const heights = useRef<Map<string, number>>(new Map());
  const [placed, setPlaced] = useState<Placed | null>(null);

  /**
   * ⚠️ KEPT BY WHAT IT NAMES, NOT BY THE ARRAY IT CAME FROM. `ListHost` builds
   * `groups` fresh on every render (`groups={buildGroups()}`), so a
   * `useMemo(…, [props.groups])` would hand back a new item array every render
   * — and `placed.items === items` below would then be false every render, so
   * the list would fall back to drawing everything, for ever, with every test
   * still green. `sameMineList` compares the keys instead and keeps the array
   * that is already there. See its own docblock.
   */
  const keptItems = useRef<MineListItem[]>([]);
  const flattened = flattenMineList(props.groups);

  if (!sameMineList(keptItems.current, flattened)) keptItems.current = flattened;

  const items = keptItems.current;

  /**
   * ⚠️ A WINDOW COMPUTED FOR ANOTHER ITEM LIST IS NOT A WINDOW, IT IS A SET OF
   * INDICES INTO SOMETHING ELSE. `placed` is written from a layout effect, so
   * the render in which `groups` changes still holds the previous one; tying
   * it to the exact `items` array it was computed from makes that render fall
   * back to drawing everything for the one pre-paint frame it takes the effect
   * below to answer again — rather than mounting row 400 where row 12 is.
   */
  const range = placed !== null && placed.items === items ? placed.range : undefined;

  const groupCount = props.groups.length;
  const sampleRef = useRef<() => void>(() => undefined);

  sampleRef.current = (): void => {
    const host = hostRef.current;

    if (host === null) return;

    const scroller = scrollerAbove(host);

    if (scroller === null) {
      setPlaced(null);

      return;
    }

    measureInto(host, heights.current);

    const band = bandIn(host, scroller);

    if (band === null) {
      setPlaced(null);

      return;
    }

    const next = mineListWindow(
      items,
      mineListHeights(items, heights.current),
      band.top,
      band.bottom,
      groupCount
    );

    setPlaced((was) =>
      was !== null && was.items === items && sameRange(was.range, next) ? was : { items, range: next }
    );
  };

  // ⚠️ EVERY RENDER, AND BEFORE THE PAINT. A render can change what is mounted
  // (the reader expanded a branch, a fetch-more appended rows, the rail
  // opened), and every one of those changes a height this file is holding a
  // number for. Both `setPlaced` paths above answer with the identical value
  // when nothing moved, which is what React needs to stop rather than loop.
  useLayoutEffect(() => {
    sampleRef.current();
  });

  useEffect(() => {
    const host = hostRef.current;

    if (host === null) return undefined;

    const scroller = scrollerAbove(host);

    if (scroller === null) return undefined;

    let frame = 0;

    // One sample per frame however many scroll events arrive — a trackpad
    // fires them faster than a browser paints.
    const later = (): void => {
      if (frame !== 0) return;

      frame = window.requestAnimationFrame(() => {
        frame = 0;
        sampleRef.current();
      });
    };

    scroller.addEventListener('scroll', later, { passive: true });
    window.addEventListener('resize', later);

    return () => {
      if (frame !== 0) window.cancelAnimationFrame(frame);

      scroller.removeEventListener('scroll', later);
      window.removeEventListener('resize', later);
    };
    // The scroller is the pane and does not change under this component; the
    // sample it calls is re-assigned on every render, so nothing here goes
    // stale by being bound once.
  }, []);

  return (
    /* ⚠️ A REAL CLASS, NOT ONLY A TESTID — `app.css` needs a hook that reaches
       INSIDE this list, and a `data-testid` is a test artefact rather than a
       styling contract. `web/drag/engine.ts` paints `is-drag-source` / `is-drop-before` /
       `is-drop-after` onto the group box it is carrying, and that box is a
       Tier A `View` wearing no class at all — the same wall the React notes
       screen hit, where the engine went on adding marks and nothing on screen
       changed (`app.css:16395-16410`'s own account). This class is what those
       three rules hang off. */
    <div ref={setHost} className="tasks-mine-list" data-testid="mine-list-host">
      <MineListView {...props} range={range} />
    </div>
  );
}
