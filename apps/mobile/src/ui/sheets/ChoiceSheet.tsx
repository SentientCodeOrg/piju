/**
 * One question, a few answers, and no Save button.
 *
 * ⚠️ CHOOSING IS THE WHOLE INTERACTION. A confirm step on a list of four
 * mutually exclusive values is a tax paid every time somebody sets a priority,
 * and there is nothing to confirm: the tap already said which one.
 */

import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { useReduceMotion } from '../reduceMotion';
import { colour, radius, space, text, themed } from '../theme';
import { useSheetRoute } from './host';

export interface Choice<T> {
  value: T;
  label: string;
  detail?: string;
  /** A person's disc, leading the row — `ContextMenu`'s `ChoiceMenu` draws it; `ChoiceSheetBody` does not (no chooser here needs it yet). */
  avatar?: { initials: string; avatar?: string | null };
}

export interface ChoiceSheetProps<T> {
  title: string;
  choices: Choice<T>[];
  chosen?: T;
  onChoose: (value: T) => void;
  onClose: () => void;
}

/** The content, with no `Modal` of its own — S1's native route draws the sheet chrome (D20, D23). */
export function ChoiceSheetBody<T extends string | number | null>({ title, choices, chosen, onChoose, modal = false }: ChoiceSheetProps<T> & { modal?: boolean }): React.ReactElement {
  // ⚠️ A NUMBER, NOT '70%': a `fitToContents` formSheet gives a percentage nothing to resolve against.
  const tall = useWindowDimensions().height * 0.7;

  return (
    <View style={[styles.sheet, { maxHeight: tall }, modal ? styles.lifted : null]}>
      <Text style={[text.heading, styles.title]}>{title}</Text>
      {/* ⚠️ BOXED: see `WhenSheet`'s own scroller. */}
      <View collapsable={false} style={{ flexShrink: 1 }}>
      <ScrollView style={styles.list} bounces={false}>
        {choices.map((choice) => (
          <Pressable
            key={String(choice.value)}
            accessibilityRole="button"
            accessibilityLabel={choice.label}
            accessibilityState={{ selected: choice.value === chosen }}
            aria-selected={choice.value === chosen}
            onPress={() => onChoose(choice.value)}
            style={({ pressed }) => [styles.option, pressed ? { backgroundColor: colour.surface2 } : null]}
          >
            <View style={styles.optionText}>
              <Text style={text.body}>{choice.label}</Text>
              {choice.detail ? <Text style={text.small}>{choice.detail}</Text> : null}
            </View>
            {choice.value === chosen ? <Text style={[text.body, { color: colour.accentDeep }]}>✓</Text> : null}
          </Pressable>
        ))}
      </ScrollView>
      </View>
    </View>
  );
}

/**
 * ⚠️ KEPT, MODAL AND ALL. `TaskActions` (unanchored) and `DrawerSheet`'s own
 * file-remove picker still mount this directly — neither is S1's to touch —
 * so this export's behaviour stays exactly what it was.
 */
export function ChoiceSheet<T extends string | number | null>(props: ChoiceSheetProps<T>): React.ReactElement {
  const quiet = useReduceMotion();

  return (
    <Modal transparent animationType={quiet ? 'none' : 'slide'} onRequestClose={props.onClose}>
      <Pressable style={styles.scrim} onPress={props.onClose} />
      <ChoiceSheetBody {...props} modal />
    </Modal>
  );
}

/** The root-stack route (D20: `formSheet`, `fitToContents`, a grabber). */
export function ChoiceSheetRoute(): React.ReactElement | null {
  const { props, settle } = useSheetRoute<ChoiceSheetProps<string | number | null>>();

  if (!props) return null;

  return (
    <ChoiceSheetBody
      {...props}
      onChoose={(value) => settle(() => props.onChoose(value))}
      onClose={() => settle(props.onClose)}
    />
  );
}

const styles = themed(() => ({
  scrim: { flex: 1, backgroundColor: 'rgba(15,23,42,0.28)' },
  sheet: {
    backgroundColor: colour.surface,
    paddingTop: space.lg,
    paddingBottom: space.xxl,
  },
  // The route's corners are the system's (D20); only the Modal draws its own.
  lifted: { borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  title: { paddingHorizontal: space.lg, paddingBottom: space.sm },
  list: { flexGrow: 0 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    paddingVertical: space.md + 2,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colour.line,
  },
  optionText: { gap: 2 },
}));
