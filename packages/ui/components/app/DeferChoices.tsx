/**
 * The panel "Not now" opens on the Focus card — `.tasks-focus-defer-drop` in
 * `resources/views/app/focus.blade.php`: a hint line and a short list of
 * dates a reader may push the task to, nothing else.
 *
 * ⚠️ THESE ARE DATES, NOT A SNOOZE — the controller's own words
 * (`scratchpad/focus-props-contract.md`'s `FocusDeferChoice` doc). "Snooze"
 * hides a task for a while and asks nothing of it; each row here is a real
 * `due_date` the container writes through `task.writes.schedule`, and this
 * file only ever hands back the `date` string a row already carries — it
 * never computes one.
 *
 * ⚠️ THREE ROWS, AND NO FOURTH. `choices` comes from the wire exactly as long
 * as the controller sends it (today, tomorrow, next_week); this component
 * draws whatever it is given and does not enforce the count itself — the
 * count is the controller's promise, not a rule this file polices.
 *
 * ⚠️ `!open` RENDERS NOTHING, NOT A HIDDEN NODE. Blade's version is a UIkit
 * `uk-dropdown` that toggles its own `hidden` attribute; there is no such
 * component here, and `@piju/ui` has no CSS `display` to withhold — so the
 * panel is simply absent from the tree until `FocusView`'s own `open` state
 * says otherwise, the same on/off `DayHeading`'s sibling leaves already use.
 *
 * ⚠️ POSITIONED BY THE CALLER'S OWN `position: relative`, NOT HERE. This
 * component only says `position: absolute; top: 44; left: 0` — the box it is
 * offset FROM has to be a `relative` ancestor one level up, which is
 * `FocusView`'s job (the "Not now" button's own wrapping `View`), the same
 * split UIkit's `uk-dropdown` and its trigger keep.
 *
 * ⚠️ THE SHADOW HAS NO BLADE RULE TO MATCH — UIkit's own dropdown shadow lives
 * in UIkit's CSS, which this crossing does not carry — so it borrows the
 * card's own recipe (see `FocusView.tsx`) for a panel floating the same way,
 * rather than inventing a second approximation of `--shadow-sm`.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import type { FocusDeferChoice } from './FocusView';

export interface DeferChoicesProps {
  open: boolean;
  /** `labels.notNowHint`. */
  hint: string;
  choices: FocusDeferChoice[];
  onChoose: (date: string) => void;
  testID?: string;
  placement?: 'above' | 'below';
}

export function DeferChoices(props: DeferChoicesProps): React.ReactElement | null {
  const tokens = useTokens();
  // ⚠️ FOR THE HOVER STYLE FUNCTION CANNOT REACH: a row's own label colour —
  // see `NoteGroup.tsx`'s own `renameHovered`/`deleteHovered` for the same
  // fix. One key, since only one row is hoverable at a time.
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const styles = StyleSheet.create({
    panel: {
      position: 'absolute',
      top: props.placement === 'above' ? undefined : 44,
      bottom: props.placement === 'above' ? 48 : undefined,
      left: 0,
      width: 240,
      padding: 6.4,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 12,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.06,
      shadowRadius: 14,
    },
    hint: {
      fontFamily: tokens['font-sans'],
      marginTop: 3.2,
      marginInline: 8,
      marginBottom: 6.4,
      fontSize: 12,
      color: tokens.muted,
      lineHeight: 18,
    },
    row: {
      borderRadius: 8,
      paddingBlock: 7.2,
      paddingInline: 8.8,
    },
    // `.tasks-focus-defer-row:hover { background: var(--accent-tint); color: var(--accent); }`
    // (`app.css:22464`).
    rowHovered: {
      backgroundColor: tokens['accent-tint'],
    },
    // ⚠️ `lineHeight: 16` — Blade's rows measured 30.4px (35.4 was `normal`'s
    // own inflation); G6, `scratchpad/focus-visual-gaps.md`.
    rowText: {
      fontFamily: tokens['font-sans'],
      fontSize: 14.08,
      color: tokens['ink-soft'],
      lineHeight: 16,
    },
    rowTextHovered: {
      color: tokens.accent,
    },
  });

  if (!props.open) {
    return null;
  }

  return (
    <View style={styles.panel} testID={props.testID ?? 'focus-defer-panel'}>
      <Text style={styles.hint} testID="focus-defer-hint">
        {props.hint}
      </Text>

      {props.choices.map((choice) => (
        <Pressable
          key={choice.key}
          role="button"
          onPress={() => props.onChoose(choice.date)}
          onHoverIn={() => setHoveredKey(choice.key)}
          onHoverOut={() => setHoveredKey((current) => (current === choice.key ? null : current))}
          style={[styles.row, hoveredKey === choice.key && styles.rowHovered]}
          testID={`focus-defer-${choice.key}`}
        >
          <Text style={hoveredKey === choice.key ? [styles.rowText, styles.rowTextHovered] : styles.rowText}>
            {choice.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
