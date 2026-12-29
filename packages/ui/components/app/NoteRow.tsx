import { NoteRowContent } from '@piju/ui/components/app/notes/NoteRowContent';
/**
 * One search result — a note, or a file (which reuses this row's exact shape:
 * `search.blade.php:390-505` draws both under `.tasks-search-note`, and only
 * the three inner lines and the presence of a menu differ). See
 * `<SCRATCH>/search-props-contract.md` §4.4.
 *
 * ⚠️ A FILE'S SECOND LINE DRAWS UNCONDITIONALLY. `attachments.task_id` is
 * `NOT NULL` (`fixture6-census.md`), so `search.blade.php:495-497`'s "file
 * with no task" branch is dead markup — never ported (§1 #9 of the contract).
 *
 * ⚠️ TIER A, AND THE WRAPPER'S MARKUP IS A CONTRACT — the brief's own words:
 * "the note row keeps `data-note-row`, `data-note-open`, `data-note-offers`,
 * `data-note-menu-open`". `web/noteMenu.ts` binds all four by attribute, not by
 * class (`app.partials.search.blade.php:409-411`'s own comment: "note-menu.js
 * reads `data-note-row` for the id and the ⋯ itself as the markup's record of
 * what may be done"), so they are reproduced exactly and a FILE row — which
 * carries no menu at all (`ResultRow.offers` is `null` on one) — carries none
 * of them. `data-menu-through` rides along on the note's own anchor too:
 * Blade's `<a data-menu-through>` is what tells the menu module's right-click
 * resolution "this is the link that navigates", the same attribute
 * `web/menu/row.ts` reads and the quick-search overlay's own rows wear; a
 * file's anchor carries no such attribute in Blade either; the same is true
 * here.
 *
 * ⚠️ THE ⋯ OWNS ITS OWN PRESS, AND THIS FILE ARGUED THE OPPOSITE FIRST — the
 * same correction `TaskRow.tsx`'s own docblock records, for the same reason:
 * react-native-web's `PressResponder.onClick` calls `event.stopPropagation()`
 * unconditionally on every non-disabled `Pressable`, so `web/noteMenu.ts`'s
 * delegated `[data-note-menu-open]` listener never heard the press and the
 * button did nothing at all.
 *
 * ⚠️ AND ON THIS ROW ONE WAY IN STILL WORKED, WHICH IS WHY IT LOOKED FINE.
 * `onContextMenu` is not an event that responder stops (it stops one only for
 * a touch pointer carrying `onLongPress`), so a RIGHT-CLICK on a note row
 * opened the real menu while the ⋯ beside it was dead — the discoverable way
 * in broken and the invisible one working.
 *
 * ⚠️ TWO MORE FACTS THE ROW NOW STATES ABOUT ITSELF, both for the same
 * reason — a Tier A row has no classes, and `web/noteMenu.ts` and
 * `note-postit.js` were reading two of these off classes:
 *   `data-pinned="1"|"0"` — `build()` read the thumbtack CLASS, so a pinned
 *     note was offered "Pin to the top", re-pinned, and could never be
 *     unpinned from this page. The attribute wins where it is present.
 *   `data-note-title` on the heading — `note-postit.js`'s `ROW_TITLES` is four
 *     class spellings, so renaming a note in a post-it left this row wearing
 *     the old name. That module now has a fifth, attribute route.
 *
 * ⚠️ `Pressable`'S `href`/`hrefAttrs` ALREADY EXIST — `packages/ui/
 * primitives.tsx` carries them in this checkout (6c's round, contract §9,
 * landed before this file was finished). Used here as declared: `href` on
 * every row, `hrefAttrs={{ download: true }}` only where `row.download`.
 *
 * ⚠️ NEITHER HREF NEEDS `onVisit`/`preventDefault` — Contract §9's own table:
 * a note's `/notes/{id}/open` and a file's `/attachments/{id}` are both real,
 * non-Inertia destinations, unlike the kind pills or the search ✕.
 *
 * ⚠️ AND THE ANCHOR HAS NO `onPress` — THE RISK THAT CLAUSE RECORDED WAS
 * REAL, AND IT WAS MEASURED. `packages/ui/primitives.tsx`'s docblock on `href`
 * says outright that "`onPress` does NOT suppress the anchor's own
 * navigation", and the container wired `onOpen` to
 * `window.location.assign(row.href)` — the same url the anchor was already
 * going to. Both ran:
 *   a FILE row downloaded TWICE — `invoice.pdf` and `invoice (1).pdf`, two
 *     audit rows, two reads of the object store;
 *   a ⌘-CLICK destroyed the page you were on — `PressResponder` skips
 *     `onPress` only on `altKey`, so ⌘-click opened the new tab AND
 *     `location.assign` navigated the old one. Confirmed in a browser: a
 *     ⌘-click on a note row left `/search` for `/spaces/2?view=notes&note=3`.
 * `href` alone already gives navigation, download, ⌘-click, middle-click and
 * "copy link address" — everything the callback was duplicating — so the
 * callback is gone from the anchor. No escape hatch was added to
 * `packages/ui`: none of these three rows needs one.
 *
 * ⚠️ THE CSS GRID DOES NOT PORT. `.tasks-search-note` (app.css:16240) is
 * `display: grid; grid-template-areas: "kind title" ". snippet" ". where"` —
 * an indented second column under the badge with no width of its own.
 * `packages/ui/style.ts` refuses `display: grid` outright ("no CSS Grid in
 * React Native — use flex") and a `View` has no way to measure the badge's own
 * rendered width to fake the indent. Drawn instead as a flush-left column:
 * [badge + title] on the first line, the snippet and the "where" line each
 * full width below it, with no indent. Recorded as a gap, not silently exact.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export type ResultKind = 'note' | 'file';

export interface ResultRow {
  id: number;
  kind: ResultKind;
  /** `__('app.result_kind_note')` | `__('app.result_kind_file')`. */
  kindLabel: string;
  /** `'fas fa-note-sticky'` | `'fas fa-paperclip'`. */
  kindGlyph: string;
  /** The note's title, or the attachment's `original_name`. */
  title: string;
  /** `Note::isPinned()`. Always `false` on a file. */
  pinned: boolean;
  /**
   * The second line: `Note::snippet(120)` for a note; the task's title (with
   * `fas fa-list-check`) for a file. ⚠️ NEVER `null` on a file — see this
   * file's own docblock.
   */
  second: { text: string; glyph: string | null };
  /** Which board it is on, and which workspace when the reader is in several. */
  where: { name: string; workspace: string | null };
  /** `/notes/{id}/open` — a real navigation — or `/attachments/{id}` — a byte stream. */
  href: string;
  /** `true` on a file: the anchor takes `download`, and must never be an Inertia visit. */
  download: boolean;
  /**
   * `web/noteMenu.ts`'s own vocabulary, verbatim: `'pin postit'` on a note.
   * ⚠️ `null` ON A FILE — a file row carries no menu at all.
   */
  offers: string | null;
}

export interface NoteRowProps {
  row: ResultRow;
  /** What was searched for: its first folded match is marked (D6). */
  query?: string | null;
  menuLabel: string | null;
  icon: (glyph: string) => React.ReactNode;
  /**
   * ⚠️ OPTIONAL, AND NOT WIRED TO THE ANCHOR — see this file's own docblock on
   * the double navigation. `href` does the whole job for both kinds of row
   * this page draws, and pairing the two ran both. Kept in the shape because
   * the contract's `NoteRowProps` names it and a later page may draw a note
   * row that is NOT a link (Home's card opens a post-it in place); a caller
   * that omits it, as `/search`'s container now does, loses nothing.
   */
  onOpen?: (row: ResultRow) => void;
  /**
   * The ⋯ press. See this file's own docblock: `web/noteMenu.ts` cannot hear a
   * press inside a `Pressable`, so the row hands its id up and the container
   * calls `openNoteMenu()`.
   *
   * ⚠️ THE ID, NOT A RECT — the same reason `TaskRowProps.onRowMenu` gives.
   * The container finds `[data-note-row="{id}"]` and measures it.
   *
   * ⚠️ REQUIRED, EVEN THOUGH ONLY A NOTE DRAWS THE BUTTON. A file row and a
   * row with no `menuLabel` never call it; making it optional would let a ⋯
   * draw and do nothing, which is the defect this prop exists to fix.
   */
  onRowMenu: (id: number) => void;
  /**
   * A PREFIX, not a full id — `SearchView` passes the one literal
   * `"search-row"` for every note/file row, and this file appends
   * `-{kind}-{id}` for the row, `-title-{kind}-{id}` for the title and
   * `-menu-{id}` for the ⋯, which is what produces §4.7's exact
   * `search-row-{kind}-{id}` / `search-row-title-{kind}-{id}` /
   * `search-row-menu-{id}`.
   */
  testID?: string;
}

export function NoteRow(props: NoteRowProps): React.ReactElement {
  const tokens = useTokens();
  const { row } = props;
  const showMenu = row.kind === 'note' && row.offers !== null && props.menuLabel !== null;
  // `.tasks-search-note:hover { background: var(--surface-2); }` (`app.css:
  // 17016`) — `.tasks-search-note` is the WRAPPING `<li>` (this file's own
  // docblock: Blade's `<li data-note-row> <a data-menu-through>…</a> <button>
  // ⋯</button> </li>`), not the anchor alone, so the tint has to track the
  // pointer across the WHOLE row, ⋯ included — the `onPointerEnter`/
  // `onPointerLeave` idiom `home/HomeEventRow.tsx` uses for the same shape.
  const [rowHovered, setRowHovered] = useState(false);
  // ⚠️ FOR THE HOVER STYLE FUNCTION CANNOT REACH: the ⋯'s own glyph colour.
  const [menuHovered, setMenuHovered] = useState(false);

  const rootTestID = props.testID === undefined ? undefined : `${props.testID}-${row.kind}-${row.id}`;
  const titleTestID = props.testID === undefined ? undefined : `${props.testID}-title-${row.kind}-${row.id}`;
  const menuTestID = props.testID === undefined ? undefined : `${props.testID}-menu-${row.id}`;

  const styles = StyleSheet.create({
    root: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 4.8,
      paddingVertical: 9.6,
      paddingHorizontal: 12.8,
      borderBottomWidth: 1,
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    // `.tasks-search-note:hover { background: var(--surface-2); }`
    // (`app.css:17016`) — `root`, not `body`, IS `.tasks-search-note`: it
    // carries the class's own `padding: .6rem .8rem` (the numbers above),
    // and `body` (the anchor) carries none of it. A previous version of this
    // file tinted `body` instead — `flex: 1; minWidth: 0` and nothing else —
    // which drew the highlight inset by the full padding on all four sides
    // rather than the row band Blade draws.
    rootHovered: {
      backgroundColor: tokens['surface-2'],
    },
    body: {
      flex: 1,
      minWidth: 0,
      gap: 1.6,
    },
    menu: {
      flexGrow: 0,
      flexShrink: 0,
      width: 24,
      height: 24,
      marginTop: 8.8,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 7,
      backgroundColor: 'transparent',
    },
    menuGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      color: tokens.faint,
    },
    // `.tasks-rowmenu:hover { opacity: 1; background: var(--surface-2); color: var(--ink); }`
    // (`app.css:12681`) — both this row's ⋯ and `TaskRow.tsx`'s wear the same
    // class. The `opacity` third is skipped: this port already draws the
    // button at full opacity at rest, a pre-existing deviation from Blade's
    // reveal-on-hover `.45`, out of scope for a hover-only fix.
    menuHovered: {
      backgroundColor: tokens['surface-2'],
    },
    menuGlyphHovered: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      color: tokens.ink,
    },
  });

  // ⚠️ THE WRAPPER, NOT THE ANCHOR, CARRIES THE ROW'S OWN THREE ATTRIBUTES —
  // Blade's `<li data-note-row data-note-open data-note-offers>` wraps the
  // `<a data-menu-through>`; the two are not the same element. Unconditional
  // for every note, matching `@foreach ($notes as $note)`'s own row — never
  // gated on `menuLabel`, which only decides whether the ⋯ itself is drawn.
  // ⚠️ `pinned` IS THE FOURTH, AND IT IS NEW — `web/noteMenu.ts:587` decided
  // between "Pin to the top" and "Unpin" by looking for the thumbtack's CLASS
  // inside the row, and a Tier A row has no classes. The string, like
  // `data-can-edit` on a task row: that module compares `=== '1'`.
  const rootDataSet =
    row.kind === 'note'
      ? {
          noteRow: String(row.id),
          noteOpen: row.href,
          pinned: row.pinned ? '1' : '0',
          ...(row.offers !== null ? { noteOffers: row.offers } : {}),
        }
      : undefined;

  return (
    <View
      style={rowHovered ? [styles.root, styles.rootHovered] : styles.root}
      onPointerEnter={() => setRowHovered(true)}
      onPointerLeave={() => setRowHovered(false)}
      dataSet={rootDataSet}
      testID={rootTestID}
    >
      <Pressable
        style={styles.body}
        // ⚠️ NO `onPress`. See this file's own docblock: an `href` and an
        // `onPress` to the same place both ran — a file downloaded twice and a
        // ⌘-click navigated the page you were leaving from.
        href={row.href}
        hrefAttrs={row.download ? { download: true } : undefined}
        dataSet={row.kind === 'note' ? { menuThrough: '' } : undefined}
      >
        <NoteRowContent note={{ title: row.title, pinned: row.pinned, preview: row.second.text, kindLabel: row.kindLabel,
          kindGlyph: row.kindGlyph, previewGlyph: row.second.glyph, board: row.where.name, workspace: row.where.workspace }}
          icon={props.icon} previewLines={1} titleTestID={titleTestID} titleDataSet={{ noteTitle: '' }} query={props.query} />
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
