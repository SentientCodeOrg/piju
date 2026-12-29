/**
 * One note, as the front page's notes card draws it — the Tier A twin of
 * `home-note-row.blade.php`. Not `NoteListRow.tsx`: that file is the notes
 * TAB's own row (folders, drag, workspace caption, a `current` state); this
 * one is a digest row that spans every board the reader belongs to and
 * offers two of `web/noteMenu.ts`'s four sections only (`row.offers` is always
 * the literal `'pin postit'`).
 *
 * ⚠️ THE PRESS OPENS A POST-IT, AND `href` IS STILL THE REAL ONE. Blade's own
 * reason: leaving Home to read four lines of a note used to cost the reader
 * their place on the page; `note-postit.js` takes a plain left press and
 * lays the note over Home instead, while ⌘-click, middle-click, Shift and a
 * script-free load still land on `/notes/{id}/open`.
 *
 * ⚠️ `data-pinned="1"|"0"`, NOT LEFT TO A CLASS. `web/noteMenu.ts:586-589`
 * reads the row's OWN `data-pinned` first and falls back to the thumbtack's
 * `.tasks-notes-row-pin` CLASS only when the attribute is absent — a Tier A
 * row has no class, so the attribute is the only route, and page 6 shipped
 * this exact gap once already (every note answered "not pinned").
 *
 * ⚠️ `data-note-title`, BARE, ON THE TITLE. `note-postit.js`'s `ROW_TITLES`
 * (`:111-123`) matches Home's title by the CLASS `.tasks-home-event-title`
 * today; a Tier A title carries no class, so `[data-note-title]` — the
 * spelling that selector list already recognises for a different row's own
 * live rename — is this row's route in, once batch 8i widens `ROW_TITLES`
 * to read it everywhere rather than on the notes tab alone.
 *
 * ⚠️ `data-note-row` CARRIES THE ID, NOT EMPTY. Blade's own value —
 * `web/noteMenu.ts` reads it straight off the row it opened for.
 *
 * ⚠️ TIER A.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface HomeNoteRowShape {
  id: number;
  /** The React key where ids can repeat — see `HomeTaskRowShape.rowKey`. Absent: the id. */
  rowKey?: string;
  title: string;
  pinned: boolean;
  /** `/notes/{id}/open` — the post-it opener AND the plain-fallback href. */
  href: string;
  /** Same value as `href` today — kept distinct because `data-note-open` is what `web/noteMenu.ts`'s "Open note" reads, not what this row navigates with. */
  openHref: string;
  offers: 'pin postit';
  where: string | null;
  by: string | null;
  when: string | null;
}

export interface HomeNoteRowProps {
  row: HomeNoteRowShape;
  menuLabel: string | null;
  /** `app.note_pinned` — the thumbtack's own tooltip. */
  pinnedTitle?: string | null;
  icon: (glyph: string) => React.ReactNode;
  /** The post-it open. */
  onOpen: (id: number) => void;
  onRowMenu: (id: number) => void;
  testID?: string;
}

export function HomeNoteRow(props: HomeNoteRowProps): React.ReactElement {
  const tokens = useTokens();
  const { row } = props;
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}-${row.id}`);

  // See `HomeEventRow.tsx`'s own note on this same pair — identical markup
  // (`.tasks-home-event-row` > `.tasks-home-event` + `.tasks-rowmenu`),
  // `home-note-row.blade.php`'s own docblock: "THE SAME LAYOUT THE EVENT AND
  // FILE ROWS WEAR".
  const [rowHovered, setRowHovered] = useState(false);
  const [menuHovered, setMenuHovered] = useState(false);

  const styles = StyleSheet.create({
    root: {
      position: 'relative',
    },
    link: {
      paddingVertical: 8,
      paddingHorizontal: 7.2,
      borderRadius: 10,
    },
    linkHovered: {
      backgroundColor: tokens['surface-2'],
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingRight: 28.8,
    },
    pinGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      marginRight: 4.8,
      color: tokens.accent,
    },
    title: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13.6,
      lineHeight: 18.36,
      fontWeight: 600,
      color: tokens.ink,
    },
    meta: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 5.6,
      marginTop: 2.4,
    },
    metaText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.68,
      lineHeight: 16.352,
      color: tokens.faint,
    },
    dot: {
      width: 3,
      height: 3,
      borderRadius: 999,
      backgroundColor: tokens['line-strong'],
    },
    menu: {
      position: 'absolute',
      top: 5.6,
      right: 5.6,
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 7,
      opacity: 0.45,
    },
    menuRevealed: {
      opacity: 1,
    },
    // `.tasks-rowmenu:hover` (app.css:12681) — see `HomeEventRow.tsx`'s own
    // note on this identical pair: `opacity` restated even though this
    // row's own nesting already guarantees it whenever `menuHoveredSelf`
    // applies.
    menuHoveredSelf: {
      opacity: 1,
      backgroundColor: tokens['surface-2'],
    },
    menuGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      color: tokens.faint,
    },
    menuGlyphOn: {
      color: tokens.ink,
    },
  });

  const metaParts = [row.where, row.by, row.when].filter((part): part is string => part !== null && part !== '');

  return (
    <View
      style={styles.root}
      onPointerEnter={() => setRowHovered(true)}
      onPointerLeave={() => setRowHovered(false)}
      dataSet={{
        noteRow: String(row.id),
        noteOpen: row.openHref,
        noteOffers: row.offers,
        pinned: row.pinned ? '1' : '0',
      }}
      testID={part('row')}
    >
      <Pressable
        style={rowHovered ? [styles.link, styles.linkHovered] : styles.link}
        href={row.href}
        dataSet={{ postitNote: String(row.id), menuThrough: '' }}
        onPress={() => props.onOpen(row.id)}
        testID={part('title')}
      >
        <View style={styles.titleRow}>
          {row.pinned && (
            <Text style={styles.pinGlyph} title={props.pinnedTitle ?? undefined} aria-hidden>
              {props.icon('fas fa-thumbtack')}
            </Text>
          )}
          <Text style={styles.title} numberOfLines={1} dataSet={{ noteTitle: '' }}>
            {row.title}
          </Text>
        </View>

        <View style={styles.meta}>
          {metaParts.map((text, index) => (
            <React.Fragment key={index}>
              {index > 0 && <View style={styles.dot} />}
              <Text style={styles.metaText}>{text}</Text>
            </React.Fragment>
          ))}
        </View>
      </Pressable>

      {props.menuLabel !== null && (
        <Pressable
          style={({ focused }) => [
            styles.menu,
            (rowHovered || focused) && styles.menuRevealed,
            menuHovered && styles.menuHoveredSelf,
          ]}
          role="button"
          dataSet={{ noteMenuOpen: '' }}
          accessibilityLabel={props.menuLabel}
          title={props.menuLabel}
          aria-haspopup="true"
          onPress={() => props.onRowMenu(row.id)}
          onHoverIn={() => setMenuHovered(true)}
          onHoverOut={() => setMenuHovered(false)}
          testID={part('menu')}
        >
          <Text style={menuHovered ? [styles.menuGlyph, styles.menuGlyphOn] : styles.menuGlyph}>{props.icon('fas fa-ellipsis')}</Text>
        </Pressable>
      )}
    </View>
  );
}
