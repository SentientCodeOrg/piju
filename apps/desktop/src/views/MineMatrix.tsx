/**
 * My tasks' Eisenhower matrix: the web's Tier A `MineMatrixView`, fed from
 * core's list rows the way `MineBoard.tsx` feeds the board. The rules are
 * core's (`view/matrix.ts`), "today" is this device's day (`today`), and the
 * drag is the web's card engine (`cardDrag.ts`) with one lane per quadrant.
 *
 * A drop queues what `moveTo()` names — a `task.update` for the priority and a
 * `task.schedule` for the day — one after the other; a refusal stops the rest.
 * A row this device may not edit is offered no quadrant.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MineMatrixView, type MineMatrixQuadrant } from '@piju/ui/components/app/mine/MineMatrixView';
import type { MineCardTask } from '@piju/ui/components/app/mine/MineCard';
import type { MineListGroupShape } from '@piju/ui/components/app/mine/MineListView';
import type { mineLabels } from '@piju/ui/mine-labels';
import type { MyTasks } from '@piju/core/view/mine';
import type { Card } from '@piju/core/view/cards';
import { MATRIX_SHOWN, QUADRANTS, moveTo, quadrantOf, type Quadrant } from '@piju/core/view/matrix';
import { armCardDrag, type MineCardSend } from '../../../../resources/js/web/app/mine/cardDrag';
import type { WriteResult } from '../../../../resources/js/web/write';
import { t } from '../../../../resources/js/lang/store.js';
import type { DesktopCommand } from '../actions/commands';
import type { MineRowFacts } from './mineList';

type Row = MineListGroupShape['rows'][number];

interface Override { priority?: string; dueDate?: string }

const TITLE: Record<Quadrant, string> = { do: 'matrix_do', plan: 'matrix_plan', delegate: 'matrix_delegate', drop: 'matrix_drop' };

export function MineMatrix({
  data, groups, byKey, facts, words, today, canEdit, icon, empty, onCommand, onOpenTask, onRowMenu, onToggleDone,
}: {
  data: MyTasks;
  groups: MineListGroupShape[];
  byKey: Map<string, Card>;
  facts: MineRowFacts;
  words: ReturnType<typeof mineLabels>;
  /** This device's day, `Y-m-d`. */
  today: string;
  /** Whether a drop can be written at all. */
  canEdit: boolean;
  icon(glyph: string): ReactNode;
  /** Drawn instead of the grid when no task is open. */
  empty: ReactNode;
  /** Queue one command, unsaid: `null` when held, else the refusal's words. */
  onCommand(command: DesktopCommand): Promise<string | null>;
  onOpenTask(card: Card): void;
  onRowMenu?(card: Card): void;
  onToggleDone?(card: Card): void;
}) {
  const [plan, setPlan] = useState<ReadonlyMap<number, Override>>(new Map());
  const planNow = useRef(plan);
  const take = (next: ReadonlyMap<number, Override>): void => { planNow.current = next; setPlan(next); };
  const moving = useRef(0);
  useEffect(() => { if (moving.current === 0) take(new Map()); }, [data]);

  const byId = new Map([...byKey.values()].map(card => [card.id, card]));
  const cardOf = (id: number): Card | undefined => byId.get(id);
  const rows = groups.flatMap(group => group.rows).filter(row => !row.done);
  const seen = new Set<number>();
  const open = rows.filter(row => !seen.has(row.id) && seen.add(row.id));
  const factsOf = (row: Row) => ({
    priority: plan.get(row.id)?.priority ?? row.priorityValue ?? 'medium',
    dueDate: plan.get(row.id)?.dueDate ?? byId.get(row.id)?.dueDate ?? null,
  });
  const vocabulary = words.vocabulary;

  function cardFor(row: Row): MineCardTask {
    const card = cardOf(row.id);
    const board = data.personalBoard;
    const personal = facts.personal.has(`${row.tenantId}:${row.spaceId}`);
    const { priority, dueDate } = factsOf(row);
    const moved = dueDate !== (card?.dueDate ?? null);
    return {
      id: row.id,
      title: row.title,
      kind: row.kind,
      kindLabel: row.kind === 'milestone' ? vocabulary.milestone : row.kind === 'approval' ? vocabulary.approval : null,
      done: false,
      canEdit: row.canEdit,
      priority: (priority || 'medium') as MineCardTask['priority'],
      rank: '',
      dueValue: dueDate ?? '',
      due: moved && dueDate !== null ? { text: dueDate, title: dueDate, overdue: dueDate < today }
        : row.due === null ? null : { text: row.due.text, title: row.due.title, overdue: row.due.tone === 'overdue' },
      assignee: row.assignee,
      labels: row.labels,
      fields: [],
      fieldsOwned: false,
      approval: null,
      repeats: row.repeats,
      blockedCount: row.blockedCount,
      blockedTooltip: row.blockedTooltip,
      subtasksCount: row.subCount?.total ?? 0,
      completedSubtasksCount: row.subCount?.done ?? 0,
      openSubtasks: row.openSubtasks,
      boardCount: row.boardCount ?? 1,
      sharedTooltip: row.sharedTooltip,
      context: board !== null && row.tenantId === board.tenantId && row.spaceId === board.spaceId ? null : personal ? words.personalTask : card?.spaceName ?? null,
    };
  }

  const shown = open.slice(0, MATRIX_SHOWN);
  const quadrants: MineMatrixQuadrant[] = QUADRANTS.map(key => {
    const tasks = shown.filter(row => quadrantOf(factsOf(row), today) === key).map(cardFor);
    return { key, title: t(TITLE[key]), count: tasks.length, tasks };
  });

  /** The writes a drop means, in order; the first refusal stops the rest and takes the guess back. */
  async function send(drop: MineCardSend): Promise<WriteResult> {
    const refused = (error: string | null): WriteResult => ({ kind: 'refused', error, body: {} });
    const card = cardOf(drop.taskId);
    const row = open.find(one => one.id === drop.taskId);
    const target = drop.laneKey as Quadrant;
    if (card === undefined || row === undefined || !QUADRANTS.includes(target) || !row.canEdit) return refused(null);
    const move = moveTo(factsOf(row), target, today);
    if (move.priority === undefined && move.dueDate === undefined) return { kind: 'ok', body: { completed: false } };
    const was = planNow.current;
    take(new Map(was).set(row.id, { ...was.get(row.id), ...move }));
    moving.current += 1;
    let refusal: string | null = null;
    const where = { tenantId: card.tenantId, taskId: card.id };
    if (move.priority !== undefined) refusal = await onCommand({ type: 'task.update', ...where, edits: { priority: move.priority } });
    if (move.dueDate !== undefined && refusal === null) refusal = await onCommand({ type: 'task.schedule', ...where, schedule: { due_date: move.dueDate } });
    moving.current -= 1;
    if (refusal !== null) { take(was); return refused(refusal); }
    return { kind: 'ok', body: { completed: false } };
  }

  const sendRef = useRef(send);
  sendRef.current = send;
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const grid = box.current?.querySelector<HTMLElement>('#tasks-matrix');
    if (!canEdit || !grid) return;
    void armCardDrag(grid, {
      onCardMoved: () => undefined, // the guess is drawn in `send`, which knows the lane
      send: drop => sendRef.current(drop),
      accepts: taskId => open.find(row => row.id === taskId)?.canEdit === true,
    });
  });

  if (open.length === 0) return <>{empty}</>;
  return <div ref={box} style={{ minWidth: 0 }}>
    <MineMatrixView
      quadrants={quadrants}
      cardVocabulary={{
        markComplete: vocabulary.markComplete ?? '', markIncomplete: vocabulary.markIncomplete ?? '', rowMenu: vocabulary.rowMenu ?? '',
        priorityUrgent: vocabulary.priorityUrgent ?? '', repeats: vocabulary.repeats ?? '', subtasks: vocabulary.subtasks ?? '',
        sourceOpen: vocabulary.sourceOpen ?? '', openSubtasks: vocabulary.openSubtasks,
      }}
      footer={open.length > shown.length ? t('matrix_showing', { shown: shown.length, total: open.length }) : null}
      icon={icon}
      onOpenTask={id => { const card = cardOf(id); if (card) onOpenTask(card); }}
      onRowMenu={id => { const card = cardOf(id); if (card) onRowMenu?.(card); }}
      onToggleDone={id => { const card = cardOf(id); if (card) onToggleDone?.(card); }}
      testID="mine-matrix"
    />
  </div>;
}
