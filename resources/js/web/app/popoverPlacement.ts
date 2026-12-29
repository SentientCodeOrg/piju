/**
 * Where a measured popover goes — the port of `space-identity.js`'s `place()`
 * and `space-panel.js`'s `placeAccess()`, in one function.
 *
 * ⚠️ EXTRACTED, NOT COPIED. `MastHost.tsx` wrote this for the board's own two
 * popovers; the boards list needs exactly the same measurement for the card's
 * identity editor and its "Add to team" picker, and a second copy is how the
 * two would drift the first time a breakpoint moved. The only generalisation
 * is `maxVarName`: the stylesheet reads a different custom property per
 * popover, and the caller names its own.
 *
 * Returns inline overrides for `top`/`bottom`/`left` and that custom property;
 * the KEPT stylesheet supplies everything else (width, the phone breakpoint,
 * the scroll).
 *
 * ⚠️ `space-panel.js`'s EARLY RETURN UNDER 40rem IS NOT REPRODUCED, and that
 * is `MastHost.tsx`'s own reasoning kept verbatim: its media query already
 * overrides every inset `!important`, so measuring unconditionally
 * (`space-identity.js`'s own choice) is harmless at that width and one
 * function serves every popover instead of one per breakpoint.
 */

const MARGIN = 12;
const GAP = 6;
/** Neither side has room to be a side at all under this — pin full-height instead. */
const MIN_SIDE = 160;

export function measurePlacement(
  anchor: HTMLElement,
  pop: HTMLElement,
  maxVarName: string
): Record<string, string> {
  const rect = anchor.getBoundingClientRect();
  const width = pop.offsetWidth;
  const wants = pop.scrollHeight;
  const below = window.innerHeight - rect.bottom - GAP - MARGIN;
  const above = rect.top - GAP - MARGIN;

  const left = `${Math.max(MARGIN, Math.min(rect.left, window.innerWidth - width - MARGIN))}px`;

  if (Math.max(below, above) < MIN_SIDE) {
    return {
      left,
      top: `${MARGIN}px`,
      bottom: 'auto',
      [maxVarName]: `${Math.max(0, window.innerHeight - MARGIN * 2)}px`,
    };
  }

  if (below >= wants || below >= above) {
    return {
      left,
      top: `${rect.bottom + GAP}px`,
      bottom: 'auto',
      [maxVarName]: `${below}px`,
    };
  }

  return {
    left,
    top: 'auto',
    bottom: `${window.innerHeight - rect.top + GAP}px`,
    [maxVarName]: `${above}px`,
  };
}
