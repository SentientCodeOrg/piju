/**
 * One grouped task list, My tasks' and a space's (round 3, R4): headers with
 * their count — every one collapsible (the web folds every group), a section's
 * with its done tick and its WIP `n / limit` — the rows, each drawn card's sub-tasks indented under it, and a
 * promoted sub-task's `subtask_of`. Merging the two screens was rejected; this
 * is the part they share.
 *
 * ⚠️ A FRAGMENT PER GROUP, NOT A VIEW: every heading and row is the list's own
 * child, so each one's measured `y` is the list's and a drag can open a gap
 * across a section heading.
 */

import React from 'react';
import { Animated, Pressable, View } from 'react-native';

import { SectionHeading } from './parts';
import { DropArea, type useDragReorder } from './dragReorder';
import { Glyph, ICON } from './icons';
import { colour, space, themed } from './theme';
import { HoldMenu } from './MoreMenu';
import type { MenuGroup } from './sheets/ContextMenu';
import { DragMenuRow } from '../../modules/drag-menu';
import { mineLabels } from '@piju/ui/mine-labels';
import { groupHeading } from '@piju/ui/mine-group-heading';
import type { Group, MineGroupBy, MyTasks } from '@piju/core/view/mine';
import type { Card } from '@piju/core/view/cards';

export { groupHeading };

/** `${tenantId}:${id}` — two workspaces are two id spaces. */
export const keyOf = (tenantId: number, id: number): string => `${tenantId}:${id}`;

/** The section a `section:tenant:id` group is, off the view's own list. */
export const sectionOf = (view: Pick<MyTasks, 'sections'>, key: string) =>
  (view.sections ?? []).find((one) => key === `section:${one.tenantId}:${one.id}`);

export function GroupedList({ view, groupBy, locale, drag, pool, collapsed, onToggle, testIDPrefix, row, trailing, onHold, holdActions, holdGroups, empty, hideEmpty, hideKids }: {
  view: Pick<MyTasks, 'groups' | 'sections' | 'fields'> & Partial<Pick<MyTasks, 'children' | 'promotedFrom'>>;
  groupBy: MineGroupBy;
  locale: string;
  drag: ReturnType<typeof useDragReorder>;
  pool: ReadonlyMap<string, Card>;
  /** Whether a group is folded — every grouping folds; the screen keys its own buckets. */
  collapsed: (key: string) => boolean;
  onToggle: (key: string) => void;
  testIDPrefix: string;
  /** One drawn row — the screen's `TaskRow`, held or not. A `child` sits under its parent and never drags. */
  row: (card: Card, at: { group: Group; trailing: string | null; child: boolean }) => React.ReactElement;
  /** The screen's own meta after the promoted chip ("also on", `1 of 2`). */
  trailing?: (card: Card) => string | null;
  /** A section header's long press, and the same acts as accessibility actions. */
  onHold?: (group: Group) => void;
  holdActions?: (group: Group) => { name: string; label: string; run: () => void }[];
  /** iOS: the heading's long-press as the system's own menu (`HoldMenu`), in place of `onHold`'s sheet. */
  holdGroups?: (group: Group) => MenuGroup[];
  /** Drawn first, inside the drop area — the empty line. */
  empty?: React.ReactNode;
  /** R5: a section grouping without its empty sections. */
  hideEmpty?: boolean;
  /** R5: a section whose sub-tasks are folded away. */
  hideKids?: (key: string) => boolean;
}): React.ReactElement {
  const words = mineLabels(locale);
  const trail = (card: Card): string | null => {
    const parent = view.promotedFrom?.[keyOf(card.tenantId, card.id)];

    return [parent ? words.subtaskOf(parent.title) : null, trailing?.(card) ?? null].filter(Boolean).join(' · ') || null;
  };

  return (
    <DropArea zone={drag.zone}>
      {empty}
      {view.groups.filter((group) => !(hideEmpty && groupBy === 'section' && group.cards.length === 0)).map((group) => {
        // D9: collapse is per device; the web folds every group, not only a section.
        const isCollapsed = collapsed(group.key);
        const rows = drag.arrange(group.key, group.cards, pool);
        const label = groupHeading(group, groupBy, locale, view.fields);
        const section = sectionOf(view, group.key);
        const acts = holdActions?.(group) ?? [];
        const native = DragMenuRow !== null && holdGroups ? holdGroups(group) : [];
        const held = native.some((one) => one.items.length > 0);
        const count = isCollapsed ? group.cards.length : rows.length;

        return (
          <React.Fragment key={group.key}>
            <Animated.View {...drag.head(group.key)}>
              <HoldMenu groups={held ? native : []}>
              <Pressable
                onPress={() => onToggle(group.key)}
                onLongPress={onHold && !held ? () => onHold(group) : undefined}
                delayLongPress={600}
                style={styles.head}
                accessibilityRole="button"
                accessibilityState={{ expanded: !isCollapsed }}
                accessibilityActions={acts.map(({ name, label: actLabel }) => ({ name, label: actLabel }))}
                onAccessibilityAction={(event) => acts.find((one) => one.name === event.nativeEvent.actionName)?.run()}
                testID={`${testIDPrefix}-section-collapse-${group.key}`}
              >
                {/* `MineSectionHead`'s order: the chevron (right folded, down open), the done tick, the name. */}
                <Glyph name={isCollapsed ? 'forward' : 'expand'} size={ICON.inline} color={colour.faint} />
                {section?.isDone ? (
                  <View accessibilityLabel={words.doneSection} testID={`${testIDPrefix}-section-done-${group.key}`}>
                    <Glyph name="tick" size={ICON.tiny} color={colour.forestInk} weight="bold" />
                  </View>
                ) : null}
                <View style={styles.headLabel}>
                  <SectionHeading label={label} count={count} limit={section?.wipLimit}
                    over={section?.wipLimit != null && count > section.wipLimit} style={styles.flush} />
                </View>
              </Pressable>
              </HoldMenu>
            </Animated.View>
            {isCollapsed ? null : rows.map((card) => {
              const id = keyOf(card.tenantId, card.id);

              return (
                <React.Fragment key={id}>
                  <Animated.View {...drag.row(id)}>{row(card, { group, trailing: trail(card), child: false })}</Animated.View>
                  {/* ponytail: children are not drag items — a lifted parent leaves them in place; give them lanes if sibling reorder is asked for. */}
                  {(hideKids?.(group.key) ? [] : view.children?.[id] ?? []).map((kid) => (
                    <View key={keyOf(kid.tenantId, kid.id)} style={styles.child} testID={`${testIDPrefix}-child-${keyOf(kid.tenantId, kid.id)}`}>
                      {row(kid, { group, trailing: trail(kid), child: true })}
                    </View>
                  ))}
                </React.Fragment>
              );
            })}
          </React.Fragment>
        );
      })}
    </DropArea>
  );
}

const styles = themed(() => ({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingLeft: space.lg },
  headLabel: { flex: 1 },
  flush: { paddingLeft: space.xs },
  child: { marginLeft: space.xl },
}));
