/**
 * "Plan at a time…" View (Tier A).
 *
 * The keyboard's own way to set time aside on the day the clock is drawing —
 * see `PlanAtHost.tsx` and `resources/views/app/partials/plan-at.blade.php`
 * for the feature's own reasoning (why it exists, why it opens pre-answered,
 * why it is two fields and nothing else). This file draws the two fields, the
 * status line and the two buttons; every write, every fetch and the field
 * validation live in the host.
 *
 * Tier A: props and callbacks only. No DOM, no transport, no `PijuT`.
 */

import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from '@piju/ui';

import { Field } from '@piju/ui/components/system/Field';
import { useTokens } from '@piju/ui/tokens';

export interface PlanAtLabels {
  /** `app.ai_plan_start`. */
  startLabel: string;
  /** `app.ai_plan_length`. */
  lengthLabel: string;
  /** `app.plan_at_go` — TODO(lang): duplicate into the `js` group. */
  goLabel: string;
  /** TODO(lang): `app.cancel` does not exist in the `js` group yet. */
  cancelLabel: string;
  /** `app.close` (the `js` group already carries `close`, lowercase). */
  closeLabel: string;
}

export interface PlanAtModalProps {
  /** The task's own name — the window's heading, blank until a row is chosen. */
  title: string;
  /** "Monday 31 August 2026" — the day being planned, in words. */
  dayNote: string;
  /** The one status line: looking, found, a refusal, or ''. `aria-live`. */
  said: string;
  startValue: string;
  minutesValue: string;
  busy: boolean;
  /**
   * ⚠️ FALSE UNTIL THE `/plan/slot` ANSWER HAS LANDED (or definitively
   * failed) FOR THIS OPEN — never true while `startValue`/`minutesValue`
   * are still the synchronous pre-fill. Both `Field`s below key off this
   * rather than off their own live value: `Field` is uncontrolled
   * (`ui/system/Field.tsx`'s own docblock — read through `onChangeText`,
   * never `value`), so the ONLY way a programmatic value change (the
   * server's suggested slot landing) reaches an already-mounted input is a
   * fresh `key`, forcing a remount that re-applies `defaultValue`. Keying
   * on the value ITSELF (this file's own bug, A1) does that on every
   * keystroke too, which unmounts the focused `<input>` mid-word. Keying
   * on `settled` instead changes the key exactly once per open — when the
   * suggestion lands — and never again for a keystroke.
   */
  settled: boolean;
  labels: PlanAtLabels;
  onChangeStart: (next: string) => void;
  onChangeMinutes: (next: string) => void;
  onCancel: () => void;
  onClose: () => void;
  onSubmit: () => void;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

export function PlanAtModal(props: PlanAtModalProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    container: {
      backgroundColor: tokens['surface'],
      borderRadius: 16,
      width: 420,
      maxWidth: '100%',
      maxHeight: '90vh',
      flexDirection: 'column',
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: tokens['line'],
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingBlock: 18,
      paddingInline: 22,
      borderBottomWidth: 1,
      borderBottomColor: tokens['line-soft'],
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 17,
      lineHeight: 22,
      fontWeight: '700',
      color: tokens['ink'],
      flexShrink: 1,
    },
    closeButton: {
      width: 30,
      height: 30,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
    },
    closeIconText: {
      color: tokens['muted'],
      fontSize: 17,
    },
    // ⚠️ A2 — EXPLICIT, NOT INHERITED. `ScrollView`'s own `flexGrow`/`flexShrink`
    // (`packages/ui/primitives.tsx` → react-native-web's `commonStyle`) are
    // meant to bound it to the space left by `header`/`footer` inside
    // `container`'s `maxHeight: '90vh'`, but nothing here PINNED that —
    // `<ScrollView>` took no `style` at all, leaving the shrink-to-fit
    // entirely to a library default this file never asserted. Stated
    // explicitly, `minHeight: 0` included (a flex item's automatic minimum
    // is its CONTENT size unless told otherwise, which is exactly the
    // "scrollable body grows past the footer" shape day-close was measured
    // in), so the scroll area can never grow into the footer's row.
    scroll: {
      flexGrow: 1,
      flexShrink: 1,
      minHeight: 0,
    },
    body: {
      paddingBlock: 18,
      paddingInline: 22,
      gap: 14,
    },
    note: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      color: tokens['ink-soft'],
    },
    fields: {
      flexDirection: 'row',
      gap: 12,
    },
    fieldWrap: {
      flex: 1,
    },
    said: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      color: tokens['muted'],
      minHeight: 18,
    },
    footer: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 10,
      paddingBlock: 16,
      paddingInline: 22,
      borderTopWidth: 1,
      borderTopColor: tokens['line-soft'],
      // ⚠️ A2 — OPAQUE, NOT THE DEFAULT TRANSPARENT. A footer with no fill
      // of its own lets whatever the scroll area failed to clip show
      // through it rather than hiding it, which turns a layout bug into an
      // invisible one. `PlanWithAiModal.tsx`'s footer already does this.
      backgroundColor: tokens['surface'],
    },
    ghostButton: {
      paddingBlock: 9,
      paddingInline: 14,
      borderRadius: 8,
    },
    ghostButtonText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      fontWeight: '600',
      color: tokens['ink-soft'],
    },
    goButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingBlock: 9,
      paddingInline: 16,
      borderRadius: 8,
      backgroundColor: tokens['accent'],
      opacity: props.busy ? 0.65 : 1,
    },
    goButtonText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      fontWeight: '700',
      color: tokens['on-accent'],
    },
  });

  return (
    <View style={styles.container} testID={props.testID}>
      <View style={styles.header}>
        <Text style={styles.title} numberOfLines={2}>
          {props.title}
        </Text>
        <Pressable
          style={styles.closeButton}
          onPress={props.onClose}
          accessibilityLabel={props.labels.closeLabel}
          testID={props.testID ? `${props.testID}-close` : undefined}
        >
          {props.icon('fas fa-xmark')}
        </Pressable>
      </View>

      <ScrollView style={styles.scroll}>
        <View style={styles.body}>
          <Text style={styles.note}>{props.dayNote}</Text>

          <View style={styles.fields}>
            <View style={styles.fieldWrap}>
              <Field
                key={props.settled ? 'start-ready' : 'start-loading'}
                label={props.labels.startLabel}
                defaultValue={props.startValue}
                placeholder="09:00"
                maxLength={5}
                inputMode="numeric"
                onChangeText={props.onChangeStart}
                onSubmitEditing={props.onSubmit}
                testID={props.testID ? `${props.testID}-start` : undefined}
              />
            </View>
            <View style={styles.fieldWrap}>
              <Field
                key={props.settled ? 'minutes-ready' : 'minutes-loading'}
                label={props.labels.lengthLabel}
                defaultValue={props.minutesValue}
                placeholder="60"
                maxLength={4}
                inputMode="numeric"
                onChangeText={props.onChangeMinutes}
                onSubmitEditing={props.onSubmit}
                testID={props.testID ? `${props.testID}-minutes` : undefined}
              />
            </View>
          </View>

          <Text style={styles.said} aria-live="polite" testID={props.testID ? `${props.testID}-said` : undefined}>
            {props.said}
          </Text>
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <Pressable style={styles.ghostButton} onPress={props.onCancel} testID={props.testID ? `${props.testID}-cancel` : undefined}>
          <Text style={styles.ghostButtonText}>{props.labels.cancelLabel}</Text>
        </Pressable>
        <Pressable
          style={styles.goButton}
          onPress={props.onSubmit}
          disabled={props.busy}
          testID={props.testID ? `${props.testID}-go` : undefined}
        >
          {props.icon('fas fa-calendar-plus')}
          <Text style={styles.goButtonText}>{props.labels.goLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}
