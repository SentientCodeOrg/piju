import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { AttachmentList } from '@piju/ui/components/app/task/AttachmentList';
import { DetailSectionHeading } from '@piju/ui/components/app/task/DetailSectionHeading';
import type { AttachedFile } from '@piju/core/view/notes';
import { Glyph, ICON } from './icons';
import { colour, space, text, themed } from './theme';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { taskAttachmentProjection } from './task-attachment-adapter';
import { SharedTokens } from './SharedTokens';
import { DragMenuRow } from '../../modules/drag-menu';
import { HoldMenu } from './MoreMenu';
import type { MenuGroup } from './sheets/ContextMenu';

export type AttachmentNotice = { kind: 'pending' | 'success' | 'error'; message: string };

export function TaskAttachments({ files, heading, notice, locale, onOpen, onHold, menu, fold }: {
  locale: string;
  files: AttachedFile[] | null;
  heading: string;
  notice: AttachmentNotice | null;
  /** Undefined draws no Open at all — the shared row asks for the callback. */
  onOpen?: (file: AttachedFile) => void;
  /**
   * Hold a row for the menu of everything that can be done to the file.
   *
   * ⚠️ IT IS ANSWERED WITH WHERE THE FINGER WAS, because the menu is drawn
   * there rather than at the foot of the screen. Window coordinates, which is
   * what `pageX`/`pageY` already are — a row's own layout box would have to be
   * measured and would still be the wrong thing to point at when the list has
   * been scrolled.
   *
   */
  onHold?: (file: AttachedFile, at: { x: number; y: number }) => void;
  /**
   * The hold menu's rows for one file. On iOS, where the native module is in
   * the build, the row is wrapped in `HoldMenu` — UIKit's own context menu,
   * Liquid Glass, the row lifted as its preview — and `onHold` is not used;
   * elsewhere `onHold` draws the app's own `ContextMenu` as before.
   */
  menu?: (file: AttachedFile) => MenuGroup[];
  /**
   * Shut behind its heading until pressed — the drawer's, as the web's own
   * attachments fold is on a narrow screen (`TaskDetailView`'s `openFolds`).
   *
   * ⚠️ THE NOTICE STAYS OUTSIDE THE FOLD. The web never opens the fold for an
   * upload; this doesn't either, so "Uploading…", "Opening…" and their
   * failures are drawn under the heading whether the list is shown or not.
   */
  fold?: boolean;
}): React.ReactElement {
  const labels = taskDetailLabels(locale);
  const projected = taskAttachmentProjection(files);
  const [open, setOpen] = React.useState(false);
  return <SharedTokens><View style={styles.root} testID="task-attachments">
    <DetailSectionHeading
      label={heading}
      count={files && files.length > 0 ? String(files.length) : ''}
      {...(fold ? {
        open,
        onToggle: () => setOpen((was) => !was),
        icon: (glyph: string) => <Glyph name={glyph.endsWith('down') ? 'expand' : 'forward'} size={ICON.tick} color={colour.faint} />,
        testID: 'task-attachments-fold',
      } : {})}
    />
    {fold && !open ? null : projected.state === 'loading' ? <Text style={text.small} testID="task-attachments-loading">{labels.loading}</Text> : <AttachmentList
      attachments={projected.items}
      // ⚠️ NO `open` LABEL, WHICH IS HOW THE ROW BECOMES THE CONTROL. The shared
      // row draws its text action only when one is named; here the whole row is
      // pressable, so a second affordance beside the size would say the same
      // thing again, in a box 14 points tall that a thumb cannot reliably hit.
      //
      // ⚠️ AND NO `empty` LINE. A bare task drew "No attachments yet" over an
      // Attach control right below it — the same fact said twice. The heading's
      // own count already answers "how many" (nothing, when it draws no badge).
      labels={{ delete: labels.deleteFile, empty: null }}
      icon={() => <Glyph name="attach" size={ICON.inline} color={colour.faint} />}
      // ⚠️ THE ROW IS ANSWERED WITH THE FILE IT CAME FROM, NOT WITH ITS ID.
      // The shared list carries the presentation shape; the container's own
      // `AttachedFile` is what carries the MIME type the OS is handed and the
      // name the cached copy keeps. One task's files, so the id is unambiguous
      // here — unlike the Home lists, which span workspaces and match on a key.
      onOpen={onOpen === undefined ? undefined : (item) => {
        const found = files?.find((one) => one.id === item.id);

        if (found) {
          onOpen(found);
        }
      }}
      previewUri={() => null}
      downloadHref={() => null}
      renderRow={(row, item) => {
        const file = files?.find((one) => one.id === item.id);

        if (!file) {
          return row;
        }

        const native = menu !== undefined && DragMenuRow !== null;
        const pressable = onOpen === undefined && onHold === undefined ? row : <Pressable
          accessibilityRole="button"
          accessibilityLabel={file.name}
          onPress={onOpen === undefined ? undefined : () => onOpen(file)}
          onLongPress={onHold === undefined || native ? undefined : (event) => onHold(file, { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY })}
          testID={`task-attachments-row-${file.id}`}
        >{row}</Pressable>;

        // ⚠️ ONE WAY IN PER ACT, AND THE HOLD IS IT. A swipe that uncovered
        // Delete was built and tried on a real phone, and it earned nothing the
        // menu does not already do — a second gesture for the same act, with
        // its own state to get wrong. Removing a file is rare and deliberate;
        // it does not need a shortcut, and the rows stay quiet without one.
        return native ? <HoldMenu groups={menu(file)}>{pressable}</HoldMenu> : pressable;
      }}
      testID="task-attachments-list"
    />}
    {notice ? <Text
      style={[text.small, notice.kind === 'error' ? styles.error : notice.kind === 'pending' ? styles.pending : null]}
      testID={`task-attachments-${notice.kind}`}
    >{notice.message}</Text> : null}
  </View></SharedTokens>;
}

const styles = themed(() => ({
  root: { gap: space.sm, paddingBottom: space.lg },
  pending: { color: colour.goldInk },
  error: { color: colour.brick },
}));
