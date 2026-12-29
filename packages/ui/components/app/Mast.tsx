/**
 * The masthead: the board's face and name, the chips row (audience, count,
 * total size, description) and the actions (quick add, AI, pin, settings).
 *
 * Replaces, class for class where a Tier A component can, five Blade
 * partials read in full for this port: `space-identity.blade.php` (variant
 * `mast`), `space-share.blade.php`, `space-personal-pop.blade.php`,
 * `quick-add-button.blade.php` and the mast half of `files.blade.php`
 * (`<x-app-bar>`'s `heading`/`chips`/`actions` slots). See
 * `<SCRATCH>/files-props-contract.md`'s "MAST" section — the authoritative
 * shape both this file and `web/app/board/MastHost.tsx` (4d) build against.
 *
 * ⚠️ TWO PIECES OF BOARD CHROME RESTORED, 2026-09-14 — NEITHER WAS EVER
 * PORTED. `space.blade.php:61-75`'s **workspace chip** and
 * `space-header-menus.blade.php:103-108`'s **bin** have been absent from every
 * screen this masthead draws since Files and Notes crossed, because the
 * partials they live in were not among the five listed above. Both are
 * `MastViewProps` members now (`workspace`, `bin`), both server-gated, and
 * both restore themselves on Files and Notes at the same time as they reach a
 * board. See `MastWorkspace`/`MastBin` for the placement rules — the chip
 * LEADS the chips row and takes the dot AFTER it; the bin sits between the pin
 * and the gear.
 *
 * ⚠️ FIXER ROUND — THREE EXPORTED PIECES, NOT ONE `View` WITH `gap: 8`. This
 * file used to export a single `Mast` whose root was `<View style={{ gap: 8
 * }}>` around three rows (identity, chips, actions) — a COLUMN under
 * react-native-web, ~107px tall (33.6 + ~25.8 + 32, plus the two gaps).
 * `Files.tsx` handed that one node to `AppBarPage`'s `heading` prop alone,
 * leaving `chips`/`actions` unused — so the whole 107px column landed inside
 * `.app-bar-lead`, which is `height: var(--app-bar-h)` (52px), `align-items:
 * center`, no overflow: `identity` alone measured 595.3px wide against
 * Blade's 140.3, `top` −27.2 against +9.2, and at 375px the bar pushed the
 * whole shell down 40.4px. Blade never had this problem because its markup
 * put the identity in the LEAD, the chips BESIDE the name in
 * `.app-bar-chips`, and the actions in `.app-bar-actions` pushed right —
 * three siblings, never a stacked column.
 *
 * `MastHeading`/`MastChips`/`MastActions` below are that same split, each a
 * plain sibling `View` with no shared wrapper — `MastHost.tsx` (4d) renders
 * them into `AppBarPage`'s `heading`/`chips`/`actions` props respectively, the
 * same three slots `<x-app-bar>` always had. ⚠️ Do not reintroduce a wrapping
 * root around any two of them — that is the column this fix removes.
 * `MastChips` keeps the `noteOpen` local state (the personal-note popover),
 * since it is the only one of the three that needs it.
 *
 * ⚠️ TIER A. Draws with `@piju/ui` and `resources/js/ui/`'s shared
 * vocabulary only — no transport, no measurement, no `fetch`. Every sentence,
 * href and glyph string already arrived finished; a glyph is drawn only by
 * handing it to `props.icon(glyph)`, never rendered as a class name here.
 *
 * ⚠️ THIS FILE DOES NOT RENDER THE IDENTITY EDITOR OR THE AUDIENCE ROSTER.
 * Both popovers are `position: fixed` and measured against the viewport —
 * `IdentityEditor.tsx`/`AccessRoster.tsx` are pure bodies mounted by
 * `MastHost.tsx` (Tier B) wherever it places them, not as children of this
 * component. Pressing the identity icon/name or the audience chip only
 * *asks* the container to open one, through `onOpenIdentity`/`onOpenAccess`
 * — the container owns which popover is open (page 3's `DeferChoices`
 * lesson, restated in the contract for this page) and therefore owns
 * mounting them.
 *
 * ⚠️ THE PERSONAL NOTE IS THE ONE POPOVER THIS FILE DOES OWN. Unlike the
 * other two it needs no viewport measurement — Blade's own version is a
 * `uk-dropdown` with a fixed `pos: bottom-left` offset from its own button,
 * no custom placement script — so its open/closed flag is plain local state
 * here, the same way `resources/js/ui/settings/Select.tsx`'s own disclosure
 * list is local state and not lifted to a caller. Nothing else on this page
 * needs to know whether it is open.
 *
 * ⚠️ `face.kind` IS THE SERVER'S PRECEDENCE ANSWER; THIS FILE DOES NOT
 * RE-DERIVE IT. `resources/js/web/chrome/Rail.tsx:168` already carries a
 * `faceOf()` doing picture → emoji → class for the rail's own pins — but it
 * is a bare, un-exported function local to that file (`function faceOf(pin:
 * ChromePin)`, no `export` keyword), so it cannot be imported from here.
 * Reported rather than duplicated: this file reads `props.face.kind`
 * directly and asks the checkpoint to either export `Rail.tsx`'s copy from a
 * shared module both sides import, or accept that the two now read the same
 * server-computed field independently (which is not "two copies of the
 * precedence rule" the contract warns against, since neither file computes
 * it — both merely read it).
 *
 * ⚠️ FIX ROUND — `dataSet={{ quickAddOpen: '' }}` / `{ planAiOpen: '' }` ARE
 * GONE, AND THEY NEVER WORKED. This file previously reached the DOM through
 * `dataSet` (once `packages/ui/primitives.tsx` grew that passthrough) on the
 * theory that the bare attribute was "the whole of what makes them work"
 * through `web/quickAdd/box.ts`'s/`web/planWithAi.ts`'s document-level click
 * delegation. Checked against the vendored source rather than taken on
 * faith, and proven in a browser: react-native-web's `PressResponder` calls
 * `event.stopPropagation()` UNCONDITIONALLY, before it even inspects
 * `onPress` (`node_modules/react-native-web/dist/modules/usePressEvents/
 * PressResponder.js`'s own `onClick`), and both listeners bind on `document`
 * in the BUBBLE phase with no `{capture: true}` — so a click starting inside
 * ANY `Pressable`, `dataSet` attribute or not, never reached either delegate.
 * (This cited `web/quickAdd/box.ts:5857`, wrong by 190 lines and moot since
 * round 4b-ii deleted that file: the `[data-quick-add-open]` delegate is
 * `web/chrome/QuickAddHost.tsx`'s now. `web/planWithAi.ts:1714` did too, until
 * round 6 (2026-09-18) deleted that file as well: the `[data-plan-ai-open]`
 * delegate is `web/app/plan/PlanWithAiHost.tsx`'s now.)
 * The masthead's primary action was inert on Files and Notes from the day
 * this file crossed.
 *
 * `MastActions` below now takes real callback props instead —
 * `onQuickAdd`/`onAiAssist`, fired from a real `onPress` — the door
 * `resources/js/web/seams.ts`'s `quickAdd()`/`planWithAi()` open (see those
 * functions' own docblocks: `window.TasksQuickAdd.open()`, still a real
 * document-wide global, and `planWithAi()`'s own store, the plan window's
 * global having gone). ⚠️ BOTH PROPS ARE OPTIONAL, unlike every other callback on
 * `MastViewProps` — see `onQuickAdd`'s own docblock on `MastViewProps` for
 * why: `MastHost.tsx` (4d) is not this batch's file and does not supply them
 * yet, so a required prop here would have failed its build. Until
 * `MastHost.tsx` adds the one line its own note there names, Files and Notes
 * keep the SAME practical no-op they have had since page 4 — now because
 * nothing supplied a callback, not because a click that could never arrive
 * was expected to carry one.
 *

 * ⚠️ `Avatar` IS 4b's FILE (`resources/js/ui/app/Avatar.tsx`) AND DID NOT
 * EXIST AT THE TIME THIS FILE WAS STARTED — imported anyway, per this
 * batch's brief. It appeared mid-batch; its real shape
 * (`{ initials, avatar?, team?, size?, testID? }`) matches what was guessed
 * from the wire's own `MastAudience.faces` vocabulary, so the audience
 * pile below uses it directly. The board's OWN face tile is drawn with
 * `@piju/ui`'s `Image` instead, not `Avatar` — a board's picture has no
 * "photo or initials" fallback and no person/team shape, only the tinted
 * rounded-square tile `styles.iconTile` already draws, so `Avatar`'s own
 * circle/square shapes would not have matched it.
 *
 * ⚠️ FIXER ROUND — THE NAME IS AGAIN AN ALWAYS-EDITABLE FIELD, NOT A BUTTON
 * THAT OPENS THE FULL EDITOR. `space-identity.blade.php`'s
 * `data-identity-field="name"` saved on blur/Enter and reverted an emptied
 * field to what it was; this had regressed to a `Pressable` that only opened
 * `IdentityEditor`, a bigger interaction for the single most common edit
 * (fixing a typo in the name). `MastHeading` restores it as an uncontrolled
 * `TextInput` (`@piju/ui`'s own contract — no `value` prop) when `canManage
 * && !personal`; `key={props.name}` remounts it, and therefore resets its
 * `defaultValue`, whenever the name changes from OUTSIDE this field (a save
 * made through the full editor). `onRename(name)` reports a COMMITTED,
 * non-empty, changed name only — this file never posts anything; `MastHost.tsx`
 * turns it into `{ name, description, color }` with no face keys, exactly the
 * quick-add/pin pattern already keeps for a mast-level write with no popover
 * to show its own error in.
 */

import React, { useRef, useState, useId } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions, type StyleProp } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Avatar } from '@piju/ui/components/app/Avatar';
import { PersonalNote, type PersonalNotePoint } from './PersonalNote';

/** The board's face. `kind` is the SERVER's precedence answer (picture → emoji → class), never re-derived here. */
export interface SpaceFace {
  kind: 'image' | 'emoji' | 'class';
  /** Always present, even under a picture — what shows when the picture and emoji come off. */
  class: string;
  emoji: string | null;
  url: string | null;
}

export interface MastAction {
  /** A full Font Awesome class string — named only as the argument to `props.icon()`. */
  glyph: string;
  label: string;
  /**
   * The tooltip's WORDS, plain — this file states them as a native `title`
   * (`:748`, `:762`).
   *
   * ⚠️ CORRECTED, AND IT WAS SHIPPING THE WRONG THING. This used to read
   * "already through `ukTooltip()` where the Blade page used it", and
   * `SpaceMast::quickAdd()` obliged — so Files and Notes drew
   * `{"title":"Quick add · Q"}` on hover, the helper's JSON for a UIkit
   * `uk-tooltip` ATTRIBUTE printed into a native one. A Tier A component has
   * no UIkit and no attribute to hand it to. `HomeScreen::quickAdd()` sends
   * the same plain text now — `Home.tsx:1276` is Tier B and reads it into
   * `data-tip` for the shared tooltip driver instead.
   */
  tooltip: string;
}

export interface MastAudienceFace {
  initials: string;
  avatar: string | null;
  team: boolean;
}

export interface MastAudience {
  /** `$space->visibilityWord()` — the short word on the button. */
  word: string;
  /** `$space->visibilityLabel()` — the tooltip and half the aria-label. */
  label: string;
  /** `'fas fa-globe' | 'fas fa-lock' | 'fas fa-user'`. */
  glyph: string;
  count: number;
  /** The other half of the aria-label, finished. */
  countLabel: string;
  /** The face pile, already resolved: people first, then teams. */
  faces: MastAudienceFace[];
}

export interface MastPersonalNote {
  word: string;
  title: string;
  body: string;
  points: PersonalNotePoint[];
}

export interface MastPin {
  on: boolean;
  label: string;
}

/**
 * The board's workspace, `space.blade.php:61-75`'s first chip — and the piece
 * of the masthead no React board tab has ever drawn.
 *
 * ⚠️ NULL IS THE COMMON CASE AND THE SERVER DECIDES IT. Blade gates this on
 * `Workspaces::several(Workspaces::names())` — a reader in exactly one
 * workspace sees no chip at all — and that gate is a membership query, so it
 * is answered server-side and arrives here as "a chip or nothing". Nothing in
 * this file may re-derive it from a name being present.
 *
 * ⚠️ AND IT LEADS THE ROW, WITH THE DOT AFTER IT. The Blade slot's own reason,
 * quoted: *"two boards can share a name, and the header is where somebody
 * checks which one they opened."* Every other fact in this row takes the dot
 * BEFORE it; this one is first, so it takes the one after — drop the chip and
 * its own separator goes with it, or the line opens "· Private".
 */
export interface MastWorkspace {
  /** The workspace's own name — `Workspaces::names()[$space->tenant_id]`. */
  name: string;
  /** `__('app.workspace')` — the chip's `title`, and the fallback name. */
  label: string;
  /** `fas fa-building` — a full Font Awesome class string, like every glyph on this wire. */
  glyph: string;
}

/**
 * This board's own bin — `space-header-menus.blade.php:103-108`.
 *
 * ⚠️ THE ONLY DOOR TO IT, WHICH IS WHY ITS ABSENCE IS A DEFECT AND NOT A
 * SIMPLIFICATION. That partial's own note, read in full for this: the page has
 * been served at `?view=trash` for as long as the bin has existed and *"nothing
 * anywhere linked to it, so the only way in was typing the URL"*. The rail's
 * bin is every deletion across every board — the right screen for "what did I
 * delete last week" and the wrong one for "put back the card I just lost off
 * THIS board".
 *
 * ⚠️ UNGATED, LIKE THE PAGE IT OPENS — listing needs only VIEW rights, and
 * `SpaceMast::for()` puts it on every board bundle, never `null`. Typed
 * nullable all the same: it is the server that decides whether a masthead has
 * one, and the `null` arm costs a branch the view needs anyway.
 *
 * ⚠️ BEFORE THE GEAR, AFTER THE PIN — the rail's own order, stated in that
 * partial: *"the bin leads because a deleted task is still work, nearer to the
 * board than its setup is."*
 *
 * ⚠️ AND IT IS NOT A TAB. `space-header-menus.blade.php:91-96` argues the bin
 * out of the view strip on purpose — "those seven are ways of looking at the
 * work and a board's owner may turn them off; the bin is an errand and is
 * nobody's to turn off" — so `trash` is in neither `SpaceTabs::CATALOGUE` nor
 * `REACT_VIEWS`, and it must not be tidied into either later.
 */
export interface MastBin {
  /**
   * `space_path($space, '?view=trash')`.
   *
   * ⚠️ AN INERTIA PAGE, SO A PRESS IS AN INERTIA VISIT — NOT A DOCUMENT LOAD.
   * `TrashController::forSpace()` answers `Inertia::render('Trash', …)`
   * (`TrashController.php:84`, `:116`), checked against the controller rather
   * than guessed from the URL. This docblock said the opposite when the bin
   * first landed and the container obeyed it: a full load threw away and
   * rebuilt the entire React shell for a page the client can swap in place.
   * `MastHost.tsx`'s own `navigate()` carries the routing and the rest of the
   * reasoning.
   */
  href: string;
  /** `__('app.trash')` — the accessible name and the tooltip both. */
  label: string;
  /** `fas fa-trash-can`. */
  glyph: string;
}

export interface MastLabels {
  iconAndColour: string;
  spaceName: string;
  spaceDescription: string;
  descriptionPlaceholder: string;
  colour: string;
  colourCustom: string;
  icon: string;
  faceIcon: string;
  faceEmoji: string;
  facePicture: string;
  emojiOwn: string;
  emojiNone: string;
  /**
   * The face picker's search field, over the icon and emoji grids.
   *
   * ⚠️ `FacePicker` DRAWS THE FIELD ONLY WHERE THIS IS NON-EMPTY, so these two
   * are what turn the search on for the board's own identity editor — the
   * create dialog sends its own pair through `SpacesScreen::createOptions()`.
   * One component, one behaviour, two callers that each have to say the words.
   * `SpaceMast::labels()` sends both, so they are required here rather than
   * optional: a masthead built without them draws a grid nobody can search.
   */
  search: string;
  searchNone: string;
  pictureChoose: string;
  pictureRemove: string;
  save: string;
  access: string;
  whoCanSee: string;
  members: string;
  teams: string;
  copyLink: string;
  publishManage: string;
  settings: string;
  spaces: string;
  pin: string;
  unpin: string;
  /** `app.js.save_failed` — the ONE `js`-group string this page reads. */
  saveFailed: string;
}

/**
 * What `Mast` draws with. Not a verbatim copy of the wire's `MastProps` —
 * `countChip`/`totalChip` are the cabinet's own props (`FilesProps`, not
 * `MastProps`, per the contract's own note), and `writes`/`spaceId`/
 * `spaceUrl` stay with the container, which is what actually calls them.
 */
export interface MastViewProps {
  name: string;
  /** '' when there is none. */
  description: string;
  face: SpaceFace;
  /** `#rrggbb`, or null. Tints the identity tile; drawn nowhere else. */
  color: string | null;
  personal: boolean;
  canManage: boolean;
  /**
   * The workspace chip, `space.blade.php:61-75` — null for the commonest
   * account (one workspace). See `MastWorkspace`'s own docblock: the gate is
   * the server's, and this chip LEADS the row.
   */
  workspace: MastWorkspace | null;
  /** null when personal — `personalNote` is drawn instead. */
  audience: MastAudience | null;
  /** null when NOT personal. */
  personalNote: MastPersonalNote | null;
  /** null on a personal board. */
  pin: MastPin | null;
  /**
   * This board's bin — `space-header-menus.blade.php:103-108`, between the pin
   * and the gear. See `MastBin`'s own docblock on why it is the only door to a
   * board's own trash. Pressed, it calls `onNavigate(bin.href)`, and the
   * container decides the transport — an Inertia visit, because `?view=trash`
   * answers `Inertia::render('Trash', …)`.
   */
  bin: MastBin | null;
  /** null unless `canManage`. */
  settingsHref: string | null;
  /** null unless `canEditApp()`. */
  quickAdd: { add: MastAction; aiAssist: MastAction | null } | null;
  /** `trans_choice('app.files_count', …)` — the cabinet's own prop. */
  countChip: string;
  /** null when the cabinet is empty — the cabinet's own prop. */
  totalChip: string | null;
  labels: MastLabels;
  icon: (glyph: string) => React.ReactNode;
  /** Ask the container to open the identity editor (and, on first open, fetch `identityCatalogue`). */
  onOpenIdentity: () => void;
  /** Ask the container to open the audience roster (and, on first open, fetch `access`). */
  onOpenAccess: () => void;
  /**
   * The inline name field committed a non-empty, changed name — on blur or
   * Enter. Only ever called with real, distinct text; an emptied field
   * reverts locally and calls nothing. `MastHost.tsx` turns this into the
   * `{ name, description, color }` write with no face keys.
   */
  onRename: (name: string) => void;
  onPin: () => void;
  /** A Blade destination — the settings gear. */
  onNavigate: (href: string) => void;
  /**
   * Press the "Add task" button — see this file's own docblock on why this
   * replaces `dataSet={{ quickAddOpen: '' }}`.
   *
   * ⚠️ OPTIONAL, UNLIKE EVERY OTHER CALLBACK ABOVE, AND THAT IS A FILE-
   * OWNERSHIP FACT, NOT A DESIGN CHOICE. `MastHost.tsx` (4d, not this batch's
   * file) builds the one `mastShared` object handed to `MastHeading`/
   * `MastChips`/`MastActions` alike and does not supply this member yet — a
   * required prop here would fail `MastHost.tsx`'s own build the moment this
   * file's `MastViewProps` changed under it, in a shared checkout where that
   * file belongs to nobody working this round. `MastActions` below optional-
   * chains it (`props.onQuickAdd?.()`), so an unset press is a silent no-op —
   * the same practical result Files/Notes had a moment ago, now honest
   * instead of routed through a `dataSet` attribute nothing ever read.
   * `MastHost.tsx` needs exactly one addition to finish the wire: add
   * `onQuickAdd: () => quickAdd()?.open()` to its own `mastShared`, importing
   * `quickAdd` from `../../seams` — see that seam's own docblock. Reported in
   * this batch's own report, not routed around.
   */
  onQuickAdd?: () => void;
  /** Press the AI-assist button — see `onQuickAdd`'s own note; `MastHost.tsx` would add `onAiAssist: () => planWithAi()?.open()` the same way. */
  onAiAssist?: () => void;
  testID?: string;
}

const GLYPH = {
  personal: 'fas fa-user',
  personalMark: 'fas fa-circle-info',
  pin: 'fas fa-thumbtack',
  settings: 'fas fa-gear',
} as const;

/**
 * The inline, always-editable name field — see this file's own docblock on
 * why the name is a field again, not a button that opens the full editor.
 *
 * ⚠️ THE CALLER KEYS THIS ON `props.name`. That is what resets `draft`
 * whenever the name changes from OUTSIDE this field (a save made through the
 * full identity editor) — `TextInput` is uncontrolled (`@piju/ui`'s own
 * contract: no `value` prop), so a remount is the only way to hand it a new
 * `defaultValue`. `lastSentRef` guards the OTHER path back to the same
 * problem: Enter fires `onSubmitEditing` and then typically blur too, before
 * that remount has any chance to happen (the name prop only changes once
 * `MastHost.tsx`'s write round-trips), so without it a single Enter press
 * would report the same commit twice.
 */
function MastNameField(props: { name: string; label: string; style: StyleProp; onRename: (name: string) => void }): React.ReactElement {
  const [draft, setDraft] = useState(props.name);
  const lastSentRef = useRef(props.name);
  // ⚠️ A REMOUNT COUNTER, NOT A REF INTO THE FIELD. `TextInput` is
  // uncontrolled (`@piju/ui`'s own contract), so an emptied field cannot be
  // put back by `setDraft` alone: that changes the React state a later
  // `commit()` reads, but an uncontrolled input never re-reads its text from a
  // render, and the reader would go on seeing the empty box they just cleared.
  // Bumping this key remounts the field against `defaultValue={props.name}`,
  // which is the same mechanism the caller already uses to push an outside
  // rename in (see this function's own docblock) — and unlike writing `.value`
  // through a ref it names no DOM type, which is what
  // `TierAStaysPortableTest` is there to insist on.
  const [revertKey, setRevertKey] = useState(0);

  function commit(): void {
    const trimmed = draft.trim();

    if (trimmed === '') {
      // Emptied — revert, exactly as `space-identity.blade.php`'s own field
      // did. Nothing is reported.
      setDraft(props.name);
      setRevertKey((previous) => previous + 1);

      return;
    }

    if (trimmed === props.name || trimmed === lastSentRef.current) {
      return;
    }

    lastSentRef.current = trimmed;
    props.onRename(trimmed);
  }

  return (
    <TextInput
      key={revertKey}
      defaultValue={props.name}
      style={props.style}
      // ⚠️ AS WIDE AS THE NAME, NOT AS WIDE AS THE ROW — `@piju/ui`'s own
      // `sizesToContent` docblock carries the measurement and the reason.
      // Without it this field takes an `<input>`'s default 20-character width
      // (231px against a name of 99.5), which at 375 pushed the chips onto a
      // second row and the whole shell 26px down the page.
      sizesToContent
      onChangeText={setDraft}
      onBlur={commit}
      onSubmitEditing={commit}
      accessibilityLabel={props.label}
      testID="mast-name"
    />
  );
}

/** The board's face and name — the lead of the app bar. See this file's own docblock on the three-piece split. */
export function MastHeading(props: MastViewProps): React.ReactElement {
  const tokens = useTokens();

  const identityInk = props.color ?? tokens.accent;

  const styles = StyleSheet.create({
    identityRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7.2,
      minWidth: 0,
    },
    iconTile: {
      width: 33.6,
      height: 33.6,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      // ⚠️ AN 8-DIGIT HEX FOR THE WASH, NOT `color-mix()`. `@piju/ui`'s style
      // guard has no CSS function escape hatch — react-native-web reads a
      // literal `#rrggbbaa` string as-is, which is the nearest Tier A
      // equivalent of the Blade tile's `color-mix(in srgb, var(--identity-ink)
      // 14%, transparent)` wash.
      backgroundColor: `${identityInk}24`,
    },
    // `.tasks-identity-icon:not(.is-static):hover` (`app.css:18267`, from the
    // deleted `files.blade.php:` mast — preserved at `git show
    // f3191a813f98^:resources/views/app/files.blade.php`): the same wash at
    // 24% instead of 14%. `translateY(-1px)` is left off — no lift idiom
    // exists elsewhere in this Tier A tree.
    iconTileHovered: {
      backgroundColor: `${identityInk}3D`,
    },
    iconGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 16,
      // ⚠️ ICON-ONLY `<Text>` — pinned to its own fontSize, or the family
      // change shifts the glyph inside its line box.
      lineHeight: 16,
      color: identityInk,
    },
    emojiGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 16,
      lineHeight: 16,
    },
    faceImage: {
      width: 33.6,
      height: 33.6,
      borderRadius: 10,
    },
    /**
     * ⚠️ EVERY NUMBER HERE IS `.app-bar-title`'S, MEASURED, NOT CHOSEN.
     * `app-chrome.css:600` sets the bar's heading to `--font-sans` at `1rem`,
     * weight 650, `line-height: 1.2` and `letter-spacing: -.005em`, and
     * `.tasks-identity-name`'s own rule adds `padding: 0 .3rem` inside a
     * `1px solid transparent` border. The first port drew this in
     * `font-display` at 21/25.6 with no padding and no border, which measured
     * 118.7 wide against Blade's 99.5 for the same name — a title a fifth
     * larger than the one beside it on every other page.
     *
     * ⚠️ THE BORDER IS TRANSPARENT AND STILL LOAD-BEARING. The stylesheet's
     * own note says why: the field wears a wash on hover rather than an
     * outline "so the box never changes size", which only holds if the border
     * is there at every state. It is also 2px of the measured height (19.2
     * line + 2 × 1 = 21.2).
     *
     * ⚠️ `letterSpacing` IS IN PIXELS, not ems — React Native has no em. That
     * is -.005 × 16.
     */
    name: {
      fontFamily: tokens['font-sans'],
      fontSize: 16,
      fontWeight: 650,
      letterSpacing: -0.08,
      color: tokens.ink,
      lineHeight: 19.2,
      borderWidth: 1,
      borderColor: 'transparent',
      paddingHorizontal: 4.8,
      minWidth: 0,
    },
    /**
     * ⚠️ FLUSH LEFT WHEN THERE IS NO TILE BESIDE IT — the whole of
     * `.tasks-identity.is-iconless > .tasks-identity-name.is-static`'s reason,
     * quoted: that .3rem "exists to line a static name up with the editable
     * one's field padding … A personal board draws neither — no tile, no
     * field — and the padding is then a lone indent that leaves Notes and
     * Files starting their title further right than My tasks' own header
     * does."
     */
    namePersonal: {
      paddingLeft: 0,
    },
  });

  const face = props.face;
  const nameNode = (
    <Text
      role="heading"
      aria-level={1}
      style={props.personal ? [styles.name, styles.namePersonal] : styles.name}
      numberOfLines={1}
      testID="mast-name"
    >
      {props.name}
    </Text>
  );

  return (
    <View style={styles.identityRow} testID="mast-identity">
      {!props.personal && (
        <Pressable
          role="button"
          disabled={!props.canManage}
          onPress={props.onOpenIdentity}
          accessibilityLabel={props.labels.iconAndColour}
          title={props.labels.iconAndColour}
          style={({ hovered }) => [styles.iconTile, hovered && props.canManage && styles.iconTileHovered]}
          testID="mast-identity-icon"
        >
          {face.kind === 'image' && face.url !== null ? (
            <Image source={{ uri: face.url }} style={styles.faceImage} accessibilityLabel="" testID="mast-identity-image" />
          ) : face.kind === 'emoji' && face.emoji !== null ? (
            <Text style={styles.emojiGlyph}>{face.emoji}</Text>
          ) : (
            <Text style={styles.iconGlyph}>{props.icon(face.class)}</Text>
          )}
        </Pressable>
      )}

      {props.canManage && !props.personal ? (
        <MastNameField
          key={props.name}
          name={props.name}
          label={props.labels.spaceName}
          style={styles.name}
          onRename={props.onRename}
        />
      ) : (
        nameNode
      )}
    </View>
  );
}

/** The chips row — audience/personal note, counts, description. See this file's own docblock on the three-piece split. */
export function MastChips(props: MastViewProps): React.ReactElement {
  const tokens = useTokens();
  const [noteOpen, setNoteOpen] = useState(false);
  const personalNoteId = useId();
  const [notePressed, setNotePressed] = useState(false);
  const dismissNote = () => { setNoteOpen(false); setNotePressed(false); };
  /**
   * ⚠️ THE DESCRIPTION GOES FIRST, AND EARLY — `app-chrome.css`'s own
   * `@media (max-width: 1400px)` on `.app-bar-note`, ported rather than
   * dropped. Its reason, quoted: the note "is the only chip that truncates,
   * and a truncated one stops being worth its width fast: measured at 1280px
   * with the rail out, 200px of description was being shown in 43px of box —
   * 'Scra…', which is not a note, it is noise where a note used to be."
   *
   * ⚠️ AND IT IS NOT COSMETIC AT 375. Drawn there it took 320px of a 375px
   * row, wrapped the chips onto a second line and pushed the whole page shell
   * 26px down — measured against Blade, which draws nothing here at all. The
   * separator dot before it goes with it, exactly as
   * `.app-bar-note-dot:has(+ .app-bar-note[hidden])` takes it away in Blade;
   * without that the row ends "22.1 MB in all ·".
   */
  const width = useWindowDimensions().width;
  const showsDescription = width > 1400;
  /**
   * ⚠️ `.app-bar-aside`'S OWN 1180px DROP, AND ONLY THE TOTAL WEARS IT. The
   * deleted `files.blade.php` put `app-bar-aside` on the total-size chip and
   * its dot and on nothing else in this row — its own comment is explicit that
   * the audience is NOT one, "a control rather than a fact and … therefore not
   * dropped at 1180px". Reproducing that distinction is the whole of this
   * line.
   *
   * ⚠️ IT IS WHAT PUTS THE CHIPS BACK ON THE TITLE'S LINE AT 375. `.app-bar-chips`
   * is the flexible thing INSIDE `.app-bar-lead`, so the row sits beside the
   * name while it fits and drops below it when it does not. Drawing the total
   * there took the row from 165px to 255px against 367px of lead minus a
   * 140px identity — over the edge, onto a second line, and the whole page
   * shell 26px down with it. Measured, not reasoned: Blade 151.0, React 177.0.
   */
  const showsTotal = width > 1180;

  const styles = StyleSheet.create({
    chipsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 6.4,
    },
    dot: {
      width: 3,
      height: 3,
      borderRadius: 2,
      backgroundColor: tokens['line-strong'],
    },
    chipText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      color: tokens.muted,
      lineHeight: 18.72,
    },
    /**
     * `.tasks-chip` (`app.css:736-752`) plus `.tasks-chip--workspace`
     * (`:958`), which changes only the colour — to the `--muted` the base rule
     * already states, so the modifier adds nothing here and is recorded rather
     * than reproduced twice.
     *
     * ⚠️ EVERY NUMBER IS THAT RULE'S, CONVERTED, NOT CHOSEN. `.69rem` is
     * 11.04px at the 16px root, `line-height: 1.6` is 17.664 (⚠️ PIXELS — see
     * `react.md`'s own `lineHeight` warning; `@piju/ui` throws under 4),
     * `padding: .05rem .42rem` is 0.8/6.72, `gap: .25rem` is 4. It is
     * DELIBERATELY smaller than the row's own 12.48px `chipText`: a chip on
     * this bar is a pill, not a sentence.
     *
     * ⚠️ `textOverflow`/`white-space` HAVE NO PORTABLE SPELLING, so the
     * ellipsis comes from `numberOfLines={1}` on the text below instead —
     * `MastChips`' own description chip already takes the same route.
     */
    workspaceChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingBlock: 0.8,
      paddingInline: 6.72,
      borderRadius: 999,
      backgroundColor: tokens['surface-2'],
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      maxWidth: '100%',
      overflow: 'hidden',
    },
    workspaceText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.04,
      fontWeight: 700,
      lineHeight: 17.664,
      color: tokens.muted,
    },
    audienceBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
      paddingBlock: 1.9,
      paddingInline: 7.2,
      borderRadius: 999,
      // ⚠️ A TRANSPARENT BORDER, LOAD-BEARING — `.tasks-space-people` (app.css:
      // 17670-17685) rests at `border: 1px solid transparent`, the same
      // reason `TrashRow.tsx`'s own `purge` states one: so the hover border
      // below costs no layout instead of adding 1px and shifting the pill.
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
    },
    // `.tasks-space-people:hover` (`app.css:17788`): `background: var(--surface-2);
    // border-color: var(--line); color: var(--ink);`. Its label
    // (`audienceWord`) is already `tokens.ink`, the rule's own hover colour,
    // so only background and border are restated here.
    audienceBtnHovered: {
      backgroundColor: tokens['surface-2'],
      borderColor: tokens.line,
    },
    audienceWord: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      fontWeight: 700,
      color: tokens.ink,
      lineHeight: 18.72,
    },
    facesRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    faceWrap: {
      marginLeft: -7.2,
    },
    faceWrapFirst: {
      marginLeft: 0,
    },
    audienceCount: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      color: tokens.muted,
      lineHeight: 18.72,
    },
    personalWrap: {
      paddingBottom: 10,
      marginBottom: -10,
      position: 'relative',
    },
    personalBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
      paddingBlock: 1.9,
      paddingInline: 7.2,
      borderRadius: 999,
      // ⚠️ A TRANSPARENT BORDER, LOAD-BEARING — same reason `audienceBtn`
      // above states one: `.tasks-personal-note-btn` (app.css:17697-17710)
      // rests at `border: 1px solid transparent` too.
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
    },
    // `.tasks-personal-note-btn:hover` (`app.css:17712`) — same restatement as
    // `audienceBtnHovered` above, same reason, now including the border.
    personalBtnHovered: {
      backgroundColor: tokens['surface-2'],
      borderColor: tokens.line,
    },
    personalWord: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      fontWeight: 700,
      color: tokens.ink,
      lineHeight: 18.72,
    },
    personalMark: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.4,
      lineHeight: 10.4,
      color: tokens.muted,
      opacity: 0.55,
    },
    descriptionChip: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      color: tokens.muted,
      lineHeight: 18.72,
      maxWidth: 320,
    },
    // `button.app-bar-note` (`app-chrome.css:759-764`) — the Pressable's own
    // resting box: radius and a pull-back padding that makes the hover tint
    // below a rounded, padded pill rather than a sharp-cornered rectangle
    // hugging the glyphs. `.app-bar-note`'s shared base rule carries none of
    // this (it also draws the non-editable `<span>` variant below, which
    // needs no box at all); only the button variant does.
    descriptionBtn: {
      borderRadius: 6,
      paddingHorizontal: 4,
      marginLeft: -4,
    },
    // `button.app-bar-note:hover` (`app-chrome.css:766`): `background: var(--surface-2);`
    // (the rule's own colour change, `--muted`, is already this chip's resting colour).
    descriptionChipHovered: {
      backgroundColor: tokens['surface-2'],
    },
  });

  return (
    <View style={styles.chipsRow} testID="mast-chips">
        {/*
          ⚠️ FIRST, AND IT TAKES THE DOT AFTER IT — `space.blade.php:61-75`.
          Every other fact in this row takes the dot BEFORE it; this one leads,
          so its separator follows it and disappears with it. See
          `MastWorkspace`'s own docblock for why the chip exists at all and why
          the gate is the server's, never a name being present.
        */}
        {props.workspace !== null && (
          <>
            {/*
              ⚠️ `title` ON BOTH CHILDREN, NOT ON THE PILL — `@piju/ui`'s
              `ViewProps` carries no `title` (only `TextProps`/`PressableProps`
              do, through `useTitledRef`), and a tooltip on the name alone
              would leave the glyph half of the chip silent where Blade's
              `<span title>` covers the whole of it.
            */}
            <View style={styles.workspaceChip} testID="mast-workspace">
              <Text style={styles.workspaceText} title={props.workspace.label}>
                {props.icon(props.workspace.glyph)}
              </Text>
              <Text style={styles.workspaceText} title={props.workspace.label} numberOfLines={1}>
                {props.workspace.name}
              </Text>
            </View>
            <View style={styles.dot} />
          </>
        )}

        {props.audience !== null && (
          <Pressable
            role="button"
            onPress={props.onOpenAccess}
            accessibilityLabel={`${props.audience.label} — ${props.audience.countLabel}`}
            title={props.audience.label}
            style={({ hovered }) => [styles.audienceBtn, hovered && styles.audienceBtnHovered]}
            testID="mast-audience"
          >
            <Text style={styles.audienceWord}>{props.icon(props.audience.glyph)}</Text>
            <Text style={styles.audienceWord}>{props.audience.word}</Text>

            {props.audience.faces.length > 0 && (
              <View style={styles.facesRow} testID="mast-audience-faces">
                {props.audience.faces.map((face_, index) => (
                  <View key={index} style={[styles.faceWrap, index === 0 && styles.faceWrapFirst]}>
                    <Avatar initials={face_.initials} avatar={face_.avatar} team={face_.team} />
                  </View>
                ))}
              </View>
            )}

            <Text style={styles.audienceCount} testID="mast-audience-count">
              {props.audience.count}
            </Text>
          </Pressable>
        )}

        {props.personalNote !== null && (
          <View style={[styles.personalWrap, noteOpen && { zIndex: 20 }]} onPointerLeave={dismissNote} testID="mast-personal">
            <Pressable
              role="button"
              accessibilityState={{ expanded: noteOpen }}
              aria-describedby={noteOpen ? personalNoteId : undefined}
              onPress={() => { setNoteOpen(!notePressed); setNotePressed(!notePressed); }}
              onHoverIn={() => setNoteOpen(true)}
              onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); dismissNote(); } }}
              onBlur={dismissNote}
              style={({ hovered }) => [styles.personalBtn, hovered && styles.personalBtnHovered]}
              testID="mast-personal-note"
            >
              {/* ⚠️ `personalWord`'S OWN STYLE, NOT A BARE `<Text>` — the
                  identical treatment `audienceBtn`'s own leading icon gets a
                  few lines up (`<Text style={styles.audienceWord}>`), which
                  this button is built to match ("looks like the audience
                  button beside it — same pill, same weight", this file's own
                  docblock). A style-less `<Text>` carries no `fontFamily`, so
                  the glyph drew in react-native-web's own fallback face at
                  its own unpinned line height instead of the row's. */}
              <Text style={styles.personalWord}>{props.icon(GLYPH.personal)}</Text>
              <Text style={styles.personalWord}>{props.personalNote.word}</Text>
              <Text style={styles.personalMark}>{props.icon(GLYPH.personalMark)}</Text>
            </Pressable>

            <PersonalNote
              id={personalNoteId}
              open={noteOpen}
              title={props.personalNote.title}
              body={props.personalNote.body}
              points={props.personalNote.points}
              icon={props.icon}
              testID="mast-personal-note-pop"
            />
          </View>
        )}

        <View style={styles.dot} />
        <Text style={styles.chipText} testID="mast-count-chip">
          {props.countChip}
        </Text>

        {props.totalChip !== null && showsTotal && (
          <>
            <View style={styles.dot} />
            <Text style={styles.chipText} testID="mast-total-chip">
              {props.totalChip}
            </Text>
          </>
        )}

        {props.description !== '' &&
          showsDescription &&
          (props.canManage && !props.personal ? (
            <>
              <View style={styles.dot} />
              <Pressable
                role="button"
                onPress={props.onOpenIdentity}
                title={props.description}
                style={({ hovered }) => [styles.descriptionBtn, hovered && styles.descriptionChipHovered]}
                testID="mast-description"
              >
                <Text style={styles.descriptionChip} numberOfLines={1}>
                  {props.description}
                </Text>
              </Pressable>
            </>
          ) : (
            <>
              <View style={styles.dot} />
              <Text style={styles.descriptionChip} numberOfLines={1} title={props.description} testID="mast-description">
                {props.description}
              </Text>
            </>
          ))}
    </View>
  );
}

/** The actions row — quick add, AI, pin, settings. See this file's own docblock on the three-piece split. */
export function MastActions(props: MastViewProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    actionsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
    },
    actionBtn: {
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
    actionBtnPrimary: {
      backgroundColor: tokens.accent,
      borderColor: 'transparent',
    },
    // `.nl-btn-primary:hover` (`dispatch-shell.css:221`) — Quick add wore
    // `nl-btn nl-btn-primary nl-btn-sm` (`quick-add-button.blade.php:28`).
    actionBtnPrimaryHovered: {
      backgroundColor: tokens['accent-deep'],
    },
    // `.nl-btn-ghost:hover` (`dispatch-shell.css:249`) — the AI-assist button
    // and the pin/settings icon buttons below all wear `nl-btn-ghost` in
    // Blade (`quick-add-button.blade.php:57`, the deleted `files.blade.php`'s
    // `.tasks-pin-toggle`/settings link). Only the border moves: this row's
    // own text is already `tokens.ink`, the rule's own hover colour.
    actionBtnHovered: {
      borderColor: tokens.faint,
    },
    actionBtnOn: {
      borderColor: tokens.accent,
    },
    actionText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: 700,
      color: tokens.ink,
    },
    actionTextOnAccent: {
      color: tokens['on-accent'],
    },
    actionTextOn: {
      color: tokens.accent,
    },
    iconOnlyBtn: {
      alignItems: 'center',
      justifyContent: 'center',
      width: 32,
      height: 32,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
    },
    iconOnlyGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 13,
      color: tokens.ink,
    },
    // Same `nl-btn-ghost` origin as `actionBtnHovered` above, restated for
    // the square icon-only variant (pin, settings).
    iconOnlyBtnHovered: {
      borderColor: tokens.faint,
    },
  });

  return (
    <View style={styles.actionsRow} testID="mast-actions">
      {props.quickAdd !== null && (
          <>
            {/* ⚠️ SEE THIS FILE'S OWN DOCBLOCK AND `MastViewProps.onQuickAdd`'s:
                a real `onPress` calling a callback prop, not `dataSet` — RNW's
                `Pressable` stops a click before it ever reaches the document-
                level delegate `dataSet` used to lean on. */}
            <Pressable
              role="button"
              onPress={() => props.onQuickAdd?.()}
              accessibilityLabel={props.quickAdd.add.label}
              dataSet={{ tip: props.quickAdd.add.tooltip }}
              style={({ hovered }) => [styles.actionBtn, styles.actionBtnPrimary, hovered && styles.actionBtnPrimaryHovered]}
              testID="mast-quick-add"
            >
              <Text style={[styles.actionText, styles.actionTextOnAccent]}>{props.icon(props.quickAdd.add.glyph)}</Text>
              <Text style={[styles.actionText, styles.actionTextOnAccent]}>{props.quickAdd.add.label}</Text>
            </Pressable>

            {props.quickAdd.aiAssist !== null && (
              <Pressable
                role="button"
                onPress={() => props.onAiAssist?.()}
                accessibilityLabel={props.quickAdd.aiAssist.label}
                dataSet={{ tip: props.quickAdd.aiAssist.tooltip }}
                style={({ hovered }) => [styles.actionBtn, hovered && styles.actionBtnHovered]}
                testID="mast-plan-ai"
              >
                <Text style={styles.actionText}>{props.icon(props.quickAdd.aiAssist.glyph)}</Text>
                <Text style={styles.actionText}>{props.quickAdd.aiAssist.label}</Text>
              </Pressable>
            )}
          </>
        )}

        {props.pin !== null && (
          <Pressable
            role="button"
            accessibilityState={{ selected: props.pin.on }}
            accessibilityLabel={props.pin.label}
            dataSet={{ tip: props.pin.label }}
            onPress={props.onPin}
            style={({ hovered }) => [styles.iconOnlyBtn, hovered && !props.pin?.on && styles.iconOnlyBtnHovered, props.pin?.on && styles.actionBtnOn]}
            testID="mast-pin"
          >
            <Text style={[styles.iconOnlyGlyph, props.pin.on && styles.actionTextOn]}>{props.icon(GLYPH.pin)}</Text>
          </Pressable>
        )}

        {/*
          ⚠️ AFTER THE PIN, BEFORE THE GEAR — `space-header-menus.blade.php`'s
          own order (`:57-74` the pin, `:103-108` the bin, `:117-120` the
          gear), and that partial states the reason rather than leaving it to
          be guessed: "the bin leads because a deleted task is still work,
          nearer to the board than its setup is."

          ⚠️ `nl-btn nl-btn-ghost nl-btn-sm`, THE SAME FAMILY AS THE PIN AND
          THE GEAR, so it takes the identical `iconOnlyBtn` box rather than a
          look of its own. Blade's `uk-tooltip` is the product tooltip here
          (`dataSet` tip), as on the pin and the gear.

          ⚠️ AND IT IS `onNavigate`, NOT A LINK, BECAUSE TIER A HAS NO
          TRANSPORT — not because the destination is Blade. It is not:
          `?view=trash` answers `Inertia::render('Trash', …)`, so
          `MastHost.tsx`'s `navigate()` visits it rather than reloading the
          whole page. See `MastBin.href`'s own docblock.

          ⚠️ AND THE SENTENCE ABOVE IS PHRASED TO AVOID ONE WORD ON PURPOSE.
          `TierAStaysPortableTest` skips a line only when it STARTS with `*`,
          `//` or `/*`, so a continuation line inside a JSX comment is scanned
          like code — and that word followed by a full stop reads as the DOM
          accessor it refuses.
        */}
        {props.bin !== null && (
          <Pressable
            role="link"
            accessibilityLabel={props.bin.label}
            dataSet={{ tip: props.bin.label }}
            onPress={() => props.onNavigate((props.bin as MastBin).href)}
            style={({ hovered }) => [styles.iconOnlyBtn, hovered && styles.iconOnlyBtnHovered]}
            testID="mast-bin"
          >
            <Text style={styles.iconOnlyGlyph}>{props.icon(props.bin.glyph)}</Text>
          </Pressable>
        )}

        {props.settingsHref !== null && (
          <Pressable
            role="link"
            accessibilityLabel={props.labels.settings}
            dataSet={{ tip: props.labels.settings }}
            onPress={() => props.onNavigate(props.settingsHref as string)}
            style={({ hovered }) => [styles.iconOnlyBtn, hovered && styles.iconOnlyBtnHovered]}
            testID="mast-settings"
          >
            <Text style={styles.iconOnlyGlyph}>{props.icon(GLYPH.settings)}</Text>
          </Pressable>
        )}
    </View>
  );
}
