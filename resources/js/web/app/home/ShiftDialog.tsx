/**
 * "Move everything that is late" — the confirmation, and the one choice.
 *
 * The Tier B twin of `home-shift-dialog.blade.php` plus the reading half of
 * `home-shift.js`. It is Tier B and not Tier A for one reason: it is a modal
 * over a document — a fixed backdrop, a focus trap's worth of Escape handling
 * and a `z-index` — which is a question about a browser, and `@piju/ui` has no
 * dialog primitive. Every string it draws is the server's; §17 of the props
 * contract lists this file here for exactly that reason.
 *
 * ⚠️ A DIALOG RATHER THAN TWO BUTTONS THAT ACT. This moves every overdue task
 * the reader has, which on a bad month is thirty rows across six boards: the
 * largest single write this page can make, and the only one not obviously
 * undone by doing the opposite. It says how many and how far first.
 *
 * ⚠️ THE BROWSER COMPUTES NO DATES. Every number — which day each start is,
 * how many tasks would move, how far the run would reach — is worked out by
 * `HomeScreen::shift()` with the page, because the server is what decided
 * these tasks were overdue in the first place. A second clock in play is how
 * a reader's "Today" comes to be refused as being in the past. What crosses
 * the wire on the press is an OFFSET IN DAYS and nothing else.
 *
 * ⚠️ IT IS NOT A `uk-modal`. Blade's was, and UIkit's own JS is what put
 * `uk-open` on it, drew the ✕ behind the `uk-close` attribute and shut it
 * again — none of which a React tree may hand over, because UIkit would then
 * own the showing and unmounting of an element React renders. The scrim is
 * `.tasks-create-veil`, the product's own generic backdrop (page 5's create
 * dialog draws the same one), and the centring is this file's; every rule
 * that paints the dialog itself is `.tasks-shift-*`, unchanged.
 *
 * ⚠️ ESCAPE IS BOUND IN THE CAPTURE PHASE, WHICH IS NOT DECORATION.
 * react-native-web's `TextInput.handleKeyDown` calls `stopPropagation()` on
 * every keydown and React's synthetic stop fires the native one at the root
 * container — below `document` — so a bubble-phase `document` listener misses
 * Escape typed inside any field on the page. This dialog has no field today,
 * but it is rendered as a sibling of a screen that does, and the rule is the
 * one every React screen in this product now has to keep. Since round 5 that
 * listener is `overlayInert.ts`'s `openOverlay()` rather than one of this
 * file's own: `window` capture, which is ahead of `document` capture on the
 * path whatever order anything registered in, plus the top-of-stack test
 * this file could not make for itself — its own listener answered Escape
 * whether or not something was open over it.
 *
 * ⚠️ AND THE BOX WEARS `OVERLAY_ATTR`, WHICH IT SHIPPED WITHOUT AND WHICH
 * ITS BLADE TWIN NEVER NEEDED. `home-shift-dialog.blade.php` was a
 * `uk-modal`, so `.uk-modal.uk-open` — the whole of `DIALOG_OVER_PAGE` until
 * round 4b-i — showed this dialog to every fence in the product for free.
 * The flip to React took the class away and put nothing in its place, so
 * from the Home flip until round 5 `shortcuts.ts`'s `covered()` answered
 * FALSE with this confirmation on screen: `q` threw quick add over it and
 * `s` opened the search box, for the largest single write this page makes.
 * `overlayInert.ts` owns the list of what the mark is read by.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';

import { OVERLAY_ATTR, openOverlay } from '../../chrome/overlayInert';

export interface ShiftOption {
  /** Days after the reader's today. The whole of what the write is told. */
  start: number;
  word: string;
  day: string;
  count: string;
  reaches: string | null;
}

export interface ShiftShape {
  title: string;
  said: string;
  startLabel: string;
  goLabel: string;
  cancelLabel: string;
  closeLabel: string;
  options: ShiftOption[];
}

export interface ShiftDialogProps {
  shift: ShiftShape;
  open: boolean;
  /** Shut for the round trip — the largest write this page makes, and a second press would plan against a backlog the first has already moved. */
  busy: boolean;
  onClose(): void;
  onGo(start: number): void;
}

/** The scrim and the box, both fixed. The dialog's own paint is `.tasks-shift-dialog`'s. */
const CENTRE: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 991,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '1rem',
  overflowY: 'auto',
};

const BOX: React.CSSProperties = {
  position: 'relative',
  width: '100%',
};

const CLOSE: React.CSSProperties = {
  position: 'absolute',
  top: '.6rem',
  right: '.6rem',
  border: 0,
  background: 'none',
  color: 'var(--muted)',
  cursor: 'pointer',
  fontSize: '.9rem',
  lineHeight: 1,
  padding: '.3rem',
};

export function ShiftDialog(props: ShiftDialogProps): React.ReactElement | null {
  const first = props.shift.options[0]?.start ?? 0;
  const [chosen, setChosen] = useState<number>(first);
  const box = useRef<HTMLDivElement | null>(null);
  const centre = useRef<HTMLDivElement | null>(null);

  /**
   * ⚠️ THE CHOICE GOES BACK TO THE FIRST OPTION ON EVERY OPEN, which is what
   * Blade did by re-rendering `is-chosen` on `$loop->first`. A reader who
   * picked "Tomorrow", cancelled, and opened the dialog again an hour later
   * must not find yesterday's answer standing over a backlog that has moved.
   */
  useEffect(() => {
    if (props.open) {
      setChosen(first);
    }
  }, [props.open, first]);

  /**
   * ⚠️ THE CLOSE THE STACK IS HANDED HAS TO BE STABLE, AND THE ONE THIS
   * COMPONENT IS GIVEN IS NOT. `Home.tsx:1013` passes an inline
   * `() => setShiftOpen(false)`, so `props.onClose` is a fresh identity on
   * every Home render — and Home re-renders on a great deal. Handing that
   * straight to `openOverlay()` would make the effect below a release and a
   * fresh push on each one, which `overlayInert.ts`'s own docblock names as
   * a jump back to the top of the stack over whatever opened above it. The
   * ref is read at press time, so the callback's identity never changes and
   * the call it makes is always the current one.
   */
  const closeRef = useRef(props.onClose);

  closeRef.current = props.onClose;

  const dismiss = useCallback((): void => closeRef.current(), []);

  /**
   * Escape — this dialog's place at the top of the overlay stack for as long
   * as it is open. `openOverlay()` binds the `window`-capture listener,
   * answers only while this dialog holds the top of that stack, and stops the
   * keystroke where it stands; the release it returns is this effect's
   * cleanup, so a Home unmounted with the dialog up gives the stack back too.
   * See this file's own docblock, and `overlayInert.ts`'s.
   */
  useEffect(() => {
    if (!props.open) {
      return undefined;
    }

    // ⚠️ THE MARKED NODE, NOT THE INNER `box` — the entry's `root` and the
    // node wearing `OVERLAY_ATTR` have to be the SAME element, because
    // `menu/row.ts` resolves an overlay with `closest(OVERLAY_ROOTS)` and
    // hands what it finds to `closeOverlayAround()`, which matches by
    // `root.contains()`. A mark on the outer node and a root on the inner one
    // type-checks, draws correctly, and silently answers `false` there.
    return openOverlay(dismiss, centre.current);
  }, [props.open, dismiss]);

  /**
   * ⚠️ THE FOCUS MOVES INTO THE DIALOG, because the control that opened it is
   * about to be behind a scrim. Blade got this from UIkit; a modal whose
   * keyboard focus is still on the page under it is one a screen reader never
   * announces and Tab walks straight out of.
   */
  useEffect(() => {
    if (props.open) {
      box.current?.querySelector<HTMLElement>('[data-shift-start]')?.focus();
    }
  }, [props.open]);

  if (!props.open || props.shift.options.length === 0) {
    return null;
  }

  return (
    <>
      <div className="tasks-create-veil" onClick={props.onClose} data-testid="home-shift-veil" />

      <div
        ref={centre}
        // The six fences at once — see this file's own docblock, and
        // `overlayInert.ts` for what reads it. On the OUTER node, which is
        // the one the effect above hands the stack as its `root`.
        {...{ [OVERLAY_ATTR]: '' }}
        style={CENTRE}
        className="tasks-shell tasks-shift"
        data-testid="home-shift-overlay"
      >
        <div
          ref={box}
          style={{ ...BOX, maxWidth: '30rem' }}
          className="tasks-shift-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tasks-home-shift-title"
          data-testid="home-shift-dialog"
        >
          <button type="button" style={CLOSE} aria-label={props.shift.closeLabel} onClick={props.onClose} data-testid="home-shift-close">
            <i className="fas fa-xmark" aria-hidden="true" />
          </button>

          <h2 className="tasks-shift-title" id="tasks-home-shift-title">
            {props.shift.title}
          </h2>

          <p className="tasks-shift-said">{props.shift.said}</p>

          <div className="tasks-shift-choices" role="radiogroup" aria-label={props.shift.startLabel}>
            {props.shift.options.map((option) => (
              <button
                key={option.start}
                type="button"
                className={option.start === chosen ? 'tasks-shift-choice is-chosen' : 'tasks-shift-choice'}
                data-shift-start={option.start}
                role="radio"
                aria-checked={option.start === chosen}
                onClick={() => setChosen(option.start)}
                data-testid={`home-shift-choice-${option.start}`}
              >
                <span className="tasks-shift-choice-word">{option.word}</span>
                {/* ⚠️ THE DATE, NOT THE WORD FOR IT — `DueLabel` would answer
                    "Today" under a heading that already says Today: the same
                    fact twice and the actual day nowhere. Said by the server. */}
                <span className="tasks-shift-choice-day">{option.day}</span>
                {/* ⚠️ THE COUNT IS PER OPTION, not per dialog: starting
                    tomorrow can move a task that starting today would leave
                    where it is. */}
                <span className="tasks-shift-choice-count">{option.count}</span>
                {option.reaches !== null && <span className="tasks-shift-choice-reach">{option.reaches}</span>}
              </button>
            ))}
          </div>

          <div className="tasks-shift-actions">
            <button type="button" className="tasks-shift-cancel" onClick={props.onClose}>
              {props.shift.cancelLabel}
            </button>
            <button
              type="button"
              className="tasks-shift-go"
              data-shift-go
              disabled={props.busy}
              onClick={() => props.onGo(chosen)}
              data-testid="home-shift-go"
            >
              {props.shift.goLabel}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
