/**
 * The Eisenhower matrix of My tasks: four boxes, one per quadrant, each a
 * drop zone holding the same `MineCard` the board draws.
 *
 * ⚠️ THE BOARD'S DRAG ATTRIBUTES, ON PURPOSE. `cardDrag.ts` finds a card by
 * `[data-mine-board-column] [data-task-row]` and a zone by
 * `[data-tasks-dropzone]`, and reads the box's `data-lane-key` to say where a
 * card landed — so a quadrant is a board column to the engine and the host
 * decides what a lane key means. The engine matches by ATTRIBUTE: no `Pressable`
 * wraps a card here (a default-role one renders `<button>`, which refuses every
 * drag), and every card is a direct child of its zone (a `key`-only wrapper made
 * `insertBefore` throw in the engine's own rAF callback).
 *
 * ⚠️ PROPS AND CALLBACKS ONLY. Every string is finished by the host; the grid
 * knows no quadrant rule — `view/matrix.ts` in core does.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { MineCard, type MineCardTask, type MineCardVocabulary } from './MineCard';

export interface MineMatrixQuadrant {
  /** The lane key the drag engine reports: `do`, `plan`, `delegate` or `drop`. */
  key: string;
  title: string;
  /** How many tasks the quadrant holds, which may exceed the cards drawn. */
  count: number;
  tasks: MineCardTask[];
}

export interface MineMatrixViewProps {
  quadrants: MineMatrixQuadrant[];
  cardVocabulary: MineCardVocabulary;
  /** "Showing 258 of 301", or null when every task is drawn. */
  footer: string | null;
  icon: (glyph: string) => React.ReactNode;
  onOpenTask: (id: number) => void;
  onRowMenu: (id: number) => void;
  onToggleDone: (id: number) => void;
  renderSourceLink?: (url: string) => React.ReactNode;
  testID?: string;
}

export function MineMatrixView(props: MineMatrixViewProps): React.ReactElement {
  const tokens = useTokens();
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  const styles = StyleSheet.create({
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 13.6, paddingTop: 16 },
    // Two across when there is room, one when there is not.
    quadrant: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 320,
      minWidth: 0,
      backgroundColor: tokens['surface-2'],
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 14,
    },
    head: { flexDirection: 'row', alignItems: 'center', gap: 7.2, paddingTop: 12.8, paddingRight: 14.4, paddingBottom: 8.8, paddingLeft: 14.4 },
    name: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.68,
      lineHeight: 17.52,
      fontWeight: 800,
      letterSpacing: 1.05,
      textTransform: 'uppercase',
      color: tokens.muted,
      flexShrink: 1,
      minWidth: 0,
    },
    count: {
      marginLeft: 'auto',
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 15.23,
      fontWeight: 800,
      color: tokens.muted,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 999,
      paddingVertical: 0.8,
      paddingHorizontal: 5.6,
    },
    zone: { gap: 8, paddingHorizontal: 8, paddingBottom: 8, minHeight: 96 },
    footer: { fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 18, color: tokens.muted, paddingTop: 12 },
  });

  return (
    <View testID={props.testID}>
      <View id="tasks-matrix" style={styles.grid} testID={part('grid')}>
        {props.quadrants.map((quadrant) => (
          <View
            key={quadrant.key}
            style={styles.quadrant}
            dataSet={{ mineBoardColumn: '', laneKey: quadrant.key, sectionId: '' }}
            testID={part(`quadrant-${quadrant.key}`)}
          >
            <View style={styles.head}>
              <Text style={styles.name} numberOfLines={1}>{quadrant.title}</Text>
              <Text style={styles.count} testID={part(`count-${quadrant.key}`)}>{String(quadrant.count)}</Text>
            </View>
            <View style={styles.zone} dataSet={{ tasksDropzone: '' }} testID={part(`zone-${quadrant.key}`)}>
              {quadrant.tasks.map((task) => (
                <MineCard
                  key={task.id}
                  task={task}
                  vocabulary={props.cardVocabulary}
                  icon={props.icon}
                  onOpen={props.onOpenTask}
                  onRowMenu={props.onRowMenu}
                  onToggleDone={props.onToggleDone}
                  renderSourceLink={props.renderSourceLink}
                  testID={part(`card-${task.id}`)}
                />
              ))}
            </View>
          </View>
        ))}
      </View>
      {props.footer !== null && <Text style={styles.footer} testID={part('footer')}>{props.footer}</Text>}
    </View>
  );
}
