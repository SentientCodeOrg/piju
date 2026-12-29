/**
 * Collaboration › starting one: the section drawn around a workspace that
 * does not exist yet — `new.blade.php`, ported to the workspace vocabulary
 * (plan §1.2 for the controller's own prop shapes; this file is the Tier A
 * VIEW a web container feeds from them).
 *
 * ⚠️ TIER A. Draws with `@piju/ui`, `useTokens()`, this directory's own
 * `ChipRow`/`FieldRow`/`PlanCards`/`SettingsHeading`/`SettingsHint`, and
 * `ui/system/{Button,TextLink}` only. No `document`, no `window`, no
 * `fetch`, no Inertia — see `GeneralView.tsx`'s own docblock for the shared
 * rules this file follows too (it is not repeated here).
 *
 * ⚠️ THIS FILE OWNS THE CREATE FORM'S OWN STATE, NOT THE CONTAINER — unlike
 * `GeneralView`'s several independent forms, this whole screen is one
 * create form, so `name`/`plan` live here as local state (plan §1.0f/R3: a
 * refusal must leave what was typed exactly where it was) and the only
 * thing crossing outward is `onCreate`, fired with the two finished values.
 *
 * ⚠️ `defaultPlan` IS A PROP THIS FILE ADDS BEYOND PLAN §1.2's OWN LIST, AND
 * IT IS NAMED IN THIS BATCH'S REPORT AS THE REASON WHY. Blade preselects
 * `\App\Support\Tenancy\Plans::PLUS`, specifically — not merely "the first
 * plan" — because the Individual plan allows no teams at all, "the right
 * shape for the personal workspace everybody already has and a puzzling
 * thing to hand somebody who has just asked for a company" (the Blade
 * original's own comment). §1.2's `WorkspaceNewProps` carries no per-plan
 * "this is the default" flag (unlike General's `workspace.plan`, which tells
 * this screen's sibling which one is CURRENT), so reproducing that specific
 * default without hard-coding a plan key inside a Tier A view needs one more
 * prop; the container resolves it from `Plans::PLUS` server-side. Omitted,
 * this file falls back to the first plan in the list rather than guessing a
 * key — still a real, defined value, per plan §7 R2, just not necessarily
 * PLUS.
 *
 * ⚠️ `held`/`awaiting` CARRY NO LOADING STATE OF THEIR OWN ROW-BY-ROW —
 * `acceptingId`/`switchingId` are single nullable ids (at most one row of
 * each kind is ever mid-write at a time, since each write is its own button
 * press) rather than a set, matching how `PeopleRow.tsx` gates a single
 * row's own controls rather than the whole table's.
 *
 * ⚠️ EVERY `SettingsHeading` ON THIS SCREEN TAKES AN `icon` NODE, MATCHING
 * `new.blade.php`'s FOUR `<h2>` GLYPHS (parity fix, work surfaces page 14):
 * `joinWaitingIcon` (`fa-envelope-open-text`), `nameIcon` (`fa-building`),
 * `planIcon` (`fa-gauge-high` — NOT `general.blade.php`'s `fa-gem`, a
 * different heading), `workspacesIcon` (`fa-building`). Every one is
 * optional and a Font Awesome node from the web container, the same split
 * `SettingsHeading.tsx`'s own docblock states — native passes none of them.
 */

import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button, TextLink } from '../../system/index';
import { ChipRow } from './ChipRow';
import { FieldRow } from './FieldRow';
import { PlanCards, type PlanCardOption } from './PlanCards';
import { SettingsHeading } from './SettingsHeading';
import { SettingsHint } from './SettingsHint';

export interface NewAwaitingInvitation {
  id: number;
  tenantName: string;
  /** `__('profile.role_' . role)` — finished. */
  roleLabel: string;
  /** `profile.join_waiting_until`, `isoFormat('D MMM YYYY')` — finished. */
  untilLine: string;
  /** `profile.join_accept`, `['name' => tenantName]` — finished. */
  acceptLabel: string;
}

export interface NewHeldWorkspace {
  id: number;
  name: string;
  active: boolean;
  admin: boolean;
}

export interface NewViewProps {
  plans: PlanCardOption[];
  /** See this file's own docblock. Falls back to `plans[0]` when absent. */
  defaultPlan?: string;
  /** Address-bound invitations only — drawn only when non-empty, `new.blade.php`'s own guard. */
  awaiting: NewAwaitingInvitation[];
  /** The reader's real workspaces, WITHOUT the provisional id-0 row — drawn only when there is more than one, `new.blade.php:223`'s own guard. */
  held: NewHeldWorkspace[];

  /** The last write's own error list — replaces Blade's top-of-page `$errors->any()`. */
  notices?: string[];

  onCreate: (values: { name: string; plan: string }) => void;
  creating?: boolean;
  nameError?: string;
  planError?: string;

  /** Fires unconditionally on press — this write carries no confirmation in Blade either. */
  onAcceptInvitation: (id: number) => void;
  acceptingId?: number | null;

  onMakeDefault: (id: number) => void;
  switchingId?: number | null;

  /** Font Awesome nodes from the web container, one per `<h2>` — see this file's own docblock. Native passes none of them. */
  joinWaitingIcon?: React.ReactNode;
  nameIcon?: React.ReactNode;
  planIcon?: React.ReactNode;
  workspacesIcon?: React.ReactNode;

  /**
   * Font Awesome nodes for `new.blade.php`'s non-heading glyphs (parity fix,
   * work surfaces page 14): `joinWaitingIntroIcon` (`fa-circle-info`, the
   * "you were invited" hint), `acceptIcon` (`fa-check`, each awaiting row's
   * Accept button), `createIcon` (`fa-building`, the "Start workspace"
   * submit — the same glyph as `nameIcon`, on a different element),
   * `workspacesIntroIcon` (`fa-circle-info`, the "which one is default"
   * hint). Every one is optional; native passes none of them.
   */
  joinWaitingIntroIcon?: React.ReactNode;
  acceptIcon?: React.ReactNode;
  createIcon?: React.ReactNode;
  workspacesIntroIcon?: React.ReactNode;

  text: {
    nameLabel: string;
    namePlaceholder: string;
    newHint: string;
    planLabel: string;
    make: string;
    joinWaitingHeading: string;
    joinWaitingIntro: string;
    workspaces: string;
    workspacesIntro: string;
    workspaceActive: string;
    workspaceSwitch: string;
    roleAdmin: string;
  };

  testID?: string;
}

export function NewView(props: NewViewProps): React.ReactElement {
  const tokens = useTokens();

  const [name, setName] = useState('');
  const [plan, setPlan] = useState(props.defaultPlan ?? props.plans[0]?.key ?? '');

  const styles = StyleSheet.create({
    page: {
      gap: 4,
    },
    // A glyph beside a hint that has no `icon` prop of its own
    // (`SettingsHint`) — the same wrapping `AiView.tsx`'s own `intro` row and
    // `GeneralView.tsx`'s own `iconRow` use for the identical reason.
    iconRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
    },
    error: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 16,
      color: tokens['brick-ink'],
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
      maxWidth: 420,
      outlineStyle: 'none',
    },
    actionsRow: {
      flexDirection: 'row',
      gap: 8,
      marginTop: 4.8,
      marginBottom: 12.8,
    },
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 12.8,
      paddingVertical: 9.6,
      borderBottomWidth: 1,
      borderBottomStyle: 'solid',
      borderBottomColor: tokens.line,
    },
    rowIdentity: {
      flexGrow: 1,
      flexBasis: 200,
      minWidth: 0,
      gap: 2.4,
    },
    rowNameLine: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6.4,
    },
    rowName: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.6,
      lineHeight: 18,
      fontWeight: 700,
      color: tokens.ink,
    },
    rowNote: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.2,
      lineHeight: 16,
      color: tokens.muted,
    },
    rowActions: {
      flexShrink: 0,
    },
    activeLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.2,
      lineHeight: 16,
      color: tokens.muted,
    },
  });

  return (
    <View style={styles.page} testID={props.testID ?? 'workspace-new'}>
      {(props.notices ?? []).length > 0 && (
        <View testID="workspace-new-notices">
          {(props.notices ?? []).map((message) => (
            <Text key={message} style={styles.error}>
              {message}
            </Text>
          ))}
        </View>
      )}

      {/* ------------------------------------------- invitations waiting */}
      {props.awaiting.length > 0 && (
        <View testID="workspace-new-awaiting">
          <SettingsHeading label={props.text.joinWaitingHeading} icon={props.joinWaitingIcon} anchor="workspace-invitations-awaiting" testID="workspace-new-awaiting-heading" />
          <View style={styles.iconRow}>
            {props.joinWaitingIntroIcon}
            <SettingsHint>{props.text.joinWaitingIntro}</SettingsHint>
          </View>

          {props.awaiting.map((invitation) => (
            <View key={invitation.id} style={styles.row} testID={`workspace-new-awaiting-${invitation.id}`}>
              <View style={styles.rowIdentity}>
                <View style={styles.rowNameLine}>
                  <Text style={styles.rowName}>{invitation.tenantName}</Text>
                  <ChipRow chips={[{ label: invitation.roleLabel }]} />
                </View>
                <Text style={styles.rowNote}>{invitation.untilLine}</Text>
              </View>

              <View style={styles.rowActions}>
                <Button
                  label={invitation.acceptLabel}
                  icon={props.acceptIcon}
                  onPress={() => props.onAcceptInvitation(invitation.id)}
                  disabled={props.acceptingId === invitation.id}
                  testID={`workspace-new-awaiting-accept-${invitation.id}`}
                />
              </View>
            </View>
          ))}
        </View>
      )}

      {/* ------------------------------------------------------------ name */}
      <SettingsHeading label={props.text.nameLabel} icon={props.nameIcon} anchor="workspace-name" testID="workspace-new-name-heading" />

      <FieldRow label={props.text.nameLabel} hint={props.text.newHint} testID="workspace-new-name-field">
        <TextInput
          defaultValue={name}
          onChangeText={setName}
          maxLength={255}
          placeholder={props.text.namePlaceholder}
          // ⚠️ `placeholderTextColor` IS `--faint`, NOT `color` — see
          // `TaskDetailView.tsx`'s own note on the same fix.
          placeholderTextColor={tokens.faint}
          accessibilityLabel={props.text.nameLabel}
          autoFocus
          editable={props.creating !== true}
          style={styles.input}
          testID="workspace-new-name-input"
        />
      </FieldRow>
      {props.nameError !== undefined && (
        <Text style={styles.error} testID="workspace-new-name-error">
          {props.nameError}
        </Text>
      )}

      {/* ------------------------------------------------------------ plan */}
      <SettingsHeading label={props.text.planLabel} icon={props.planIcon} anchor="workspace-plan" testID="workspace-new-plan-heading" />

      <PlanCards
        plans={props.plans}
        value={plan}
        onChange={setPlan}
        disabled={props.creating === true}
        accessibilityLabel={props.text.planLabel}
        testID="workspace-new-plan-cards"
      />
      {props.planError !== undefined && <Text style={styles.error}>{props.planError}</Text>}

      <View style={styles.actionsRow}>
        <Button
          label={props.text.make}
          icon={props.createIcon}
          onPress={() => props.onCreate({ name, plan })}
          disabled={props.creating === true}
          testID="workspace-new-create"
        />
      </View>

      {/* ------------------------------------------- which one is default */}
      {props.held.length > 1 && (
        <View testID="workspace-new-held">
          <SettingsHeading label={props.text.workspaces} icon={props.workspacesIcon} anchor="profile-workspaces" testID="workspace-new-held-heading" />
          <View style={styles.iconRow}>
            {props.workspacesIntroIcon}
            <SettingsHint>{props.text.workspacesIntro}</SettingsHint>
          </View>

          {props.held.map((row) => (
            <View key={row.id} style={styles.row} testID={`workspace-new-held-${row.id}`}>
              <View style={styles.rowIdentity}>
                <View style={styles.rowNameLine}>
                  <Text style={styles.rowName}>{row.name}</Text>
                  {row.admin && <ChipRow chips={[{ label: props.text.roleAdmin }]} />}
                </View>
              </View>

              <View style={styles.rowActions}>
                {row.active ? (
                  <Text style={styles.activeLabel}>{props.text.workspaceActive}</Text>
                ) : (
                  <TextLink
                    label={props.text.workspaceSwitch}
                    muted={props.switchingId === row.id}
                    onPress={() => {
                      // `TextLink` has no `disabled` prop, and reaching for
                      // `Pressable disabled` on a link would drop it out of
                      // the tab order (plan §7 R7) for no reason Blade asks
                      // for — the double-press guard lives in the callback
                      // instead, matching `PeopleRow.tsx`'s own
                      // "fires unconditionally, the caller decides" shape.
                      if (props.switchingId === row.id) return;
                      props.onMakeDefault(row.id);
                    }}
                    testID={`workspace-new-held-switch-${row.id}`}
                  />
                )}
              </View>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}
