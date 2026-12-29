/**
 * The Share pane — publish the board read-only to the web, lock it with a
 * passphrase, regenerate or revoke the address. The React reading of
 * `space-settings-body.blade.php:518-685` and of
 * `resources/js/app/space-publish.js` in full (checklist items 49-53).
 *
 * ⚠️ AMENDMENT 1: `show_assignees`, `show_completed` AND `clear_passphrase`
 * ARE SWITCHES, NOT CHECKBOXES — the user asked for this on 2026-09-07, and
 * it overrides contract v2 §4.1's "not reused, deliberately: `Toggle`" for
 * these three controls only. Built with `@piju/ui`'s `Switch` directly
 * (never the full `Toggle` wrapper, whose built-in label/hint/error row does
 * not fit three controls that sit at different points in this form),
 * matching the idiom `SectionsPane.tsx` already uses for its own "Done
 * section" switch — a `Switch` and a sibling, pressable label, never a
 * `Pressable` wrapping the `Switch` (which would double-fire on one touch,
 * `Toggle.tsx`'s own docblock explains why). Unlike `SectionsPane.tsx`'s own
 * switch, these three ARE told the accent via `switchColours()` (imported,
 * not reimplemented, from `../../settings/Toggle`) — omitting it draws
 * react-native-web's default blue rather than the product's, which is
 * exactly the gap `switchColours`'s own docblock and its `Toggle.test.tsx`
 * exist to close.
 *
 * ⚠️ AND THE THREE LABELS ARE PRESSABLE, because Blade's are inside the
 * `<label>` that wraps the box (body `:601-603`, `:611-613`, `:646-649`) and
 * the words are ~250px of a 24px control's row. `ui/settings/Toggle.tsx:118-131`
 * is the idiom: a SIBLING `Pressable` around the label text calling the same
 * handler, never a wrapper around the `Switch` itself.
 *
 * ⚠️ THE ADDRESS FIELD CANNOT BE MADE GENUINELY READ-ONLY. `@piju/ui`'s
 * `TextInputProps` has no `editable`/`readOnly` prop at all (checked against
 * `packages/ui/primitives.tsx` before writing this) — Blade's `readonly`
 * attribute has no Tier A equivalent yet. This file renders the address with
 * no `onChangeText` at all, so a keystroke changes nothing that is read back
 * anywhere, but the field is not disabled and a reader COULD type into it
 * and see the edit sit there until something else causes the field to
 * remount. Recorded as a gap for whoever next touches `packages/ui/
 * primitives.tsx`, not fixed here.
 *
 * ⚠️ `urlDomId` IS A PROP, NOT A LITERAL — the container calls
 * `document.getElementById(urlDomId)?.select()` for the copy button (§4.2),
 * so this file sets it as the address `TextInput`'s own `id` rather than
 * hard-coding `tasks-publish-url` twice in two files.
 *
 * ⚠️ THE PASSPHRASE FIELD CLEARS ON EVERY SAVE ATTEMPT, SUCCESS OR REFUSAL
 * — checklist item 50, "clears the typed passphrase box either way." A
 * `TextInput` is uncontrolled, so changing `draft.passphrase` back to `''`
 * after a save does not, by itself, touch what an already-mounted `<input>`
 * is showing; `passphraseResetKey` is the same remount escape hatch
 * `CalendarFeedsView.tsx`'s create form and `SecurityView.tsx`'s password
 * fields already use for exactly this reason.
 *
 * ⚠️ THE SAVE BUTTON'S LABEL, THE ADDRESS BLOCK, THE DANGER ZONE AND THE LOCK
 * SENTENCE ARE ALL READ STRAIGHT OFF `publication`, NEVER LOCAL STATE — this
 * file draws whatever the container hands it and reports nothing back except
 * through the five callbacks below, so a REPAINT (§2.4 of the contract) is
 * simply this component re-rendering with a new `publication` prop.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { useCoarsePointer } from './pointer';
import { useSpaceSettingsPhone } from './phone';
import { switchColours } from '@piju/ui/components/settings/Toggle';
import { Field } from '@piju/ui/components/system/Field';
import { Notice } from '@piju/ui/components/system/Notice';
import { Select } from '../../settings/Select';
import type { Option, Publication, ShareText, SpaceSettingsCaps } from './types';

export interface ShareDraft {
  view: string;
  title: string;
  showAssignees: boolean;
  showCompleted: boolean;
  passphrase: string;
  clearPassphrase: boolean;
}

export interface SharePaneProps {
  publication: Publication | null;
  views: Option[];
  draft: ShareDraft;
  /** True while a save/regenerate/revoke request is in flight — disables the three action buttons so a second press cannot race the first. */
  busy: boolean;
  text: ShareText;
  /** `$space->name` — not a lang key, the board's own name (§2.2). */
  titlePlaceholder: string;
  caps: SpaceSettingsCaps;
  /** The address input's own DOM id; the container `.select()`s it by id for the copy button. */
  urlDomId: string;
  /** Bumped by the container after every save attempt — see this file's own docblock. */
  passphraseResetKey?: number;
  icon: (glyph: string) => React.ReactNode;
  onDraft: (patch: Partial<ShareDraft>) => void;
  onSave: () => void;
  onCopy: () => void;
  onRegenerate: () => void;
  onRevoke: () => void;
  /**
   * A published board whose `url` this host was not handed — the desktop's
   * bearer read withholds it (a standing read key; publish and regenerate
   * answer it once). Drawn in the address's place: one press that shows it
   * where the reader is signed in. Absent, or with a `url` in hand: the address.
   */
  addressElsewhere?: { label: string; onPress: () => void };
  /** A host with no `href` (the phone): the Open press hands it the address. Absent: `href`, as on the web. */
  onOpenLink?: (url: string) => void;
  testID?: string;
}

export function SharePane(props: SharePaneProps): React.ReactElement {
  const tokens = useTokens();
  const coarse = useCoarsePointer();
  const phone = useSpaceSettingsPhone() !== null;
  const published = props.publication !== null;
  const locked = props.publication?.locked ?? false;
  const [hoveredCopy, setHoveredCopy] = useState(false);
  const [hoveredOpen, setHoveredOpen] = useState(false);
  const [hoveredSave, setHoveredSave] = useState(false);
  const [hoveredRegenerate, setHoveredRegenerate] = useState(false);
  const [hoveredRevoke, setHoveredRevoke] = useState(false);

  const styles = StyleSheet.create({
    // ⚠️ ALWAYS `display: 'none'` — see `FieldsPane.tsx`'s own docblock on
    // `app.css:18202`'s `.is-tabbed …  .tasks-team-heading` rule, which this
    // page's permanently-tabbed state (checklist item 21) makes unconditional.
    heading: {
      display: 'none',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      fontFamily: tokens['font-sans'],
      fontSize: 15.2,
      lineHeight: 20,
      fontWeight: 700,
      color: tokens.ink,
    },
    hint: {
      fontFamily: tokens['font-sans'],
      marginTop: 4,
      fontSize: 13,
      lineHeight: 18,
      color: tokens.muted,
    },
    notice: {
      marginTop: 9.6,
    },
    stack: {
      marginTop: 12.8,
      gap: 12.8,
    },
    addressBlock: {
      gap: 6,
    },
    addressLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      fontWeight: 600,
      color: tokens.muted,
    },
    addressRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 7.2,
    },
    addressInput: {
      minWidth: 200,
      flexGrow: 1,
      // ⚠️ 30px WITH A MOUSE, 40 ON A THUMB. `.uk-form-small`'s own height is
      // 30 and `app.css:11276-11277` grows it inside `.tasks-shell` under
      // `@media (pointer: coarse)` alone — see `./pointer`.
      minHeight: coarse ? 40 : 30,
      paddingVertical: 6,
      paddingHorizontal: 8,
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
    seen: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
    },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
    },
    // The phone's (iOS) order: the words, then the switch at the end. Reversed
    // here rather than re-ordered, so every other host keeps its markup.
    switchRowPhone: {
      flexDirection: 'row-reverse',
      alignItems: 'center',
    },
    switchLabelPhone: {
      flexGrow: 1,
      flexShrink: 1,
    },
    hidden: {
      display: 'none',
    },
    switchArea: {
      flexGrow: 1,
      flexShrink: 1,
      gap: 4,
    },
    switchLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      fontWeight: 600,
      color: tokens.ink,
    },
    switchHint: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 16,
      color: tokens.muted,
    },
    lockState: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
    },
    saveRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 8,
    },
    // `.nl-btn-primary.nl-btn-sm`.
    primaryButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      // `.nl-btn-sm`'s 40px target is `@media (pointer: coarse)` only
      // (`app.css:11257/11275-11277`); with a mouse the padding is the height.
      // See `./pointer`.
      minHeight: coarse ? 40 : undefined,
      paddingVertical: 7,
      paddingHorizontal: 13,
      borderRadius: 8,
      backgroundColor: tokens.accent,
    },
    primaryButtonDisabled: {
      opacity: 0.5,
    },
    // `.nl-btn-primary:hover` (`dispatch-shell.css:222-227`) — a darker fill;
    // the text stays `--on-accent` either way, so no text hover twin is
    // needed. `translateY(-1px)` has no portable spelling (`Style` admits no
    // array) and is dropped.
    primaryButtonHovered: {
      backgroundColor: tokens['accent-deep'],
    },
    primaryButtonText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: 700,
      lineHeight: 16.4,
      color: tokens['on-accent'],
    },
    // `.nl-btn-ghost.nl-btn-sm`.
    ghostButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      // `.nl-btn-sm`'s 40px target is `@media (pointer: coarse)` only
      // (`app.css:11257/11275-11277`); with a mouse the padding is the height.
      // See `./pointer`.
      minHeight: coarse ? 40 : undefined,
      paddingVertical: 7,
      paddingHorizontal: 13,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
    },
    // `.nl-btn-ghost:hover` (`dispatch-shell.css:249`) — border colour; the
    // rule's own `color: var(--ink)` is a no-op here because `ghostButtonText`
    // already rests at `tokens.ink` rather than Blade's resting `--ink-soft`
    // (a pre-existing gap in this file, out of scope for a hover fix), and
    // `translateY(-1px)` has no portable spelling and is dropped — the same
    // reasoning `SpacePane.tsx`'s own ghost button records.
    ghostButtonHovered: {
      borderColor: tokens.faint,
    },
    ghostButtonText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: 700,
      lineHeight: 16.4,
      color: tokens.ink,
    },
    // `.tasks-space-danger`/`-heading` (app.css:18279-18297).
    danger: {
      marginTop: 16,
      padding: 12.8,
      borderRadius: 10,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['brick-tint'],
      backgroundColor: tokens['brick-tint'],
    },
    dangerHeading: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      marginBottom: 4.8,
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      fontWeight: 800,
      letterSpacing: 1,
      textTransform: 'uppercase',
      color: tokens.brick,
    },
    dangerHint: {
      marginBottom: 8.8,
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      color: tokens.muted,
    },
    dangerRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    // `.nl-btn-danger.nl-btn-sm`.
    dangerButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      // `.nl-btn-sm`'s 40px target is `@media (pointer: coarse)` only
      // (`app.css:11257/11275-11277`); with a mouse the padding is the height.
      // See `./pointer`.
      minHeight: coarse ? 40 : undefined,
      paddingVertical: 7,
      paddingHorizontal: 13,
      borderRadius: 8,
      backgroundColor: tokens.brick,
    },
    // `.nl-btn-danger:hover` (`dispatch-shell.css:...`) — a darker fill;
    // `brick-ink` is this product's own deeper red, the same substitution
    // `dangerButton` above already makes for the rule's `var(--danger)`
    // literal (no such token exists in this app). Text stays `--on-accent`.
    dangerButtonHovered: {
      backgroundColor: tokens['brick-ink'],
    },
    dangerButtonText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: 700,
      lineHeight: 16.4,
      color: tokens['on-accent'],
    },
  });

  const passphraseKey =
    props.passphraseResetKey === undefined ? 'share-passphrase' : `share-passphrase-${props.passphraseResetKey}`;

  return (
    <View testID={props.testID}>
      {/* Phone: the bar names the page, with its icon — no lone icon over the copy. */}
      {phone ? null : (
        <Text role="heading" aria-level={2} style={styles.heading}>
          {props.icon('fa-globe')}
          {props.text.heading}
        </Text>
      )}
      <Text style={styles.hint}>{props.text.hint}</Text>

      <View style={styles.notice}>
        <Notice tone="warning" icon={props.icon('fa-key')}>
          {props.text.securityNote}
        </Notice>
      </View>

      <View style={styles.stack}>
        {published && (
          <View style={styles.addressBlock} testID={props.testID === undefined ? undefined : `${props.testID}-address`}>
            <Text style={styles.addressLabel}>{props.text.addressLabel}</Text>

            {props.addressElsewhere !== undefined && !props.publication?.url ? (
              <View style={styles.addressRow}>
                <Pressable
                  role="button"
                  id={props.urlDomId}
                  accessibilityLabel={props.addressElsewhere.label}
                  style={[styles.ghostButton, hoveredOpen && styles.ghostButtonHovered]}
                  onPress={props.addressElsewhere.onPress}
                  onHoverIn={() => setHoveredOpen(true)}
                  onHoverOut={() => setHoveredOpen(false)}
                  testID={props.testID === undefined ? undefined : `${props.testID}-elsewhere`}
                >
                  <Text style={styles.ghostButtonText}>
                    {props.icon('fa-arrow-up-right-from-square')}
                    {props.addressElsewhere.label}
                  </Text>
                </Pressable>
              </View>
            ) : (
            <View style={styles.addressRow}>
              {/*
                ⚠️ `key` ON THE ADDRESS, AND IT IS WHAT KEEPS "RE-ISSUE" HONEST.
                `TextInput` is uncontrolled (`defaultValue`), and the container's
                regenerate path REPAINTS in place — `setPublication(repainted(…))`,
                never a reload — so without a key that changes with the address
                this box goes on showing the REVOKED link while Copy and Open
                already carry the new one, and a reader who selects the box by
                hand hands out a dead address. `space-publish.js:128` writes
                `url.value = publication.url` for exactly this reason; a key is
                the same act in the idiom this package has.
              */}
              <TextInput
                key={props.publication?.url ?? ''}
                id={props.urlDomId}
                defaultValue={props.publication?.url ?? ''}
                accessibilityLabel={props.text.addressLabel}
                style={styles.addressInput}
                testID={props.testID === undefined ? undefined : `${props.testID}-url`}
              />

              <Pressable
                role="button"
                accessibilityLabel={props.text.copy}
                style={[styles.ghostButton, hoveredCopy && styles.ghostButtonHovered]}
                onPress={props.onCopy}
                onHoverIn={() => setHoveredCopy(true)}
                onHoverOut={() => setHoveredCopy(false)}
                testID={props.testID === undefined ? undefined : `${props.testID}-copy`}
              >
                <Text style={styles.ghostButtonText}>
                  {props.icon('fa-copy')}
                  {props.text.copy}
                </Text>
              </Pressable>

              <Pressable
                role="link"
                href={props.onOpenLink === undefined ? props.publication?.url : undefined}
                hrefAttrs={props.onOpenLink === undefined ? { target: '_blank', rel: 'noopener noreferrer' } : undefined}
                onPress={props.onOpenLink === undefined ? undefined : () => props.onOpenLink?.(props.publication?.url ?? '')}
                accessibilityLabel={props.text.open}
                style={[styles.ghostButton, hoveredOpen && styles.ghostButtonHovered]}
                onHoverIn={() => setHoveredOpen(true)}
                onHoverOut={() => setHoveredOpen(false)}
                testID={props.testID === undefined ? undefined : `${props.testID}-open`}
              >
                <Text style={styles.ghostButtonText}>
                  {props.icon('fa-arrow-up-right-from-square')}
                  {props.text.open}
                </Text>
              </Pressable>
            </View>
            )}

            <Text style={styles.seen}>{props.publication?.seen}</Text>
          </View>
        )}

        <Select
          label={props.text.viewLabel}
          value={props.draft.view}
          options={props.views}
          hint={props.text.viewHint}
          onChange={(next) => props.onDraft({ view: next })}
          testID={props.testID === undefined ? undefined : `${props.testID}-view`}
        />

        <Field
          label={props.text.titleLabel}
          defaultValue={props.draft.title}
          placeholder={props.titlePlaceholder}
          hint={props.text.titleHint}
          maxLength={props.caps.publishTitle}
          onChangeText={(next) => props.onDraft({ title: next })}
          testID={props.testID === undefined ? undefined : `${props.testID}-title`}
        />

        <View style={[styles.switchRow, phone && styles.switchRowPhone]}>
          <Switch
            value={props.draft.showAssignees}
            onValueChange={(next) => props.onDraft({ showAssignees: next })}
            accessibilityLabel={props.text.showAssignees}
            testID={props.testID === undefined ? undefined : `${props.testID}-show-assignees`}
            {...switchColours(tokens, undefined)}
          />
          <Pressable
            // Phone: the switch (drawn right, read first) carries the name — the label is not a second element.
            aria-hidden={phone || undefined}
            accessibilityLabel={props.text.showAssignees}
            style={[styles.switchArea, phone && styles.switchLabelPhone]}
            onPress={() => props.onDraft({ showAssignees: !props.draft.showAssignees })}
            testID={props.testID === undefined ? undefined : `${props.testID}-show-assignees-label`}
          >
            <Text style={styles.switchLabel}>{props.text.showAssignees}</Text>
            <Text style={styles.switchHint}>{props.text.showAssigneesHint}</Text>
          </Pressable>
        </View>

        <View style={[styles.switchRow, phone && styles.switchRowPhone]}>
          <Switch
            value={props.draft.showCompleted}
            onValueChange={(next) => props.onDraft({ showCompleted: next })}
            accessibilityLabel={props.text.showCompleted}
            testID={props.testID === undefined ? undefined : `${props.testID}-show-completed`}
            {...switchColours(tokens, undefined)}
          />
          <Pressable
            // Phone: the switch (drawn right, read first) carries the name — the label is not a second element.
            aria-hidden={phone || undefined}
            accessibilityLabel={props.text.showCompleted}
            onPress={() => props.onDraft({ showCompleted: !props.draft.showCompleted })}
            style={phone ? styles.switchLabelPhone : undefined}
            testID={props.testID === undefined ? undefined : `${props.testID}-show-completed-label`}
          >
            <Text style={styles.switchLabel}>{props.text.showCompleted}</Text>
          </Pressable>
        </View>

        <Field
          key={passphraseKey}
          label={props.text.passphraseLabel}
          defaultValue=""
          placeholder={props.text.passphrasePlaceholder}
          secure
          autoComplete="new-password"
          onChangeText={(next) => props.onDraft({ passphrase: next })}
          testID={props.testID === undefined ? undefined : `${props.testID}-passphrase`}
        />

        <Text style={styles.lockState}>{locked ? props.text.lockedOn : props.text.lockedOff}</Text>

        {/*
         * ⚠️ ALWAYS RENDERED, NOT `{locked && …}`. Blade's own
         * `data-publish-clear-row` carries the HTML `hidden` attribute
         * unless the board is locked — `hidden` on a real element leaves it
         * IN the document (`assertSee` finds it, `SpacePublishTest:355-363`)
         * and merely invisible, which is a different thing from omitting it
         * from the render entirely. `ViewProps` has no `hidden` prop
         * (`packages/ui/primitives.tsx`, the same gap item 22's pane
         * wrappers work around), so `display: 'none'` is this file's own
         * stand-in for it.
         */}
        <View style={[styles.switchRow, phone && styles.switchRowPhone, !locked && styles.hidden]} testID={props.testID === undefined ? undefined : `${props.testID}-clear-passphrase-row`}>
          <Switch
            value={props.draft.clearPassphrase}
            onValueChange={(next) => props.onDraft({ clearPassphrase: next })}
            accessibilityLabel={props.text.passphraseClear}
            testID={props.testID === undefined ? undefined : `${props.testID}-clear-passphrase`}
            {...switchColours(tokens, undefined)}
          />
          <Pressable
            // Phone: the switch (drawn right, read first) carries the name — the label is not a second element.
            aria-hidden={phone || undefined}
            accessibilityLabel={props.text.passphraseClear}
            onPress={() => props.onDraft({ clearPassphrase: !props.draft.clearPassphrase })}
            style={phone ? styles.switchLabelPhone : undefined}
            testID={props.testID === undefined ? undefined : `${props.testID}-clear-passphrase-label`}
          >
            <Text style={styles.switchLabel}>{props.text.passphraseClear}</Text>
          </Pressable>
        </View>

        <View style={styles.saveRow}>
          <Pressable
            role="button"
            accessibilityLabel={published ? props.text.saveLabel : props.text.publishDo}
            disabled={props.busy}
            style={[
              styles.primaryButton,
              !props.busy && hoveredSave && styles.primaryButtonHovered,
              props.busy && styles.primaryButtonDisabled,
            ]}
            onPress={props.onSave}
            onHoverIn={() => setHoveredSave(true)}
            onHoverOut={() => setHoveredSave(false)}
            testID={props.testID === undefined ? undefined : `${props.testID}-save`}
          >
            <Text style={styles.primaryButtonText}>
              {props.icon('fa-globe')}
              {published ? props.text.saveLabel : props.text.publishDo}
            </Text>
          </Pressable>
        </View>

        {published && (
          <View style={styles.danger} testID={props.testID === undefined ? undefined : `${props.testID}-danger`}>
            <Text style={styles.dangerHeading}>
              {props.icon('fa-triangle-exclamation')}
              {props.text.dangerZone}
            </Text>
            <Text style={styles.dangerHint}>{props.text.regenerateHint}</Text>

            <View style={styles.dangerRow}>
              <Pressable
                role="button"
                accessibilityLabel={props.text.regenerate}
                disabled={props.busy}
                style={[
                  styles.ghostButton,
                  !props.busy && hoveredRegenerate && styles.ghostButtonHovered,
                  props.busy && styles.primaryButtonDisabled,
                ]}
                onPress={props.onRegenerate}
                onHoverIn={() => setHoveredRegenerate(true)}
                onHoverOut={() => setHoveredRegenerate(false)}
                testID={props.testID === undefined ? undefined : `${props.testID}-regenerate`}
              >
                <Text style={styles.ghostButtonText}>
                  {props.icon('fa-rotate')}
                  {props.text.regenerate}
                </Text>
              </Pressable>

              <Pressable
                role="button"
                accessibilityLabel={props.text.revoke}
                disabled={props.busy}
                style={[
                  styles.dangerButton,
                  !props.busy && hoveredRevoke && styles.dangerButtonHovered,
                  props.busy && styles.primaryButtonDisabled,
                ]}
                onPress={props.onRevoke}
                onHoverIn={() => setHoveredRevoke(true)}
                onHoverOut={() => setHoveredRevoke(false)}
                testID={props.testID === undefined ? undefined : `${props.testID}-revoke`}
              >
                <Text style={styles.dangerButtonText}>
                  {props.icon('fa-ban')}
                  {props.text.revoke}
                </Text>
              </Pressable>
            </View>
          </View>
        )}
      </View>
    </View>
  );
}
