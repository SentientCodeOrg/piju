/**
 * `/mine?view=matrix` — the Eisenhower matrix: `MineMatrixView` fed from the
 * wire, dragged with the board's own card engine (`cardDrag.ts`'s
 * `armCardDrag`), one lane per quadrant.
 *
 * The rules are core's (`view/matrix.ts`): a task's quadrant is its priority
 * and its due date against the reader's today, and a drop is the priority
 * and/or due change `moveTo()` names. "Today" is Mine's `schedule.today` — the
 * server's `HostClock` day for this reader — never `new Date()`.
 *
 * Two writes at most per drop, the ones every other screen makes:
 * `POST /items/{id}/update {priority}` and `POST /items/{id}/schedule
 * {due_date}`. A row the reader cannot edit is offered no quadrant, so it
 * cannot be dragged (viewers see some on Mine).
 *
 * ⚠️ THE CARD DRAWN IS THE BOARD'S, with no fields and no card-details switch:
 * `data-mine-board-scope` is absent, so the details rules (which key off it)
 * hide nothing here.
 */

import React, { useEffect, useRef, useState } from 'react';

import { MineMatrixView, type MineMatrixQuadrant } from '@piju/ui/components/app/mine/MineMatrixView';
import type { MineCardApproval, MineCardDue, MineCardTask, MineCardVocabulary } from '@piju/ui/components/app/mine/MineCard';
import type { TaskKind } from '@piju/ui/components/app/index';
import { QUADRANTS, moveTo, quadrantOf, type Quadrant } from '@piju/core/view/matrix';

import { loadComplete } from '../../complete';
import { loadDueLabel } from '../schedule/load';
import { admitUnreachable, commandQueue } from '../../offline/commandQueue/admit';
import { dueLabel, toggleComplete, whenOutboxSettles, type DueLabel } from '../../seams';
import { t, tChoice } from '../../t';
import { post, type WriteResult } from '../../write';
import { armCardDrag, type MineCardSend } from './cardDrag';
import { mineEmptyState } from './mineEmpty';
import { useMineLive } from './useMineLive';
import { useMineRowMenu } from './useMineRowMenu';
import { router } from '@inertiajs/react';
import type { MineMatrixProps, MineTaskRow } from './props';

export interface MatrixHostProps {
  page: MineMatrixProps & {
    /** Mine's schedule chrome: `today` is this reader's `Y-m-d`. */
    schedule: { today: string };
    /** `MineScreen::truncatedNote()` — `null` when nothing was left off. */
    truncatedNote?: string | null;
  };
  icon: (glyph: string) => React.ReactNode;
}

/** What a drop has changed on a row, until the server's redraw says the same. */
interface Override {
  priority?: string;
  dueDate?: string;
}

function dictGet<T>(dict: Record<string, T> | readonly unknown[], key: number | string): T | undefined {
  return Array.isArray(dict) ? undefined : (dict as Record<string, T>)[String(key)];
}

const QUADRANT_TITLE: Record<Quadrant, string> = {
  do: 'matrix_do',
  plan: 'matrix_plan',
  delegate: 'matrix_delegate',
  drop: 'matrix_drop',
};

export function MatrixHost(props: MatrixHostProps): React.ReactElement {
  const { page, icon } = props;
  const today = page.schedule.today;
  const rowMenu = useMineRowMenu();

  const [overrides, setOverrides] = useState<ReadonlyMap<number, Override>>(() => new Map());
  const [doneIds, setDoneIds] = useState<ReadonlySet<number>>(() => new Set());
  const [dueWords, setDueWords] = useState<DueLabel | undefined>(() => dueLabel());

  useEffect(() => {
    let cancelled = false;

    void loadDueLabel().then(() => {
      if (!cancelled) setDueWords(dueLabel());
    });

    return () => {
      cancelled = true;
    };
  }, []);

  function redraw(): void {
    const only = page.fetchMoreOnly;

    router.visit(window.location.href, {
      ...(only.length > 0 ? { only } : {}),
      showProgress: false,
      preserveUrl: true,
      preserveScroll: true,
      preserveState: true,
    });
  }

  // A response the reader did not ask for is the truth: drop every guess.
  const [lastRows, setLastRows] = useState<object>(page.tasks);

  if (lastRows !== page.tasks) {
    setLastRows(page.tasks);
    setOverrides(new Map());
    setDoneIds(new Set());
  }

  useMineLive({ reask: () => redraw() });
  useEffect(() => whenOutboxSettles(() => redraw()), []);

  useEffect(() => {
    function onCompleted(event: Event): void {
      const detail = (event as CustomEvent<{ queued?: boolean; id?: string }>).detail;
      const id = Number(detail?.id);

      if (!Number.isFinite(id) || detail?.queued === true) return;

      event.preventDefault();
      setDoneIds((was) => new Set(was).add(id));
      redraw();
    }

    document.addEventListener('tasks:task-completed', onCompleted);

    return () => document.removeEventListener('tasks:task-completed', onCompleted);
  });

  const rows: MineTaskRow[] = [...page.tasks, ...page.assignedGroup.tasks];
  const rowsById = new Map(rows.map((row) => [row.id, row]));
  const drawn = rows.filter((row) => row.done !== true).slice(0, page.ceiling);
  const factsOf = (row: MineTaskRow) => ({
    priority: overrides.get(row.id)?.priority ?? row.priority ?? 'medium',
    dueDate: overrides.get(row.id)?.dueDate ?? row.dueDate ?? null,
  });

  const cardFor = (row: MineTaskRow): MineCardTask => {
    const { priority, dueDate } = factsOf(row);
    const kind = (row.kind ?? 'task') as TaskKind;
    const person = row.assignedTo === undefined ? undefined : dictGet(page.people, row.assignedTo);
    const approval: MineCardApproval | null =
      kind === 'approval' && row.approvalStatus !== undefined ? { status: row.approvalStatus, label: t(`approval_${row.approvalStatus}`) } : null;
    const blocked = dictGet(page.blocked, row.id) ?? 0;
    const boardCount = row.boardCount ?? 1;
    const said = dueDate === null || dueWords === undefined ? '' : dueWords.label(dueDate, (key) => t(key), new Date(`${today}T00:00:00`));
    const due: MineCardDue | null = dueDate === null
      ? null
      : { text: said !== '' ? said : dueDate, title: dueDate === row.dueDate ? row.dueDateDisplay ?? dueDate : dueDate, overdue: dueDate === row.dueDate ? row.overdue === true : dueDate < today };

    return {
      id: row.id,
      title: row.title,
      kind,
      kindLabel: kind === 'milestone' ? t('type_milestone') : kind === 'approval' ? t('type_approval') : null,
      done: doneIds.has(row.id),
      canEdit: row.canEdit === true,
      priority: priority as MineCardTask['priority'],
      rank: row.rank ?? '',
      dueValue: dueDate ?? '',
      due,
      assignee: person === undefined ? null : { name: person.name, avatar: { initials: person.initials, avatar: person.avatarUrl ?? null } },
      labels: (row.labelIds ?? []).map((id) => page.labels.find((label) => label.id === id)).filter((label): label is (typeof page.labels)[number] => label !== undefined).map((label) => ({ id: label.id, name: label.name, color: label.color })),
      fields: [],
      fieldsOwned: false,
      approval,
      repeats: page.repeats.includes(row.id),
      blockedCount: blocked,
      blockedTooltip: tChoice('blocked_flag', blocked),
      subtasksCount: row.subtasksCount ?? 0,
      completedSubtasksCount: row.completedSubtasksCount ?? 0,
      boardCount,
      sharedTooltip: boardCount > 1 ? tChoice('on_boards', boardCount) : null,
      context: row.context ?? null,
      sourceLink: row.sourceLink ?? null,
    };
  };

  const byQuadrant = new Map<Quadrant, MineCardTask[]>(QUADRANTS.map((key) => [key, []]));

  for (const row of drawn) byQuadrant.get(quadrantOf(factsOf(row), today))!.push(cardFor(row));

  const quadrants: MineMatrixQuadrant[] = QUADRANTS.map((key) => ({
    key,
    title: t(QUADRANT_TITLE[key]),
    count: byQuadrant.get(key)!.length,
    tasks: byQuadrant.get(key)!,
  }));

  const total = page.total ?? rows.length;
  const footer = total > drawn.length ? t('matrix_showing', { shown: drawn.length, total }) : null;

  /** The writes a drop means, in order; the first refusal stops the rest. */
  async function send(drop: MineCardSend): Promise<WriteResult> {
    const row = rowsById.get(drop.taskId);
    const target = drop.laneKey as Quadrant;

    if (row === undefined || !QUADRANTS.includes(target)) return { kind: 'refused', error: null, body: {} };

    const move = moveTo(factsOf(row), target, today);
    const queue = commandQueue();
    const header = { 'X-Offline-Queue': '1' };
    let result: WriteResult = { kind: 'ok', body: { completed: false } };
    let wrote = false;

    if (move.priority === undefined && move.dueDate === undefined) return result;

    setOverrides((was) => new Map(was).set(row.id, { ...was.get(row.id), priority: move.priority ?? was.get(row.id)?.priority, dueDate: move.dueDate ?? was.get(row.id)?.dueDate }));

    if (move.priority !== undefined) {
      const body = { priority: move.priority };

      result = await admitUnreachable(await post(`/items/${row.id}/update`, body, header), { type: 'task.update', args: { task_id: row.id, ...body } }, queue);
      wrote = result.kind !== 'refused';
    }

    if (move.dueDate !== undefined && result.kind !== 'refused') {
      const body = { due_date: move.dueDate };

      result = await admitUnreachable(await post(`/items/${row.id}/schedule`, body, header), { type: 'task.schedule', args: { task_id: row.id, ...body } }, queue);
    }

    // A refusal throws in the engine, which toasts it; the guess goes with it.
    // After a first write that landed, the page re-reads: the card's real quadrant is the half-moved one.
    if (result.kind === 'refused' && wrote) redraw();
    else if (result.kind === 'refused') setOverrides((was) => { const next = new Map(was); next.delete(row.id); return next; });
    else if (result.kind === 'ok') redraw();

    return result;
  }

  const sendRef = useRef(send);
  sendRef.current = send;
  const [node, setNode] = useState<HTMLElement | null>(null);

  useEffect(() => setNode(document.getElementById('tasks-matrix')), [drawn.length === 0]);

  useEffect(() => {
    if (node === null) return;

    void armCardDrag(node, {
      onCardMoved: () => undefined,
      send: (drop) => sendRef.current(drop),
      accepts: (taskId) => rowsById.get(taskId)?.canEdit === true,
    });
  });

  const vocabulary: MineCardVocabulary = {
    markComplete: t('mark_complete'),
    markIncomplete: t('mark_incomplete'),
    rowMenu: t('row_menu'),
    priorityUrgent: t('priority_urgent'),
    repeats: t('repeat'),
    subtasks: t('subtasks'),
    sourceOpen: t('source_open'),
    openSubtasks: (count) => tChoice('open_subtasks_tick', count),
  };

  function onToggleDone(taskId: number): void {
    const checkbox = document.querySelector(`[data-complete="${taskId}"]`);

    if (checkbox === null) return;

    void loadComplete().then(() => toggleComplete(checkbox, checkbox.getAttribute('aria-checked') !== 'true'));
  }

  if (drawn.length === 0) return <div data-testid="mine-matrix">{mineEmptyState(page, icon)}</div>;

  return (
    <div data-testid="mine-matrix">
      {page.truncatedNote != null && <p className="tasks-sort-notice">{page.truncatedNote}</p>}
      <MineMatrixView
        quadrants={quadrants}
        cardVocabulary={vocabulary}
        footer={footer}
        icon={icon}
        onOpenTask={rowMenu.onOpenTask}
        onRowMenu={(id) => rowMenu.onRowMenu(id)}
        onToggleDone={onToggleDone}
        testID="mine-matrix-view"
      />
    </div>
  );
}
