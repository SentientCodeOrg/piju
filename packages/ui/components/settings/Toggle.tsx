/**
 * A labelled on/off row — the settings dialog's stand-in for every hidden
 * `enabled` checkbox the vanilla tabs post (event toggles, quiet hours, the
 * email-code switch, theme "reduce motion").
 *
 * ⚠️ TIER A, OVER `@piju/ui`'s NEW `Switch`. See its own docblock for why the
 * control fires `onValueChange` with a plain boolean rather than an event.
 *
 * ⚠️ THE LABEL IS A SECOND PRESSABLE, NOT A WRAPPER AROUND THE SWITCH. A
 * `Pressable` around a `Switch` risks the tap firing both the wrapper's
 * `onPress` and the switch's own native `change` for one touch — two
 * toggles, which cancel out or flicker depending on timing. The label and
 * the switch are siblings instead, each calling the same `onChange`, the
 * way a real `<label for="…">` and its checkbox are two independent ways to
 * the same control rather than one nested inside the other.
 *
 * ⚠️ `hint` AND `error` ARE TWO DIFFERENT LINES, EXACTLY AS `Field` DRAWS
 * THEM — see that file's own docblock for why both can show at once.
 *
 * ⚠️ THE SWITCH IS TOLD THE ACCENT, IT DOES NOT ASSUME IT. `@piju/ui`'s
 * `Switch` otherwise draws react-native-web's own default blue — a live
 * switch gets `trackColor={{true: tokens.accent, false: tokens['line-strong']}}`
 * and a `tokens.surface` thumb both ways, the same on/off pair the deleted
 * vanilla `.tasks-switch` CSS painted (`background: var(--line-strong)`,
 * `:checked` `var(--accent)`, thumb always `var(--surface)`). Tokens come
 * from the Appearance context, so a live accent preview recolours every open
 * toggle without a remount.
 *
 * ⚠️ A DISABLED SWITCH OMITS ALL THREE COLOUR PROPS, IT DOES NOT DIM THEM.
 * react-native-web's own disabled branch (`Switch/index.js`'s
 * `disabledTrackColor`/`disabledThumbColor`) only falls back to its grey
 * pair (`#D5D5D5`/`#BDBDBD`) when the matching colour prop was never given —
 * pass `trackColor`/`thumbColor`/`activeThumbColor` unconditionally, as this
 * component used to, and a disabled switch draws in the *live* accent or
 * off-track colour, pixel-identical to an enabled one, with nothing left to
 * tell a sighted reader it does not respond to a tap (the vanilla drew this
 * with `.tasks-switch:disabled { opacity: .45 }`, dropped when this control
 * was ported). `switchColours()` below returns the empty object when
 * `disabled`, so RNW's own disabled grey wins; `Matrix.tsx` and
 * `CalendarFeedsView.tsx`'s Google-calendar switch spread the same helper
 * rather than each repeating the three props.
 */

import React from 'react';
import { Pressable, StyleSheet, Switch, Text, View, type SwitchProps } from '../../index';

import { useTokens, type Tokens } from '../../tokens';

export interface ToggleProps {
  label: string;
  hint?: string;
  /**
   * ⚠️ FIX BATCH V6 — NEW, OPTIONAL. Every existing caller draws no icon
   * and is unaffected; the sub-tasks filter menu's three switches are the
   * first to need one — `task-detail.blade.php:1153-1270`'s own comment:
   * "EACH ROW KEEPS AN ICON … drop it here and the two halves of the menu
   * start their words at two different places."
   */
  icon?: React.ReactNode;
  value: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  error?: string;
  testID?: string;
}

/**
 * The accent on/off pair for a `Switch`'s `trackColor`/`thumbColor`/
 * `activeThumbColor` — empty when `disabled`, so react-native-web's own
 * disabled grey (`#D5D5D5` track, `#BDBDBD` thumb) shows through instead of
 * the live accent. See this file's own docblock for why a disabled switch
 * must not receive these props at all. Shared by `Toggle`, `Matrix` and
 * `CalendarFeedsView`'s Google-calendar switch — every accent-coloured
 * `Switch` this codebase draws.
 */
export function switchColours(
  tokens: Tokens,
  disabled: boolean | undefined
): Pick<SwitchProps, 'trackColor' | 'thumbColor' | 'activeThumbColor'> {
  if (disabled === true) return {};

  return {
    trackColor: { true: tokens.accent, false: tokens['line-strong'] },
    thumbColor: tokens.surface,
    activeThumbColor: tokens.surface,
  };
}

export function Toggle(props: ToggleProps): React.ReactElement {
  const tokens = useTokens();
  const hasError = props.error !== undefined;

  const styles = StyleSheet.create({
    field: {
      gap: 6,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    labelArea: {
      flexGrow: 1,
      flexShrink: 1,
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
    },
    labelText: {
      flexShrink: 1,
      gap: 4,
    },
    // ⚠️ A FIXED-WIDTH COLUMN, drawn even where `props.icon` is absent for
    // ONE caller in a group where a sibling row has one — `.tasks-drawer-
    // more-item i`'s own reason, `task-detail.blade.php:1153-1270`'s
    // comment: "reserves the column … drop it here and the two halves of
    // the menu start their words at two different places." Callers with no
    // icon anywhere in their own group simply never pass one, and draw none.
    icon: {
      width: 14,
      alignItems: 'center',
    },
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      fontWeight: 600,
      color: tokens.ink,
    },
    hint: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
      lineHeight: 16,
    },
    error: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens['brick-ink'],
    },
  });

  const toggle = (): void => {
    if (props.disabled !== true) props.onChange(!props.value);
  };

  return (
    <View style={styles.field} testID={props.testID}>
      <View style={styles.row}>
        {/* ⚠️ NO HOVER. Its Blade twin, `.tasks-toggle-row` (app.css:10952),
            carries `cursor: pointer` and nothing else — no `:hover` rule at
            all — so there is nothing to restate here. */}
        <Pressable
          onPress={toggle}
          disabled={props.disabled}
          accessibilityLabel={props.label}
          style={styles.labelArea}
          testID={props.testID === undefined ? undefined : `${props.testID}-label`}
        >
          {props.icon !== undefined && (
            <View style={styles.icon} aria-hidden>
              {props.icon}
            </View>
          )}
          <View style={styles.labelText}>
            <Text style={styles.label}>{props.label}</Text>
            {props.hint !== undefined && <Text style={styles.hint}>{props.hint}</Text>}
          </View>
        </Pressable>

        <Switch
          value={props.value}
          onValueChange={props.onChange}
          disabled={props.disabled}
          accessibilityLabel={props.label}
          testID={props.testID === undefined ? undefined : `${props.testID}-switch`}
          {...switchColours(tokens, props.disabled)}
        />
      </View>

      {hasError && (
        <Text style={styles.error} testID={props.testID === undefined ? undefined : `${props.testID}-error`}>
          {props.error}
        </Text>
      )}
    </View>
  );
}
