/**
 * Owner request (fix round): a Todoist-shaped sheet head — ✕ in a neutral
 * round 44pt button (`Chrome`'s glass on iOS 26, a flat surface circle
 * elsewhere, same as `parts.tsx`'s `Fab`), ✓ as a filled accent circle with
 * a white tick, dimmed and disabled when nothing changed. `DisplaySheet` is
 * the first caller; `WhenSheet`/`NoteSheet`/`CredentialSheet`/`CaptureSheet`
 * already draw their OWN version of this same shape (see this file's own
 * report) and are left for the A1 agent to adopt, not touched here.
 */

import React from 'react';
import { Pressable, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Chrome } from '../surface';
import { Glyph, ICON, type IconName } from '../icons';
import { colour, space, text, themed } from '../theme';

export interface SheetHeaderProps {
  /** Absent draws no title, just the two round buttons either side of a gap. */
  title?: string;
  /**
   * Fix round (A1's `WhenSheet` adoption): a custom middle, for a sheet whose
   * head is not a plain title — `WhenSheet`'s own Date/Duration segmented
   * control. Wins over {@link title} when both are given.
   */
  middle?: React.ReactNode;
  cancelLabel: string;
  applyLabel: string;
  onCancel: () => void;
  onApply: () => void;
  /** Dimmed and unpressable — nothing in the sheet's own draft has changed. */
  applyDisabled?: boolean;
  cancelTestID?: string;
  applyTestID?: string;
}

export function SheetHeader({
  title, middle, cancelLabel, applyLabel, onCancel, onApply, applyDisabled, cancelTestID, applyTestID,
}: SheetHeaderProps): React.ReactElement {
  return (
    <View style={styles.head}>
      <GlassButton glyph="close" label={cancelLabel} onPress={onCancel} testID={cancelTestID} />

      {middle !== undefined
        ? middle
        : title !== undefined ? <Text style={[text.heading, styles.title]} numberOfLines={1}>{title}</Text> : <View style={styles.spacer} />}

      <ApplyButton label={applyLabel} onPress={onApply} disabled={applyDisabled} testID={applyTestID} />
    </View>
  );
}

/** The head's ✓ — a filled accent circle (tinted Liquid Glass on iOS 26), dimmed and unpressable when `disabled`. */
export function ApplyButton({ label, onPress, disabled, testID }: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
}): React.ReactElement {
  return (
    <Pressable
      onPress={disabled === true ? undefined : onPress}
      disabled={disabled === true}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled === true }}
      testID={testID}
      style={disabled === true ? styles.applyOff : undefined}
    >
      <Chrome style={styles.round} shape="circle" tint={colour.accent} isInteractive={false}>
        <Glyph name="tick" size={ICON.inline} color={colour.onAccent} weight="bold" />
      </Chrome>
    </Pressable>
  );
}

/**
 * A sheet head's round 44pt glass button (owner, 2026-10-01: every top-chrome
 * button wears Liquid Glass) — `Chrome`'s glass on iOS 26, a flat surface
 * circle elsewhere. Given `word`, a capsule with the glyph and the word.
 */
export function GlassButton({ glyph, label, onPress, testID, word, color = colour.inkSoft, weight, selected, disabled, style }: {
  glyph: IconName;
  label: string;
  onPress: () => void;
  testID?: string;
  word?: string;
  color?: string;
  weight?: React.ComponentProps<typeof Glyph>['weight'];
  selected?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}): React.ReactElement {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }}
      testID={testID}
      style={style}
    >
      {/* ⚠️ NOT INTERACTIVE: an interactive UIGlassEffect takes the touch itself and the Pressable never fires. */}
      <Chrome style={word === undefined ? styles.round : styles.capsule} shape="circle" isInteractive={false}>
        <Glyph name={glyph} size={ICON.inline} color={color} weight={weight} />
        {word !== undefined ? <Text style={[text.small, { color }]}>{word}</Text> : null}
      </Chrome>
    </Pressable>
  );
}

const styles = themed(() => ({
  head: {
    // ⚠️ STRETCHED, OR THE ROW SHRINKS TO ITS CONTENT inside a sheet whose
    // column centres its children — and ✓ lands against the title, not the edge.
    alignSelf: 'stretch',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: space.lg, paddingBottom: space.md,
  },
  // Takes the middle and centres in it, so ✕ and ✓ sit on the two edges.
  title: { flex: 1, textAlign: 'center', marginHorizontal: space.sm },
  round: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  capsule: { height: 44, flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.md },
  spacer: { width: 44, height: 44 },
  applyOff: { opacity: 0.4 },
}));
