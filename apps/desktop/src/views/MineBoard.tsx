/**
 * My tasks' — or a space's — board: the web's Tier A `MineBoardView`, fed
 * from core's groups the way `Mine.tsx` feeds the list (3b of
 * `dev-docs/2026-09-23-desktop-board-views.md`). The shaping is the web's
 * own (`boardColumns.ts`), the card engine is the web's (`cardDrag.ts`), and
 * its `send` is one queued command: `task.move` on a space, `task.place` on
 * My tasks — whichever `onPlace` says.
 *
 * Cards drag only across section columns in manual order, as on the web: a
 * derived grouping draws no drop zone, and the engine is not armed. A
 * column's rename, its ⋯ menu (move, hide), its drag and "+ Add section"
 * queue `section.*` through `sections` (3c); hiding a lane is this device's
 * own, kept by the host.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MineBoardView } from '@piju/ui/components/app/mine/MineBoardView';
import type { MineCardTask } from '@piju/ui/components/app/mine/MineCard';
import type { MineListGroupShape } from '@piju/ui/components/app/mine/MineListView';
import type { mineLabels } from '@piju/ui/mine-labels';
import type { MyTasks } from '@piju/core/view/mine';
import type { Card } from '@piju/core/view/cards';
import { MineBoardComposer } from '../../../../resources/js/ui/app/mine/MineBoardComposer';
import type { UseMineTaskCreateResult } from '../../../../resources/js/web/app/mine/useMineTaskCreate';
import { armCardDrag, type MineCardSend } from '../../../../resources/js/web/app/mine/cardDrag';
import { armColumnDrag } from '../../../../resources/js/web/app/mine/columnDrag';
import { nudgeSectionLanes } from '../../../../resources/js/web/app/mine/useMineLanes';
import { useMineBoardAddHere, MineBoardAddHereMenu } from '../../../../resources/js/web/app/mine/boardAddHere';
import { placeOpenColumnMenus } from '../../../../resources/js/web/app/mine/boardColumnMenu';
import { t } from '../../../../resources/js/lang/store.js';
import { detailScopeValue, DetailFieldStyles } from '../../../../resources/js/web/app/mine/detailFields';
import type { WriteResult } from '../../../../resources/js/web/write';
import type { MineRowPlan } from '../../../../resources/js/web/app/mine/mineRowOrder';
import {
  applyMineCardDrop, applyMineCardPlan, mineBoardAssigned, mineBoardViewColumns, type MineBoardColumnData,
} from '../../../../resources/js/web/app/mine/boardColumns';
import { laneTakes, sectionOfKey, type MineRowFacts } from './mineList';

type Row = MineListGroupShape['rows'][number];

/** The board's section verbs, each one queued — `Mine.tsx`'s. False: refused, and already said. */
export interface MineBoardSections {
  rename(sectionId: number, name: string): Promise<boolean>;
  reorder(sectionIds: number[]): Promise<boolean>;
  add(name: string): Promise<boolean>;
}

/** The lanes this device has put away — `useMineLanes`'s hide, kept on this device only. */
export interface MineBoardLanes {
  hidden: readonly string[];
  onHide(hideKey: string): void;
}

export function MineBoard({
  data, groups, byKey, facts, words, canEdit, manual, addable, composer, icon, onPlace, onOpenTask, onRowMenu, onToggleDone, sections, lanes, details, detailsOther,
}: {
  data: MyTasks;
  /** `mineListGroups()`'s own — the list's rows restated as cards, headings already localised. */
  groups: MineListGroupShape[];
  byKey: Map<string, Card>;
  facts: MineRowFacts;
  words: ReturnType<typeof mineLabels>;
  /** The board's own right to arrange (`space_roles`), and a way to write at all. */
  canEdit: boolean;
  /** Manual order under section grouping — `board.blade.php`'s `$mayDrag`. */
  manual: boolean;
  /** Whether a column's add controls may create there — `Mine.tsx`'s own rule for the list's add row. */
  addable(key: string): boolean;
  composer: UseMineTaskCreateResult;
  icon(glyph: string): ReactNode;
  /** Queue the one placement a drop means, unsaid — `null` when held, else the refusal's words, which the engine's own toast says. */
  onPlace(rowId: string, sectionId: number | null, afterId: string | null, beforeId: string | null): Promise<string | null>;
  onOpenTask(card: Card): void;
  onRowMenu?(card: Card): void;
  onToggleDone?(card: Card): void;
  /** Absent: the columns draw no tools — a reader who may not arrange this board. */
  sections?: MineBoardSections;
  lanes?: MineBoardLanes;
  details: string[];
  detailsOther: string[];
}) {
  const isSection = data.group === 'section';
  const mayDrag = canEdit && manual && isSection;
  // `board.blade.php`'s `$mayMoveColumns`: never under a filter, whose emptied columns lie about their size.
  const mayMoveColumns = sections !== undefined && canEdit && isSection && data.narrowed === 0;
  const hidden = lanes?.hidden ?? [];
  const S = words.sections;
  /** A bare id back to its card — the board names cards by `data-task-id` alone, as the list does. Built once a render. */
  const byId = new Map([...byKey.values()].map(card => [card.id, card]));
  const cardOf = (id: number): Card | undefined => byId.get(id);
  const vocabulary = words.vocabulary;

  // ── The optimistic overlay a drop draws before the re-read — `BoardHost`'s
  // `cardPlan`/`doneOverrides`, dropped once a re-read lands with nothing in flight.
  const [plan, setPlan] = useState<MineRowPlan | null>(null);
  // Read through a ref: a second drop can land before this render's effects run.
  const planNow = useRef(plan);
  const takePlan = (next: MineRowPlan | null): void => { planNow.current = next; setPlan(next); };
  const [done, setDone] = useState<ReadonlyMap<number, boolean>>(new Map());
  const moving = useRef(0);
  useEffect(() => {
    if (moving.current === 0) { takePlan(null); setDone(new Map()); }
  }, [data]);

  const rows = new Map<number, Row>();
  for (const group of groups) for (const row of group.rows) rows.set(row.id, row);

  // Every group but the assigned arm is a lane; a section grouping's lanes are sections.
  const base: MineBoardColumnData[] = groups.filter(group => group.key !== 'assigned').map((group) => {
    const sectionId = sectionOfKey(group.key);
    const own = sectionId == null ? undefined : data.sections.find(section => section.id === sectionId);
    return {
      hideKey: group.key,
      shape: {
        // Another workspace's "No section" draws no drop zone — nothing of this board's lands there (`addable`'s rule).
        id: sectionId === undefined || (sectionId === null && Number(group.key.split(':')[1]) !== data.personalBoard?.tenantId)
          ? null : sectionId === null ? '' : String(sectionId),
        name: group.section.name,
        hideKey: group.key,
        isDone: sectionId != null && data.sections.some(section => section.id === sectionId && section.isDone),
        color: group.section.color ?? null,
        wipLimit: own?.wipLimit ?? null,
        description: own?.description ?? null,
      },
      cardIds: group.rows.map(row => row.id),
    };
  });
  const columns = applyMineCardPlan(base, plan);

  /** `BoardHost`'s `buildCard()` over the list's row: what the card face says. */
  function cardFor(row: Row): MineCardTask {
    const card = cardOf(row.id);
    const board = data.personalBoard;
    const personal = facts.personal.has(`${row.tenantId}:${row.spaceId}`);
    return {
      id: row.id,
      title: row.title,
      kind: row.kind,
      kindLabel: row.kind === 'milestone' ? vocabulary.milestone : row.kind === 'approval' ? vocabulary.approval : null,
      done: done.get(row.id) ?? row.done,
      canEdit: row.canEdit,
      priority: row.priorityValue || 'medium',
      rank: '',
      dueValue: card?.dueDate ?? '',
      due: row.due === null ? null : { text: row.due.text, title: row.due.title, overdue: row.due.tone === 'overdue' },
      assignee: row.assignee,
      labels: row.labels,
      fields: row.fields.filter(field => field.text !== '').map(field => ({
        ...field, name: data.fields.find(one => `field.${one.id}` === field.key)?.name ?? '',
      })),
      fieldsOwned: board === null || (row.tenantId === board.tenantId && row.spaceId === board.spaceId),
      approval: null,
      repeats: row.repeats,
      blockedCount: row.blockedCount,
      blockedTooltip: row.blockedTooltip,
      subtasksCount: row.subCount?.total ?? 0,
      completedSubtasksCount: row.subCount?.done ?? 0,
      openSubtasks: row.openSubtasks,
      boardCount: row.boardCount ?? 1,
      sharedTooltip: row.sharedTooltip,
      // `Space::contextLabel()`: the reader's own board says "Personal task", any other its name.
      // A space's own cards name no space — its title does; only a task placed there from elsewhere names its home.
      context: data.space && row.tenantId === data.space.tenantId && row.spaceId === data.space.spaceId ? null : personal ? words.personalTask : card?.spaceName ?? null,
    };
  }

  const viewColumns = mineBoardViewColumns(columns, {
    card: id => { const row = rows.get(id); return row && cardFor(row); },
    isHidden: key => hidden.includes(key),
    canHideAnother: columns.filter(column => !hidden.includes(column.hideKey)).length > 1,
    wip: { over: words.wipOver, within: words.wipWithin },
  }).map(column => ({ ...column, canAdd: addable(column.column.hideKey) }));
  const assignedRows = groups.find(group => group.key === 'assigned')?.rows ?? [];
  const assigned = mineBoardAssigned(isSection, words.assigned, assignedRows.map(cardFor));

  /**
   * The one write a drop means. The lane is the column's key, not its section
   * id: past one workspace, two "No section" columns share `''`.
   */
  async function send(drop: MineCardSend): Promise<WriteResult> {
    const refused: WriteResult = { kind: 'refused', error: null, body: {} };
    const dest = columns.find(column => column.hideKey === drop.laneKey);
    const from = columns.find(column => column.cardIds.includes(drop.taskId));
    const card = cardOf(drop.taskId);
    if (dest === undefined || dest.shape.id === null || card === undefined || !laneTakes(drop.laneKey, card)) return refused;
    const was = planNow.current;
    const next = applyMineCardDrop(base, was, { ...drop, sectionId: drop.laneKey });
    const drawn = done.get(card.id) ?? card.done;
    // Let go where it stood — over no column at all, say: nothing moved, nothing to send.
    if (from === dest && next !== null && next[dest.hideKey]?.join() === dest.cardIds.join()) return { kind: 'ok', body: { completed: drawn } };
    takePlan(next);
    moving.current += 1;
    const refusal = await onPlace(String(drop.taskId), dest.shape.id === '' ? null : Number(dest.shape.id), drop.afterId, drop.beforeId);
    moving.current -= 1;
    if (refusal !== null) { if (planNow.current === next) takePlan(was); return { kind: 'refused', error: refusal, body: {} }; }
    // B1b's rule: entering a done section completes, leaving one reopens.
    return { kind: 'ok', body: { completed: dest.shape.isDone || (drawn && from?.shape.isDone !== true) } };
  }

  // Armed on the real `#tasks-board` every render — the engine keeps one
  // registration per node and re-reads these handlers on every drop.
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const board = box.current?.querySelector<HTMLElement>('#tasks-board');
    if (!mayDrag || !board) return;
    void armCardDrag(board, {
      onCardMoved: () => undefined, // the plan is drawn in `send`, which knows the lane
      onCardCompleted: (taskId, completed) => setDone(was => new Map(was).set(taskId, completed)),
      send,
      accepts: (taskId, laneKey) => { const card = cardOf(taskId); return card !== undefined && laneTakes(laneKey, card); },
    });
  });

  // The column engine, over the same board: the new DOM order goes out as one reorder.
  useEffect(() => {
    const board = box.current?.querySelector<HTMLElement>('#tasks-board');
    if (!mayMoveColumns || !board || !sections) return;
    void armColumnDrag(board, {
      send: async (ids) => { if (!await sections.reorder(ids)) throw new Error(words.moveFailed); },
    });
  });

  // The column ⋯ menu's own geometry fix — `boardColumnMenu.ts`'s
  // `placeOpenColumnMenus()`, the web's `BoardHost.tsx` identical wiring.
  // Without it the FIRST column's menu (`right: 0`, so it extends leftward)
  // opens clipped against the pane's left edge — `data-mine-board-scope` is
  // the same scrolling `ScrollView` on both trees, so the same shift keeps
  // the panel inside its visible span here too.
  useEffect(() => {
    window.addEventListener('resize', placeOpenColumnMenus);
    window.addEventListener('scroll', placeOpenColumnMenus, true);
    return () => {
      window.removeEventListener('resize', placeOpenColumnMenus);
      window.removeEventListener('scroll', placeOpenColumnMenus, true);
    };
  }, []);

  /** Move left/right: past the visible neighbour, as `useMineLanes`' `move()` does. */
  function move(hideKey: string, step: -1 | 1): void {
    const lanes = columns.map(column => ({ hideKey: column.hideKey, sectionId: column.shape.id ? Number(column.shape.id) : null }));
    const next = nudgeSectionLanes(lanes.filter(lane => lane.sectionId !== null), hidden, hideKey, step);
    if (next && sections) void sections.reorder(next.map(lane => lane.sectionId!));
  }

  const [sectionDraft, setSectionDraft] = useState<string | null>(null);
  const draft = composer.draft;
  // Right-click a section column's empty area — "+ Add task here", the same
  // gesture and the same shared popup `BoardHost.tsx`'s web board opens.
  const { addHere, close: closeAddHere } = useMineBoardAddHere(canEdit && isSection);
  return <div ref={box} style={{ display: 'flex', minWidth: 0 }}>
    <DetailFieldStyles choices={data.fields.map(field => `field.${field.id}`)} details={details.filter(key => key !== data.group)} />
    {addHere !== null && (
      <MineBoardAddHereMenu at={addHere} label={t('add_task_here')} icon={icon} onAdd={(key) => { composer.openComposer(key); closeAddHere(); }} />
    )}
    <MineBoardView
      // A new node when dragging turns off: the engine, once armed, stays on its node.
      key={mayDrag ? 'drag' : 'still'}
      columns={viewColumns}
      assigned={assigned}
      isSectionGrouping={isSection}
      groupedBy={data.group}
      canEdit={canEdit}
      mayMoveColumns={mayMoveColumns}
      columnTools={sections !== undefined}
      details={detailScopeValue(details).split(' ')}
      detailsOther={detailsOther}
      menuOffersPlace={mayDrag}
      // Only the words a card, a done column and the add controls draw; the rest belong to `columnTools`.
      chrome={{
        addSection: S.addSection, addTask: words.addTask, sectionAddTask: words.sectionAddTask, columnActions: S.columnActions,
        dragHint: vocabulary.dragHint ?? '', sectionName: S.sectionName, doneSection: words.doneSection, moveColumn: S.moveColumn,
        moveLeft: S.moveLeft, moveRight: S.moveRight, hideLane: S.hideLane, hideLaneLast: S.hideLaneLast,
      }}
      descriptionLabel={S.description}
      cardVocabulary={{
        markComplete: vocabulary.markComplete ?? '', markIncomplete: vocabulary.markIncomplete ?? '', rowMenu: vocabulary.rowMenu ?? '',
        priorityUrgent: vocabulary.priorityUrgent ?? '', repeats: vocabulary.repeats ?? '', subtasks: vocabulary.subtasks ?? '',
        sourceOpen: vocabulary.sourceOpen ?? '', openSubtasks: vocabulary.openSubtasks,
      }}
      icon={icon}
      onMenuOpenChange={(_hideKey, open) => { if (open) window.setTimeout(placeOpenColumnMenus, 0); }}
      onAddTask={column => composer.openComposer(column.hideKey)}
      renderComposer={column => (draft?.groupKey === column.hideKey ? <MineBoardComposer value={draft.title} busy={draft.busy}
        focusToken={draft.focusToken} placeholder={words.newTask} onChange={composer.onChangeTitle} onSubmit={composer.submit}
        onClose={composer.closeComposer} onPaste={composer.onPaste} kind="task" testID="mine-board-composer" /> : null)}
      onRenameCommit={(column, name) => { if (column.id && sections) void sections.rename(Number(column.id), name); }}
      onRenameCancel={() => undefined}
      onMoveLeft={column => move(column.hideKey, -1)}
      onMoveRight={column => move(column.hideKey, 1)}
      onHide={key => lanes?.onHide(key)}
      onAddSection={() => setSectionDraft('')}
      sectionComposer={sectionDraft === null ? null : <MineBoardComposer value={sectionDraft} busy={false} placeholder={S.newSection}
        onChange={setSectionDraft} onSubmit={(name) => { void sections?.add(name).then(ok => { if (ok) setSectionDraft(null); }); }}
        onClose={() => setSectionDraft(null)} kind="section" testID="mine-board-section-composer" />}
      onOpenTask={id => { const card = cardOf(id); if (card) onOpenTask(card); }}
      onRowMenu={id => { const card = cardOf(id); if (card) onRowMenu?.(card); }}
      onToggleDone={id => { const card = cardOf(id); if (card) onToggleDone?.(card); }}
      testID="mine-board"
    />
  </div>;
}
