/**
 * The task drawer's comment thread — one of page 10's five new section
 * families (see this batch's own report for the full list). One comment:
 * its author, its body, who it mentioned, its reaction buckets, its own
 * attachments, whether it is pinned, and the four `viewer_can_*` gates on
 * edit/delete/pin/react.
 *
 * ⚠️ TIER A. `@piju/ui` and this directory's own siblings only
 * (`AttachmentList`, reused for `comment.attachments` rather than a second
 * build). No DOM, no transport, no `__()` — every string not documented
 * below as a gap already arrived finished.
 *
 * ⚠️ A COMMENT'S HTML NEVER REACHES THIS FILE AS A STRING, BECAUSE TIER A HAS NO
 * ROUTE TO `dangerouslySetInnerHTML`. `packages/ui/primitives.tsx`'s `View`
 * has a closed prop allowlist with no such route, `TierAStaysPortableTest`
 * refuses a raw DOM tag outright, and the one place this product ever calls
 * `dangerouslySetInnerHTML` is `resources/js/web/app/RenderedProse.tsx` — Tier
 * B, over `toHtml()`'s own output and nothing else. So this
 * file takes `body: React.ReactNode` per comment, the same escape hatch
 * `FocusView.tsx` already uses for its description (the CONTAINER wraps
 * `<RenderedProse html={toHtml(comment.body, ctx)} .../>` and hands the result down)
 * and `NotePane.tsx`'s own `readBody(html)` render-prop documents at length.
 * This is this batch's answer to the brief's own question about where
 * a comment's HTML gets drawn — see the report.
 *
 * ⚠️ REVISION 2 OF THE FROZEN VOCABULARY SETTLES `author` AND THE TIMESTAMP,
 * AGAINST REVISION 1 HAVING NEITHER. `<SCRATCH>/p10-vocabulary.ts` now ships
 * `Comment.author: PersonRef | null` — flattened, the way `pinner` already
 * was, closing the same raw-`User`-row gap flagged for `task.assignee` — and
 * a pair of timestamp fields: `created_at` (raw ISO, carried, never drawn)
 * and `when_label` (FINISHED, mirrors `TimelineRow.text`'s own discipline of
 * arriving pre-said). This file draws `when_label`, never `created_at`.
 *
 * ⚠️ `author` IS NULLABLE, AND THAT IS SOMETHING TO ACTUALLY DRAW, NOT A
 * CASE TO SHRUG PAST. A comment whose author account no longer resolves
 * (the vocabulary's own reason for the `| null`) still has a row: this file
 * falls back to `labels.unknownAuthor` and a bare `'?'` initials disc via
 * `Avatar`, the same shape `Avatar.tsx` already draws for "nothing to show a
 * photo or a name for." `labels.unknownAuthor` reads `app.js.comment_unknown_author`,
 * added by the lang pass — see this file's own `unknownAuthor` doc below.
 *
 * ⚠️ FIX BATCH V3 — REACTIONS ARE NOW A FINISHED SENTENCE, MENTIONS STILL ARE
 * NOT. "Alice, Bob and 2 more reacted with 👍" is a `trans_choice()` question
 * this file has no route to (no `__()`, no `trans_choice`, Tier A's own
 * rule) — so `CommentReaction.title` arrives PRE-COMPOSED, the same way
 * `when_label` does: `TaskSurface.tsx` builds it with `t()` from `comment_
 * reacted_by`/`comment_reacted_and_more` (the `js` group, `app.js.*`),
 * mirroring `task-drawer.js:3499-3516`'s own `paintReactions()` line for
 * line. `null` means nobody's name resolved (the vanilla's own `listed !==
 * ''` guard); this file falls back to a bare `emoji count` accessible name
 * for that case, since a button needs SOME name. The mentions line is still
 * a bare joined list under a flat, container-supplied `labels.mentioned`
 * caption — no "and", nothing this file would have to get right in three
 * languages. Recorded here rather than treated as exact.
 *
 * ⚠️ FIX BATCH V3 — THE ADD-REACTION GRID, THE THREE ONE-PRESS FACES BESIDE
 * IT, AND WHERE BOTH GET THEIR VOCABULARY. `task-drawer.js`'s own comment
 * row draws THREE quick reactions (`QUICK_REACTIONS = ['👍', '👀', '🙌']`,
 * `:3275`, its own small, independently hard-coded vocabulary — NOT drawn
 * from the 48-face grid) beside a fourth control that opens the full grid
 * (`reactionChoices()`, `:3289` — window.TasksRichEditor.EMOJI, the SAME 48
 * characters the comment box's own emoji button offers). `onAddReaction`
 * USED TO POST A FIXED 👍 with no picker to open — this file now opens one,
 * drawn with the new `ReactionPicker` leaf (this directory), fed by
 * `CommentItem.reactionPalette`. That field is NOT this file's own
 * catalogue: Tier A cannot read `window.TasksRichEditor.EMOJI` (no DOM), so
 * `TaskSurface.tsx` reads it through the `richEditor()` seam and threads it
 * onto every `CommentItem` — see that file's own note on why it rides the
 * per-comment object rather than a new top-level `CommentThreadProps` field
 * (`TaskDetailView.tsx` forwards `comments` wholesale but names every other
 * prop by hand, and batch V2b owns that file right now).
 *
 * ⚠️ PICKING A FACE CALLS `onToggleReaction`, NEVER A NEW CALLBACK.
 * `/comments/{id}/react` is ONE endpoint that toggles on the unique key
 * `(comment_id, user_id, emoji)` — `TaskCommentService::react()` — so
 * posting the same character from the quick row, the chip tray or the full
 * grid all mean the same request, and the picker is not a special case
 * needing a shape of its own. `mine` is looked up from the comment's own
 * `reactions` before the call, matching the chip tray's own convention;
 * `onAddReaction(commentId)` still fires when the grid OPENS (never on a
 * pick) — the container's own hook, now used to make sure `web/rich/editor.ts`
 * has been asked for rather than to post anything.
 *
 * ⚠️ NOT ATTEMPTED: THE ⋯ "MORE" MENU. The vanilla's hover row is
 * `[👍][👀][🙌][Add reaction][⋯ More]`, and that last control opens a
 * SEPARATE popover for pin/copy-link/edit/delete
 * (`task-drawer.js:3663-3714`). This file still draws Edit/Delete/Pin as
 * three always-visible buttons rather than folding them behind one ⋯ — a
 * pre-existing divergence this batch's own brief named as something to
 * check, not something scoped to fix: doing it for real needs a
 * `onCopyLink` callback (a `window.location`/clipboard read, Tier B's job)
 * that nothing else in this batch specifies, and it would repoint the
 * `comments-N-edit`/`-delete`/`-pin` testIDs other suites may already read.
 * Reported rather than designed.
 *
 * ⚠️ `pinned_by_name` IS A NAME, DRAWN BESIDE THE BADGE, NOT INSIDE A
 * SENTENCE. Same reasoning: "Pinned — Priya Patel" (an em dash, not the word
 * "by") is what this file can build without composing "Pinned by {name}" in
 * English word order.
 *
 * ⚠️ NO COMPOSER HERE. Writing a new comment needs a rich-text editor, which
 * `NotePane.tsx`'s own docblock already establishes is a DOM hole Tier A
 * cannot dig — "the editor is a hole, not JSX." The brief only asks this file
 * to draw the thread, not to compose into it; the container mounts its own
 * editor beside this component.
 *
 * ⚠️ FIX BATCH V5c — EDITING HAPPENS WHERE THE COMMENT IS, THE SAME "ONE AT A
 * TIME" PROPERTY AS THE REACTION PICKER ABOVE. The vanilla parks ONE rich
 * editor outside the list and moves it into the row being edited
 * (`task-detail.blade.php:1576-1615`, `task-drawer.js`'s own
 * `startEditComment()`) because web/rich/editor.ts wires every `[data-rich]` on
 * the page once at load. This file draws it in place instead: the row whose
 * id is `editingId` renders `editor` instead of `comment.body` — its meta,
 * author and actions stay exactly as they are for every other row, and an
 * `editingId` naming a comment not in `comments` changes nothing and throws
 * nothing. The container supplies `editor` as a mounted rich-box node, the
 * same DOM-hole escape hatch this file's own docblock documents for
 * comment bodies.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { CommentRow } from '@piju/ui/components/app/task/CommentRow';
import { Avatar } from '@piju/ui/components/app/Avatar';
import { AttachmentList, type AttachmentItem, type AttachmentListLabels } from '@piju/ui/components/app/task/AttachmentList';
import { ReactionPicker } from './ReactionPicker';
import { ReactionChips } from './ReactionChips';

/**
 * `task-drawer.js:3275`'s own trio — hard-coded there too, and a SEPARATE,
 * much smaller vocabulary than the 48-face grid (`👀` is not one of the
 * 48). Every character here still has to pass `ReactionEmoji::isOne()` like
 * any other reaction, which three plain pictographs trivially do — see this
 * file's own top docblock for why this is not the list `ReactionEmojiTest`
 * guards.
 */
const QUICK_REACTIONS = ['👍', '👀', '🙌'];

/**
 * A person, curated — the frozen vocabulary's own `PersonRef`. Defined here
 * (this directory's first user of it) and reused wherever else this page
 * needs a curated person: `TaskDetailView.tsx` imports the type from here
 * rather than redeclaring it a third time.
 */
export interface PersonRef {
  id: number;
  name: string;
  initials: string;
  avatar: string | null;
}

export interface CommentMention {
  username: string;
  name: string;
}

export interface CommentReaction {
  emoji: string;
  count: number;
  mine: boolean;
  /**
   * ⚠️ FINISHED, NEVER RAW NAMES. `TaskSurface.tsx` composes this from the
   * wire's `who`/`more` with `t('comment_reacted_by', …)` /
   * `t('comment_reacted_and_more', …)` — the exact sentence
   * `task-drawer.js:3499-3516` builds for the identical chip. `null` when no
   * reactor's name resolved (the vanilla's own `listed !== ''` guard) — this
   * file falls back to a bare `emoji count` accessible name for that case.
   */
  title: string | null;
}

export interface CommentItem {
  id: number;
  /** ⚠️ THE COMMENT'S HTML, drawn by the container — see this file's own docblock. */
  body: React.ReactNode;
  /** `null` when the author no longer resolves — see this file's own docblock. */
  author: PersonRef | null;
  /** Carried, never drawn — `when_label` is what this file draws for the moment. */
  created_at: string;
  /** FINISHED. Never `null` — always drawn. */
  when_label: string;
  mentions: CommentMention[];
  reactions: CommentReaction[];
  /**
   * ⚠️ FIX BATCH V3 — THE SAME 48 CHARACTERS ON EVERY COMMENT, BY REFERENCE.
   * Not this comment's own vocabulary: `TaskSurface.tsx` reads
   * `window.TasksRichEditor.EMOJI` once and stamps the identical array onto
   * every `CommentItem` it builds, because `CommentThreadProps` has no
   * top-level door for it — `TaskDetailView.tsx` (unowned by this batch)
   * forwards `comments` wholesale but names its other props by hand, so a
   * new prop there needs that file's own edit. `[]` until the vanilla
   * module has loaded — see `ReactionPicker.tsx`'s own note on what that
   * draws.
   *
   * ⚠️ OPTIONAL ON PURPOSE. `TaskDetailView.test.tsx` (batch V2b's own
   * suite, not this batch's file to edit) builds `CommentItem` fixtures
   * that predate this field; a required one would fail that file's build
   * for a reason that has nothing to do with what it is testing. Read as
   * `?? []` at the one call site that draws it.
   */
  reactionPalette?: string[];
  attachments: AttachmentItem[];
  /**
   * A personal note — only its writer reads it. Draws a lock badge on a tinted
   * row and never offers a pin, whatever `viewer_can_pin` says. Optional: a
   * host that predates the feature sends none, which reads as an ordinary one.
   */
  personal?: boolean;
  pinned: boolean;
  pinned_by_name: string | null;
  viewer_can_edit: boolean;
  viewer_can_delete: boolean;
  viewer_can_pin: boolean;
  viewer_can_react: boolean;
  /** Somebody else wrote it, so the reader may report it. Absent draws no Report. */
  viewer_can_report?: boolean;
}

export interface CommentThreadLabels {
  /** `app.comment_edit`. */
  edit: string;
  /** `app.comment_delete`. */
  delete: string;
  /** `app.comment_pin`. */
  pin: string;
  /** `app.comment_unpin`. */
  unpin: string;
  /** `app.comment_pinned` — the badge word alone, never composed with a name. */
  pinned: string;
  /** `app.personal_note` — the lock badge's word. Optional like {@link CommentItem.personal}. */
  personal?: string;
  /** `app.comment_mentioned` — the caption over a comment's mention list. */
  mentioned: string;
  /** `app.comment_react` — the "add a reaction" trigger's accessible name. */
  react: string;
  attachments: AttachmentListLabels;
  /** Drawn when `comments` is empty. */
  empty: string;
  /** `app.js.report` — drawn only with `onReport`. */
  report?: string;
  /** `app.comment_unknown_author` — drawn in place of a name when `author` is `null`. */
  unknownAuthor: string;
}

export interface CommentThreadProps {
  comments: CommentItem[];
  labels: CommentThreadLabels;
  icon: (glyph: string) => React.ReactNode;
  onEdit: (id: number) => void;
  onDelete: (id: number) => void;
  onReport?: (id: number) => void;
  /**
   * ⚠️ `pinned` IS THE STATE WANTED, NOT THE STATE ON SCREEN — unlike
   * `StepList.onStep`, whose `done` convention this used to copy. That
   * convention fits a callback that picks between two ENDPOINTS (complete vs
   * reopen); `/comments/{id}/pin` is ONE endpoint that reads `pinned` as the
   * state to set (`CommentController::pin()`: `(bool)
   * $request->validated('pinned')`), so handing back the on-screen state
   * asked the server to leave every press a no-op — pressing "Pin" sent
   * `pinned: false` right back. This file negates before calling, so the
   * container can forward the argument to the wire unchanged.
   */
  onTogglePin: (id: number, pinned: boolean) => void;
  /** `mine` is the bucket's state ON SCREEN when pressed. */
  onToggleReaction: (commentId: number, emoji: string, mine: boolean) => void;
  /**
   * ⚠️ FIX BATCH V3 — FIRES WHEN THE GRID OPENS, NEVER WHEN A FACE IS
   * PICKED. Opening the grid is this file's own local state now (its
   * `reactionPalette` prop is already on hand); picking a face calls
   * `onToggleReaction` instead, the one call that reaches the wire. The
   * container's own use for this hook is kicking `loadRichEditor()` in case
   * the composer's own mount has not resolved it yet — see `TaskSurface.tsx`.
   */
  onAddReaction: (commentId: number) => void;
  onOpenAttachment: (commentId: number, attachment: AttachmentItem) => void;
  onDeleteAttachment: (commentId: number, attachment: AttachmentItem) => void;
  /** The comment whose row is showing the editor instead of its body, or `null`. */
  editingId?: number | null;
  /**
   * The editor itself — a DOM hole Tier A cannot dig (this file's own
   * docblock). Rendered IN PLACE OF the body of the row whose id is
   * `editingId`; the row's meta, author and actions stay.
   */
  editor?: React.ReactNode;
  /**
   * ⚠️ THE POINTER IS COARSE — `@media (hover: none)` (`app.css:5231-5245`),
   * and the vanilla's own note on why it is there: *"this is not a nicety.
   * Android Chrome synthesises no hover state at all, so on a phone the three
   * reactions, Add reaction and the whole ⋯ menu … were invisible and
   * unpressable; iOS Safari fakes hover on first tap, which only degraded it
   * to tap-twice."* Every control this file hides behind a hover is drawn
   * outright when this is `true`.
   *
   * ⚠️ IT IS THE INPUT DEVICE, NOT THE SCREEN — a media query Tier A cannot
   * read (`matchMedia` is `window`), so the container answers it, the same way
   * it already answers `narrow`. `undefined` reads as false, which is what
   * every caller written before this prop meant.
   */
  pointerIsCoarse?: boolean;
  testID?: string;
}

export function CommentThread(props: CommentThreadProps): React.ReactElement {
  const tokens = useTokens();

  /**
   * ⚠️ FIX BATCH V3 — ONE GRID, WHICHEVER COMMENT ASKED FOR IT. Mirrors
   * `task-drawer.js`'s own `commentPop` (`:3459-3465`): a single popover
   * moved to whichever row opens it rather than one per comment, so opening
   * a second one implicitly closes the first. Purely local UI state — no
   * `window`/`document` involved — which is why this can live in Tier A
   * where the vanilla's own DOM-node juggling could not.
   */
  const [openPickerFor, setOpenPickerFor] = useState<number | null>(null);
  /**
   * ⚠️ WHICH ROW THE POINTER IS OVER, AND WHICH ROW HOLDS THE KEYBOARD — the
   * two halves of `.tasks-comment-head:hover` and
   * `.tasks-comment-actions:focus-within`. One id each rather than a flag per
   * comment: only one row can be either at a time, which is what the CSS
   * selectors say too.
   *
   * `focusedId` is fed by the controls themselves, because a `View` cannot
   * report focus and a `Pressable` around them would eat the press — see
   * `packages/ui/primitives.tsx`'s own `onFocus` note. A blur clears it only
   * if it is still this row's, so tabbing from one control to the next inside
   * the same row never flickers the group away between the two events.
   */
  const [hoveredId, setHoveredId] = useState<number | null>(null);
  const [focusedId, setFocusedId] = useState<number | null>(null);

  const styles = StyleSheet.create({
    root: {
      gap: 16,
    },
    empty: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      lineHeight: 20.16,
      color: tokens.muted,
    },
    pinnedBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingVertical: 1.6,
      paddingHorizontal: 6.4,
      borderRadius: 999,
      backgroundColor: tokens['accent-tint'],
    },
    pinnedText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 16.32,
      fontWeight: 700,
      color: tokens['accent-deep'],
    },
    personalBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingVertical: 1.6,
      paddingHorizontal: 6.4,
      borderRadius: 999,
      backgroundColor: tokens['gold-tint'],
    },
    personalText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 16.32,
      fontWeight: 700,
      color: tokens['gold-ink'],
    },
    pinnedBy: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 17.25,
      color: tokens.faint,
    },
    mentions: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 17.25,
      color: tokens.muted,
    },
    reactionsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6,
      marginTop: 2,
    },
    // The quick reactions and the "add reaction" pill, as one group, so the
    // chips beside them keep their own visibility — `.tasks-comment-actions`
    // (`app.css:5208-5215`), its own `gap: .1rem`, and its own
    // `transition: opacity .12s ease`. The shorthand `transition` is refused by
    // `packages/ui/style.ts`; the three longhands are not, and are what
    // `SubtaskRow`'s grip already fades on.
    tools: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 1.6,
      transitionProperty: 'opacity',
      transitionDuration: '0.12s',
      transitionTimingFunction: 'ease',
    },
    // ⚠️ `opacity: 0`, NOT UNMOUNTED, and that is the vanilla's own choice:
    // the row keeps its height, so a comment does not jump as the pointer
    // crosses it, and a control the reader is tabbing towards is still in the
    // tab order when it lights up.
    toolsHidden: {
      opacity: 0,
    },
    addReaction: {
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    addReactionOn: {
      backgroundColor: tokens['surface-2'],
    },
    addReactionGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.5,
      lineHeight: 15.75,
      color: tokens.faint,
    },
    /** ⚠️ FIX BATCH V3. The three quick reactions share the add-reaction pill's own shape — see this file's own top docblock. */
    quickReaction: {
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    quickReactionOn: {
      borderColor: tokens['accent-deep'],
      backgroundColor: tokens['accent-tint'],
    },
    quickReactionGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens.ink,
    },
    picker: {
      marginTop: 4,
    },
    actions: {
      flexDirection: 'row',
      gap: 4,
      marginTop: 4,
    },
    action: {
      paddingVertical: 2.4,
      paddingHorizontal: 6.4,
      borderRadius: 6,
    },
    actionOn: {
      backgroundColor: tokens['surface-2'],
    },
    actionText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 17.25,
      color: tokens.muted,
    },
    attachments: {
      marginTop: 4,
    },
  });

  if (props.comments.length === 0) {
    return (
      <Text style={styles.empty} testID={props.testID !== undefined ? `${props.testID}-empty` : undefined}>
        {props.labels.empty}
      </Text>
    );
  }

  return (
    <View style={styles.root} testID={props.testID}>
      {props.comments.map((comment) => {
        const rowTestID = props.testID !== undefined ? `${props.testID}-${comment.id}` : undefined;
        const authorName = comment.author?.name ?? props.labels.unknownAuthor;

        /**
         * ⚠️ WHAT BRINGS THE CONTROLS BACK, and it is four things, not one —
         * `.tasks-comment-head:hover`, `.tasks-comment-actions:focus-within`,
         * `:has(.tasks-comment-pop:not([hidden]))` and the `(hover: none)`
         * block, all four in `app.css:5200-5232`. Hover alone would leave
         * them unreachable from a keyboard, fade them out from under a reader
         * who has moved the pointer into the emoji picker they just opened,
         * and — the one the vanilla calls "not a nicety" — make every one of
         * them invisible and unpressable on Android, which synthesises no
         * hover state at all.
         */
        const revealed =
          props.pointerIsCoarse === true ||
          hoveredId === comment.id ||
          focusedId === comment.id ||
          openPickerFor === comment.id;

        return (
          <CommentRow
            key={comment.id}
            testID={rowTestID}
            author={authorName}
            whenLabel={comment.when_label}
            avatar={<Avatar initials={comment.author?.initials ?? '?'} avatar={comment.author?.avatar ?? null} size={28} />}
            personal={comment.personal}
            onPointerEnter={() => setHoveredId(comment.id)}
            onPointerLeave={() => setHoveredId((was) => (was === comment.id ? null : was))}
            badges={<>
                {comment.personal === true && (
                  <View style={styles.personalBadge} testID={rowTestID !== undefined ? `${rowTestID}-personal` : undefined}>
                    <Text style={styles.personalText}>{props.icon('fas fa-lock')} {props.labels.personal}</Text>
                  </View>
                )}
                {comment.pinned && (
                  <View style={styles.pinnedBadge} testID={rowTestID !== undefined ? `${rowTestID}-pinned` : undefined}>
                    <Text style={styles.pinnedText}>{props.labels.pinned}</Text>
                  </View>
                )}
                {comment.pinned && comment.pinned_by_name !== null && (
                  <Text style={styles.pinnedBy}>— {comment.pinned_by_name}</Text>
                )}
            </>}
          >
              <View>{comment.id === props.editingId ? props.editor : comment.body}</View>

              {comment.mentions.length > 0 && (
                <Text style={styles.mentions} testID={rowTestID !== undefined ? `${rowTestID}-mentions` : undefined}>
                  {props.labels.mentioned} {comment.mentions.map((m) => m.name).join(', ')}
                </Text>
              )}

              {comment.attachments.length > 0 && (
                <View style={styles.attachments}>
                  <AttachmentList
                    attachments={comment.attachments}
                    labels={props.labels.attachments}
                    icon={props.icon}
                    onOpen={(attachment) => props.onOpenAttachment(comment.id, attachment)}
                    onDelete={(attachment) => props.onDeleteAttachment(comment.id, attachment)}
                    testID={rowTestID !== undefined ? `${rowTestID}-attachments` : undefined}
                  />
                </View>
              )}

              <View style={styles.reactionsRow} testID={rowTestID !== undefined ? `${rowTestID}-reactions` : undefined}>
                {/* ⚠️ THE CONTROLS COME AND GO; THE CHIPS BELOW DO NOT —
                    `.tasks-comment-actions` (`app.css:5200-5219`) is
                    `opacity: 0` until the row is hovered, and its own reason
                    is the whole point: *"a comment that always showed five
                    buttons would read as a form rather than as something
                    somebody said."* This port drew them permanently. The chip
                    tray is a different rule (`.tasks-comment-reactions`,
                    `:5311`) with no opacity at all — a reaction somebody has
                    already left is part of what the comment says. */}
                <View style={revealed ? styles.tools : [styles.tools, styles.toolsHidden]}>
                {/*
                 * ⚠️ FIX BATCH V3 — THE THREE QUICK REACTIONS, ALWAYS DRAWN
                 * (gated on `viewer_can_react` alone, never on whether
                 * anyone has already used one) — `task-drawer.js`'s own
                 * `commentControls()` (`:3392-3405`) draws these beside "Add
                 * reaction", independently of the chip tray below.
                 */}
                {comment.viewer_can_react &&
                  QUICK_REACTIONS.map((emoji) => {
                    const mine = comment.reactions.some((row) => row.emoji === emoji && row.mine);

                    return (
                      <Pressable
                        key={`quick-${emoji}`}
                        role="button"
                        accessibilityState={{ selected: mine }}
                        accessibilityLabel={emoji}
                        onPress={() => props.onToggleReaction(comment.id, emoji, mine)}
                        onFocus={() => setFocusedId(comment.id)}
                        onBlur={() => setFocusedId((was) => (was === comment.id ? null : was))}
                        style={({ hovered, focused }) =>
                          hovered || focused || mine
                            ? [styles.quickReaction, styles.quickReactionOn]
                            : styles.quickReaction
                        }
                        testID={rowTestID !== undefined ? `${rowTestID}-quick-${emoji}` : undefined}
                      >
                        <Text style={styles.quickReactionGlyph}>{emoji}</Text>
                      </Pressable>
                    );
                  })}

                {comment.viewer_can_react && (
                  <Pressable
                    role="button"
                    accessibilityLabel={props.labels.react}
                    title={props.labels.react}
                    accessibilityState={{ expanded: openPickerFor === comment.id }}
                    onPress={() => {
                      const opening = openPickerFor !== comment.id;

                      setOpenPickerFor(opening ? comment.id : null);

                      if (opening) {
                        props.onAddReaction(comment.id);
                      }
                    }}
                    style={({ hovered, focused }) =>
                      hovered || focused || openPickerFor === comment.id
                        ? [styles.addReaction, styles.addReactionOn]
                        : styles.addReaction
                    }
                    onFocus={() => setFocusedId(comment.id)}
                    onBlur={() => setFocusedId((was) => (was === comment.id ? null : was))}
                    testID={rowTestID !== undefined ? `${rowTestID}-add-reaction` : undefined}
                  >
                    <Text style={styles.addReactionGlyph}>{props.icon('fas fa-face-smile')}</Text>
                  </Pressable>
                )}
                </View>

                {/*
                 * ⚠️ THE CHIP TRAY — ONE PILL PER EMOJI ALREADY REACTED
                 * WITH, drawn after the controls above, matching the
                 * relative order `task-drawer.js` drew them in (its own
                 * controls sit in the comment's HEADER; its own tray sits
                 * under the body and attachments — see this file's own top
                 * docblock on why both live in one row here instead).
                 *
                 * ⚠️ THE LEAF ITSELF IS `ReactionChips.tsx` — split out so
                 * the mobile task drawer can draw the identical pill without
                 * this file's own quick row, picker or hover machinery
                 * around it. Behaviour and every testID are unchanged: see
                 * that file's own docblock for the "plain View, never a
                 * disabled Pressable" reasoning this used to carry inline.
                 */}
                <ReactionChips
                  reactions={comment.reactions}
                  canReact={comment.viewer_can_react}
                  onToggle={(emoji, mine) => props.onToggleReaction(comment.id, emoji, mine)}
                  testID={rowTestID}
                />
              </View>

              {comment.viewer_can_react && openPickerFor === comment.id && (
                <View style={styles.picker}>
                  <ReactionPicker
                    emoji={comment.reactionPalette ?? []}
                    onPick={(emoji) => {
                      const mine = comment.reactions.some((row) => row.emoji === emoji && row.mine);

                      props.onToggleReaction(comment.id, emoji, mine);
                      setOpenPickerFor(null);
                    }}
                    testID={rowTestID !== undefined ? `${rowTestID}-reaction-picker` : undefined}
                  />
                </View>
              )}

              <View style={revealed ? styles.actions : [styles.actions, styles.toolsHidden]}>
                {comment.viewer_can_edit && (
                  <Pressable
                    role="button"
                    accessibilityLabel={props.labels.edit}
                    onPress={() => props.onEdit(comment.id)}
                    style={({ hovered, focused }) => (hovered || focused ? [styles.action, styles.actionOn] : styles.action)}
                    onFocus={() => setFocusedId(comment.id)}
                    onBlur={() => setFocusedId((was) => (was === comment.id ? null : was))}
                    testID={rowTestID !== undefined ? `${rowTestID}-edit` : undefined}
                  >
                    <Text style={styles.actionText}>{props.labels.edit}</Text>
                  </Pressable>
                )}
                {comment.viewer_can_delete && (
                  <Pressable
                    role="button"
                    accessibilityLabel={props.labels.delete}
                    onPress={() => props.onDelete(comment.id)}
                    style={({ hovered, focused }) => (hovered || focused ? [styles.action, styles.actionOn] : styles.action)}
                    onFocus={() => setFocusedId(comment.id)}
                    onBlur={() => setFocusedId((was) => (was === comment.id ? null : was))}
                    testID={rowTestID !== undefined ? `${rowTestID}-delete` : undefined}
                  >
                    <Text style={styles.actionText}>{props.labels.delete}</Text>
                  </Pressable>
                )}
                {comment.viewer_can_pin && comment.personal !== true && (
                  <Pressable
                    role="button"
                    accessibilityState={{ selected: comment.pinned }}
                    accessibilityLabel={comment.pinned ? props.labels.unpin : props.labels.pin}
                    onPress={() => props.onTogglePin(comment.id, !comment.pinned)}
                    style={({ hovered, focused }) => (hovered || focused ? [styles.action, styles.actionOn] : styles.action)}
                    onFocus={() => setFocusedId(comment.id)}
                    onBlur={() => setFocusedId((was) => (was === comment.id ? null : was))}
                    testID={rowTestID !== undefined ? `${rowTestID}-pin` : undefined}
                  >
                    <Text style={styles.actionText}>{comment.pinned ? props.labels.unpin : props.labels.pin}</Text>
                  </Pressable>
                )}
                {comment.viewer_can_report === true && props.onReport !== undefined && (
                  <Pressable
                    role="button"
                    accessibilityLabel={props.labels.report}
                    onPress={() => props.onReport?.(comment.id)}
                    style={({ hovered, focused }) => (hovered || focused ? [styles.action, styles.actionOn] : styles.action)}
                    onFocus={() => setFocusedId(comment.id)}
                    onBlur={() => setFocusedId((was) => (was === comment.id ? null : was))}
                    testID={rowTestID !== undefined ? `${rowTestID}-report` : undefined}
                  >
                    <Text style={styles.actionText}>{props.labels.report}</Text>
                  </Pressable>
                )}
              </View>
          </CommentRow>
        );
      })}
    </View>
  );
}
