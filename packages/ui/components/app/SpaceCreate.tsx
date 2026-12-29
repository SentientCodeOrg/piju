/**
 * Making a board, in one screen: the create dialog's BODY. The React twin of
 * `resources/views/app/partials/space-create-pop.blade.php` and of
 * `resources/js/app/space-create.js`, both read in full for this port — see
 * `<SCRATCH>/explore5-js.md` §2 for the step-by-step behaviour and
 * `<SCRATCH>/spaces-props-contract.md` for `SpacesCreateOptions`.
 *
 * ⚠️ TIER A, BODY ONLY — LIKE `IdentityEditor.tsx` BEFORE IT. The veil, the
 * fixed centred placement, Escape/outside-press close and which popover is
 * open at all are the container's job (`rules.md`: "Which popover is open:
 * Container state"). This file draws the five labelled blocks and reports
 * every act through a callback; it does not know it is in a dialog.
 *
 * ⚠️ IT DOES NOT DRAW THE "New space" TITLE. That string already exists on
 * the PAGE's own `SpacesLabels.newSpace` (the button that opens this dialog),
 * a prop this file is never given — so the container draws the heading with
 * the label it already has, the same way `IdentityEditor.tsx` draws no
 * heading of its own for `MastHost`'s popover shell.
 *
 * ⚠️ `SpacesCreateLabels` IS DEFINED HERE, NOT IMPORTED — the contract names
 * the type but never lists its fields ("Every word the dialog draws." and
 * nothing else). Every field below is an EXISTING top-level `app.php` key,
 * verified against `lang/en/app.php` — see this interface's own docblock for
 * `nameRequired`/`removeStaged`, which needed one added in the fixer round.
 *
 * ⚠️ THE FOUR CLIENT-ONLY BEHAVIOURS `explore5-js.md` §2 NAMES, ALL FOUR
 * REPRODUCED HERE — none has a server twin:
 *  1. Name required, checked before any request — `handleCreate` below,
 *     never `props.onCreate`.
 *  2. An already-staged team/person is filtered out of its own picker —
 *     `availableTeams`/`availablePeople`.
 *  3. Both staged lists are cleared on a workspace switch. The vanilla's
 *     `ticket` counter guarded a stale `fetch` response; here the container
 *     owns the fetch, so `props.options` itself is the ticket — whichever
 *     one it currently holds is the only one this file ever reads (no local
 *     copy of `options.teams`/`options.people` is ever kept, so a stale
 *     response literally cannot overwrite a newer one: there is nothing to
 *     overwrite). The staged lists are cleared by a `useEffect` keyed on
 *     `options?.workspaceId` — chosen over a container-supplied `key`
 *     because keying this component on the workspace would ALSO remount
 *     (and lose) the name/description/colour/icon/emoji the reader has
 *     already entered, which `space-create.js`'s own `loadOffer()` never
 *     touches on a workspace change.
 *  4. Icon and emoji are mutually exclusive, picking one clears the other —
 *     `pickIcon`/`pickEmoji`/`typeEmoji`. ⚠️ THIS IS STRICTER THAN THE
 *     VANILLA IT PORTS: `space-create.js` only clears `emoji` when an icon is
 *     picked (`glyph.addEventListener` sets `emoji = null`); picking or
 *     typing an emoji never sets `icon = null` there, so a reader who picked
 *     an icon and then an emoji sends both `icon` and `icon_emoji` in the
 *     `POST /spaces` body (harmless in that specific case, because
 *     `SpaceGlyph`'s own precedence still resolves `emoji` first — but it is
 *     not what this batch's own brief asks for). The brief's own words are
 *     "picking one clears the other", stated as a requirement rather than a
 *     description of the vanilla, so this file does that fully both ways —
 *     flagged as a deliberate improvement over the file it ports, not a
 *     silent rewrite of the contract.
 *
 * ⚠️ FIXER ROUND — TWO-WAY CLEARING, CONFIRMED RATHER THAN RELITIGATED. Queue
 * §A7 asked this to be decided deliberately rather than left as a flag:
 * `SpaceGlyph`'s stored precedence is picture > emoji > glyph, so a row with
 * BOTH an icon and an emoji set draws the emoji. The vanilla's one-way
 * clearing (§4 above) could therefore show a PREVIEW built from whichever of
 * the two was picked most recently while the record it POSTS disagrees —
 * pick an icon, then an emoji, and the preview shows the emoji while
 * `SpaceGlyph::of()` on the saved row would also show the emoji (they agree,
 * here) but only by coincidence of always resolving emoji first; pick an
 * emoji, then an icon in the vanilla's own one-way rule, and the preview
 * would show the icon while the stored `icon_emoji` is still set underneath
 * it, so the row's SAVED face (emoji, by `SpaceGlyph`'s precedence) would
 * disagree with the preview the reader just looked at. Two-way clearing
 * closes exactly that gap: at most one of `icon`/`icon_emoji` is ever set,
 * so the preview and the stored row can never name two different faces.
 * Confirmed correct; kept.
 *
 * ⚠️ THE 20-ITEM CAP (`MAX_GRANTS`) IS THE ONE BEHAVIOUR THE CONTRACT ADDS
 * THAT VANILLA NEVER HAD. `handleAddTeam`/`handleAddPerson` refuse a 21st
 * entry; `SpaceRequest::MAX_GRANTS` is the server's own number, ported here
 * as a literal because there is no prop that carries it.
 *
 * ⚠️ `@piju/ui` HAS NO `<select>`. `PickControl`/`PickMenu` below are a copy
 * of `AccessRoster.tsx`'s own unexported `RoleControl`/`RoleMenu` — same
 * combobox-over-`Pressable`+`listbox` shape, renamed because this file uses
 * it for six different pickers (workspace, visibility, team-to-add,
 * team-role, person-to-add, person-role), not only a role. Not shared as a
 * real module between the two files: `AccessRoster.tsx`'s own docblock gives
 * the reason `RoleSelect` is not `ui/settings/Select.tsx` either (no caption
 * row wanted over a list that can hold a dozen entries) and the same
 * reasoning holds here — flagged rather than either duplicating silently or
 * reaching across files for a private, unexported component.
 *
 * ⚠️ THE COPY HAD FALLEN BEHIND ITS ORIGINAL, AND IT SHOWED ON SCREEN. It was
 * still the single `PickSelect` whose menu was `position: 'absolute'` inside
 * the control's own box — the shape `AccessRoster` had already abandoned, and
 * for reasons that hold here word for word: the dialog's blocks painted over
 * every open menu, and each add row grew as tall as its own list. The split
 * and the single `openPick` below are that fix; `pickSelectStyles`'s own
 * docblock carries the detail.
 *
 * ⚠️ THE NAME FIELD IS A RAW `TextInput`, NOT `ui/system/Field`. `Field` is
 * not `forwardRef` and exposes no ref prop, which is exactly what
 * `IdentityEditor.tsx`'s own docblock hit ("no ref this file could call
 * `.select()` through — `Field` does not forward one") and reported rather
 * than worked around. This file needs MORE than autofocus-and-select: the
 * name-required error must refocus the field on every failed Create press,
 * not only on open, and that is only possible with an imperative handle.
 * `@piju/ui`'s bare `TextInput` (`packages/ui/primitives.tsx`) forwards a
 * ref, so this file reaches for that instead of `Field` for this one control
 * and grows its own `.tasks-drawer-label`-styled caption above it
 * (Description keeps using `Field`, which needs neither behaviour). That is a
 * route `@piju/ui` DOES give — see the brief's own "if it does not, report
 * that" — so this is used rather than reported: open calls `nameRef.current?.
 * focus({ preventScroll: true }); nameRef.current?.select();`, matching
 * `space-create.js`'s own `preventScroll` reasoning (the preview tile sits
 * above the field and a plain `.focus()` would scroll it out of view) and
 * going one step further than `IdentityEditor.tsx` could (select, not merely
 * focus). Resetting the dialog's own scroll position to its top on open
 * (`body.scrollTop = 0` in the vanilla) is left to the container: that is the
 * scrollable wrapper around this file's content, which this file does not
 * render (see the "BODY ONLY" note above).
 *
 * ⚠️ FIXER ROUND — `nameRef` NAMED `HTMLInputElement`, AND
 * `TierAStaysPortableTest` FAILED ON IT. `@piju/ui`'s own `TextInput` is
 * typed `React.forwardRef<HTMLElement, …>` — a DOM type, unusable in a file
 * meant to compile with no `lib.dom` at all. `NameFieldHandle` below names
 * only the two methods this file actually calls (`focus`/`select`), and the
 * ref is filled through a callback that hands the platform's own instance
 * across with an `as unknown` cast — `SettingsRail.tsx`'s own `ClearableInput`
 * is the same fix for the same reason, one directory over.
 *
 * ⚠️ THE EMOJI/COLOUR TEXT FIELDS ARE REMOUNTED BY `key`, NOT WRITTEN TO
 * IMPERATIVELY. `@piju/ui`'s `TextInput` is deliberately uncontrolled (no
 * `value` prop — see its own docblock) so this file cannot do what
 * `space-create.js` does on a grid press (`el('tasks-create-emoji').value =
 * emoji`) by simply setting a prop. Bumping `emojiFieldGen`/`colourFieldGen`
 * and passing it as the field's `key` forces React to unmount and remount
 * the `<input>` with a fresh `defaultValue` whenever a GRID/swatch choice (not
 * the reader's own typing) changes the value backing it — the same tool the
 * contract's own note on `useState` initialisers recommends for resyncing
 * state from a prop, applied here at the scale of one field. Typing in
 * either field does not bump its generation, so a keystroke never loses
 * focus or cursor position.
 *
 * ⚠️ THE FACE HALF OF THIS DIALOG IS `FacePicker.tsx` NOW, SHARED WITH
 * `IdentityEditor.tsx`. The swatch row, the hex field, the colour-well slot,
 * the tab strip and both grids all moved there, under this file's own
 * `space-create-*` `testID` prefix, so nothing this dialog's suite or QA
 * script addresses changed name. Two things arrived with the move: a search
 * field over the grids, and a PICTURE tab — the create dialog could not offer
 * one before, which is the whole reason the two components existed
 * separately. This file still owns what only a CREATE means: icon and emoji
 * clearing each other (§4 above), the staged picture reaching the server only
 * after the board has an id (`SpaceCreateHost.tsx`), and the draft.
 *
 * ⚠️ THE STAGED PICTURE IS A URL AND NOTHING ELSE, HERE. Tier A may not name
 * `File`, so the container holds the chosen file and hands this component
 * only the object URL it made from it (`picture.url`). That URL does two
 * jobs: it turns the tab's Remove button on, and it makes the live preview
 * tile draw the picture rather than the glyph under it — which is why `face`
 * below resolves `image` FIRST, exactly as `SpaceGlyph::of()` does
 * server-side. Nothing about the picture reaches `SpaceDraft`: `POST /spaces`
 * is JSON and takes no file, and the upload is a separate multipart request
 * the container makes afterwards.
 *
 * ⚠️ `colourPicker` IS STILL A SLOT, AND IT IS STILL INERT. A native `<input
 * type="color">` cannot live in Tier A, so this file (now `FacePicker`)
 * renders whatever the container puts there — but the callback list this
 * component was given names no `onColour` a picked value could travel back
 * on, so pressing it changes neither `colour` nor the preview. The ten preset
 * swatches plus the hex field are what actually drive both. Unchanged by the
 * split, and still reported rather than quietly dropped.
 *
 * ⚠️ `options.teams` NOW CARRIES `initials` — FIXER ROUND, queue §A5. It
 * used to be `{id, name}` only, so a staged team's `Avatar` had nothing
 * server-computed to draw and this file reimplemented `App\Services\
 * PersonInitials`' rule by hand (a KNOWN duplication, per `space-create.js`'s
 * own docblock on the same reimplementation). `SpacesScreen::createOptions()`
 * sends the real thing now (`PersonInitials::of()`, the same call it already
 * made for `people`), so this file reads `team.initials` like it already read
 * `person.initials` — no second implementation left to keep in sync with the
 * first.
 *
 * ⚠️ `memberRoles` ARRIVES `editor, commenter, viewer, owner` — FIXER ROUND,
 * queue §A1/§H. It used to arrive owner-first, which made the add row's own
 * default a live privilege-escalation bug: seeding its role picker from
 * `memberRoles[0]` granted a new member OWNERSHIP of the board on a single,
 * untouched press — `AccessRoster.tsx`'s own docblock records the same bug in
 * a different picker. `SpacesScreen::createOptions()` now orders the array so
 * its first entry is always the safe default — the order IS the security
 * control, not incidental — so `pickPersonRole`'s initialiser trusts
 * `memberRoles[0]` directly, the same way `pickTeamRole`'s already does for
 * `teamRoles` (which never had an owner to put first). This dialog has no
 * EXISTING-member select the way `SpaceMast::access()` does, so unlike
 * `AccessRoster.tsx`'s separate `addMemberRoles` it needs only the one list.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from '@piju/ui';

import { useTokens, type Tokens } from '@piju/ui/tokens';
import { Field } from '@piju/ui/components/system/Field';
import { Avatar } from '@piju/ui/components/app/Avatar';
import { FacePicker } from './FacePicker';
import { DEFAULT_FACE_CLASS, IdentityPreview } from './IdentityPreview';
import type { IdentityCatalogue } from './IdentityEditor';
import type { SpaceFace } from './Mast';

/** `SpaceRequest::MAX_GRANTS` — the server's own cap, ported as a literal (no prop carries it). */
export const MAX_GRANTS = 20;

const HEX = /^#[0-9a-fA-F]{6}$/;
const DEFAULT_MEMBER_ROLE = 'editor';

/**
 * `SpaceRequest`'s own hex rule, applied client-side before a submit rather
 * than left for the server to refuse — see this file's own note at the
 * `handleCreate` call site. A bare six-digit value (`667eea`) is prefixed
 * with the `#` it is missing; anything else that still does not match is
 * refused (`null`), which is what makes the caller OMIT `color` rather than
 * send a value guaranteed to 422.
 */
function normalizeHex(value: string): string | null {
  const trimmed = value.trim();
  const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;

  return HEX.test(withHash) ? withHash : null;
}

export interface SpaceCreateWorkspaceOption {
  id: number;
  name: string;
}

export interface SpaceCreateTeamOption {
  id: number;
  name: string;
  /** `PersonInitials::of($team->name)` — see this file's own docblock. */
  initials: string;
}

export interface SpaceCreatePersonOption {
  id: number;
  name: string;
  initials: string;
  avatar: string | null;
}

export interface SpaceCreateOption {
  value: string;
  label: string;
}

/**
 * The dialog's own words. Every field is an EXISTING top-level `app.php` key
 * (`app.space_name`, `app.who_can_see`, `app.space_name_needed`,
 * `app.space_share_off`, …), verified against `lang/en/app.php`.
 *
 * ⚠️ `nameRequired`/`removeStaged` HAD NO TOP-LEVEL KEY WHEN THIS FILE WAS
 * FIRST WRITTEN — FIXER ROUND, queue §F2 closes the gap. Both strings already
 * existed (`lang/en/app.php`'s `'space_name_needed'`/`'space_share_off'`) but
 * sat inside the file's own `'js' => […]` array only, the group `PijuT`/
 * `window.t()` reads in the browser — and this page's contract says every
 * sentence travels as a server-built prop. `app.space_name_needed`/
 * `app.space_share_off` are now top-level keys in all three locales (the `js`
 * copies stay, for the vanilla's other readers), and `SpacesScreen::
 * createOptions()` sends them as `labels.nameRequired`/`labels.removeStaged`.
 * The `// TODO(lang)` comments that marked this gap are gone with it.
 *
 * ⚠️ `manageTeams`/`invitePeople` ARE NEW — queue §A6, alongside the two
 * hrefs on `SpacesCreateOptions` below.
 */
export interface SpacesCreateLabels {
  spaceName: string;
  /** Placeholder inside the preview-row name field — `app.name_this_space`. */
  namePlaceholder: string;
  spaceDescription: string;
  descriptionPlaceholder: string;
  workspace: string;
  colour: string;
  colourCustom: string;
  icon: string;
  faceIcon: string;
  faceEmoji: string;
  /**
   * ⚠️ THE THREE PICTURE WORDS ARE BACK — `SpacesScreen::createOptions()` used
   * to drop them on the reasoning that "a board being CREATED has no id for a
   * picture upload to target". True of the CREATE request and false of the
   * dialog: the container stages the file and posts it the moment the create
   * answers with an id (`SpaceCreateHost.tsx`), so the tab is real and needs
   * its words. Every one is an existing top-level key —
   * `app.face_picture`/`app.space_picture_choose`/`app.space_picture_remove`,
   * the same three `SpaceMast::labels()` already sends the identity editor.
   */
  facePicture: string;
  pictureChoose: string;
  pictureRemove: string;
  emojiOwn: string;
  emojiNone: string;
  /** `app.search` — the field over whichever grid is showing. An existing key. */
  faceSearch: string;
  /** `app.face_search_none` — drawn where a search matches nothing in either grid. A top-level key, because the picker is drawn here AND on the board's own masthead. */
  faceSearchNone: string;
  whoCanSee: string;
  teams: string;
  members: string;
  addTeam: string;
  addMember: string;
  role: string;
  add: string;
  noTeamsHere: string;
  noOneToAdd: string;
  manageTeams: string;
  invitePeople: string;
  cancel: string;
  create: string;
  nameRequired: string;
  removeStaged: string;
  startFromTemplate: string;
  templateNone: string;
}

export interface SpaceCreateTemplateOption {
  id: number;
  name: string;
  description: string | null;
  parts: string[];
}

export interface SpacesCreateOptions {
  /** The workspace this offer is for. */
  workspaceId: number;
  /** The workspaces the reader may create in. Empty when they are in one. */
  workspaces: SpaceCreateWorkspaceOption[];
  /** Teams the reader may grant, in this workspace. */
  teams: SpaceCreateTeamOption[];
  /** People the reader may add. The creator is already excluded server-side. */
  people: SpaceCreatePersonOption[];
  /** Workspace board templates for this offer — empty when none. */
  templates: SpaceCreateTemplateOption[];
  /** The three visibilities, worded. */
  visibilities: SpaceCreateOption[];
  /** Roles for a TEAM grant — editor, commenter, viewer. No owner. */
  teamRoles: SpaceCreateOption[];
  /** Roles for a MEMBER — `memberRoles[0]` IS the safe default; see this file's own docblock. */
  memberRoles: SpaceCreateOption[];
  /** The colour swatches and the icon catalogue — page 4's `IdentityCatalogue`, reused. */
  catalogue: IdentityCatalogue;
  /**
   * A workspace admin's "there is nobody here yet" way out — queue §A6.
   * `null` for anybody else, which is when the vanilla drew no link either
   * (`space-create-pop.blade.php:266`, `:306`, both `@if ($canManageWorkspaceTeams)`).
   * Asks about THIS offer's workspace, never the session's — see
   * `SpacesScreen`'s own docblock on why.
   */
  manageTeamsHref: string | null;
  /** The same shape, for the members block's own empty state. */
  invitePeopleHref: string | null;
  labels: SpacesCreateLabels;
}

export interface SpaceGrant {
  id: number;
  role: string;
}

/**
 * Exactly what `POST /spaces` takes — see this file's own note on why every
 * field but `name`/`visibility` is optional rather than nullable: a field the
 * reader never touched is OMITTED, matching `space-create.js`'s own
 * `payload()` and `SpaceRequest`'s `nullable` semantics ("an empty string
 * reaching `color` is a 422 on the hex rule rather than 'no colour'").
 */
export interface SpaceDraft {
  name: string;
  description?: string;
  tenant_id?: number;
  color?: string;
  icon?: string;
  icon_emoji?: string;
  visibility: string;
  teams?: SpaceGrant[];
  members?: SpaceGrant[];
  template_id?: number;
}

interface StagedTeam {
  id: number;
  name: string;
  initials: string;
  role: string;
}

interface StagedPerson {
  id: number;
  name: string;
  initials: string;
  avatar: string | null;
  role: string;
}

export interface SpaceCreateProps {
  /** `Inertia::optional()` on the page — absent (null) until the dialog's first open resolves. */
  options: SpacesCreateOptions | null;
  /** A create POST is in flight. Disables Create only — staging a team/person is local and touches no network. */
  busy: boolean;
  /** The container's own read of a refused create — the server's translated message, verbatim. */
  error: string | null;
  /** Pre-selected template id when opening via "Use template". */
  initialTemplateId?: number | null;
  onCreate: (draft: SpaceDraft) => void;
  onCancel: () => void;
  onWorkspace: (id: number) => void;
  icon: (glyph: string) => React.ReactNode;
  /** A real colour-picker control the container fills. See this file's own docblock on why it cannot report a value back here. */
  colourPicker?: React.ReactNode;
  /**
   * The object URL of the picture the container has STAGED, or `null`. There
   * is no board yet, so nothing is stored — see this file's own docblock.
   * Omit this and `picturePicker` together and the dialog offers no picture
   * tab at all, which is what it did before this batch.
   */
  picture?: { url: string | null };
  /** The real `<input type="file">` a Tier A component cannot render. */
  picturePicker?: React.ReactNode;
  onRemovePicture?: () => void;
  /**
   * A Blade destination — `options.manageTeamsHref`/`invitePeopleHref` —
   * queue §A6. OPTIONAL and new this fixer round: the callback list this
   * component was first given (`onCreate`/`onCancel`/`onWorkspace`) named
   * none, so a container that does not pass it simply gets no link drawn
   * (both empty states fall back to their plain, linkless text) rather than
   * this file inventing a required prop the container might not expect. The
   * same shape `Mast.tsx`'s own `onNavigate` already is, for the same kind of
   * destination.
   */
  onNavigate?: (href: string) => void;
  testID?: string;
}

interface PickStyleProps {
  tokens: Tokens;
}

/**
 * ⚠️ THE CONTROL AND ITS MENU ARE TWO COMPONENTS — the same split, for the
 * same two reasons, that `AccessRoster.tsx`'s own `roleSelectStyles` docblock
 * records at length. This file's copy was still the ONE-component, absolutely
 * positioned version those reasons had already ruled out, which is what the
 * report showed:
 *
 *  1. AN ABSOLUTE MENU IS CLIPPED, AND PAINTED OVER. Every react-native-web
 *     `View` is its own `z-index: 0` stacking context, so `zIndex: 10` on a
 *     list inside one loses to the very next block down the dialog whatever
 *     number it carries — the workspace menu came out under "Start from
 *     template", the visibility menu under the TEAMS heading. The dialog body
 *     also scrolls, and an absolute child is cut at that box's edge.
 *
 *  2. A MENU INSIDE A ROW CENTRES THE ROW'S OTHER CONTROLS AGAINST ITS OWN
 *     HEIGHT. The two add rows here are `flexDirection: 'row',
 *     alignItems: 'center'`: a list drawn inside one of their items makes the
 *     whole row as tall as the list and floats the role picker and the `+`
 *     down to the middle of it.
 *
 * So the list opens IN FLOW, drawn by the caller under the whole row, and
 * `SpaceCreate` owns the single `openPick` naming which control it belongs to
 * — one menu at a time, as on the board's own share panel.
 */
function pickSelectStyles({ tokens }: PickStyleProps) {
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
    controlDisabled: { opacity: 0.5 },
    valueText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      lineHeight: 18,
      color: tokens.ink,
    },
    disclosure: {
      fontFamily: tokens['font-sans'],
      fontSize: 10,
      lineHeight: 14,
      color: tokens.muted,
    },
    list: {
      marginTop: 4,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      // Keeps `optionOn`'s tint inside the corners — `AccessRoster.tsx`'s own
      // list carries this for the same reason.
      overflow: 'hidden',
    },
    option: { paddingBlock: 7.2, paddingInline: 11.2 },
    optionOn: { backgroundColor: tokens['accent-tint'] },
    optionText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      lineHeight: 18,
      color: tokens.ink,
    },
  });
}

interface PickControlProps {
  value: string;
  options: SpaceCreateOption[];
  accessibilityLabel: string;
  disabled?: boolean;
  open: boolean;
  onToggle: () => void;
  testID?: string;
}

/** The closed control. See `pickSelectStyles`'s own docblock for why its menu is a separate component. */
function PickControl(props: PickControlProps): React.ReactElement {
  const styles = pickSelectStyles({ tokens: useTokens() });
  const current = props.options.find((option) => option.value === props.value);

  return (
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
  );
}

interface PickMenuProps {
  value: string;
  options: SpaceCreateOption[];
  accessibilityLabel: string;
  onChange: (next: string) => void;
  testID?: string;
}

/** A `PickControl`'s open list, drawn by the caller under the whole row — see `pickSelectStyles`'s own docblock. */
function PickMenu(props: PickMenuProps): React.ReactElement {
  const styles = pickSelectStyles({ tokens: useTokens() });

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

/**
 * The handle `@piju/ui`'s `TextInput` attaches `focus`/`select` to — named
 * STRUCTURALLY, by the two methods this file calls on it, and never as a DOM
 * type. See this file's own docblock, and `SettingsRail.tsx`'s own
 * `ClearableInput` for the same fix for the same reason.
 */
interface NameFieldHandle {
  focus: (options?: { preventScroll?: boolean }) => void;
  select?: () => void;
}

export function SpaceCreate(props: SpaceCreateProps): React.ReactElement {
  const tokens = useTokens();
  const options = props.options;

  const nameRef = useRef<NameFieldHandle | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [nameMissing, setNameMissing] = useState(false);

  const [workspaceId, setWorkspaceId] = useState<number | null>(() => options?.workspaceId ?? null);

  const [colour, setColour] = useState<string | null>(null);
  const [iconChoice, setIconChoice] = useState<string | null>(null);
  const [emoji, setEmoji] = useState<string | null>(null);

  const [visibility, setVisibility] = useState<string>('private');
  const [templateId, setTemplateId] = useState<number | null>(() => {
    const wanted = props.initialTemplateId ?? null;

    if (wanted === null || options === null) return wanted;

    return options.templates.some((template) => template.id === wanted) ? wanted : null;
  });
  const seededWorkspaceId = useRef<number | null>(options?.workspaceId ?? null);

  const [chosenTeams, setChosenTeams] = useState<StagedTeam[]>([]);
  const [chosenPeople, setChosenPeople] = useState<StagedPerson[]>([]);
  const [pickTeamId, setPickTeamId] = useState('');
  const [pickTeamRole, setPickTeamRole] = useState(() => options?.teamRoles[0]?.value ?? 'editor');
  const [pickPersonId, setPickPersonId] = useState('');
  // ⚠️ `memberRoles[0]` IS TRUSTED DIRECTLY — see this file's own docblock on
  // why the server's ordering, not a client-side search for 'editor', is the
  // security control now.
  const [pickPersonRole, setPickPersonRole] = useState(() => options?.memberRoles[0]?.value ?? DEFAULT_MEMBER_ROLE);

  // ⚠️ ONE ID, NOT ONE BOOLEAN — the ✕ is drawn once per staged row
  // (`.map()`), and a plain `hovered` local to the row would need the style
  // FUNCTION anyway (it already gets one); this pair is only for the
  // GLYPH's own colour, which `Pressable`'s style callback cannot reach (see
  // `NoteGroup.tsx`'s own `renameHovered`/`deleteHovered` for the same fix).
  // A single mouse can only be over one row at a time, so one id per list is
  // enough.
  const [teamRemoveHoverId, setTeamRemoveHoverId] = useState<number | null>(null);
  const [personRemoveHoverId, setPersonRemoveHoverId] = useState<number | null>(null);

  // ⚠️ ONE MENU AT A TIME, AND IT LIVES HERE RATHER THAN IN THE CONTROL — see
  // `pickSelectStyles`'s own docblock. Nine pickers share this one id, so a
  // reader cannot leave the team picker open, open the role picker beside it,
  // and have two lists down the dialog at once.
  const [openPick, setOpenPick] = useState<string | null>(null);

  // ⚠️ AUTOFOCUS AND SELECT, ON MOUNT — see this file's own docblock on why
  // the name field is a raw `TextInput` rather than `Field`. This component
  // is mounted fresh every time the dialog opens (the same reasoning
  // `IdentityEditor.tsx`'s docblock gives for its own `useState('')`
  // initialisers), so a plain mount effect IS "focus and select on open"; no
  // separate `open()` entry point is needed the way the vanilla has one.
  useEffect(() => {
    nameRef.current?.focus({ preventScroll: true });
    // ⚠️ NATIVE'S `TextInput` HAS NO `select()` — calling it threw on the
    // phone's create screen. The field opens empty there, so nothing is lost.
    nameRef.current?.select?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ⚠️ BEHAVIOUR #3 — see this file's own docblock. Clears both staged lists
  // whenever the workspace this offer is FOR changes, however that happens:
  // the reader's own picker (below) or a container that hands down a
  // different `options` object for any other reason. Deliberately does not
  // touch name/description/colour/icon/emoji, which `loadOffer()` never did
  // either.
  // ⚠️ CLEARED ONLY WHEN THE WORKSPACE ACTUALLY CHANGES. On first mount with
  // options already present, `workspaceId` matches and we must not wipe an
  // `initialTemplateId` preselection ("Use template" from the Spaces page).
  useEffect(() => {
    if (options === null) return;

    if (seededWorkspaceId.current === options.workspaceId) return;

    seededWorkspaceId.current = options.workspaceId;
    setWorkspaceId(options.workspaceId);
    setChosenTeams([]);
    setChosenPeople([]);
    setTemplateId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options === null ? null : options.workspaceId]);

  const styles = StyleSheet.create({
    root: {
      flex: 1,
      minHeight: 0,
      flexDirection: 'column',
    },
    scroll: {
      flex: 1,
      minHeight: 0,
      overflow: 'scroll',
    },
    block: { gap: 6.4 },
    blockDivider: {
      marginTop: 11.2,
      paddingTop: 11.2,
      borderTopWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    // ⚠️ MEASURED FROM THE DIALOG'S OWN RHYTHM, NOT PICKED. Every other block
    // here is separated by `blockDivider` — 11.2 of margin above the rule and
    // 11.2 of padding below it, so any two blocks stand 22.4 apart. The first
    // field used to sit hard under the preview tile with nothing between them
    // at all; it stands at the same 22.4 now. No rule is drawn: a hairline
    // immediately under a tile reads as part of the tile.
    firstBlock: { marginTop: 22.4 },
    // ⚠️ ONE CAPTION WEIGHT ACROSS THE DIALOG — the same one `FacePicker`
    // draws COLOUR and ICON at, so the fields above and the face picker below
    // do not announce themselves in two different voices. It used to be
    // 11.2/700 uppercase in `faint`, letter-spaced, which shouted a field's
    // name louder than the field.
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 16,
      fontWeight: 600,
      letterSpacing: 0.2,
      color: tokens.muted,
      marginBottom: 4,
    },
    teamHeading: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 5.6,
    },
    // ⚠️ `fontFamily` AND `lineHeight`, MATCHING ITS THREE SIBLINGS BELOW
    // (`addGoGlyph`/`removeGlyph`/`removeGlyphHovered`, same 12px size, same
    // 16px line already measured for them) — icon-only `<Text>`s in this
    // file that had gained neither.
    teamHeadingIcon: { fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 16, color: tokens.faint },
    teamHeadingText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 17,
      fontWeight: 800,
      letterSpacing: 1.2,
      textTransform: 'uppercase',
      color: tokens.faint,
    },
    addRow: { flexDirection: 'row', alignItems: 'center', gap: 5.6, marginBottom: 6.4 },
    pickWide: { flex: 1, minWidth: 0 },
    pickRole: { width: 120 },
    addGo: {
      width: 28,
      height: 28,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8,
      backgroundColor: tokens.accent,
    },
    addGoDisabled: { opacity: 0.5 },
    // `.nl-btn-primary:hover` (`dispatch-shell.css:221`) — the deleted
    // `space-create-pop.blade.php:251`/`:287`'s add buttons wore
    // `nl-btn nl-btn-primary nl-btn-sm tasks-access-go`.
    addGoHovered: { backgroundColor: tokens['accent-deep'] },
    // ⚠️ `fontFamily` — icon-only `<Text>`, carried `fontSize`/`lineHeight`
    // already but no family, unlike every neighbouring style in this file.
    addGoGlyph: { fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 16, color: tokens['on-accent'] },
    empty: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 17,
      color: tokens.faint,
      marginBottom: 6.4,
    },
    emptyLink: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 17,
      fontWeight: 700,
      color: tokens.accent,
    },
    list: { gap: 0 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 6.4, paddingBlock: 3.2 },
    // `block`'s own `gap` already spaces a menu opened under an add row; a
    // staged row is its own column and has none, so its menu states the air
    // itself — `AccessRoster.tsx`'s `rowMenu` for the same reason.
    rowMenu: { marginBottom: 6.4 },
    rowName: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 18,
      color: tokens.ink,
    },
    removeBtn: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
    // ⚠️ `fontFamily` — see `addGoGlyph`'s own note above, same gap.
    removeGlyph: { fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 16, color: tokens.muted },
    // `.tasks-icon-button--danger:hover` (`app.css:4861`) — the deleted
    // `space-create.js:281` built each staged row's ✕ as
    // `tasks-icon-button tasks-icon-button--danger`.
    removeBtnHovered: { backgroundColor: tokens['brick-tint'] },
    // ⚠️ `fontFamily` — this style was CREATED by the font-sweep commit
    // without one, the same gap as its two siblings above.
    removeGlyphHovered: { fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 16, color: tokens.brick },
    state: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 17,
      color: tokens['brick-ink'],
      marginTop: 8,
    },
    foot: {
      flexShrink: 0,
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 6.4,
      marginTop: 11.2,
      paddingTop: 11.2,
      borderTopWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    cancelBtn: {
      paddingBlock: 7,
      paddingInline: 13,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
    },
    cancelText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      lineHeight: 18,
      fontWeight: 700,
      color: tokens.ink,
    },
    // `.nl-btn-ghost:hover` (`dispatch-shell.css:249`) — Blade's Cancel wore
    // `nl-btn nl-btn-ghost nl-btn-sm`. Only the border moves: this button's
    // own resting `color`/`background` already sit at the hover rule's
    // values (`ink`/`surface`), unlike `NotePane`'s borderless tool row.
    cancelBtnHovered: { borderColor: tokens.faint },
    createBtn: {
      paddingBlock: 7,
      paddingInline: 13,
      borderRadius: 8,
      backgroundColor: tokens.accent,
    },
    createBtnDisabled: { opacity: 0.5 },
    // `.nl-btn-primary:hover` — Blade's Create wore `nl-btn nl-btn-primary nl-btn-sm`.
    createBtnHovered: { backgroundColor: tokens['accent-deep'] },
    createText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      lineHeight: 18,
      fontWeight: 700,
      color: tokens['on-accent'],
    },
    nameInput: {
      flex: 1,
      minWidth: 0,
      paddingBlock: 0,
      paddingInline: 0,
      borderWidth: 0,
      backgroundColor: 'transparent',
      color: tokens.ink,
      fontFamily: tokens['font-sans'],
      fontSize: 14.72,
      lineHeight: 21,
      fontWeight: 700,
      outlineStyle: 'none',
    },
  });

  const stagedPicture = props.picture?.url ?? null;

  // ⚠️ PICTURE, THEN EMOJI, THEN GLYPH — `App\Services\SpaceGlyph::of()`'s own
  // precedence, which `IdentityPreview.tsx`'s docblock says the CALLER owns
  // because a dialog has no saved row to ask. The staged picture goes first
  // for the same reason the server puts a stored one first: it is what the
  // board will actually wear once the upload lands.
  const face: SpaceFace =
    stagedPicture !== null
      ? { kind: 'image', class: iconChoice ?? DEFAULT_FACE_CLASS, emoji, url: stagedPicture }
      : emoji !== null
        ? { kind: 'emoji', class: iconChoice ?? DEFAULT_FACE_CLASS, emoji, url: null }
        : { kind: 'class', class: iconChoice ?? DEFAULT_FACE_CLASS, emoji: null, url: null };

  const availableTeams = (options?.teams ?? []).filter((team) => !chosenTeams.some((chosen) => chosen.id === team.id));
  const availablePeople = (options?.people ?? []).filter((person) => !chosenPeople.some((chosen) => chosen.id === person.id));

  // ⚠️ BUILT ONCE, READ TWICE — a control and its menu are two components now
  // (see `pickSelectStyles`), and both need the same list. Inlining it at each
  // of the two call sites is how the two could drift apart.
  const workspaceChoices: SpaceCreateOption[] = (options?.workspaces ?? []).map((workspace) => ({
    value: String(workspace.id),
    label: workspace.name,
  }));

  const templateChoices: SpaceCreateOption[] = [
    { value: '', label: options?.labels.templateNone ?? '' },
    ...(options?.templates ?? []).map((template) => ({ value: String(template.id), label: template.name })),
  ];

  const teamCandidates: SpaceCreateOption[] = [
    { value: '', label: options?.labels.addTeam ?? '' },
    ...availableTeams.map((team) => ({ value: String(team.id), label: team.name })),
  ];

  const personCandidates: SpaceCreateOption[] = [
    { value: '', label: options?.labels.addMember ?? '' },
    ...availablePeople.map((person) => ({ value: String(person.id), label: person.name })),
  ];

  function togglePick(id: string): void {
    setOpenPick((was) => (was === id ? null : id));
  }

  /** Every menu closes on a choice — the press that opened it is the only one that leaves it open. */
  function choosePick(apply: () => void): void {
    setOpenPick(null);
    apply();
  }

  function handleWorkspaceChange(next: string): void {
    const id = Number(next);

    setWorkspaceId(id);
    setChosenTeams([]);
    setChosenPeople([]);
    setTemplateId(null);
    props.onWorkspace(id);
  }

  // ⚠️ BEHAVIOUR #4 — PICKING ONE FACE CLEARS THE OTHER, BOTH WAYS. See this
  // file's own docblock; `FacePicker` reports the press and knows nothing
  // about this rule, because the identity editor's own rule is the opposite
  // (it keeps both and reports which TAB was touched instead).
  function pickIcon(cls: string): void {
    setIconChoice(cls);
    setEmoji(null);
  }

  function pickEmoji(value: string): void {
    setEmoji(value);
    setIconChoice(null);
  }

  function typeEmoji(text: string): void {
    const trimmed = text.trim();

    setEmoji(trimmed === '' ? null : trimmed);
    setIconChoice(null);
  }

  function handleAddTeam(): void {
    if (pickTeamId === '' || chosenTeams.length >= MAX_GRANTS) return;

    const id = Number(pickTeamId);
    const team = (options?.teams ?? []).find((one) => one.id === id);

    if (team === undefined) return;

    setChosenTeams((prev) => [...prev, { id: team.id, name: team.name, initials: team.initials, role: pickTeamRole }]);
    setPickTeamId('');
  }

  function handleAddPerson(): void {
    if (pickPersonId === '' || chosenPeople.length >= MAX_GRANTS) return;

    const id = Number(pickPersonId);
    const person = (options?.people ?? []).find((one) => one.id === id);

    if (person === undefined) return;

    setChosenPeople((prev) => [...prev, { id: person.id, name: person.name, initials: person.initials, avatar: person.avatar, role: pickPersonRole }]);
    setPickPersonId('');
  }

  function handleCreate(): void {
    if (props.busy) return;

    const trimmedName = name.trim();

    if (trimmedName === '') {
      setNameMissing(true);
      nameRef.current?.focus();

      return;
    }

    setNameMissing(false);

    const draft: SpaceDraft = { name: trimmedName, visibility };
    const trimmedDescription = description.trim();

    if (trimmedDescription !== '') draft.description = trimmedDescription;
    // ⚠️ NORMALISED, AND REFUSED RATHER THAN SENT RAW — queue §H-smaller. The
    // vanilla had no free-text hex field at all; this one does, and typing
    // `667eea` without the `#' the server's own regex requires used to reach
    // `POST /spaces` byte for byte and come back a 422. `normalizeHex` below
    // prepends the `#` a bare six-digit value is missing and drops anything
    // that still does not match after that, so `color` is either a value the
    // server accepts or it is not sent at all — never a value guaranteed to
    // fail. The live preview is untouched: `IdentityPreview`'s own docblock
    // already treats an in-progress typed hex as "not yet chosen" on purpose.
    if (colour !== null) {
      const normalizedColour = normalizeHex(colour);

      if (normalizedColour !== null) draft.color = normalizedColour;
    }
    if (iconChoice !== null) draft.icon = iconChoice;
    if (emoji !== null) draft.icon_emoji = emoji;

    // ⚠️ ONLY WHEN THE PICKER IS ACTUALLY OFFERED — matches `space-create.js`'s
    // own `workspace()`, which returns `null` (and so omits `tenant_id`) for a
    // reader in one workspace, because there is no `<select>` for it to read.
    if (options !== null && options.workspaces.length !== 0 && workspaceId !== null) {
      draft.tenant_id = workspaceId;
    }

    if (chosenTeams.length !== 0) {
      draft.teams = chosenTeams.map((team) => ({ id: team.id, role: team.role }));
    }

    if (chosenPeople.length !== 0) {
      draft.members = chosenPeople.map((person) => ({ id: person.id, role: person.role }));
    }

    if (templateId !== null) draft.template_id = templateId;

    props.onCreate(draft);
  }

  const labels = options?.labels;
  const stateMessage: string | null = nameMissing ? labels?.nameRequired ?? '' : props.error;

  return (
    <View style={styles.root} testID={props.testID ?? 'space-create'}>
      <View style={styles.scroll}>
      <IdentityPreview
        face={face}
        color={colour}
        icon={props.icon}
        testID="space-create-preview"
        nameField={
          <TextInput
            ref={(instance) => {
              // `@piju/ui`'s `TextInput` is typed to the web renderer's own
              // handle; `as unknown` is what keeps the DOM's name out of Tier A
              // while still reading the two methods this file calls on it.
              nameRef.current = instance as unknown as NameFieldHandle | null;
            }}
            defaultValue=""
            maxLength={160}
            onChangeText={setName}
            placeholder={labels?.namePlaceholder ?? ''}
            placeholderTextColor={tokens.faint}
            accessibilityLabel={labels?.spaceName ?? labels?.namePlaceholder ?? ''}
            style={styles.nameInput}
            testID="space-create-name"
          />
        }
      />

      <View style={[styles.block, styles.firstBlock]}>
        <Field
          label={labels?.spaceDescription ?? ''}
          defaultValue=""
          maxLength={1000}
          multiline
          placeholder={labels?.descriptionPlaceholder ?? ''}
          onChangeText={setDescription}
          testID="space-create-description"
        />

        {options !== null && options.workspaces.length !== 0 && (
          <View>
            <Text style={styles.label}>{labels?.workspace ?? ''}</Text>
            <PickControl
              value={String(workspaceId ?? options.workspaceId)}
              options={workspaceChoices}
              accessibilityLabel={labels?.workspace ?? ''}
              open={openPick === 'space-create-workspace'}
              onToggle={() => togglePick('space-create-workspace')}
              testID="space-create-workspace"
            />

            {openPick === 'space-create-workspace' && (
              <PickMenu
                value={String(workspaceId ?? options.workspaceId)}
                options={workspaceChoices}
                accessibilityLabel={labels?.workspace ?? ''}
                onChange={(next) => choosePick(() => handleWorkspaceChange(next))}
                testID="space-create-workspace"
              />
            )}
          </View>
        )}

        {options !== null && options.templates.length !== 0 && (
          <View>
            <Text style={styles.label}>{labels?.startFromTemplate ?? ''}</Text>
            <PickControl
              value={templateId === null ? '' : String(templateId)}
              options={templateChoices}
              accessibilityLabel={labels?.startFromTemplate ?? ''}
              open={openPick === 'space-create-template'}
              onToggle={() => togglePick('space-create-template')}
              testID="space-create-template"
            />

            {openPick === 'space-create-template' && (
              <PickMenu
                value={templateId === null ? '' : String(templateId)}
                options={templateChoices}
                accessibilityLabel={labels?.startFromTemplate ?? ''}
                onChange={(next) => choosePick(() => setTemplateId(next === '' ? null : Number(next)))}
                testID="space-create-template"
              />
            )}
          </View>
        )}
      </View>

      {options !== null && (
        <View style={[styles.block, styles.blockDivider]}>
          {/* ⚠️ ONE COMPONENT, TWO CALLERS — see this file's own docblock.
              `space-create` is the `testID` prefix this block already had, so
              every hook the suite and the QA script address still resolves. */}
          <FacePicker
            idPrefix="space-create"
            catalogue={options.catalogue}
            colour={colour}
            onColour={setColour}
            colourPicker={props.colourPicker}
            iconClass={iconChoice}
            onIcon={pickIcon}
            emoji={emoji}
            onEmoji={pickEmoji}
            onEmojiText={typeEmoji}
            onNoEmoji={() => setEmoji(null)}
            picture={props.picture}
            picturePicker={props.picturePicker}
            onRemovePicture={props.onRemovePicture}
            paneMaxHeight={200}
            labels={{
              colour: labels?.colour ?? '',
              colourCustom: labels?.colourCustom ?? '',
              icon: labels?.icon ?? '',
              faceIcon: labels?.faceIcon ?? '',
              faceEmoji: labels?.faceEmoji ?? '',
              facePicture: labels?.facePicture ?? '',
              emojiOwn: labels?.emojiOwn ?? '',
              emojiNone: labels?.emojiNone ?? '',
              pictureChoose: labels?.pictureChoose ?? '',
              pictureRemove: labels?.pictureRemove ?? '',
              search: labels?.faceSearch ?? '',
              searchNone: labels?.faceSearchNone ?? '',
            }}
            icon={props.icon}
          />
        </View>
      )}

      {options !== null && (
        <View style={[styles.block, styles.blockDivider]}>
          <View style={styles.teamHeading}>
            <Text style={styles.teamHeadingIcon}>{props.icon('fas fa-eye')}</Text>
            <Text style={styles.teamHeadingText}>{labels?.whoCanSee ?? ''}</Text>
          </View>

          <PickControl
            value={visibility}
            options={options.visibilities}
            accessibilityLabel={labels?.whoCanSee ?? ''}
            open={openPick === 'space-create-visibility'}
            onToggle={() => togglePick('space-create-visibility')}
            testID="space-create-visibility"
          />

          {openPick === 'space-create-visibility' && (
            <PickMenu
              value={visibility}
              options={options.visibilities}
              accessibilityLabel={labels?.whoCanSee ?? ''}
              onChange={(next) => choosePick(() => setVisibility(next))}
              testID="space-create-visibility"
            />
          )}
        </View>
      )}

      {options !== null && (
        <View style={[styles.block, styles.blockDivider]}>
          <View style={styles.teamHeading}>
            <Text style={styles.teamHeadingIcon}>{props.icon('fas fa-users')}</Text>
            <Text style={styles.teamHeadingText}>{labels?.teams ?? ''}</Text>
          </View>

          <View style={styles.addRow} testID="space-create-team-add">
            <View style={styles.pickWide}>
              <PickControl
                value={pickTeamId}
                options={teamCandidates}
                accessibilityLabel={labels?.addTeam ?? ''}
                disabled={availableTeams.length === 0}
                open={openPick === 'space-create-team-pick'}
                onToggle={() => togglePick('space-create-team-pick')}
                testID="space-create-team-pick"
              />
            </View>

            <View style={styles.pickRole}>
              <PickControl
                value={pickTeamRole}
                options={options.teamRoles}
                accessibilityLabel={labels?.role ?? ''}
                open={openPick === 'space-create-team-role-pick'}
                onToggle={() => togglePick('space-create-team-role-pick')}
                testID="space-create-team-role-pick"
              />
            </View>

            <Pressable
              role="button"
              disabled={pickTeamId === '' || chosenTeams.length >= MAX_GRANTS}
              onPress={handleAddTeam}
              accessibilityLabel={labels?.add ?? ''}
              title={labels?.add ?? ''}
              style={({ hovered }) => [
                styles.addGo,
                hovered && styles.addGoHovered,
                (pickTeamId === '' || chosenTeams.length >= MAX_GRANTS) && styles.addGoDisabled,
              ]}
              testID="space-create-team-go"
            >
              <Text style={styles.addGoGlyph}>{props.icon('fas fa-plus')}</Text>
            </Pressable>
          </View>

          {openPick === 'space-create-team-pick' && (
            <PickMenu
              value={pickTeamId}
              options={teamCandidates}
              accessibilityLabel={labels?.addTeam ?? ''}
              onChange={(next) => choosePick(() => setPickTeamId(next))}
              testID="space-create-team-pick"
            />
          )}

          {openPick === 'space-create-team-role-pick' && (
            <PickMenu
              value={pickTeamRole}
              options={options.teamRoles}
              accessibilityLabel={labels?.role ?? ''}
              onChange={(next) => choosePick(() => setPickTeamRole(next))}
              testID="space-create-team-role-pick"
            />
          )}

          {options.teams.length === 0 && (
            <Text style={styles.empty} testID="space-create-team-empty">
              {labels?.noTeamsHere ?? ''}{' '}
              {options.manageTeamsHref !== null && props.onNavigate !== undefined && (
                <Text
                  role="link"
                  style={styles.emptyLink}
                  onPress={() => props.onNavigate?.(options.manageTeamsHref as string)}
                  testID="space-create-team-manage"
                >
                  {labels?.manageTeams ?? ''}
                </Text>
              )}
            </Text>
          )}

          <View style={styles.list} testID="space-create-team-list">
            {chosenTeams.map((team) => (
              <View key={team.id} testID={`space-create-team-${team.id}`}>
                <View style={styles.row}>
                <Avatar initials={team.initials} team />
                <Text style={styles.rowName} numberOfLines={1}>
                  {team.name}
                </Text>

                <View style={styles.pickRole}>
                  <PickControl
                    value={team.role}
                    options={options.teamRoles}
                    accessibilityLabel={labels?.role ?? ''}
                    open={openPick === `space-create-team-role-${team.id}`}
                    onToggle={() => togglePick(`space-create-team-role-${team.id}`)}
                    testID={`space-create-team-role-${team.id}`}
                  />
                </View>

                <Pressable
                  role="button"
                  onPress={() => setChosenTeams((prev) => prev.filter((one) => one.id !== team.id))}
                  accessibilityLabel={labels?.removeStaged ?? ''}
                  title={labels?.removeStaged ?? ''}
                  onHoverIn={() => setTeamRemoveHoverId(team.id)}
                  onHoverOut={() => setTeamRemoveHoverId((current) => (current === team.id ? null : current))}
                  style={({ hovered }) => [styles.removeBtn, hovered && styles.removeBtnHovered]}
                  testID={`space-create-team-remove-${team.id}`}
                >
                  <Text style={teamRemoveHoverId === team.id ? styles.removeGlyphHovered : styles.removeGlyph}>
                    {props.icon('fas fa-xmark')}
                  </Text>
                </Pressable>
                </View>

                {openPick === `space-create-team-role-${team.id}` && (
                  <View style={styles.rowMenu}>
                    <PickMenu
                      value={team.role}
                      options={options.teamRoles}
                      accessibilityLabel={labels?.role ?? ''}
                      onChange={(next) =>
                        choosePick(() => setChosenTeams((prev) => prev.map((one) => (one.id === team.id ? { ...one, role: next } : one))))
                      }
                      testID={`space-create-team-role-${team.id}`}
                    />
                  </View>
                )}
              </View>
            ))}
          </View>
        </View>
      )}

      {options !== null && (
        <View style={[styles.block, styles.blockDivider]}>
          <View style={styles.teamHeading}>
            <Text style={styles.teamHeadingIcon}>{props.icon('fas fa-user')}</Text>
            <Text style={styles.teamHeadingText}>{labels?.members ?? ''}</Text>
          </View>

          <View style={styles.addRow} testID="space-create-person-add">
            <View style={styles.pickWide}>
              <PickControl
                value={pickPersonId}
                options={personCandidates}
                accessibilityLabel={labels?.addMember ?? ''}
                disabled={availablePeople.length === 0}
                open={openPick === 'space-create-person-pick'}
                onToggle={() => togglePick('space-create-person-pick')}
                testID="space-create-person-pick"
              />
            </View>

            <View style={styles.pickRole}>
              <PickControl
                value={pickPersonRole}
                options={options.memberRoles}
                accessibilityLabel={labels?.role ?? ''}
                open={openPick === 'space-create-person-role-pick'}
                onToggle={() => togglePick('space-create-person-role-pick')}
                testID="space-create-person-role-pick"
              />
            </View>

            <Pressable
              role="button"
              disabled={pickPersonId === '' || chosenPeople.length >= MAX_GRANTS}
              onPress={handleAddPerson}
              accessibilityLabel={labels?.add ?? ''}
              title={labels?.add ?? ''}
              style={({ hovered }) => [
                styles.addGo,
                hovered && styles.addGoHovered,
                (pickPersonId === '' || chosenPeople.length >= MAX_GRANTS) && styles.addGoDisabled,
              ]}
              testID="space-create-person-go"
            >
              <Text style={styles.addGoGlyph}>{props.icon('fas fa-plus')}</Text>
            </Pressable>
          </View>

          {openPick === 'space-create-person-pick' && (
            <PickMenu
              value={pickPersonId}
              options={personCandidates}
              accessibilityLabel={labels?.addMember ?? ''}
              onChange={(next) => choosePick(() => setPickPersonId(next))}
              testID="space-create-person-pick"
            />
          )}

          {openPick === 'space-create-person-role-pick' && (
            <PickMenu
              value={pickPersonRole}
              options={options.memberRoles}
              accessibilityLabel={labels?.role ?? ''}
              onChange={(next) => choosePick(() => setPickPersonRole(next))}
              testID="space-create-person-role-pick"
            />
          )}

          {options.people.length === 0 && (
            <Text style={styles.empty} testID="space-create-person-empty">
              {labels?.noOneToAdd ?? ''}{' '}
              {options.invitePeopleHref !== null && props.onNavigate !== undefined && (
                <Text
                  role="link"
                  style={styles.emptyLink}
                  onPress={() => props.onNavigate?.(options.invitePeopleHref as string)}
                  testID="space-create-person-manage"
                >
                  {labels?.invitePeople ?? ''}
                </Text>
              )}
            </Text>
          )}

          <View style={styles.list} testID="space-create-person-list">
            {chosenPeople.map((person) => (
              <View key={person.id} testID={`space-create-person-${person.id}`}>
                <View style={styles.row}>
                <Avatar initials={person.initials} avatar={person.avatar} />
                <Text style={styles.rowName} numberOfLines={1}>
                  {person.name}
                </Text>

                <View style={styles.pickRole}>
                  <PickControl
                    value={person.role}
                    options={options.memberRoles}
                    accessibilityLabel={labels?.role ?? ''}
                    open={openPick === `space-create-person-role-${person.id}`}
                    onToggle={() => togglePick(`space-create-person-role-${person.id}`)}
                    testID={`space-create-person-role-${person.id}`}
                  />
                </View>

                <Pressable
                  role="button"
                  onPress={() => setChosenPeople((prev) => prev.filter((one) => one.id !== person.id))}
                  accessibilityLabel={labels?.removeStaged ?? ''}
                  title={labels?.removeStaged ?? ''}
                  onHoverIn={() => setPersonRemoveHoverId(person.id)}
                  onHoverOut={() => setPersonRemoveHoverId((current) => (current === person.id ? null : current))}
                  style={({ hovered }) => [styles.removeBtn, hovered && styles.removeBtnHovered]}
                  testID={`space-create-person-remove-${person.id}`}
                >
                  <Text style={personRemoveHoverId === person.id ? styles.removeGlyphHovered : styles.removeGlyph}>
                    {props.icon('fas fa-xmark')}
                  </Text>
                </Pressable>
                </View>

                {openPick === `space-create-person-role-${person.id}` && (
                  <View style={styles.rowMenu}>
                    <PickMenu
                      value={person.role}
                      options={options.memberRoles}
                      accessibilityLabel={labels?.role ?? ''}
                      onChange={(next) =>
                        choosePick(() => setChosenPeople((prev) => prev.map((one) => (one.id === person.id ? { ...one, role: next } : one))))
                      }
                      testID={`space-create-person-role-${person.id}`}
                    />
                  </View>
                )}
              </View>
            ))}
          </View>
        </View>
      )}

      </View>

      {stateMessage !== null && stateMessage !== '' && (
        <Text style={styles.state} testID="space-create-state">
          {stateMessage}
        </Text>
      )}

      <View style={styles.foot}>
        <Pressable
          role="button"
          onPress={props.onCancel}
          style={({ hovered }) => [styles.cancelBtn, hovered && styles.cancelBtnHovered]}
          testID="space-create-cancel"
        >
          <Text style={styles.cancelText}>{labels?.cancel ?? ''}</Text>
        </Pressable>

        <Pressable
          role="button"
          disabled={props.busy}
          onPress={handleCreate}
          style={({ hovered }) => [styles.createBtn, hovered && styles.createBtnHovered, props.busy && styles.createBtnDisabled]}
          testID="space-create-go"
        >
          <Text style={styles.createText}>{labels?.create ?? ''}</Text>
        </Pressable>
      </View>
    </View>
  );
}
