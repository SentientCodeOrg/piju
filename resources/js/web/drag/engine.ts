/**
 * One drag engine, for the board, the list and the calendar.
 *
 * ⚠️ POINTER EVENTS, NOT HTML5 DRAG-AND-DROP. The board used `draggable=true`
 * and dragstart/dragover/drop, which do not exist on touch — the whole feature
 * was desktop-only, on a product people use standing in a corridor. Pointer
 * events are one API over mouse, touch and pen.
 *
 * ⚠️ ON A COARSE POINTER, DRAGGING STARTS FROM A HANDLE AND NOWHERE ELSE. The
 * alternative is `touch-action: none` on every card, which tells the browser
 * the page does not scroll where the cards are — on a board that is the whole
 * screen. The handle is the only element that opts out of scrolling, so a
 * finger anywhere else still scrolls the page. With a mouse there is no such
 * conflict and the whole item drags.
 *
 * Optimistic, like the board always was: the item moves on drop, and goes back
 * where it came from if the server refuses. Waiting for a round trip feels
 * broken on a slow connection; never rolling back lies about what was saved.
 *
 * ⚠️ TWO GESTURES, ONE ENGINE. The live gesture reorders the DOM as the
 * pointer moves — right for a board, where a card crossing a column is its own
 * feedback. An engine given `preview` keeps the items still instead: a ghost
 * with the item's name rides the pointer, the row below the insert point is
 * tinted, and the one DOM move happens at drop. That is the list's gesture —
 * in a dense table the live version read as rows flickering, and the reader
 * could not tell where the drop would land.
 *
 * ⚠️ THE ENGINE AND ITS PURE HALF ARE TWO FILES AND ONE GLOBAL. The arithmetic,
 * the thresholds and the small DOM readers live in `./helpers.ts`, where they
 * can be borrowed without dragging this file's 1,200 lines behind them; this
 * file is `enable()`, and it is the ONE publisher of `window.TasksDrag` — the
 * whole object, helpers and `enable` together, in a single statement at module
 * scope. Importing this module is what puts that global on the document; a
 * page that never imports it has no drag engine at all, which is the deliberate
 * arrangement `web/app/mine/agendaDrag.ts` still describes from its own side;
 * `resources/js/app/agenda.js` described the same thing from its, until round
 * 3 (`697834c1`) deleted that file.
 */

import {
  HOLD_MS,
  HOLD_SLOP,
  INTERACTIVE,
  SCROLL_EDGE,
  SCROLL_MAX,
  THRESHOLD,
  buzz,
  edgeScroll,
  extent,
  firstSlot,
  flipStrip,
  groundX,
  groundY,
  insertionIndex,
  markerPlan,
  mayStart,
  moveFailedToast,
  movedEnough,
  needsHold,
  neighbourIds,
  nudge,
  nudgeWindow,
  refuseContextMenu,
  refuseTouchScroll as refuseTouchScrollHelper,
  rowId,
  scrollableAncestors,
  scrollVelocity,
  stillHolding,
  swallowNextClick,
  withNeighbours,
  type Extent,
  type NeighbourIds,
  type Point,
} from './helpers';

/**
 * Anything this engine hit-tests, read through a shape that admits a missing
 * `closest`.
 *
 * ⚠️ NOT A WIDENING FOR ITS OWN SAKE. `lib.dom` declares `closest` on every
 * `Element`, which makes `if (under.closest)` unwritable against those types —
 * and the check is the behaviour, not a formality: a hit-test can land on a
 * node that is not an element, and this engine's own tests hand these handlers
 * bare objects carrying nothing but the one method.
 */
type MaybeClosest = { closest?: (selector: string) => Element | null } | null;

/**
 * Things a drag can be dropped ON, as opposed to the zones it is dropped INTO.
 * See `enable()`'s `hoverTargets` for what each member means and why a row
 * target needs a dwell.
 */
export interface DragHoverTarget {
  selector: string;
  dwellMs?: number;
  accepts(item: Element | null, el: Element, at: Point): boolean;
  onDrop(item: Element, el: Element): unknown;
  onArm?(el: Element, item: Element | null): void;
  markClass?: string;
}

/**
 * Everything `enable()` takes. Each member is documented on `enable()` itself,
 * where the reasons are — this is the shape, not the argument.
 *
 * ⚠️ `web/seams.ts` KEEPS ITS OWN, NARROWER `DragOptions`, and deliberately:
 * it types only the members the React callers actually pass, off this file's
 * `@param` block rather than off a call site. The two are not merged — a seam
 * that typed everything an engine takes would invite a caller to pass it.
 */
export interface DragOptions {
  container: Element;
  itemSelector: string;
  zoneSelector: string;
  handleSelector?: string;
  mouseHandleSelector?: string;
  onDrop(item: Element, zone: Element, index: number, neighbours: NeighbourIds | null): unknown;
  accepts?(item: Element | null, zone: Element): boolean;
  headerSelector?: string;
  canStart?(item: Element): boolean;
  requireHandle?: boolean;
  preview?(item: Element): string;
  hoverTargets?: DragHoverTarget[];
  axis?: 'x' | 'y' | (() => 'x' | 'y');
  zoneItemSelector?: string;
}

/** Where the item stood when it was picked up, so a refusal can put it back. */
interface Origin {
  parent: ParentNode | null;
  next: Node | null;
}

/** Where the drop will land. */
interface Landing {
  zone: Element;
  before: Node | null;
}

/**
 * Make a container's items draggable.
 *
 * @param options.container Where the listeners go.
 * @param options.itemSelector What may be dragged.
 * @param options.zoneSelector What may be dropped into.
 * @param options.handleSelector The grip, for coarse pointers.
 * @param options.mouseHandleSelector A second handle a MOUSE
 *        honours and a finger does not — for a surface too big to carry
 *        `touch-action: none` without eating the page's scroll.
 * @param options.onDrop (item, zone, index, neighbours) =>
 *        Promise. `neighbours` is {after_id, before_id} — the ids of the
 *        rows the item now sits between, read off the zone AFTER the drop
 *        and with any id-less (provisional) row stepped over. See
 *        neighbourIds().
 *
 *        ⚠️ IT IS MEASURED OVER THE ZONE, WITH THIS ENGINE'S OWN
 *        `itemSelector` — the very collection `index` is counted from, so
 *        the two halves of a move can never describe different lists. A
 *        caller whose ordering group is NOT one zone's items must ignore
 *        this argument and work the pair out itself: the list's sections
 *        are split across several tbodies, so a per-zone answer there names
 *        a neighbour from the wrong fragment. `web/app/mine/mineRowOrder.ts`
 *        does exactly that, off the same arrays its position counters use.
 *
 *        ⚠️ AND IT IS `null` WHEN THE ITEM IS NOT IN THE ZONE, which the
 *        payload builders take as "say nothing" rather than as "both ends".
 * @param options.accepts (item, zone) => boolean. A zone this
 *        returns false for is not a target — used by the list so a sub-task
 *        cannot be dropped into another task's children.
 * @param options.headerSelector What sits at the TOP of a zone
 *        and must stay there. The list's section heading is a row inside
 *        the same tbody it heads, so dropping into an emptied group
 *        otherwise put the task above its own heading.
 * @param options.canStart Asked on every
 *        press, so a page can withdraw dragging after this was registered.
 * @param options.requireHandle Only the handle starts a drag,
 *        whatever the pointer. ⚠️ REQUIRED on any engine whose items
 *        CONTAIN another engine's items — see mayStart().
 * @param options.preview The ghost's words —
 *        usually the item's own name. ⚠️ ITS PRESENCE CHANGES THE WHOLE
 *        GESTURE: the items stay still, a ghost follows the pointer, and
 *        only the row below the insert point is tinted. The item is put in
 *        its slot at DROP, not per frame. For a dense table, where rows
 *        live-shuffling by a few pixels reads as flicker and a zone-wide
 *        tint shouts over the one fact that matters — where it will land.
 *        The board keeps the live gesture: a card crossing a column IS its
 *        feedback.
 * @param options.hoverTargets Things a drag can be
 *        dropped ON, as opposed to the zones it is dropped INTO. Each is
 *        {selector, dwellMs, accepts, onDrop, markClass}:
 *
 *         - selector: what can be hovered as a target;
 *         - dwellMs: how long the pointer must HOLD on one before it arms.
 *           Zero arms at once — right where the surface is unambiguous
 *           (a collapsed section's head is not a zone). A row's middle is
 *           also the space between two slots, so a row target needs a
 *           dwell, or every slow pass across the list offers to nest;
 *         - accepts(item, el, at): whether this element takes this item,
 *           WITH the pointer — a row target answers by band, and the
 *           engine cannot know that geometry;
 *         - onDrop(item, el): the whole act. A spec that moves the DOM
 *           itself is on the hook for it only on SUCCESS — a rejection is
 *           restored from the gesture's origin here, whichever side moved
 *           the item;
 *         - onArm(el, item): optional; fired once when the target arms.
 *           The list uses it to unfold a row's hidden branch, so the
 *           reader can carry on INTO it instead of dropping blind;
 *         - markClass: worn by the armed element, 'is-nest-target' when
 *           absent.
 *
 *        ⚠️ AN ARMED TARGET SUPPRESSES THE ZONE. One gesture must mean one
 *        thing: while a row is armed, the slot marker and the landing are
 *        withdrawn, and the release belongs to the target.
 * @param options.axis Which way the zone
 *        reads. 'y' — the default, and every engine here but one — is a
 *        column of rows, so the slot a pointer falls in is decided by its
 *        Y. 'x' is a ROW of things side by side: Home's quick
 *        links, where the same question is asked of the pointer's X against
 *        each item's left edge and width. It changes nothing else about the
 *        gesture.
 *
 *        ⚠️ A FUNCTION IS ASKED AT THE START OF EVERY GESTURE, which is
 *        what a zone that changes shape at a breakpoint needs: the quick
 *        links are a row on a desktop and a stacked list inside a phone's
 *        dropdown, and one answer given at registration would be wrong on
 *        one of the two. It is NOT asked per frame — see acrossAxis.
 *
 *        ⚠️ IT IS ABOUT THE ZONE, NOT THE SCREEN. A zone that WRAPS onto a
 *        second line is still measured on one axis, and the pointer between
 *        two lines answers by that axis alone — which is why the one caller
 *        passing this keeps its zone to a single line in BOTH shapes: a
 *        scrolling row on a desktop, a stack in the drop (see tasks.css).
 * @param options.zoneItemSelector What counts as a row of a
 *        ZONE, when that is broader than what this engine drags. The
 *        list's two engines each drag one KIND of row but drop into the
 *        other kind's groups — measuring those zones with the engine's
 *        own itemSelector read every cross-kind group as empty, so no
 *        slot line was ever drawn there and every such drop landed first.
 */
export function enable(options: DragOptions): void {
  const container = options.container;

  if (!container) {
    return;
  }

  const previewOn = typeof options.preview === 'function';

  /**
   * Whether this zone is read across rather than down.
   *
   * ⚠️ RESOLVED PER GESTURE, NEVER PER FRAME. A caller whose zone changes
   * shape at a breakpoint — Home's quick links are a row on a
   * desktop and a stacked list inside a phone's dropdown — cannot answer
   * this once at registration and stay right. Asking per FRAME would be
   * the other failure: a drag that swapped axis under the pointer would
   * place the item somewhere neither the reader nor the marker had aimed
   * at. beginDrag() is the one moment both are true.
   */
  let acrossAxis = false;

  /**
   * Ask the caller which way this zone reads, now.
   *
   * A string is the fixed answer; a function is asked at the start of
   * every gesture. Anything else is the default, a column of rows.
   */
  function resolveAxis(): boolean {
    const answer = typeof options.axis === 'function' ? options.axis() : options.axis;

    return answer === 'x';
  }

  /**
   * One item's extent on this zone's axis. {@see extent}.
   */
  function span(el: Element): Extent {
    return extent(el.getBoundingClientRect(), acrossAxis);
  }

  /**
   * Where the pointer is, on the axis this zone reads.
   */
  function along(at: Point): number {
    return acrossAxis ? at.x : at.y;
  }

  let item: Element | null = null;
  let origin: Origin | null = null;
  let startX = 0;
  let startY = 0;
  let active = false;
  let pointerId: number | null = null;

  /** The ghost riding the pointer, preview mode only. */
  let ghost: HTMLElement | null = null;

  /** The row wearing the insert marker, and which edge of it. */
  let slotRow: Element | null = null;
  let slotEdge: string | null = null;

  /**
   * Where the drop will land: {zone, before}. Resolved every frame so
   * pointerup does not have to re-derive geometry from a pointer that
   * has already gone.
   */
  let landing: Landing | null = null;

  /** What a drag here can push against, found once per drag. */
  let scrollers: Element[] = [];

  /** Whether the edge-scroll loop is running. */
  let scrolling = false;

  /** The hover target the pointer is sitting on, not yet armed. */
  let hoverCandidate: { el: Element; spec: DragHoverTarget; at: Point; since: number } | null = null;

  /** The hover target a release would drop onto. */
  let hoverArmed: { el: Element; spec: DragHoverTarget } | null = null;

  /**
   * Where the item was last put, so it is not put there again.
   *
   * ⚠️ THE CURE FOR THE JITTER. The engine used to call insertBefore on
   * EVERY pointermove — dozens a second — and moving the item changes the
   * position of everything after it, which changes what is under the
   * pointer, which can move it straight back. The reader saw rows
   * flickering between two places and could not tell where a drop would
   * land. Re-inserting only when the ANSWER changes makes the position
   * settle.
   */
  let placedIn: Element | null = null;
  let placedBefore: Node | null = null;

  /** The latest pointer position, drained once per frame. */
  let pending: Point | null = null;

  /**
   * The pointer position settle() last answered for. Reference compare:
   * every pointermove builds a fresh object, so inequality IS "the
   * pointer moved since the last answer" — which is what lets the frame
   * loop skip the whole hit-test on frames where nothing changed.
   */
  let settledAt: Point | null = null;

  /** The pointer a mid-drag Escape belongs to, so its late release can
   *  still swallow the click — see onEscape() and pointerup. */
  let escapedPointer: number | null = null;

  /**
   * The countdown a finger is serving on the handle, or null.
   *
   * Non-null means "this press could become a drag but has not earned it
   * yet" — the state a mouse press skips entirely. See HOLD_MS.
   */
  let holdTimer: number | null = null;

  /** Whether the hold has been served and the gesture is the drag's. */
  let holdArmed = false;

  /**
   * Whether the pointer has actually gone anywhere since the drag began.
   *
   * ⚠️ ONLY A HOLD CAN MAKE THIS FALSE ON A LIVE DRAG. A mouse becomes
   * active BY moving, so for a mouse this is true the moment it matters.
   * A finger becomes active by standing still, so a hold the reader
   * thinks better of — pick a row up, put it down — would otherwise
   * release as a drop and post a reorder that reorders nothing.
   */
  let travelled = false;

  /**
   * Refuse the browser the scroll it was about to make.
   *
   * ⚠️ NEEDED BECAUSE THE HANDLE NO LONGER CARRIES `touch-action: none`.
   * That property is read once, when the finger lands — changing it
   * mid-gesture does nothing to the touch already in flight — so an armed
   * drag has to say no to each move instead. Bound `{passive: false}`, or
   * the browser ignores the preventDefault and scrolls anyway; and only
   * for the drag's lifetime, so the rest of the time the page scrolls
   * from wherever it always did.
   *
   * ⚠️ AND ONLY WHILE IT IS STILL CANCELLABLE. Once a pan has begun the
   * browser sends uncancellable moves, and calling preventDefault on one
   * is a console warning per frame for no effect.
   *
   * ⚠️ A SECOND COPY OF `helpers.ts`'s, as it was in the IIFE — same body, a
   * DIFFERENT listener identity, which is the point: `removeEventListener`
   * below takes off exactly the one this engine added and never one bound
   * elsewhere — `agenda.js` used to bind its own off the same global, until
   * round 3 (`697834c1`) deleted it; this engine is the ONE publisher of
   * `window.TasksDrag` now (see this file's own top docblock), so there is
   * no other listener left to confuse it with. The import is aliased above
   * for it.
   */
  function refuseTouchScroll(event: TouchEvent): void {
    if (event.cancelable) {
      event.preventDefault();
    }
  }

  /**
   * Give up on a hold in progress, leaving the press to the page.
   */
  function clearHold(): void {
    if (holdTimer !== null) {
      window.clearTimeout(holdTimer);
      holdTimer = null;
    }

    if (holdArmed) {
      // `{passive: false}` is not part of `EventListenerOptions`, which is all
      // `removeEventListener` declares — the browser reads only `capture` off
      // it. Passed verbatim, as this engine always has, so the pair of calls
      // stays one text.
      document.removeEventListener('touchmove', refuseTouchScroll, { passive: false } as AddEventListenerOptions);
      holdArmed = false;
    }

    if (item) {
      item.classList.remove('is-drag-held');
    }
  }

  function zonesFor(): Element[] {
    return Array.prototype.slice.call(container.querySelectorAll(options.zoneSelector));
  }

  /**
   * The zone under the pointer.
   *
   * ⚠️ Hit-testing is settle()'s job now — one elementFromPoint per
   * frame, shared with hoverAt() — so this only interprets the element
   * it is handed. What keeps the held thing out of that hit-test is
   * `pointer-events: none`: on the live item (`.is-dragging`) because
   * it travels under the pointer, and on the ghost
   * (`.tasks-drag-ghost`) because in preview mode the ghost is what
   * rides there — a preview ITEM never moves, and its own zone is a
   * legitimate answer.
   *
   * @param under What the frame's hit-test returned.
   */
  function zoneAt(under: MaybeClosest): Element | null {
    const dragged = item;

    if (!under || !under.closest) {
      return null;
    }

    const zone = under.closest(options.zoneSelector);

    if (zone && options.accepts && !options.accepts(dragged, zone)) {
      return null;
    }

    return zone && container.contains(zone) ? zone : null;
  }

  /** The zone currently under the pointer, so it can be un-marked. */
  let marked: Element | null = null;

  /**
   * Say which zone would take the drop.
   */
  function markZone(zone: Element | null): void {
    if (marked === zone) {
      return;
    }

    if (marked) {
      marked.classList.remove('is-drop-target');
    }

    marked = zone;

    if (marked) {
      marked.classList.add('is-drop-target');
    }
  }

  /**
   * Say which row the drop lands against, and on which edge.
   *
   * One row at a time, like markZone(): the previous marker comes off
   * the moment the answer changes, so at every instant exactly one line
   * on screen claims the slot.
   *
   * @param edge 'before' | 'after'
   */
  function markSlot(row: Element | null, edge: string | null): void {
    if (slotRow === row && slotEdge === edge) {
      return;
    }

    if (slotRow) {
      slotRow.classList.remove('is-drop-before', 'is-drop-after');
    }

    slotRow = row;
    slotEdge = edge;

    if (slotRow) {
      slotRow.classList.add(edge === 'after' ? 'is-drop-after' : 'is-drop-before');
    }
  }

  /**
   * The hover target under the pointer, if any spec takes it.
   *
   * First matching spec wins, in the order the caller listed them — the
   * caller knows which surface should speak first when two overlap.
   *
   * @param under The frame's one hit-test result.
   */
  function hoverAt(at: Point, under: MaybeClosest): { el: Element; spec: DragHoverTarget } | null {
    const specs = options.hoverTargets || [];

    if (specs.length === 0 || !under || !under.closest) {
      return null;
    }

    for (let i = 0; i < specs.length; i++) {
      const el = under.closest(specs[i].selector);

      if (el && el !== item && container.contains(el) && specs[i].accepts(item, el, at)) {
        return { el: el, spec: specs[i] };
      }
    }

    return null;
  }

  /** How far a pointer may wander, in px, and still be "holding". */
  const DWELL_WOBBLE = 4;

  /**
   * Track the pointer's dwell on hover targets, arming and disarming.
   *
   * ⚠️ THE CLOCK MEASURES STILLNESS, NOT RESIDENCE. It resets when the
   * pointer moves onto a different target, off all of them — or by more
   * than a few px on the SAME one, because a slow careful drag can take
   * longer than the dwell to cross one row's band, and "passing through
   * slowly" must not read as "holding". Frame-based, so under a
   * throttled tab the dwell simply takes longer, which errs toward not
   * arming.
   *
   * @param under The frame's one hit-test result.
   */
  function trackHover(at: Point, under: MaybeClosest): void {
    const over = hoverAt(at, under);

    if (!over) {
      hoverCandidate = null;
      disarmHover();

      return;
    }

    if (hoverArmed && hoverArmed.el === over.el) {
      return;
    }

    if (hoverCandidate && hoverCandidate.el === over.el) {
      if (
        Math.abs(at.x - hoverCandidate.at.x) > DWELL_WOBBLE
        || Math.abs(at.y - hoverCandidate.at.y) > DWELL_WOBBLE
      ) {
        // Still travelling; the hold starts over, from here.
        hoverCandidate.at = { x: at.x, y: at.y };
        hoverCandidate.since = window.performance.now();

        return;
      }

      if (window.performance.now() - hoverCandidate.since >= (over.spec.dwellMs || 0)) {
        armHover(over);
      }

      return;
    }

    disarmHover();
    hoverCandidate = {
      el: over.el,
      spec: over.spec,
      at: { x: at.x, y: at.y },
      since: window.performance.now()
    };

    if ((over.spec.dwellMs || 0) === 0) {
      armHover(over);
    }
  }

  function armHover(over: { el: Element; spec: DragHoverTarget }): void {
    disarmHover();
    hoverArmed = { el: over.el, spec: over.spec };
    over.el.classList.add(over.spec.markClass || 'is-nest-target');

    if (typeof over.spec.onArm === 'function') {
      over.spec.onArm(over.el, item);
    }
  }

  function disarmHover(): void {
    if (hoverArmed) {
      hoverArmed.el.classList.remove(hoverArmed.spec.markClass || 'is-nest-target');
      hoverArmed = null;
    }
  }

  /**
   * Put the item in a zone, before a given node — unless it is already
   * exactly there.
   */
  function placeIn(zone: Element, before: Node | null): void {
    // ⚠️ `item` IS NON-NULL HERE AND TYPESCRIPT CANNOT SEE IT. settle() is this
    // function's only caller and returns at its own first line on a null one;
    // nothing between that guard and this call can clear it. Aliased once
    // rather than asserted twice.
    const held = item as Element;

    // `before === item` would be asking to insert it before itself.
    if (before === held) {
      return;
    }

    if (zone === placedIn && before === placedBefore) {
      return;
    }

    placedIn = zone;
    placedBefore = before;
    zone.insertBefore(held, before);
  }


  /**
   * The drag's frame loop: edge-scroll, then re-answer what changed.
   *
   * ⚠️ THE ONLY DRIVER. pointermove just records the position; this
   * loop drains it — one settle per frame, however often the pointer
   * reports — and it is also what answers while the pointer holds
   * STILL: edge-scrolling (a touch drag cannot scroll any other way;
   * pointermove's preventDefault is exactly what stops the page moving
   * under a drag) and a hover dwell maturing.
   *
   * ⚠️ AND IT SKIPS THE FRAMES WHERE NOTHING CHANGED. settle() runs
   * when the pointer moved since the last answer (settledAt is a
   * reference compare — every pointermove builds a fresh object), when
   * a scroll shifted the boxes under a still pointer, or while a dwell
   * clock is running. A live drag held motionless does none of those,
   * so the board and the calendar stop paying layout reads for a
   * pointer that is not going anywhere — which is also what keeps a
   * reflow-prone live zone from being re-asked into oscillation.
   */
  function autoScroll(): void {
    if (!item || !active) {
      scrolling = false;

      return;
    }

    // ⚠️ THE NEXT FRAME IS BOOKED BEFORE THE WORK, NOT AFTER IT.
    // settle() reads layout and writes the DOM, and a throw in there
    // used to take the whole loop with it: the request below never
    // ran, `scrolling` stayed true so beginDrag() would not restart
    // it, and from that moment the engine was DEAF for the rest of
    // the page's life — pointermove kept filling `pending`, nothing
    // ever drained it, and every later drop resolved against
    // wherever the item had been left. One bad frame on the calendar
    // silently broke dragging on the board, the list, the timeline
    // and the space pages too, since they all share this file and a
    // page holds them one at a time. Re-arming first costs nothing
    // (a rAF requested from inside a rAF callback fires next frame
    // either way) and keeps a thrown error loud rather than fatal.
    window.requestAnimationFrame(autoScroll);

    if (pending) {
      let tookX: number | boolean = false;
      let tookY: number | boolean = false;

      for (let i = 0; i < scrollers.length; i++) {
        const took = nudge(scrollers[i], pending);
        tookX = tookX || took.x;
        tookY = tookY || took.y;

        if (tookX && tookY) {
          break;
        }
      }

      // The calendar strip turns a whole pane, never nudged: it is not among
      // `scrollers` (a descendant of the container, not an ancestor).
      const flipped = flipStrip(pending);
      const scrolled = nudgeWindow(pending, tookX, tookY) || tookX || tookY || flipped;
      const dwellRunning = hoverCandidate !== null && hoverArmed === null;

      if (pending !== settledAt || scrolled || dwellRunning) {
        settle();
      }
    }
  }

  /**
   * Escape drops the drag where it began, as if it never happened.
   *
   * ⚠️ Bound only while a drag is active, so the rest of the time the
   * key still means what the page says it means — and stopped here so a
   * drawer behind the drag does not read the same press as "close".
   */
  function onEscape(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !item || !active) {
      return;
    }

    event.stopPropagation();
    event.preventDefault();

    // The live gesture moved the item as the pointer travelled; put
    // it back. A preview item never left.
    if (!previewOn && origin && origin.parent) {
      origin.parent.insertBefore(item, origin.next);
    }

    // The reader still has the pointer down; the release lands on
    // whatever row is under it, and the click that follows would open
    // the drawer there. Swallow now for a quick release — and
    // remember the pointer, because swallowNextClick()'s window is
    // 400ms and "wait, no" often holds longer than that. The eventual
    // pointerup finds this id and swallows again.
    escapedPointer = pointerId;
    swallowNextClick();
    cancel();
  }

  /**
   * The release net: a pointerup or pointercancel that never reaches
   * the container.
   *
   * ⚠️ Without capture — which is explicitly best-effort — a release
   * outside the container fires on nothing this engine listens to, and
   * the drag stayed armed forever: the frame loop kept running, the
   * ghost stayed pinned, `body.tasks-dragging` kept selection off
   * page-wide and the Escape listener kept eating the key. When the
   * release lands INSIDE, the container's own handler runs first
   * (bubble order) and cancel() has already cleared `item`, so this is
   * a no-op.
   */
  function onDocRelease(event: PointerEvent): void {
    if (!item || event.pointerId !== pointerId) {
      return;
    }

    if (active) {
      if (!previewOn && origin && origin.parent) {
        try {
          origin.parent.insertBefore(item, origin.next);
        } catch {
          // The anchor left in a concurrent redraw; the item
          // stays where the live drag had it.
        }
      }

      swallowNextClick();
    }

    cancel();
  }

  function cancel(): void {
    // ⚠️ FIRST, and while `item` is still set: clearHold() takes the
    // hold class off the row it was put on, and there is no other
    // handle on that element once this function has finished.
    clearHold();

    document.body.classList.remove('tasks-dragging');
    document.removeEventListener('keydown', onEscape, true);
    document.removeEventListener('pointerup', onDocRelease);
    document.removeEventListener('pointercancel', onDocRelease);

    if (item) {
      item.removeAttribute('draggable');
    }

    pending = null;
    placedIn = null;
    placedBefore = null;

    if (item) {
      item.classList.remove('is-dragging');
      item.classList.remove('is-drag-source');
    }

    if (ghost && ghost.parentNode) {
      ghost.parentNode.removeChild(ghost);
    }

    ghost = null;
    landing = null;
    hoverCandidate = null;
    settledAt = null;

    disarmHover();
    markSlot(null, null);
    markZone(null);

    item = null;
    origin = null;
    active = false;
    travelled = false;
    pointerId = null;
  }

  // ⚠️ THE NATIVE DRAG IS REFUSED BEFORE IT CAN RACE US, and this is the
  // listener that makes an <a> draggable at all.
  //
  // An anchor is a native drag source with no attribute asked for, and
  // the browser decides a press has become one after about THREE pixels
  // of travel. THRESHOLD here is six. So on a link-shaped item the
  // browser always won: `dragstart` fired first, the pointer stream was
  // cancelled, and beginDrag() — which is where `draggable="false"` used
  // to be set — never ran. The reader got a ghost image of a URL and a
  // row that would not move, every time, with no error anywhere.
  //
  // Every other item this product drags is a <div>, a <tr> or a <span>,
  // which is why nothing else in the product ever showed it: the notes
  // list is the one screen whose row is a link (see note-row.blade.php,
  // which wants the row to be openable in a new tab), and the calendar
  // says the same thing from the other side — its chip is a SPAN, not a
  // link, deliberately.
  //
  // Refused for every press that lands inside an item, not only while a
  // drag runs: these rows are never meant to be dragged INTO anything,
  // and a text selection dragged out of one is not a gesture either.
  container.addEventListener('dragstart', function (event: Event): void {
    const from = event.target as unknown as MaybeClosest;

    if (from && from.closest && from.closest(options.itemSelector)) {
      event.preventDefault();
    }
  });

  container.addEventListener('pointerdown', function (raw: Event): void {
    // ⚠️ `container` IS AN `Element`, AND `ElementEventMap` NAMES ONLY THE TWO
    // fullscreen events — so `lib.dom` types a listener bound through it as
    // taking a bare `Event`. This one is bound to 'pointerdown' and nothing
    // but a PointerEvent can reach it. Same at 'pointermove' and 'pointerup'.
    const event = raw as PointerEvent;
    // ⚠️ `button` IS A REQUIRED `number` IN `lib.dom` AND THE CHECK IS STILL
    // NOT REDUNDANT: it reads "if the browser said which button, it must be
    // the primary one", and this engine's own tests dispatch bare objects.
    const button = (event as { button?: number }).button;

    if (button !== undefined && button !== 0) {
      return;
    }

    // ⚠️ ONE GESTURE AT A TIME. A second finger on another grip used
    // to re-arm the engine over a live drag: `item` was reassigned,
    // the first pointer's release then failed the id check, and the
    // first ghost — whose only reference just got overwritten — stayed
    // pinned to the screen until a reload. The first drag keeps the
    // engine; a second press waits its turn.
    if (item && active) {
      return;
    }

    const from = event.target as unknown as MaybeClosest;
    const target = from && from.closest ? from.closest(options.itemSelector) : null;

    if (!target || !container.contains(target)) {
      return;
    }

    // ⚠️ ASKED EVERY TIME, not once at enable(). A page can turn its
    // own dragging off long after this was registered — the list does
    // exactly that when it enters selection mode — and hiding the grip
    // is not enough on its own, because a mouse never needed the grip
    // (see mayStart). A drag registered at load and never re-asked is
    // how a row still reorders under a reader who is only ticking it.
    if (options.canStart && !options.canStart(target)) {
      return;
    }

    let handle = options.handleSelector && from && from.closest
      ? from.closest(options.handleSelector)
      : null;

    // ⚠️ A SECOND HANDLE THAT ONLY A MOUSE HONOURS. The list's section
    // heading drags from anywhere along the strip, which is what every
    // outliner does and what the grip alone never suggested — but a
    // TOUCH that starts there has to stay a scroll, and a handle is
    // exactly what stops it being one (see mayStart). It also has to
    // carry `touch-action: none`, and a strip the width of the screen
    // wearing that is a page that will not scroll from its headings.
    //
    // So the grip stays the only handle a finger has, and the strip is
    // one for a pointer that can hover.
    if (!handle && event.pointerType === 'mouse'
      && options.mouseHandleSelector && from && from.closest) {
      handle = from.closest(options.mouseHandleSelector);
    }

    if (!mayStart(event.pointerType, !!handle, !!options.requireHandle)) {
      return;
    }

    // A mouse press on a control INSIDE the item belongs to the
    // control, not to the drag — unless it is the handle itself.
    //
    // ⚠️ "Inside", strictly. The item may itself be one of these: the
    // cross-module calendar draws each task as an <a> so it can be
    // opened in a new tab, and refusing the whole element made those
    // chips undraggable while the identical <span> chips on a space's
    // own calendar dragged fine. The click that would follow the link
    // is swallowed after a real drag, further down.
    const interactive = from && from.closest ? from.closest(INTERACTIVE) : null;

    // ⚠️ AND IT APPLIES INSIDE A HANDLE THAT CONTAINS CONTROLS, which
    // it used to skip outright: matching a handle meant the press was
    // the drag's, full stop. That held while every handle in the product
    // was a grip — a <span> holding one <i> — and stopped holding the
    // day the list's section heading became its own handle. The strip
    // holds the name as a text field and the buttons that add, fold and
    // rename: with the old test, selecting a word of the name dragged
    // the section instead.
    //
    // ⚠️ TWO ESCAPES, and both are about a handle that IS or CONTAINS
    // the match. A handle that is itself a <button> is still a handle,
    // and a grip nested inside one — `closest` walks UP, so the match
    // can be an ancestor of the handle — is the press the drag wants.
    const ownsHandle = handle
      && (interactive === handle || (interactive && interactive.contains(handle)));

    if (!ownsHandle && interactive && interactive !== target && target.contains(interactive)) {
      return;
    }

    // ⚠️ A SECOND FINGER ENDS THE FIRST ONE'S CLAIM. The guard at the
    // top of this handler turns away a press made during a LIVE drag;
    // a press made during a HOLD reaches here and takes `item` over,
    // which would leave the first finger's timer to arm a drag on the
    // second finger's row from the first finger's start position.
    clearHold();

    item = target;
    origin = { parent: target.parentNode, next: target.nextSibling };
    startX = event.clientX;
    startY = event.clientY;
    active = false;
    pointerId = event.pointerId;
    escapedPointer = null;

    // ⚠️ HERE, NOT IN beginDrag(). The browser decides a press has
    // become a native drag long before this engine does — see the
    // dragstart refusal above — so an attribute set once the drag was
    // live was always set too late. Set on the press, which is the last
    // moment that is still earlier than the browser's own threshold.
    // The dragstart listener is what actually holds the line; this
    // spares the browser starting a gesture it will only have refused.
    item.setAttribute('draggable', 'false');

    // ⚠️ A FINGER PAYS FOR THE GESTURE BEFORE IT GETS IT. The handle
    // scrolls the page like everything else until this timer fires —
    // see HOLD_MS for why it has to. A mouse skips the whole thing and
    // arms on movement, as it always did.
    if (needsHold(event.pointerType)) {
      holdTimer = window.setTimeout(armHold, HOLD_MS);

      // ⚠️ THE RELEASE NET COVERS THE HOLD TOO, and not only the drag
      // it may become. A hold is the one window where a press is
      // being tracked with no listener on the document to hear it
      // end: a release the container never sees would leave the timer
      // to arm a drag on a finger that is no longer on the glass, and
      // that drag has nothing left to end it. Registering the same
      // pair beginDrag() registers is free — addEventListener ignores
      // a duplicate — and cancel() takes both off either way.
      document.addEventListener('pointerup', onDocRelease);
      document.addEventListener('pointercancel', onDocRelease);
    }
  });

  /**
   * Turn the press being tracked into a live drag.
   *
   * ⚠️ TWO CALLERS, AND THAT IS THE POINT. A mouse gets here by moving
   * far enough (see THRESHOLD); a finger gets here by holding still long
   * enough (see HOLD_MS), before it has moved at all. Everything below
   * used to live inline in pointermove, where the second caller could not
   * reach it.
   *
   * @param x Where the pointer is, for the ghost's first frame.
   */
  function beginDrag(x: number, y: number): void {
    // ⚠️ `item` AND `pointerId` ARE BOTH SET AT BOTH CALL SITES AND
    // TYPESCRIPT CANNOT SEE IT. armHold() returns on a null `item` before it
    // gets here, pointermove's handler returns at its own first line on one,
    // and `pointerId` is written in pointerdown before either path exists.
    // Aliased once rather than asserted six times.
    const held = item as Element;

    // ⚠️ BEFORE ANYTHING IS MEASURED. Every box read from here to the
    // drop is read on this answer, so it has to be settled first.
    acrossAxis = resolveAxis();
    active = true;

    if (previewOn) {
      // The item stays where it is, dimmed; what travels is the
      // ghost. NOT `is-dragging` — that class carries
      // `pointer-events: none` for the live gesture's
      // hit-testing, and a preview item is not in the pointer's
      // way.
      held.classList.add('is-drag-source');

      ghost = document.createElement('div');
      // ⚠️ tasks-shell rides along because the ghost hangs off
      // <body>, outside the page shell — without it every token
      // in its own styling resolves to nothing, the same trap
      // the drawer documents.
      ghost.className = 'tasks-shell tasks-drag-ghost';
      // `previewOn` IS `typeof options.preview === 'function'`, taken at
      // registration; the member is read fresh here exactly as this engine
      // has always read it.
      ghost.textContent = (options.preview as (candidate: Element) => string)(held) || '';
      // Placed before it is appended, or it paints one frame at
      // the viewport's top-left corner.
      ghost.style.transform = 'translate(' + (x + 14) + 'px, ' + (y + 10) + 'px)';
      document.body.appendChild(ghost);
    } else {
      held.classList.add('is-dragging');
    }

    // What this drag can push against, and the loop that pushes.
    scrollers = scrollableAncestors(container);

    if (!scrolling) {
      scrolling = true;
      window.requestAnimationFrame(autoScroll);
    }

    // Capture-phase, ahead of every bubble-phase Escape on the
    // page — though capture listeners bound earlier (the drawer's
    // own chain) still run first — and bound only for the drag's
    // lifetime, so the rest of the time the key still means what
    // the page says.
    document.addEventListener('keydown', onEscape, true);

    // The release net — see onDocRelease().
    document.addEventListener('pointerup', onDocRelease);
    document.addEventListener('pointercancel', onDocRelease);

    // ⚠️ A drag over a table selects its text. The pointer is down
    // and moving across rows, which is exactly the gesture that
    // selects — so the reader ends a drag holding a blue smear
    // across half the list. Set on <body> because the selection a
    // drag makes is not confined to the container it started in.
    document.body.classList.add('tasks-dragging');

    // Captured only once the drag is real, so a press that turns
    // out to be a scroll or a click is never stolen from the page.
    //
    // Guarded: setPointerCapture THROWS if the pointer is no longer
    // active — a release that raced the move, or a pointer the
    // browser has already forgotten — and an exception here aborts
    // the move handler, which leaves the reader holding a row that
    // no longer follows the cursor. Capture is an improvement to
    // the drag, not a precondition for it.
    //
    // ⚠️ AND THE FEATURE DETECT SURVIVES THE MOVE. `lib.dom` swears
    // `setPointerCapture` is always there, so the element is read through a
    // shape that admits its absence rather than have the guard deleted.
    try {
      const capturable = held as unknown as { setPointerCapture?: (id: number) => void };

      if (capturable.setPointerCapture) {
        capturable.setPointerCapture(pointerId as number);
      }
    } catch {
      // Without capture the drag still tracks; it only stops
      // tracking if the pointer leaves the container.
    }

    // ⚠️ THE FIRST POSITION IS SEEDED HERE, not left to the next move.
    // A hold-started drag becomes live with the finger standing still,
    // so there may be no further pointermove for a while — without
    // this the frame loop has nothing to settle and the reader holds a
    // row with no slot line under it until they move.
    pending = { x: x, y: y };
  }

  /**
   * The hold is served: the gesture belongs to the drag now.
   */
  function armHold(): void {
    holdTimer = null;

    if (!item || active) {
      return;
    }

    holdArmed = true;

    // From here the browser must not pan — see refuseTouchScroll().
    document.addEventListener('touchmove', refuseTouchScroll, { passive: false });

    // ⚠️ THE ONLY THING THAT SAYS THE HOLD WORKED. A finger covers the
    // grip it is holding, so the feedback has to be on the row: without
    // it the reader has no way to tell a drag they may now make from a
    // press the page ignored, and the usual answer is to press harder.
    item.classList.add('is-drag-held');

    beginDrag(startX, startY);
  }

  container.addEventListener('pointermove', function (raw: Event): void {
    const event = raw as PointerEvent;

    if (!item || event.pointerId !== pointerId) {
      return;
    }

    if (active) {
      travelled = travelled || movedEnough(event.clientX - startX, event.clientY - startY);
    }

    if (!active) {
      // ⚠️ A FINGER STILL SERVING ITS HOLD HAS NOT AGREED TO DRAG,
      // and a finger that has travelled this far never will — it is
      // scrolling. Dropped outright rather than left tracking: the
      // browser owns the gesture from here, and a candidacy still
      // sitting in `item` would arm the drag the moment the hold's
      // timer fired under a page already moving.
      if (holdTimer !== null) {
        if (!stillHolding(event.clientX - startX, event.clientY - startY)) {
          // cancel() rather than nulling the three fields by
          // hand: it also takes off the release net the hold
          // registered, and everything else it clears is already
          // clear on a drag that never started.
          cancel();
        }

        return;
      }

      if (!movedEnough(event.clientX - startX, event.clientY - startY)) {
        return;
      }

      // This branch IS the movement test, so the drag has travelled
      // by the time it begins. The hold branch has not.
      travelled = true;
      beginDrag(event.clientX, event.clientY);
    }

    // Stops the page rubber-banding under a drag in progress. Only ever
    // reached after the drag has started, so an ordinary scroll is
    // untouched.
    event.preventDefault();

    // ⚠️ ONE REORDER PER FRAME, not one per event. A pointer reports
    // far more often than the screen repaints — so only the latest
    // position is kept, and the frame loop drains it: a fresh object
    // per event is what lets the loop see "moved since last answered"
    // as a reference compare against settledAt.
    pending = { x: event.clientX, y: event.clientY };
  });

  /**
   * The rows a ZONE is measured by, the held item aside.
   *
   * ⚠️ options.zoneItemSelector, NOT the engine's own itemSelector, when
   * the caller gave one: the list's two engines each DRAG one kind of
   * row but DROP into the other kind's groups, and measuring a child
   * group with the top-level selector read it as empty — so no slot
   * line was ever drawn there and every cross-kind drop landed first.
   * One measurer for both gestures, so the preview's marker and the
   * live insert cannot disagree about where a pointer's slot falls.
   */
  function zoneItems(zone: Element): Element[] {
    const found: Element[] = Array.prototype.slice.call(
      zone.querySelectorAll(options.zoneItemSelector || options.itemSelector)
    );

    return found.filter(function (candidate) { return candidate !== item; });
  }

  /**
   * Work out where the held item belongs now, and put it there.
   *
   * Runs at most once a frame, from the pointer position last reported.
   */
  function settle(): void {
    if (!item || !active || !pending) {
      return;
    }

    const at = pending;
    settledAt = at;

    // The ghost rides the pointer whether or not there is a zone
    // under it — losing it over a gap would read as the drag ending.
    if (ghost) {
      ghost.style.transform = 'translate(' + (at.x + 14) + 'px, ' + (at.y + 10) + 'px)';
    }

    // ⚠️ ONE HIT-TEST PER FRAME, shared by the hover targets and the
    // zone. What keeps the held thing out of it: the live item and
    // the ghost both carry pointer-events: none.
    const under = document.elementFromPoint(at.x, at.y);

    // ⚠️ HOVER TARGETS SPEAK FIRST. While one is armed the zone and
    // the slot are withdrawn: one gesture must mean one thing, and the
    // release belongs to the target.
    trackHover(at, under);

    if (hoverArmed) {
      markSlot(null, null);
      markZone(null);
      landing = null;

      return;
    }

    const zone = zoneAt(under);

    if (previewOn) {
      if (!zone) {
        markSlot(null, null);
        markZone(null);
        landing = null;

        return;
      }

      const others = zoneItems(zone);

      const plan = markerPlan(others.length, insertionIndex(
        others.map(span),
        along(at)
      ));

      // An empty group has no row to carry the marker, so the zone
      // itself is tinted — the one case that highlight survives in
      // preview mode. Everywhere else it stays off: the marked row
      // already says both which group and which slot, and a
      // zone-wide tint shouts over it.
      if (plan.kind === 'zone') {
        markSlot(null, null);
        markZone(zone);
        landing = { zone: zone, before: firstSlot(zone, options.headerSelector) };

        return;
      }

      markZone(null);
      markSlot(others[plan.at], plan.kind);
      landing = {
        zone: zone,
        // ⚠️ After the last ITEM, not at the end of the zone — the
        // same rule the live gesture states below: a zone can hold
        // things that belong at its foot, like the list's "add
        // task" row.
        before: plan.kind === 'after' ? others[plan.at].nextSibling : others[plan.at]
      };

      return;
    }

    // ⚠️ MARK THE ZONE. In the list a drag is rows shifting by a few
    // pixels inside a dense table — the reader can see that SOMETHING
    // moved and not what they are aiming at. The board says it by
    // geometry: a card visibly crosses into another column. A table has
    // to say it out loud.
    markZone(zone);

    if (!zone) {
      return;
    }

    const siblings = zoneItems(zone);

    const index = insertionIndex(siblings.map(span), along(at));

    if (index >= siblings.length) {
      // ⚠️ After the last ITEM, not at the end of the zone. A zone
      // can hold things that are not items and belong at its foot —
      // the list's "add task" row, and the composer input while it is
      // open — and appending past them puts the dropped row below a
      // control that is meant to stay last.
      const last = siblings.length === 0 ? null : siblings[siblings.length - 1];

      placeIn(zone, last === null ? firstSlot(zone, options.headerSelector) : last.nextSibling);

      return;
    }

    placeIn(zone, siblings[index]);
  }

  /**
   * A refused drop: put the item back where the gesture began, say so.
   *
   * ⚠️ UNCONDITIONAL restore, preview included. A preview ITEM usually
   * never moved — reinserting it at its own place is a no-op — but a
   * hover spec may have moved it itself (the collapsed-head drop files
   * the row into a hidden tbody before posting), and a refused post
   * used to leave it there: vanished from the list until a manual
   * reload.
   */
  function refusedDrop(dropped: Element, where: Origin | null): (error?: { message?: string } | null) => void {
    return function (error?: { message?: string } | null): void {
      // ⚠️ NOT A NODE THE PAGE HAS ALREADY DROPPED. A host that redraws from
      // its own state (the calendar's optimistic day, put back on a refusal)
      // has removed this node and drawn the item again; putting the removed
      // one back would draw it twice.
      if (where && where.parent && dropped.isConnected) {
        try {
          where.parent.insertBefore(dropped, where.next);
        } catch {
          // The origin anchor left in a concurrent redraw;
          // nothing safe to restore to.
        }
      }

      moveFailedToast(error);
    };
  }

  container.addEventListener('pointerup', function (raw: Event): void {
    const event = raw as PointerEvent;

    if (!item || event.pointerId !== pointerId) {
      // A drag Escape ended is still a held button: its eventual
      // release must not click through to the row under it, and
      // swallowNextClick()'s 400ms window from the KEY press has
      // often lapsed by now.
      if (escapedPointer !== null && event.pointerId === escapedPointer) {
        escapedPointer = null;
        swallowNextClick();
      }

      return;
    }

    if (!active) {
      cancel();
      return;
    }

    // ⚠️ A ROW PICKED UP AND PUT STRAIGHT DOWN IS NOT A MOVE. Only a
    // hold can get here — see `travelled` — and posting its release as
    // a drop would write a reorder that reorders nothing, and flash the
    // row as saved for it. The click is still swallowed: the reader saw
    // the row lift, and opening the drawer on the way down is not what
    // they asked for either.
    if (!travelled) {
      // ⚠️ AND THE LIVE GESTURE IS PUT BACK, for the reason
      // onDocRelease() puts it back: a live item is re-inserted by
      // settle() on the first frame after the hold arms, and cancel()
      // does not undo that. A preview item never left — detaching it
      // to "restore" it would only blur the focused row, which is the
      // same call the pointercancel handler makes.
      if (!previewOn && origin && origin.parent) {
        try {
          origin.parent.insertBefore(item, origin.next);
        } catch {
          // The anchor left in a concurrent redraw; the item
          // stays where the frame loop had it.
        }
      }

      swallowNextClick();
      cancel();
      return;
    }

    const dropped = item;
    const where = origin;
    const onTarget = hoverArmed;

    // ⚠️ Preview mode: the item never moved, so the zone is the one
    // settle() last resolved — not whatever tbody the item happens to
    // still sit in, which is where it STARTED.
    const slot = landing;
    const zone = previewOn
      ? (slot ? slot.zone : null)
      : dropped.closest(options.zoneSelector);

    // ⚠️ The click that follows this pointerup would open the drawer on
    // the task just dropped. Swallowed once, on the way up.
    swallowNextClick();

    cancel();

    // An armed hover target owns the release.
    //
    // ⚠️ Promise.resolve().then(...), not Promise.resolve(call): the
    // spec's onDrop runs synchronous DOM work before its fetch, and a
    // throw there would otherwise escape the catch — no restore, no
    // toast, a move that half-happened in silence.
    if (onTarget) {
      Promise.resolve()
        .then(function () { return onTarget.spec.onDrop(dropped, onTarget.el); })
        .catch(refusedDrop(dropped, where));

      return;
    }

    if (!zone) {
      // In preview mode there is nothing to put back — the item
      // never left its place.
      if (!previewOn && where && where.parent) {
        where.parent.insertBefore(dropped, where.next);
      }

      return;
    }

    if (previewOn) {
      // `zone` was built from `slot.zone` three lines up on this branch, so a
      // null `slot` left through the `!zone` return above; TypeScript cannot
      // carry that across the two statements.
      const previewSlot = slot as Landing;

      // ⚠️ The anchor was resolved a frame ago, and the release is
      // now. A concurrent redraw can detach it — inserting before a
      // node that left the zone throws, and inserting into a
      // detached zone quietly files the row into a tbody nobody can
      // see. Both read as "the world changed under the drop": do
      // nothing, visibly — the row never moved.
      if (!document.contains(zone) || (previewSlot.before && previewSlot.before.parentNode !== zone)) {
        return;
      }

      // The one DOM move of a preview drag, made only now that the
      // drop is real. `before === dropped` is a drop onto its own
      // slot.
      if (previewSlot.before !== dropped) {
        zone.insertBefore(dropped, previewSlot.before);
      }
    }

    // ⚠️ READ NOW, AND FROM THE DOM. The row is already in its slot —
    // the live gesture put it there frames ago, the preview one three
    // lines up — so this is the destination group as it actually
    // stands, not as it stood when the gesture began. That matters for
    // the pair below far more than for the index: a drag lasts seconds,
    // and live.js, another reader, or the composer can all have moved a
    // row in the same group meanwhile.
    const landed: Element[] = Array.prototype.slice.call(zone.querySelectorAll(options.itemSelector));
    const index = landed.indexOf(dropped);

    Promise.resolve()
      .then(function () {
        return options.onDrop(
          dropped,
          zone,
          index < 0 ? 0 : index,
          neighbourIds(landed, dropped)
        );
      })
      .catch(refusedDrop(dropped, where));
  });

  container.addEventListener('pointercancel', function (): void {
    // The browser took the gesture — a scroll won, or a system gesture
    // started. The LIVE item travelled and goes back; a preview item
    // never left, and detaching it to "restore" it would blur the
    // focused row for nothing.
    if (item && active && !previewOn && origin && origin.parent) {
      try {
        origin.parent.insertBefore(item, origin.next);
      } catch {
        // The anchor left in a concurrent redraw; the item stays
        // where the live drag had it.
      }
    }

    cancel();
  });
}

/**
 * `window.TasksDrag` — published HERE, at MODULE SCOPE, the instant this file
 * evaluates, and from ONE statement.
 *
 * ⚠️ ONE PUBLISHER, ONE OBJECT, `enable` INCLUDED. The IIFE this file replaces
 * built the pure half at its line 643 and hung `enable` on the result at its
 * line 2088, which left a window — inside one synchronous script, so nobody
 * could observe it — where the global existed without the member every caller
 * wants. Written as a single literal, that window is gone and there is exactly
 * one place to look for what the global holds.
 *
 * ⚠️ NOT AN EFFECT, AND NOT A HOOK. Two vanilla modules used to read this
 * global at EVALUATION time — `resources/js/app/agenda.js:850` guarded its
 * whole clock on `window.TasksDrag`, and `resources/js/app/task-drawer.js:10851`
 * guarded its sub-task list on `window.TasksDrag.enable` — and both were
 * loaded by `web/drawer.ts`, which never imported this module. Both files are
 * deleted now (`agenda.js` in round 3, `697834c1`, its arithmetic captured
 * into `ui/app/mine/agendaCalc.ts`; `task-drawer.js` in round 5, 2026-09-18 —
 * see `web/drawer.ts`'s own top docblock for both), so neither reads it;
 * this pass did not re-check whether any CURRENT synchronous reader still
 * needs the same guarantee. So the global has to be there the moment this
 * file runs, not after a React commit — the shape this file keeps regardless.
 *
 * ⚠️ AND NOTHING GUARANTEES THE ORDER, DELIBERATELY. `web/drawer.ts` never
 * imports this engine: the global is there only if some React drag surface
 * happened to import it first. Search and My work load the drawer WITHOUT it,
 * and there the rows simply do not drag — which is the arrangement
 * `web/app/mine/agendaDrag.ts:27-35` still describes from its own side;
 * `agenda.js:845-849` described the same thing from its, until round 3
 * (`697834c1`) deleted that file. Making the ordering deterministic would arm
 * a gesture on pages where it is deliberately absent.
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'`. `resources/js/ssr.tsx` globs
 * `Auth/**` and no app screen is server-rendered, so this cannot run without a
 * window today; the guard costs one comparison and is what stops that becoming
 * a crash the day the glob widens. `web/chrome/flashStore.ts` publishes its own
 * shim under the same guard, for the same reason.
 */
if (typeof window !== 'undefined') {
  (
    window as unknown as {
      TasksDrag: {
        insertionIndex: typeof insertionIndex;
        extent: typeof extent;
        edgeScroll: typeof edgeScroll;
        groundY: typeof groundY;
        groundX: typeof groundX;
        refuseTouchScroll: typeof refuseTouchScrollHelper;
        refuseContextMenu: typeof refuseContextMenu;
        buzz: typeof buzz;
        movedEnough: typeof movedEnough;
        mayStart: typeof mayStart;
        needsHold: typeof needsHold;
        stillHolding: typeof stillHolding;
        firstSlot: typeof firstSlot;
        markerPlan: typeof markerPlan;
        rowId: typeof rowId;
        neighbourIds: typeof neighbourIds;
        withNeighbours: typeof withNeighbours;
        scrollVelocity: typeof scrollVelocity;
        THRESHOLD: number;
        HOLD_MS: number;
        HOLD_SLOP: number;
        SCROLL_EDGE: number;
        SCROLL_MAX: number;
        INTERACTIVE: string;
        enable: typeof enable;
      };
    }
  ).TasksDrag = {
    insertionIndex: insertionIndex,
    extent: extent,
    edgeScroll: edgeScroll,
    groundY: groundY,
    groundX: groundX,
    refuseTouchScroll: refuseTouchScrollHelper,
    refuseContextMenu: refuseContextMenu,
    buzz: buzz,
    movedEnough: movedEnough,
    mayStart: mayStart,
    needsHold: needsHold,
    stillHolding: stillHolding,
    firstSlot: firstSlot,
    markerPlan: markerPlan,
    rowId: rowId,
    neighbourIds: neighbourIds,
    withNeighbours: withNeighbours,
    scrollVelocity: scrollVelocity,
    THRESHOLD: THRESHOLD,
    HOLD_MS: HOLD_MS,
    HOLD_SLOP: HOLD_SLOP,
    SCROLL_EDGE: SCROLL_EDGE,
    SCROLL_MAX: SCROLL_MAX,
    INTERACTIVE: INTERACTIVE,
    enable: enable
  };
}
