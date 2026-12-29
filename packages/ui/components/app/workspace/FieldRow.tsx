/**
 * A labelled block around one control — `.tasks-field`, the wrapper every
 * settings form on these screens puts a select, a toggle row or a textarea
 * inside: the language select (`general.blade.php:307`), the reminders'
 * three number/select fields (`settings/partials/reminders-body.blade.php`),
 * and the AI page's enabled switch and instructions textarea
 * (`settings/partials/ai-body.blade.php:32,51`).
 *
 * ⚠️ TIER A. Draws with `@piju/ui` and `useTokens()` only.
 *
 * ⚠️ `children` IS THE CONTROL, NOT A `TextInput` THIS FILE OWNS. Blade's
 * `.tasks-field` wraps three different control shapes across these screens
 * (a `<select>`, a switch-and-label row, a `<textarea>`) and none of them is
 * this component's to build — the caller passes whatever `@piju/ui` control
 * fits, the way `ui/settings/ProfileView.tsx` takes `avatarPicker` as a node
 * rather than growing a file input of its own.
 *
 * ⚠️ `hideLabel` IS THE VISUALLY-HIDDEN CAPTION, NOT A MISSING ONE. The
 * language select's own `<label class="tasks-drawer-label uk-hidden">`
 * (`general.blade.php:310`) still has to reach a screen reader — this keeps
 * the `Text` in the tree and off the canvas rather than dropping it, which
 * `display: 'none'` would do to the accessibility tree as well as the
 * screen.
 *
 * ⚠️ THE HINT LINE IS `./SettingsHint`, NOT A SECOND COPY OF ITS STYLE — one
 * `.tasks-settings-hint` rule, one place it is drawn from.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { SettingsHint } from './SettingsHint';

export interface FieldRowProps {
  label: string;
  /** Keeps the caption in the accessibility tree, off the canvas — the language select's own hidden label. */
  hideLabel?: boolean;
  hint?: string;
  children: React.ReactNode;
  testID?: string;
}

export function FieldRow(props: FieldRowProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    // `.tasks-field { margin-bottom: .7rem; max-width: 420px; }`.
    field: {
      gap: 6,
      marginBottom: 11.2,
      maxWidth: 420,
    },
    // `.tasks-drawer-label`.
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16,
      fontWeight: 700,
      letterSpacing: 0.448,
      textTransform: 'uppercase',
      color: tokens.faint,
    },
    hiddenLabel: {
      position: 'absolute',
      width: 1,
      height: 1,
      overflow: 'hidden',
    },
  });

  return (
    <View style={styles.field} testID={props.testID}>
      <Text style={[styles.label, props.hideLabel === true && styles.hiddenLabel]}>{props.label}</Text>

      {props.children}

      {props.hint !== undefined && <SettingsHint>{props.hint}</SettingsHint>}
    </View>
  );
}
