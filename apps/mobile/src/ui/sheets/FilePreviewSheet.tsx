/**
 * A file on a task, shown in the app.
 *
 * ⚠️ THE APP DRAWS IT; THE OS KEEPS IT. Everything a phone can do with a file
 * somebody has looked at — Save Image, Save to Files, send it to another app —
 * lives behind one Share row, because those are the OS's own sheets and this
 * screen would only be a worse copy of them. What this screen is for is the
 * question the share sheet answers badly: *what is this file*.
 *
 * ⚠️ PRESENTATIONAL, LIKE EVERY OTHER SHEET HERE. The bytes are already on
 * disk when this opens — `DrawerSheet` fetched them — and reading text,
 * sharing and removing are callbacks. Nothing here talks to the network, which
 * is what lets a test draw every one of these states with no device.
 *
 * ⚠️ AND A KIND IT CANNOT DRAW SAYS SO RATHER THAN DRAWING NOTHING. An empty
 * white sheet reads as a broken app; a sentence and a Share row reads as a
 * phone being honest about a `.zip`.
 */

import React from 'react';
import { Image, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PdfPage } from './PdfPage';
import { useSheetRoute } from './host';
import { GlassButton } from './SheetHeader';
import { Button } from '../parts';
import { Glyph, ICON } from '../icons';
import { colour, radius, space, text, themed } from '../theme';

export type PreviewBody =
  | { kind: 'image'; uri: string }
  /** Drawn by {@link PdfPage}, which is a different renderer on each platform. */
  | { kind: 'pdf'; uri: string }
  | { kind: 'text'; body: string }
  | { kind: 'none' };

export interface FilePreviewLabels {
  share: string;
  remove: string;
  noPreview: string;
  close: string;
}

export interface FilePreviewProps {
  name: string;
  /** The size line, worded by the core's own formatter. */
  detail: string;
  body: PreviewBody;
  labels: FilePreviewLabels;
  canRemove: boolean;
  onShare: () => void;
  onRemove: () => void;
  onClose: () => void;
}

/** No `Modal` of its own (D20): the `filePreview` route is a full-screen modal. */
export function FilePreviewSheet({ name, detail, body, labels, canRemove, onShare, onRemove, onClose }: FilePreviewProps): React.ReactElement {
  // ⚠️ THE NOTCH IS A FACT ABOUT THE DEVICE, and a full-screen modal draws
  // under it. Without this the file's name draws under the clock and
  // the island — seen on an iPhone 17 simulator before it was added.
  const inset = useSafeAreaInsets();

  // ⚠️ A PDF THE PLATFORM REFUSES TAKES THE SAME HONEST BRANCH AS A `.zip`.
  // A truncated upload, one behind a password, something that is not a PDF at
  // all: the renderer says so rather than throwing, and an empty grey box
  // would read as a broken app. The verdict is keyed by the file's own URI, so
  // the next file opened is judged on its own.
  const source = body.kind === 'pdf' ? body.uri : null;
  const [refused, setRefused] = React.useState<string | null>(null);
  const unreadable = source !== null && refused === source;
  const failed = React.useCallback(() => setRefused(source), [source]);

  return (
    <View style={styles.screen} testID="file-preview">
      <View style={[styles.head, { paddingTop: inset.top + space.sm }]}>
        <GlassButton testID="file-preview-close" glyph="close" label={labels.close} onPress={onClose} />
        <View style={styles.title}>
          <Text style={text.card} numberOfLines={1}>{name}</Text>
          <Text style={text.small}>{detail}</Text>
        </View>

        {/* ⚠️ UP HERE, AWAY FROM SHARE. It sat under the Share button as a red
            row and read as dangerous, because the thing you press most and the
            thing you cannot undo were a thumb's width apart. The header is
            where iOS puts a destructive verb when a screen has one, and the
            confirmation is the drawer's own sheet — asked after this closes,
            so nothing is destroyed from inside a preview of it. */}
        {canRemove ? (
          <GlassButton testID="file-preview-remove" glyph="bin" color={colour.brickInk} label={labels.remove} onPress={onRemove} />
        ) : null}
      </View>

      <View style={styles.body}>
        {body.kind === 'image' ? (
          <Image
            source={{ uri: body.uri }}
            style={styles.image}
            resizeMode="contain"
            accessibilityLabel={name}
            testID="file-preview-image"
          />
        ) : body.kind === 'pdf' && !unreadable ? (
          <PdfPage uri={body.uri} style={styles.page} onFailed={failed} />
        ) : body.kind === 'text' ? (
          <ScrollView contentContainerStyle={styles.prose} testID="file-preview-text">
            <Text style={[text.body, styles.mono]}>{body.body}</Text>
          </ScrollView>
        ) : (
          <View style={styles.nothing} testID="file-preview-none">
            <Glyph name="attach" size={ICON.rail} color={colour.faint} />
            <Text style={[text.small, styles.centred]}>{labels.noPreview}</Text>
          </View>
        )}
      </View>

      <View style={styles.acts}>
        <Button tone="solid" label={labels.share} onPress={onShare} />
      </View>
    </View>
  );
}

/** The root-stack route (D20: `fullScreenModal` on iOS, a modal on Android). Remove closes first, then the drawer asks. */
export function FilePreviewSheetRoute(): React.ReactElement | null {
  const { props, settle } = useSheetRoute<FilePreviewProps>();

  if (!props) return null;

  return <FilePreviewSheet {...props} onRemove={() => settle(props.onRemove)} onClose={() => settle(props.onClose)} />;
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingBottom: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colour.line,
  },
  title: { flex: 1, gap: 2 },
  body: { flex: 1, backgroundColor: colour.surface2 },
  image: { flex: 1, width: '100%' },
  page: { flex: 1, backgroundColor: colour.surface2 },
  prose: { padding: space.lg },
  mono: { fontFamily: 'Menlo' },
  nothing: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.lg },
  centred: { textAlign: 'center' },
  acts: { gap: space.sm, padding: space.lg, borderTopWidth: 1, borderTopColor: colour.line },
}));
