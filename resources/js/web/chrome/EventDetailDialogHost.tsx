/**
 * The overlay around `EventDetailDialog` — the portal, the fixed backdrop,
 * `role="dialog"` + `aria-modal`, the focus trap, Escape, the backdrop press,
 * the body scroll lock, the `inert` sweep — plus the four things
 * `event-detail.js` did that are neither the store's nor Tier A's: the READ
 * fetch, the chip's own title while that fetch is in flight, the hide press,
 * and **the two `document` listeners that are the chip gesture itself**.
 * `ConfirmDialogHost.tsx` is the template for all of the overlay mechanics;
 * this docblock only states where this host differs.
 *
 * ⚠️ THE CHIP GESTURE IS THE THING MOST EASILY LOST IN THIS PORT, AND IT IS
 * NOT PART OF THE DIALOG. `event-detail.js:653-697` binds a `click` and a
 * `keydown` on `document` that open the panel when a reader presses a Google
 * event chip. They sit 45 lines from the bottom of a 698-line file, below the
 * DOM guard, past everything a reviewer skims — and if they are dropped every
 * Google chip in the product becomes inert while NOT ONE TEST IN THE
 * REPOSITORY FAILS, because nothing in `tests/js` drives them. They are ported
 * below, into an effect that runs whether or not a meeting is open, keeping all
 * three of their guards:
 *
 * ⚠️ — BUT DELEGATION IS **NOT** THE LIVE ROUTE ANY MORE, AND CANNOT BE. Every
 * chip this product draws today is a Tier A `Pressable`, and
 * `react-native-web`'s `PressResponder.onClick` calls `stopPropagation()`
 * unconditionally on a non-disabled one BEFORE it looks at whether an
 * `onPress` is wired — `onKeyDown` does the same to Enter and Space. Measured
 * again for this host against a real `TodayRow`: **capture 1 / bubble 0** for
 * a click on the row's own opener and for Enter, so a bubble-phase `document`
 * listener can never see either. Moving these to CAPTURE is not the fix: the
 * calendar hosts wire the same press to their own dialogs, so a capture
 * listener here would open two panels on one press. The live route is the
 * inverted bridge `web/seams.ts`'s `openRowMenu` already is — React owns the
 * press and calls `openEvent()` (`screens/App/Home.tsx`'s `onOpenMeeting`).
 * These two listeners stay for what still reaches them: a press on the ROW's
 * own box rather than on the `Pressable` inside it (measured bubble 1), and
 * any chip a screen draws as plain markup.
 *
 *   - `[data-row-menu], a` is excluded on the POINTER path. The ⋯ owns its own
 *     click (`web/menu/row.ts` binds `[data-row-menu]` and calls
 *     `stopPropagation()`), but this listener is on `document` in the bubble
 *     phase and the two orders are not worth relying on — the button is asked
 *     about here as well, positively. And not on a link inside a chip: nothing
 *     draws one there today, the check costs one `closest()`, and it is the
 *     difference between adding one later and finding out from a bug report.
 *   - `[data-row-menu]` is excluded on the KEYBOARD path too, and for a
 *     different reason: Enter on a focused ⋯ fires its own click, which opens
 *     the menu — and this listener would then open the PANEL over it from the
 *     same keystroke, because `closest()` climbs out of the button into the
 *     chip.
 *   - Space is `preventDefault`ed. A chip has focus inside a scrolling grid,
 *     and Space on a focused element scrolls the page out from under the panel
 *     that is about to open. Enter needs no such treatment.
 *
 * ⚠️ `open` IS PUBLISHED FROM HERE AND THE REST OF `window.TasksEventDetail`
 * IS NOT — `event-detail.js`'s own DOM guard, and `eventDetailStore.ts`'s top
 * docblock is the full account. The ⋯ menu's Hide row works on any page that
 * draws a chip; its "Open the meeting" row is gated on `TasksEventDetail.open`
 * existing (`web/menu/row.ts:1593`), so this host adds that one key on mount
 * and removes it on unmount, and nothing else here touches the shim.
 *
 * ⚠️ MOUNTED BY `Shell.tsx`, ONCE, SINCE 2026-09-17 — phase 8 part 2b round
 * 4a, in the same change that deleted `resources/js/app/event-detail.js` and
 * `@include('app.partials.event-detail')`. This is the one of the four whose
 * collision was not a contested global but a duplicated listener: that module
 * and this host each bind a `document` listener over the identical chip
 * selector, so with both on the page one press opened two panels. This host
 * is now the live implementation, and `web/menu/row.ts` keeps reading
 * `window.TasksEventDetail` exactly as it did — the store's write half is
 * published at import time and this host adds `open` on mount, so the ⋯
 * menu's Hide row and its "Open the meeting" row both answer.
 *
 * ⚠️ THE `showing === id` GUARD IS KEPT, TWICE OVER. `event-detail.js:595`
 * answers into the panel only while it is still pointed at the meeting that was
 * asked for: "the reader closed it, or pressed another meeting, while this was
 * in flight. Answering into a shut window would put one meeting's guests under
 * another's name on the next open." React expresses the same thing as an
 * effect-cleanup flag, and this host asks the STORE as well — a cheap second
 * reading of the same fact, and the one that survives a future in which this
 * component is kept mounted across two consecutive opens.
 *
 * ⚠️ A FAILED LOAD HIDES THE WINDOW AND RAISES A FLASH; IT DOES NOT DRAW AN
 * ERROR INSIDE THE DIALOG. `event-detail.js:598-605` closes the modal and warns
 * — the `event--load-failed-warns-and-closes` reference shot is a picture of a
 * PAGE with a toast on it, not of a dialog, and that is the point of it. The
 * sentence is the SERVER's own where it gave one (`event_load_failed`'s "It may
 * have moved out of the six months this calendar keeps" arrives as
 * `parsed.error`); `t('event_load_failed')` is only the fallback.
 *
 * ⚠️ THE CHIP'S TITLE IS READ IN A **LAYOUT** EFFECT, NOT A PASSIVE ONE.
 * `drawLoading()` exists because "a dialog that opens with an empty heading and
 * fills in a moment later reads as broken on a slow connection; the one thing
 * this product already knows is what the meeting is called". A passive effect
 * runs after the browser has painted, so the reader would get exactly the empty
 * heading the vanilla went out of its way to avoid. THREE places to look, in
 * order, because the shapes say it differently: a calendar chip carries the
 * whole name in its `title` (it is one line with an ellipsis, so the attribute
 * is the only complete copy); a REACT "Today" row carries it as
 * `data-event-title`, stamped beside `data-event-id` in `TodayRow.tsx`'s own
 * meeting branch; a BLADE one drew it as `.tasks-today-row-title`. The middle
 * one is not a new spelling for its own sake — `@piju/ui` exposes no
 * `className`, so the third reader answered `null` on every React row and the
 * heading stood blank for the whole fetch, and `TodayRowBody`'s title node is
 * a bare `<Text>` with nothing on it to key on. Reading the row's own
 * `textContent` instead would have put the clock and the kind glyph into the
 * heading, which is the reason the vanilla went looking for an element in the
 * first place.
 *
 * ⚠️ PRESSING HIDE WHILE THE MEETING IS STILL LOADING DOES NOTHING HERE, AND
 * THAT IS THE ONE DELIBERATE DIFFERENCE FROM THE REFERENCE. `drawLoading()`
 * never sets the button's `data-event-id`, so the vanilla's own handler posted
 * `setHidden('', true)` — which returns `false` at its first line without
 * reaching the network — and then wrote "Hide from the calendar" under a
 * heading for a meeting that had not arrived. Drawing a word for a state
 * nothing was asked about is a glitch, not a behaviour; the control stands
 * wordless until there is a meeting to hide, exactly as the `event--loading`
 * reference shot draws it.
 *
 * ⚠️ LAYER 1240 — `PromptDialogHost.tsx`'s and `DeleteDialogHost.tsx`'s own
 * layer, one below `ConfirmDialogHost.tsx`'s 1250 and clear of this product's
 * own ceiling, 1200. A confirm raised from this panel (the ⋯ menu can raise
 * one over it) must paint on top; nothing here needs to paint over a confirm.
 *
 * ⚠️ CENTRED, WHERE THE REFERENCE SAT AT `margin-top: 12vh`. That rule is
 * `.tasks-prompt-modal .tasks-prompt-dialog`'s, shared with the prompt dialog —
 * and `PromptDialogHost.tsx` already settled the question for this round by
 * centring. One placement for every dialog in the chrome beats matching a UIkit
 * modal's own vertical offset per port.
 *
 * ⚠️ ESCAPE IS BOUND ON `window`, IN CAPTURE — AND THE OVERLAY STACK, NOT
 * THAT TARGET, DECIDES WHETHER THIS PANEL ANSWERS IT. `window` is earlier than
 * `document` on the capture PATH regardless of which of the two registered
 * first, so no `document`-capture host can pre-empt this one, and the listener
 * stays there for exactly that. It is NOT what makes this host un-preemptable,
 * which is what this docblock used to claim: the chrome's four other dialog
 * hosts bind on that same `window`, and `stopPropagation()` never stopped a
 * sibling listener on its own target — with a confirm raised from this panel's
 * own ⋯ menu, or a prompt still open from another row, one Escape closed two
 * things at once. `overlayInert.ts`'s `openOverlay()` decides by stack
 * position now: this host answers only while it holds the top, and hands it
 * back when the panel closes or the host unmounts. See
 * `ConfirmDialogHost.tsx`'s own docblock for the full account.
 */

import { usePage } from '@inertiajs/react';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

import {
  EventDetailDialog,
  type EventDetailContent,
} from '@piju/ui/components/app/EventDetailDialog';

import { t } from '../t';
import {
  CHIPS,
  chipsFor,
  closeEvent,
  fetchEvent,
  openEvent,
  readShowingEvent,
  setHidden,
  subscribeEventDetail,
  warnEventDetail,
  type TasksEventDetailShim,
} from './eventDetailStore';
import { contentOf, eventDetailLabels } from './eventDetailContent';
import { OVERLAY_ATTR, openOverlay, releaseInert, sweepInert } from './overlayInert';

/** See this file's own top docblock. */
const LAYER = 1240;

/** One panel at a time (`eventDetailStore.ts`'s own rule), so a fixed id is safe. */
const TITLE_ID = 'piju-event-title';

const TEST_ID = 'piju-event';

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea, input:not([disabled]), select, [tabindex]:not([tabindex="-1"])';

/**
 * `.tasks-event-detail`'s own `max-height: min(52vh, 26rem)`, handed to Tier A
 * as the CSS it actually is. This host is Tier B and may write a viewport unit;
 * `EventDetailDialog`'s own default is the `26rem` arm alone, which is the most
 * a portable value can say.
 */
const BODY_MAX_HEIGHT = 'min(52vh, 26rem)';

/**
 * What the reader has just pressed is called, as the page already says it. See
 * this file's own docblock on why there are three places to look.
 */
function titleOf(chip: Element): string {
  // A calendar chip carries the whole name here — `MineCalendarChip.tsx`'s
  // interactive branch puts `title` and the identity on the SAME node, so the
  // element `chipsFor()` matched is the element that answers.
  const attribute = chip.getAttribute('title');

  if (attribute) return attribute;

  // A "Today" row's own, and the one the flip to React took away without
  // replacing — see this file's own top docblock.
  const stamped = chip.getAttribute('data-event-title');

  if (stamped) return stamped.trim();

  const drawn = chip.querySelector('.tasks-today-row-title');

  return drawn?.textContent?.trim() ?? '';
}

function useShowingEvent(): string | null {
  return useSyncExternalStore(subscribeEventDetail, readShowingEvent, readShowingEvent);
}

export function EventDetailDialogHost(): React.ReactElement | null {
  const showing = useShowingEvent();
  const isOpen = showing !== null;

  const [title, setTitle] = useState('');
  const [content, setContent] = useState<EventDetailContent | null>(null);
  const [hideBusy, setHideBusy] = useState(false);

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<Element | null>(null);
  const inertedRef = useRef<HTMLElement[]>([]);

  const onClose = useCallback(() => {
    closeEvent();
  }, []);

  /**
   * The chip gesture — see this file's own top docblock. Bound for the whole
   * life of the host, open or shut: a chip is pressed while the panel is
   * closed, which is the only time it can be.
   */
  useEffect(() => {
    function open(target: Element): boolean {
      const chip = target.closest(CHIPS);

      if (chip === null) return false;

      openEvent(chip.getAttribute('data-event-id') ?? '');

      return true;
    }

    function onClick(event: MouseEvent): void {
      const target = event.target;

      if (!(target instanceof Element) || target.closest('[data-row-menu], a') !== null) return;

      if (open(target)) event.preventDefault();
    }

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Enter' && event.key !== ' ') return;

      const target = event.target;

      if (!(target instanceof Element) || target.closest('[data-row-menu]') !== null) return;

      if (open(target)) event.preventDefault();
    }

    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  /**
   * `window.TasksEventDetail.open`, for as long as this host is on the page —
   * the React half of `event-detail.js`'s own DOM guard. Assigned onto the
   * object `eventDetailStore.ts` already published rather than replacing it, so
   * the write half it carries survives.
   */
  useEffect(() => {
    const holder = window as unknown as { TasksEventDetail?: Partial<TasksEventDetailShim> };
    const panel = holder.TasksEventDetail ?? {};

    panel.open = openEvent;
    holder.TasksEventDetail = panel;

    return () => {
      delete panel.open;
    };
  }, []);

  /**
   * The heading, before the answer — see this file's own docblock on why this
   * is a LAYOUT effect. It also clears the meeting under it, so a second open
   * never draws the previous one's guests for a frame.
   */
  useLayoutEffect(() => {
    setContent(null);
    setHideBusy(false);

    if (showing === null) {
      setTitle('');

      return;
    }

    const chip = document.querySelector(chipsFor(showing));

    setTitle(chip === null ? '' : titleOf(chip));
  }, [showing]);

  /** The meeting itself. See this file's own docblock on both halves of the guard. */
  useEffect(() => {
    if (showing === null) return;

    let live = true;

    fetchEvent(showing)
      .then((event) => {
        if (!live || readShowingEvent() !== showing) return;

        setTitle(typeof event.title === 'string' ? event.title : '');
        setContent(contentOf(event));
      })
      .catch((error: unknown) => {
        if (!live || readShowingEvent() !== showing) return;

        closeEvent();
        warnEventDetail(error instanceof Error && error.message ? error.message : t('event_load_failed'));
      });

    return () => {
      live = false;
    };
  }, [showing]);

  /**
   * The hide press. `setHidden` owns the endpoint, waits for the answer and
   * repaints EVERY chip for the meeting; all this adds is the panel's own word
   * and glyph following where the meeting actually landed — never where it was
   * asked to go.
   */
  const onHide = useCallback(() => {
    const id = readShowingEvent();

    // See this file's own docblock: wordless until there is a meeting to hide.
    if (id === null || content === null || hideBusy) return;

    setHideBusy(true);

    void setHidden(id, content.hiddenNote === null).then((now) => {
      setHideBusy(false);
      setContent((current) =>
        current === null ? null : { ...current, hiddenNote: now ? t('event_hidden_note') : null }
      );
    });
  }, [content, hideBusy]);

  /**
   * The opener, captured before anything below moves focus —
   * `ConfirmDialogHost.tsx`'s own "declared first" rule.
   */
  useEffect(() => {
    if (!isOpen) return;

    openerRef.current = document.activeElement;
  }, [isOpen]);

  /**
   * An open panel does not survive an Inertia navigation. See
   * `ConfirmDialogHost.tsx`'s own docblock for why `usePage()`'s reactivity and
   * a LAYOUT effect's cleanup, rather than `router.on('navigate')` or a passive
   * one, are both load-bearing: a leaving page's passive cleanup runs AFTER the
   * arriving page's layout effects, so a passive cleanup here would leave this
   * panel standing for a frame over the next screen.
   */
  const { url: pageUrl } = usePage();

  useLayoutEffect(
    () => () => {
      onClose();
    },
    [pageUrl, onClose]
  );

  /** The page underneath does not scroll while the panel is over it. */
  useEffect(() => {
    if (!isOpen) return;

    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previous;
    };
  }, [isOpen]);

  /**
   * Focus in, and Tab kept inside the box.
   *
   * ⚠️ THE ✕, BECAUSE NEITHER OF THE OTHER TWO CONTROLS IS THE ONE A HELD
   * RETURN SHOULD REACH. This panel is opened to READ a meeting: Hide changes
   * how the product draws it and the Google control leaves the page, and
   * landing on either by default would be this window acting on a keystroke
   * meant for the chip that opened it. `ConfirmDialogHost.tsx`'s point 10 picks
   * between two ANSWERS; there is no answer here to pick.
   */
  useEffect(() => {
    if (!isOpen) return;

    const overlay = overlayRef.current;

    overlay?.querySelector<HTMLElement>(`[data-testid="${TEST_ID}-close"]`)?.focus();

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Tab' || overlay === null) return;

      const focusable = Array.from(overlay.querySelectorAll<HTMLElement>(FOCUSABLE));

      if (focusable.length === 0) return;

      const first = focusable[0] as HTMLElement;
      const last = focusable[focusable.length - 1] as HTMLElement;

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', onKeyDown);

    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  /**
   * Escape — this panel's place at the top of the overlay stack, for as long
   * as it is open. `openOverlay()` is the `window`-capture listener, the
   * top-of-stack test (a confirm raised from this panel's own ⋯ menu is
   * ABOVE it, and answers instead) and the immediate stop, in one call; the
   * release it returns is this effect's cleanup, so an unmount with the panel
   * still up gives the stack back too. See this file's own top docblock.
   */
  useEffect(() => {
    if (!isOpen) return;

    // The root, so `closeOverlayAround()` can reach this dialog from outside
    // React — see `overlayInert.ts`.
    return openOverlay(onClose, backdropRef.current);
  }, [isOpen, onClose]);

  /**
   * Everything outside the panel is `inert` while it is up — wearing
   * `OVERLAY_ATTR`, which is exactly the case `overlayInert.ts`'s own docblock
   * wrote the name in for.
   */
  useEffect(() => {
    if (!isOpen) return;

    inertedRef.current = sweepInert(backdropRef.current);

    return () => {
      releaseInert(inertedRef.current);
      inertedRef.current = [];
    };
  }, [isOpen]);

  /**
   * Focus back where the reader left it — its own effect, declared AFTER the
   * one above, for `ConfirmDialogHost.tsx`'s own reason: React runs cleanups in
   * declaration order, so the `inert` release has already run by the time this
   * cleanup calls `.focus()`. An element inside an `inert` subtree is not
   * focusable, so the reverse order would be a silent no-op.
   */
  useEffect(() => {
    if (!isOpen) return;

    return () => {
      if (openerRef.current instanceof HTMLElement) {
        openerRef.current.focus();
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const hidden = content !== null && content.hiddenNote !== null;

  return createPortal(
    <div
      ref={backdropRef}
      {...{ [OVERLAY_ATTR]: '' }}
      data-testid={`${TEST_ID}-backdrop`}
      // `mousedown`, not `click`, and only when it landed on the backdrop
      // itself — `ConfirmDialogHost.tsx`'s own test: a press that starts inside
      // the panel and is released out here is a reader dragging over text, not
      // a reader asking to leave.
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      style={{
        boxSizing: 'border-box',
        position: 'fixed',
        inset: 0,
        zIndex: LAYER,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        background: 'color-mix(in srgb, var(--shade-deep) 45%, transparent)',
      }}
    >
      <div
        ref={overlayRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        data-testid={`${TEST_ID}-dialog`}
        style={{
          boxSizing: 'border-box',
          display: 'block',
          // `#tasks-event-detail-modal .tasks-prompt-dialog`'s own `32rem` —
          // wider than the prompt dialog it borrows its shell from, and the one
          // thing this panel changes about that shell. At the shared width the
          // guest rows wrapped, the notes read as a column of four-word lines,
          // and the two controls stacked.
          width: '100%',
          maxWidth: 'min(512px, 100%)',
          maxHeight: '100%',
          overflowY: 'auto',
          background: 'var(--surface)',
          borderRadius: 14,
          boxShadow: 'var(--shadow-md)',
        }}
      >
        <EventDetailDialog
          titleId={TITLE_ID}
          title={title}
          content={content}
          labels={eventDetailLabels()}
          icons={{
            hide: <i className={hidden ? 'fas fa-eye' : 'fas fa-eye-slash'} aria-hidden="true" />,
            google: <i className="fab fa-google" aria-hidden="true" />,
            away: <i className="fas fa-arrow-up-right-from-square" aria-hidden="true" />,
            file: <i className="fab fa-google-drive" aria-hidden="true" />,
          }}
          hideLabel={content === null ? '' : hidden ? t('event_show') : t('event_hide')}
          hideBusy={hideBusy}
          onHide={onHide}
          onClose={onClose}
          closeLabel={t('close')}
          bodyMaxHeight={BODY_MAX_HEIGHT}
          testID={TEST_ID}
        />
      </div>
    </div>,
    document.body
  );
}
