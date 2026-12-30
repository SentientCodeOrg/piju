import React, { useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Alert, Modal, Pressable, Text, TextInput, View, useWindowDimensions, type AccessibilityActionEvent, type GestureResponderEvent } from 'react-native';
import type { CommentLine } from '@piju/core/view/drawer';
import type { AttachedFile } from '@piju/core/view/notes';
import { AttachmentList } from '@piju/ui/components/app/task/AttachmentList';
import { clockLabel, dayLabel } from '@piju/core/when/format';
import { EMOJI } from '@piju/core/prose/emoji';
import { Avatar } from '@piju/ui/components/app/Avatar';
import { CommentRow } from '@piju/ui/components/app/task/CommentRow';
import { ReactionChips, type ReactionChipItem } from '@piju/ui/components/app/task/ReactionChips';
import { ReactionPicker } from '@piju/ui/components/app/task/ReactionPicker';
import { SharedTokens } from './SharedTokens';
import { Prose } from './Prose';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { personalNoteWords, taskCommentStrings } from './task-attachment-strings';
import { colour, radius, space, text, themed } from './theme';
import { knock } from './haptics';
import { Glyph, ICON } from './icons';
import { taskAttachmentProjection } from './task-attachment-adapter';
import { useReduceMotion } from './reduceMotion';
import { CORNER, ContextMenu, pointOf, type Anchor } from './sheets/ContextMenu';
import { RichEditorView, belowFloor, type RichEditorHandle } from './editor/RichEditorView';

/**
 * `task-drawer.js`'s own trio (`CommentThread.tsx`'s own `QUICK_REACTIONS`,
 * duplicated here rather than exported — that file is Tier A and this is the
 * anchored-menu route, not a prop it takes).
 */
const QUICK_REACTIONS = ['👍', '👀', '🙌'];

/**
 * L7 (2nd fix round): a failed DELETE must not say "That comment was not
 * saved" (`taskCommentStrings.saveFailed`, an edit's own sentence) — no
 * dedicated key exists yet (checked every generated bundle and
 * `lang/en/app.php`); flagged in the phase report as `comment_delete_failed`.
 */
const COMMENT_DELETE_FAILED = 'That comment was not deleted. Try again.';

/** A finger's own touch target, passed to `ReactionPicker`'s `size` prop — see that file's own doc on the ratios it scales. */
const PICKER_FACE_SIZE = 44;
/** `ReactionPicker`'s own `maxWidth` formula (8 columns) at {@link PICKER_FACE_SIZE}, for clamping this popup on screen. */
const PICKER_WIDTH = PICKER_FACE_SIZE * 8 + 2 * 7 + 6 * 2;

type Labels = ReturnType<typeof taskDetailLabels>;
/** The one comment being edited and its draft. */
export type CommentEdit = { commentId: number; text: string };

/**
 * The finished "X reacted with Y" sentence — the phone's own copy of
 * `resources/js/web/app/task/TaskSurface.tsx`'s `reactionTitle()`. Tier A's
 * `ReactionChips` takes a pre-composed title, never raw `who`/`more`, so this
 * is where that composition happens for the phone (the web does it in
 * `TaskSurface.tsx`). `commentReactedBy`/`commentReactedAndMore` are raw
 * `:placeholder` templates, like `taskDetailLabels`'s own `daysLate`.
 */
function reactionTitle(who: string[], more: number, emoji: string, labels: Labels): string | null {
  const names = who.filter((name) => name !== '');
  let listed = names.join(', ');

  if (listed !== '' && more > 0) {
    listed = labels.commentReactedAndMore.replaceAll(':names', listed).replaceAll(':count', String(more));
  }

  if (listed === '') return null;

  return labels.commentReactedBy.replaceAll(':names', listed).replaceAll(':emoji', emoji);
}

/** Local projection only: the composer and durable command stay in DrawerSheet. */
export function TaskComments({ comments, today, locale, clock = '24h', canComment, isOwner, onReact, onOpenFile, onEdit, onDelete, onReport, tenantId, spaceId, people, photos, editing: editingProp, setEditing: setEditingProp }: {
  comments: CommentLine[];
  today: string;
  locale: string;
  /** `24h`/`12h` (plan D9) — the reader's own clock, for each comment's `whenLabel`. */
  clock?: '24h' | '12h';
  /** M4: the rich editor's own identity/scope, exactly the drawer's composer's — undefined only makes an edit's box the plain field (`belowFloor`'s own fallback still applies regardless). */
  tenantId?: number;
  spaceId?: number | null;
  /** The workspace directory, for the edit box's @-mention picker. Defaults to none. */
  people?: Array<{ id: number; name: string }>;
  /** Cached local photo files by person id (`usePersonPhotos`) — never the bare bearer-only URL. */
  photos?: Record<number, string | null>;
  /**
   * ⚠️ GOVERNS PRESSABILITY, NOT VISIBILITY — web parity: a viewer who may
   * not react still SEES who did (`CommentThread.tsx`'s own chip tray draws
   * unconditionally; only the press is gated on `viewer_can_react`). `null`
   * (`space_roles` never sent, old server) and `false` (a definite no) both
   * leave every chip read-only; only `true`, together with a comment whose
   * own `reactions` is non-null, makes a chip pressable and opens the
   * long-press menu — see `reactable` below.
   */
  canComment?: boolean | null;
  /** D4: owner or above may delete somebody ELSE's line too (`TaskCommentService::delete()`). Editing stays author-only, `comment.mine`. */
  isOwner?: boolean | null;
  /** `mine` is the state ON SCREEN when pressed — a press asks for its opposite. */
  onReact?: (commentId: number, emoji: string, mine: boolean) => void;
  /** The drawer's own opener for a task's file; undefined lists a comment's files without opening them. */
  onOpenFile?: (file: AttachedFile) => void;
  /** D4: `comment.update` — the whole new body. Undefined draws no Edit row. */
  onEdit?: (commentId: number, body: string) => Promise<unknown>;
  /** D4: `comment.delete`. Undefined draws no Delete row. */
  onDelete?: (commentId: number) => Promise<unknown>;
  /** Somebody else's line, for the workspace's admins or the product's team. Undefined draws no Report row. */
  onReport?: (comment: CommentLine) => void;
  /**
   * The open edit, held by a host that draws the comments as several lists (`TaskActivity`), so it
   * follows the comment instead of the list and only one is ever open. Both or neither; absent,
   * this component keeps its own.
   */
  editing?: CommentEdit | null;
  setEditing?: Dispatch<SetStateAction<CommentEdit | null>>;
}): React.ReactElement {
  const labels = taskDetailLabels(locale);
  const win = useWindowDimensions();
  const quiet = useReduceMotion();
  const [holding, setHolding] = useState<{ commentId: number; at: Anchor } | null>(null);
  const [picking, setPicking] = useState<{ commentId: number; at: Anchor } | null>(null);
  const own = useState<CommentEdit | null>(null);
  const [editing, setEditing] = setEditingProp === undefined ? own : [editingProp ?? null, setEditingProp];
  const [busy, setBusy] = useState(false);
  // M4: the same web-view-or-plain-field fallback the drawer's own composer
  // uses (`belowFloor`) — only one edit box is ever open at once (`editing`
  // is a single value), so one ref/one floor flag covers whichever comment
  // that is.
  const [floor, setFloor] = useState(belowFloor);
  const editEditor = useRef<RichEditorHandle>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // L6: a delete's own failure has no box to show it in the way an edit's
  // does — tracked by comment id so it lands under the RIGHT row, whichever
  // one it was.
  const [errorFor, setErrorFor] = useState<number | null>(null);

  if (comments.length === 0) return <Text style={text.small}>{labels.noComments}</Text>;

  const holdingRow = holding ? { at: holding.at, comment: comments.find((c) => c.id === holding.commentId) } : null;
  const pickingRow = picking ? { at: picking.at, comment: comments.find((c) => c.id === picking.commentId) } : null;
  const mineOf = (comment: CommentLine, emoji: string) => comment.reactions?.some((r) => r.emoji === emoji && r.mine) ?? false;
  const openMenu = (commentId: number, at: Anchor) => {
    knock();
    setHolding({ commentId, at });
  };
  const runDelete = (commentId: number): void => {
    if (!onDelete) return;
    setBusy(true);
    setErrorFor(null);
    void onDelete(commentId)
      .catch(() => setErrorFor(commentId))
      .finally(() => setBusy(false));
  };
  const confirmDelete = (commentId: number): void => {
    Alert.alert(labels.confirmDeleteComment, undefined, [
      { text: labels.commentEditCancel, style: 'cancel' },
      { text: labels.deleteGo, style: 'destructive', onPress: () => runDelete(commentId) },
    ]);
  };
  const saveEdit = async (): Promise<void> => {
    if (!editing || busy || !onEdit) return;
    setBusy(true);
    setActionError(null);
    // M4: the box's own words first — an `input` a moment ago may not have
    // reached `editing.text` yet, the drawer composer's own `say()` rule.
    const flushed = floor ? null : await editEditor.current?.flush();
    const body = (flushed ?? editing.text).trim();

    if (body === '') { setBusy(false); return; }

    // L7 (2nd fix round): no `comment.update` at all when the body did not
    // actually change — the same "nothing typed, nothing sent" guard every
    // other save-on-close path in this app already keeps.
    const original = comments.find((one) => one.id === editing.commentId)?.body;

    if (body === original) { setBusy(false); setEditing(null); return; }

    void onEdit(editing.commentId, body)
      .then(() => setEditing(null))
      .catch(() => setActionError(taskCommentStrings.saveFailed))
      .finally(() => setBusy(false));
  };

  return (
    <SharedTokens>
      {comments.map((comment) => {
        const chips: ReactionChipItem[] | null = comment.reactions == null
          ? null
          : comment.reactions.map((r) => ({ emoji: r.emoji, count: r.count, mine: r.mine, title: reactionTitle(r.who, r.more, r.emoji, labels) }));
        // Whether there is anything to draw at all — independent of whether
        // this reader may press it (see `canComment`'s own doc above).
        const showChips = chips !== null;
        // Whether a press does anything: a definite "yes" AND a server that
        // has actually sent THIS comment's reactions — `reactions === null`
        // is an old server that never touched this particular row, distinct
        // from `[]` (sent, nobody has reacted yet), which a reader may still
        // react to.
        const reactable = canComment === true && onReact !== undefined && comment.reactions !== null;
        // D4: author-only edit, `TaskCommentService::edit()`'s own rule
        // (`comment.mine`, joined at read time — see `CommentLine.mine`'s own
        // docblock). Delete reaches further: the author, OR owner-and-above
        // (`TaskCommentService::delete()`).
        const editable = comment.mine === true && onEdit !== undefined;
        const deletable = (comment.mine === true || isOwner === true) && onDelete !== undefined;
        const isEditing = editing?.commentId === comment.id;

        const row = (
          <CommentRow
            key={comment.id}
            testID={`task-comment-${comment.id}`}
            author={comment.who ?? labels.somebody}
            avatar={<Avatar initials={comment.initials ?? '··'} avatar={comment.authorId == null ? null : photos?.[comment.authorId] ?? null} size={24} />}
            whenLabel={`${comment.when ? `${dayLabel(comment.when.day, today, locale)} · ${clockLabel(comment.when.time, clock)}` : ''}${comment.edited ? ` · ${labels.edited}` : ''}`}
            status={comment.pending ? <Text style={[text.small, { color: colour.goldInk }]}>{labels.sending}</Text> : undefined}
            personal={comment.personal === true}
            // The web thread's badge: a lock and the word, gold on its tint. A note offers no pin here at all.
            badges={comment.personal === true ? (
              <View style={styles.personalBadge} testID={`task-comment-${comment.id}-personal`}>
                <Glyph name="lock" size={ICON.tiny} color={colour.goldInk} />
                <Text style={styles.personalText}>{personalNoteWords(locale).label}</Text>
              </View>
            ) : undefined}
          >
            {isEditing ? (
              <View style={styles.editBox} testID={`task-comment-${comment.id}-edit-box`}>
                {/* M4: the SAME rich editor the drawer's own composer hosts
                    (`kind="comment"`) — a comment's body is Markdown through
                    the identical webview, never a second, plainer field. The
                    `belowFloor` fallback (no WebView, or its page never
                    answered) still applies, exactly as the composer's does. */}
                {floor ? (
                  <TextInput
                    testID={`task-comment-${comment.id}-edit`}
                    multiline
                    autoFocus
                    editable={!busy}
                    defaultValue={editing.text}
                    onChangeText={(edited) => setEditing({ commentId: comment.id, text: edited })}
                    style={[text.body, styles.editInput]}
                  />
                ) : (
                  <RichEditorView
                    key={comment.id}
                    ref={editEditor}
                    bare
                    kind="comment"
                    tenantId={tenantId ?? 0}
                    spaceId={spaceId ?? null}
                    stored={comment.body}
                    baseline={() => comment.body}
                    draft={editing.text !== comment.body ? editing.text : null}
                    people={people ?? []}
                    onSeeded={(spelled) => setEditing((was) => (was && was.commentId === comment.id ? { ...was, text: spelled } : was))}
                    onInput={(md) => setEditing({ commentId: comment.id, text: md })}
                    onCommit={(md) => setEditing({ commentId: comment.id, text: md })}
                    onFocus={() => {}}
                    onBlur={() => {}}
                    onFloor={() => setFloor(true)}
                    say={setActionError}
                  />
                )}
                <View style={styles.editActs}>
                  <Pressable testID={`task-comment-${comment.id}-edit-cancel`} accessibilityRole="button" disabled={busy} onPress={() => { setEditing(null); setActionError(null); }}>
                    <Text style={[text.body, styles.editCancel]}>{labels.commentEditCancel}</Text>
                  </Pressable>
                  <Pressable testID={`task-comment-${comment.id}-edit-save`} accessibilityRole="button" disabled={busy || editing.text.trim() === ''} onPress={() => void saveEdit()}>
                    <Text style={[text.body, styles.editSave, (busy || editing.text.trim() === '') && styles.editSaveOff]}>{labels.commentEditSave}</Text>
                  </Pressable>
                </View>
                {actionError ? <Text style={[text.small, styles.editError]}>{actionError}</Text> : null}
              </View>
            ) : (
              <Prose source={comment.body} />
            )}
            {/* The files this line carried in — the web's `CommentThread` draws
                `comment.attachments` with the same shared list. */}
            {comment.files?.length ? (
              <AttachmentList
                attachments={taskAttachmentProjection(comment.files).items ?? []}
                labels={{ delete: labels.deleteFile, empty: null }}
                icon={() => <Glyph name="attach" size={ICON.inline} color={colour.faint} />}
                previewUri={() => null}
                downloadHref={() => null}
                renderRow={(fileRow, item) => {
                  const file = comment.files?.find((one) => one.id === item.id);

                  return file && onOpenFile ? (
                    <Pressable accessibilityRole="button" accessibilityLabel={file.name} onPress={() => onOpenFile(file)} testID={`task-comment-${comment.id}-file-${file.id}`}>
                      {fileRow}
                    </Pressable>
                  ) : fileRow;
                }}
                testID={`task-comment-${comment.id}-files`}
              />
            ) : null}
            {/*
             * ⚠️ DRAWN EVEN WITH ZERO CHIPS WHEN `reactable`, ON PURPOSE — this
             * is the one element in the row that stays `accessible` once the
             * long-press wrapper below turns itself off (see that wrapper's
             * own note), so it is where VoiceOver/TalkBack's own route into
             * the menu — a custom `longpress` action, since neither reader
             * performs an actual long press — has to live.
             */}
            {showChips || reactable ? (
              <View
                style={styles.reactions}
                testID={`task-comment-${comment.id}-reactions`}
                accessible={reactable}
                accessibilityActions={reactable ? [{ name: 'longpress', label: labels.commentAddReaction }] : undefined}
                onAccessibilityAction={reactable ? (event: AccessibilityActionEvent) => {
                  if (event.nativeEvent.actionName === 'longpress') openMenu(comment.id, CORNER);
                } : undefined}
              >
                {showChips ? (
                  <ReactionChips
                    reactions={chips ?? []}
                    canReact={reactable}
                    onToggle={(emoji, mine) => onReact?.(comment.id, emoji, mine)}
                    testID={`task-comment-${comment.id}`}
                  />
                ) : null}
              </View>
            ) : null}
            {/* L6: a delete's own failure, since it opens no box to show it in. */}
            {errorFor === comment.id ? (
              <Text testID={`task-comment-${comment.id}-delete-error`} style={[text.small, styles.editError]}>{COMMENT_DELETE_FAILED}</Text>
            ) : null}
          </CommentRow>
        );

        // A hold opens a menu only where SOMETHING on it can act — a reaction,
        // an edit, a delete or a report; one with none of them does nothing.
        const reportable = comment.mine !== true && comment.id > 0 && onReport !== undefined;
        const holdable = reactable || editable || deletable || reportable;
        if (!holdable || isEditing) return row;

        return (
          <Pressable
            key={comment.id}
            // ⚠️ `accessible={false}`, NOT THE DEFAULT. A `Pressable` is
            // accessible by default, which merges every child — the body's
            // links, the chips, the "and 2 more" names — into ONE opaque
            // node VoiceOver/TalkBack reads as a single blob and cannot
            // reach into. Turning that off hands each child back its own
            // stop in the reading order; the menu this wrapper's physical
            // long press opens is reachable instead through the chips row's
            // own `longpress` accessibility action, above.
            accessible={false}
            onLongPress={(event: GestureResponderEvent) => openMenu(comment.id, pointOf(event) ?? CORNER)}
            delayLongPress={600}
          >
            {row}
          </Pressable>
        );
      })}

      {holdingRow?.comment ? (
        <ContextMenu
          at={holdingRow.at}
          closeLabel={labels.close}
          groups={[
            // D4: Edit/Delete, ahead of the reactions — the same "actions
            // first" order the reaction picker itself has no opinion about,
            // since a menu with only one group draws no heading to order.
            ...((holdingRow.comment.mine === true && onEdit && editing === null) || ((holdingRow.comment.mine === true || isOwner === true) && onDelete) ? [{
              key: 'actions',
              items: [
                // One edit at a time: no second Edit while a box is open.
                ...(holdingRow.comment.mine === true && onEdit && editing === null ? [{
                  key: 'edit',
                  label: labels.edit,
                  onPress: () => setEditing({ commentId: holdingRow.comment!.id, text: holdingRow.comment!.body }),
                }] : []),
                ...((holdingRow.comment.mine === true || isOwner === true) && onDelete ? [{
                  key: 'delete',
                  label: labels.deleteGo,
                  danger: true,
                  onPress: () => confirmDelete(holdingRow.comment!.id),
                }] : []),
              ],
            }] : []),
            ...(canComment === true && onReact !== undefined && holdingRow.comment.reactions !== null ? [{
            key: 'react',
            items: [
              ...QUICK_REACTIONS.map((emoji) => ({
                key: `quick-${emoji}`,
                label: emoji,
                on: mineOf(holdingRow.comment!, emoji),
                onPress: () => onReact?.(holdingRow.comment!.id, emoji, mineOf(holdingRow.comment!, emoji)),
              })),
              {
                key: 'add',
                label: labels.commentAddReaction,
                // ⚠️ DEFERRED A FRAME, LIKE THE DRAWER'S OWN ⋯ Add ROWS
                // (`DrawerSheet.tsx`'s own `adds`, `ContextMenu.tsx`'s own
                // note on why). This runs the instant `ContextMenu` calls
                // `onClose()`, before iOS has finished fading that `Modal`
                // away — opening a SECOND `Modal` (the picker) while that is
                // still happening can be dropped.
                onPress: () => {
                  const opened = { commentId: holdingRow.comment!.id, at: holdingRow.at };

                  // RN 0.88 removed `InteractionManager`; this is its named replacement.
                  requestIdleCallback(() => setPicking(opened));
                },
              },
            ],
            }] : []),
            ...(holdingRow.comment.mine !== true && holdingRow.comment.id > 0 && onReport ? [{
              key: 'report',
              items: [{ key: 'report', label: labels.report, danger: true, onPress: () => onReport(holdingRow.comment!) }],
            }] : []),
          ]}
          onClose={() => setHolding(null)}
        />
      ) : null}

      {pickingRow?.comment ? (
        <Modal transparent animationType={quiet ? 'none' : 'fade'} onRequestClose={() => setPicking(null)}>
          <Pressable style={styles.scrim} accessibilityRole="button" accessibilityLabel={labels.close} testID="reaction-picker-scrim" onPress={() => setPicking(null)} />
          <View style={[
            styles.pickerPop,
            {
              // ⚠️ `PICKER_WIDTH` MATCHES `ReactionPicker`'s OWN `maxWidth`
              // FORMULA AT `PICKER_FACE_SIZE` — see that file's own doc on
              // why its grid is wider than the web's 232px default once
              // `size` is anything else.
              left: Math.min(Math.max(pickingRow.at.x - PICKER_WIDTH / 2, space.md), Math.max(space.md, win.width - PICKER_WIDTH - space.md)),
              top: Math.min(pickingRow.at.y + space.md, win.height - 260),
            },
          ]}>
            <ReactionPicker
              emoji={[...EMOJI]}
              // ⚠️ A FINGER, NOT A POINTER — the web's own 26px default is
              // under both platforms' ~44pt touch-target minimum.
              size={PICKER_FACE_SIZE}
              onPick={(emoji) => {
                onReact?.(pickingRow.comment!.id, emoji, mineOf(pickingRow.comment!, emoji));
                setPicking(null);
              }}
              testID={`task-comment-${pickingRow.comment.id}-reaction-picker`}
            />
          </View>
        </Modal>
      ) : null}
    </SharedTokens>
  );
}

const styles = themed(() => ({
  reactions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: space.xs },
  scrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  pickerPop: { position: 'absolute' },
  editBox: { gap: space.xs },
  editInput: { minHeight: 40, padding: space.sm, borderRadius: radius.md, borderWidth: 1, borderColor: colour.line, color: colour.ink },
  editActs: { flexDirection: 'row', justifyContent: 'flex-end', gap: space.md },
  editCancel: { color: colour.faint },
  editSave: { color: colour.accentDeep, fontWeight: '700' },
  editSaveOff: { opacity: 0.4 },
  editError: { color: colour.brick },
  personalBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 1.6, paddingHorizontal: 6.4, borderRadius: radius.pill, backgroundColor: colour.goldTint },
  personalText: { ...text.chip, color: colour.goldInk, fontWeight: '700' },
}));
