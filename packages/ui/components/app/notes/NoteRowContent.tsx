import React from 'react';
import { StyleSheet, Text, View } from '../../../index';
import { useTokens } from '../../../tokens';
import { Marked } from './Marked';
export interface NoteRowDisplay {
  title: string; pinned: boolean; preview: string | null;
  kindLabel?: string; kindGlyph?: string; previewGlyph?: string | null;
  board?: string; workspace?: string | null;
  /** When it was last saved, already worded for the reader (`Today`, `14:32`, `3 Sep`); on the "where" line. */
  when?: string | null;
}
/** Read-only note facts, shared without changing browser links or menu anchors. */
export function NoteRowContent({ note, pinnedLabel, icon, titleDataSet, titleTestID, previewLines = 2, query }: {
  note: NoteRowDisplay; pinnedLabel?: string; icon?: (glyph: string) => React.ReactNode;
  titleDataSet?: Record<string, string | number>; titleTestID?: string; previewLines?: number;
  /** What the reader searched for: its first folded match is marked in the title and the preview. */
  query?: string | null;
}) {
  const tokens = useTokens();
  const glyph = (name: string, fallback: string) => icon ? icon(name) : fallback;
  const styles = StyleSheet.create({
    topLine: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 4.8,
    },
    kindBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingVertical: 0.8,
      paddingHorizontal: 6.4,
      borderRadius: 999,
      backgroundColor: tokens['accent-tint'],
    },
    // ⚠️ `lineHeight` IN PIXELS ON EVERY GLYPH, at the body's own 1.5 —
    // react-native-web's `Text` inherits no typography, and a glyph left at
    // the font's own box draws 10–14% shorter than the words beside it and
    // pulls the row up with it. `noteKind` measures 10.56/15.84 in Blade
    // (`measure6-blade.json`), which is where this pair comes from.
    kindGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.56,
      lineHeight: 15.84,
      color: tokens['accent-deep'],
    },
    kindText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.56,
      lineHeight: 15.84,
      fontWeight: 700,
      letterSpacing: 0.317,
      textTransform: 'uppercase',
      color: tokens['accent-deep'],
    },
    title: {
      flexShrink: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 14.4,
      lineHeight: 21.6,
      fontWeight: 600,
      color: tokens.ink,
    },
    // ⚠️ THE WORDS ALONE, IN THEIR OWN `Text` — see the `[data-note-title]`
    // note beside it in the markup below. It repeats the typography rather
    // than leaning on inheritance because §5's rule is that EVERY `<Text>`
    // names a token colour and `tokens['font-sans']`; react-native-web
    // inherits neither reliably across a nested `Text`.
    titleWord: {
      fontFamily: tokens['font-sans'],
      fontSize: 14.4,
      lineHeight: 21.6,
      fontWeight: 600,
      color: tokens.ink,
    },
    pinGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      marginRight: 4.8,
      color: tokens.accent,
    },
    snippet: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens.muted,
    },
    snippetGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      color: tokens.muted,
    },
    where: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
    },
    whereGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.5,
      lineHeight: 15.75,
      marginRight: 3.6,
      color: tokens.faint,
    },
    whereText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.5,
      lineHeight: 15.75,
      color: tokens.faint,
    },
    whereOrg: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      fontWeight: 600,
      lineHeight: 16.32,
      color: tokens['ink-soft'],
      backgroundColor: tokens['accent-tint'],
      paddingVertical: 0.8,
      paddingHorizontal: 6.4,
      borderRadius: 999,
      marginLeft: 7.2,
    },
  });
  return <View>
    <View style={styles.topLine}>
      {note.kindLabel && <View style={styles.kindBadge}>
        {note.kindGlyph && <Text style={styles.kindGlyph}>{glyph(note.kindGlyph, '▤')}</Text>}
        <Text style={styles.kindText}>{note.kindLabel}</Text>
      </View>}
      <Text style={styles.title} numberOfLines={1} title={note.title} testID={titleTestID}>
        {note.pinned && <Text style={styles.pinGlyph} accessibilityLabel={pinnedLabel}>{glyph('fas fa-thumbtack', '◆')}</Text>}
        <Text style={styles.titleWord} dataSet={titleDataSet}><Marked text={note.title} query={query} /></Text>
      </Text>
    </View>
    {note.preview && <Text style={styles.snippet} numberOfLines={previewLines}>
      {note.previewGlyph && <Text style={styles.snippetGlyph}>{glyph(note.previewGlyph, '')} </Text>}<Marked text={note.preview} query={query} />
    </Text>}
    {(note.board || note.when) && <View style={styles.where}>
      {note.board && <Text style={styles.whereGlyph}>{glyph('fas fa-table-columns', '▤')}</Text>}
      {note.board && <Text style={styles.whereText}>{note.board}</Text>}
      {note.board && note.workspace && <Text style={styles.whereOrg}>{note.workspace}</Text>}
      {note.when && <Text style={styles.whereText}>{note.board ? ` · ${note.when}` : note.when}</Text>}
    </View>}
  </View>;
}
