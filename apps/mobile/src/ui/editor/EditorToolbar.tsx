/**
 * The full-page description editor's bar — native, pinned above the keyboard,
 * one scrolling row: hide the keyboard, then the web toolbar's own commands in
 * the order the owner drew. Each press is a `command` the page runs through
 * the web editor itself (`bridge.ts`); the page reports what the caret stands
 * in (`active`), which lights the matching buttons.
 *
 * ⚠️ HIDING THE KEYBOARD SAVES NOTHING. It blurs the box; only Save saves.
 *
 * The drawer's comment composer wears the same bar, shorter: `buttons` picks
 * the commands, `leading` adds native acts after the keyboard button (photo,
 * file), `trailing` sits outside the scroll after a divider (Send).
 */

import React from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { RichEditorLabels } from '@piju/ui/components/app/richEditorSpec';
import { Glyph, ICON, type IconName } from '../icons';
import { colour, radius, space, themed } from '../theme';
import type { Command } from './bridge';
import { useKeyboardShown } from './keyboard';

/** The owner's order: keyboard, @, link, H1–H3, B, I, U, then the rest in the web bar's order. */
export const BUTTONS: ReadonlyArray<{ do: Command; icon: IconName; label: keyof RichEditorLabels }> = [
  { do: 'mention', icon: 'mention', label: 'mention' },
  { do: 'link', icon: 'link', label: 'link' },
  { do: 'h1', icon: 'heading1', label: 'heading1' },
  { do: 'h2', icon: 'heading2', label: 'heading2' },
  { do: 'h3', icon: 'heading3', label: 'heading3' },
  { do: 'bold', icon: 'bold', label: 'bold' },
  { do: 'italic', icon: 'italic', label: 'italic' },
  { do: 'underline', icon: 'underline', label: 'underline' },
  { do: 'highlight', icon: 'highlight', label: 'highlight' },
  { do: 'strikeThrough', icon: 'strike', label: 'strike' },
  { do: 'insertUnorderedList', icon: 'list', label: 'list' },
  { do: 'insertOrderedList', icon: 'numberedList', label: 'numberedList' },
  { do: 'checklist', icon: 'checklist', label: 'checklist' },
  { do: 'quote', icon: 'quote', label: 'quote' },
  { do: 'code', icon: 'code', label: 'code' },
  // The web bar's last button: a sub-task from the selected words (`data-rich-subtask`).
  { do: 'subtask', icon: 'subtask', label: 'subtask' },
];

export interface EditorToolbarProps {
  labels: RichEditorLabels;
  hideKeyboardLabel: string;
  active: readonly Command[];
  onCommand(what: Command): void;
  onHideKeyboard(): void;
  /** A subset of {@link BUTTONS}, drawn in its order — the composer's short bar, whose keyboard button is a tinted square with no divider after it. */
  buttons?: readonly Command[];
  /** Native acts right after the keyboard button. */
  leading?: ReadonlyArray<{ key: string; icon: IconName; label: string; onPress(): void }>;
  /** Pinned at the right, outside the scroll, after a thin divider. */
  trailing?: React.ReactNode;
  /**
   * The host already knows the keyboard is up — the note's bar exists only
   * then, and mounts in the middle of the keyboard's own show, too late for
   * its events. Skips the no-keyboard safe-area padding outright.
   */
  onKeyboard?: boolean;
}

export function EditorToolbar({ labels, hideKeyboardLabel, active, onCommand, onHideKeyboard, buttons, leading = [], trailing, onKeyboard = false }: EditorToolbarProps): React.ReactElement {
  const insets = useSafeAreaInsets();
  // ⚠️ THE SAFE-AREA GAP ONLY WITH THE KEYBOARD DOWN: under an open keyboard it is dead space.
  const keyboardShown = useKeyboardShown() || onKeyboard;

  return (
    <View testID="editor-toolbar" style={[styles.bar, trailing ? styles.split : null, keyboardShown ? null : { paddingBottom: insets.bottom }]}>
      <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}
        style={trailing ? styles.scroll : undefined}>
        <Pressable testID="editor-toolbar-hide-keyboard" accessibilityRole="button" accessibilityLabel={hideKeyboardLabel}
          onPress={onHideKeyboard} style={[styles.button, buttons ? styles.on : null]}>
          <Glyph name="hideKeyboard" size={ICON.inline} color={buttons ? colour.accentDeep : colour.inkSoft} />
        </Pressable>
        {buttons ? null : <View style={styles.divider} />}
        {leading.map((one) => (
          <Pressable key={one.key} testID={`editor-toolbar-${one.key}`} accessibilityRole="button" accessibilityLabel={one.label}
            onPress={one.onPress} style={styles.button}>
            <Glyph name={one.icon} size={ICON.inline} color={colour.inkSoft} />
          </Pressable>
        ))}
        {(buttons ? BUTTONS.filter((one) => buttons.includes(one.do)) : BUTTONS).map((one) => {
          const on = active.includes(one.do);

          return (
            <Pressable key={one.do} testID={`editor-toolbar-${one.do}`} accessibilityRole="button" accessibilityLabel={labels[one.label]}
              accessibilityState={{ selected: on }} onPress={() => onCommand(one.do)} style={[styles.button, on ? styles.on : null]}>
              <Glyph name={one.icon} size={ICON.inline} color={on ? colour.accentDeep : colour.inkSoft} weight={on ? 'bold' : 'regular'} />
            </Pressable>
          );
        })}
      </ScrollView>
      {trailing ? <><View style={styles.divider} />{trailing}</> : null}
    </View>
  );
}

const styles = themed(() => ({
  bar: { backgroundColor: colour.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colour.line },
  split: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingRight: space.sm },
  scroll: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.sm, gap: space.xs },
  button: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm },
  on: { backgroundColor: colour.accentTint },
  divider: { width: StyleSheet.hairlineWidth, height: 24, backgroundColor: colour.line },
}));
