/**
 * Workspace › People — `people.blade.php`: the roster, the add-or-invite
 * box, the preassign block and the list of links nobody has taken yet.
 *
 * ⚠️ TIER A. Draws with `@piju/ui`, `useTokens()` and this directory's own
 * vocabulary (`PeopleRow`, `ChipRow`, `FieldRow`, `SettingsHeading`,
 * `SettingsHint`) only — see `docs/handbook/frontend/react.md`.
 *
 * ⚠️ THIS VIEW DRAWS THE BODY ONLY, NOT THE MASTHEAD. `workspaceName` and
 * `seatsChip` (`people.blade.php:28-34`'s `<x-app-bar>` chips) are the web
 * container's job through `AppBarPage` — "a screen never touches the bar"
 * (`docs/handbook/frontend/react.md`). Neither is a prop here, the same
 * way `ProfileView.tsx` takes no `title`.
 *
 * ⚠️ NO `window.confirm` ANYWHERE IN THIS FILE. Two Blade confirms cross this
 * screen (`onRemove` and the empty-box mint), and both are the web
 * container's job, never this one's:
 *   — `onRemoveMember(id)` fires unconditionally on press, exactly as
 *     `PeopleRow`'s own docblock requires; the container gates it with
 *     `member.removeConfirm` (already a finished, name-bearing sentence).
 *   — `onAddMember(input)` also fires unconditionally; the container reads
 *     `input.person.trim() === ''` off the SAME argument this view hands it
 *     and, only then, confirms with `text.addLinkConfirm` before writing —
 *     `people.blade.php:215`'s `onsubmit`, reproduced without a DOM call.
 *
 * ⚠️ THE STACKING-CONTEXT FIX (plan §7 R8) IS THIS FILE'S JOB AT EVERY LEVEL
 * ABOVE A ROW, NOT ONLY THE ROW'S OWN. Work surfaces page 14 fix batch: the
 * twin of this shape shipped broken on the Teams page and was found in a
 * browser, because raising a row raises it above its SIBLING rows only —
 * every react-native-web `View` is `position: relative; z-index: 0`, a
 * stacking context, so the LIST holding the rows competes at 0 with whatever
 * the page draws after it and a popover overflowing the list's own box is
 * painted over. Reading the leaf and finding a correct countermeasure there
 * proves nothing; the chain has to be walked. Three chains cross this file,
 * and each is raised at every link:
 *
 *   — the roster: `PeopleRow` raises the row (its own `roleOpen`, now
 *     CONTROLLED from here), and this file raises `roster` itself while any
 *     row is open (`openRoleRowId`) — without it the last row's open list is
 *     painted over by the "Add or invite" heading, its hints, the freshly
 *     minted invitation notice and the add form, all later siblings at 0.
 *   — the add form's own role selector: `RoleDropdown`'s `anchor` rises
 *     (against the person field, the preassign block and the submit button,
 *     its later siblings INSIDE `formRow`) and `formRow` rises (against the
 *     pending-invitations section that follows it).
 *   — the preassign block's per-space dropdowns: the space row rises
 *     (`spaceRow`/`spaceRowRaised`, one at a time through `openSpaceRoleId`),
 *     `preassign` rises with it (against the submit button, a later sibling
 *     inside `formRow`), and `formRow` rises for either dropdown, not just
 *     the add form's.
 *
 * ⚠️ NEVER "FIX" THIS CLASS OF BUG WITH `overflow` — nothing here clips; it
 * is paint order. And no test can catch it: jsdom computes no stacking and a
 * programmatic `.click()` skips hit testing, so `PeopleView.test.tsx` can
 * only prove the raised VALUE reaches each wrapper. The proof is a browser.
 *
 * ⚠️ NO NATIVE `<select>` ANYWHERE — Tier A has none, and a controlled one
 * would render blank on an absent value the moment a prop lagged a render
 * behind. Every role choice on this screen (the roster's, already inside
 * `PeopleRow`; the add-form's; each preassign space's) is this file's own
 * `RoleDropdown`, the same Pressable-and-list shape `PeopleRow` already
 * proved, and every value it reads always falls back to a real default
 * (`'editor'` for a space grant) rather than to `undefined`.
 *
 * ⚠️ `TextInput` IS UNCONTROLLED — `packages/ui/primitives.tsx`'s own
 * docblock is explicit that there is no `value` prop, only `defaultValue`
 * plus `onChangeText`. Which means resetting the add-form after a
 * successful mint or join is NOT a matter of clearing this file's own
 * state — a `defaultValue` does not react to a later prop change, so the
 * typed characters would stay on screen even after `personValue` state was
 * reset. **The container must give this component a fresh `key` after a
 * successful `onAddMember` to clear the form** (the same remount-to-reset
 * technique a plain uncontrolled form needs anywhere in this product); no
 * prop here does it for you.
 *
 * ⚠️ THE INVITE-LINK FIELD SELECTS ITS WHOLE VALUE ON FOCUS, MATCHING BLADE
 * (parity fix, work surfaces page 14). `people.blade.php:192`'s
 * `onfocus="this.select()"` is a real React Native prop,
 * `TextInput.selectTextOnFocus` (`packages/ui/primitives.tsx`'s own
 * docblock), not a DOM escape hatch this package had to invent — a keyboard-
 * only reader still copies the link in one further keystroke. The Copy
 * button (`onCopyInviteLink`) stays the primary path either way.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button } from '@piju/ui/components/system/Button';
import { Notice } from '@piju/ui/components/system/Notice';
import { ChipRow } from './ChipRow';
import { FieldRow } from './FieldRow';
import { PeopleRow, type PeopleRowProps } from './PeopleRow';
import { SettingsHeading } from './SettingsHeading';
import { SettingsHint } from './SettingsHint';

export interface PeopleRoleOption {
  value: string;
  label: string;
}

export interface PeopleMember {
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
  /** `app.workspace_member_remove_confirm` WITH THE NAME ALREADY IN IT — a
   *  prop, not a `js`-group string. The container reads this off the SAME
   *  member `onRemoveMember` was called for; this view never shows it. */
  removeConfirm: string;
}

export interface PendingInvitation {
  id: number;
  /** The address, or `app.workspace_invite_pending_anyone`. */
  who: string;
  roleLabel: string;
  /** `app.workspace_invite_pending_grants`, names already joined with `, `. `''` when none. */
  grantsLine: string;
  /** `app.workspace_invite_pending_until`, `isoFormat('LL')`. */
  untilLine: string;
}

export interface PreassignTeam {
  id: number;
  name: string;
}

export interface PreassignSpace {
  id: number;
  name: string;
}

export interface PeopleViewProps {
  /** The reader's own id — decides the roster's "you" chip. */
  me: number;
  /** Tenant-admin `canEdit`, presentation only — every write re-asks `TenantRole::isAdminOf()`. */
  canEdit: boolean;

  members: PeopleMember[];
  /** The workspace's roles — feeds both the roster's per-row select (inside
   *  `PeopleRow`) and the add-form's own. */
  memberRoles: PeopleRoleOption[];

  /** Shown once after a mint; the hash alone is stored. `''` when there is none. */
  invitationUrl: string;
  /** `profile.invite_made_for`, `['name' => …]` — finished. `null` when `invitationUrl` is `''`. */
  invitationFor: string | null;
  /** Puts `invitationUrl` on the clipboard and shows its own acknowledgement
   *  — a DOM act (`invite-link.js`'s own `navigator.clipboard` / toast), so
   *  it is entirely the web container's. */
  onCopyInviteLink: () => void;

  invitationsPending: PendingInvitation[];

  preassign: {
    teams: PreassignTeam[];
    spaces: PreassignSpace[];
    /** The per-SPACE grant's own roles (owner/editor/viewer) — distinct from `memberRoles`. */
    roles: PeopleRoleOption[];
    /** `app.workspace_preassign_role_label` per space — the select's own aria-label. */
    roleAriaLabels: Record<number, string>;
  };

  /** Fires unconditionally on press — see this file's own docblock on the
   *  empty-box confirm, which is the container's to add, not this view's. */
  onAddMember: (input: {
    role: string;
    person: string;
    teamIds: number[];
    spaceGrants: Array<{ id: number; role: string }>;
  }) => void;
  addingMember?: boolean;

  onRoleSave: (memberId: number, role: string) => void;
  onSuspendToggle: (memberId: number) => void;
  /** Fires unconditionally — the container gates it with `member.removeConfirm`. */
  onRemoveMember: (memberId: number) => void;
  /** Fires unconditionally — Blade's own revoke form carries no confirm either. */
  onRevokeInvitation: (invitationId: number) => void;

  /** The last write's refused messages, flat — Blade's top-of-page
   *  `@if ($errors->any())` list, rendered from whichever write last failed. */
  formErrors?: string[];

  /** A Font Awesome node from the web container. Native passes nothing. */
  peopleIcon?: React.ReactNode;
  addIcon?: React.ReactNode;
  /** `people.blade.php:195`'s Copy button (`fa-copy`) — dropped entirely
   *  before this fix (parity fix, work surfaces page 14). */
  copyIcon?: React.ReactNode;
  /** `people.blade.php:228`'s "Add or invite" submit (`fa-user-plus`, the
   *  same glyph as `addIcon`'s heading, on a different element). */
  addDoIcon?: React.ReactNode;

  text: {
    people: string;
    peopleHint: string;
    peopleNone: string;
    you: string;
    suspendedChip: string;
    onlyAdmin: string;
    roleSave: string;
    add: string;
    addHint: string;
    addLinkNote: string;
    seatNote: string;
    addPlaceholder: string;
    addDo: string;
    /** Read by the CONTAINER for the empty-box confirm — this view never renders it. */
    addLinkConfirm: string;
    inviteCopy: string;
    inviteLinkLabel: string;
    inviteRoleLabel: string;
    invitesPending: string;
    invitesPendingNone: string;
    inviteRevoke: string;
    preassignHint: string;
    preassignTeams: string;
    preassignSpaces: string;
  };

  testID?: string;
}

/** One box in the preassign lists — Tier A has no `<input type="checkbox">`
 *  for a `Pressable` to wrap, so the tick is drawn, the same way `Choice.tsx`
 *  draws its own radio dot for the identical reason. */
function Tick(props: { checked: boolean; label: string; onPress: () => void; testID?: string }): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      paddingVertical: 3.2,
      paddingHorizontal: 3.2,
      borderRadius: 4,
    },
    rowHovered: {
      backgroundColor: tokens.hover,
    },
    box: {
      width: 14,
      height: 14,
      borderRadius: 3,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      alignItems: 'center',
      justifyContent: 'center',
    },
    boxChecked: {
      backgroundColor: tokens.accent,
      borderColor: tokens.accent,
    },
    mark: {
      fontFamily: tokens['font-sans'],
      fontSize: 10,
      lineHeight: 12,
      fontWeight: 700,
      color: tokens['on-accent'],
    },
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      color: tokens.ink,
    },
  });

  return (
    <Pressable
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ checked: props.checked }}
      onPress={props.onPress}
      style={({ hovered }) => [styles.row, hovered && styles.rowHovered]}
      testID={props.testID}
    >
      <View style={[styles.box, props.checked && styles.boxChecked]}>
        {props.checked && <Text style={styles.mark}>✓</Text>}
      </View>
      <Text style={styles.label}>{props.label}</Text>
    </Pressable>
  );
}

interface RoleDropdownProps {
  value: string;
  options: PeopleRoleOption[];
  ariaLabel: string;
  onChange: (value: string) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  testID?: string;
}

/** A controlled choose-from-a-list, standing in for a native `<select>` that
 *  Tier A does not have — `PeopleRow`'s own role control's shape, made
 *  reusable for the add-form's role and every preassign space's. Controlled
 *  (`open`/`onOpenChange` from the caller) rather than self-managed, because
 *  the caller is what has to raise a SIBLING row's `zIndex` while this is
 *  open (plan §7 R8) — a self-contained `open` state could not reach out to
 *  it. */
function RoleDropdown(props: RoleDropdownProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    // Raised while open: this anchor's later siblings (the person field, the
    // preassign block and the submit button inside `formRow`) are `View`s at
    // z 0 too, and a later sibling at the same z wins on DOM order. See
    // `PeopleView`'s own docblock — every link of the chain, or none.
    anchor: {
      position: 'relative',
      minWidth: 130,
      zIndex: props.open ? 30 : 0,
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
    selectHovered: {
      borderColor: tokens['line-strong'],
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
      lineHeight: 18,
      color: tokens.ink,
    },
  });

  const current = props.options.find((option) => option.value === props.value)?.label ?? props.value;

  return (
    <View style={styles.anchor} testID={props.testID === undefined ? undefined : `${props.testID}-anchor`}>
      <Pressable
        role="button"
        accessibilityLabel={props.ariaLabel}
        accessibilityState={{ expanded: props.open }}
        onPress={() => props.onOpenChange(!props.open)}
        style={({ hovered }) => [styles.select, hovered && styles.selectHovered]}
        testID={props.testID}
      >
        <Text style={styles.selectValue}>{current}</Text>
        <Text style={styles.disclosure}>{props.open ? '▲' : '▼'}</Text>
      </Pressable>

      {props.open && (
        <View style={styles.list}>
          {props.options.map((option) => (
            <Pressable
              key={option.value}
              role="button"
              onPress={() => {
                props.onChange(option.value);
                props.onOpenChange(false);
              }}
              style={({ hovered }) => [styles.option, hovered && styles.optionHovered]}
            >
              <Text style={styles.optionText}>{option.label}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

export function PeopleView(props: PeopleViewProps): React.ReactElement {
  const tokens = useTokens();

  const [roleValue, setRoleValue] = useState('member');
  const [personValue, setPersonValue] = useState('');
  const [selectedTeamIds, setSelectedTeamIds] = useState<number[]>([]);
  const [selectedSpaceIds, setSelectedSpaceIds] = useState<number[]>([]);
  const [spaceRoleValues, setSpaceRoleValues] = useState<Record<number, string>>({});
  const [addRoleOpen, setAddRoleOpen] = useState(false);
  const [openSpaceRoleId, setOpenSpaceRoleId] = useState<number | null>(null);
  // Which roster row has its role list open — lifted out of `PeopleRow` so
  // the roster itself can rise with it. See this file's own docblock.
  const [openRoleRowId, setOpenRoleRowId] = useState<number | null>(null);

  const spaceRoleOpen = openSpaceRoleId !== null;

  const styles = StyleSheet.create({
    page: {
      gap: 8,
    },
    error: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      color: tokens['brick-ink'],
    },
    // The roster is a stacking context like every other `View`, so a row
    // raised to 30 is still trapped inside it — this is the wrapper that has
    // to rise as well while any row's role list is open. See this file's own
    // docblock.
    roster: {
      gap: 0,
      position: 'relative',
      zIndex: 0,
    },
    rosterRaised: {
      zIndex: 30,
    },
    inviteBanner: {
      gap: 8,
    },
    inviteBannerText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      color: tokens['forest-ink'],
    },
    inviteRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 8,
    },
    inviteField: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 220,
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
    // See this file's own docblock: this row raises its own zIndex while
    // EITHER dropdown inside it is open — the add form's own, or a preassign
    // space's — or the popover paints under the pending-invitations section
    // that follows it (plan §7 R8).
    formRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'flex-start',
      gap: 9.6,
      zIndex: 0,
      position: 'relative',
    },
    formRowRaised: {
      zIndex: 30,
    },
    personField: {
      flexGrow: 2,
      flexShrink: 1,
      minWidth: 200,
      minHeight: 30,
      paddingVertical: 4.8,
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
    // Raised with whichever space row is open: the submit button in
    // `actions` is a later sibling inside `formRow`, and the last space
    // row's open list overflows this block's own box. See this file's own
    // docblock.
    preassign: {
      gap: 4,
      marginTop: 4.8,
      marginBottom: 4.8,
      position: 'relative',
      zIndex: 0,
    },
    preassignRaised: {
      zIndex: 30,
    },
    spaceRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 9.6,
      paddingVertical: 3.2,
      zIndex: 0,
      position: 'relative',
    },
    // Same countermeasure as `formRow`, per space row — each is its own
    // stacking context (`View`'s own `position: relative; z-index: 0`), so
    // without this an open dropdown on any row but the last would paint
    // under the rows below it. Only one space row is ever open at a time
    // (`openSpaceRoleId`), so raising just that row is enough.
    spaceRowRaised: {
      zIndex: 30,
    },
    teamsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 4,
    },
    actions: {
      marginTop: 4.8,
    },
    invitesTable: {
      gap: 0,
    },
    inviteRowLine: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 12.8,
      paddingVertical: 9.6,
      borderBottomWidth: 1,
      borderBottomStyle: 'solid',
      borderBottomColor: tokens.line,
    },
    inviteWho: {
      flexGrow: 2,
      flexBasis: 200,
      minWidth: 0,
      gap: 2.4,
    },
    inviteWhoLine: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6.4,
    },
    inviteWhoText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.6,
      lineHeight: 18,
      color: tokens.ink,
    },
    inviteGrants: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.2,
      lineHeight: 16,
      color: tokens.muted,
    },
    inviteUntil: {
      flexGrow: 1,
      flexBasis: 120,
      minWidth: 100,
      fontFamily: tokens['font-sans'],
      fontSize: 12.2,
      lineHeight: 16,
      color: tokens.muted,
    },
    revokeText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.2,
      fontWeight: 600,
      lineHeight: 16,
      textDecorationLine: 'underline',
      color: tokens.brick,
    },
    revokeHovered: {
      opacity: 0.8,
    },
  });

  function toggleTeam(id: number): void {
    setSelectedTeamIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  function toggleSpace(id: number): void {
    setSelectedSpaceIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  function handleAddMember(): void {
    props.onAddMember({
      role: roleValue,
      person: personValue,
      teamIds: selectedTeamIds,
      spaceGrants: selectedSpaceIds.map((id) => ({ id, role: spaceRoleValues[id] ?? 'editor' })),
    });
  }

  const showPreassign = props.preassign.teams.length > 0 || props.preassign.spaces.length > 0;

  return (
    <View style={styles.page} testID={props.testID ?? 'workspace-people'}>
      {(props.formErrors ?? []).length > 0 && (
        <Notice tone="danger" testID="workspace-people-errors">
          <View>
            {(props.formErrors ?? []).map((message, index) => (
              <Text key={`${index}-${message}`} style={styles.error}>
                {message}
              </Text>
            ))}
          </View>
        </Notice>
      )}

      {/* -------------------------------------------------------- roster --- */}
      <SettingsHeading label={props.text.people} icon={props.peopleIcon} anchor="workspace-people" testID="workspace-people-heading" />
      <SettingsHint>{props.text.peopleHint}</SettingsHint>

      {props.members.length === 0 ? (
        <SettingsHint testID="workspace-people-none">{props.text.peopleNone}</SettingsHint>
      ) : (
        <View
          style={[styles.roster, openRoleRowId !== null && styles.rosterRaised]}
          testID="workspace-people-table"
        >
          {props.members.map((member) => {
            const row: PeopleRowProps = {
              id: member.id,
              name: member.name,
              email: member.email,
              role: member.role,
              roleLabel: member.roleLabel,
              roleFieldLabel: props.text.inviteRoleLabel,
              suspended: member.suspended,
              seat: member.seat,
              seatLine: member.seatLine,
              lastAdmin: member.lastAdmin,
              suspendLabel: member.suspendLabel,
              removeLabel: member.removeLabel,
              isMe: member.id === props.me,
              youChipLabel: props.text.you,
              suspendedChipLabel: props.text.suspendedChip,
              onlyAdminLabel: props.text.onlyAdmin,
              canEdit: props.canEdit,
              memberRoles: props.memberRoles,
              roleSaveLabel: props.text.roleSave,
              roleOpen: openRoleRowId === member.id,
              onRoleOpenChange: (open) => setOpenRoleRowId(open ? member.id : null),
              onRoleSave: (role) => props.onRoleSave(member.id, role),
              onSuspendToggle: () => props.onSuspendToggle(member.id),
              onRemove: () => props.onRemoveMember(member.id),
              testID: `workspace-people-row-${member.id}`,
            };

            return <PeopleRow key={member.id} {...row} />;
          })}
        </View>
      )}

      {/* --------------------------------------------------- add or invite - */}
      {props.canEdit && (
        <>
          <SettingsHeading label={props.text.add} icon={props.addIcon} anchor="workspace-add" testID="workspace-add-heading" />
          <SettingsHint>{props.text.addHint}</SettingsHint>
          <SettingsHint>{props.text.addLinkNote}</SettingsHint>
          <SettingsHint>{props.text.seatNote}</SettingsHint>

          {props.invitationUrl !== '' && (
            <Notice tone="success" testID="workspace-invite-made">
              <View style={styles.inviteBanner}>
                {props.invitationFor !== null && <Text style={styles.inviteBannerText}>{props.invitationFor}</Text>}
                <View style={styles.inviteRow}>
                  <TextInput
                    defaultValue={props.invitationUrl}
                    editable={false}
                    selectTextOnFocus
                    accessibilityLabel={props.text.inviteLinkLabel}
                    style={styles.inviteField}
                    testID="workspace-invite-link"
                  />
                  <Button
                    label={props.text.inviteCopy}
                    icon={props.copyIcon}
                    tone="ghost"
                    onPress={props.onCopyInviteLink}
                    testID="workspace-invite-copy"
                  />
                </View>
              </View>
            </Notice>
          )}

          <View
            style={[styles.formRow, (addRoleOpen || spaceRoleOpen) && styles.formRowRaised]}
            testID="workspace-add-form"
          >
            <RoleDropdown
              value={roleValue}
              options={props.memberRoles}
              ariaLabel={props.text.inviteRoleLabel}
              onChange={setRoleValue}
              open={addRoleOpen}
              onOpenChange={setAddRoleOpen}
              testID="workspace-add-role"
            />

            <TextInput
              defaultValue={personValue}
              onChangeText={setPersonValue}
              placeholder={props.text.addPlaceholder}
              // ⚠️ `placeholderTextColor` IS `--faint`, NOT `color` — see
              // `TaskDetailView.tsx`'s own note on the same fix.
              placeholderTextColor={tokens.faint}
              accessibilityLabel={props.text.addPlaceholder}
              autoComplete="off"
              spellCheck={false}
              editable={props.addingMember !== true}
              style={styles.personField}
              testID="workspace-add-person"
            />

            {showPreassign && (
              <View
                style={[styles.preassign, spaceRoleOpen && styles.preassignRaised]}
                testID="workspace-preassign"
              >
                <SettingsHint>{props.text.preassignHint}</SettingsHint>

                {props.preassign.teams.length > 0 && (
                  <FieldRow label={props.text.preassignTeams} testID="workspace-preassign-teams">
                    <View style={styles.teamsRow}>
                      {props.preassign.teams.map((team) => (
                        <Tick
                          key={team.id}
                          checked={selectedTeamIds.includes(team.id)}
                          label={team.name}
                          onPress={() => toggleTeam(team.id)}
                          testID={`workspace-preassign-team-${team.id}`}
                        />
                      ))}
                    </View>
                  </FieldRow>
                )}

                {props.preassign.spaces.length > 0 && (
                  <FieldRow label={props.text.preassignSpaces} testID="workspace-preassign-spaces">
                    <View>
                      {props.preassign.spaces.map((space) => {
                        const open = openSpaceRoleId === space.id;

                        return (
                          <View
                            key={space.id}
                            style={[styles.spaceRow, open && styles.spaceRowRaised]}
                            testID={`workspace-preassign-space-row-${space.id}`}
                          >
                            <Tick
                              checked={selectedSpaceIds.includes(space.id)}
                              label={space.name}
                              onPress={() => toggleSpace(space.id)}
                              testID={`workspace-preassign-space-${space.id}`}
                            />
                            <RoleDropdown
                              value={spaceRoleValues[space.id] ?? 'editor'}
                              options={props.preassign.roles}
                              ariaLabel={props.preassign.roleAriaLabels[space.id] ?? props.text.preassignSpaces}
                              onChange={(role) => setSpaceRoleValues((values) => ({ ...values, [space.id]: role }))}
                              open={open}
                              onOpenChange={(next) => setOpenSpaceRoleId(next ? space.id : null)}
                              testID={`workspace-preassign-space-role-${space.id}`}
                            />
                          </View>
                        );
                      })}
                    </View>
                  </FieldRow>
                )}
              </View>
            )}

            <View style={styles.actions}>
              <Button
                label={props.text.addDo}
                icon={props.addDoIcon}
                onPress={handleAddMember}
                disabled={props.addingMember === true}
                testID="workspace-add-do"
              />
            </View>
          </View>

          {/* ------------------------------------------- links nobody took - */}
          <SettingsHeading label={props.text.invitesPending} anchor="workspace-invites-pending" testID="workspace-invites-pending-heading" />

          {props.invitationsPending.length === 0 ? (
            <SettingsHint testID="workspace-invites-pending-none">{props.text.invitesPendingNone}</SettingsHint>
          ) : (
            <View style={styles.invitesTable} testID="workspace-invites-table">
              {props.invitationsPending.map((pending) => (
                <View key={pending.id} style={styles.inviteRowLine} testID={`workspace-invite-row-${pending.id}`}>
                  <View style={styles.inviteWho}>
                    <View style={styles.inviteWhoLine}>
                      <Text style={styles.inviteWhoText}>{pending.who}</Text>
                      <ChipRow chips={[{ label: pending.roleLabel }]} />
                    </View>
                    {pending.grantsLine !== '' && <Text style={styles.inviteGrants}>{pending.grantsLine}</Text>}
                  </View>

                  <Text style={styles.inviteUntil}>{pending.untilLine}</Text>

                  <Pressable
                    role="button"
                    onPress={() => props.onRevokeInvitation(pending.id)}
                    style={({ hovered }) => [hovered && styles.revokeHovered]}
                  >
                    <Text style={styles.revokeText}>{props.text.inviteRevoke}</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          )}
        </>
      )}
    </View>
  );
}
