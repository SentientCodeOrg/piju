/**
 * `GET /workspace/ai`'s content — `settings/partials/ai-body.blade.php`,
 * minus the app-bar half (the dateline chip is the container's, the same
 * split `TeamsView`'s own docblock states).
 *
 * ⚠️ TIER A. Draws with `@piju/ui`, `useTokens()` and this directory's own
 * `SettingsHeading`, `SettingsHint` and `FieldRow`.
 *
 * ⚠️ `values`/`onChange`/`onSave`, THE `GoalsView` SHAPE
 * (`resources/js/ui/settings/GoalsView.tsx`). The `enabled`/`instructions`
 * fields hold their own state one level up (in the container, exactly where
 * `GoalsView`'s own `useSettingsForm` keeps its `values`) rather than in
 * this component — which is what plan §7 R3 means by "each form holds its
 * own React state (which IS `old()`, for free — the field never resets on a
 * refusal)": nothing here unmounts on a failed save, so nothing here loses
 * what was typed. `@piju/ui`'s `TextInput` stays uncontrolled either way —
 * `values.instructions` seeds `defaultValue` once, `onChangeText` reports
 * every change upward, and the field's own DOM state is what the reader
 * actually sees while typing.
 *
 * ⚠️ NO `errors` PROP. `AiSettingsController::update()` (read before writing
 * this file) calls no `FormRequest` and no `$request->validate()` — `boolean()`
 * cannot fail, and `instructions` is silently truncated with `mb_substr()`,
 * never refused. Blade's own `ai-body.blade.php` carries no
 * `@if ($errors->any())` block, unlike the reminders body beside it — there is
 * nothing here to reproduce. A refusal (403, a dropped connection) is carried
 * by the page's shared `flash`, which this view does not draw — see
 * `TeamsView.tsx`'s own note on what the container owns.
 *
 * ⚠️ `disabled`, NOT HIDDEN, MATCHING BLADE EXACTLY. `ai-body.blade.php`
 * greys the switch and the textarea with `@disabled(! $canEdit)` rather than
 * removing them — a viewer without edit rights still sees what is configured,
 * just cannot change it — so this view does the same: `Switch`'s own
 * `disabled` (a real backing checkbox, so this does not lose the control from
 * the tab order the way `Pressable disabled` would — see plan §7 R7) and
 * `TextInput`'s `editable={false}` (`packages/ui/primitives.tsx`'s own note:
 * maps to `readOnly`, focusable and copyable, not `disabled`). Only the Save
 * button is HIDDEN under `!canEdit` — Blade swaps it for `text.readOnly`
 * (`@else` at `ai-body.blade.php:74-78`), never disables it, so this view
 * matches that with a conditional render rather than `Pressable disabled`.
 *
 * ⚠️ SAVE IS NOT MADE CONDITIONAL ON A CHANGE HERE, UNLIKE `GeneralView`'s
 * LANGUAGE/PLAN SAVES (work surfaces page 14's "a control that can do
 * nothing is not drawn" — considered for this file too). `props.values` is
 * `Ai.tsx`'s own state, held one level up and never re-seeded from a
 * post-save reload (that container's own docblock), so this file has no
 * server-confirmed "current" value to diff a pending one against — only a
 * one-time mount baseline, which cannot tell a successful save from an
 * untouched field once the write lands (the container is never told to
 * re-render this view either way). Left unconditional deliberately.
 */

import React from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { FieldRow } from './FieldRow';
import { SettingsHeading } from './SettingsHeading';
import { SettingsHint } from './SettingsHint';

export interface AiViewValues {
  enabled: boolean;
  instructions: string;
  /** `ai_notes_enabled` (D6 of the notes bigger-items plan). Absent draws no second switch. */
  notes?: boolean;
}

export interface AiViewText {
  intro: string;
  breakHeading: string;
  enabledLabel: string;
  enabledHint: string;
  /** `app.ai_notes_enabled_label` / `_hint` — drawn with `values.notes`. */
  notesEnabledLabel?: string;
  notesEnabledHint?: string;
  instructionsLabel: string;
  instructionsPlaceholder: string;
  instructionsHint: string;
  save: string;
  readOnly: string;
}

export interface AiViewProps {
  canEdit: boolean;
  aiHasApiKey: boolean;
  /** `app.ai_no_key`, finished — null once a key exists. */
  noKeyNotice: string | null;
  /** `app.ai_spend`, `number_format($usd, 2)` already inside it. */
  spendLine: string;
  instructionsMaxLength: number;
  values: AiViewValues;
  onChange: <K extends keyof AiViewValues>(field: K, value: AiViewValues[K]) => void;
  onSave: () => void;
  text: AiViewText;
  /** Font Awesome nodes from the web container — Tier A does not know Font Awesome. Native passes nothing. */
  introIcon?: React.ReactNode;
  breakIcon?: React.ReactNode;
  saveIcon?: React.ReactNode;
  testID?: string;
}

export function AiView(props: AiViewProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    root: {
      gap: 12.8,
    },
    notice: {
      padding: 11.2,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['gold-tint'],
      backgroundColor: tokens['gold-tint'],
    },
    noticeText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      color: tokens['gold-ink'],
    },
    intro: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
    },
    toggleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9.6,
    },
    textarea: {
      minHeight: 96,
      paddingVertical: 8,
      paddingHorizontal: 10.4,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      color: tokens.ink,
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      outlineStyle: 'none',
    },
    // ⚠️ `flexDirection: 'row'` IS EXPLICIT, NOT THE DOM DEFAULT.
    // react-native-web's own default is `column` (unlike a real `<button>`),
    // so left unset the icon stacked above the label instead of sitting
    // beside it (measured on `/workspace/reminders`'s twin, work surfaces
    // page 14 follow-up) — `ui/system/Button.tsx` states the same rule.
    // `color` is set here too, on the Pressable itself, so the icon (a raw
    // DOM node, not a `<Text>`) inherits it rather than falling back to
    // black — `saveLabel` below keeps its own explicit color regardless.
    save: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      alignSelf: 'flex-start',
      marginTop: 6.4,
      paddingVertical: 7.2,
      paddingHorizontal: 14.4,
      borderRadius: 6,
      backgroundColor: tokens.accent,
      color: tokens['on-accent'],
    },
    saveHovered: {
      backgroundColor: tokens['accent-deep'],
    },
    saveLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      fontWeight: 700,
      color: tokens['on-accent'],
    },
    readOnlyHint: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 18,
      color: tokens.muted,
    },
  });

  return (
    <View style={styles.root} testID={props.testID}>
      {!props.aiHasApiKey && props.noKeyNotice !== null && (
        <View style={styles.notice} testID="ai-no-key">
          <Text style={styles.noticeText}>{props.noKeyNotice}</Text>
        </View>
      )}

      <View style={styles.intro}>
        {props.introIcon}
        <SettingsHint>{props.text.intro}</SettingsHint>
      </View>

      <SettingsHeading label={props.text.breakHeading} icon={props.breakIcon} anchor="ai-break" />

      <FieldRow label={props.text.enabledLabel} hint={props.text.enabledHint}>
        <View style={styles.toggleRow}>
          <Switch
            value={props.values.enabled}
            onValueChange={(next) => props.onChange('enabled', next)}
            disabled={!props.canEdit}
            accessibilityLabel={props.text.enabledLabel}
          />
        </View>
      </FieldRow>

      {props.values.notes !== undefined && (
        <FieldRow label={props.text.notesEnabledLabel ?? ''} hint={props.text.notesEnabledHint}>
          <View style={styles.toggleRow}>
            <Switch
              value={props.values.notes}
              onValueChange={(next) => props.onChange('notes', next)}
              disabled={!props.canEdit}
              accessibilityLabel={props.text.notesEnabledLabel}
              testID="ai-notes-switch"
            />
          </View>
        </FieldRow>
      )}

      <FieldRow label={props.text.instructionsLabel} hint={props.text.instructionsHint}>
        <TextInput
          multiline
          numberOfLines={5}
          defaultValue={props.values.instructions}
          onChangeText={(next) => props.onChange('instructions', next)}
          maxLength={props.instructionsMaxLength}
          placeholder={props.text.instructionsPlaceholder}
          // ⚠️ `placeholderTextColor` IS `--faint`, NOT THE BROWSER'S DEFAULT
          // (which `color` — `--ink` here — would otherwise supply) — see
          // `TaskDetailView.tsx`'s own note on the same fix.
          placeholderTextColor={tokens.faint}
          editable={props.canEdit}
          accessibilityLabel={props.text.instructionsLabel}
          style={styles.textarea}
        />
      </FieldRow>

      <SettingsHint>{props.spendLine}</SettingsHint>

      {props.canEdit ? (
        <Pressable
          role="button"
          onPress={props.onSave}
          accessibilityLabel={props.text.save}
          style={({ hovered }) => [styles.save, hovered && styles.saveHovered]}
          testID="ai-save"
        >
          {props.saveIcon}
          <Text style={styles.saveLabel}>{props.text.save}</Text>
        </Pressable>
      ) : (
        <Text style={styles.readOnlyHint}>{props.text.readOnly}</Text>
      )}
    </View>
  );
}
