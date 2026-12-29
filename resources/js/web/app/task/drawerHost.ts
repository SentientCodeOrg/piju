/**
 * The DOM half of hosting `TaskDetailView` — what `TaskSurface.tsx` does around
 * the view, shared with the desktop's host (`apps/desktop/src/views/
 * DesktopTaskPanel.tsx`) so the two cannot drift.
 *
 * ⚠️ NO SEAM, NO `web/seams.ts`, NO `web/richEditor.ts` — a native host's
 * bundle cannot reach either (see `web/rich/host.ts`'s own docblock). The
 * rich editor and its loader are the host's to pass.
 */

import { useEffect, useState, type MutableRefObject } from 'react';

/**
 * ⚠️ THE CONTAINER'S JOB, NOT THE VIEW'S: `TaskDetailView` opens its popovers,
 * and an outside press or Escape shuts them through `popoverDismiss`, focus
 * going back to the trigger.
 *
 * ⚠️ CAPTURE PHASE — react-native-web's `Pressable` calls `stopPropagation()`
 * on click and keydown, so a bubble-phase document listener never fires
 * (`SpaceSettings.tsx:307-308`, `ColourDot.tsx:16-21`).
 *
 * ⚠️ AND ONLY WHILE SOMETHING IS OPEN, so an Escape anywhere else on the page
 * (a dialog, a rename box, the drawer's own close) is untouched.
 *
 * ⚠️ `innerLayer`: a schedule panel whose host installs no Escape of its own
 * (the desktop's) spends the press on its inner layer first — the web's
 * `SchedulePickerHost` does that itself and passes nothing.
 */
export function usePopoverDismiss(
  popoverOpen: boolean,
  popoverDismiss: MutableRefObject<(() => boolean) | null>,
  innerLayer?: { current: { closeInnerLayer(): boolean } | null }
): void {
  useEffect(() => {
    if (!popoverOpen) return undefined;

    /**
     * The open popover's own trigger: the first focusable inside the marked
     * wrap that is not part of the panel. `Popover.tsx`'s own docblock states
     * the two attributes; `PopoverField` renders the trigger BEFORE the panel,
     * so document order is the answer. `null` (a panel whose trigger is drawn
     * outside its wrap) simply leaves focus where it is rather than guessing.
     *
     * ⚠️ `querySelector`, SINGULAR, AND IT IS CORRECT: ONLY ONE POPOVER IS
     * EVER OPEN. Every press that opens one goes through `onDocClick` below
     * first, and a press outside the open popover's marked wrap dismisses ALL
     * of them (`popoverDismiss` is one door that shuts all three) before the
     * pressed trigger's own toggle runs — shut-then-open, never open-beside-
     * open; `TaskDetailView.test.tsx`'s *"only ONE popover is open at a time"*
     * pins it.
     *
     * ⚠️ ONE POPOVER STILL MARKS TWO ELEMENTS ON ONE ROW, and "first" is what
     * makes that fine: the property grid's schedule marks a bare wrapper around
     * the shared `DateCell` AND the anchor holding the panel; the wrapper is
     * rendered first, so what comes back is the trigger's side.
     */
    const triggerOfOpenPopover = (): HTMLElement | null => {
      const wrap = document.querySelector('[data-popover-open]');

      if (wrap === null) return null;

      const focusable = '[role="button"], button, a[href], input, select, textarea, [tabindex]';

      if (wrap instanceof HTMLElement && wrap.matches(focusable)) return wrap;

      for (const node of Array.from(wrap.querySelectorAll<HTMLElement>(focusable))) {
        if (node.closest('[data-popover-panel]') === null) return node;
      }

      return null;
    };

    function onDocClick(event: MouseEvent): void {
      const target = event.target;

      // ⚠️ THE MARKER IS ON THE OPEN POPOVER ALONE, WHICH IS WHAT MAKES THIS
      // ONE TEST DO BOTH JOBS: a press inside the open panel keeps it open,
      // a press on its own trigger is left to that trigger's toggle (which
      // closes it, exactly once — see `TaskDetailViewProps.popoverDismiss` on
      // why the toggles read render-time state), and a press on some OTHER,
      // closed popover's trigger dismisses this one and opens that one.
      if (target instanceof Element && target.closest('[data-popover-open]') !== null) return;

      popoverDismiss.current?.();
    }

    function onDocKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Escape') return;

      const inner = innerLayer?.current?.closeInnerLayer() === true;

      // Read BEFORE the dismissal: the panel and its wrap are gone from the
      // document on the very next paint.
      const back = inner ? null : triggerOfOpenPopover();

      if (!inner && popoverDismiss.current?.() !== true) return;

      event.preventDefault();
      event.stopPropagation();
      back?.focus();
    }

    document.addEventListener('click', onDocClick, true);
    document.addEventListener('keydown', onDocKeyDown, true);

    return () => {
      document.removeEventListener('click', onDocClick, true);
      document.removeEventListener('keydown', onDocKeyDown, true);
    };
  }, [popoverOpen, popoverDismiss, innerLayer]);
}

/**
 * ⚠️ SIZE THE TITLE BOX TO ITS CONTENTS — `task-drawer.js:14356-14369`'s own
 * `growTitle()`. A `<textarea>` with no `rows` is TWO rows in every browser, so
 * a one-line title reserved a second, empty line; Tier A asks for one row
 * (`numberOfLines={1}`) and the growing is the host's, where the DOM may be
 * touched at all.
 *
 * ⚠️ HEIGHT IS CLEARED BEFORE IT IS READ: *"scrollHeight of an element with an
 * explicit height never shrinks, so without the reset a title that was three
 * lines stays three lines tall after it is shortened."*
 *
 * ⚠️ AND A ZERO IS NEVER WRITTEN. jsdom answers `scrollHeight: 0` for
 * everything, and a panel measured while it is still hidden answers 0 in a
 * real browser too — so a 0 leaves the box at its natural height rather than
 * collapsing it.
 */
export function growTitle(field: unknown): void {
  const box = field as HTMLTextAreaElement | null;

  if (box === null || typeof box.scrollHeight !== 'number' || box.style === undefined) return;

  box.style.height = 'auto';

  if (box.scrollHeight > 0) box.style.height = `${box.scrollHeight}px`;
}

/**
 * ⚠️ `web/rich/editor.ts`'s OWN `EMOJI` array, NOT A SECOND COPY OF IT. That
 * array is what `tests/Unit/Tasks/ReactionEmojiTest.php`'s
 * `testEveryEmojiThePickerOffersIsAccepted` checks against the server's
 * accept-list; reading the SAME array keeps that test's coverage true of every
 * host. `[]` until the editor has loaded.
 */
export function reactionPaletteOf(seam: unknown): string[] {
  // Spelled `editor?.EMOJI` so `web/rich/__tests__/editor.test.ts`'s seam scan sees this read.
  const editor = seam as { EMOJI?: unknown } | undefined;
  const emoji = editor?.EMOJI;

  return Array.isArray(emoji) ? emoji.filter((item): item is string => typeof item === 'string') : [];
}

/**
 * The add-reaction grid's vocabulary, held in state: seeded synchronously
 * (already non-empty once the editor has settled once), and re-read when
 * `load` — the host's memoised editor import — resolves, for the FIRST render.
 * `editor` answers `window.TasksRichEditor` (the web through its seam).
 */
export function useReactionPalette(load: () => Promise<unknown>, editor: () => unknown): string[] {
  const [palette, setPalette] = useState<string[]>(() => reactionPaletteOf(editor()));

  useEffect(() => {
    if (palette.length > 0) return undefined;

    let live = true;

    void load().then(() => {
      if (live) setPalette(reactionPaletteOf(editor()));
    });

    return () => {
      live = false;
    };
    // `load` and `editor` are module functions on both hosts; only the length re-arms it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [palette.length]);

  return palette;
}
