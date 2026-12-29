/**
 * TaskRichBox — the React wrapper around `mountTaskRichBox()`, one instance
 * per box (the description, the comment composer). `TaskSurface.tsx` hands
 * this component's `island` prop into `TaskDetailView`'s existing
 * `descriptionEditor`/`history.composer` ReactNode slots — the same shape
 * `NotePane.tsx`'s own docblock describes for the identical reason: Tier A
 * cannot own a DOM hole, so the container (Tier B, this file) builds the
 * node and hands it down as a plain `React.ReactNode`.
 *
 * ⚠️ A LAYOUT EFFECT, matching `Notes.tsx`'s own editor effect — the box
 * owns its own chrome (`mountTaskRichBox()` builds it with
 * `web/rich/chrome.ts` and puts it into the host), so the cleanup that mount
 * returns unwires the nodes it actually wired rather than a fresh copy React
 * has already swapped in underneath it.
 *
 * ⚠️ THE EFFECT'S DEPENDENCY IS `island.boxId` ALONE, NOT THE WHOLE `island`
 * OBJECT. `TaskSurface.tsx` builds a fresh `island` literal on every render
 * (fresh `onCommit`/`onInput` closures included), and re-running this box's
 * mount effect on every keystroke elsewhere on the page would tear the
 * editor down and rebuild it — losing focus and the caret mid-sentence —
 * for no reason connected to the box itself. `boxId` is scoped to the task
 * (`TaskController::detailPayload()`'s own `'task-' . $found->id . '-…'`),
 * so it only changes when this is genuinely a DIFFERENT box: a different
 * task (`TaskPanelHost`'s own `key={readyData.task.id}` already forces a
 * full remount there regardless) or, within one task, never at all. Every
 * other field the mount function reads is read out of `islandRef.current`
 * AT CALL TIME instead — `onCommit`/`onInput` always run whatever the
 * LATEST render supplied, and `linksUrl()` is asked fresh on every `/`
 * lookup — the same "read through a ref so a moved value does not need a
 * fresh effect" shape `Notes.tsx`'s own `linksUrl` ref keeps for its board
 * picker.
 *
 * ⚠️ NOT KNOWABLE BY READING: whether a press inside this box's chrome
 * actually reaches `web/rich/editor.ts`'s own document-level `click`/`mousedown`
 * listeners depends on nothing between this host and the document being a
 * `@piju/ui` `Pressable` — `PressResponder.onClick` stops propagation for
 * every non-disabled one in the path, and `NotePane.tsx`'s own docblock on
 * the identical hazard ends with "Not knowable by reading: open the pane,
 * select a word, press Bold." Traced here: `descriptionEditor`/
 * `history.composer` are drawn inside a plain `View` in `TaskDetailView.tsx`
 * (`{props.description}{props.descriptionEditor}` and
 * `{props.composer !== undefined && <View style={styles.composer}>…`), with
 * no `Pressable` between either and the section's own root — but this
 * batch has not opened a browser to confirm the toolbar, the `/` menu, `@`
 * mentions or a bold press actually work.
 */

import React, { useLayoutEffect, useRef } from 'react';

import type { RoomEvent } from '../../proseEditor/types';
import { mountTaskRichBox, type TaskRichBoxIsland } from './taskRichEditor';

export interface TaskRichBoxProps {
  island: TaskRichBoxIsland;
  /**
   * ⚠️ NEW — THE 640px ROW-COUNT OVERRIDE. `island.chrome.rows` is written
   * by `web/rich/chrome.ts` as an inline `style="--rich-rows: N"` on the
   * box's own root — always `5` for the description and the comment composer
   * (`TaskController.php`'s own two `'rows' => 5`), because the SERVER sets
   * that number and has no opinion about the reader's current viewport.
   * `app-drawer.css`'s own
   * `@media (max-width: 640px)` block drops that to 3 by RESTATING the
   * `min-height` calc rather than overriding `--rich-rows` itself, scoped to
   * `.tasks-drawer-bar` — a class only the vanilla drawer partial ever
   * emits (`task-drawer.blade.php:104`), so it can never match this panel.
   *
   * This prop is this file's own equivalent: `undefined` (the comment-EDIT
   * box, which vanilla holds at an unconditional three rows regardless of
   * width — `task-detail.blade.php:1603`) leaves the server-baked value
   * alone entirely; a number sets `--rich-rows` to it, inline, on the SAME
   * element the server already stamped it on — "no stylesheet rule beats an
   * inline custom property without `!important`" is that partial's own
   * comment, and a second inline write simply wins over the first. See the
   * effect below for why this is its own prop rather than a field folded
   * into `island`.
   */
  rows?: number;
  /**
   * ⚠️ NEW — DEFECT 1's OWN SIGNAL. `web/rich/editor.ts`'s `syncExpanded()`
   * dispatches a bubbling `tasks:rich-popout` on the box's own root every
   * time the `/` menu, the emoji grid, the link panel or the link-menu
   * popover opens or closes — see that function's own docblock for why
   * these four, of the eight absolutely-positioned panels a rich box can
   * carry, are the ones that can grow past the box's bottom edge. This
   * component cannot decide what a popout OPENING should do to the page
   * around it — that is `TaskDetailView.tsx`'s `styles.sectionAbove`, a
   * Tier A concern — so it only forwards the event's own `detail.open`,
   * the same shape `onSubtask`/`onUploadError` already forward through
   * `islandRef`. `undefined` (the comment composer, the comment editor —
   * neither sits where a later section can paint over an open popout the
   * way the description's own band does) wires nothing at all.
   */
  onPopout?: (open: boolean) => void;
  testID?: string;
}

export function TaskRichBox(props: TaskRichBoxProps): React.ReactElement {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const islandRef = useRef(props.island);
  islandRef.current = props.island;

  useLayoutEffect(() => {
    const host = hostRef.current;

    if (host === null) {
      return undefined;
    }

    return mountTaskRichBox(host, {
      // Read once, at mount — see this file's own top docblock. The
      // description's own `editable`/`chrome`/`seededHtml`/`markdown` never
      // change within one task's lifetime (a reader's rights flipping mid-
      // session, unlikely, would need a fresh mount to pick up — reported
      // rather than solved, matching `TaskSurface.tsx`'s pre-existing
      // `defaultValue`-based description field, which had the identical
      // ceiling).
      chrome: islandRef.current.chrome,
      labels: islandRef.current.labels,
      seededHtml: islandRef.current.seededHtml,
      markdown: islandRef.current.markdown,
      boxId: islandRef.current.boxId,
      valueId: islandRef.current.valueId,
      editable: islandRef.current.editable,
      peopleUrl: islandRef.current.peopleUrl,
      // Read at CALL TIME through the ref, so a caller that closes over
      // fresher state (none does today) is still answered correctly without
      // this effect needing to re-run.
      linksUrl: islandRef.current.linksUrl === undefined ? undefined : () => islandRef.current.linksUrl?.() ?? null,
      onCommit: (markdown) => islandRef.current.onCommit?.(markdown),
      onInput: (markdown) => islandRef.current.onInput?.(markdown),
      // ⚠️ FORWARDED, AND LEAVING IT OUT MADE THE TOOLBAR'S SUB-TASK BUTTON A
      // SILENT NO-OP. This object is rebuilt field by field rather than spread,
      // so a callback missing from THIS list is `undefined` by the time
      // `taskRichEditor.ts:270` asks `if (island.onSubtask !== undefined)` —
      // and that guard is silent, so `⌘⇧↵` and the bar's own button dispatched
      // `tasks:rich-subtask` at a box nothing was listening to. Measured in a
      // browser on `/t/9`: `tasks:rich-task-query` on the same box reached its
      // listener and fetched, while this event produced no request and no
      // flash. ⚠️ `taskRichEditor.ts`'s own tests could not see it — they call
      // `mountTaskRichBox()` directly with a complete island, so the layer that
      // drops the prop is the one layer they skip.
      onSubtask: (title) => islandRef.current.onSubtask?.(title),
      // ⚠️ FORWARDED, THE SAME TWO REASONS AS `onSubtask` ABOVE: this object
      // is rebuilt field by field, so a field left out of this list is
      // `undefined` by the time `taskRichEditor.ts` asks whether to attach
      // `tasks:rich-upload` at all — the paperclip and the `/` menu's Image
      // entry would draw and silently do nothing when pressed, the exact
      // defect this whole round exists to close. `uploadsUrl` is read once,
      // matching `peopleUrl` above (task-scoped, never varies within one
      // task's lifetime); `onUploadError` is wrapped through the ref, matching
      // `onSubtask`, so a rerender's fresher `flash` closure is always the
      // one that runs.
      uploadsUrl: islandRef.current.uploadsUrl,
      onUploadError: (message) => islandRef.current.onUploadError?.(message),
      taskId: islandRef.current.taskId,
      // Through the ref, and called after this box unmounted (P6 review D-B): the last render's host answers.
      onKept: (text, stored, unloading) => islandRef.current.onKept?.(text, stored, unloading),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.island.boxId]);

  /**
   * ⚠️ NEW — `rows`'s OWN EFFECT, NEVER FOLDED INTO THE MOUNT ONE ABOVE.
   * That effect's dependency list is `island.boxId` ALONE, deliberately —
   * this file's own top docblock — so a keystroke elsewhere on the page
   * never tears the editor down mid-sentence. `narrow` (`TaskSurface.tsx`'s
   * own resize-WATCHED state, unlike Tier A's once-seeded folds) can flip
   * while the reader is genuinely typing in one of these two boxes, and a
   * `rows` dependency on THAT effect would rebuild the whole box — losing
   * focus and the caret — for a change that is purely cosmetic. This effect
   * only ever touches one CSS custom property on a node that already
   * exists; it never mounts or unmounts anything, and runs AFTER the effect
   * above in every commit (declaration order), so the box it looks up is
   * always there by the time it runs, mount or remount alike.
   *
   * `document.getElementById`, not a `hostRef` query — the box's own `id`
   * IS `island.boxId`, the same lookup `taskRichEditor.ts` already performs
   * internally, kept here for the identical reason: it is the element
   * `web/rich/chrome.ts` itself stamps `--rich-rows` onto, not merely
   * some ancestor of it. Setting the property on `hostRef.current` (an
   * ancestor of the box the mount puts into it) would NOT reach
   * `.tasks-rich-input`: the box's own root already carries an inline
   * `--rich-rows` from the server, and CSS inheritance takes the NEAREST
   * ancestor-or-self declaration, never a farther one — an outer write
   * would simply be shadowed.
   */
  useLayoutEffect(() => {
    if (props.rows === undefined) return undefined;

    const box = document.getElementById(props.island.boxId);

    if (box === null) return undefined;

    box.style.setProperty('--rich-rows', String(props.rows));

    return undefined;
  }, [props.rows, props.island.boxId]);

  const onPopoutRef = useRef(props.onPopout);
  onPopoutRef.current = props.onPopout;

  /**
   * ⚠️ NEW — `onPopout`'s OWN EFFECT, THE SAME SHAPE AS `rows`'s JUST
   * ABOVE and for the identical reason: `island.boxId` is the only
   * dependency, so a keystroke elsewhere on the page (a fresh `onPopout`
   * closure included — `TaskSurface.tsx` builds one on every render) never
   * tears the listener down and reattaches it. `onPopoutRef` is read at
   * CALL TIME, the same "read through a ref so a moved value does not need
   * a fresh effect" idiom the mount effect above already uses for
   * `onCommit`/`onInput`/`onSubtask`.
   *
   * `document.getElementById`, not `hostRef` — see `rows`'s own docblock:
   * the box `web/rich/editor.ts` dispatches `tasks:rich-popout` FROM is
   * `island.boxId`'s own element, a child of `hostRef.current` rather than
   * `hostRef.current` itself, and the event bubbles up from there.
   */
  useLayoutEffect(() => {
    const box = document.getElementById(props.island.boxId);

    if (box === null) return undefined;

    function onPopout(event: Event): void {
      const detail = (event as CustomEvent<{ open?: boolean }>).detail ?? {};

      onPopoutRef.current?.(detail.open === true);
    }

    box.addEventListener('tasks:rich-popout', onPopout);

    return () => box.removeEventListener('tasks:rich-popout', onPopout);
  }, [props.island.boxId]);

  /**
   * The description's live room (collab plan P6, `proseEditor/types.ts` `RoomPort`): the box
   * says it through events on its own root, never a callback, so this listens beside
   * `onPopout`'s and forwards through the same ref.
   */
  useLayoutEffect(() => {
    const box = document.getElementById(props.island.boxId);

    if (box === null) return undefined;

    const onRoom = (event: Event): void => islandRef.current.onRoom?.((event as CustomEvent<RoomEvent>).detail);

    box.addEventListener('prose:room', onRoom);

    return () => box.removeEventListener('prose:room', onRoom);
  }, [props.island.boxId]);

  return (
    <>
      {/*
        ⚠️ THE HIDDEN FIELD IS RENDERED HERE, AND LEAVING IT OUT COST A WHOLE
        ROUND. `web/rich/editor.ts` never stores anything itself: it MIRRORS the
        contenteditable into a plain field named by `data-rich-value`, and
        `taskRichEditor.ts:233` looks that element up with
        `document.getElementById(island.valueId)`. Its guard is
        `if (field !== null)`, which is silent — so with no field the box
        still paints, the toolbar still works, Bold still bolds, and NOTHING
        IS EVER SAVED. Measured in a browser: pressing Bold on a selection
        wrapped it in `<b>` on screen while `GET /items/506` came back with
        the description unchanged.

        ⚠️ AND NO TEST SAW IT — the container's tests mock this component, and
        this file's own tests asserted the mount call rather than the DOM it
        needs. `tsc` was clean and 122 tests passed over a save path that
        could not save.

        ⚠️ `defaultValue`, NOT `value`, AND SEEDED WITH THE MARKDOWN.
        `web/rich/editor.ts` writes `field.value` imperatively, so React must not
        own it; and `Notes.tsx`'s `NoteEditorWire` docblock records why the
        seed matters — "the field starts empty until `web/rich/editor.ts`
        serialises the box back into it, and a save that lands before the
        first keystroke stores nothing."

        `NotePane.tsx:612` renders exactly this element for the notes screen,
        as a hidden multiline `TextInput`; this is the Tier B spelling of the
        same thing.
      */}
      <textarea
        id={props.island.valueId}
        defaultValue={props.island.markdown}
        hidden
        readOnly
        aria-hidden="true"
        tabIndex={-1}
      />
      <div ref={hostRef} data-testid={props.testID ?? 'task-rich-box'} />
    </>
  );
}
