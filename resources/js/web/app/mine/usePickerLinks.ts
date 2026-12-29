/**
 * One delegated `click` listener for a whole picker's anchors, rather than a
 * forwarded `onClick` on each one — dev-docs/vanilla-maps/stage6-build-plan.md
 * §2.0a. Every panel in this stage is Tier A (a `React.Fragment` of plain
 * `<a href>` rows, no DOM access allowed — see `TierAStaysPortableTest`), and
 * its Tier B host renders the ONE wrapper `<div>` all of them sit inside
 * (`<div className="tasks-picker tasks-…-menu">`). This hook's `ref` goes on
 * that wrapper: a single listener there sees every anchor a picker will ever
 * grow, present today or added by a later batch, with nothing to forward.
 *
 * ⚠️ `resources/js/web/nav.ts` OWNS THE ONE RULE THIS HOOK NEEDS, AND IT IS
 * CALLED, NEVER RESTATED. That file's own docblock: four byte-identical
 * copies of "is this press the browser's to take, or ours" became one
 * `navigates()`, and a fifth site inventing its own copy is exactly the
 * defect the module exists to stop. This hook is that fifth site, and it
 * imports the function rather than re-deriving it.
 *
 * ⚠️ BOUND IN THE CAPTURE PHASE — `addEventListener('click', handler, true)`.
 * A react-native-web `Pressable` can swallow a click before it ever bubbles
 * (stage6-build-plan.md §0 rule 11 — "capture 1 / bubble 0 is the
 * signature"), and whether a `Pressable` with no `onPress` still would has
 * not been measured. Capture is correct under either answer and costs
 * nothing, so it is what this hook does. Do not "simplify" this to the
 * bubble phase without measuring first — the one-line experiment is in the
 * plan (render a `Pressable href` with no `onPress`, click it, see whether a
 * bubble-phase listener on its parent fires).
 *
 * ⚠️ THE CONSEQUENCE OF CAPTURE, STATED SO IT IS NOT REDISCOVERED. At the
 * capture phase `event.defaultPrevented` is always `false` — nothing has had
 * a chance to call `preventDefault()` yet — so `navigates()`'s first guard
 * can never fire here. That is harmless, and ONLY because §0 rule 4 holds
 * throughout every one of these panels: an anchor never also carries an
 * `onPress` (a control is a link, `href` and no `onPress`, or a button,
 * `onPress` and no `href` — never both), so nothing could have answered the
 * press first.
 *
 * ⚠️ `preserveState: true` IS THE FIX, NOT AN OPTIMISATION — §1.3a, measured
 * on the running page 2026-09-12: a DEFAULT Inertia visit to the same
 * `App/Mine` component resets every picker's own open state, and this is
 * precisely the visit a picker-owned press would otherwise make. Without it,
 * pressing a link inside an open panel would slam that same panel shut the
 * moment the response lands — the defect `preserveState` exists to prevent,
 * not a nicety. `preserveScroll` rides beside it for the same reason every
 * other in-page toolbar visit needs it.
 *
 * ⚠️ A REF CALLBACK, NOT A `useRef` OBJECT — STAGE 6 FIX ROUND. The first
 * draft returned a plain `useRef<HTMLDivElement | null>(null)` and bound the
 * listener in a `useEffect` with `[]` deps, which reads `wrapper.current`
 * exactly ONCE, right after the FIRST commit. `GroupPicker` returns `null`
 * before its wrapper `<div>` renders whenever `groupOptions` is empty
 * (`GroupPicker.tsx`'s own early return — required to sit AFTER this hook's
 * call, since hooks may not be conditional, so the hook itself is called on
 * every render regardless), and the wrapper unmounts and remounts across a
 * `preserveState` view change without the surrounding `GroupPicker`
 * COMPONENT ever unmounting — React keeps calling the same instance at the
 * same tree position. If the FIRST render already had an empty
 * `groupOptions`, the one-shot effect saw `wrapper.current === null` and
 * bailed forever; if a LATER render is the one that empties and then
 * refills it, a brand new `<div>` replaces the old one but the effect never
 * reruns to notice, so the listener is left on the ORIGINAL, now-detached
 * node. Either way, every anchor inside afterwards is a plain `<a href>`
 * doing a full document load — precisely what `preserveState` above exists
 * to prevent. A callback ref fires on every attach AND detach, so `node`
 * lives in `useState` and the listener effect keys on ITS value instead of
 * an empty dependency array — attached fresh to whichever `<div>` is
 * currently mounted, unmount-then-remount included.
 */
import { useEffect, useRef, useState } from 'react';
import { router } from '@inertiajs/react';

import { navigates } from '../../nav';

export interface PickerLinksOptions {
  /**
   * Called with the href just before the visit happens. Returning `false`
   * declines it and lets the anchor navigate itself, as a real, uncaught
   * `<a href>` press would. Any other return value (including none) lets the
   * visit proceed.
   */
  onVisit?: (href: string) => boolean | void;
}

/**
 * One capture-phase `click` listener on a picker's wrapper. Every descendant
 * `<a href>` becomes an Inertia visit on a plain left press and stays a real
 * link for every other gesture — ⌘/ctrl/shift/alt-click, middle-click,
 * "open in new tab", "copy link address" — because {@link navigates} is
 * asked before anything here touches the event.
 *
 * @param options
 * @returns A ref CALLBACK to place on the picker's own wrapper element —
 *          see this file's own top docblock for why a plain `useRef` object
 *          cannot survive the wrapper unmounting and remounting. Assignable
 *          straight to JSX's `ref` prop exactly like a `useRef` result
 *          would be (`<div ref={wrapper}>`); nothing here needs a caller to
 *          change how it is used.
 */
export function usePickerLinks(options?: PickerLinksOptions): (node: HTMLDivElement | null) => void {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const latest = useRef(options);

  useEffect(() => {
    latest.current = options;
  }, [options]);

  useEffect(() => {
    if (node === null) {
      return undefined;
    }

    const handler = (event: MouseEvent): void => {
      if (navigates(event)) {
        return;
      }

      const target = event.target as Element | null;
      const anchor = target?.closest?.('a[href]') ?? null;

      if (anchor === null || !node.contains(anchor)) {
        return;
      }

      if (anchor.hasAttribute('target') || anchor.hasAttribute('download')) {
        return;
      }

      const href = anchor.getAttribute('href') ?? '';

      // Same-origin, app-relative — every href inside these four panels is
      // `/mine…`. Anything else (there is none today) is left to the
      // browser rather than handed to `router.visit`.
      if (!href.startsWith('/')) {
        return;
      }

      if (latest.current?.onVisit?.(href) === false) {
        return;
      }

      event.preventDefault();
      router.visit(href, { preserveState: true, preserveScroll: true });
    };

    node.addEventListener('click', handler, true);

    return () => {
      node.removeEventListener('click', handler, true);
    };
    // Keyed on the NODE, not `[]` — see this file's own top docblock. Every
    // attach (mount, or a remount after `GroupPicker` returned `null` and
    // back) runs this effect again, on whichever `<div>` is current.
  }, [node]);

  // `setNode` IS the callback ref, unwrapped — a callback ref is called
  // with exactly one argument, the instance or `null`, which is precisely
  // `useState`'s own setter signature once no updater function is ever
  // passed, and that setter is already referentially stable across
  // renders. A `useCallback` around it would memoise a value that was
  // already stable, for no benefit.
  return setNode;
}
