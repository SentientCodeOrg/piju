/**
 * A form as its own native sheet: {@link SheetHeader}'s ✕ / title / ✓ over the
 * opener's fields, drawn flat and scrolled — the phone's New/Edit habit
 * (`HabitsScreen`, over `HabitsView formOnly`).
 *
 * ⚠️ CONTROLLED: opened with `useControlledSheet('formSheet', props)`, so the
 * opener keeps the draft and re-renders `form` here on every change. `closed`
 * lets the opener shut it from its own side (Archive, from inside the form).
 *
 * ⚠️ ✓ WAITS FOR `onApply`: the sheet goes only once it answers true; false
 * (the write failed, the opener said why) leaves it open on the same draft.
 *
 * ⚠️ A DIRTY FORM ASKS BEFORE IT GOES — ✕, a swipe, Android's back —
 * `DescriptionEditorScreen`'s discard alert. Android's `formSheet` is always
 * hideable (react-native-screens' SheetDelegate) and cannot be held, so there
 * the route is a plain `modal` (Shell), as `capture` is a `transparentModal`.
 *
 * ⚠️ PADDED BY THE KEYBOARD'S OWN HEIGHT, `NoteSheet`'s way (90685b1d): not a
 * KeyboardAvoidingView, which mis-measures a sheet. The name field sits first,
 * so it stays in view; a lower field scrolls up into the space the pad leaves.
 */
import React, { useEffect, useRef } from 'react';
import { Alert, Platform, ScrollView, View } from 'react-native';
import { useNavigation, usePreventRemove, type NavigationAction } from '@react-navigation/native';
import { useKeyboardState } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colour, space, themed } from '../theme';
import { useSheetRoute } from './host';
import { SheetHeader } from './SheetHeader';

export interface FormSheetProps {
  title: string;
  cancelLabel: string;
  applyLabel: string;
  /** False dims ✓ — e.g. no name yet. */
  canApply: boolean;
  /** Something typed that leaving would lose. */
  dirty: boolean;
  /** The discard alert's words. */
  discard: { title: string; keep: string; go: string };
  form: React.ReactNode;
  /** The opener has closed it itself. */
  closed?: boolean;
  /** True when it went through; false keeps the sheet open. */
  onApply: () => Promise<boolean>;
  onClose: () => void;
  testID?: string;
}

export function FormSheetRoute(): React.ReactElement | null {
  const { props, settle, hold } = useSheetRoute<FormSheetProps>();
  const navigation = useNavigation();
  const keyboard = useKeyboardState((state) => (state.isVisible ? state.height : 0));
  // Android's route is a full-screen `modal`, so its head starts under the
  // status bar and the camera cutout; iOS's sheet already sits below them.
  const insets = useSafeAreaInsets();
  const top = Platform.OS === 'android' ? insets.top : 0;
  // The guard reads the last RENDER's condition, so a way out that is meant to
  // go (✓, or "Discard") lets its own removal through here.
  const released = useRef(false);

  useEffect(() => {
    if (props?.closed) settle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props?.closed]);

  const discard = (go: () => void): void => {
    if (!props) return;
    Alert.alert(props.discard.title, undefined, [
      { text: props.discard.keep, style: 'cancel' },
      { text: props.discard.go, style: 'destructive', onPress: () => { released.current = true; go(); } },
    ]);
  };

  usePreventRemove(props?.dirty === true, ({ data }) => {
    const action: NavigationAction = data.action;

    if (released.current) navigation.dispatch(action); else discard(() => navigation.dispatch(action));
  });

  if (!props) return null;

  const apply = (): void => {
    released.current = true;
    void hold(() => props.onApply()).then((ok) => {
      if (ok) settle(); else released.current = false;
    });
  };

  return (
    // ⚠️ TWO DIRECT SUBVIEWS AT MOST under a formSheet (RNScreens' own warning) — `NoteSheet`'s rule.
    <View collapsable={false} style={[styles.sheet, { paddingBottom: keyboard }, top > 0 && { paddingTop: top + space.lg }]} testID={props.testID}>
      <SheetHeader
        title={props.title}
        cancelLabel={props.cancelLabel}
        applyLabel={props.applyLabel}
        onCancel={() => (props.dirty ? discard(() => settle(props.onClose)) : settle(props.onClose))}
        onApply={apply}
        applyDisabled={!props.canApply}
        cancelTestID="form-sheet-cancel"
        applyTestID="form-sheet-apply"
      />
      <ScrollView style={styles.scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {props.form}
      </ScrollView>
    </View>
  );
}

const styles = themed(() => ({
  sheet: { flex: 1, backgroundColor: colour.paper, paddingTop: space.lg },
  scroll: { flex: 1 },
  body: { paddingHorizontal: space.lg, paddingBottom: space.xxl },
}));
