/**
 * What a long press offers: a short list of acts, and one of them destroys.
 *
 * ⚠️ NOT `ChoiceSheet`, THOUGH THEY LOOK ALIKE. That one picks a VALUE out of a
 * set — a priority, a person — where every row is the same kind of thing and
 * choosing is the whole interaction. This one runs an ACT, the rows are
 * unrelated to each other, and one of them cannot be undone. Folding them
 * together would mean a component whose tick mark means "this is selected" on
 * one screen and nothing at all on another.
 *
 * ⚠️ THE DESTRUCTIVE ROW ASKS TWICE, IN PLACE. A phone has no undo and this app
 * has no trash — `task.delete` is queued and gone — so a delete a thumb reached
 * by accident is work nobody can get back. The second tap is the confirmation:
 * the row turns red and says what it is about to do, rather than throwing an
 * alert somebody dismisses without reading.
 *
 * ⚠️ AND THE CONFIRMATION RESETS WHEN THE SHEET CLOSES. A menu reopened later
 * that was still one tap from deleting is exactly the accident this exists to
 * prevent.
 */

import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { Glyph, ICON, type IconName } from '../icons';
import { useReduceMotion } from '../reduceMotion';
import { colour, radius, space, text, themed } from '../theme';
import { strings } from '../strings';
import { useSheetRoute } from './host';

export interface Action {
  key: string;
  label: string;
  icon?: IconName;
  /** A second line, for a value the act would change. */
  detail?: string;
  /**
   * Asks twice and draws in red.
   *
   * ⚠️ ONE PER SHEET, BY CONVENTION RATHER THAN BY TYPE. Two irreversible acts
   * on one menu is a menu somebody has to read carefully, which is the thing a
   * long press exists to avoid.
   */
  destructive?: boolean;
  run: () => void | Promise<void>;
}

export interface ActionSheetProps {
  title: string;
  actions: Action[];
  onClose: () => void;
}

/** The content, with no `Modal` of its own (D20, D23 — see `ChoiceSheetBody`). */
export function ActionSheetBody({ title, actions, onClose, modal = false }: ActionSheetProps & { modal?: boolean }): React.ReactElement {
  const [arming, setArming] = useState<string | null>(null);
  // ⚠️ A NUMBER, NOT '75%': a `fitToContents` formSheet gives a percentage nothing to resolve against.
  const tall = useWindowDimensions().height * 0.75;

  const press = async (action: Action) => {
    if (action.destructive && arming !== action.key) {
      setArming(action.key);

      return;
    }

    // ⚠️ CLOSED FIRST, THEN RUN. Every act here writes a queue row and touches
    // the app, which re-reads every list — including the one this sheet is
    // drawn over. Closing afterwards makes the menu sit there through a redraw
    // it is about to be removed from.
    onClose();
    await action.run();
  };

  return (
    <View style={[styles.sheet, { maxHeight: tall }, modal ? styles.lifted : null]}>
      <Text style={[text.label, styles.title]} numberOfLines={2}>{title}</Text>

      {/* ⚠️ BOXED: see `WhenSheet`'s own scroller. */}
      <View collapsable={false} style={{ flexShrink: 1 }}>
      <ScrollView bounces={false}>
        {actions.map((action) => {
          const armed = arming === action.key;
          const ink = action.destructive ? colour.brickInk : colour.ink;

          return (
            <Pressable
              key={action.key}
              onPress={() => void press(action)}
              style={({ pressed }) => [
                styles.row,
                armed ? { backgroundColor: colour.brickTint } : null,
                pressed ? { backgroundColor: colour.surface2 } : null,
              ]}
            >
              {action.icon ? <Glyph name={action.icon} size={ICON.inline} color={ink} /> : null}
              <View style={styles.rowText}>
                <Text style={[text.body, { color: ink }]}>
                  {armed ? strings.confirmDelete : action.label}
                </Text>
                {action.detail && !armed ? <Text style={text.small}>{action.detail}</Text> : null}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
      </View>

      <Pressable onPress={onClose} style={styles.cancel}>
        <Text style={[text.body, { color: colour.accentDeep }]}>{strings.cancel}</Text>
      </Pressable>
    </View>
  );
}

/**
 * ⚠️ KEPT, MODAL AND ALL — `TaskActions`' own unanchored menu still mounts
 * this directly, and it is not S1's to touch.
 */
export function ActionSheet({ onClose, ...rest }: ActionSheetProps): React.ReactElement {
  const quiet = useReduceMotion();

  return (
    <Modal transparent animationType={quiet ? 'none' : 'fade'} onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} />
      <ActionSheetBody {...rest} onClose={onClose} modal />
    </Modal>
  );
}

/** The root-stack route (D20: `formSheet`, `fitToContents`, a grabber). */
export function ActionSheetRoute(): React.ReactElement | null {
  const { props, settle } = useSheetRoute<ActionSheetProps>();

  if (!props) return null;

  return <ActionSheetBody {...props} onClose={() => settle(props.onClose)} />;
}

const styles = themed(() => ({
  scrim: { flex: 1, backgroundColor: 'rgba(15,23,42,0.28)' },
  sheet: {
    backgroundColor: colour.surface,
    paddingTop: space.lg,
    paddingBottom: space.xl,
  },
  // The route's corners are the system's (D20); only the Modal draws its own.
  lifted: { borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  title: { paddingHorizontal: space.lg, paddingBottom: space.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md + 2,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colour.line,
  },
  rowText: { flex: 1, gap: 2 },
  cancel: {
    alignItems: 'center',
    paddingTop: space.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colour.line,
  },
}));
