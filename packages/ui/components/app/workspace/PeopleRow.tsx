/**
 * One row of the workspace roster — `people.blade.php:60-165`'s
 * `<table id="workspace-people-table">` row: name, email, seat/role/suspend
 * chips, the role select-and-save, and the suspend/remove actions.
 *
 * ⚠️ TIER A. Draws with `@piju/ui`, `useTokens()` and this directory's own
 * `ChipRow` only.
 *
 * ⚠️ THE ROLE CONTROL IS "CHOOSE, THEN SAVE" — NOT AUTO-SUBMIT. Blade pairs
 * the `<select name="role">` with its own `uk-button-link` "Save"
 * (`people.blade.php:94-102`); a change to the select does not itself
 * write. This file holds the pending choice in its own state (initialised
 * from `props.role`) and only calls `onRoleSave` when the caption is
 * pressed — the caller does not have to reconstruct "did the reader also
 * mean to save" out of a bare `onChange`.
 *
 * ⚠️ NO `window.confirm` HERE. Blade's remove button carries
 * `onsubmit="return confirm(…)"` (`people.blade.php:151`) — a DOM call
 * Tier A may never make. `onRemove` fires unconditionally on press; gating
 * it behind a confirmation (`removeConfirm`, sent by the controller with
 * the reader's name already inside it) is the web container's job, the same
 * split the plan's own §1.5 note gives Teams' delete: "goes through
 * `web/seams.ts`'s `TasksConfirm`".
 *
 * ⚠️ `lastAdmin` DRAWS NO CONTROLS AT ALL, MATCHING BLADE EXACTLY
 * (`people.blade.php:104-119,122,143`) — not a disabled role select or a
 * disabled remove button. The Blade comment at `:105-114` states why: a
 * control that is drawn, pressed and then refused teaches the wrong lesson
 * to the one admin trying to hand a company over.
 *
 * ⚠️ THE ROLE DROPDOWN RAISES ITS OWN ROW'S `zIndex` WHILE OPEN.
 * react-native-web's base `View` is `position: relative; z-index: 0`, so
 * every row in the roster table is its own stacking context and, with no
 * countermeasure, an open dropdown on any row but the last would paint
 * *under* the row below it — the exact bug `FieldsPane.tsx`'s own docblock
 * records losing a review round to (plan §7 R8). The row's root `View`
 * takes `zIndex: 30` while the dropdown is open, `0` otherwise.
 *
 * ⚠️ WORK SURFACES PAGE 14 FIX BATCH — THAT RAISE IS NOT THE WHOLE CHAIN,
 * AND THE OPEN STATE IS THE CALLER'S (`roleOpen`/`onRoleOpenChange`). The
 * twin defect was found in a browser on the Teams page and measured up the
 * live chain: raising a row lifts it above its SIBLING rows only, because
 * the list that holds the rows is itself a `View` — `position: relative;
 * z-index: 0`, a stacking context — competing at 0 with whatever the page
 * draws after it. So `PeopleView` raises the roster too while any row is
 * open, which it can only do if it knows which row that is. Two more links
 * of the same chain are this file's own and are raised here with the row:
 * `roleCell` (the row wraps on a narrow viewport, which puts the
 * suspend/remove cell directly under the open list) and `anchor` (the Save
 * link is a later sibling inside `roleRow`). Every ancestor between the
 * popover and the common stacking parent, or the fix is inert.
 *
 * ⚠️ WORK SURFACES PAGE 14 FIX BATCH — THE ROLE COMBOBOX'S ACCESSIBLE NAME
 * IS `roleFieldLabel` ("Role"), NOT `roleLabel` (the row's current role,
 * "Admin"). Before this fix a screen reader announced every roster row's
 * role control as its own value twice ("Admin, pop-up button") and never
 * said what the control was for. See `roleFieldLabel`'s own docblock — the
 * container (`PeopleView.tsx`, outside this batch's owned files) still has
 * to pass `text.inviteRoleLabel` through for the fix to take effect; the
 * prop defaults to the old (wrong) behaviour so an unwired caller compiles.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { ChipRow } from './ChipRow';

export interface PeopleRowRole {
  value: string;
  label: string;
}

export interface PeopleRowProps {
  id: number;
  name: string;
  email: string;
  role: string;
  roleLabel: string;
  suspended: boolean;
  seat: boolean;
  /** Finished — `app.workspace_member_seat` or `_no_seat`. */
  seatLine: string;
  lastAdmin: boolean;
  /** `app.workspace_member_suspend` or `_unsuspend`, already the right one. */
  suspendLabel: string;
  /** `app.workspace_member_remove` or `_leave`, already the right one. */
  removeLabel: string;
  isMe: boolean;
  youChipLabel: string;
  suspendedChipLabel: string;
  onlyAdminLabel: string;
  canEdit: boolean;
  memberRoles: PeopleRowRole[];
  roleSaveLabel: string;
  /**
   * Whether this row's role list is open — CONTROLLED, owned by
   * `PeopleView`. See this file's own docblock: the roster around this row
   * has to be raised at the same moment, and only the view that draws the
   * roster can do that. It also means one open list across the roster,
   * which the native `<select>` Blade uses gave for free.
   */
  roleOpen: boolean;
  onRoleOpenChange: (open: boolean) => void;
  /**
   * The role field's own caption — `people.blade.php:94`'s
   * `aria-label="{{ __('profile.invite_role_label') }}"` ("Role"), NOT
   * `roleLabel` (the row's CURRENT role, "Admin"/"Member" — see this file's
   * own docblock on why the combobox used that by mistake). The server
   * already sends this string as `text.inviteRoleLabel`; optional, and
   * falls back to `roleLabel`, so a caller that has not wired it through yet
   * still compiles — see the caller's own `PeopleRowProps` construction.
   */
  roleFieldLabel?: string;
  onRoleSave: (role: string) => void;
  onSuspendToggle: () => void;
  /** Fires unconditionally — the web container gates this behind a confirm. */
  onRemove: () => void;
  testID?: string;
}

export function PeopleRow(props: PeopleRowProps): React.ReactElement {
  const tokens = useTokens();
  // The pending choice is this row's own; whether the list is OPEN is the
  // caller's — see this file's own docblock.
  const [pendingRole, setPendingRole] = useState(props.role);

  const styles = StyleSheet.create({
    // See this file's own docblock on the R8 countermeasure.
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'flex-start',
      gap: 12.8,
      paddingVertical: 9.6,
      borderBottomWidth: 1,
      borderBottomStyle: 'solid',
      borderBottomColor: tokens.line,
      zIndex: props.roleOpen ? 30 : 0,
    },
    suspendedRow: {
      opacity: 0.72,
    },
    identity: {
      flexGrow: 2,
      flexBasis: 200,
      minWidth: 0,
      gap: 2.4,
    },
    nameLine: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6.4,
    },
    name: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.6,
      lineHeight: 18,
      fontWeight: 700,
      color: tokens.ink,
    },
    email: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.2,
      lineHeight: 16,
      color: tokens.muted,
    },
    seatCell: {
      flexGrow: 1,
      flexBasis: 100,
      minWidth: 90,
      justifyContent: 'center',
    },
    seatLine: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.2,
      lineHeight: 16,
      color: tokens.muted,
    },
    // Raised with the row: `row` wraps (`flexWrap: 'wrap'`), so on a narrow
    // viewport `actionsCell` — a later sibling at z 0 — lands directly under
    // the open list and would paint over it. See this file's own docblock.
    roleCell: {
      flexGrow: 1,
      flexBasis: 150,
      minWidth: 130,
      position: 'relative',
      zIndex: props.roleOpen ? 30 : 0,
    },
    roleStatic: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.2,
      lineHeight: 16,
      color: tokens.muted,
    },
    roleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    select: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      minWidth: 120,
      minHeight: 30,
      paddingVertical: 4.8,
      paddingHorizontal: 8,
      borderRadius: 6,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    selectValue: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      color: tokens.ink,
    },
    disclosure: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      color: tokens.muted,
    },
    // No shadow token here — `shadow-sm`/`shadow-md` are CSS `box-shadow`
    // strings (`color-mix()`, `var(--shade-deep)`), not the
    // `shadowColor`/`shadowOffset`/`shadowRadius` quartet React Native reads,
    // and `boxShadow` itself is on `@piju/ui`'s own refused-property list.
    // `ui/app/spaceSettings/InlineSelect.tsx`'s own popover draws with a
    // border alone for the same reason; this one does too.
    // Raised with the row too — the Save link is a later sibling inside
    // `roleRow`, and a later sibling at the same z wins on DOM order.
    anchor: {
      position: 'relative',
      zIndex: props.roleOpen ? 30 : 0,
    },
    list: {
      position: 'absolute',
      top: 34,
      left: 0,
      minWidth: 150,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
      zIndex: 31,
      overflow: 'hidden',
    },
    option: {
      paddingVertical: 6.4,
      paddingHorizontal: 10.4,
    },
    optionHovered: {
      backgroundColor: tokens.hover,
    },
    optionText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
    saveLink: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.2,
      fontWeight: 600,
      textDecorationLine: 'underline',
      color: tokens.accent,
    },
    actionsCell: {
      flexGrow: 1,
      flexBasis: 120,
      minWidth: 100,
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 12.8,
    },
    actionText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.2,
      fontWeight: 600,
      textDecorationLine: 'underline',
      color: tokens.accent,
    },
    dangerText: {
      color: tokens.brick,
    },
  });

  const chips: { label: string; tone?: 'warning' }[] = [];
  if (props.isMe) chips.push({ label: props.youChipLabel });
  if (props.suspended) chips.push({ label: props.suspendedChipLabel, tone: 'warning' });

  const roleChanged = pendingRole !== props.role;

  return (
    <View style={[styles.row, props.suspended && styles.suspendedRow]} testID={props.testID}>
      <View style={styles.identity}>
        <View style={styles.nameLine}>
          <Text style={styles.name}>{props.name}</Text>
          {chips.length > 0 && <ChipRow chips={chips} />}
        </View>
        <Text style={styles.email}>{props.email}</Text>
      </View>

      <View style={styles.seatCell}>
        <Text style={styles.seatLine}>{props.seatLine}</Text>
      </View>

      <View style={styles.roleCell} testID={props.testID === undefined ? undefined : `${props.testID}-role-cell`}>
        {props.canEdit && !props.lastAdmin ? (
          <View style={styles.roleRow}>
            <View style={styles.anchor} testID={props.testID === undefined ? undefined : `${props.testID}-role-anchor`}>
              <Pressable
                role="button"
                accessibilityLabel={props.roleFieldLabel ?? props.roleLabel}
                accessibilityState={{ expanded: props.roleOpen }}
                onPress={() => props.onRoleOpenChange(!props.roleOpen)}
                style={styles.select}
              >
                <Text style={styles.selectValue}>
                  {props.memberRoles.find((role) => role.value === pendingRole)?.label ?? pendingRole}
                </Text>
                <Text style={styles.disclosure}>{props.roleOpen ? '▲' : '▼'}</Text>
              </Pressable>

              {props.roleOpen && (
                <View style={styles.list}>
                  {props.memberRoles.map((role) => (
                    <Pressable
                      key={role.value}
                      role="button"
                      onPress={() => {
                        setPendingRole(role.value);
                        props.onRoleOpenChange(false);
                      }}
                      style={({ hovered }) => [styles.option, hovered && styles.optionHovered]}
                    >
                      <Text style={styles.optionText}>{role.label}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </View>

            {roleChanged && (
              <Pressable role="button" onPress={() => props.onRoleSave(pendingRole)}>
                <Text style={styles.saveLink}>{props.roleSaveLabel}</Text>
              </Pressable>
            )}
          </View>
        ) : (
          <View>
            <Text style={styles.roleStatic}>{props.roleLabel}</Text>
            {props.lastAdmin && <Text style={styles.roleStatic}>{props.onlyAdminLabel}</Text>}
          </View>
        )}
      </View>

      {props.canEdit && !props.lastAdmin && (
        <View style={styles.actionsCell}>
          <Pressable role="button" onPress={props.onSuspendToggle}>
            <Text style={styles.actionText}>{props.suspendLabel}</Text>
          </Pressable>

          <Pressable role="button" onPress={props.onRemove}>
            <Text style={[styles.actionText, styles.dangerText]}>{props.removeLabel}</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
