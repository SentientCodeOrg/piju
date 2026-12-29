/**
 * The not-for-profit waiver — `partials/waiver.blade.php`, included once
 * with a form on `general.blade.php:496` and once read-only
 * (`form => false`) on `payments.blade.php:92`. One component for both, so
 * the two screens cannot disagree about where a workspace stands — the same
 * reason the Blade partial gives for being one file.
 *
 * ⚠️ TIER A. Draws with `@piju/ui`, `useTokens()` and `ui/system/{Notice,
 * Button,TextLink}` only.
 *
 * ⚠️ THE FORM FIELDS ARE CONTROLLED FROM OUTSIDE, AND `errors` IS THIS
 * WRITE'S OWN ANSWER, NOT A SHARED PROP — plan §1.0f/R3: this write is a
 * `fetch`, not a `router.post`, so Inertia's shared `errors` bag never
 * fills for it. The caller holds `organisation`/`country`/`registry`/
 * `registrationNumber`/`formNote` as its own React state (which IS `old()` —
 * a refusal leaves what was typed in the field) and reads `errors` back out
 * of `saved()`'s own answer.
 *
 * ⚠️ `proofPicker` IS A NODE, NOT A FIELD THIS FILE OWNS — Tier A has no
 * file input (`@piju/ui` has none to wrap). The web container passes a real
 * `<input type="file">`, the same split `ui/settings/ProfileView.tsx`'s own
 * `avatarPicker` uses for the identical reason (that file's docblock names
 * the pattern this one follows). Only rendered while `mayApply`, matching
 * `waiver.blade.php:61-109`'s own form gate.
 *
 * ⚠️ `onGoToApply`, NOT `goHref`. Payments' read-only mode links back to
 * General (`waiver.blade.php:112-117`'s `<a href>`); a same-app destination
 * is a callback here, never an href this component would have to intercept
 * itself — the same shape `ui/system/TextLink.tsx` already takes, and the
 * one `@piju/ui`'s own `Pressable.href` docblock says a Tier A caller must
 * not try to double as an Inertia visit.
 *
 * ⚠️ FOUR BANNER SHAPES, ONE PER `status`, MATCHING BLADE'S FOUR
 * `uk-alert-*` BRANCHES: `pending` → info, `granted` → success, `refused`/
 * `expired` → warning. `status === null` draws the plain hint instead — no
 * banner at all, exactly as `waiver.blade.php:54-58`.
 */

import React from 'react';
import { StyleSheet, Text, TextInput, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button, Notice, TextLink } from '../../system/index';
import { FieldRow } from './FieldRow';
import { SettingsHeading } from './SettingsHeading';
import { SettingsHint } from './SettingsHint';

export type WaiverStatus = 'pending' | 'granted' | 'refused' | 'expired';

export interface WaiverPanelProps {
  heading: string;
  /** A Font Awesome node from the web container. */
  icon?: React.ReactNode;

  status: WaiverStatus | null;
  /** The one finished sentence for whichever branch is live. */
  stateLine: string | null;
  /** Only set while the renewal window is open, alongside a `granted` `stateLine`. */
  renewLine: string | null;
  /** The refusal's free-text note, verbatim — shown only when `status === 'refused'`. */
  note: string | null;
  /** The "you may apply" sentence, drawn only when `status === null`. */
  hint: string;
  mayApply: boolean;
  /** `app.waiver_apply` or `app.waiver_renew`, already the right one. */
  applyLabel: string;
  /** The apply/renew submit's glyph — `fa-paper-plane` in `waiver.blade.php:106`. */
  applyIcon?: React.ReactNode;
  /** `app.waiver_personal` — shown instead of the form for a personal workspace an admin could otherwise apply from. */
  personalNote: string | null;

  /** Payments' read-only mode only — General never sets these. */
  goLabel?: string;
  onGoToApply?: () => void;

  organisation: string;
  onOrganisationChange: (next: string) => void;
  country: string;
  onCountryChange: (next: string) => void;
  registry: string;
  onRegistryChange: (next: string) => void;
  registrationNumber: string;
  onRegistrationNumberChange: (next: string) => void;
  formNote: string;
  onFormNoteChange: (next: string) => void;

  /** The proof file input — Tier B, injected by the web container. Read only while `mayApply`. */
  proofPicker: React.ReactNode;

  onSubmit: () => void;
  submitting?: boolean;
  /** This write's own field errors — `saved()`'s `errors` map, never a shared Inertia prop. */
  errors?: Record<string, string[]>;

  organisationLabel: string;
  countryLabel: string;
  registryLabel: string;
  registryPlaceholder: string;
  numberLabel: string;
  proofLabel: string;
  proofHint: string;
  noteLabel: string;

  testID?: string;
}

function firstError(errors: Record<string, string[]> | undefined, field: string): string | undefined {
  return errors?.[field]?.[0];
}

export function WaiverPanel(props: WaiverPanelProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    panel: {
      gap: 4,
    },
    form: {
      marginTop: 9.6,
      gap: 4,
    },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12.8,
    },
    half: {
      flexGrow: 1,
      flexBasis: 220,
      minWidth: 180,
    },
    input: {
      paddingVertical: 6.4,
      paddingHorizontal: 9.6,
      borderRadius: 6,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      color: tokens.ink,
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      outlineStyle: 'none',
    },
    inputError: {
      borderColor: tokens.brick,
    },
    note: {
      minHeight: 56,
      textAlignVertical: 'top',
    },
    error: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 16,
      color: tokens['brick-ink'],
    },
    actions: {
      marginTop: 4.8,
    },
    // `Notice`'s own `children` only wraps a STRING in its text style; a
    // multi-line banner (state + renew, state + refusal note) passes a node,
    // so the lines inside carry that same look here.
    noticeLine: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
    },
    successLine: {
      color: tokens['forest-ink'],
    },
    warningLine: {
      color: tokens['gold-ink'],
    },
    noteLine: {
      fontStyle: 'italic',
    },
  });

  return (
    <View style={styles.panel} testID={props.testID}>
      <SettingsHeading label={props.heading} icon={props.icon} anchor="workspace-nonprofit" />

      {props.status === 'pending' && props.stateLine !== null && <Notice tone="info">{props.stateLine}</Notice>}

      {props.status === 'granted' && props.stateLine !== null && (
        <Notice tone="success">
          <View>
            <Text style={[styles.noticeLine, styles.successLine]}>{props.stateLine}</Text>
            {props.renewLine !== null && <Text style={[styles.noticeLine, styles.successLine]}>{props.renewLine}</Text>}
          </View>
        </Notice>
      )}

      {props.status === 'refused' && props.stateLine !== null && (
        <Notice tone="warning">
          <View>
            <Text style={[styles.noticeLine, styles.warningLine]}>{props.stateLine}</Text>
            {props.note !== null && (
              <Text style={[styles.noticeLine, styles.warningLine, styles.noteLine]}>{props.note}</Text>
            )}
          </View>
        </Notice>
      )}

      {props.status === 'expired' && props.stateLine !== null && <Notice tone="warning">{props.stateLine}</Notice>}

      {props.status === null && <SettingsHint>{props.hint}</SettingsHint>}

      {props.mayApply ? (
        <View style={styles.form}>
          <View style={styles.grid}>
            <View style={styles.half}>
              <FieldRow label={props.organisationLabel}>
                <TextInput
                  defaultValue={props.organisation}
                  onChangeText={props.onOrganisationChange}
                  maxLength={191}
                  accessibilityLabel={props.organisationLabel}
                  autoComplete="organization"
                  style={[styles.input, firstError(props.errors, 'organisation_name') !== undefined && styles.inputError]}
                  editable={props.submitting !== true}
                />
              </FieldRow>
              {firstError(props.errors, 'organisation_name') !== undefined && (
                <Text style={styles.error}>{firstError(props.errors, 'organisation_name')}</Text>
              )}
            </View>

            <View style={styles.half}>
              <FieldRow label={props.countryLabel}>
                <TextInput
                  defaultValue={props.country}
                  onChangeText={props.onCountryChange}
                  maxLength={2}
                  autoCapitalize="characters"
                  autoComplete="country"
                  accessibilityLabel={props.countryLabel}
                  style={[styles.input, firstError(props.errors, 'country') !== undefined && styles.inputError]}
                  editable={props.submitting !== true}
                />
              </FieldRow>
              {firstError(props.errors, 'country') !== undefined && (
                <Text style={styles.error}>{firstError(props.errors, 'country')}</Text>
              )}
            </View>

            <View style={styles.half}>
              <FieldRow label={props.registryLabel}>
                <TextInput
                  defaultValue={props.registry}
                  onChangeText={props.onRegistryChange}
                  maxLength={191}
                  placeholder={props.registryPlaceholder}
                  // ⚠️ `placeholderTextColor` IS `--faint`, NOT `color` — see
                  // `TaskDetailView.tsx`'s own note on the same fix.
                  placeholderTextColor={tokens.faint}
                  accessibilityLabel={props.registryLabel}
                  style={[styles.input, firstError(props.errors, 'registry') !== undefined && styles.inputError]}
                  editable={props.submitting !== true}
                />
              </FieldRow>
              {firstError(props.errors, 'registry') !== undefined && (
                <Text style={styles.error}>{firstError(props.errors, 'registry')}</Text>
              )}
            </View>

            <View style={styles.half}>
              <FieldRow label={props.numberLabel}>
                <TextInput
                  defaultValue={props.registrationNumber}
                  onChangeText={props.onRegistrationNumberChange}
                  maxLength={100}
                  accessibilityLabel={props.numberLabel}
                  style={[styles.input, firstError(props.errors, 'registration_number') !== undefined && styles.inputError]}
                  editable={props.submitting !== true}
                />
              </FieldRow>
              {firstError(props.errors, 'registration_number') !== undefined && (
                <Text style={styles.error}>{firstError(props.errors, 'registration_number')}</Text>
              )}
            </View>
          </View>

          <FieldRow label={props.proofLabel} hint={props.proofHint}>
            {props.proofPicker}
          </FieldRow>
          {firstError(props.errors, 'proof') !== undefined && <Text style={styles.error}>{firstError(props.errors, 'proof')}</Text>}

          <FieldRow label={props.noteLabel}>
            <TextInput
              defaultValue={props.formNote}
              onChangeText={props.onFormNoteChange}
              maxLength={2000}
              multiline
              numberOfLines={2}
              accessibilityLabel={props.noteLabel}
              style={[styles.input, styles.note]}
              editable={props.submitting !== true}
            />
          </FieldRow>

          <View style={styles.actions}>
            <Button label={props.applyLabel} icon={props.applyIcon} onPress={props.onSubmit} tone="primary" disabled={props.submitting === true} />
          </View>
        </View>
      ) : props.personalNote !== null ? (
        <SettingsHint>{props.personalNote}</SettingsHint>
      ) : (
        props.goLabel !== undefined &&
        props.onGoToApply !== undefined && <TextLink label={props.goLabel} onPress={props.onGoToApply} />
      )}
    </View>
  );
}
