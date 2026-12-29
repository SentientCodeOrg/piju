/**
 * My tasks' — or a space's — timeline: the web's Tier A `MineTimelineGrid`,
 * fed from the list's own rows the way `MineCalendar.tsx` feeds the calendar
 * (3f of `dev-docs/2026-09-23-desktop-board-views.md`).
 *
 * The web's `TimelineHost.tsx` already lays the chart out in TypeScript
 * (`timelineChart.ts`, drift-checked against the Blade by
 * `GanttLayoutAgreesTest`); the one thing its server builds is the window,
 * and here `mineTimelineWindow()` — `TimelineWindow::from()`'s twin, checked
 * by `TimelineWindowAgreesTest` — builds it off the store. Arrows and the
 * critical path are the web's own `plan()`/`criticalOf()` over core's
 * `dependencies`; the rows nest by `parent_task_id` (`data.children`).
 *
 * The drag is the web's engine (`armTimelineDrag`), its `send` one queued
 * `task.schedule`; zoom, detail and the critical path are the web's hooks,
 * kept in this device's `localStorage` under the web's own keys.
 *
 * ⚠️ THE BANDS ARE THE LIST'S SECTION GROUPS, read with `group` forced to
 * `section` (`readLocal`'s `tl`): `timeline.blade.php` groups by section
 * whatever the toolbar says, and so does this.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MineTimelineGrid, type MineTimelineColumnPlan, type MineTimelineRow } from '@piju/ui/components/app/mine/MineTimelineGrid';
import type { MineTimelineBarShape } from '@piju/ui/components/app/mine/MineTimelineBar';
import type { MineListGroupShape } from '@piju/ui/components/app/mine/MineListView';
import { plan } from '@piju/ui/components/app/mine/ganttLinks';
import { criticalOf } from '@piju/ui/components/app/mine/criticalPath';
import type { MineSpanDatePair } from '@piju/ui/components/app/mine/spanRules';
import type { mineLabels } from '@piju/ui/mine-labels';
import type { MyTasks } from '@piju/core/view/mine';
import type { Card } from '@piju/core/view/cards';
import type { Schedule } from '@piju/core/actions/write';
import { LabelChip } from '../../../../resources/js/ui/app/LabelChip';
import { Avatar } from '../../../../resources/js/ui/app/Avatar';
import { armTimelineDrag, disarmMineTimelineDrag, MINE_TIMELINE_GRID_SELECTOR } from '../../../../resources/js/web/app/mine/timelineDrag';
import { useMineTimelineZoom } from '../../../../resources/js/web/app/mine/useMineTimelineZoom';
import { useMineTimelineDetail } from '../../../../resources/js/web/app/mine/useMineTimelineDetail';
import {
  MINE_TIMELINE_FIELD_WIDTH_PX, MINE_TIMELINE_NAME_WIDTH_PX, mineTimelineBarAt, mineTimelineChart, mineTimelineColumnPlan,
  mineTimelineHeaderColumns, mineTimelineLabelOffset, mineTimelineTodayColumn, mineTimelineWindow, shortDate, useMineTimelineCritical,
  type MineTimelineChartRow,
} from '../../../../resources/js/web/app/mine/timelineChart';
import { MineTimelineViewTool, UndatedItem } from '../../../../resources/js/web/app/mine/timelineParts';
import type { MineFieldDefinition, MineSection, MineTaskRow } from '../../../../resources/js/web/app/mine/props';
import type { WriteResult } from '../../../../resources/js/web/write';
import { tChoice } from '../../../../resources/js/web/t';
import type { TimelineLink } from '../screens/localProjection';

type Row = MineListGroupShape['rows'][number];
type Child = Row['children'][number];

/** `readLocal`'s timeline facts — see `timelineFacts()` there. */
export interface MineTimelineFacts {
  starts: Record<string, string>;
  links: TimelineLink[];
  /** The dates below the drawn sub-tasks, for the window alone. */
  deeper: { start: string | null; due: string | null }[];
}

const PRIORITIES = ['urgent', 'high', 'low'] as const;

/**
 * The web's `rememberSpaceId` — the board a timeline's zoom, detail and
 * critical path are kept under — behind the profile, as `useRailLens` keeps
 * the lens: `localStorage` outlives a sign-out, and the next reader on this
 * device must not open on the last one's chart.
 */
export function mineTimelineBucket(profileId: string | undefined, data: MyTasks): string {
  const board = String(data.space?.spaceId ?? data.personalBoard?.spaceId ?? 'mine');
  return profileId === undefined ? board : `${profileId}.${board}`;
}

export function MineTimeline({
  data, groups, byKey, facts, columns, bucket, words, canEdit, today, locale, icon, onSchedule, onOpenTask, onRowMenu,
}: {
  data: MyTasks;
  /** `mineListGroups()`'s own, grouped by section — the chart's bands and each bar's facts. */
  groups: MineListGroupShape[];
  byKey: Map<string, Card>;
  facts: MineTimelineFacts;
  /** The list's columns, in order — the web's `columnOrder`, which the frozen cells follow. */
  columns: readonly { key: string; hidden: boolean }[];
  /** Where zoom, detail and the critical path are remembered — {@link mineTimelineBucket}. */
  bucket: string;
  words: ReturnType<typeof mineLabels>;
  /** The page's own right to arrange, and a way to write at all — every drag. */
  canEdit: boolean;
  today: string;
  locale: string;
  icon(glyph: string): ReactNode;
  /** Queue one `task.schedule`, unsaid — `null` when held, else the refusal's words, which the engine's own toast says. */
  onSchedule(card: Card, schedule: Schedule): Promise<string | null>;
  onOpenTask(card: Card): void;
  onRowMenu?(card: Card): void;
}) {
  const T = words.timelineChrome;

  // ── The rows, as the web's wire states them (`MineTaskRow`), and the bands
  // they fall under: one per drawn section group, the assigned arm last.
  const byId = new Map<number, Card>();
  const cells = new Map<number, Row | Child>();
  const sections: MineSection[] = [];
  const tasks: MineTaskRow[] = [];
  const assigned: MineTaskRow[] = [];
  const subtasks: Record<string, MineTaskRow> = {};
  const subtasksByParent: Record<string, number[]> = {};
  const subtasksDeeper: Record<string, number> = {};
  const taskOf = (row: Row | Child, card: Card, sectionId: number | null): MineTaskRow => {
    byId.set(card.id, card);
    cells.set(card.id, row);
    const priority = PRIORITIES.find(one => one === card.priority);
    const start = facts.starts[`${card.tenantId}:${card.id}`];
    return {
      id: card.id, title: card.title, spaceId: card.spaceId,
      ...(card.type === 'milestone' || card.type === 'approval' ? { kind: card.type } : {}),
      ...(card.done ? { done: true as const } : {}),
      ...(card.late ? { overdue: true as const } : {}),
      ...(priority ? { priority } : {}),
      ...(card.dueDate ? { dueDate: card.dueDate } : {}),
      ...(start ? { startDate: start } : {}),
      ...(sectionId === null ? {} : { sectionId }),
      labelIds: row.labels.map(label => label.id),
      ...(card.assignedTo === null ? {} : { assignedTo: card.assignedTo }),
      ...(canEdit && row.canEdit !== false ? { canEdit: true as const } : {}),
      rank: '',
    };
  };
  groups.forEach((group, index) => {
    const band = group.key === 'assigned' ? null : index + 1;
    if (band !== null) sections.push({ id: band, name: group.section.name, ...(group.section.description ? { description: group.section.description } : {}) });
    for (const row of group.rows) {
      const card = byKey.get(`${row.tenantId}:${row.id}`);
      if (!card) continue;
      (band === null ? assigned : tasks).push(taskOf(row, card, band));
      const kids = row.children.flatMap((child) => {
        const kid = byKey.get(`${child.tenantId}:${child.id}`);
        if (!kid) return [];
        subtasks[kid.id] = taskOf(child, kid, null);
        const deeper = data.nested[`${kid.tenantId}:${kid.id}`]?.total ?? 0;
        if (deeper > 0) subtasksDeeper[kid.id] = deeper;
        return [kid.id];
      });
      if (kids.length > 0) subtasksByParent[card.id] = kids;
    }
  });

  // `TimelineWindow::from()` over every row and sub-task the page holds.
  const frame = mineTimelineWindow([
    ...[...tasks, ...assigned, ...Object.values(subtasks)].map(task => ({ start: task.startDate, due: task.dueDate })),
    ...facts.deeper,
  ], today);

  const detail = useMineTimelineDetail({ spaceId: bucket });
  const zoom = useMineTimelineZoom({ spaceId: bucket, unit: frame.unit, columns: frame.columns, detailFull: detail.full });
  const critical = useMineTimelineCritical(bucket);

  // ── The optimistic overlay a drop draws before the re-read — `TimelineHost`'s
  // `spanOverride`, dropped once a re-read lands with nothing in flight.
  const [spanOverride, setSpanOverride] = useState<ReadonlyMap<number, MineSpanDatePair | null>>(new Map());
  const moving = useRef(0);
  useEffect(() => {
    if (moving.current === 0) setSpanOverride(new Map());
  }, [data]);

  const columnPlan = mineTimelineColumnPlan(columns,
    data.fields.map(field => ({ id: field.id, name: field.name, type: field.type, options: null }) as MineFieldDefinition),
    { label: words.columns.label, assignee: words.columns.assignee, due: words.columns.due, priority: words.columns.priority, space: T.space });
  // `1 + count($ganttPlan)` — and it does not change when the columns fold (`TimelineHost.tsx`).
  const labelColumns = 1 + columnPlan.length;
  const chart = mineTimelineChart({
    tasks, assigned, assignedLabel: words.assigned, sections, unsectionedLabel: words.unsectioned,
    subtasks, subtasksByParent, subtasksDeeper,
    windowStart: frame.start, windowEnd: frame.end, unit: frame.unit, labelColumns,
  });
  // From the stored dates, never a preview, in the drawn row order — `TimelineHost.tsx`'s own rule.
  const planned = plan(chart.bars, facts.links);
  const criticalMarks = criticalOf(chart.bars, facts.links, chart.order);

  function barShapeOf(row: MineTimelineChartRow & { kind: 'bar' }): MineTimelineBarShape {
    const candidate = spanOverride.get(row.task.id) ?? null;
    const previewed = candidate === null ? null : mineTimelineBarAt(candidate.startDate, candidate.dueDate, frame.start, frame.end, frame.unit, labelColumns);
    const placed = previewed ?? row.bar;
    const undrawn = detail.linksOff ? 0 : (planned.more[row.task.id] ?? 0);
    return {
      taskId: row.task.id, title: row.task.title, kind: row.task.kind, done: row.task.done === true, overdue: row.task.overdue === true,
      priority: row.task.priority, summary: row.summary, child: row.child, critical: criticalMarks.tasks.has(row.task.id),
      canEdit: row.task.canEdit === true, column: placed.column, span: placed.span, band: row.band, rank: '',
      dueDate: row.task.dueDate ?? null, startDate: row.task.startDate ?? null,
      assigneeName: byId.get(row.task.id)?.assignee?.name ?? '',
      linksUndrawnCount: undrawn,
      linksUndrawnTooltip: undrawn > 0 ? tChoice('gantt_links_undrawn', undrawn) : undefined,
    };
  }

  const rows: MineTimelineRow[] = chart.rows.map(row => (row.kind === 'heading'
    ? { kind: 'heading' as const, key: row.key, heading: row.heading, note: row.note }
    : {
      kind: 'bar' as const, key: row.key, bar: barShapeOf(row),
      subtasksDeeperCount: row.deeper,
      subtasksDeeperTooltip: row.deeper > 0 ? tChoice('gantt_subtasks_deeper', row.deeper) : undefined,
    }));

  const refused = (error: string | null): WriteResult => ({ kind: 'refused', error, body: {} });
  /** The one `task.schedule` a drop means, counted in flight so a re-read does not drop the overlay under it. */
  async function schedule(taskId: number, wire: Schedule): Promise<WriteResult> {
    const card = byId.get(taskId);
    if (card === undefined) return refused(null);
    moving.current += 1;
    const refusal = await onSchedule(card, wire);
    moving.current -= 1;
    return refusal === null ? { kind: 'ok', body: {} } : refused(refusal);
  }

  // Armed on the real DOM every render — the engine re-reads its handlers at
  // gesture time, so a zoom between press and release is seen.
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const grid = box.current?.querySelector<HTMLElement>(MINE_TIMELINE_GRID_SELECTOR);
    if (!grid || !canEdit) return;
    armTimelineDrag(grid, {
      chart: { start: frame.start, unit: frame.unit, columns: frame.columns, columnWidthPx: zoom.columnWidthPx },
      onBarMoving: (taskId, span) => setSpanOverride((was) => {
        const next = new Map(was);
        if (span === null) next.delete(taskId); else next.set(taskId, span);
        return next;
      }),
      onBarMoved: () => undefined, // the re-read lays the chart out again — a new window included
      onBarRefused: (taskId, original) => setSpanOverride(was => new Map(was).set(taskId, original)),
      send: drop => schedule(drop.taskId, drop.wire as Schedule),
    });
  });
  // The teardown — once, when the grid itself goes.
  useEffect(() => {
    const grid = box.current?.querySelector<HTMLElement>(MINE_TIMELINE_GRID_SELECTOR);
    return grid ? () => disarmMineTimelineDrag(grid) : undefined;
  }, []);

  // The view tool, portalled into the toolbar's slot as `TimelineHost` portals it.
  const [slot, setSlot] = useState<Element | null>(null);
  useEffect(() => { setSlot(document.querySelector('[data-mine-view-tool-slot]')); }, []);

  const V = words.vocabulary;
  /** `gantt-cell.blade.php` — `TimelineHost.tsx`'s `renderCell()`, over the list's own row. */
  function renderCell(row: { bar: MineTimelineBarShape }, column: MineTimelineColumnPlan): ReactNode {
    const cell = cells.get(row.bar.taskId);
    const card = byId.get(row.bar.taskId);
    if (cell === undefined || card === undefined) return null;
    if (column.key.startsWith('field.')) {
      const answer = cell.fields.find(field => field.key === column.key);
      if (!answer || answer.text === '') return null;
      return <span className="tasks-gantt-answer" style={answer.color ? { ['--answer-color' as string]: answer.color } as CSSProperties : undefined}>{answer.text}</span>;
    }
    if (column.key === 'label') return cell.labels.map(label => <LabelChip key={label.id} label={label} />);
    if (column.key === 'assignee') {
      return card.assignee && <span title={card.assignee.name} aria-label={card.assignee.name}><Avatar initials={card.assignee.initials} avatar={null} /></span>;
    }
    if (column.key === 'due') {
      return card.dueDate && <span className={card.late ? 'tasks-gantt-date is-overdue' : 'tasks-gantt-date'}>{shortDate(card.dueDate, locale)}</span>;
    }
    if (column.key === 'priority') {
      // Medium says nothing — `gantt-cell.blade.php:75-79`.
      const priority = PRIORITIES.find(one => one === card.priority);
      if (!priority) return null;
      const label = priority === 'urgent' ? V.priorityUrgent : priority === 'high' ? V.priorityHigh : V.priorityLow;
      return <span className={`tasks-chip${priority === 'low' ? '' : ` tasks-chip--${priority}`}`}>{label}</span>;
    }
    if (column.key === 'space') return card.spaceName && <span className="tasks-gantt-answer">{card.spaceName}</span>;
    return null;
  }

  const open = (id: number): void => { const card = byId.get(id); if (card) onOpenTask(card); };

  return <div ref={box} id="tasks-mine-timeline-scope" data-mine-timeline-scope="" data-testid="mine-timeline-scope" style={{ minWidth: 0 }}>
    {slot && createPortal(<MineTimelineViewTool icon={icon} zoom={zoom} detail={detail} critical={critical} chrome={{
      timelineZoom: T.zoom, timelineZoomIn: T.zoomIn, timelineZoomOut: T.zoomOut,
      ganttDetail: T.detail, ganttCritical: T.critical, ganttCriticalShort: T.criticalShort,
    }} />, slot)}
    <MineTimelineGrid
      headerColumns={mineTimelineHeaderColumns(frame.start, frame.unit, frame.columns, locale)}
      unit={frame.unit}
      columnPlan={detail.columnsOff ? [] : columnPlan}
      rows={rows}
      todayColumn={mineTimelineTodayColumn(today, frame.start, frame.end, frame.unit, labelColumns)}
      columnWidthPx={zoom.columnWidthPx}
      firstCalendarColumn={mineTimelineLabelOffset(labelColumns)}
      nameColumnWidthPx={MINE_TIMELINE_NAME_WIDTH_PX}
      fieldColumnWidthPx={MINE_TIMELINE_FIELD_WIDTH_PX}
      arrows={detail.linksOff ? [] : planned.arrows}
      criticalLinks={criticalMarks.links}
      criticalPathOn={critical.on}
      vocabulary={{ tasksCorner: V.tasksField ?? '', rowMenu: V.rowMenu ?? '', sectionDescriptionLabel: words.sections.description }}
      summaryOfSuffix={T.summaryOf}
      typeMilestoneLabel={V.milestone}
      icon={icon}
      renderCell={renderCell}
      onOpenTask={open}
      onRowMenu={(id) => { const card = byId.get(id); if (card) onRowMenu?.(card); }}
      testID="mine-timeline"
    />
    {/* `timeline.blade.php:629`'s own `data-undated-block`, always drawn. */}
    <div data-undated-block="">
      {chart.undated.length > 0 && <>
        <h2 className="tasks-team-heading"><i className="fas fa-calendar-xmark" aria-hidden="true" /> {words.calendarChrome.noDueDate}</h2>
        <div className="tasks-undated" data-testid="mine-timeline-undated">
          {chart.undated.map(task => {
            const person = byId.get(task.id)?.assignee ?? null;
            return <UndatedItem key={task.id} task={task} person={person && { name: person.name, initials: person.initials }} onOpen={() => open(task.id)} />;
          })}
        </div>
      </>}
    </div>
  </div>;
}
