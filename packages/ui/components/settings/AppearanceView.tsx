/**
 * Account › Appearance: how dense, how bright and how still this reader's own
 * screens are.
 *
 * ⚠️ TIER A. See `resources/js/ui/system/MailboxView.tsx` for the
 * container/view split this follows: `resources/js/web/settings/tabs/
 * Appearance.tsx` owns `useSettingsForm`, the live preview and the reset
 * form; this file owns nothing but the props and callbacks it is handed.
 *
 * ⚠️ EVERY STRING ARRIVES TRANSLATED. `AppearanceSettingsController::show()`
 * builds every label with `__()`; there is no translator here and there must
 * never be one — see AGENTS.md's read-mostly rule.
 *
 * ⚠️ THE ACCENT FIELD DRAWS WITH `AccentSwatches`, NOT `Choice`. Eight brand
 * colours read as eight colours only at tile size, not at `Choice`'s 14px
 * dot — see `AccentSwatches.tsx`'s own docblock for the ported vanilla
 * sizing, the checked ring/tint and why the "Default" word needs no special
 * handling here (`AppearanceSettingsController::show()` already appends it
 * to `AppearanceAccentOption.label` server-side).
 *
 * ⚠️ `highlight` TONES ONE SECTION, IT DOES NOT SCROLL TO IT. Tier A renders
 * no `id`s and `@piju/ui`'s `ScrollView` exposes no ref — plan §8's "the hit
 * opens the right tab and tones the right block". `HIGHLIGHTS` names the
 * three anchors `TasksSettingsIndex` (`app/Services/TasksSettingsIndex.php`)
 * points at this tab: `appearance-density`, `appearance-colour`,
 * `appearance-motion` — not `appearance-theme`/`appearance-accent`, which
 * carry no index entry.
 */

import React from 'react';
import { StyleSheet, View, type StyleProp } from '../../index';

import { Button } from '../system/Button';
import { Choice, type ChoiceOption } from '../system/Choice';
import { Notice } from '../system/Notice';
import { useTokens } from '../../tokens';

import { AccentSwatches } from './AccentSwatches';
import { SettingsGroup } from './SettingsGroup';
import { Toggle } from './Toggle';

export const HIGHLIGHTS = ['appearance-density', 'appearance-colour', 'appearance-motion'] as const;

export interface AppearanceAccentOption {
  value: string;
  label: string;
  /** The light theme's own accent hex — see the file's own docblock. */
  hex: string;
  isDefault: boolean;
}

/**
 * ⚠️ A `type` ALIAS, NOT AN `interface` — `resources/js/ui/settings/
 * ProfileView.tsx`'s own `ProfileFormValues` states the same rule.
 * `useSettingsForm<T extends Record<string, unknown>>` (`resources/js/web/
 * settings/useSettingsForm.ts`) is not satisfied by a plain `interface`
 * naming exactly these keys — TypeScript only accepts an object type against
 * an index-signature constraint when it is a `type`, never an `interface`,
 * whatever properties the two declare.
 */
export type AppearanceValues = {
  theme: string;
  accent: string;
  density: string;
  mute_colours: boolean;
  reduce_motion: boolean;
  high_contrast: boolean;
  postit_colour: string;
  text_size: string;
  pure_black: boolean;
};

export interface AppearanceLabels {
  themeHeading: string;
  themeHint: string;
  accentHeading: string;
  accentHint: string;
  densityHeading: string;
  densityHint: string;
  colourHeading: string;
  muteLabel: string;
  muteHint: string;
  muteKept: string;
  contrastLabel: string;
  contrastHint: string;
  blackLabel: string;
  blackHint: string;
  textSizeHeading: string;
  textSizeHint: string;
  postitHeading: string;
  postitHint: string;
  motionHeading: string;
  motionLabel: string;
  motionHint: string;
  motionOs: string;
  chosenNote: string;
  defaultNote: string;
  save: string;
  resetButton: string;
}

export interface AppearanceViewProps {
  values: AppearanceValues;
  errors: Partial<Record<keyof AppearanceValues, string>>;
  themes: ChoiceOption[];
  accents: AppearanceAccentOption[];
  /** The six post-it colours — same shape as `accents`, reusing `AccentSwatches`. */
  postits: AppearanceAccentOption[];
  densities: ChoiceOption[];
  textSizes: ChoiceOption[];
  /** Whether this reader has ever saved the tab — the Blade's `$appearance['chosen']`. */
  chosen: boolean;
  labels: AppearanceLabels;
  onChange: <K extends keyof AppearanceValues>(field: K, value: AppearanceValues[K]) => void;
  onSave: () => void;
  /** Undefined when there is nothing to undo — see `chosen` above. */
  onReset?: () => void;
  highlight?: string;
  saveIcon?: React.ReactNode;
  resetIcon?: React.ReactNode;
}

export function AppearanceView(props: AppearanceViewProps): React.ReactElement {
  const tokens = useTokens();
  const { values, errors, labels } = props;

  const styles = StyleSheet.create({
    root: {
      gap: 16,
    },
    ring: {
      borderRadius: 14,
    },
    ringOn: {
      borderWidth: 2,
      borderStyle: 'solid',
      borderColor: tokens.accent,
    },
    actions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
  });

  const tone = (anchor: string): StyleProp => [styles.ring, props.highlight === anchor && styles.ringOn];

  return (
    <View style={styles.root} testID="account-appearance-view">
      <AppearanceThemeAccent
        values={values} errors={errors} labels={labels}
        themes={props.themes} accents={props.accents} onChange={props.onChange}
        black={{
          value: values.pure_black,
          error: errors.pure_black,
          label: labels.blackLabel,
          hint: labels.blackHint,
          onChange: (next) => props.onChange('pure_black', next),
        }}
      />

      <View style={tone('appearance-density')} testID="appearance-density">
        <SettingsGroup title={labels.densityHeading} hint={labels.densityHint}>
          <Choice
            label={labels.densityHeading}
            value={values.density}
            options={props.densities}
            onChange={(next) => props.onChange('density', next)}
            testID="appearance-density-choice"
          />

          {errors.density !== undefined && (
            <Notice tone="danger" testID="appearance-density-error">
              {errors.density}
            </Notice>
          )}
        </SettingsGroup>
      </View>

      <View style={tone('appearance-colour')} testID="appearance-colour">
        <SettingsGroup title={labels.colourHeading}>
          <Toggle
            label={labels.muteLabel}
            hint={`${labels.muteHint} ${labels.muteKept}`}
            value={values.mute_colours}
            onChange={(next) => props.onChange('mute_colours', next)}
            error={errors.mute_colours}
            testID="appearance-mute-colours"
          />

          <Toggle
            label={labels.contrastLabel}
            hint={labels.contrastHint}
            value={values.high_contrast}
            onChange={(next) => props.onChange('high_contrast', next)}
            error={errors.high_contrast}
            testID="appearance-high-contrast"
          />
        </SettingsGroup>
      </View>

      <View testID="appearance-text-size">
        <SettingsGroup title={labels.textSizeHeading} hint={labels.textSizeHint}>
          <Choice
            label={labels.textSizeHeading}
            value={values.text_size}
            options={props.textSizes}
            onChange={(next) => props.onChange('text_size', next)}
            testID="appearance-text-size-choice"
          />

          {errors.text_size !== undefined && (
            <Notice tone="danger" testID="appearance-text-size-error">
              {errors.text_size}
            </Notice>
          )}
        </SettingsGroup>
      </View>

      <AppearancePostit
        value={values.postit_colour}
        error={errors.postit_colour}
        labels={labels}
        postits={props.postits}
        onChange={(next) => props.onChange('postit_colour', next)}
      />

      <View style={tone('appearance-motion')} testID="appearance-motion">
        <SettingsGroup title={labels.motionHeading}>
          <Toggle
            label={labels.motionLabel}
            hint={`${labels.motionHint} ${labels.motionOs}`}
            value={values.reduce_motion}
            onChange={(next) => props.onChange('reduce_motion', next)}
            error={errors.reduce_motion}
            testID="appearance-reduce-motion"
          />
        </SettingsGroup>
      </View>

      <Notice tone="info" testID="appearance-chosen-note">
        {props.chosen ? labels.chosenNote : labels.defaultNote}
      </Notice>

      <View style={styles.actions}>
        <Button label={labels.save} icon={props.saveIcon} onPress={props.onSave} testID="appearance-save" />

        {props.chosen && props.onReset !== undefined && (
          <Button
            label={labels.resetButton}
            icon={props.resetIcon}
            tone="ghost"
            onPress={props.onReset}
            testID="appearance-reset"
          />
        )}
      </View>
    </View>
  );
}

/** The settings supported by both clients. The host owns saving and preview. */
export interface AppearanceThemeAccentProps {
  values: Pick<AppearanceValues, 'theme' | 'accent'>;
  errors?: Partial<Record<'theme' | 'accent', string>>;
  labels: Pick<AppearanceLabels, 'themeHeading' | 'themeHint' | 'accentHeading' | 'accentHint'>;
  themes: ChoiceOption[];
  accents: AppearanceAccentOption[];
  onChange: (field: 'theme' | 'accent', value: string) => void;
  /**
   * The "Pure black when dark" switch, directly under the theme radios —
   * optional so `apps/desktop` and `apps/mobile`, which render
   * `AppearanceThemeAccent` without it today, keep compiling unchanged.
   */
  black?: {
    value: boolean;
    error?: string;
    label: string;
    hint: string;
    onChange: (value: boolean) => void;
  };
}

export function AppearanceThemeAccent(props: AppearanceThemeAccentProps): React.ReactElement {
  const { values, labels, errors = {} } = props;
  return (
    <>
      <SettingsGroup title={labels.themeHeading} hint={labels.themeHint} testID="appearance-theme">
        <Choice
          label={labels.themeHeading}
          value={values.theme}
          options={props.themes}
          onChange={(next) => props.onChange('theme', next)}
          testID="appearance-theme-choice"
        />

        {errors.theme !== undefined && (
          <Notice tone="danger" testID="appearance-theme-error">
            {errors.theme}
          </Notice>
        )}

        {/* ⚠️ NO SEPARATE TITLE — SHARES THE THEME GROUP, the way
            `AppearanceContrast`'s own toggle shares `appearance-colour` with
            `muteLabel` rather than drawing a second `SettingsGroup` whose
            title repeats the switch's own label. */}
        {props.black !== undefined && (
          <Toggle
            label={props.black.label}
            hint={props.black.hint}
            value={props.black.value}
            onChange={props.black.onChange}
            error={props.black.error}
            testID="appearance-pure-black"
          />
        )}
      </SettingsGroup>

      <SettingsGroup title={labels.accentHeading} hint={labels.accentHint} testID="appearance-accent">
        <AccentSwatches
          label={labels.accentHeading}
          value={values.accent}
          options={props.accents}
          onChange={(next) => props.onChange('accent', next)}
          testID="appearance-accent-choice"
        />

        {errors.accent !== undefined && (
          <Notice tone="danger" testID="appearance-accent-error">
            {errors.accent}
          </Notice>
        )}
      </SettingsGroup>

    </>
  );
}

/**
 * The high-contrast toggle alone — the phone's own Phase A slice of
 * `appearance-colour` (density and mute colours now travel over the API, see
 * `dev-docs/2026-09-21-client-ui-parity.md` row 7, but their own phone
 * controls are a later step). Density/mute/motion stay out rather than this
 * file growing a second host-picks-the-controls prop.
 */
export interface AppearanceContrastProps {
  value: boolean;
  error?: string;
  labels: Pick<AppearanceLabels, 'contrastLabel' | 'contrastHint'>;
  /** Overrides `labels.contrastHint` — a phone reads "computer" wrong. */
  hint?: string;
  onChange: (value: boolean) => void;
}

export function AppearanceContrast(props: AppearanceContrastProps): React.ReactElement {
  return (
    <SettingsGroup title={props.labels.contrastLabel} testID="appearance-colour">
      <Toggle
        label={props.labels.contrastLabel}
        hint={props.hint ?? props.labels.contrastHint}
        value={props.value}
        onChange={props.onChange}
        error={props.error}
        testID="appearance-high-contrast"
      />
    </SettingsGroup>
  );
}

/** Density alone — the phone's own slice, `AppearanceContrast`'s reason. */
export interface AppearanceDensityProps {
  value: string;
  error?: string;
  labels: Pick<AppearanceLabels, 'densityHeading' | 'densityHint'>;
  densities: ChoiceOption[];
  onChange: (value: string) => void;
}

export function AppearanceDensity(props: AppearanceDensityProps): React.ReactElement {
  return (
    <View testID="appearance-density">
      <SettingsGroup title={props.labels.densityHeading} hint={props.labels.densityHint}>
        <Choice
          label={props.labels.densityHeading}
          value={props.value}
          options={props.densities}
          onChange={props.onChange}
          testID="appearance-density-choice"
        />

        {props.error !== undefined && (
          <Notice tone="danger" testID="appearance-density-error">
            {props.error}
          </Notice>
        )}
      </SettingsGroup>
    </View>
  );
}

/** Mute colours alone — `AppearanceContrast`'s reason. */
export interface AppearanceMuteColoursProps {
  value: boolean;
  error?: string;
  labels: Pick<AppearanceLabels, 'muteLabel' | 'muteHint' | 'muteKept'>;
  onChange: (value: boolean) => void;
}

export function AppearanceMuteColours(props: AppearanceMuteColoursProps): React.ReactElement {
  return (
    <SettingsGroup title={props.labels.muteLabel} testID="appearance-mute">
      <Toggle
        label={props.labels.muteLabel}
        hint={`${props.labels.muteHint} ${props.labels.muteKept}`}
        value={props.value}
        onChange={props.onChange}
        error={props.error}
        testID="appearance-mute-colours"
      />
    </SettingsGroup>
  );
}

/** Text size alone — `AppearanceContrast`'s reason. */
export interface AppearanceTextSizeProps {
  value: string;
  error?: string;
  labels: Pick<AppearanceLabels, 'textSizeHeading' | 'textSizeHint'>;
  textSizes: ChoiceOption[];
  onChange: (value: string) => void;
}

export function AppearanceTextSize(props: AppearanceTextSizeProps): React.ReactElement {
  return (
    <View testID="appearance-text-size">
      <SettingsGroup title={props.labels.textSizeHeading} hint={props.labels.textSizeHint}>
        <Choice
          label={props.labels.textSizeHeading}
          value={props.value}
          options={props.textSizes}
          onChange={props.onChange}
          testID="appearance-text-size-choice"
        />

        {props.error !== undefined && (
          <Notice tone="danger" testID="appearance-text-size-error">
            {props.error}
          </Notice>
        )}
      </SettingsGroup>
    </View>
  );
}

/** The reader's default post-it colour alone — `AppearanceContrast`'s reason; the web draws it inside {@link AppearanceView}. */
export interface AppearancePostitProps {
  value: string;
  error?: string;
  labels: Pick<AppearanceLabels, 'postitHeading' | 'postitHint'>;
  postits: AppearanceAccentOption[];
  onChange: (value: string) => void;
}

export function AppearancePostit(props: AppearancePostitProps): React.ReactElement {
  return (
    <SettingsGroup title={props.labels.postitHeading} hint={props.labels.postitHint} testID="appearance-postit">
      <AccentSwatches
        label={props.labels.postitHeading}
        value={props.value}
        options={props.postits}
        onChange={props.onChange}
        testID="appearance-postit-choice"
      />

      {props.error !== undefined && (
        <Notice tone="danger" testID="appearance-postit-error">
          {props.error}
        </Notice>
      )}
    </SettingsGroup>
  );
}

/**
 * Reduce Motion alone — `AppearanceContrast`'s reason, `hint` included: a
 * phone reads `labels.motionOs`'s "computer" wrong.
 */
export interface AppearanceMotionProps {
  value: boolean;
  error?: string;
  labels: Pick<AppearanceLabels, 'motionHeading' | 'motionLabel' | 'motionHint' | 'motionOs'>;
  /** Overrides `labels.motionHint`/`motionOs` — see the file's own docblock. */
  hint?: string;
  onChange: (value: boolean) => void;
}

export function AppearanceMotion(props: AppearanceMotionProps): React.ReactElement {
  return (
    <SettingsGroup title={props.labels.motionHeading} testID="appearance-motion">
      <Toggle
        label={props.labels.motionLabel}
        hint={props.hint ?? `${props.labels.motionHint} ${props.labels.motionOs}`}
        value={props.value}
        onChange={props.onChange}
        error={props.error}
        testID="appearance-reduce-motion"
      />
    </SettingsGroup>
  );
}
