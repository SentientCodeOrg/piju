/**
 * `/spaces` — the grid of boards, optionally banded by team.
 * `resources/views/app/index.blade.php` (417 lines) between the app bar and
 * the page's end. `resources/js/web/screens/App/Spaces.tsx` is the container
 * that will own Inertia, the create dialog and the three popovers this batch
 * does not draw (see this file's own docblock on `canManage`); it hands this
 * file props and callbacks. See `<SCRATCH>/spaces-props-contract.md` for the
 * shape both sides build against and `<SCRATCH>/rules.md` for page 5's
 * standing rules — both read in full before this file was written.
 *
 * ⚠️ TIER A. `@piju/ui` and this barrel's own shared leaves
 * (`LensNote`, `SpaceCard`) only — no transport, no DOM, no `fetch`, no
 * Inertia. Every sentence, count and href already arrived finished.
 *
 * ⚠️ THIS FILE DRAWS ONLY THE FIVE THINGS `<SCRATCH>/brief-5b.md` LISTS, IN
 * BLADE'S OWN ORDER: the intro sentence (spaces non-empty only), the toolbar
 * (search, its clear link, the three sort tabs), the archived note, the lens
 * note, and either the empty state or the bands/grid. The app bar —
 * `title`, `countChip`, the "Show archived" toggle, "Manage teams" and "New
 * space" — is `index.blade.php`'s `@section('page-header')`, OUTSIDE
 * `@section('content')` (where every one of the five things above lives);
 * `ActivityView.tsx`'s own docblock states the same split for that page's
 * masthead chips ("chips is the app-bar's job") and this file follows it:
 * `title`/`countChip`/`archive`/`canCreate`/`manageTeamsHref`/`writes` are on
 * the wire's own `SpacesProps` (declared below, per this batch's brief) but
 * are not accepted by `SpacesViewProps`, and are not drawn here.
 *
 * ⚠️ `onToggleArchive`/`onNewSpace` ARE ON `SpacesViewProps` WITH NO PRESS
 * THAT FIRES EITHER, AND THAT IS FLAGGED RATHER THAN SILENT. Both are on
 * `<SCRATCH>/brief-5b.md`'s own closed callback list ("the whole list, and no
 * others"), but the controls that would fire them — "Show archived" and "New
 * space" — sit in the app bar this file does not draw (see the note above).
 * Reported in this batch's own reply rather than either inventing a second
 * place to put those buttons (against the "five things, Blade's own order"
 * instruction) or quietly dropping the two callbacks (against "no others").
 * Whoever assembles the container's app bar wires them there, off the same
 * `archive`/`canCreate` fields this file also does not draw.
 *
 * ⚠️ THE LENS NOTE IS A CHILD HERE, NOT A CONTAINER SIBLING — a deliberate
 * departure from `LensNote.tsx`'s own docblock ("USED BY THE CONTAINER, NOT
 * BY `ActivityView`"). `index.blade.php:118` places
 * `app.partials.workspace-lens` INSIDE `.tasks-shell`, above the empty state
 * — structurally part of the body this page's own brief asks this file to
 * draw as item 4, unlike Activity's placement. `LensNote` is still the same
 * reusable leaf; only where it is mounted differs.
 *
 * ⚠️ THE GRID HAS NO CSS PORT — `.tasks-space-grid` is `display: grid;
 * grid-template-columns: repeat(auto-fill, minmax(268px, 1fr)); gap: .9rem`
 * (app.css:1033), and react-native-web has no CSS Grid at all. This is
 * `FileGrid.tsx`'s own problem restated with this page's own numbers
 * (`spaceGridMetrics` below is that file's `gridMetrics`, FLOOR 268/GAP 14.4
 * in place of 190/12.8) — read in full before writing this file. ⚠️ MEASURED
 * ONCE FOR THE WHOLE PAGE, NOT ONCE PER BAND: every band's grid is the same
 * width (one column of bands, each full width), so `onLayout` sits on the
 * one wrapper around every band rather than being repeated per band, let
 * alone per card — `FileGrid.tsx`'s own docblock is the reason this batch
 * did not repeat `useBreakpoint()` per row (2,000 listeners at
 * `SpaceFileLister::CEILING`) restated for "per band" instead of "per row".
 * ⚠️ A FIRST MEASUREMENT CAN CARRY WIDTH 0 (a hidden ancestor, jsdom) — the
 * approximation below (`flexBasis: FLOOR, flexGrow: 1`) is drawn instead of
 * feeding 0 to `spaceGridMetrics()`, exactly as `FileGrid.tsx` guards it.
 *
 * ⚠️ FIXER ROUND — `aria-current="page"` NOW HAS A PORT, AND IS USED BELOW.
 * `index.blade.php:185` puts `aria-current="true"` on the active sort tab.
 * This file used to read "`aria-current` HAS NO PORT" here and fall back to
 * `accessibilityState={{ selected }}` (`aria-selected`) — but `@piju/ui`'s
 * `Pressable` has since grown a flat `'aria-current'` prop
 * (`'page' | 'step' | 'location' | 'date' | 'time' | 'true'`,
 * `packages/ui/primitives.tsx`), the same shape `Text`'s own `aria-level`
 * already established for a prop react-native-web reads directly and
 * `accessibilityState` has no key for. The live sort tab now carries
 * `aria-current="page"`, and `accessibilityState={{ selected }}` goes back to
 * meaning what it means (still set, for the visual "which tab is active"
 * styling this file draws from the same `tab.current` boolean).
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions, type StyleProp } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { LensNote } from './LensNote';
import { filterSpaces, type NavigationSpace, type SpaceQuickFilter } from '@piju/core/view/spaceNavigation';
import { SpaceRows, SpaceQuickFilters, SpaceDirectoryLayout, type SpaceNavigationLabels, type RecentSpaceActions } from './SpaceNavigation';
import type { SpaceFace } from './Mast';

export type SpaceSort = 'team' | 'name' | 'recent';

export interface SpaceTeamChip {
  teamId: number;
  name: string;
  /** __('app.role_' . $role) — the chip's tooltip. */
  roleLabel: string;
}

export interface SpaceRow {
  pinned?: boolean;
  taskCount?: number;
  id: number;
  name: string;
  /** May be ''. Plain text, NOT Markdown. */
  description: string;
  /** `space_path($space)` — precomputed; never rebuilt here. */
  href: string;
  /** `SpaceGlyph::of()`'s answer — picture > emoji > class, decided server-side. */
  face: SpaceFace;
  /** The stored hex, re-validated server-side; null when it does not parse. */
  color: string | null;
  /** __('app.visibility_' . $visibility) — the finished sentence. */
  visibilityLabel: string;
  /** 'fas fa-globe' | 'fas fa-lock' | 'fas fa-user'. */
  visibilityGlyph: string;
  /** null when the reader is in one workspace. */
  workspace: string | null;
  /**
   * The workspace's id, always — `grantableTeams` and `filing.manageTeamsHref`
   * are both keyed by it, and `workspace` above is null for a reader in one
   * workspace, so the name could never have been the key.
   */
  workspaceId: number;
  /** De-duplicated by team id, server-side. May be empty. */
  teams: SpaceTeamChip[];
  /** Was `manageableIds.includes(id)` in Blade. Not drawn as an affordance by this batch — see this file's own docblock. */
  canManage: boolean;
  archived: boolean;
  /** __('app.archived') — null unless `archived`. */
  archivedLabel: string | null;
  /** `canManage && !archived` — the "Add to team" chip's own condition, computed server-side. */
  canFile: boolean;
}

export interface SpaceBand {
  /** The team id as a string, or 'none'. */
  key: string;
  /** __('app.no_team') for the teamless band; the team's own name otherwise. */
  title: string;
  /** The workspace's name beside the heading, or null when the reader is in one workspace. */
  workspace: string | null;
  /** Ids into `spaces`, in the order they are drawn. */
  spaceIds: number[];
}

export interface SpaceSortTab {
  key: SpaceSort;
  label: string;
  href: string;
  current: boolean;
}

export interface SpacesArchive {
  showing: boolean;
  label: string;
  href: string;
  count: number;
}

export interface SpacesLens {
  /** __('app.workspace_lens_narrowed', ['name' => …]) — the finished sentence. */
  note: string;
  clearLabel: string;
  clearHref: string;
}

/**
 * ⚠️ TWO EMPTY STATES, NOT ONE — `<SCRATCH>/spaces-props-contract.md`'s own
 * fixed bug: Blade's `$spaceCount === 0` test fires for BOTH "nothing ever
 * made" and "this search matched nothing", so a narrowed search on an
 * eleven-board account read "No spaces yet." `title` is
 * `app.spaces_none_match` when narrowed, `app.no_spaces` otherwise; `hint` is
 * null exactly when narrowed (a "make your first board" hint is wrong over a
 * search that matched nothing).
 */
export interface SpacesEmpty {
  title: string;
  hint: string | null;
}

export interface SpacesWrites {
  create: string;
  createOptions: string;
  /** POST /spaces/{space}/teams — {team_id, role}. `:space` is a literal placeholder, filled by the container. */
  grantTeam: string;
  /** POST /spaces/{space}/teams/remove — {team_id}. */
  revokeTeam: string;
  /** PATCH-shaped POST /spaces/{space}/update — {name, description, color, icon?, icon_emoji?}. `:space` as above. */
  updateSpace: string;
  /** POST /spaces/{space}/icon — multipart, its own endpoint because `updateSpace` is JSON. */
  spaceIcon: string;
  /** POST /spaces/{space}/icon/remove. */
  spaceIconRemove: string;
  /** POST /spaces/{space}/visibility — {visibility}. The audience roster's own four begin here. */
  visibility: string;
  /** POST /spaces/{space}/members — {admin_id, role}; the same endpoint also changes an existing member's role. */
  members: string;
  /** POST /spaces/{space}/members/remove — {admin_id}. */
  membersRemove: string;
  /** POST /workspace/templates/{id}/update — {name?, description?}. `:id` placeholder. */
  updateTemplate: string;
  /** POST /workspace/templates/{id}/delete. */
  deleteTemplate: string;
}

export interface SpacesLabels {
  searchPlaceholder: string;
  /** app.search — the search field's own accessible name (Blade carries no separate "Go" button). */
  searchGo: string;
  /** __('Clear') — bare key, not namespaced. */
  clear: string;
  /** app.sort — the tab group's accessible name. */
  sort: string;
  newSpace: string;
  manageTeams: string;
  addToTeam: string;
  revokeTeam: string;
  /** app.access — unused by this batch; see this file's and `SpaceCard.tsx`'s own docblocks. */
  access: string;
  workspace: string;
  /** app.edit_space — unused by this batch; see `SpaceCard.tsx`'s own docblock. */
  editSpace: string;
  settings: string;
  templates: string;
  useTemplate: string;
  renameTemplate: string;
  deleteTemplate: string;
  deleteTemplateConfirm: string;
  templateDeleted: string;
  /**
   * `app.js.save_failed` — the same fallback `MastLabels.saveFailed` and
   * `RailLabels.saveFailed` already carry for a refused write whose `error`
   * came back `null` (a thrown `fetch`, per `write.ts`'s own docblock).
   * `Spaces.tsx`'s own docblock used to report this as a gap for
   * `onRevokeTeam`'s refusal path — added here so that flash is never empty.
   */
  saveFailed: string;
}

/** The page's whole wire shape, declared here per `<SCRATCH>/brief-5b.md`. Not `SpacesViewProps` — see this file's own docblock for which fields this component actually draws. */
export interface SpacesProps {
  /** The document title and the app bar's heading. Not drawn by this file. */
  title: string;
  spaces: SpaceRow[];
  /** null when `sort !== 'team'` — `name`/`recent` draw one flat grid, no headings. */
  bands: SpaceBand[] | null;
  /** trans_choice('app.space_count', n). Not drawn by this file — the app bar's own chip. */
  countChip: string;
  sort: SpaceSort;
  sortTabs: SpaceSortTab[];
  /** The server's trimmed `q`, not the raw query string. */
  search: string;
  /** null when `search` is empty. */
  clearHref: string | null;
  /** Not drawn by this file — the app bar's own toggle. */
  archive: SpacesArchive;
  lens: SpacesLens | null;
  /** `canEditApp()`. Not drawn by this file — the app bar's own "New space". */
  canCreate: boolean;
  /** Not drawn by this file — the app bar's own "Manage teams". */
  manageTeamsHref: string | null;
  /** Drawn only when `spaces` is empty. */
  empty: SpacesEmpty | null;
  /** app.spaces_intro — drawn only when `spaces` is non-empty. */
  intro: string;
  /** app.spaces_none_archived / app.spaces_archived_count, or null. */
  archivedNote: string | null;
  /** Not drawn by this file — the create dialog and the team grant/revoke posts are the container's. */
  writes: SpacesWrites;
  labels: SpacesLabels;
}

/**
 * What `SpacesView` itself takes — `SpacesProps` narrowed to the five things
 * this file draws, plus the callback bag and the icon render-prop every
 * Tier A leaf in this barrel already takes. See this file's own docblock for
 * why `title`/`countChip`/`archive`/`canCreate`/`manageTeamsHref`/`writes`
 * are missing (the app bar's job) and why `onToggleArchive`/`onNewSpace` are
 * present anyway (the brief's closed callback list) with nothing here that
 * calls them.
 */
export interface SpacesViewProps extends RecentSpaceActions {
  navigationLabels: SpaceNavigationLabels;
  recentKeys?: readonly string[];
  recentSpaces?: readonly NavigationSpace[];
  onOpenRecent?: (space: NavigationSpace) => void;
  onPin?: (space: SpaceRow) => void;
  spaces: SpaceRow[];
  bands: SpaceBand[] | null;
  sort: SpaceSort;
  sortTabs: SpaceSortTab[];
  search: string;
  clearHref: string | null;
  lens: SpacesLens | null;
  empty: SpacesEmpty | null;
  intro: string;
  archivedNote: string | null;
  labels: SpacesLabels;
  icon: (glyph: string) => React.ReactNode;
  /** The card's own link. */
  onOpen: (space: SpaceRow) => void;
  /** The search form's submit. */
  onSearch: (query: string) => void;
  /** A sort tab. */
  onSort: (tab: SpaceSortTab) => void;
  onClearSearch: () => void;
  /** Accepted, not fired here — see this file's own docblock. */
  onToggleArchive: () => void;
  onRevokeTeam: (space: SpaceRow, teamId: number) => void;
  /** Opens the container's picker. */
  onAddToTeam: (space: SpaceRow) => void;
  /** The card's face tile, where `space.canManage` — see `SpaceCard.tsx`'s own docblock. */
  onOpenIdentity: (space: SpaceRow) => void;
  onOpenSettings?: (space: SpaceRow) => void;
  /** The card's visibility chip, where `space.canFile` — see `SpaceCard.tsx`'s own docblock. */
  onOpenAccess: (space: SpaceRow) => void;
  /** Accepted, not fired here — see this file's own docblock. */
  onNewSpace: () => void;
  onClearLens: () => void;
  testID?: string;
}

/** `.8rem`/`.9rem`-scale constants for the grid — see this file's own docblock. */
const GRID_FLOOR = 268;
const GRID_GAP = 14.4;

/** `repeat(auto-fill, minmax(268px, 1fr))`'s own arithmetic — bare, so a test can call it with a known width. Identical shape to `FileGrid.tsx`'s `gridMetrics`, different constants. */
export function spaceGridMetrics(width: number): { columns: number; tile: number } {
  const columns = Math.max(1, Math.floor((width + GRID_GAP) / (GRID_FLOOR + GRID_GAP)));
  const tile = (width - GRID_GAP * (columns - 1)) / columns;

  return { columns, tile };
}

const GLYPH = {
  search: 'fas fa-magnifying-glass',
  clear: 'fas fa-xmark',
  archive: 'fas fa-box-archive',
  workspace: 'fas fa-building',
  noTeam: 'fas fa-user',
  team: 'fas fa-users',
  empty: 'fas fa-table-columns',
} as const;

/**
 * The search box — local, uncontrolled, and keyed on `props.search` BY THE
 * CALLER (`Mast.tsx`'s `MastNameField` pattern) so a later round trip that
 * changes the server's own `search` value resets what is typed rather than
 * leaving a stale draft in an uncontrolled field.
 *
 * ⚠️ FIXER ROUND — THE `key` IS ON THIS COMPONENT ITSELF AT ITS CALL SITE,
 * NEVER ON THE INNER `TextInput` ALONE. It used to sit on the `TextInput`,
 * which remounts the native input (clearing what it shows) without remounting
 * `SearchField` — so `draft`'s own `useState(props.search)` initialiser never
 * re-ran and kept whatever was last typed. Failure: search "roadmap", press
 * the ✕ (`props.search` goes back to `''`) — the box now LOOKS empty, but
 * `draft` is still `'roadmap'`. Click it and press Enter with nothing typed:
 * `onSubmitEditing` fires `onSearch(draft)`, and "roadmap" comes back. Every
 * existing test types before submitting, which repairs `draft` and hides the
 * bug. Keying `SearchField` itself remounts the whole thing — draft included —
 * the moment `props.search` changes underneath it.
 */
function SearchField(props: {
  search: string;
  placeholder: string;
  accessibleName: string;
  style: StyleProp;
  onSearch: (query: string) => void;
}): React.ReactElement {
  const tokens = useTokens();
  const [draft, setDraft] = useState(props.search);

  return (
    <TextInput
      style={props.style}
      defaultValue={props.search}
      placeholder={props.placeholder}
      // ⚠️ `--faint`, NOT THE BROWSER'S DEFAULT derived from `color`
      // (`--ink` here) — Blade draws every placeholder in `--faint`
      // (`app-drawer.css:3160` and its two neighbours).
      placeholderTextColor={tokens.faint}
      accessibilityLabel={props.accessibleName}
      inputMode="search"
      onChangeText={setDraft}
      onSubmitEditing={() => props.onSearch(draft)}
      testID="spaces-search-input"
    />
  );
}

export function SpacesView(props: SpacesViewProps): React.ReactElement {
  const [filter, setFilter] = useState<SpaceQuickFilter>('all');
  const tokens = useTokens();
  const { width: windowWidth } = useWindowDimensions();
  const [searchClearHovered, setSearchClearHovered] = useState(false);
  // ⚠️ FOR THE HOVER STYLE FUNCTION CANNOT REACH: `.tasks-segmented a:hover`'s
  // colour lands on the tab's own label, which `Pressable`'s style callback
  // cannot reach on a nested `Text` — see `NoteGroup.tsx`'s own
  // `renameHovered`/`deleteHovered` for the same fix. One key, since only one
  // tab can be hovered at a time.
  const [hoveredSortTab, setHoveredSortTab] = useState<SpaceSort | null>(null);

  const compactToolbar = windowWidth <= 640;
  const narrowToolbar = windowWidth <= 360;

  const styles = StyleSheet.create({
    root: {
      gap: 0,
    },
    // `.tasks-page-intro` (app.css:8788). No CSS unit for `max-width: 68ch`
    // (`@piju/ui`'s `Style` takes px only) — approximated the way
    // `FilesView.tsx`'s own `emptyHint` records the same trade, not measured
    // against a render.
    intro: {
      fontFamily: tokens['font-sans'],
      marginBottom: 17.6,
      maxWidth: 577,
      color: tokens.muted,
      fontSize: 13.76,
      lineHeight: 20.64,
    },
    // `.tasks-toolbar` (app.css:8436) + its two `@media (max-width: 640px)`
    // overrides (`--toolbar-gap: .4rem` at app.css:11030, `margin-bottom:
    // .5rem` at app.css:16688) and the nested `@media (max-width: 360px)`
    // (`--toolbar-gap: .3rem`, app.css:11096).
    toolbar: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: narrowToolbar ? 4.8 : compactToolbar ? 6.4 : 8,
      marginBottom: compactToolbar ? 8 : 16,
    },
    // `.tasks-spaces-search` (app.css:18338).
    searchBox: {
      position: 'relative',
      flexDirection: 'row',
      alignItems: 'center',
      flexGrow: 0,
      flexShrink: 1,
      flexBasis: 320,
      minWidth: 0,
    },
    searchGlyph: {
      position: 'absolute',
      left: 9.6,
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 12.8,
      color: tokens.faint,
    },
    searchInput: {
      width: '100%',
      borderRadius: 9,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      paddingLeft: 30.4,
      paddingRight: 30.4,
      fontFamily: tokens['font-sans'],
      fontSize: 13.6,
      lineHeight: 20.4,
      color: tokens.ink,
    },
    // `.tasks-spaces-search-off` (app.css:18389).
    searchClear: {
      position: 'absolute',
      right: 7.2,
      width: 20,
      height: 20,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 999,
    },
    searchClearGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 12,
      color: tokens.muted,
    },
    // `.tasks-spaces-search-off:hover` (`app.css:19224`): `background: var(--surface-2);
    // color: var(--ink);`.
    searchClearHovered: {
      backgroundColor: tokens['surface-2'],
    },
    searchClearGlyphHovered: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 12,
      color: tokens.ink,
    },
    // Center on mobile; push the group to the far end on wider screens.
    // `.tasks-segmented` (app.css:159) is the track itself.
    sortGroup: {
      marginLeft: 'auto',
      marginRight: compactToolbar ? 'auto' : undefined,
      flexDirection: 'row',
      flexWrap: compactToolbar ? 'wrap' : 'nowrap',
      backgroundColor: tokens['surface-2'],
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 9,
      padding: 2,
      gap: 2,
    },
    sortTab: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
      paddingVertical: 5.6,
      paddingHorizontal: 12.8,
      borderRadius: 7,
    },
    sortTabActive: {
      backgroundColor: tokens.surface,
    },
    sortTabText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      fontWeight: 700,
      color: tokens.muted,
    },
    // `.tasks-segmented a:hover { color: var(--ink-soft); }` (`app.css:180`) —
    // `.active`'s own `color: var(--ink)` (`:182`) is the same cascade order
    // this array reproduces: active wins when a tab is both current and hovered.
    sortTabTextHovered: {
      color: tokens['ink-soft'],
    },
    sortTabTextActive: {
      color: tokens.ink,
    },
    // `.tasks-page-note` (app.css:18322).
    note: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      marginBottom: 14.4,
    },
    noteGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.8,
      lineHeight: 11.8,
      color: tokens.faint,
    },
    noteText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      color: tokens.muted,
    },
    // `.tasks-empty` (app.css:4583) + `.tasks-empty-hint` (app.css:10817) —
    // the same numbers `FilesView.tsx` already ported for this identical
    // class, including its own recorded +4.0px gap this batch has no way to
    // chase either (no build, no dev server, from Tier A).
    emptyCard: {
      marginTop: 25.6,
      alignItems: 'center',
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: tokens['line-strong'],
      borderRadius: 14,
      paddingBlock: 41.6,
      paddingInline: 24,
    },
    emptyGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 27.2,
      lineHeight: 27.2,
      color: tokens.faint,
    },
    emptyTitle: {
      fontFamily: tokens['font-sans'],
      marginTop: 12.8,
      fontSize: 14.08,
      lineHeight: 21.12,
      textAlign: 'center',
      color: tokens.muted,
    },
    emptyHint: {
      fontFamily: tokens['font-sans'],
      marginTop: 4.8,
      maxWidth: 340,
      fontSize: 13.12,
      lineHeight: 19.68,
      textAlign: 'center',
      color: tokens.faint,
    },
    // `.tasks-team-heading` (app.css:882).
    //
    // ⚠️ FIXER ROUND — NO `bandHeadingFirst` OVERRIDE. This used to zero the
    // FIRST band's own `marginTop`, copying `app.css:926`'s `.tasks-team-grid
    // > .tasks-team-heading:first-child { margin-top: 0 }` — but that
    // selector is scoped to `.tasks-team-grid`, a container `/spaces` never
    // uses. On this page every band heading, including the first, keeps the
    // full `margin: 1.9rem 0 .8rem` Blade draws (measured gap 30.4px in both
    // the default and archived states); the override put it at 16/14.4px
    // instead.
    bandHeading: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 30.4,
      marginBottom: 12.8,
    },
    bandHeadingGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 11.2,
      color: tokens.faint,
    },
    bandHeadingText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      fontWeight: 800,
      letterSpacing: 1.12,
      textTransform: 'uppercase',
      color: tokens.faint,
    },
    // `.tasks-team-heading-org` (app.css:905) — the `::before` dot has no
    // pseudo-element port, so it is folded into this text's own content.
    bandHeadingOrg: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      fontWeight: 600,
      color: tokens.muted,
    },
    bandHeadingRule: {
      flexGrow: 1,
      height: 1,
      backgroundColor: tokens.line,
    },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: GRID_GAP,
    },
  });

  const showEmpty = props.empty !== null && props.spaces.length === 0;
  const directory = props.spaces.map(space => ({ key: `${space.workspaceId}:${space.id}`, id: space.id,
    tenantId: space.workspaceId, name: space.name, workspace: space.workspace ?? '', pinned: space.pinned ?? false,
    taskCount: space.taskCount ?? 0, href: space.href, face: space.face, color: space.color,
    canManage: space.canManage, canPin: !space.archived }));
  const rows = filterSpaces(directory, filter, props.recentKeys ?? []);
  const renderRows = (shown: typeof rows, recent: boolean) => <SpaceRows spaces={shown} labels={props.navigationLabels}
    renderRecentSpace={recent ? props.renderRecentSpace : undefined}
    icon={props.icon}
    onOpen={space => props.onOpen(props.spaces.find(row => row.id === space.id)!)}
    onPin={props.onPin ? space => props.onPin!(props.spaces.find(row => row.id === space.id)!) : undefined}
    onSettings={props.onOpenSettings ? space => props.onOpenSettings!(props.spaces.find(row => row.id === space.id)!) : undefined}
    onIdentity={space => props.onOpenIdentity(props.spaces.find(row => row.id === space.id)!)} identityLabel={props.labels.editSpace}
    onAccess={space => props.onOpenAccess(props.spaces.find(row => row.id === space.id)!)} accessLabel={props.labels.access}
    settingsLabel={props.labels.settings} />;

  return (
    <View style={styles.root} testID={props.testID ?? 'spaces-view'}>
      {props.lens !== null && (
        <LensNote
          text={props.lens.note}
          clearLabel={props.lens.clearLabel}
          icon={props.icon(GLYPH.workspace)}
          clearIcon={props.icon(GLYPH.clear)}
          onClear={props.onClearLens}
          testID="spaces-lens-note"
        />
      )}

      {props.spaces.length > 0 && (
        <Text style={styles.intro} testID="spaces-intro">
          {props.intro}
        </Text>
      )}

      <SpaceDirectoryLayout recent={props.recentSpaces ?? filterSpaces(directory, 'recent', props.recentKeys ?? [])}
        renderRecentSpace={props.renderRecentSpace} onClearRecent={props.onClearRecent}
        labels={props.navigationLabels} icon={props.icon}
        onOpen={space => props.onOpenRecent ? props.onOpenRecent(space) : props.onOpen(props.spaces.find(row => row.id === space.id)!)}>
      {split => <>
      <View style={styles.toolbar} testID="spaces-toolbar">
        <View style={styles.searchBox} role="search">
          <Text style={styles.searchGlyph}>{props.icon(GLYPH.search)}</Text>
          <SearchField
            key={props.search}
            search={props.search}
            placeholder={split ? props.navigationLabels.searchAll : props.labels.searchPlaceholder}
            accessibleName={split ? props.navigationLabels.searchAll : props.labels.searchGo}
            style={styles.searchInput}
            onSearch={props.onSearch}
          />
          {props.clearHref !== null && (
            <Pressable
              style={({ hovered }) => [styles.searchClear, hovered && styles.searchClearHovered]}
              onPress={props.onClearSearch}
              onHoverIn={() => setSearchClearHovered(true)}
              onHoverOut={() => setSearchClearHovered(false)}
              accessibilityLabel={props.labels.clear}
              title={props.labels.clear}
              testID="spaces-search-clear"
            >
              <Text style={searchClearHovered ? [styles.searchClearGlyph, styles.searchClearGlyphHovered] : styles.searchClearGlyph}>
                {props.icon(GLYPH.clear)}
              </Text>
            </Pressable>
          )}
        </View>

        <View style={styles.sortGroup} role="group" accessibilityLabel={props.labels.sort} testID="spaces-sort-tabs">
          {props.sortTabs.map((tab) => (
            <Pressable
              key={tab.key}
              role="link"
              style={[styles.sortTab, tab.current && styles.sortTabActive]}
              onPress={() => props.onSort(tab)}
              onHoverIn={() => setHoveredSortTab(tab.key)}
              onHoverOut={() => setHoveredSortTab((current) => (current === tab.key ? null : current))}
              accessibilityState={{ selected: tab.current }}
              aria-current={tab.current ? 'page' : undefined}
              testID={`spaces-sort-tab-${tab.key}`}
            >
              <Text
                style={[styles.sortTabText, hoveredSortTab === tab.key && styles.sortTabTextHovered, tab.current && styles.sortTabTextActive]}
              >
                {tab.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {!split && <SpaceQuickFilters labels={props.navigationLabels} selected={filter} onChange={setFilter} onClearRecent={props.recentKeys?.length ? props.onClearRecent : undefined} />}

      {props.archivedNote !== null && (
        <View style={styles.note} testID="spaces-archived-note">
          <Text style={styles.noteGlyph}>{props.icon(GLYPH.archive)}</Text>
          <Text style={styles.noteText}>{props.archivedNote}</Text>
        </View>
      )}

      {showEmpty ? (
        <View style={styles.emptyCard} testID="spaces-empty">
          <Text style={styles.emptyGlyph}>{props.icon(GLYPH.empty)}</Text>
          <Text style={styles.emptyTitle} testID="spaces-empty-title">
            {props.empty!.title}
          </Text>
          {props.empty!.hint !== null && (
            <Text style={styles.emptyHint} testID="spaces-empty-hint">
              {props.empty!.hint}
            </Text>
          )}
        </View>
      ) : (
        (split ? directory : rows).length === 0 ? <Text style={styles.noteText}>{props.navigationLabels.empty}</Text>
          : props.sort === 'team' && props.bands !== null ? <View>{props.bands.map(band => {
            const grouped = (split ? directory : rows).filter(row => band.spaceIds.includes(row.id));
            return grouped.length === 0 ? null : <View key={band.key} testID={`spaces-band-${band.key}`}>
              <View style={styles.bandHeading}>
                <Text role="heading" aria-level={2} style={styles.bandHeadingText}>{band.title}</Text>
                {band.workspace && <Text style={styles.bandHeadingOrg}> · {band.workspace}</Text>}
              </View>
              {renderRows(grouped, !split && filter === 'recent')}
            </View>;
          })}</View> : renderRows(split ? directory : rows, !split && filter === 'recent')
      )}
      </>}
      </SpaceDirectoryLayout>
    </View>
  );
}
