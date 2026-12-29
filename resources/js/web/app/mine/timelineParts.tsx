/**
 * The timeline's two Tier B pieces a host with no Inertia draws too — lifted
 * out of `TimelineHost.tsx` so the desktop mounts the same markup
 * (dev-docs/2026-09-23-desktop-board-views.md, 3f): the three toolbar
 * controls `timeline-menu.blade.php`/`gantt-menu.blade.php` draw, and one
 * task of the undated pile under the chart.
 */
import React from 'react';

import type { UseMineTimelineZoomResult } from './useMineTimelineZoom';
import type { UseMineTimelineDetailResult } from './useMineTimelineDetail';
import type { MineTimelineCritical } from './timelineChart';
import type { MineTaskRow, MineTimelineChrome } from './props';

/** The zoom pair, the detail switch and the critical-path switch — the view tool `TimelineHost.tsx` portals into the toolbar. */
export function MineTimelineViewTool(props: {
  chrome: Pick<MineTimelineChrome, 'timelineZoom' | 'timelineZoomIn' | 'timelineZoomOut' | 'ganttDetail' | 'ganttCritical' | 'ganttCriticalShort'>;
  zoom: UseMineTimelineZoomResult;
  detail: UseMineTimelineDetailResult;
  critical: MineTimelineCritical;
  icon: (glyph: string) => React.ReactNode;
}): React.ReactElement {
  const { chrome, zoom, detail, critical, icon } = props;

  return (
    <>
      <span className="tasks-zoom tasks-view-tool" role="group" aria-label={chrome.timelineZoom}>
        <button
          className="tasks-picker-btn tasks-zoom-btn"
          type="button"
          disabled={zoom.zoomOutDisabled}
          onClick={() => zoom.zoomOut()}
          aria-label={chrome.timelineZoomOut}
          title={chrome.timelineZoomOut}
          data-testid="mine-timeline-zoom-out"
        >
          {icon('fas fa-magnifying-glass-minus')}
        </button>
        <button
          className="tasks-picker-btn tasks-zoom-btn"
          type="button"
          disabled={zoom.zoomInDisabled}
          onClick={() => zoom.zoomIn()}
          aria-label={chrome.timelineZoomIn}
          title={chrome.timelineZoomIn}
          data-testid="mine-timeline-zoom-in"
        >
          {icon('fas fa-magnifying-glass-plus')}
        </button>
      </span>

      {/* ⚠️ THE LABEL NAMES THE STATE, NOT THE PRESS — `useMineTimelineDetail`
           resolves it, and `gantt-detail.js:156-191` feeds the same one word to
           the label, the `aria-label` and the tooltip. */}
      <button
        className={detail.pressed ? 'tasks-picker-btn tasks-view-tool is-on' : 'tasks-picker-btn tasks-view-tool'}
        type="button"
        aria-pressed={detail.pressed}
        aria-label={chrome.ganttDetail}
        title={chrome.ganttDetail}
        onClick={() => detail.toggle()}
        data-testid="mine-timeline-detail"
      >
        {icon(detail.iconClass)}
        <span className="tasks-picker-label">{detail.label}</span>
      </button>

      <button
        className={critical.on ? 'tasks-picker-btn tasks-view-tool is-on' : 'tasks-picker-btn tasks-view-tool'}
        type="button"
        aria-pressed={critical.on}
        aria-label={chrome.ganttCritical}
        title={chrome.ganttCritical}
        onClick={() => critical.toggle()}
        data-testid="mine-timeline-critical"
      >
        {icon('fas fa-route')}
        <span className="tasks-picker-label">{chrome.ganttCriticalShort}</span>
      </button>
    </>
  );
}

/** `CalendarChip::PRIORITY_COLOUR`, in the language a Tier B node writes colours in. Blade puts exactly these five strings in `--lane-color`. */
const LANE_COLOUR: Record<string, string> = {
  urgent: 'var(--brick)',
  high: 'var(--gold)',
  medium: 'var(--accent)',
  low: 'var(--line-strong)',
};

/**
 * One task under the chart — `timeline.blade.php:636-650`'s own
 * `.tasks-calendar-item`.
 *
 * ⚠️ PLAIN MARKUP, NOT A Tier A `Pressable`, AND THAT IS WHAT MAKES IT WORK.
 * These wear `gantt.css`/`app.css`'s own classes, so they look like the pile
 * Blade draws without a second implementation of it — and because nothing here
 * is a `Pressable`, a right-click reaches `web/menu/row.ts`'s document listener
 * exactly as it does on a Blade page. The CLICK is wired explicitly all the
 * same: `task-drawer.js` is a per-view module, not a layout one
 * (`app-layouts-admin-2.js` loads `web/menu/row.ts` and not it), so the delegated
 * `.tasks-calendar-item[data-task-id]` opener Blade relies on is simply not on
 * this document — `openDrawer` through `useMineRowMenu` is.
 */
export function UndatedItem(props: {
  task: MineTaskRow;
  person: { name: string; initials: string } | null;
  onOpen: () => void;
}): React.ReactElement {
  const { task } = props;
  const kind = task.kind ?? 'task';

  return (
    <span
      className={task.done === true ? `tasks-calendar-item is-done tasks-kind--${kind}` : `tasks-calendar-item tasks-kind--${kind}`}
      style={{ ['--lane-color' as string]: LANE_COLOUR[task.priority ?? 'medium'] ?? 'var(--accent)' } as React.CSSProperties}
      data-task-id={task.id}
      data-task-row=""
      data-task-type={kind}
      data-can-edit={task.canEdit === true ? '1' : '0'}
      data-rank={task.rank ?? ''}
      data-due=""
      data-priority={task.priority ?? ''}
      data-assignee={props.person?.name ?? ''}
      tabIndex={0}
      role="button"
      title={task.title}
      onClick={() => props.onOpen()}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;

        event.preventDefault();
        props.onOpen();
      }}
      data-testid={`mine-timeline-undated-${task.id}`}
    >
      <span className="tasks-calendar-line">
        <span data-task-title>{task.title}</span>
      </span>
    </span>
  );
}
