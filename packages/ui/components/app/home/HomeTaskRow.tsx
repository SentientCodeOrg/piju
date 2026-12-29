/**
 * One task, as "Needs you now", "Due soon", the approvals card and the
 * blocked card all draw it — the Tier A twin of `home-task-row.blade.php`.
 * One partial for three Blade cards; one component for four React ones (this
 * batch's `WorkList` uses it directly, batch 8d's `approvals.tsx`/
 * `blocked.tsx` import it — §6 of the props contract).
 *
 * ⚠️ THE TICK IS A `Pressable`, NOT A CHECKBOX — `TrashRow.tsx`'s own rule,
 * restated here because `web/completeToggle.ts`'s document-level `change`
 * listener needs a REAL `<input type="checkbox">` to fire on, and
 * `TierAStaysPortableTest::test_no_tier_a_file_renders_an_html_element`
 * refuses one outright (`@piju/ui` draws no such primitive at all — its
 * `Switch` is the nearest thing and its own wrapper forwards no `dataSet`,
 * checked in `packages/ui/primitives.tsx`). **Reported, not silently routed
 * around**: this row cannot be ticked through the vanilla shared surface.
 * `onComplete(id)` is required and the CONTAINER must post the completion
 * itself (`POST /items/{id}/complete`, through `web/write.ts`) — see this
 * batch's own report.
 *
 * ⚠️ AND THE LAST SENTENCE OF THAT PARAGRAPH HAS NOT BEEN TRUE SINCE 2026-09-07
 * — LEFT STANDING RATHER THAN REPOINTED, because it records what was decided
 * and the correction is a second fact. The container does NOT post: the module
 * gained a door instead, `window.TasksComplete.toggle(node, done)`, and
 * `screens/App/Home.tsx`'s `onComplete` finds this row by the very
 * `data-complete` written below and hands the NODE to it, so the shared write
 * — the blocked-task question, the outbox, the parent count, the refusal —
 * runs once and in one place. What is still true is the half above it: no
 * `change` fires from a `Pressable`, which is exactly why the door exists.
 *
 * ⚠️ ATTRIBUTES, PER §10.2 OF THE CONTRACT: `data-task-row` (bare — the
 * opt-in a Tier A row has no class to pair, `TaskRow.tsx`'s own precedent),
 * `data-task-id`, `data-task-type`, `data-can-edit`, `data-priority`,
 * `data-urgency`, `data-repeats`, `data-row-menu` on the ⋯, `data-complete`
 * on the tick (a marker only — see the note above), `data-fact="priority"`
 * on the chip, `data-late-badge` on the badge. `data-open-task` on the title
 * button and the parent chevron is ALREADY attribute-anchored in the vanilla
 * layer (`home-task-row.blade.php:87-89,109-110` — no class pairs with it),
 * so it travels unchanged and needs no class-wall fix.
 *
 * ⚠️ THE DUE CELL IS NOT DRAWN HERE FOR `due.kind === 'edit'`. The control
 * itself, `ui/app/schedule/DateCell.tsx`, is a sibling batch's file (the
 * props contract, rev2 §3.7.1) this batch does not import — the batch table
 * runs the schedule stack in parallel with this one, never listing it as a
 * dependency of `HomeView`'s files, which is the deliberate decoupling.
 * `renderDue`, supplied by the caller (ultimately the Tier B container,
 * threaded down exactly as `icon` is), draws it instead; `'chip'` and
 * `'none'` this row draws itself, with the barrel's existing `DateChip`.
 * Only `needsYou`/`dueSoon` rows are ever `'edit'` — `HomeScreen::taskRows()`
 * passes `reschedule: false` for approvals and blocked, so batch 8d's two
 * cards never need to supply `renderDue` at all.
 *
 * ⚠️ TIER A.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { priorityTick, SUBTASK_TICK_GLYPH } from '../task/priorityTick';
import { DateChip } from '@piju/ui/components/app/DateChip';

export type HomeRowDue =
  | { kind: 'edit'; value: string | null; said: string; overdue: boolean; shown?: string }
  | { kind: 'chip'; text: string; title: string; overdue: boolean }
  | { kind: 'none' };

export interface HomeTaskRowShape {
  id: number;
  /** The React key where ids can repeat — the desktop's `tenant:id`, since two workspaces are two id spaces. Absent: the id. */
  rowKey?: string;
  title: string;
  /** `Task::kind()` — `data-task-type`. */
  kind: string;
  canEdit: boolean;
  /** `canEdit && kind !== 'approval'` — whether the tick is drawn at all. */
  canTick: boolean;
  /** Draws the stamp glyph in the tick's gutter instead. */
  approval: boolean;
  priority: string;
  priorityChip: { text: string; tone: 'urgent' | 'high' | '' } | null;
  urgency: string;
  repeats: boolean;
  late: boolean;
  lateText: string | null;
  where: string | null;
  /** The task's own length in minutes — `data-minutes`, read by the drag-to-book gesture. */
  minutes?: number | null;
  /** The due time, `H:i` — `data-time`, read by the row menu's date undo (clearing a date clears the time). */
  time?: string | null;
  parent: { id: number; title: string; label: string } | null;
  waitingFor: { count: number; text: string } | null;
  due: HomeRowDue;
  /** Open, non-trashed direct children. Draws `SUBTASK_TICK_GLYPH` inside the tick when > 0. */
  openSubtasks?: number;
  /** `trans_choice('app.js.open_subtasks_tick', openSubtasks)`, server-translated. Appended to the tick's accessibility label. */
  openSubtasksLabel?: string | null;
}

export interface HomeTaskRowProps {
  task: HomeTaskRowShape;
  /** `null` draws no ⋯ at all. */
  menuLabel: string | null;
  markCompleteLabel: string;
  icon: (glyph: string) => React.ReactNode;
  onOpen: (id: number) => void;
  /** The parent chevron's own press — a different task from the row's own. */
  onOpenParent: (id: number) => void;
  onRowMenu: (id: number) => void;
  /** Required — see this file's own docblock on why the tick cannot be a real checkbox. */
  onComplete: (id: number) => void;
  /** `due.kind === 'edit'` only. Absent (or omitted) rows never call it. */
  renderDue?: (task: HomeTaskRowShape) => React.ReactNode;
  testID?: string;
}

export function HomeTaskRow(props: HomeTaskRowProps): React.ReactElement {
  // ⚠️ THE WORDS BRIGHTEN WITH THE GROUND (`color: inherit` on Blade's own
  // hover). The style function dresses the Pressable; its label is a child.
  const [parentOn, setParentOn] = useState(false);
  const tokens = useTokens();
  const { task } = props;
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}-${task.id}`);

  const styles = StyleSheet.create({
    // `.tasks-home-row` (app.css:19753).
    row: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 9.6,
      paddingVertical: 8,
      paddingHorizontal: 7.2,
      borderRadius: 10,
    },
    tick: {
      width: 18,
      height: 18,
      marginTop: 2,
      // Match the rounded completion box in `.tasks-check`.
      borderRadius: 6,
      borderWidth: 1.5,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      alignItems: 'center',
      justifyContent: 'center',
    },
    gutter: {
      width: 18,
      alignItems: 'center',
      justifyContent: 'center',
    },
    gutterGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 12.8,
      color: tokens.faint,
    },
    tickGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10,
      lineHeight: 12,
      color: priorityTick(tokens, task.priority)?.borderColor ?? tokens.muted,
    },
    // The title column and the date share one wrapping row: narrow, the date drops under the meta line by itself.
    main: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'flex-start',
      columnGap: 9.6,
    },
    body: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 220,
      minWidth: 0,
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 14.08,
      lineHeight: 19.008,
      fontWeight: 600,
      color: tokens.ink,
      textAlign: 'left',
    },
    meta: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 5.6,
      marginTop: 2.4,
    },
    metaText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 16.8,
      color: tokens.muted,
    },
    /*
      ⚠️ THE PARENT IS DRAWN ON THE META LINE, AFTER THE SPACE NAME:
      "Demo space › Open this one". The name truncates (ellipsis) and the
      separator never does; the hover ground is what says it is pressable
      while the row behind it opens something else.
    */
    parentLine: {
      flexDirection: 'row',
      alignItems: 'center',
      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%',
    },
    // The space name keeps its width up to 45% of the line, so on a phone it
    // is the parent that gives way first.
    parentWhere: {
      flexShrink: 0,
      maxWidth: '45%',
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 16.8,
      color: tokens.muted,
    },
    parentSep: {
      flexShrink: 0,
      marginLeft: 4,
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 16.8,
      color: tokens.faint,
    },
    parent: {
      flexShrink: 1,
      minWidth: 0,
      paddingVertical: 1.6,
      paddingHorizontal: 4,
      borderRadius: 4,
    },
    parentOn: {
      backgroundColor: tokens['accent-tint'],
    },
    parentTextOn: {
      color: tokens.ink,
    },
    parentText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 16.8,
      color: tokens.muted,
    },
    waiting: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3.2,
      paddingVertical: 0.8,
      paddingHorizontal: 6.72,
      borderRadius: 999,
      backgroundColor: tokens['surface-2'],
    },
    waitingGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.6,
      lineHeight: 9.6,
      color: tokens.muted,
    },
    waitingText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 15.232,
      fontWeight: 700,
      color: tokens.muted,
    },
    priorityChip: {
      paddingVertical: 0.8,
      paddingHorizontal: 6.72,
      borderRadius: 999,
      backgroundColor: tokens['surface-2'],
    },
    priorityChipUrgent: {
      backgroundColor: tokens['brick-tint'],
    },
    priorityChipHigh: {
      backgroundColor: tokens['gold-tint'],
    },
    priorityChipText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.04,
      lineHeight: 17.664,
      fontWeight: 700,
      color: tokens.muted,
    },
    priorityChipTextUrgent: {
      color: tokens.brick,
    },
    priorityChipTextHigh: {
      color: tokens.gold,
    },
    when: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      paddingTop: 1.6,
    },
    late: {
      paddingVertical: 1.6,
      paddingHorizontal: 6.4,
      borderRadius: 999,
      backgroundColor: tokens['brick-tint'],
    },
    lateText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.36,
      lineHeight: 15.904,
      fontWeight: 700,
      color: tokens.brick,
    },
    menu: {
      width: 24,
      height: 24,
      alignSelf: 'center',
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 7,
    },
    menuGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      color: tokens.faint,
    },
  });

  const priorityTone = task.priorityChip?.tone;
  // The date is already drawn red when it is overdue; "20 days late" then rides in its tooltip, not a second pill.
  const dateSaysLate = task.due.kind !== 'none' && task.due.overdue && (task.due.kind === 'chip' || props.renderDue !== undefined);

  return (
    <View
      style={styles.row}
      dataSet={{
        taskRow: '',
        taskId: String(task.id),
        taskType: task.kind,
        canEdit: task.canEdit ? '1' : '0',
        priority: task.priority,
        urgency: task.urgency,
        repeats: task.repeats ? '1' : '0',
        // The date the row shows, for the menu's undo; only an editable cell states one.
        ...(task.due.kind === 'edit' ? { due: task.due.value ?? '' } : {}),
        ...(task.due.kind === 'edit' && task.time ? { time: task.time } : {}),
        ...(task.minutes != null ? { minutes: String(task.minutes) } : {}),
      }}
      testID={part('row')}
    >
      {task.canTick ? (
        <Pressable
          style={[styles.tick, priorityTick(tokens, task.priority)]}
          role="checkbox"
          accessibilityLabel={task.openSubtasksLabel ? `${props.markCompleteLabel}, ${task.openSubtasksLabel}` : props.markCompleteLabel}
          title={props.markCompleteLabel}
          accessibilityState={{ checked: false }}
          dataSet={{ complete: String(task.id) }}
          onPress={() => props.onComplete(task.id)}
          testID={part('complete')}
        >
          {(task.openSubtasks ?? 0) > 0 && <Text style={styles.tickGlyph}>{props.icon(SUBTASK_TICK_GLYPH)}</Text>}
        </Pressable>
      ) : (
        <View style={styles.gutter} aria-hidden>
          {task.approval && <Text style={styles.gutterGlyph}>{props.icon('fas fa-stamp')}</Text>}
        </View>
      )}

      <View style={styles.main}>
      <View style={styles.body}>
        <Pressable onPress={() => props.onOpen(task.id)} dataSet={{ openTask: String(task.id) }} testID={part('title')}>
          <Text style={styles.title} numberOfLines={2}>
            {task.title}
          </Text>
        </Pressable>

        <View style={styles.meta}>
          {task.parent === null && task.where !== null && task.where !== '' && <Text style={styles.metaText}>{task.where}</Text>}

          {task.parent !== null && (
            <View style={styles.parentLine}>
              {task.where !== null && task.where !== '' && (
                <>
                  <Text style={styles.parentWhere} numberOfLines={1}>{task.where}</Text>
                  <Text style={styles.parentSep} aria-hidden>›</Text>
                </>
              )}
              <Pressable
                style={({ hovered, focused }) => (hovered || focused ? [styles.parent, styles.parentOn] : styles.parent)}
                onHoverIn={() => setParentOn(true)}
                onHoverOut={() => setParentOn(false)}
                onPress={() => props.onOpenParent(task.parent!.id)}
                accessibilityLabel={task.parent.label}
                title={task.parent.label}
                dataSet={{ openTask: String(task.parent.id) }}
              >
                <Text style={parentOn ? [styles.parentText, styles.parentTextOn] : styles.parentText} numberOfLines={1}>
                  {task.parent.title}
                </Text>
              </Pressable>
            </View>
          )}

          {task.openSubtasksLabel ? <Text style={styles.metaText} aria-hidden>{task.openSubtasksLabel}</Text> : null}

          {task.waitingFor !== null && (
            <View style={styles.waiting}>
              <Text style={styles.waitingGlyph} aria-hidden>
                {props.icon('fas fa-lock')}
              </Text>
              <Text style={styles.waitingText}>{task.waitingFor.text}</Text>
            </View>
          )}

          {task.priorityChip !== null && (
            <View
              style={[styles.priorityChip, priorityTone === 'urgent' && styles.priorityChipUrgent, priorityTone === 'high' && styles.priorityChipHigh]}
              dataSet={{ fact: 'priority' }}
            >
              <Text
                style={[
                  styles.priorityChipText,
                  priorityTone === 'urgent' && styles.priorityChipTextUrgent,
                  priorityTone === 'high' && styles.priorityChipTextHigh,
                ]}
              >
                {task.priorityChip.text}
              </Text>
            </View>
          )}
        </View>
      </View>

      <View style={styles.when}>
        {task.lateText !== null && !dateSaysLate && (
          <View style={styles.late} dataSet={{ lateBadge: '' }}>
            <Text style={styles.lateText}>{task.lateText}</Text>
          </View>
        )}

        {task.due.kind === 'edit' && props.renderDue !== undefined && props.renderDue(task)}

        {task.due.kind === 'chip' && <DateChip
            chip={{
              text: task.due.text,
              title: dateSaysLate && task.lateText ? `${task.due.title}, ${task.lateText}` : task.due.title,
              tone: task.due.overdue ? 'overdue' : 'plain',
              label: dateSaysLate && task.lateText ? `${task.due.text}, ${task.lateText}` : undefined,
            }}
            icon={props.icon}
          />}
      </View>
      </View>

      {props.menuLabel !== null && (
        <Pressable
          style={styles.menu}
          dataSet={{ rowMenu: '' }}
          accessibilityLabel={props.menuLabel}
          title={props.menuLabel}
          aria-haspopup="true"
          onPress={() => props.onRowMenu(task.id)}
          testID={part('menu')}
        >
          <Text style={styles.menuGlyph}>{props.icon('fas fa-ellipsis')}</Text>
        </Pressable>
      )}
    </View>
  );
}
