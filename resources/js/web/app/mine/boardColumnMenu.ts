/**
 * Tier B geometry for Tier A's marker-only column ⋯ menu
 * (`MineBoardColumn.tsx`'s `[data-mine-column-menu]`, styled `right: 0` —
 * right-aligned to its own trigger, so it extends LEFTWARD). A column near
 * the left edge of the scrollable board — the first one, always — opens a
 * panel whose left edge sits outside the visible board span; this shifts it
 * back in. Shared by the web's `BoardHost.tsx` and the desktop's
 * `MineBoard.tsx` (3b of `dev-docs/2026-09-23-desktop-board-views.md`'s Tier
 * A reuse): both wire it the same way, `onMenuOpenChange` plus a
 * resize/scroll listener, because both scroll the SAME `data-mine-board-scope`
 * node the bounds below are measured against.
 */

type HorizontalEdges = { left: number; right: number };

/** Signed horizontal correction that keeps a popup inside the visible board span. */
export function columnMenuShift(panel: HorizontalEdges, bounds: HorizontalEdges): number {
  if (panel.left < bounds.left) return bounds.left - panel.left;
  if (panel.right > bounds.right) return bounds.right - panel.right;
  return 0;
}

/**
 * Re-measures every open column menu against its own scrolling board's
 * current on-screen box (`[data-mine-board-scope]`, the horizontal
 * `ScrollView` — its `getBoundingClientRect()` is already the visible
 * portion, whatever the scroll offset), which is what keeps the fix correct
 * inside an `overflow: auto` ancestor too: the shift lands the panel inside
 * that box's CURRENT visible rect, never past it.
 */
export function placeOpenColumnMenus(): void {
  document.querySelectorAll<HTMLElement>('[data-mine-column-menu]').forEach((panel) => {
    panel.style.transform = '';

    const panelRect = panel.getBoundingClientRect();
    const scope = panel.closest<HTMLElement>('[data-mine-board-scope]');
    const scopeRect = scope?.getBoundingClientRect();
    const viewportRight = window.innerWidth || document.documentElement.clientWidth;
    const bounds = {
      left: Math.max(0, scopeRect && scopeRect.width > 0 ? scopeRect.left : 0),
      right: Math.min(viewportRight, scopeRect && scopeRect.width > 0 ? scopeRect.right : viewportRight),
    };
    const shift = columnMenuShift(panelRect, bounds);

    if (shift !== 0) panel.style.transform = `translateX(${shift}px)`;
  });
}
