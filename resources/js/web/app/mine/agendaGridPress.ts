/**
 * The agenda's bare-grid press (open the composer at that minute) and hover
 * (the ghost preview), out of `AgendaHost.tsx` so the desktop's agenda binds
 * the same listeners. Neither `MineAgendaGrid` nor any Tier A file exposes a
 * canvas-level press, so this binds real listeners on the scope root, exactly
 * the imperative-DOM discipline `agendaDrag.ts` itself uses one level up. Safe
 * alongside that engine: its own `pointerdown` returns with no
 * `preventDefault()` the moment it finds no draggable chip under the press, so
 * the `click` this listens for still fires, and its `pointermove` is a no-op
 * whenever no gesture is held.
 *
 * A click on an all-day band's empty space opens that day's all-day composer
 * (`openBand`), the band's twin of a bare hour — its `+` alone was a 22px
 * target that only shows on hover.
 */
import { useEffect } from 'react';

import { minutesAt, rowTopsFrom, snap } from '../../../ui/app/mine/agendaCalc';
import type { UseMineAgendaComposeResult } from './useMineAgendaCompose';

export function useAgendaGridPress(
  containerNode: HTMLElement | null,
  enabled: boolean,
  hourHeightPx: number,
  windowStart: number,
  windowEnd: number,
  compose: Pick<UseMineAgendaComposeResult, 'openComposer' | 'showGhost' | 'hideGhost'>,
  openBand?: (day: string) => void
): void {
  useEffect(() => {
    if (containerNode === null || !enabled) return undefined;

    function bareGridHit(target: EventTarget | null): { canvas: Element; day: string } | null {
      if (!(target instanceof Element)) return null;
      if (target.closest('[data-mine-agenda-block]') !== null) return null;
      if (target.closest('[data-mine-agenda-grip]') !== null) return null;
      if (target.closest('[data-mine-cal-chip]') !== null) return null;
      if (target.closest('[data-mine-agenda-band]') !== null) return null;
      if (target.closest('[data-mine-cal-undated]') !== null) return null;
      if (target.closest('[data-mine-agenda-fold]') !== null) return null;
      if (target.closest('[data-mine-agenda-compose]') !== null) return null;
      // A closed fold's strip (plan §11): its click opens the fold (`usePlanFreeTime`), never the composer at a hidden minute.
      if (target.closest('[data-mine-agenda-quiet]') !== null) return null;

      const canvas = target.closest('[data-mine-agenda-canvas]');

      if (canvas === null) return null;

      const day = canvas.getAttribute('data-mine-agenda-canvas');

      if (day === null || day === '') return null;

      return { canvas, day };
    }

    function minuteAt(canvas: Element, clientY: number): number {
      const rect = canvas.getBoundingClientRect();
      const raw = snap(minutesAt(clientY - rect.top, hourHeightPx, windowStart, rowTopsFrom(canvas.getAttribute('data-row-tops'))));

      return Math.max(windowStart, Math.min(windowEnd - 1, raw));
    }

    function bareBandDay(target: EventTarget | null): string | null {
      if (!(target instanceof Element)) return null;
      if (target.closest('[data-mine-cal-chip], button, a, input, textarea, [data-mine-agenda-compose]') !== null) return null;

      return target.closest('[data-mine-agenda-band]')?.getAttribute('data-mine-agenda-band') || null;
    }

    function onClick(event: MouseEvent): void {
      const bandDay = openBand ? bareBandDay(event.target) : null;

      if (bandDay !== null) {
        openBand?.(bandDay);

        return;
      }

      const hit = bareGridHit(event.target);

      if (hit === null) return;

      compose.openComposer(hit.day, minuteAt(hit.canvas, event.clientY));
    }

    function onPointerMove(event: PointerEvent): void {
      // A drag draws its own ghost — never the composer's under it.
      const hit = document.body.classList.contains('tasks-dragging') ? null : bareGridHit(event.target);

      if (hit === null) {
        compose.hideGhost();

        return;
      }

      compose.showGhost({ pointerType: event.pointerType, day: hit.day, start: minuteAt(hit.canvas, event.clientY) });
    }

    function onPointerLeave(): void {
      compose.hideGhost();
    }

    containerNode.addEventListener('click', onClick);
    containerNode.addEventListener('pointermove', onPointerMove);
    containerNode.addEventListener('pointerleave', onPointerLeave);

    return () => {
      containerNode.removeEventListener('click', onClick);
      containerNode.removeEventListener('pointermove', onPointerMove);
      containerNode.removeEventListener('pointerleave', onPointerLeave);
    };
  });
}
