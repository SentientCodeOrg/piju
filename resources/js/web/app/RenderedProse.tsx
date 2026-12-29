/**
 * The brief under a Focus task's title — `.tasks-focus-description` in
 * `resources/views/app/focus.blade.php` (lines ~157–185), reproduced class
 * for class so the shared `resources/css/app.css` rules keep doing the clip,
 * the fade and the prose styling; nothing about the box's own look is new
 * here.
 *
 * ⚠️ THE ONE `dangerouslySetInnerHTML` IN THE TREE, AND OVER ONE THING ONLY.
 * `html` is `toHtml()`'s own output (`@piju/core/prose/html`) — the
 * renderer every client draws Markdown with, escaping included, the same
 * one the drawer and the note pane print unescaped. Nothing else may be printed this way; a later file reaching for
 * this component for anything but that renderer's output has taken a
 * shortcut this docblock is here to name.
 *
 * ⚠️ TIER B, NOT TIER A, for two reasons neither of which is a style. Real DOM
 * checkboxes have to exist for a `change` event to land on them at all, and
 * `@piju/ui`'s primitives draw nothing a screen reader would recognise as an
 * `<input type="checkbox">`; and the clip, the fade and the prose rules this
 * file must match live in the shared stylesheet keyed on real class names,
 * not on a `StyleSheet.create()` object a Tier A view could carry.
 *
 * ⚠️ MEASURED, NEVER COUNTED — `focus.js`'s own rule, carried over unchanged.
 * "Five lines" is a fact about how THIS reader's browser wrapped THIS prose at
 * THIS width in THIS font; the server cannot know it, and a control drawn from
 * a character count would as often offer to reveal a description that is
 * already whole. Four triggers ask for a fresh measurement — mount, `resize`
 * (debounced 150ms, `focus.js`'s own figure), `document.fonts.ready`
 * (self-hosted faces swap in after the document is ready, and prose measured
 * in the fallback is measured at the wrong width) and an image `load` inside
 * the body (listened for in the capture phase, because `load` does not
 * bubble) — and every one of them leaves an OPEN description alone: the
 * reader is looking at the text it belongs to, and a measurement taken while
 * the clip is lifted would always read as "not clipped" and erase the class
 * that got them there.
 *
 * ⚠️ A PIXEL OF SLACK, the same guard `focus.js measure()` makes.
 * `scrollHeight` is rounded to an integer against a cap that is a fractional
 * `em` five times over, so prose that fits exactly reports one pixel of
 * overflow often enough to matter — `clientHeight + 1`, not `clientHeight`.
 *
 * ⚠️ BOXES ARE FREED ONLY WHEN `canTick` SAYS SO. `toHtml()` writes every
 * checkbox `disabled`, correctly — everywhere else a description is merely
 * rendered the box is a picture of the Markdown — and this component makes
 * them live only for a reader the server has already said may edit the task.
 * Freed on mount and again after every redraw, because a fresh `disabled`
 * attribute rides in with either.
 *
 * ⚠️ `change`, NEVER `click` — `focus.js`'s own note. A checkbox is reachable
 * from the keyboard with Space, which on some browsers fires no click at all,
 * and this is the page most likely to be open by a reader for whom that
 * matters.
 *
 * ⚠️ THE WRITE IS SERIALISED, NOT LOCKED — a promise CHAIN, never a boolean
 * guard, `focus.js`'s own `inTurn()`. Each tick is a read-modify-write of the
 * whole `description` column, so two in flight together would end with the
 * second one's copy and the first tick simply gone; a lock would have refused
 * the second press instead, which is the same lost tick with a message
 * attached. Chaining costs a reader who ticks two boxes quickly nothing they
 * can perceive.
 *
 * ⚠️ THE ATTRIBUTE IS WRITTEN, NOT ONLY THE PROPERTY, the moment a box is
 * pressed. A click flips `checked` on the element and leaves the ATTRIBUTE at
 * whatever the server rendered, which is the copy any later redraw of this
 * body would read.
 *
 * ⚠️ A REFUSAL PUTS THE BOX BACK; A STALE ONE REDRAWS THE WHOLE BODY. The
 * container's own `onTick` answers `{ ok: false, stale, html }` for exactly
 * this: an ordinary refusal reverts only the one box the reader pressed, but
 * a STALE refusal means somebody else changed this list since the page was
 * built, and this component's own copy of the prose no longer describes what
 * is on screen — redrawing from the server's own `html`, freeing its boxes
 * and re-measuring is what a page holding stale prose owes the reader, not a
 * single box quietly put back over text that may not even mention it any
 * more.
 *
 * ⚠️ NO RENDER-TIME `props.html !== prevHtml` RESET. An earlier version of
 * this file adjusted `displayHtml`/`open` mid-render when `props.html`
 * differed from a `prevHtml` it tracked for exactly that purpose — a real,
 * documented React pattern, but a dead one here: Inertia remounts the whole
 * page per visit (a fresh `key`; `@inertiajs/core`'s `router.js`:
 * `key: preserveState ? current.key : Date.now()`), so this component is
 * torn down and rebuilt for a new task rather than ever handed a new `html`
 * prop on an existing instance. `useState(props.html)` already gives the
 * right value to every fresh mount; the comparison could not fire. If a
 * future caller ever reuses one instance of this component across an
 * in-place `html` change — a page that stops remounting per visit, say —
 * that caller is the one who should reintroduce a props-to-state
 * reconciliation, deliberately, rather than inherit one nobody could ever
 * observe running.
 *
 * ⚠️ `dangerouslySetInnerHTML` IS MEMOIZED, KEYED ON `displayHtml` ALONE —
 * a real bug, found in the live app and never in this file's own test suite
 * before the fix, because it needs a description that genuinely overflows
 * and jsdom's `scrollHeight`/`clientHeight` answer 0 for both unless a test
 * stubs them into a clip. On a real, clipped description: `freeBoxes()` runs
 * first in the mount's layout effect and frees the boxes; `measure()`, in
 * that SAME effect, finds the overflow and calls `setClipped(true)` — a
 * genuine state change, and React flushes a layout-effect-triggered state
 * update SYNCHRONOUSLY, before paint, as part of the very same commit. That
 * re-render used to hand the body's `<div>` a FRESH `{ __html: displayHtml }`
 * object literal — a new reference every render even though the string
 * inside it had not changed — and that was enough for the DOM's own
 * `innerHTML` to be rewritten from `displayHtml` again, restoring
 * the renderer's own `disabled` attribute over every box `freeBoxes()` had
 * just removed. No effect ran afterwards to free them a second time — this
 * second render's deps (`displayHtml`, `canTick`) had not changed, so the
 * layout effect correctly did not re-fire — and the boxes were disabled for
 * the rest of the page's life. `useMemo` keeps the object referentially
 * stable across that synchronous re-render, so nothing about the commit
 * looks like a change and the DOM is left exactly as `freeBoxes()` left it.
 * Confirmed against the running app (`descriptionCanTick: true`, a
 * genuinely clipped description, four checkboxes): instrumenting the real
 * `innerHTML`/`disabled` setters showed `freeBoxes()` firing once, correctly
 * — then, five milliseconds later, a second `innerHTML=` write with react-dom's
 * OWN commit functions as its entire call stack and no application code in
 * it at all, which is exactly the synchronous re-render this fix removes.
 */

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

export type TickAnswer = { ok: true } | { ok: false; stale: boolean; html: string | null };

export interface RenderedProseProps {
  html: string;
  /** The enclosing card owns scrolling, so the brief needs no disclosure. */
  expanded?: boolean;
  canTick: boolean;
  moreLabel: string;
  lessLabel: string;
  onTick: (index: number, checked: boolean) => Promise<TickAnswer>;
}

/** `focus.js`'s own debounce figure for a resize re-measurement. */
const RESIZE_DEBOUNCE_MS = 150;

export function RenderedProse(props: RenderedProseProps): React.ReactElement {
  const [displayHtml, setDisplayHtml] = useState(props.html);
  const [open, setOpen] = useState(false);
  const [clipped, setClipped] = useState(false);

  const bodyRef = useRef<HTMLDivElement | null>(null);
  const chainRef = useRef<Promise<void>>(Promise.resolve());
  const openRef = useRef(open);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  const measure = (): void => {
    const body = bodyRef.current;

    // ⚠️ SKIPPED WHILE OPEN — see the file's own docblock.
    if (body === null || openRef.current || props.expanded) {
      return;
    }

    setClipped(body.scrollHeight > body.clientHeight + 1);
  };

  const freeBoxes = (): void => {
    const body = bodyRef.current;

    if (body === null || !props.canTick) {
      return;
    }

    body.querySelectorAll('input[type="checkbox"]').forEach((box) => {
      box.removeAttribute('disabled');
      (box as HTMLInputElement).disabled = false;
    });
  };

  // On mount, and after every redraw — a new task's prose or a stale
  // refusal's own.
  useLayoutEffect(() => {
    freeBoxes();
    measure();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayHtml, props.canTick]);

  // The three triggers that ask for a fresh measurement without the prose
  // itself having changed. Registered once: `measure` reads the DOM and the
  // open flag through refs, so the closure captured at mount stays correct
  // for as long as the component is on screen.
  useEffect(() => {
    if (props.expanded) return;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const onResize = (): void => {
      if (timer !== null) {
        clearTimeout(timer);
      }

      timer = setTimeout(measure, RESIZE_DEBOUNCE_MS);
    };

    window.addEventListener('resize', onResize);

    // ⚠️ CAPTURE PHASE — `load` does not bubble.
    const onLoad = (event: Event): void => {
      const target = event.target;

      if (target instanceof Node && bodyRef.current !== null && bodyRef.current.contains(target)) {
        measure();
      }
    };

    document.addEventListener('load', onLoad, true);

    if (typeof document.fonts !== 'undefined' && document.fonts.ready) {
      document.fonts.ready.then(measure).catch(() => {});
    }

    return () => {
      if (timer !== null) {
        clearTimeout(timer);
      }

      window.removeEventListener('resize', onResize);
      document.removeEventListener('load', onLoad, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Read fresh by the native listener below without re-registering it.
  const onTickRef = useRef(props.onTick);
  onTickRef.current = props.onTick;

  const runTick = (index: number, wanted: boolean, checkbox: HTMLInputElement): Promise<void> =>
    onTickRef.current(index, wanted).then((answer) => {
      if (answer.ok) {
        return;
      }

      // ⚠️ THE BOX GOES BACK — the only evidence the press did anything.
      checkbox.checked = !wanted;

      if (wanted) {
        checkbox.removeAttribute('checked');
      } else {
        checkbox.setAttribute('checked', '');
      }

      if (answer.stale && answer.html !== null) {
        setDisplayHtml(answer.html);
      }
    });

  // ⚠️ A NATIVE `addEventListener`, NOT A REACT `onChange` PROP. React
  // synthesises `onChange` for a checkbox from its OWN click handling on a
  // node it created and is tracking (`ChangeEventPlugin`'s value tracker);
  // this body's checkboxes are raw HTML from `dangerouslySetInnerHTML`, which
  // React never attaches a tracker to, so a synthetic `onChange` prop here
  // never fires at all. `change` bubbles like any other native DOM event —
  // registered once on `bodyRef.current`, which React never replaces (only
  // its `innerHTML` changes on a redraw), so this survives every redraw with
  // no need to re-attach.
  useEffect(() => {
    const body = bodyRef.current;

    if (body === null) {
      return undefined;
    }

    const onChange = (event: Event): void => {
      const target = event.target;

      if (!(target instanceof HTMLInputElement) || target.type !== 'checkbox') {
        return;
      }

      const boxes = Array.from(body.querySelectorAll('input[type="checkbox"]'));
      const index = boxes.indexOf(target);

      if (index < 0) {
        return;
      }

      const wanted = target.checked;

      // ⚠️ THE ATTRIBUTE, NOT ONLY THE PROPERTY — see the file's own docblock.
      if (wanted) {
        target.setAttribute('checked', '');
      } else {
        target.removeAttribute('checked');
      }

      // ⚠️ CHAINED, NEVER LOCKED — see the file's own docblock.
      chainRef.current = chainRef.current.then(
        () => runTick(index, wanted, target),
        () => runTick(index, wanted, target)
      );
    };

    body.addEventListener('change', onChange);

    return () => body.removeEventListener('change', onChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = (): void => setOpen((was) => !was);

  // ⚠️ MEMOIZED — see the file's own docblock on `dangerouslySetInnerHTML`.
  const bodyHtml = useMemo(() => ({ __html: displayHtml }), [displayHtml]);

  return (
    <div
      className={'tasks-focus-description' + (open || props.expanded ? ' is-open' : '') + (clipped ? ' is-clipped' : '')}
      data-testid="focus-description-root"
    >
      <div
        ref={bodyRef}
        className="tasks-markdown tasks-focus-description-body"
        id="tasks-focus-description-body"
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={bodyHtml}
        data-testid="focus-description-body"
      />

      {!props.expanded && <button
        type="button"
        className="tasks-focus-description-toggle"
        aria-expanded={open}
        aria-controls="tasks-focus-description-body"
        hidden={!clipped && !open}
        onClick={toggle}
        data-testid="focus-description-toggle"
      >
        {open ? props.lessLabel : props.moreLabel}
      </button>}
    </div>
  );
}
