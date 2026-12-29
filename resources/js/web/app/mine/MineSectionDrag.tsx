/**
 * The DOM node a section heading is dragged by — the Tier B half of
 * `sectionDrag.ts`, wrapped around one `MineSectionHead`.
 *
 * `list-sections.js` needs three facts off a heading that Tier A cannot state:
 * that the strip is a mouse's drag handle, which `task_sections` row it names,
 * and what to write on the ghost. All three are `data-*` attributes, and
 * `@piju/ui` hands its primitives a closed allowlist — `dataSet` exists for
 * "reaching a module that already exists" (`packages/ui/primitives.tsx:99-124`)
 * and `MineSectionHead` uses it for the GRIP, which has to sit inside the
 * strip's own gutter. The strip itself is not a node Tier A can decorate that
 * way without claiming a drag it knows nothing about, so it gets a real
 * element here instead.
 *
 * ⚠️ IT WRAPS THE HEADING AND CARRIES NOTHING ELSE — no padding, no border, no
 * flex of its own. The strip below it is a `View` that draws the whole
 * `.tasks-section-head` box already; a wrapper that laid anything out would be
 * a second opinion about the same 32 pixels. The one style it does set is the
 * cursor, because `cursor` is refused in Tier A styles by name
 * (`packages/ui/style.ts:66`) and `app.css:7111-7117`'s own rule — "A cursor is
 * the only thing that tells a reader a surface is draggable before they try
 * it" — is about this exact strip. The controls inside take their own back
 * without help: react-native-web's `Pressable` sets `cursor: pointer` in its
 * own style (`exports/Pressable/index.js:143`) and a text `<input>` gets
 * `cursor: auto` from the browser's own sheet, which is the pair of
 * `is-draggable` overrides Blade has to write out.
 *
 * ⚠️ IT ARMS THE ENGINE, RATHER THAN THE PAGE DOING IT. The engine's container
 * is the grid — a Tier A `View` inside `MineListView`, which neither this file
 * nor the host may put a ref on. This wrapper is the nearest node either tier
 * can hold, so it walks up to the grid from its own ref and arms there. Every
 * heading does the same thing to the same element; `armMineSectionDrag()`'s
 * `WeakSet` makes all but the first a no-op, and its docblock says why the
 * handlers being written repeatedly is the same answer rather than a race.
 *
 * ⚠️ AND A HEADING NOBODY MAY REORDER WEARS NO MARKS AT ALL — Blade's own
 * `$canEdit && $isRealSection` (`list.blade.php:836`), whose comment states the
 * rule this file keeps: "Without the class the cursor would promise a move on
 * every heading and deliver one on some." The unsectioned bucket, every
 * derived bucket and "Assigned to me" therefore have no mouse handle here at
 * all — one step stricter than vanilla, which lets a mouse pick them up and
 * then refuses the landing through `accepts`. That refusal is still in
 * `sectionDrag.ts` as the second guard; this is the first.
 */

import React, { useLayoutEffect, useRef } from 'react';

import {
  armMineSectionDrag,
  MINE_SECTION_GROUP_ATTR,
  MINE_SECTION_HEAD_ATTR,
  MINE_SECTION_ID_ATTR,
  MINE_SECTION_NAME_ATTR,
  MINE_SECTION_ZONE_SELECTOR,
  type MineSectionDrop,
} from './sectionDrag';

export interface MineSectionDragProps {
  /** `MineListGroupShape.key` — what the optimistic reorder moves, and the only name this heading answers to. */
  groupKey: string;
  /**
   * The `task_sections` row id, or `null` for the unsectioned bucket, a
   * derived bucket and "Assigned to me" — `MineListGroup.isReal`'s own answer,
   * decided by the caller exactly as it decides `onRenameCommit`'s.
   */
  sectionId: string | null;
  /** The section's own name — the ghost's words while it is being carried. */
  name: string;
  /**
   * `window.TASKS_CAN_ARRANGE`, as a prop. False draws the heading with no
   * drag marks at all, whatever `sectionId` says.
   */
  canArrange: boolean;
  /**
   * A section landed. ⚠️ THE DOM IS ALREADY BACK WHERE IT WAS — apply
   * `moveSectionTo()` to your own ordered group keys and let React move it.
   *
   * Read through a ref, so the engine (armed once, for the life of the list)
   * always calls the CURRENT render's callback without this component having
   * to re-arm anything.
   */
  onSectionDropped: (drop: MineSectionDrop) => void;
  children: React.ReactNode;
}

export function MineSectionDrag(props: MineSectionDragProps): React.ReactElement {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const latest = useRef(props.onSectionDropped);
  const handlers = useRef({
    onSectionDropped: (drop: MineSectionDrop): void => {
      latest.current(drop);
    },
  });

  const draggable = props.canArrange && props.sectionId !== null && props.sectionId !== '';

  useLayoutEffect(() => {
    latest.current = props.onSectionDropped;
  });

  useLayoutEffect(() => {
    const box = boxRef.current;

    if (box === null) return;

    const zone = box.closest(MINE_SECTION_ZONE_SELECTOR);

    // No grid above this heading means the list is being rendered somewhere
    // that is not `MineListView` — a fixture, a story, a test — and there is
    // nothing to arm. The heading draws exactly as it would have.
    if (!(zone instanceof HTMLElement)) return;

    void armMineSectionDrag(zone, handlers.current);
    // Armed against the grid, which does not change under a heading, and the
    // callbacks are read through `latest` — so this asks once per mounted
    // heading and never again. There is nothing to unbind: see
    // `armMineSectionDrag()`'s own docblock on why a
    // cleanup that "tidied up" would be the bug.
  }, []);

  // ⚠️ THE ATTRIBUTES ARE ALL-OR-NOTHING. `sectionDrag.ts` reads the id and the
  // key off the SAME element it matched `mouseHandleSelector` against, and its
  // `accepts()` asks whether that element exists at all — so a heading that is
  // not draggable must carry none of them rather than an empty id.
  const marks = draggable
    ? {
        [MINE_SECTION_HEAD_ATTR]: '',
        [MINE_SECTION_ID_ATTR]: props.sectionId ?? '',
        [MINE_SECTION_GROUP_ATTR]: props.groupKey,
        [MINE_SECTION_NAME_ATTR]: props.name,
      }
    : {};

  return (
    <div ref={boxRef} {...marks} style={draggable ? { cursor: 'grab' } : undefined}>
      {props.children}
    </div>
  );
}
