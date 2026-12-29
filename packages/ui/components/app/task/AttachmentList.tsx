// Shared task/comment attachment rows. Native adapters explicitly opt out of
// session-protected web URLs; all data, labels and actions come from the host.
import React from 'react';
import { Image, Pressable, StyleSheet, Text, View, type StyleProp } from '../../../index';
import { useTokens } from '../../../tokens';

export interface AttachmentItem {
  id: number;
  original_name: string;
  mime_type: string | null;
  size_bytes: number;
  size_label: string;
  when_label: string;
  viewer_can_delete: boolean;
  preview_kind: string | null;
}

/**
 * ⚠️ `open` IS OPTIONAL BECAUSE A ROW CAN BE ITS OWN OPEN. A host that makes the
 * whole row pressable — the phone does, through `renderRow` — leaves it out, and
 * no text action is drawn; the web still names it, because a row there carries a
 * Download link beside it and two silent halves of one row would be a guess.
 */
export interface AttachmentListLabels { open?: string; delete: string; download?: string; empty: string | null }

export interface AttachmentListProps {
  attachments: AttachmentItem[];
  labels: AttachmentListLabels;
  icon: (glyph: string) => React.ReactNode;
  onOpen?: (attachment: AttachmentItem) => void;
  onDelete?: (attachment: AttachmentItem) => void;
  previewUri?: (attachment: AttachmentItem) => string | null;
  downloadHref?: (attachment: AttachmentItem) => string | null;
  /**
   * Wrap each row in something of the host's own — the phone puts a `Swipeable`
   * and a full-row `Pressable` around it.
   *
   * ⚠️ THE GESTURE BELONGS TO THE HOST, NOT TO THIS FILE. A swipe is a native
   * idiom with a native implementation (`PanResponder`), and this component is
   * rendered by react-native-web too; importing one here would put it in the web
   * bundle to be used by nobody. The host that has the gesture supplies it.
   */
  renderRow?: (row: React.ReactElement, attachment: AttachmentItem) => React.ReactElement;
  testID?: string;
}

function glyphFor(kind: string | null): string {
  const glyphs: Record<string, string> = {
    pdf: 'fa-file-pdf', text: 'fa-file-lines', audio: 'fa-file-audio', video: 'fa-file-video',
    doc: 'fa-file-word', sheet: 'fa-file-excel', archive: 'fa-file-zipper',
  };
  return kind === null ? 'fa-file' : glyphs[kind] ?? 'fa-file';
}

/**
 * One of the small text actions on a row's meta line — Open, Download.
 *
 * ⚠️ HOVER RECOLOURS THE CHILD TEXT, so this state lives outside the row render.
 *
 * ⚠️ AND THE DRAWN BOX IS ~14 POINTS TALL, which is a fine link and a poor
 * target: the label is 11.52/13.824, so a finger aimed at the middle of it
 * misses on a phone. `hitSlop` grows the reach to roughly 44 without growing
 * the text — and the web reads nothing from it, which is right, because a
 * mouse already hits what it can see.
 */
function MetaAction(props: {
  label: string;
  accessibilityLabel: string;
  style: StyleProp;
  styleOn: StyleProp;
  href?: string;
  onPress?: () => void;
  testID?: string;
}): React.ReactElement {
  const [hovered, setHovered] = React.useState(false);
  return <Pressable
    role={props.href === undefined ? 'button' : undefined}
    href={props.href}
    accessibilityLabel={props.accessibilityLabel}
    onPress={props.onPress}
    hitSlop={15}
    onHoverIn={() => setHovered(true)}
    onHoverOut={() => setHovered(false)}
    testID={props.testID}
  ><Text style={hovered ? [props.style, props.styleOn] : props.style}>{props.label}</Text></Pressable>;
}

export function AttachmentList(props: AttachmentListProps): React.ReactElement | null {
  const tokens = useTokens();
  const styles = StyleSheet.create({
    root: { gap: 4 },
    empty: { fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 19.5, color: tokens.muted },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingBlock: 6.4, paddingInline: 8, borderRadius: 8, borderWidth: 1, borderStyle: 'solid', borderColor: tokens.line, backgroundColor: tokens.surface },
    tile: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderStyle: 'solid', borderColor: tokens.line, backgroundColor: tokens['surface-2'], overflow: 'hidden' },
    tileOn: { borderColor: tokens.accent },
    tilePlain: { backgroundColor: 'transparent' },
    tileImage: { width: 44, height: 44 },
    tileGlyph: { fontFamily: tokens['font-sans'], fontSize: 17.6, color: tokens.muted },
    tileGlyphPlain: { fontFamily: tokens['font-sans'], fontSize: 17.6, color: tokens.faint },
    body: { flex: 1, minWidth: 0 },
    name: { fontFamily: tokens['font-sans'], fontSize: 13.44, lineHeight: 20.16, fontWeight: 600, color: tokens.ink },
    meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5, marginTop: 1 },
    metaText: { fontFamily: tokens['font-sans'], fontSize: 11.5, lineHeight: 17.25, color: tokens.faint },
    dot: { width: 3, height: 3, borderRadius: 1.5, backgroundColor: tokens.faint },
    metaAction: { fontFamily: tokens['font-sans'], fontSize: 11.52, lineHeight: 13.824, fontWeight: 600, color: tokens['accent-deep'] },
    metaActionOn: { color: tokens.accent, textDecorationLine: 'underline' },
    action: { backgroundColor: 'transparent', width: 26, height: 26, alignItems: 'center', justifyContent: 'center', borderRadius: 7 },
    actionOn: { backgroundColor: tokens['surface-2'] },
    actionGlyph: { fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 18, color: tokens.faint },
  });

  if (props.attachments.length === 0) {
    return props.labels.empty === null ? null : <Text style={styles.empty} testID={props.testID ? `${props.testID}-empty` : undefined}>{props.labels.empty}</Text>;
  }

  return <View style={styles.root} testID={props.testID}>{props.attachments.map((attachment) => {
    const rowID = props.testID ? `${props.testID}-${attachment.id}` : undefined;
    const preview = props.previewUri === undefined
      ? `/attachments/${attachment.id}/preview`
      : props.previewUri(attachment);
    const canOpen = attachment.preview_kind !== null && props.onOpen !== undefined;
    const href = props.downloadHref === undefined
      ? (props.labels.download === undefined ? null : `/attachments/${attachment.id}`)
      : props.downloadHref(attachment);
    const tile = preview && attachment.preview_kind === 'image'
      ? <Image source={{ uri: preview }} style={styles.tileImage} accessibilityLabel="" />
      : <Text style={attachment.preview_kind === null ? styles.tileGlyphPlain : styles.tileGlyph}>{props.icon(`fas ${glyphFor(attachment.preview_kind)}`)}</Text>;

    const row = <View style={styles.row} testID={rowID}>
      {canOpen ? <Pressable style={({ hovered, focused }) => hovered || focused ? [styles.tile, styles.tileOn] : styles.tile} role="button" accessibilityLabel={attachment.original_name} onPress={() => props.onOpen?.(attachment)} testID={rowID ? `${rowID}-tile` : undefined}>{tile}</Pressable>
        : <View style={[styles.tile, styles.tilePlain]} testID={rowID ? `${rowID}-tile` : undefined}>{tile}</View>}
      <View style={styles.body}>
        <Text style={styles.name} numberOfLines={1} title={attachment.original_name}>{attachment.original_name}</Text>
        <View style={styles.meta}>
          <Text style={styles.metaText}>{attachment.size_label}</Text>
          {attachment.when_label !== '' && <><View style={styles.dot} /><Text style={styles.metaText}>{attachment.when_label}</Text></>}
          {canOpen && props.labels.open !== undefined && <MetaAction label={props.labels.open} style={styles.metaAction} styleOn={styles.metaActionOn} accessibilityLabel={`${props.labels.open}: ${attachment.original_name}`} onPress={() => props.onOpen?.(attachment)} testID={rowID ? `${rowID}-preview` : undefined} />}
          {href !== null && props.labels.download !== undefined && <MetaAction href={href} label={props.labels.download} style={styles.metaAction} styleOn={styles.metaActionOn} accessibilityLabel={`${props.labels.download}: ${attachment.original_name}`} testID={rowID ? `${rowID}-download` : undefined} />}
        </View>
      </View>
      {attachment.viewer_can_delete && props.onDelete !== undefined && <Pressable style={({ hovered, focused }) => hovered || focused ? [styles.action, styles.actionOn] : styles.action} role="button" accessibilityLabel={`${props.labels.delete} ${attachment.original_name}`} title={props.labels.delete} onPress={() => props.onDelete?.(attachment)} testID={rowID ? `${rowID}-delete` : undefined}><Text style={styles.actionGlyph}>{props.icon('fas fa-trash')}</Text></Pressable>}
    </View>;

    // The key sits on a Fragment rather than on the row, so a host's wrapper
    // becomes the outer element without this file knowing what it is.
    return <React.Fragment key={attachment.id}>{props.renderRow === undefined ? row : props.renderRow(row, attachment)}</React.Fragment>;
  })}</View>;
}
