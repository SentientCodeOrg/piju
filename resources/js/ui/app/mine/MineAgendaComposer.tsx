/**
 * The agenda's bare-grid hover preview — the dashed "would create here" box
 * `agenda.js:4099-4113` builds imperatively, and the slot marker the
 * quick-create popover (`QuickCreatePopover.tsx`) keeps drawn while it is open.
 * The inline minute composer this file once held is gone; the name stayed
 * because the ghost is what the hosts already import.
 *
 * Full width of whatever it is placed in — the host portals it into the
 * pressed day's canvas (`AgendaHost.tsx`'s own top docblock says why).
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '../../tokens';
import { blockTop, offerFace } from './agendaCalc';

export interface MineAgendaComposerGhostProps {
  start: number;
  minutes: number;
  windowStart: number;
  hourHeightPx: number;
  /** Plan §11: the grid's row tops when a mid-day stretch is folded — `agendaCalc.agendaRowTops()`. */
  rows?: readonly number[];
  /** A Tier A component knows what an icon is on no platform. */
  icon: (glyph: string) => React.ReactNode;
  /**
   * `24h` or `12h` (plan D9/D10) — the ghost's own clock face. Defaults to
   * `24h`, which reproduces every existing caller's output unchanged.
   */
  timeFormat?: '24h' | '12h';
  testID?: string;
}

const GLYPH = { add: 'fas fa-plus' };

/**
 * The bare-grid hover preview — `agenda.js:4099-4113`'s own two-child ghost
 * (an icon and an unclassed clock span), never `planner.js`'s DIFFERENT,
 * `$planner`-only ghost shape (markup explorer §7: two ghosts exist in this
 * codebase and only this one applies to `/mine`). Mouse-only and suppressed
 * mid-drag/mid-composer are the CALLER's own gates
 * (`useMineAgendaCompose.ts`'s own `showGhost()`) — this file draws
 * unconditionally whatever it is handed, matching every other purely
 * presentational file in this directory.
 */
export function MineAgendaComposerGhost(props: MineAgendaComposerGhostProps): React.ReactElement {
  const tokens = useTokens();
  const top = blockTop(props.start, props.windowStart, props.hourHeightPx, props.rows);
  const face = offerFace(props.start, props.minutes, false, props.timeFormat ?? '24h');

  const styles = StyleSheet.create({
    ghost: {
      position: 'absolute',
      left: 0,
      right: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4.8,
      paddingVertical: 3.2,
      paddingHorizontal: 6.4,
      borderRadius: 6,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: tokens.line,
    },
    icon: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.4,
      lineHeight: 15.6,
      color: tokens.faint,
    },
    clock: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      fontWeight: '600',
      color: tokens.faint,
    },
  });

  return (
    <View aria-hidden style={[styles.ghost, { top }]} dataSet={{ mineAgendaGhost: '' }} testID={props.testID}>
      <Text style={styles.icon}>{props.icon(GLYPH.add)}</Text>
      <Text style={styles.clock}>{face}</Text>
    </View>
  );
}
