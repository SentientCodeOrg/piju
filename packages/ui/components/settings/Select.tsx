/**
 * A labelled dropdown: a `Pressable` showing the current choice, and an
 * inline disclosure list of the rest — the settings dialog's stand-in for
 * the plain `<select>`s the vanilla tabs draw for grace days, hours, scope,
 * accent colour and locale.
 *
 * ⚠️ TIER A, SO THE LIST IS INLINE, NOT A NATIVE `<select>` POPOVER — React
 * Native has no such element, and the phone maps this component to an
 * action sheet instead (plan `dev-docs/2026-09-05-react-settings-dialog.md`
 * §4). `open` is this component's own state; a caller never has to manage
 * it.
 *
 * ⚠️ `role="combobox"`/`"listbox"`/`"option"` AND `accessibilityState.
 * selected` ARE THE MARKUP, the same discipline `Choice.tsx`'s radio group
 * follows for the same reason — see its own docblock.
 *
 * ⚠️ NOT THE TIME ZONE PICKER. ~400 entries with typeahead needs a Tier B
 * leaf (`ZonePicker.tsx`, plan §3.5) — this component is for the short
 * lists everywhere else in the dialog.
 *
 * ⚠️ `hideLabel` IS THE VISUALLY-HIDDEN CAPTION, NOT A MISSING ONE — the same
 * escape hatch and the same hidden style `ui/app/workspace/FieldRow.tsx` uses
 * for exactly this (added for work surfaces page 14): a caller whose own
 * heading already names the field (General's Language `<h2>`, mirroring
 * `general.blade.php`'s `<label class="... uk-hidden">`) passes `hideLabel`
 * so this component's own caption keeps the field reachable by a screen
 * reader without drawing "Language" a second time on the canvas. Defaults to
 * `false` — every existing caller keeps its visible caption unchanged.
 *
 * ⚠️ WORK SURFACES PAGE 14 FIX BATCH — EVERY `<Text>` NOW NAMES
 * `tokens['font-sans']`. None did (the `RNW Text default font` trap: a
 * `<Text>` with no family draws in `-apple-system`), which on General's
 * Language field put the caption, the selected value and the option list in
 * the system font beside an `<h2>` and a hint drawn in the product's. Only
 * `fontFamily` was added — nothing else changed, since this file is shared
 * by nine other callers who already ship with these sizes and colours.
 *
 * ⚠️ `onListOpen` IS HOW AN OPEN LIST TAKES A DISMISS GESTURE BACK OFF THE
 * SURFACE AROUND IT, AND IT IS OPTIONAL BECAUSE THIS FILE CANNOT REACH THAT
 * SURFACE ITSELF. A native `<select>` swallows Escape while its popover is
 * down: the key shuts the list and nothing else hears it. The list below is
 * not a popover, and on the web the dialog hosts bind Escape in CAPTURE on the
 * one target no element handler can get in front of — so before this prop,
 * Escape inside an open list reached straight past it and dismissed the whole
 * dialog, taking an unsaved draft with it (block repeat, round 4a). Closing
 * that needs the platform's own overlay ordering, which is Tier B; a caller
 * hands this component the registrar for it (on the web,
 * `resources/js/web/chrome/overlayInert.ts`'s `openOverlay`, whose signature is
 * exactly this prop's) and gets called back with a `close` for as long as the
 * list is down. A caller that passes nothing behaves exactly as before.
 *
 * ⚠️ AND THE RING IS THE PRODUCT'S, NOT THE PLATFORM'S — `resources/js/ui/
 * focusRing.ts`'s own ruling, which this control had never been told. It
 * stands in for a `<select>`, and every `<select>` in the vanilla drew the
 * accent as its border colour on focus (`uikit-theme.css:47-53`); a
 * `Pressable` left alone draws the browser's blue outline instead, tight
 * against a box that is not the shape it assumes. `off` is unconditional in
 * the base style, per that file's own note.
 */

import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { fieldFocus } from '@piju/ui/focusRing';
import { useTokens } from '@piju/ui/tokens';
import { PhoneMenu } from '@piju/ui/components/app/spaceSettings/phone';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps {
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (next: string) => void;
  hint?: string;
  error?: string;
  disabled?: boolean;
  /** Keeps `label` in the accessibility tree, off the canvas — see this file's own docblock. Defaults to `false`, unchanged for every existing caller. */
  hideLabel?: boolean;
  /**
   * Called with a way to shut the list the moment it opens; must return the
   * release, which this component calls when the list closes or unmounts —
   * see this file's own docblock on why an open list needs the surface around
   * it to hand a dismiss gesture back. Absent, nothing changes.
   *
   * ⚠️ ITS IDENTITY MUST BE STABLE FOR AS LONG AS THE LIST IS DOWN — a module
   * function or a `useCallback` with no changing dependency, never an inline
   * lambda. It is an effect dependency below, so a new one on every render is
   * a release and a fresh registration on every render.
   */
  onListOpen?: (close: () => void) => () => void;
  testID?: string;
}

export function Select(props: SelectProps): React.ReactElement {
  const tokens = useTokens();
  const [open, setOpen] = useState(false);
  const hasError = props.error !== undefined;
  const current = props.options.find((option) => option.value === props.value);
  const ring = fieldFocus(tokens, hasError ? 'brick' : 'accent');

  const { onListOpen } = props;

  useEffect(() => {
    if (!open || onListOpen === undefined) return;

    return onListOpen(() => setOpen(false));
  }, [open, onListOpen]);

  const styles = StyleSheet.create({
    field: {
      gap: 6,
    },
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      fontWeight: 600,
      color: tokens.muted,
    },
    // The same visually-hidden shape `FieldRow.tsx` uses: kept in the
    // accessibility tree, off the canvas — `display: 'none'` would drop it
    // from both.
    hiddenLabel: {
      position: 'absolute',
      width: 1,
      height: 1,
      overflow: 'hidden',
    },
    control: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      paddingBlock: 8,
      paddingInline: 12,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      ...ring.off,
    },
    controlError: {
      borderColor: tokens.brick,
    },
    controlFocused: ring.on,
    controlDisabled: {
      opacity: 0.5,
    },
    value: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
    disclosure: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      color: tokens.muted,
    },
    list: {
      marginBlockStart: 4,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      overflow: 'hidden',
    },
    option: {
      paddingBlock: 9,
      paddingInline: 12,
    },
    optionDivider: {
      borderTopWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    optionSelected: {
      backgroundColor: tokens['accent-tint'],
    },
    // ⚠️ HOVER — `.tasks-menu-item:hover` (`app.css:13013`): `background:
    // var(--surface-2)`. See the docblock above the option list, below: this
    // list is a custom inline `role="listbox"`, not a native popover, so
    // nothing paints a hover here unless this file does — `system/
    // RowMenu.tsx`'s own `itemHovered` restates the identical rule for the
    // identical shape, in this same commit. Gated on `!selected` at the
    // call site so hovering the CURRENT option cannot read as deselecting
    // it — the same guard `SettingsTabStrip.tsx`'s `!on && state.hovered`
    // already uses for its own selected/hovered pair.
    optionHovered: {
      backgroundColor: tokens['surface-2'],
    },
    optionText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
    hint: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
    },
    error: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens['brick-ink'],
    },
  });

  return (
    <View style={styles.field} testID={props.testID}>
      <Text style={[styles.label, props.hideLabel === true && styles.hiddenLabel]}>{props.label}</Text>

      {/* ⚠️ NO HOVER ON THIS CONTROL, BUT THE ARGUMENT STOPS HERE. It stands
          in for a plain `<select>` (this file's own docblock), so the
          browser's own native chrome draws whatever hover a reader sees on
          the CLOSED control and its native popover, and nothing in this
          app's CSS ever styled `.uk-select:hover` for a settings field to
          restate. That argument does NOT reach the option list once open:
          the list below is a custom inline `role="listbox"` this file draws
          itself — no browser chrome renders inside it — so it carries its
          own hover, below. */}
      <PhoneMenu label={props.label} value={props.value} options={props.options} onChange={props.onChange} disabled={props.disabled}>
        <Pressable
          role="combobox"
          accessibilityLabel={props.label}
          // ⚠️ A `combobox` THAT NEVER SAYS WHETHER IT IS OPEN IS HALF A CONTROL.
          // The native `<select>` this stands in for tells a screen reader that
          // its list is down; nothing here did, so the list appeared in the
          // accessibility tree with no announcement that it had.
          accessibilityState={{ expanded: open }}
          disabled={props.disabled}
          onPress={() => setOpen((was) => !was)}
          style={(state) => [
            styles.control,
            hasError && styles.controlError,
            props.disabled === true && styles.controlDisabled,
            state.focused && props.disabled !== true && styles.controlFocused,
          ]}
          testID={props.testID === undefined ? undefined : `${props.testID}-control`}
        >
          <Text style={styles.value}>{current?.label ?? ''}</Text>
          <Text style={styles.disclosure}>{open ? '▲' : '▼'}</Text>
        </Pressable>
      </PhoneMenu>

      {open && (
        <View role="listbox" accessibilityLabel={props.label} style={styles.list} testID={props.testID === undefined ? undefined : `${props.testID}-list`}>
          {props.options.map((option, index) => {
            const selected = option.value === props.value;

            return (
              <Pressable
                key={option.value}
                role="option"
                accessibilityLabel={option.label}
                accessibilityState={{ selected }}
                testID={props.testID === undefined ? undefined : `${props.testID}-option-${option.value}`}
                onPress={() => {
                  props.onChange(option.value);
                  setOpen(false);
                }}
                style={(state) => [
                  styles.option,
                  index > 0 && styles.optionDivider,
                  selected && styles.optionSelected,
                  !selected && state.hovered && styles.optionHovered,
                ]}
              >
                <Text style={styles.optionText}>{option.label}</Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {props.hint !== undefined && <Text style={styles.hint}>{props.hint}</Text>}

      {hasError && (
        <Text style={styles.error} testID={props.testID === undefined ? undefined : `${props.testID}-error`}>
          {props.error}
        </Text>
      )}
    </View>
  );
}
