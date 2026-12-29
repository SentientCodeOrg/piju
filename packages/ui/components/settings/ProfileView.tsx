/**
 * Account › Profile: the photo, the name, the address, the language, the
 * clock, the export, and the one control that ends the account.
 *
 * ⚠️ TIER A. Draws with `@piju/ui` primitives and `useTokens()` only — see
 * `dev-docs/2026-09-05-react-settings-dialog.md` §3.4 and
 * `resources/js/ui/system/MailboxView.tsx` for the container/view split this
 * follows. The container is `resources/js/web/settings/tabs/Profile.tsx`; it
 * owns the transport, and this file owns nothing but the props it is handed.
 *
 * ⚠️ EVERY SENTENCE ARRIVES TRANSLATED. `ProfileController::show()` builds
 * `labels` with `__()`; there is no translator here and there must never be
 * one — nothing on this tab can change before the server speaks again, which
 * is the handbook's read-mostly rule (`handbook/frontend/react.md`).
 *
 * ⚠️ THREE THINGS ON THIS TAB CANNOT BE TIER A, AND THEY ARRIVE AS NODES.
 * `avatarPicker` is a real `<input type="file">` (plan §3.5), `zonePicker` is
 * a typeahead over four hundred entries (`Select` says so in its own
 * docblock), and `exportLink` is an `<a download>` the browser has to handle
 * itself — `TierAStaysPortableTest` refuses all three, and the pattern is the
 * one `UsageView` takes its `picker` by.
 *
 * ⚠️ THE DELETE CONFIRM IS A `ConfirmPanel`, NOT A MODAL, and the typed
 * address is what it hands back. The Blade drew a nested UIkit modal
 * (`profile-body.blade.php:262-288`); Tier A has no portal and no `<dialog>`,
 * so the panel reveals inline and the web container decides what that reads
 * as — `ConfirmPanel`'s own docblock states the rule. The field is typed
 * rather than ticked for the reason the Blade gives: a checkbox beside a red
 * button is ticked by whoever was going to press the red button anyway.
 *
 * ⚠️ `highlight` TONES A BLOCK; IT DOES NOT SCROLL TO ONE. Plan §8: Tier A
 * renders no `id`s and `ScrollView` exposes no ref, so scroll-to-anchor is
 * dropped and the highlight kept — a search hit opens the right tab and
 * tones the right card. `HIGHLIGHTS` is the list the rewritten
 * `SettingsIndexTest` reads back out of this file's source.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button } from '@piju/ui/components/system/Button';
import { ConfirmPanel } from '../system/ConfirmPanel';
import { Field } from '@piju/ui/components/system/Field';
import { ProfileIdentityFields } from '@piju/ui/components/settings/ProfileIdentityFields';
import { Notice } from '@piju/ui/components/system/Notice';
import { SettingsGroup } from '@piju/ui/components/settings/SettingsGroup';
import { Select, type SelectOption } from './Select';
import { Toggle } from '@piju/ui/components/settings/Toggle';

/**
 * The anchors `App\Services\TasksSettingsIndex` names for `account-profile`,
 * plus the two blocks below them that carry an id in the Blade original.
 *
 * ⚠️ EVERY INDEXED ANCHOR MUST BE IN HERE — the rewritten
 * `SettingsIndexTest::testEveryAnchorIsRenderedByItsTab` (plan §6) reads this
 * const out of the source and asserts each entry's anchor against it, in
 * place of the `assertFileExists` on the Blade the flip deletes.
 * `profile-export` and `profile-delete` are not indexed and are here anyway:
 * they are blocks this view can tone, and a list that lied about that would
 * be a list nobody could use for anything else.
 */
/** `onResendEmail`/`onCancelEmail` are optional so a caller with nothing
 *  pending owes this view no callback at all — see `ProfileViewProps`. */
function noop(): void {}

export const HIGHLIGHTS = [
  'profile-photo',
  'profile-you',
  'profile-language',
  'profile-export',
  'profile-delete',
] as const;

/** Who the reader is, as `ProfileController::show()` shapes them — never the model. */
export interface ProfilePerson {
  fullName: string;
  email: string;
  username: string;
  language: string;
  timezone: string;
  /** The standing "follow the device without asking" preference — `TimezoneBanner.tsx`'s other reader. */
  timezoneAuto: boolean;
  /** `monday|sunday|saturday` — dev-docs/2026-09-25-week-start-and-time-format.md §7 P1. */
  weekStart: string;
  /** `auto|24h|12h`. `auto` is a real, round-tripped answer, not the clock it resolves to. */
  timeFormat: string;
  /** Quick add offers the reader's own finished tasks while they type. Absent on the server means on. */
  quickAddSuggestions: boolean;
  /** Whether the reader has allowed their text to go to Anthropic (`App\Services\Ai\AiConsent`). Absent: no row is drawn. */
  aiConsent?: boolean;
  emailVerified: boolean;
  /** The line beside the picture: the name, or the address when there is none. */
  displayName: string;
}

/**
 * The identity form's own fields, named as the POST names them.
 *
 * ⚠️ A `type`, NOT AN `interface`, AND THAT IS LOAD-BEARING.
 * `useSettingsForm<T extends Record<string, unknown>>` is what the container
 * parameterises with this, and TypeScript gives an object-literal TYPE an
 * implicit index signature while an INTERFACE gets none — so the identical
 * shape written as an interface fails that constraint. The alternative,
 * declaring an index signature here, would widen `keyof` to `string` and
 * take the per-field typing off `errors` and `onChange`, which is the whole
 * value of naming the five fields.
 */
export type ProfileFormValues = {
  full_name: string;
  email: string;
  username: string;
  language_preference: string;
  timezone: string;
  /** POSTed as `timezone_auto`; the field `TimezoneBanner.tsx` reads back as `chrome.timezone.auto`. */
  timezone_auto: boolean;
  /** `monday|sunday|saturday` — see `ProfilePerson.weekStart`. */
  week_start: string;
  /** `auto|24h|12h` — see `ProfilePerson.timeFormat`. */
  time_format: string;
  /** POSTed as `quick_add_suggestions`. */
  quick_add_suggestions: boolean;
};

export interface ProfileLabels {
  photo: string;
  photoUpload: string;
  photoRemove: string;
  photoHint: string;
  you: string;
  fullName: string;
  email: string;
  emailHint: string;
  username: string;
  usernameHint: string;
  /**
   * `profile.username_change` and `profile.username_none`.
   *
   * ⚠️ THE HANDLE IS BEHIND ONE DELIBERATE PRESS ON BOTH CLIENTS. It is an
   * address other people type, not a label, so it does not sit open to a
   * stray tap — and the two words that gate it were added to the shared
   * component for the phone and then not sent from here, which type-checked
   * as an error and would have drawn a button with no name.
   */
  usernameChange: string;
  usernameNone: string;
  language: string;
  languageHint: string;
  timezone: string;
  timezoneHint: string;
  timezoneSearch: string;
  timezoneDefault: string;
  /**
   * `profile.timezone_in_effect`, finished by `ProfileController::show()` —
   * "Right now that is Europe/Rome (UTC+02:00), where it is 14:05."
   *
   * ⚠️ THE ZONE ACTUALLY ANSWERING, NOT THE ONE IN THE FIELD. The picker's
   * first option is `timezoneDefault` ("use the workspace's own"), and a
   * reader sitting on it — very nearly everybody, because the column shipped
   * empty — is told the product will decide and never told what it decided.
   * `App\Contracts\HostClock` falls back through `users.timezone` then
   * `piju.timezone`, exactly as every date they are shown does, so this is
   * the same answer their boards are drawn with.
   *
   * ⚠️ AND IT CARRIES THE CURRENT TIME BECAUSE A NAME ALONE PROVES NOTHING.
   * Two cities share a name and half a planet; a clock beside it is how
   * somebody who picked the wrong Portland finds out.
   */
  timezoneInEffect: string;
  /** "Update my time zone automatically" — the toggle under the zone picker. */
  timezoneAuto: string;
  timezoneAutoHint: string;
  /** `profile.week_start`. */
  weekStart: string;
  /** `profile.week_start_hint` — D13's own sentence, said once. */
  weekStartHint: string;
  /** `profile.time_format`. */
  timeFormat: string;
  /** `profile.time_format_hint`. */
  timeFormatHint: string;
  /** `profile.quick_add_suggestions` and its hint. */
  quickAddSuggestions: string;
  quickAddSuggestionsHint: string;
  /** `profile.ai_consent` and its three sentences — the row is drawn only with all of them and `onWithdrawAiConsent`. */
  aiConsent?: string;
  aiConsentOn?: string;
  aiConsentOff?: string;
  aiConsentWithdraw?: string;
  save: string;
  /** The button on the pending-change notice — see `pendingEmail` below. */
  emailPendingResend: string;
  /** The other button on that same notice. */
  emailPendingCancel: string;
  exportTitle: string;
  exportBody: string;
  exportButton: string;
  deleteTitle: string;
  deleteBody: string;
  deleteWarning: string;
  deleteConfirm: string;
  deleteGo: string;
  cancel: string;
}

/**
 * An address change awaiting confirmation at the NEW address —
 * `ProfileController::show()`'s `pendingEmail`, already finished with `__()`.
 * `null`/absent means no change is in flight; `email` is carried alongside
 * the already-built `notice` only so the container can key its draft state
 * off it without re-parsing the sentence.
 */
export interface PendingEmailChange {
  email: string;
  notice: string;
}

export interface ProfileViewProps {
  person: ProfilePerson;
  labels: ProfileLabels;
  locales: SelectOption[];
  /** `monday|sunday|saturday`, in the order the screen draws them. */
  weekStarts: SelectOption[];
  /** `auto|24h|12h`, in the order the screen draws them. */
  timeFormats: SelectOption[];

  values: ProfileFormValues;
  errors: Partial<Record<keyof ProfileFormValues, string>>;
  /**
   * ⚠️ GENERIC OVER `ProfileFormValues`, NOT STRING-ONLY — `timezone_auto` is
   * a boolean sitting beside four string fields. `AppearanceView.tsx`'s own
   * `onChange` is the same shape for the same reason (`mute_colours` and
   * `reduce_motion` beside `theme`/`accent`/`density`); the container wires
   * it the same way, with its own explicitly generic function rather than a
   * plain arrow — see `Profile.tsx`.
   */
  onChange: <K extends keyof ProfileFormValues>(field: K, value: ProfileFormValues[K]) => void;
  onSave: () => void;
  saving: boolean;

  /** Takes the Anthropic consent back at once (GDPR Art. 7(3)) — its own write, not part of Save. */
  onWithdrawAiConsent?: () => void;

  /**
   * A change already asked for, waiting on the new address — plan §3.5. The
   * account still signs in with `person.email`, unchanged, while this is set;
   * absent means nothing is in flight. Kept separate from the identity form's
   * own `values.email` because the two answer different questions: one is
   * what the FIELD currently reads, the other is what the account is
   * currently waiting to become.
   */
  pendingEmail?: PendingEmailChange;
  onResendEmail?: () => void;
  onCancelEmail?: () => void;
  resendingEmail?: boolean;
  cancelingEmail?: boolean;

  /**
   * Offline: the sentence that says why the photo and the identity group
   * (name, handle, address) cannot be changed. When present those groups draw
   * greyed at half opacity (`data-locked`), the name and handle as plain lines (no
   * input to reach), and the host hands inert nodes for the Tier B parts.
   */
  identityLocked?: string;

  /** The `<input type="file">` and the picture it opens — Tier B. */
  avatarPicker: React.ReactNode;
  /** The button that opens that same input from beside it — Tier B. */
  avatarUpload: React.ReactNode;
  /** The four-hundred-entry typeahead — Tier B. */
  zonePicker: React.ReactNode;
  /**
   * Given, drawn IN PLACE OF the address field — a host that changes the
   * address elsewhere (the desktop sends it to the browser) — Tier B.
   */
  emailLink?: React.ReactNode;
  /** `<a href="/export/personal" download>` — Tier B. */
  exportLink: React.ReactNode;

  hasAvatar: boolean;
  onRemoveAvatar: () => void;
  avatarError?: string;

  /**
   * The Blade's `@if ($errors->any())` alert at the top of the body
   * (`profile-body.blade.php:18-26`). It is filled by the two writes that
   * still redirect back with an error bag when JavaScript is not driving —
   * a refused photo and a refused account deletion.
   */
  notices?: string[];

  deleteOpen: boolean;
  onDeleteOpen: () => void;
  onDeleteCancel: () => void;
  onDelete: (typed: string) => void;
  deleteError?: string;

  /** One of `HIGHLIGHTS`, or absent — see the file's own docblock. */
  highlight?: string;
}

export function ProfileView(props: ProfileViewProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    page: {
      gap: 18,
    },
    // ⚠️ A RING AROUND THE CARD, NOT A BACKGROUND ON IT. `SettingsGroup`
    // paints its own surface; toning that would fight the card's own colour
    // in dark mode, where `accent-tint` is not a tint of the page at all.
    toned: {
      padding: 4,
      margin: -4,
      borderRadius: 16,
      borderWidth: 2,
      borderStyle: 'solid',
      borderColor: tokens.accent,
      backgroundColor: tokens['accent-tint'],
    },
    avatarRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 16,
    },
    avatarSide: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 200,
      gap: 6,
    },
    avatarName: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      fontWeight: 700,
      color: tokens.ink,
    },
    hint: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      color: tokens.muted,
      lineHeight: 17,
    },
    buttons: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
      marginBlockStart: 4,
    },
    pendingEmail: {
      flex: 1,
      gap: 8,
    },
    error: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens['brick-ink'],
    },
    saveRow: {
      flexDirection: 'row',
    },
    locked: {
      opacity: 0.5,
    },
    line: {
      fontFamily: tokens['font-sans'],
      fontSize: 15,
      color: tokens.ink,
    },
  });

  const locked = props.identityLocked !== undefined;
  /**
   * The identity groups, greyed and out of the keyboard's reach while locked.
   * `aria-disabled` tells a screen reader it is unavailable; `data-locked` is the test hook.
   * The real guard is that nothing focusable is drawn inside.
   */
  const identity = (children: React.ReactNode): React.ReactElement => locked
    ? <View aria-disabled dataSet={{ locked: 'true' }} pointerEvents="none" style={styles.locked}>{children}</View>
    : <>{children}</>;

  /** One card, toned when the search hit named it. */
  const block = (anchor: string, children: React.ReactNode): React.ReactElement => (
    <View style={props.highlight === anchor ? styles.toned : undefined} testID={`profile-block-${anchor}`}>
      {children}
    </View>
  );

  return (
    <View style={styles.page} testID="account-profile">
      {(props.notices ?? []).length > 0 && (
        <Notice tone="danger" testID="account-profile-notices">
          <View>
            {(props.notices ?? []).map((message) => (
              <Text key={message} style={styles.error}>
                {message}
              </Text>
            ))}
          </View>
        </Notice>
      )}

      {locked && <Text role="status" style={styles.hint} testID="account-profile-identity-locked">{props.identityLocked}</Text>}

      {/* ---------------------------------------------------------- photo */}
      {block(
        'profile-photo',
        identity(<SettingsGroup title={props.labels.photo} testID="account-profile-photo">
          <View style={styles.avatarRow}>
            {props.avatarPicker}

            <View style={styles.avatarSide}>
              <Text style={styles.avatarName}>{props.person.displayName}</Text>
              <Text style={styles.hint}>{props.labels.photoHint}</Text>

              {/* ⚠️ BOTH BUTTONS ON ONE ROW, AND THE REMOVE ONE ONLY WHEN
                  THERE IS SOMETHING TO REMOVE — `profile-body.blade.php:74-88`,
                  where the remove button sat inside `@if ($avatarUrl)`. */}
              <View style={styles.buttons}>
                {props.avatarUpload}

                {props.hasAvatar && (
                  <Button
                    label={props.labels.photoRemove}
                    tone="ghost"
                    onPress={props.onRemoveAvatar}
                    testID="account-profile-photo-remove"
                  />
                )}
              </View>

              {props.avatarError !== undefined && (
                <Text style={styles.error} testID="account-profile-photo-error">
                  {props.avatarError}
                </Text>
              )}
            </View>
          </View>
        </SettingsGroup>)
      )}

      {/* ------------------------------------------------------------ who */}
      {block(
        'profile-you',
        <SettingsGroup title={props.labels.you} testID="account-profile-you">
          {identity(<>
          {locked && <>
            <Text style={styles.hint}>{props.labels.fullName}</Text>
            <Text style={styles.line} testID="account-profile-full-name-locked">{props.values.full_name}</Text>
            {props.emailLink}
            <Text style={styles.hint}>{props.labels.username}</Text>
            <Text style={styles.line} testID="account-profile-username-locked">{props.values.username === '' ? props.labels.usernameNone : props.values.username}</Text>
          </>}
          {!locked && <ProfileIdentityFields
            name={props.values.full_name} username={props.values.username}
            labels={{
              name: props.labels.fullName, username: props.labels.username, usernameHint: props.labels.usernameHint,
              usernameChange: props.labels.usernameChange, usernameNone: props.labels.usernameNone,
            }}
            errors={{ name: props.errors.full_name, username: props.errors.username }}
            onName={(next) => props.onChange('full_name', next)}
            onUsername={(next) => props.onChange('username', next)}
          >

          {props.emailLink ?? <Field
            label={props.labels.email}
            defaultValue={props.values.email}
            maxLength={191}
            inputMode="email"
            hint={props.labels.emailHint}
            error={props.errors.email}
            onChangeText={(next) => props.onChange('email', next)}
            testID="account-profile-email"
          />}

          {/* ⚠️ THIS ACCOUNT KEEPS SIGNING IN WITH THE ADDRESS ABOVE UNTIL
              THE LINK IS OPENED — plan §3.5. `notice` already names the new
              address; nothing here builds a sentence out of a bare string. */}
          {props.pendingEmail !== undefined && (
            <Notice tone="info" testID="account-profile-email-pending">
              <View style={styles.pendingEmail}>
                <Text style={styles.hint}>{props.pendingEmail.notice}</Text>
                <View style={styles.buttons}>
                  <Button
                    label={props.labels.emailPendingResend}
                    tone="ghost"
                    onPress={props.onResendEmail ?? noop}
                    disabled={props.resendingEmail}
                    testID="account-profile-email-pending-resend"
                  />
                  <Button
                    label={props.labels.emailPendingCancel}
                    tone="ghost"
                    onPress={props.onCancelEmail ?? noop}
                    disabled={props.cancelingEmail}
                    testID="account-profile-email-pending-cancel"
                  />
                </View>
              </View>
            </Notice>
          )}

          </ProfileIdentityFields>}
          </>)}

          {/* ⚠️ THE LANGUAGE BLOCK IS TONED ON ITS OWN, because the settings
              index names `profile-language` as an anchor of its own inside
              this card — it is the entrance somebody who typed "language"
              is sent to, and toning the whole card would say nothing about
              which of four fields they meant. */}
          <View
            style={props.highlight === 'profile-language' ? styles.toned : undefined}
            testID="profile-block-profile-language"
          >
            <Select
              label={props.labels.language}
              value={props.values.language_preference}
              options={props.locales}
              hint={props.labels.languageHint}
              error={props.errors.language_preference}
              onChange={(next) => props.onChange('language_preference', next)}
              testID="account-profile-language"
            />
          </View>

          {props.zonePicker}

          {/* ⚠️ UNDER THE PICKER, NOT INSIDE ITS HINT. `timezoneHint` is the
              Tier B control's own and says what the field DOES; this says
              what the product is doing right now, and it is true whether or
              not the field holds anything. The muted `hint` style is the
              same one every other explanatory line on this tab wears. */}
          <Text style={styles.hint} testID="account-profile-timezone-in-effect">
            {props.labels.timezoneInEffect}
          </Text>

          {props.errors.timezone !== undefined && (
            <Text style={styles.error} testID="account-profile-timezone-error">
              {props.errors.timezone}
            </Text>
          )}

          <Toggle
            label={props.labels.timezoneAuto}
            hint={props.labels.timezoneAutoHint}
            value={props.values.timezone_auto}
            onChange={(next) => props.onChange('timezone_auto', next)}
            error={props.errors.timezone_auto}
            testID="account-profile-timezone-auto"
          />

          {/* ⚠️ WEEK START AND TIME FORMAT, TOGETHER — D13's hint is on the
              first field and applies to both; splitting them onto separate
              cards would separate a sentence from half of what it describes. */}
          <Select
            label={props.labels.weekStart}
            value={props.values.week_start}
            options={props.weekStarts}
            hint={props.labels.weekStartHint}
            error={props.errors.week_start}
            onChange={(next) => props.onChange('week_start', next)}
            testID="account-profile-week-start"
          />

          <Select
            label={props.labels.timeFormat}
            value={props.values.time_format}
            options={props.timeFormats}
            hint={props.labels.timeFormatHint}
            error={props.errors.time_format}
            onChange={(next) => props.onChange('time_format', next)}
            testID="account-profile-time-format"
          />

          <Toggle
            label={props.labels.quickAddSuggestions}
            hint={props.labels.quickAddSuggestionsHint}
            value={props.values.quick_add_suggestions}
            onChange={(next) => props.onChange('quick_add_suggestions', next)}
            error={props.errors.quick_add_suggestions}
            testID="account-profile-quick-add-suggestions"
          />

          <View style={styles.saveRow}>
            <Button
              label={props.labels.save}
              onPress={props.onSave}
              disabled={props.saving}
              testID="account-profile-save"
            />
          </View>
        </SettingsGroup>
      )}

      {/* ------------------------------------------------------- AI consent */}
      {props.labels.aiConsent !== undefined && props.onWithdrawAiConsent !== undefined && (
        <SettingsGroup title={props.labels.aiConsent} testID="account-profile-ai-consent">
          <Text style={styles.hint}>{props.person.aiConsent === true ? props.labels.aiConsentOn : props.labels.aiConsentOff}</Text>
          {props.person.aiConsent === true && (
            <View style={styles.saveRow}>
              <Button
                label={props.labels.aiConsentWithdraw ?? ''}
                tone="ghost"
                onPress={props.onWithdrawAiConsent}
                testID="account-profile-ai-consent-withdraw"
              />
            </View>
          )}
        </SettingsGroup>
      )}

      {/* --------------------------------------------------------- export */}
      {block(
        'profile-export',
        <SettingsGroup title={props.labels.exportTitle} testID="account-profile-export">
          <Text style={styles.hint}>{props.labels.exportBody}</Text>
          {props.exportLink}
        </SettingsGroup>
      )}

      {/* ---------------------------------------------------- danger zone */}
      {block(
        'profile-delete',
        <SettingsGroup title={props.labels.deleteTitle} testID="account-profile-delete">
          <Text style={styles.hint}>{props.labels.deleteBody}</Text>

          {!props.deleteOpen && (
            <View style={styles.buttons}>
              <Button
                label={props.labels.deleteTitle}
                tone="danger"
                onPress={props.onDeleteOpen}
                testID="account-profile-delete-open"
              />
            </View>
          )}

          <ConfirmPanel
            open={props.deleteOpen}
            title={props.labels.deleteTitle}
            body={props.labels.deleteWarning}
            note={props.deleteError}
            typedLabel={props.labels.deleteConfirm}
            confirmLabel={props.labels.deleteGo}
            cancelLabel={props.labels.cancel}
            danger
            onConfirm={props.onDelete}
            onCancel={props.onDeleteCancel}
            testID="account-profile-delete-confirm"
          />
        </SettingsGroup>
      )}
    </View>
  );
}
