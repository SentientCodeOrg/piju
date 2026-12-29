/**
 * One note in the left-hand list of `/spaces/{space}?view=notes` and
 * `/notes` (which spans every board) — the Tier A twin of
 * `resources/views/app/partials/note-row.blade.php`. See
 * `<SCRATCH>/notes-props-contract.md` §3.3 and §4.
 *
 * ⚠️ NOT `NoteRow.tsx`. That file is page 6's `ResultRow` (a note OR a file
 * drawn in a search result, no snippet/labels/editor/workspace/drag/current),
 * and bending it to carry this page's shape is the exact `SearchFilterLabels`
 * failure the contract warns against — one name, two shapes, one of which
 * silently drops half its props. This file is its own type, `NoteListRowShape`,
 * with this page's own attribute contract.
 *
 * ⚠️ TIER A: NO `File`, `HTMLElement`, `Event`, `document` or `window`. Every
 * sentence, date and href already arrived finished.
 *
 * ⚠️ TEN ATTRIBUTES, NONE OF THEM DECORATION — contract §4's own table. Three
 * of them shipped wrong on page 6 and a browser found it, not a green suite:
 *   `data-pinned="1"|"0"` — `web/noteMenu.ts:586` reads the STRING, not a class;
 *     get it backwards and a pinned note is offered "Pin to the top" forever.
 *   `data-note-title` — `note-postit.js`'s `ROW_TITLES` renames a note with
 *     `label.textContent = title`, and the pin lives OUTSIDE this element
 *     (as its sibling, never its child) so the rename cannot destroy it.
 *   `data-note-row` — every module's row anchor, always present; NOT the same
 *     hook as `data-note-id`, which is the drag engine's and is present only
 *     when `row.draggable` (`note-row.blade.php:54-57`).
 *
 * ⚠️ `href` AND NO PRESS HANDLER AT ALL — contract §4.1. `@piju/ui`'s
 * `Pressable.onPress` is `() => void`, carries no event, and "does NOT
 * suppress the anchor's own navigation" (`primitives.tsx`'s own `href`
 * docblock) — so pairing it with `href` here would navigate TWICE, measured
 * on page 6 as a ⌘-click that opened a new tab *and* destroyed the page
 * behind it. `href` is this page's OWN url (`$notesQuery(['note' => id])`,
 * carrying the filter/sort/search/page and, off `/mine`, `/mine` itself) —
 * NOT `openHref` (`/notes/{id}/open`, a bare redirect used only for the
 * `data-note-open` attribute `web/noteMenu.ts`'s "Open note" reads). The
 * container binds ONE capture-phase `click` listener on the list's root and
 * does the Inertia visit from there; this file does not reach for `onOpen`.
 *
 * ⚠️ `aria-current` LIVES ON THE INNER PRESSABLE, NOT ON `[data-note-row]`
 * ITSELF — reported, not silently decided. `@piju/ui`'s `ViewProps` carries
 * no `aria-current` (only `PressableProps` does), so the outer `View` that
 * carries `data-note-row` and this row's other identity attributes cannot
 * also carry it without extending `@piju/ui`, which is out of this batch's
 * files. It sits on the body `Pressable` instead — the same element that
 * carries `href`, and the nearest analogue to Blade's single `<a
 * aria-current>` (Blade's row is one element; this port is a `View` wrapper
 * plus two sibling `Pressable`s, the same split `TaskRow.tsx`/`NoteRow.tsx`
 * already use for the identical reason: react-native-web's `PressResponder`
 * stops a click at the first `Pressable` boundary, so the ⋯ cannot be nested
 * inside the row's own link). §6.1's highlight CSS must therefore key off
 * `[data-note-row] [aria-current="true"]` (a descendant match), not a
 * compound selector on one node — flagged for whoever writes that rule.
 *
 * ⚠️ `data-note-shelf` IS NEVER OMITTED. `note-row.blade.php:72`: "Empty
 * means unfiled, the same spelling the drag zones use" — so a note with no
 * folder gets `data-note-shelf=""`, not a missing attribute (which
 * `web/noteMenu.ts`'s "Move to" tick could not tell apart from "unwired").
 *
 * ⚠️ `data-note-offers` GATES ON `offers`, `data-note-menu-open` GATES ON
 * `menuLabel` — TWO DIFFERENT THINGS. Unlike page 6's `NoteRow` (where
 * `offers === null` on a FILE row means "no menu at all", because that row
 * draws two kinds of result), every row on THIS page is a note and
 * `offers === null` means "the full menu" (`note-row.blade.php`'s own
 * comment: silence off `writeSpaceId` means everything is offered). So the
 * ⋯ itself is gated on `menuLabel !== null` (`canWrite`) alone, never on
 * `offers`.
 *
 * ⚠️ `data-note-id` + `data-note-drag` TOGETHER, NEW ATTRIBUTE — contract
 * §5.2's selector translation. Blade's drag engine matched
 * `.tasks-notes-row.is-draggable`, a class Tier A cannot carry; the port
 * pairs the existing `data-note-id` (unchanged) with a new, empty-valued
 * `data-note-drag`, both present only when `row.draggable`, so
 * `noteDrag.ts`'s `itemSelector`/`handleSelector` can both read
 * `[data-note-id][data-note-drag]` (the row is its own handle).
 *
 * ⚠️ `data-note-labels` IS ALWAYS DRAWN, EMPTY OR NOT — `note-row.blade.php`:
 * "web/noteMenu.ts fills it in place and an element that was never there is one
 * it cannot find." Never gated on `labels.length > 0`.
 *
 * ⚠️ THE LABEL CHIPS ARE NOT `<LabelChip>`. `LabelChip.tsx`'s own
 * `LabelChipProps` has no `dataSet` field — its allowlist forwards `label`,
 * `onPress`, `testID` and nothing else — so a prop this row needs
 * (`data-label-id`, which `web/noteMenu.ts`'s `wornBy()`/`repaint()` read to
 * know what a row is already wearing) would type-check against it and then
 * be silently dropped, the exact failure mode the rules warn about. Reported
 * rather than worked around: drawn here instead with `@piju/ui`'s own
 * `View`/`Text`, matching `.tasks-note-label`'s own rule (not
 * `.tasks-label`'s, which `LabelChip` mirrors and which uses different
 * padding — `app.css:15749` vs `app.css:8310`).
 *
 * ⚠️ `menuLabel` GATES THE ⋯ BUT IS NOT ON `NotesLabels` (contract §3.11).
 * That bag has no `noteMenu`/`rowMenu` field, the way `SearchLabels.rowMenu`
 * exists for page 6's identical control. Reported as a contract gap; this
 * file takes `menuLabel: string | null` as a caller-supplied prop, the same
 * shape `NoteRow`/`TaskRow` already take, so the container can wire it to
 * whatever key the orchestrator adds.
 *
 * ⚠️ F14 (review round 2) — `pinnedTitle`, NEW, SAME SHAPE AS `menuLabel`.
 * `note-row.blade.php:83` puts `title="{{ __('app.note_pinned') }}"` on the
 * thumbtack `<i>` — one sentence, identical on every pinned row, never the
 * note's own words. `app.note_pinned` ("Pinned to the top of the list")
 * already exists in every locale file but nothing calls `__()` on it — it is
 * the one string of `NotesScreen::labels()`'s sixty that reaches nothing.
 * Shipped here as a top-level, caller-supplied prop rather than a per-row
 * wire field for the same reason `menuLabel` is one: the text never varies by
 * row, so repeating it once per note would be the same sentence sent N times.
 * `@piju/ui`'s `Text` sets `title` through a ref (`primitives.tsx`'s own
 * `useTitledRef` docblock) but still takes it as an ordinary prop — no
 * workaround needed, unlike the props `View`/`Pressable` silently drop.
 * NEEDED FROM THE CONTAINER: `NotesScreen.php`'s `labels()` does not call
 * `__('app.note_pinned')` today, so nothing can source this prop until it
 * does (R2 owns that file) and `Notes.tsx` forwards the new key into
 * `<NoteListRow pinnedTitle={labels.pinnedTitle}>` (R1 owns that file). See
 * this round's report.
 *
 * ⚠️ OPTIONAL, NOT REQUIRED — reported, not a preference. `NoteGroup.tsx`
 * (this round's R2, off limits to this file) is the only caller and does not
 * pass it yet; a required field here would have failed `tsc` on a file this
 * round does not touch. `undefined`/`null` both draw no `title=`.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Marked } from './notes/Marked';

export interface NoteListRowLabel {
  id: number;
  name: string;
  /** Already validated by the server; `null` when unusable. Never re-checked here — see `LabelChip.tsx`'s own note on the same rule. */
  color: string | null;
}

export interface NoteListRowShape {
  id: number;
  title: string;
  /** `Note::snippet(140)` — markdown-stripped. NOT `previewOf(120)`. See contract §3.3. */
  snippet: string;
  /** `inReaderZone(updated_at, 'd/m/Y')`. No `title=` attribute travels with it — contract §2. */
  when: string;
  /** The bare name (`full_name ?: username`), never a sentence — contract §2. */
  editedBy: string | null;
  pinned: boolean;
  /**
   * ⚠️ WHETHER SOMEBODY OUTSIDE THE WORKSPACE CAN READ THIS, by the note's own
   * publication OR through a shared folder. It is on the ROW because that is
   * the only place a reader scrolling forty notes would ever find out — the
   * share panel answers for the one note that is open.
   */
  shared: boolean;
  /** Whether this is the note open in the pane. Drives `aria-current` — see this file's own docblock on where it lands. */
  current: boolean;
  /** THE PAGE'S OWN url (`$notesQuery(['note' => id])`) — the only thing wired to `href`. */
  href: string;
  /** `/notes/{id}/open` — `data-note-open` ONLY. Never used as a press destination. */
  openHref: string;
  /** The span's workspace caption. `null` off `/mine`, or where the reader has only one board. */
  workspace: string | null;
  /** `data-note-shelf`'s source. `null` renders `data-note-shelf=""` — "empty means unfiled". */
  folderId: number | null;
  /** `data-note-offers`'s source. `null` means the full menu, never "no menu" — see this file's own docblock. */
  offers: string | null;
  /** Whether the drag engine may pick this row up — drives `data-note-id`/`data-note-drag` together. */
  draggable: boolean;
  labels: NoteListRowLabel[];
}

/**
 * Bulk select, the desktop's (the web has none): while given, a row the
 * reader may pick draws a tick box and a press on it toggles instead of
 * following `href`; a row `picked()` answers `null` for draws no box and
 * does nothing. Absent draws today's row exactly.
 */
export interface NoteRowSelect {
  picked(row: NoteListRowShape): boolean | null;
  onPick(row: NoteListRowShape): void;
  /** `mine.bulkSelectShort` — the box reads "Select: {title}", as the phone's does. */
  label: string;
}

export interface NoteListRowProps {
  row: NoteListRowShape;
  select?: NoteRowSelect;
  /** `null` draws no ⋯ at all. Gates independently of `row.offers` — see this file's own docblock. */
  menuLabel: string | null;
  /** `app.note_pinned`, the thumbtack's own tooltip — F14, this file's own docblock. `undefined`/`null` draw no `title`. */
  pinnedTitle?: string | null;
  /** `app.note_is_shared`, the globe's own tooltip. One sentence, identical on every shared row. */
  sharedTitle?: string | null;
  /** What the list is searched for: its first folded match is marked in the title and the snippet (D6). */
  query?: string | null;
  icon: (glyph: string) => React.ReactNode;
  /**
   * The ⋯ press. `web/noteMenu.ts` cannot hear a press inside a `Pressable`
   * (react-native-web's `PressResponder.onClick` stops it before it reaches
   * `document`), so the row hands its id up and the container calls
   * `openNoteMenu()`. Required — an optional callback here is a ⋯ that draws
   * and does nothing.
   */
  onRowMenu: (id: number) => void;
  /**
   * A PREFIX. This file appends `-{id}` for the row, `-title-{id}` for the
   * title and `-menu-{id}` for the ⋯, the same convention `NoteRow.tsx`/
   * `TaskRow.tsx` already use.
   */
  testID?: string;
}

export function NoteListRow(props: NoteListRowProps): React.ReactElement {
  const tokens = useTokens();
  const { row } = props;
  const picked = props.select ? props.select.picked(row) : undefined;
  const showMenu = props.menuLabel !== null && picked === undefined;
  // `.tasks-notes-row:hover { background: var(--surface-2); }` (`app.css:
  // 16129`) — the rule targets the outer `<li>` (`root`, `position:
  // relative`), which also contains the absolutely-positioned ⋯, not a
  // `Pressable`. `onPointerEnter`/`onPointerLeave` on `root` is the
  // `home/HomeEventRow.tsx` idiom for tinting a non-`Pressable` box from a
  // hover that has to track the pointer across the WHOLE row.
  const [rowHovered, setRowHovered] = useState(false);
  // ⚠️ FOR THE HOVER STYLE FUNCTION CANNOT REACH: the ⋯'s own glyph colour.
  const [menuHovered, setMenuHovered] = useState(false);

  const rootTestID = props.testID === undefined ? undefined : `${props.testID}-${row.id}`;
  const titleTestID = props.testID === undefined ? undefined : `${props.testID}-title-${row.id}`;
  const menuTestID = props.testID === undefined ? undefined : `${props.testID}-menu-${row.id}`;

  const styles = StyleSheet.create({
    root: {
      position: 'relative',
      flexDirection: 'row',
      alignItems: 'flex-start',
      paddingVertical: 9.6,
      paddingHorizontal: 12,
    },
    // `.tasks-notes-row:hover { background: var(--surface-2); }` (`app.css:
    // 16129`) — `root`, not `body`, IS `.tasks-notes-row`: it carries the
    // class's own `padding: .6rem .75rem` (the numbers above) and the
    // absolutely-positioned ⋯ besides. A previous version of this file
    // tinted `body` instead — `flex: 1; minWidth: 0`, no padding of its own —
    // and its comment claimed the Pressable "covers nearly all of the row's
    // own area"; it covers none of the padding, which is what the reader
    // actually sees light up on hover.
    rootHovered: {
      backgroundColor: tokens['surface-2'],
    },
    body: {
      flex: 1,
      minWidth: 0,
    },
    // `.tasks-notes-row-title` (app.css:15579): `.86rem`/600, one line.
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.76,
      lineHeight: 20.64,
      fontWeight: 600,
      color: tokens.ink,
    },
    titleWord: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.76,
      lineHeight: 20.64,
      fontWeight: 600,
      color: tokens.ink,
    },
    // `.tasks-notes-row-pin` (app.css:16028): outside `[data-note-title]` —
    // see this file's own docblock on why that matters for `note-postit.js`.
    pinGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      marginRight: 4.8,
      color: tokens.accent,
    },
    // The globe on a shared row. The pin above is already the accent, so this
    // is `accent-deep` — the two have to be distinguishable at a glance on a
    // row carrying both, and they are the same size and spacing so a row with
    // one does not sit differently from a row with two.
    sharedGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      marginRight: 4.8,
      color: tokens['accent-deep'],
    },
    // `.tasks-notes-row-snippet` (app.css:15590): `.78rem`, muted, one line.
    snippet: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens.muted,
      marginTop: 2.4,
    },
    // `.tasks-notes-row-when` (app.css:15600): `.72rem`, faint.
    when: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 17.28,
      color: tokens.faint,
      marginTop: 4,
    },
    // `.tasks-notes-row-labels` (app.css:15776): flex-wrap, `.2rem` gap, always drawn.
    labelsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 3.2,
      marginTop: 4.8,
    },
    // `.tasks-note-label` (app.css:15749): `.68rem`/1.5, `on-colour` text.
    labelChip: {
      flexDirection: 'row',
      alignItems: 'center',
      maxWidth: '100%',
      paddingVertical: 0.8,
      paddingHorizontal: 6.4,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: tokens.line,
    },
    labelChipText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 16.32,
      color: tokens['on-colour'],
    },
    // `.tasks-notes-row-menu` (app.css:15823): `1.4rem` square, faint.
    menu: {
      position: 'absolute',
      top: 7.2,
      right: 5.6,
      width: 22.4,
      height: 22.4,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 6,
      backgroundColor: 'transparent',
    },
    menuGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens.faint,
    },
    // `.tasks-notes-row-menu:hover { background: var(--surface-2); color: var(--ink); }`
    // (`app.css:16457`) — the reveal-from-`opacity:.55` third of that rule is
    // skipped, matching `NoteRow.tsx`'s own note: this port already draws the
    // button at full opacity at rest.
    menuHovered: {
      backgroundColor: tokens['surface-2'],
    },
    menuGlyphHovered: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens.ink,
    },
    // `MineListRow`'s own `selectBox`/`selectBoxChecked`/`checkboxTick`/`rowPicked`, the task list's bulk tick.
    selectBox: {
      width: 14,
      height: 14,
      marginTop: 3.3,
      marginRight: 8,
      borderRadius: 3,
      borderWidth: 1,
      borderColor: tokens['line-strong'],
      alignItems: 'center',
      justifyContent: 'center',
    },
    selectBoxChecked: {
      backgroundColor: tokens.accent,
      borderColor: tokens.accent,
    },
    selectTick: {
      fontFamily: tokens['font-sans'],
      fontSize: 9,
      color: tokens.surface,
    },
    rootPicked: {
      backgroundColor: tokens['accent-tint'],
    },
  });

  // ⚠️ ALWAYS PRESENT — see this file's own docblock. `data-note-shelf`'s
  // empty string means unfiled, matching the drag zone's own spelling;
  // `data-note-offers` is the one attribute here that IS omitted when null.
  const rootDataSet: Record<string, string> = {
    noteRow: String(row.id),
    noteOpen: row.openHref,
    noteShelf: row.folderId !== null ? String(row.folderId) : '',
    pinned: row.pinned ? '1' : '0',
    ...(row.offers !== null ? { noteOffers: row.offers } : {}),
    ...(row.draggable ? { noteId: String(row.id), noteDrag: '' } : {}),
  };

  return (
    <View
      style={picked === true ? [styles.root, styles.rootPicked] : rowHovered ? [styles.root, styles.rootHovered] : styles.root}
      onPointerEnter={() => setRowHovered(true)}
      onPointerLeave={() => setRowHovered(false)}
      dataSet={rootDataSet}
      testID={rootTestID}
    >
      {typeof picked === 'boolean' && (
        <Pressable
          role="checkbox"
          accessibilityState={{ checked: picked }}
          accessibilityLabel={`${props.select!.label}: ${row.title}`}
          onPress={() => props.select!.onPick(row)}
          style={[styles.selectBox, picked && styles.selectBoxChecked]}
          testID={props.testID === undefined ? undefined : `${props.testID}-select-${row.id}`}
        >
          {picked && <Text style={styles.selectTick}>{props.icon('fas fa-check')}</Text>}
        </Pressable>
      )}
      <Pressable
        style={styles.body}
        // ⚠️ NO `onPress` outside bulk select. See this file's own docblock —
        // the container's capture-phase listener on the list root does the
        // real navigation. Selecting, the row has no `href` and toggles.
        href={picked === undefined ? row.href : undefined}
        onPress={typeof picked === 'boolean' ? () => props.select!.onPick(row) : undefined}
        aria-current={row.current ? 'true' : undefined}
        // Selecting, the checkbox is the one control with a name and a state.
        tabIndex={props.select === undefined ? undefined : -1}
      >
        <Text style={styles.title} numberOfLines={1} title={row.title} testID={titleTestID}>
          {row.pinned && (
            <Text style={styles.pinGlyph} title={props.pinnedTitle ?? undefined}>
              {props.icon('fas fa-thumbtack')}
            </Text>
          )}
          {/* ⚠️ BEFORE THE TITLE, BESIDE THE PIN, and in the accent rather
              than the muted grey the thumbtack wears. A note being readable
              from the open web is the one fact on this row that is about
              somebody OUTSIDE the workspace, and it should not have to be
              hunted for among the pins. */}
          {row.shared && (
            <Text style={styles.sharedGlyph} title={props.sharedTitle ?? undefined}>
              {props.icon('fas fa-globe')}
            </Text>
          )}
          <Text style={styles.titleWord} dataSet={{ noteTitle: '' }}>
            <Marked text={row.title} query={props.query} />
          </Text>
        </Text>

        <Text style={styles.snippet} numberOfLines={1}>
          <Marked text={row.snippet} query={props.query} />
        </Text>

        <Text style={styles.when} numberOfLines={1}>
          {row.when}
          {row.editedBy !== null && ` · ${row.editedBy}`}
          {row.workspace !== null && ` · ${row.workspace}`}
        </Text>

        {/* ⚠️ ALWAYS DRAWN — see this file's own docblock: `web/noteMenu.ts` finds this strip by attribute and fills it in place, and an element that was never here is one it cannot find. */}
        <View style={styles.labelsRow} dataSet={{ noteLabels: '' }}>
          {row.labels.map((label) => (
            <View
              key={label.id}
              style={[styles.labelChip, { backgroundColor: label.color ?? tokens['surface-2'] }]}
              dataSet={{ labelId: String(label.id) }}
            >
              <Text style={styles.labelChipText}>{label.name}</Text>
            </View>
          ))}
        </View>
      </Pressable>

      {showMenu && (
        <Pressable
          style={({ hovered }) => [styles.menu, hovered && styles.menuHovered]}
          dataSet={{ noteMenuOpen: '' }}
          accessibilityLabel={props.menuLabel ?? undefined}
          title={props.menuLabel ?? undefined}
          onPress={() => props.onRowMenu(row.id)}
          onHoverIn={() => setMenuHovered(true)}
          onHoverOut={() => setMenuHovered(false)}
          testID={menuTestID}
        >
          <Text style={menuHovered ? styles.menuGlyphHovered : styles.menuGlyph}>{props.icon('fas fa-ellipsis')}</Text>
        </Pressable>
      )}
    </View>
  );
}
