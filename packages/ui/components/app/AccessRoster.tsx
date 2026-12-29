/**
 * The audience popover's BODY: the visibility choice, the members list with
 * its add row, the team grants list with its add row, the two empty states,
 * and the foot (copy link, publish & manage). The React twin of
 * `resources/views/app/partials/space-access.blade.php`, read in full for
 * this port (the fragment `space-panel.js` fetches into
 * `#tasks-space-access-body`), plus the copy-link/publish-manage foot from
 * `space-access-pop.blade.php`.
 *
 * ⚠️ TIER A. Placement, the `fetch` that loads `access` on first open, and
 * the clipboard write behind `onCopyLink` all live in `web/app/board/
 * MastHost.tsx` (4d) — this component draws what it is handed and reports
 * every act through a callback.
 *
 * ⚠️ READABLE BY ANYONE WHO CAN OPEN THE BOARD; `canManage` GATES THE
 * CONTROLS ONLY (the contract's own words for the `access` prop). A viewer
 * still sees the visibility fact, the member list and the team list — just
 * no selects, no remove/revoke buttons, and no add rows. Copy Link is drawn
 * for a viewer too: Blade's own foot draws it unconditionally and gates only
 * "Publish & manage" on `canManage`.
 *
 * ⚠️ THE SOLE OWNER'S ROW IS DISABLED, PRESENTATION ONLY. `member.locked`
 * disables that row's role select and remove button and carries
 * `lockedNote` as both the accessible name and the native `title` tooltip —
 * `@piju/ui`'s `Pressable`/`TextInput`-adjacent primitives set `title`
 * through a ref straight onto the DOM node (see `packages/ui/primitives.tsx`'s
 * `useTitledRef`), so the hint still shows on hover even though the control
 * is disabled; Blade needed a non-disabled wrapper span for exactly this
 * reason and this file does not, because a native `title` attribute's hover
 * tooltip is not gated on the element accepting pointer events the way a
 * JS-driven one would be. The 422 the server still answers with
 * ("That would leave the space with no owner.") reaches this component
 * through `props.error`, same as every other refusal — `locked` is decoration,
 * never the guarantee.
 *
 * ⚠️ NO CONFIRMATION ON REMOVE OR REVOKE. `onRemoveMember`/`onRevokeTeam`
 * fire on a single press, exactly as `space-access.blade.php`'s own controls
 * do today — adding a confirm step is a product decision for the checkpoint,
 * not this batch's to make.
 *
 * ⚠️ TEAMS ARE NEVER OWNERS. `teamRoles` is `editor | commenter | viewer`;
 * `memberRoles` is `owner | editor | commenter | viewer`. Both arrive
 * pre-built from the wire — this file does not filter either list itself.
 *
 * ⚠️ `RoleControl`/`RoleMenu` BELOW ARE A LOCAL, UNEXPORTED STAND-IN FOR
 * `resources/js/ui/settings/Select.tsx` — NOT a second copy of that
 * component's logic so much as a narrower one. `Select` always draws a
 * visible caption above its control; none of `space-access.blade.php`'s
 * five selects (visibility, two role pickers, two candidate pickers) show a
 * visible label of their own — only `aria-label`, with the SECTION heading
 * carrying the visible word ("Who can see", "Members", "Teams"). Reusing
 * `Select` here would put a redundant caption over every row in a list that
 * may hold a dozen people. This is a design choice, not a contract reading —
 * flagged for the checkpoint in case the product wants the two unified. The
 * one thing they no longer differ on is where the open list goes: it is in
 * flow in both, and `roleSelectStyles`'s own docblock records what the
 * overlay cost here.
 *
 * ⚠️ TWO LABELS `access.<…>`/`MastLabels` DO NOT NAME: this component needs
 * six strings the Blade partial draws (`app.add_member`, `app.add_team`,
 * `app.role`, `app.add`, `app.remove_member`, `app.revoke_team`) that are
 * NOT fields on `MastLabels` and NOT fields on the `access` prop as the
 * contract types either — see `<SCRATCH>/files-props-contract.md`'s
 * `MastLabels` and `access` blocks, neither of which carries them. These are
 * EXISTING lang keys (already used by the Blade partial this ports; no
 * `TODO(lang)` is needed), simply missing from the TypeScript prop contract.
 * `AccessRosterLabels` below names the six this file needs; 4a/4d need to
 * add them to the `access` prop (or to `MastLabels`) and wire them through —
 * reported here rather than invented into the wire silently.
 *
 * ⚠️ `Avatar` IS 4b's FILE AND DID NOT EXIST WHEN THIS WAS WRITTEN — see
 * `Mast.tsx`'s own docblock for the same note; imported here with the same
 * guessed prop names (`initials`, `avatar`, `team`).
 *
 * ⚠️ FIXER ROUND, PRIVILEGE ESCALATION: the add row's role select used to be
 * seeded from `memberRoles[0]` (`owner`) — an untouched picker granted a new
 * member ownership of the board on a single press, no confirmation anywhere.
 * `addMemberRoles` (`editor` first, `SpaceMast::access()`'s own order) is the
 * ONLY list the add row's default may come from now; `memberRoles` keeps its
 * `owner`-first order for the EXISTING-member selects, which need it. See
 * `addMemberRoles`'s own doc below.
 *
 * ⚠️ `props.busy` NOW DISABLES THE WRITES THIS FILE CAN FIRE (both add-go
 * buttons, remove, revoke) so a press mid-flight cannot queue a second write
 * behind the first — it was declared and never read before this round.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens, type Tokens } from '@piju/ui/tokens';
import { Avatar } from '@piju/ui/components/app/Avatar';
import { PhoneMenu, useSpaceSettingsPhone } from '@piju/ui/components/app/spaceSettings/phone';

export interface AccessMember {
  id: number;
  name: string;
  initials: string;
  avatar: string | null;
  role: string;
  roleLabel: string;
  /** The sole owner: presentation only, see this file's own docblock. */
  locked: boolean;
}

export interface AccessTeamGrant {
  id: number;
  name: string;
  initials: string;
  role: string;
  roleLabel: string;
}

export interface AccessCandidate {
  id: number;
  name: string;
  initials: string;
  avatar: string | null;
}

export interface AccessTeamCandidate {
  id: number;
  name: string;
  initials: string;
}

export interface AccessRoleOption {
  value: string;
  label: string;
}

/**
 * The strings this file draws. `whoCanSee`/`members`/`teams`/`copyLink`/
 * `publishManage` are on `MastLabels` already; `addMember` through
 * `revokeTeam` are the six the contract's `MastLabels`/`access` types are
 * missing — see this file's own docblock.
 */
export interface AccessRosterLabels {
  whoCanSee: string;
  members: string;
  teams: string;
  copyLink: string;
  publishManage: string;
  addMember: string;
  addTeam: string;
  role: string;
  add: string;
  removeMember: string;
  revokeTeam: string;
}

export interface AccessRosterProps {
  canManage: boolean;
  visibilityValue: string;
  visibilityChoices: AccessRoleOption[];
  members: AccessMember[];
  teams: AccessTeamGrant[];
  /** Module viewers not yet members — the candidates to add. */
  assignable: AccessCandidate[];
  grantableTeams: AccessTeamCandidate[];
  /**
   * The EXISTING-member role select's own options — `owner` first, because a
   * current owner's row must show `owner` selected. ⚠️ NOT the add row's
   * options — see `addMemberRoles`. Reordering this to "fix" the add row is
   * the mistake that shipped the privilege-escalation regression: the add row
   * has its own, differently-ordered list for exactly this reason.
   */
  memberRoles: AccessRoleOption[];
  /**
   * The add row's own options, `editor` first — `SpaceMast::access()`'s
   * `addMemberRoles`, deliberately a different order from `memberRoles`
   * above. `space-access.blade.php:121`'s own add row used
   * `['editor', 'commenter', 'viewer', 'owner']`; seeding the add row from
   * `memberRoles[0]` (`owner`) instead is the bug this field exists to
   * prevent — pressing + on an untouched picker must never grant ownership.
   */
  addMemberRoles: AccessRoleOption[];
  teamRoles: AccessRoleOption[];
  emptyMembers: string;
  emptyTeams: string;
  lockedNote: string;
  /** `space_path($space, '/settings')` — null unless `canManage` (mirrors `mast.settingsHref`). */
  manageHref: string | null;
  busy: boolean;
  error: string | null;
  labels: AccessRosterLabels;
  onVisibility: (value: string) => void;
  onAddMember: (id: number, role: string) => void;
  onMemberRole: (id: number, role: string) => void;
  onRemoveMember: (id: number) => void;
  onAddTeam: (id: number, role: string) => void;
  onTeamRole: (id: number, role: string) => void;
  onRevokeTeam: (id: number) => void;
  onCopyLink: () => void;
  onNavigate: (href: string) => void;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

const GLYPH = {
  eye: 'fas fa-eye',
  user: 'fas fa-user',
  users: 'fas fa-users',
  plus: 'fas fa-plus',
  xmark: 'fas fa-xmark',
  link: 'fas fa-link',
  globe: 'fas fa-globe',
} as const;

interface RoleSelectStyleProps {
  tokens: Tokens;
}

/**
 * ⚠️ THE CONTROL AND ITS MENU ARE TWO COMPONENTS, AND THEY WERE ONE UNTIL THIS
 * COMMIT — because the menu can no longer live inside the control's own box.
 * It used to be `position: absolute`, which lost twice over on both hosts that
 * draw this roster (`SpacePopovers.tsx`'s card popover and `MastHost.tsx`'s
 * board one), since the two share `.tasks-space-access-pop`:
 *
 *   1. That panel is `overflow-y: auto` (`app.css:17876`) so a tall roster can
 *      scroll. `overflow-x: visible` beside a non-visible `overflow-y` computes
 *      to `auto`, so the panel is a scroll box in BOTH axes and clipped the
 *      open menu at its own bottom edge — with six teams in the workspace,
 *      124px of the list was cut off, which is the bug as it was reported.
 *   2. Every react-native-web `View` is `position: relative; z-index: 0`, so
 *      each is its own stacking context: `zIndex: 10` could only win INSIDE
 *      this select, never against later siblings, and the empty sentence and
 *      the foot buttons painted over what was left of the menu.
 *
 * A menu that escapes that scroll box has to be measured and placed from
 * outside it, which is Tier B work this component cannot do and a phone has no
 * use for. `ui/settings/Select.tsx` already answered the same question the
 * same way — see its own docblock — so the list opens IN FLOW, grows the
 * panel, and the panel scrolls to it.
 *
 * ⚠️ IN FLOW IS ALSO WHY THE MENU IS NOT A CHILD OF THE CONTROL. A row here is
 * `flexDirection: 'row', alignItems: 'center'`: a list inside one of its items
 * makes the whole row as tall as the list, and centres every OTHER control —
 * the role picker, the `+`, the name, the ✕ — against that height, so they
 * drift to the middle of the open menu. The menu is drawn by the caller,
 * under the whole row, and `AccessRoster` owns the single `openPick` that says
 * which control it belongs to.
 *
 * ⚠️ ONE MENU AT A TIME, which is also new: `open` used to be each select's own
 * `useState`, so a reader could leave the member picker open, open the role
 * picker beside it, and have two lists down the panel at once.
 */
function roleSelectStyles({ tokens }: RoleSelectStyleProps) {
  return StyleSheet.create({
    control: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingBlock: 5.6,
      paddingInline: 9.6,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    controlDisabled: {
      opacity: 0.5,
    },
    valueText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      color: tokens.ink,
    },
    disclosure: {
      // ⚠️ `tokens['font-sans']` IS REQUIRED ON EVERY `<Text>` — react-native-web
      // inherits neither font nor colour, so a `<Text>` missing this draws in
      // the browser default (`-apple-system`) instead of the product's face.
      // This one was missing it.
      fontFamily: tokens['font-sans'],
      fontSize: 10,
      color: tokens.muted,
    },
    list: {
      marginTop: 4,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      // Keeps `optionOn`'s tint inside the corners — `ui/settings/Select.tsx`'s
      // own list carries this for the same reason.
      overflow: 'hidden',
    },
    option: {
      paddingBlock: 7.2,
      paddingInline: 11.2,
    },
    optionOn: {
      backgroundColor: tokens['accent-tint'],
    },
    optionText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      color: tokens.ink,
    },
  });
}

interface RoleControlProps {
  value: string;
  options: AccessRoleOption[];
  accessibilityLabel: string;
  disabled?: boolean;
  open: boolean;
  onToggle: () => void;
  /** What picking an option in the inline list does — the phone's native menu runs the same. */
  onChange: (next: string) => void;
  testID?: string;
}

/** The closed control. See `roleSelectStyles`'s own docblock for why its menu is a separate component. */
function RoleControl(props: RoleControlProps): React.ReactElement {
  const styles = roleSelectStyles({ tokens: useTokens() });
  const current = props.options.find((option) => option.value === props.value);

  return (
    <PhoneMenu label={props.accessibilityLabel} value={props.value} options={props.options} onChange={props.onChange} disabled={props.disabled}>
      <Pressable
        role="combobox"
        disabled={props.disabled}
        accessibilityLabel={props.accessibilityLabel}
        accessibilityState={{ expanded: props.open }}
        onPress={props.onToggle}
        style={[styles.control, props.disabled === true && styles.controlDisabled]}
        testID={props.testID === undefined ? undefined : `${props.testID}-control`}
      >
        <Text style={styles.valueText}>{current?.label ?? ''}</Text>
        <Text style={styles.disclosure}>{props.open ? '▲' : '▼'}</Text>
      </Pressable>
    </PhoneMenu>
  );
}

interface RoleMenuProps {
  value: string;
  options: AccessRoleOption[];
  accessibilityLabel: string;
  onChange: (next: string) => void;
  testID?: string;
}

/** A `RoleControl`'s open list, drawn by the caller under the whole row — see `roleSelectStyles`'s own docblock. */
function RoleMenu(props: RoleMenuProps): React.ReactElement {
  const styles = roleSelectStyles({ tokens: useTokens() });

  return (
    <View
      role="listbox"
      accessibilityLabel={props.accessibilityLabel}
      style={styles.list}
      testID={props.testID === undefined ? undefined : `${props.testID}-list`}
    >
      {props.options.map((option) => (
        <Pressable
          key={option.value}
          role="option"
          accessibilityLabel={option.label}
          accessibilityState={{ selected: option.value === props.value }}
          onPress={() => props.onChange(option.value)}
          style={[styles.option, option.value === props.value && styles.optionOn]}
          testID={props.testID === undefined ? undefined : `${props.testID}-option-${option.value}`}
        >
          <Text style={styles.optionText}>{option.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function AccessRoster(props: AccessRosterProps): React.ReactElement {
  const tokens = useTokens();

  const [addMemberId, setAddMemberId] = useState('');
  // ⚠️ SECURITY — `addMemberRoles`, NEVER `memberRoles`, SEEDS THIS. See this
  // file's own docblock on `addMemberRoles` and `SpaceMast::access()`'s own
  // note: `memberRoles[0]` is `owner`, so seeding the add row from it granted
  // a new member ownership of the board on an untouched picker.
  const [addMemberRole, setAddMemberRole] = useState(props.addMemberRoles[0]?.value ?? '');
  const [addTeamId, setAddTeamId] = useState('');
  const [addTeamRole, setAddTeamRole] = useState(props.teamRoles[0]?.value ?? '');
  // ⚠️ FOR THE HOVER STYLE FUNCTION CANNOT REACH: the ✕'s own glyph colour —
  // see `NoteGroup.tsx`'s own `renameHovered`/`deleteHovered` for the same
  // fix. One id per list, since only one row is hoverable at a time.
  const [memberRemoveHoverId, setMemberRemoveHoverId] = useState<number | null>(null);
  const [teamRevokeHoverId, setTeamRevokeHoverId] = useState<number | null>(null);
  // ⚠️ ONE OPEN MENU FOR THE WHOLE ROSTER, held by the `testID` of the control
  // it belongs to — see `roleSelectStyles`'s own docblock. Each select used to
  // own its own `open`, so two lists could stand open down the panel at once.
  const [openPick, setOpenPick] = useState<string | null>(null);
  const phone = useSpaceSettingsPhone() !== null;

  const styles = StyleSheet.create({
    root: {
      gap: 14.4,
    },
    block: {
      gap: 6.4,
    },
    sectionHead: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
    },
    sectionIcon: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      // ⚠️ ICON-ONLY `<Text>` — pinned to its own fontSize, or the family
      // change shifts the glyph inside its line box.
      lineHeight: 12.8,
      color: tokens.muted,
    },
    sectionTitle: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      fontWeight: 700,
      color: tokens.muted,
      textTransform: 'uppercase',
      letterSpacing: 0.3,
    },
    fact: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.muted,
    },
    addRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
    },
    addGo: {
      width: 28,
      height: 28,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8,
      backgroundColor: tokens.accent,
    },
    // The phone's 44pt touch target — the web's 28px button is a mouse's.
    addGoPhone: {
      width: 44,
      height: 44,
    },
    addGoDisabled: {
      opacity: 0.5,
    },
    // `.nl-btn-primary:hover` (`dispatch-shell.css:221`) — both add buttons
    // wear `nl-btn nl-btn-primary nl-btn-sm tasks-access-go`
    // (`space-access.blade.php:126`/`:236`).
    addGoHovered: {
      backgroundColor: tokens['accent-deep'],
    },
    addGoGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 12,
      color: tokens['on-accent'],
    },
    list: {
      gap: 0,
    },
    // ⚠️ THE RULE IS ON `rowBlock`, NOT HERE, so an open role menu sits above
    // the divider rather than below it — `rowBlock` is the column that holds
    // the row and its menu.
    rowBlock: {
      borderBottomWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingBlock: 6.4,
    },
    // `block`'s own `gap` already spaces a menu opened under an add row; a row
    // is its own column and has none, so its menu states the air itself.
    rowMenu: {
      marginBottom: 6.4,
    },
    rowName: {
      flex: 1,
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.ink,
    },
    roleLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
    },
    removeBtn: {
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 6,
    },
    removeGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 12,
      color: tokens.muted,
    },
    // `.tasks-icon-button--danger:hover` (`app.css:4861`) — both remove
    // controls wear `tasks-icon-button tasks-icon-button--danger`
    // (`space-access.blade.php:180`/`:266`).
    removeBtnHovered: {
      backgroundColor: tokens['brick-tint'],
    },
    removeGlyphHovered: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 12,
      color: tokens.brick,
    },
    empty: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.faint,
      paddingBlock: 6.4,
    },
    foot: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: 4,
    },
    footBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingBlock: 7,
      paddingInline: 13,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
    },
    footBtnText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: 700,
      color: tokens.ink,
    },
    // `.nl-btn-ghost:hover` (`dispatch-shell.css:249`) — both foot buttons
    // wear `nl-btn nl-btn-ghost nl-btn-sm` (`space-access-pop.blade.php:49`/`:74`).
    // Only the border moves; this button's own colour is already `ink`.
    footBtnHovered: {
      borderColor: tokens.faint,
    },
    error: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens['brick-ink'],
    },
  });

  const currentVisibilityLabel = props.visibilityChoices.find((choice) => choice.value === props.visibilityValue)?.label ?? '';

  function togglePick(id: string): void {
    setOpenPick((was) => (was === id ? null : id));
  }

  /** Every menu closes on a choice — the press that opened it is the only one that leaves it open. */
  function choosePick(apply: () => void): void {
    setOpenPick(null);
    apply();
  }

  const memberCandidates: AccessRoleOption[] = [
    { value: '', label: props.labels.addMember },
    ...props.assignable.map((a) => ({ value: String(a.id), label: a.name })),
  ];

  const teamCandidates: AccessRoleOption[] = [
    { value: '', label: props.labels.addTeam },
    ...props.grantableTeams.map((t) => ({ value: String(t.id), label: t.name })),
  ];

  function handleAddMember(): void {
    if (addMemberId === '') return;

    props.onAddMember(Number(addMemberId), addMemberRole);
    setAddMemberId('');
  }

  function handleAddTeam(): void {
    if (addTeamId === '') return;

    props.onAddTeam(Number(addTeamId), addTeamRole);
    setAddTeamId('');
  }

  return (
    <View style={styles.root} testID={props.testID ?? 'access-roster'}>
      <View style={styles.block}>
        <View style={styles.sectionHead}>
          <Text style={styles.sectionIcon}>{props.icon(GLYPH.eye)}</Text>
          <Text style={styles.sectionTitle}>{props.labels.whoCanSee}</Text>
        </View>

        {props.canManage ? (
          <>
            <RoleControl
              value={props.visibilityValue}
              options={props.visibilityChoices}
              accessibilityLabel={props.labels.whoCanSee}
              open={openPick === 'access-visibility'}
              onToggle={() => togglePick('access-visibility')}
              onChange={(next) => choosePick(() => props.onVisibility(next))}
              testID="access-visibility"
            />

            {openPick === 'access-visibility' && (
              <RoleMenu
                value={props.visibilityValue}
                options={props.visibilityChoices}
                accessibilityLabel={props.labels.whoCanSee}
                onChange={(next) => choosePick(() => props.onVisibility(next))}
                testID="access-visibility"
              />
            )}
          </>
        ) : (
          <Text style={styles.fact} testID="access-visibility-fact">
            {currentVisibilityLabel}
          </Text>
        )}
      </View>

      <View style={styles.block}>
        <View style={styles.sectionHead}>
          <Text style={styles.sectionIcon}>{props.icon(GLYPH.user)}</Text>
          <Text style={styles.sectionTitle}>{props.labels.members}</Text>
        </View>

        {props.canManage && (
          <>
            <View style={styles.addRow} testID="access-member-add">
              <RoleControl
                value={addMemberId}
                options={memberCandidates}
                accessibilityLabel={props.labels.addMember}
                open={openPick === 'access-member-pick'}
                onToggle={() => togglePick('access-member-pick')}
                onChange={(next) => choosePick(() => setAddMemberId(next))}
                testID="access-member-pick"
              />

              <RoleControl
                value={addMemberRole}
                options={props.addMemberRoles}
                accessibilityLabel={props.labels.role}
                open={openPick === 'access-member-role-pick'}
                onToggle={() => togglePick('access-member-role-pick')}
                onChange={(next) => choosePick(() => setAddMemberRole(next))}
                testID="access-member-role-pick"
              />

              <Pressable
                role="button"
                disabled={addMemberId === '' || props.busy}
                onPress={handleAddMember}
                accessibilityLabel={props.labels.add}
                title={props.labels.add}
                style={({ hovered }) => [
                  styles.addGo,
                  phone && styles.addGoPhone,
                  hovered && styles.addGoHovered,
                  (addMemberId === '' || props.busy) && styles.addGoDisabled,
                ]}
                testID="access-member-go"
              >
                <Text style={styles.addGoGlyph}>{props.icon(GLYPH.plus)}</Text>
              </Pressable>
            </View>

            {openPick === 'access-member-pick' && (
              <RoleMenu
                value={addMemberId}
                options={memberCandidates}
                accessibilityLabel={props.labels.addMember}
                onChange={(next) => choosePick(() => setAddMemberId(next))}
                testID="access-member-pick"
              />
            )}

            {openPick === 'access-member-role-pick' && (
              <RoleMenu
                value={addMemberRole}
                options={props.addMemberRoles}
                accessibilityLabel={props.labels.role}
                onChange={(next) => choosePick(() => setAddMemberRole(next))}
                testID="access-member-role-pick"
              />
            )}
          </>
        )}

        <View style={styles.list} testID="access-member-list">
          {props.members.length === 0 ? (
            <Text style={styles.empty} testID="access-member-empty">
              {props.emptyMembers}
            </Text>
          ) : (
            props.members.map((member) => (
              <View key={member.id} style={styles.rowBlock} testID={`access-member-${member.id}`}>
                <View style={styles.row}>
                  <Avatar initials={member.initials} avatar={member.avatar} team={false} />
                  <Text style={styles.rowName} numberOfLines={1}>
                    {member.name}
                  </Text>

                  {props.canManage ? (
                    <>
                      <RoleControl
                        value={member.role}
                        options={props.memberRoles}
                        disabled={member.locked}
                        accessibilityLabel={props.labels.role}
                        open={openPick === `access-member-role-${member.id}`}
                        onToggle={() => togglePick(`access-member-role-${member.id}`)}
                        onChange={(next) => choosePick(() => props.onMemberRole(member.id, next))}
                        testID={`access-member-role-${member.id}`}
                      />

                      <Pressable
                        role="button"
                        disabled={member.locked || props.busy}
                        onPress={() => props.onRemoveMember(member.id)}
                        accessibilityLabel={member.locked ? props.lockedNote : props.labels.removeMember}
                        title={member.locked ? props.lockedNote : props.labels.removeMember}
                        onHoverIn={() => setMemberRemoveHoverId(member.id)}
                        onHoverOut={() => setMemberRemoveHoverId((current) => (current === member.id ? null : current))}
                        style={({ hovered }) => [styles.removeBtn, hovered && styles.removeBtnHovered]}
                        testID={`access-member-remove-${member.id}`}
                      >
                        <Text style={memberRemoveHoverId === member.id ? styles.removeGlyphHovered : styles.removeGlyph}>
                          {props.icon(GLYPH.xmark)}
                        </Text>
                      </Pressable>
                    </>
                  ) : (
                    <Text style={styles.roleLabel}>{member.roleLabel}</Text>
                  )}
                </View>

                {openPick === `access-member-role-${member.id}` && (
                  <View style={styles.rowMenu}>
                    <RoleMenu
                      value={member.role}
                      options={props.memberRoles}
                      accessibilityLabel={props.labels.role}
                      onChange={(next) => choosePick(() => props.onMemberRole(member.id, next))}
                      testID={`access-member-role-${member.id}`}
                    />
                  </View>
                )}
              </View>
            ))
          )}
        </View>
      </View>

      <View style={styles.block}>
        <View style={styles.sectionHead}>
          <Text style={styles.sectionIcon}>{props.icon(GLYPH.users)}</Text>
          <Text style={styles.sectionTitle}>{props.labels.teams}</Text>
        </View>

        {props.canManage && (
          <>
            <View style={styles.addRow} testID="access-team-add">
              <RoleControl
                value={addTeamId}
                options={teamCandidates}
                accessibilityLabel={props.labels.addTeam}
                open={openPick === 'access-team-pick'}
                onToggle={() => togglePick('access-team-pick')}
                onChange={(next) => choosePick(() => setAddTeamId(next))}
                testID="access-team-pick"
              />

              <RoleControl
                value={addTeamRole}
                options={props.teamRoles}
                accessibilityLabel={props.labels.role}
                open={openPick === 'access-team-role-pick'}
                onToggle={() => togglePick('access-team-role-pick')}
                onChange={(next) => choosePick(() => setAddTeamRole(next))}
                testID="access-team-role-pick"
              />

              <Pressable
                role="button"
                disabled={addTeamId === '' || props.busy}
                onPress={handleAddTeam}
                accessibilityLabel={props.labels.add}
                title={props.labels.add}
                style={({ hovered }) => [
                  styles.addGo,
                  phone && styles.addGoPhone,
                  hovered && styles.addGoHovered,
                  (addTeamId === '' || props.busy) && styles.addGoDisabled,
                ]}
                testID="access-team-go"
              >
                <Text style={styles.addGoGlyph}>{props.icon(GLYPH.plus)}</Text>
              </Pressable>
            </View>

            {openPick === 'access-team-pick' && (
              <RoleMenu
                value={addTeamId}
                options={teamCandidates}
                accessibilityLabel={props.labels.addTeam}
                onChange={(next) => choosePick(() => setAddTeamId(next))}
                testID="access-team-pick"
              />
            )}

            {openPick === 'access-team-role-pick' && (
              <RoleMenu
                value={addTeamRole}
                options={props.teamRoles}
                accessibilityLabel={props.labels.role}
                onChange={(next) => choosePick(() => setAddTeamRole(next))}
                testID="access-team-role-pick"
              />
            )}
          </>
        )}

        <View style={styles.list} testID="access-team-list">
          {props.teams.length === 0 ? (
            <Text style={styles.empty} testID="access-team-empty">
              {props.emptyTeams}
            </Text>
          ) : (
            props.teams.map((grant) => (
              <View key={grant.id} style={styles.rowBlock} testID={`access-team-${grant.id}`}>
                <View style={styles.row}>
                  <Avatar initials={grant.initials} avatar={null} team />
                  <Text style={styles.rowName} numberOfLines={1}>
                    {grant.name}
                  </Text>

                  {props.canManage ? (
                    <>
                      <RoleControl
                        value={grant.role}
                        options={props.teamRoles}
                        accessibilityLabel={props.labels.role}
                        open={openPick === `access-team-role-${grant.id}`}
                        onToggle={() => togglePick(`access-team-role-${grant.id}`)}
                        onChange={(next) => choosePick(() => props.onTeamRole(grant.id, next))}
                        testID={`access-team-role-${grant.id}`}
                      />

                      <Pressable
                        role="button"
                        disabled={props.busy}
                        onPress={() => props.onRevokeTeam(grant.id)}
                        accessibilityLabel={props.labels.revokeTeam}
                        title={props.labels.revokeTeam}
                        onHoverIn={() => setTeamRevokeHoverId(grant.id)}
                        onHoverOut={() => setTeamRevokeHoverId((current) => (current === grant.id ? null : current))}
                        style={({ hovered }) => [styles.removeBtn, hovered && styles.removeBtnHovered]}
                        testID={`access-team-revoke-${grant.id}`}
                      >
                        <Text style={teamRevokeHoverId === grant.id ? styles.removeGlyphHovered : styles.removeGlyph}>
                          {props.icon(GLYPH.xmark)}
                        </Text>
                      </Pressable>
                    </>
                  ) : (
                    <Text style={styles.roleLabel}>{grant.roleLabel}</Text>
                  )}
                </View>

                {openPick === `access-team-role-${grant.id}` && (
                  <View style={styles.rowMenu}>
                    <RoleMenu
                      value={grant.role}
                      options={props.teamRoles}
                      accessibilityLabel={props.labels.role}
                      onChange={(next) => choosePick(() => props.onTeamRole(grant.id, next))}
                      testID={`access-team-role-${grant.id}`}
                    />
                  </View>
                )}
              </View>
            ))
          )}
        </View>
      </View>

      {props.error !== null && (
        <Text style={styles.error} testID="access-state">
          {props.error}
        </Text>
      )}

      <View style={styles.foot}>
        <Pressable
          role="button"
          onPress={props.onCopyLink}
          style={({ hovered }) => [styles.footBtn, hovered && styles.footBtnHovered]}
          testID="access-copy"
        >
          <Text style={styles.footBtnText}>{props.icon(GLYPH.link)}</Text>
          <Text style={styles.footBtnText}>{props.labels.copyLink}</Text>
        </Pressable>

        {props.canManage && props.manageHref !== null && (
          <Pressable
            role="link"
            onPress={() => props.onNavigate(props.manageHref as string)}
            style={({ hovered }) => [styles.footBtn, hovered && styles.footBtnHovered]}
            testID="access-manage"
          >
            <Text style={styles.footBtnText}>{props.icon(GLYPH.globe)}</Text>
            <Text style={styles.footBtnText}>{props.labels.publishManage}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}
