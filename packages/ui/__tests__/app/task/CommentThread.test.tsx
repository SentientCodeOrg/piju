/**
 * `CommentThread` — the task drawer's comment list. Exercised with props and
 * callbacks only.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { CommentThread, type CommentItem, type CommentThreadProps } from '../../../components/app/task/CommentThread';

/**
 * ⚠️ FIX BATCH V3 — THE REAL 48, FOR REALISM ONLY. This is a TEST fixture,
 * not a second production copy: `CommentThread` never reads this array
 * itself (it takes whatever `reactionPalette` prop it is handed), and the
 * one-source-of-truth rule this batch's brief is about applies to
 * `TaskSurface.tsx`/`ReactionPicker.tsx`, checked by `tests/Unit/Tasks/
 * ReactionEmojiTest.php` — not to example prop data in a component's own
 * suite. Copied from `resources/js/web/rich/editor.ts`'s own `EMOJI`
 * (decoded), duplicate included (a grinning-with-sweat face sits at both
 * index 2 and index 7 of its second row) precisely so the "offers all 48"
 * test below exercises that duplicate rather than a tidier invented list.
 */
const FORTY_EIGHT = [
  '👍', '👏', '🙌', '💪', '🎉', '🔥', '⭐', '❤️',
  '😀', '😄', '😅', '😉', '😊', '😍', '🤔', '😅',
  '🙁', '😢', '😡', '😱', '🤯', '😴', '🥹', '🙏',
  '✅', '❌', '⚠️', '❗', '❓', '📌', '📎', '🔗',
  '📅', '⏰', '⏳', '📈', '📉', '📊', '💶', '🧾',
  '📧', '💬', '📝', '📁', '🗓️', '🚧', '🚀', '🎯',
];

function icon(glyph: string): React.ReactNode {
  return glyph;
}

function comment(over: Partial<CommentItem> = {}): CommentItem {
  return {
    id: 1,
    body: <p>Looks good to me.</p>,
    author: { id: 9, name: 'Priya Patel', initials: 'PP', avatar: null },
    created_at: '2026-09-03T10:04:00Z',
    when_label: '3 Sep, 10:04',
    mentions: [],
    reactions: [],
    reactionPalette: FORTY_EIGHT,
    attachments: [],
    pinned: false,
    pinned_by_name: null,
    viewer_can_edit: true,
    viewer_can_delete: true,
    viewer_can_pin: true,
    viewer_can_react: true,
    ...over,
  };
}

function defaultProps(over: Partial<CommentThreadProps> = {}): CommentThreadProps {
  return {
    comments: [comment()],
    labels: {
      edit: 'Edit',
      delete: 'Delete',
      pin: 'Pin',
      unpin: 'Unpin',
      pinned: 'Pinned',
      personal: 'Personal note',
      mentioned: 'Mentioned:',
      react: 'React',
      attachments: { open: 'Open', delete: 'Delete', download: 'Download', empty: 'No attachments' },
      empty: 'No comments yet.',
      unknownAuthor: 'Deleted user',
    },
    icon,
    onEdit: vi.fn(),
    onDelete: vi.fn(),
    onTogglePin: vi.fn(),
    onToggleReaction: vi.fn(),
    onAddReaction: vi.fn(),
    onOpenAttachment: vi.fn(),
    onDeleteAttachment: vi.fn(),
    testID: 'comments',
    ...over,
  };
}

function draw(over: Partial<CommentThreadProps> = {}) {
  return render(<CommentThread {...defaultProps()} {...over} />);
}

describe('empty', () => {
  it('draws the empty label', () => {
    draw({ comments: [] });

    expect(screen.getByTestId('comments-empty').textContent).toBe('No comments yet.');
  });
});

describe('one comment', () => {
  it('draws the author, the timestamp and the body', () => {
    draw();

    const row = screen.getByTestId('comments-1');

    expect(row.textContent).toContain('Priya Patel');
    expect(row.textContent).toContain('3 Sep, 10:04');
    expect(row.textContent).toContain('Looks good to me.');
  });

  it('draws `when_label` — revision 2 never sends null for it', () => {
    draw({ comments: [comment({ when_label: '2 minutes ago' })] });

    expect(screen.getByTestId('comments-1').textContent).toContain('2 minutes ago');
  });

  it('falls back to the unknownAuthor label and a bare "?" disc when author is null', () => {
    draw({ comments: [comment({ author: null })] });

    const row = screen.getByTestId('comments-1');

    expect(row.textContent).toContain('Deleted user');
    expect(row.textContent).toContain('?');
  });

  it('fires onEdit/onDelete with the comment id', () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();

    draw({ onEdit, onDelete });
    fireEvent.click(screen.getByTestId('comments-1-edit'));
    fireEvent.click(screen.getByTestId('comments-1-delete'));

    expect(onEdit).toHaveBeenCalledWith(1);
    expect(onDelete).toHaveBeenCalledWith(1);
  });

  it('draws no edit/delete/pin controls the viewer may not use', () => {
    draw({
      comments: [
        comment({ viewer_can_edit: false, viewer_can_delete: false, viewer_can_pin: false }),
      ],
    });

    expect(screen.queryByTestId('comments-1-edit')).toBeNull();
    expect(screen.queryByTestId('comments-1-delete')).toBeNull();
    expect(screen.queryByTestId('comments-1-pin')).toBeNull();
  });
});

describe('pin', () => {
  it('draws the pinned badge and the pinner’s name beside it, never inside a sentence', () => {
    draw({ comments: [comment({ pinned: true, pinned_by_name: 'Dev Admin' })] });

    const badge = screen.getByTestId('comments-1-pinned');

    expect(badge.textContent).toBe('Pinned');
    expect(screen.getByTestId('comments-1').textContent).toContain('Dev Admin');
  });

  it('hands the toggle the WANTED state, not the on-screen one — pressing "Unpin" on a pinned comment asks to unpin it', () => {
    const onTogglePin = vi.fn();

    draw({ comments: [comment({ pinned: true })], onTogglePin });
    fireEvent.click(screen.getByTestId('comments-1-pin'));

    expect(onTogglePin).toHaveBeenCalledWith(1, false);
  });

  it('hands the toggle `true` when pressing "Pin" on an unpinned comment', () => {
    const onTogglePin = vi.fn();

    draw({ comments: [comment({ pinned: false })], onTogglePin });
    fireEvent.click(screen.getByTestId('comments-1-pin'));

    expect(onTogglePin).toHaveBeenCalledWith(1, true);
  });
});

describe('mentions', () => {
  it('draws a caption of joined names when there are any', () => {
    draw({
      comments: [
        comment({ mentions: [{ username: 'al', name: 'Alice' }, { username: 'bo', name: 'Bob' }] }),
      ],
    });

    expect(screen.getByTestId('comments-1-mentions').textContent).toBe('Mentioned: Alice, Bob');
  });

  it('draws nothing when there are none', () => {
    draw();

    expect(screen.queryByTestId('comments-1-mentions')).toBeNull();
  });
});

describe('reaction chips', () => {
  const reacted = comment({
    reactions: [{ emoji: '👍', count: 3, mine: true, title: 'Alice and 1 more reacted with 👍' }],
  });

  it('draws the emoji and the count, and toggles with the ON-SCREEN `mine`', () => {
    const onToggleReaction = vi.fn();

    draw({ comments: [reacted], onToggleReaction });

    const pill = screen.getByTestId('comments-1-reaction-👍');

    expect(pill.textContent).toBe('👍 3');
    fireEvent.click(pill);
    expect(onToggleReaction).toHaveBeenCalledWith(1, '👍', true);
  });

  // ⚠️ RED-MAKING EDIT: drop `title` back to `who.join(', ') + more` (this
  // file's own pre-V3 shape) — the accessible name would go back to a bare
  // "👍 " with no names in it.
  it('uses the pre-composed `title` as the accessible name — "X reacted with Y"', () => {
    draw({ comments: [reacted] });

    const pill = screen.getByTestId('comments-1-reaction-👍');

    expect(pill.getAttribute('aria-label')).toBe('Alice and 1 more reacted with 👍');
  });

  // ⚠️ RED-MAKING EDIT: `accessibleLabel = reaction.title ?? …` losing the
  // `??` fallback (e.g. `reaction.title!`) — this comment carries `title:
  // null`, matching a reaction whose reactor's name never resolved, the same
  // case `TaskController::reactionsOn()`'s own docblock names.
  it('falls back to a bare "emoji count" accessible name when `title` is null', () => {
    draw({
      comments: [comment({ reactions: [{ emoji: '🎉', count: 1, mine: false, title: null }] })],
    });

    const pill = screen.getByTestId('comments-1-reaction-🎉');

    expect(pill.getAttribute('aria-label')).toBe('🎉 1');
  });

  it('draws a plain, non-interactive pill when the viewer may not react, never a disabled Pressable', () => {
    const onToggleReaction = vi.fn();

    draw({ comments: [{ ...reacted, viewer_can_react: false }], onToggleReaction });

    const pill = screen.getByTestId('comments-1-reaction-👍');

    // A disabled `Pressable` would still render `role="button"`; the
    // fallback here is a plain `View`, which carries no button role at all.
    expect(pill.getAttribute('role')).not.toBe('button');
    fireEvent.click(pill);
    expect(onToggleReaction).not.toHaveBeenCalled();
  });
});

describe('quick reactions', () => {
  // ⚠️ RED-MAKING EDIT: gate `QUICK_REACTIONS.map(...)` on anything but
  // `comment.viewer_can_react` (e.g. requiring the emoji already be in
  // `comment.reactions`) — `task-drawer.js:3392-3405` draws all three
  // unconditionally for anyone who may react at all.
  it('always draws the three one-press faces — 👍, 👀, 🙌 — for a viewer who may react', () => {
    draw();

    expect(screen.getByTestId('comments-1-quick-👍')).toBeTruthy();
    expect(screen.getByTestId('comments-1-quick-👀')).toBeTruthy();
    expect(screen.getByTestId('comments-1-quick-🙌')).toBeTruthy();
  });

  it('draws none of the three for a viewer who may not react', () => {
    draw({ comments: [comment({ viewer_can_react: false })] });

    expect(screen.queryByTestId('comments-1-quick-👍')).toBeNull();
    expect(screen.queryByTestId('comments-1-quick-👀')).toBeNull();
    expect(screen.queryByTestId('comments-1-quick-🙌')).toBeNull();
  });

  it('posts the pressed face, looking up whether it is already this reader’s own', () => {
    const onToggleReaction = vi.fn();

    draw({
      comments: [comment({ reactions: [{ emoji: '👀', count: 1, mine: true, title: null }] })],
      onToggleReaction,
    });

    fireEvent.click(screen.getByTestId('comments-1-quick-👍'));
    fireEvent.click(screen.getByTestId('comments-1-quick-👀'));

    expect(onToggleReaction).toHaveBeenNthCalledWith(1, 1, '👍', false);
    expect(onToggleReaction).toHaveBeenNthCalledWith(2, 1, '👀', true);
  });
});

describe('add-reaction picker', () => {
  it('draws no add-reaction trigger, and no picker, when the viewer may not react', () => {
    draw({ comments: [comment({ viewer_can_react: false })] });

    expect(screen.queryByTestId('comments-1-add-reaction')).toBeNull();
    expect(screen.queryByTestId('comments-1-reaction-picker')).toBeNull();
  });

  it('is closed until "Add reaction" is pressed, and fires onAddReaction on open', () => {
    const onAddReaction = vi.fn();

    draw({ onAddReaction });

    expect(screen.queryByTestId('comments-1-reaction-picker')).toBeNull();

    fireEvent.click(screen.getByTestId('comments-1-add-reaction'));

    expect(screen.getByTestId('comments-1-reaction-picker')).toBeTruthy();
    expect(onAddReaction).toHaveBeenCalledWith(1);
  });

  // ⚠️ RED-MAKING EDIT: hand the picker a shorter list (e.g. `QUICK_REACTIONS`
  // instead of `comment.reactionPalette`) — this is the batch's own defect,
  // re-introduced: a reader offered fewer faces than the vanilla comment box.
  it('offers every face in `reactionPalette` — all 48, duplicate included', () => {
    draw();
    fireEvent.click(screen.getByTestId('comments-1-add-reaction'));

    const picker = screen.getByTestId('comments-1-reaction-picker');

    expect(picker.querySelectorAll('[role="button"]')).toHaveLength(48);
    expect(picker.textContent).toContain(FORTY_EIGHT.join(''));
  });

  // ⚠️ RED-MAKING EDIT: post a fixed character from the picker's `onPick`
  // (e.g. always `'👍'`) instead of forwarding the one actually pressed —
  // the exact defect this whole batch exists to fix, moved into the picker.
  it('posts the EXACT face pressed, not a fixed one — picking 🎯 posts 🎯, not 👍', () => {
    const onToggleReaction = vi.fn();

    draw({ onToggleReaction });
    fireEvent.click(screen.getByTestId('comments-1-add-reaction'));
    // `🎯` is `FORTY_EIGHT`'s own last face — index 47.
    fireEvent.click(screen.getByTestId('comments-1-reaction-picker-47'));

    expect(onToggleReaction).toHaveBeenCalledWith(1, '🎯', false);
  });

  it('closes the picker once a face is picked', () => {
    draw();
    fireEvent.click(screen.getByTestId('comments-1-add-reaction'));
    fireEvent.click(screen.getByTestId('comments-1-reaction-picker-0'));

    expect(screen.queryByTestId('comments-1-reaction-picker')).toBeNull();
  });

  // Toggling an existing reaction off is the SAME request as reacting for
  // the first time — `TaskCommentService::react()` is a toggle keyed on
  // `(comment_id, user_id, emoji)`, so there is no separate "off" shape for
  // the picker (or the chip, or the quick row) to build; picking an
  // already-reacted face from the full grid posts it exactly like any
  // other.
  it('posts an already-reacted face the same way as any other — the server, not this file, decides it is now "off"', () => {
    const onToggleReaction = vi.fn();

    draw({
      comments: [comment({ reactions: [{ emoji: '👍', count: 1, mine: true, title: null }] })],
      onToggleReaction,
    });
    fireEvent.click(screen.getByTestId('comments-1-add-reaction'));
    fireEvent.click(screen.getByTestId('comments-1-reaction-picker-0'));

    expect(onToggleReaction).toHaveBeenCalledWith(1, '👍', true);
  });

  it('opening a second comment’s picker closes the first — one grid at a time', () => {
    draw({
      comments: [comment({ id: 1 }), comment({ id: 2 })],
    });

    fireEvent.click(screen.getByTestId('comments-1-add-reaction'));
    expect(screen.getByTestId('comments-1-reaction-picker')).toBeTruthy();

    fireEvent.click(screen.getByTestId('comments-2-add-reaction'));
    expect(screen.queryByTestId('comments-1-reaction-picker')).toBeNull();
    expect(screen.getByTestId('comments-2-reaction-picker')).toBeTruthy();
  });
});

describe('attachments', () => {
  it('draws a nested AttachmentList and scopes its callbacks to the comment id', () => {
    const onOpenAttachment = vi.fn();
    const onDeleteAttachment = vi.fn();

    const { container } = draw({
      comments: [
        comment({
          attachments: [
            {
              id: 5,
              original_name: 'x.png',
              mime_type: 'image/png',
              size_bytes: 2048,
              size_label: '2 KB',
              when_label: '1 Sep',
              viewer_can_delete: true,
              preview_kind: 'image',
            },
          ],
        }),
      ],
      onOpenAttachment,
      onDeleteAttachment,
    });

    // The leading tile is a real thumbnail here too — a comment's own strip
    // is the same `AttachmentList` leaf the task's own attachments use, not
    // a second build (this file's own top docblock).
    const img = container.querySelector('img');
    expect(img?.getAttribute('src')).toBe('/attachments/5/preview');

    fireEvent.click(screen.getByTestId('comments-1-attachments-5-preview'));
    expect(onOpenAttachment).toHaveBeenCalledWith(1, expect.objectContaining({ id: 5 }));

    fireEvent.click(screen.getByTestId('comments-1-attachments-5-delete'));
    expect(onDeleteAttachment).toHaveBeenCalledWith(1, expect.objectContaining({ id: 5 }));

    const download = screen.getByTestId('comments-1-attachments-5-download');
    expect(download.tagName).toBe('A');
    expect(download.getAttribute('href')).toBe('/attachments/5');
  });

  it('draws nothing at all when a comment has no attachments', () => {
    draw();

    expect(screen.queryByTestId('comments-1-attachments')).toBeNull();
  });
});

describe('editing', () => {
  it('draws `editor` in place of the body for the row whose id is `editingId`', () => {
    draw({ editingId: 1, editor: <p data-testid="stand-in-editor">Editing…</p> });

    const row = screen.getByTestId('comments-1');

    expect(screen.getByTestId('stand-in-editor')).toBeTruthy();
    expect(row.textContent).not.toContain('Looks good to me.');
  });

  it('leaves every other row untouched', () => {
    draw({
      comments: [comment({ id: 1 }), comment({ id: 2, body: <p>Second comment.</p> })],
      editingId: 1,
      editor: <p data-testid="stand-in-editor">Editing…</p>,
    });

    expect(screen.getByTestId('comments-1').textContent).not.toContain('Looks good to me.');
    expect(screen.getByTestId('comments-2').textContent).toContain('Second comment.');
    // Exactly one editor on the page — row 2 never grew one of its own.
    expect(screen.queryAllByTestId('stand-in-editor')).toHaveLength(1);
  });

  it('draws nothing extra and throws nothing when `editingId` names a comment not in `comments`', () => {
    expect(() =>
      draw({ editingId: 999, editor: <p data-testid="stand-in-editor">Editing…</p> })
    ).not.toThrow();

    expect(screen.queryByTestId('stand-in-editor')).toBeNull();
    expect(screen.getByTestId('comments-1').textContent).toContain('Looks good to me.');
  });

  it('draws every body as today when `editingId` is `null`', () => {
    draw({ editingId: null, editor: <p data-testid="stand-in-editor">Editing…</p> });

    expect(screen.queryByTestId('stand-in-editor')).toBeNull();
    expect(screen.getByTestId('comments-1').textContent).toContain('Looks good to me.');
  });

  it('draws every body as today when `editingId` and `editor` are both omitted', () => {
    draw();

    expect(screen.getByTestId('comments-1').textContent).toContain('Looks good to me.');
  });
});

/**
 * ⚠️ THE CONTROLS ARE A HOVER STATE, THE CHIPS ARE NOT — `.tasks-comment-actions`
 * (`app.css:5200-5245`) is `opacity: 0` until the row is hovered, focused, or
 * showing its popover, and unconditionally visible where the pointer is coarse;
 * `.tasks-comment-reactions` (`:5311`) carries no opacity rule at all. The port
 * drew every control permanently, which is the "reads as a form rather than as
 * something somebody said" the vanilla's own comment is about.
 */
describe('the controls only appear on hover', () => {
  const opacityOf = (node: HTMLElement | null): string =>
    node === null ? 'missing' : (node.style.opacity !== '' ? node.style.opacity : getComputedStyle(node).opacity);

  /** The group wrapping the three quick reactions and the "add reaction" pill. */
  const tools = (): HTMLElement => screen.getByTestId('comments-1-quick-👍').parentElement as HTMLElement;

  it('hides the quick reactions and the acts until the pointer is over the row', () => {
    draw();

    expect(opacityOf(tools())).toBe('0');
    expect(opacityOf(screen.getByTestId('comments-1-edit').parentElement)).toBe('0');
  });

  it('shows them while the pointer is over the row, and hides them again on the way out', () => {
    draw();

    fireEvent.pointerEnter(screen.getByTestId('comments-1'));
    expect(opacityOf(tools())).toBe('1');
    expect(opacityOf(screen.getByTestId('comments-1-edit').parentElement)).toBe('1');

    fireEvent.pointerLeave(screen.getByTestId('comments-1'));
    expect(opacityOf(tools())).toBe('0');
  });

  it('shows them while one of them holds the keyboard — the `:focus-within` half', () => {
    draw();

    fireEvent.focus(screen.getByTestId('comments-1-pin'));
    expect(opacityOf(tools())).toBe('1');

    fireEvent.blur(screen.getByTestId('comments-1-pin'));
    expect(opacityOf(tools())).toBe('0');
  });

  /**
   * ⚠️ THE ONE THE VANILLA CALLS "NOT A NICETY": Android Chrome synthesises no
   * hover at all, so every one of these was invisible AND unpressable on a
   * phone until `@media (hover: none)` existed.
   */
  it('draws them outright when the pointer is coarse, with no hover at all', () => {
    draw({ pointerIsCoarse: true });

    expect(opacityOf(tools())).toBe('1');
    expect(opacityOf(screen.getByTestId('comments-1-edit').parentElement)).toBe('1');
  });

  it('never hides a reaction somebody has already left', () => {
    draw({
      comments: [comment({ reactions: [{ emoji: '🎉', count: 2, mine: false, title: 'Ada and Bo reacted with 🎉' }] })],
    });

    const chip = screen.getByTestId('comments-1-reaction-🎉');

    expect(opacityOf(chip)).not.toBe('0');
    expect(opacityOf(chip.parentElement)).not.toBe('0');
  });
});

describe('a personal note', () => {
  const note = () => comment({ personal: true, viewer_can_pin: true });

  it('draws the lock badge and a tinted row, and an ordinary comment neither', () => {
    draw({ comments: [note(), comment({ id: 2 })] });

    expect(screen.getByTestId('comments-1-personal').textContent).toContain('Personal note');
    expect(screen.getByTestId('comments-1-personal').textContent).toContain('fas fa-lock');
    expect(screen.queryByTestId('comments-2-personal')).toBeNull();
    expect(getComputedStyle(screen.getByTestId('comments-1')).backgroundColor)
      .not.toBe(getComputedStyle(screen.getByTestId('comments-2')).backgroundColor);
  });

  it('offers no pin, whatever `viewer_can_pin` says, but still edit and delete', () => {
    draw({ comments: [note(), comment({ id: 2 })] });

    expect(screen.queryByTestId('comments-1-pin')).toBeNull();
    expect(screen.getByTestId('comments-2-pin')).toBeTruthy();
    expect(screen.getByTestId('comments-1-edit')).toBeTruthy();
    expect(screen.getByTestId('comments-1-delete')).toBeTruthy();
  });
});

describe('report', () => {
  const labels = { ...defaultProps().labels, report: 'Report' };

  it('is offered on somebody else\'s comment only, and names it', () => {
    const onReport = vi.fn();
    draw({ labels, onReport, comments: [comment({ id: 1 }), comment({ id: 2, viewer_can_report: true })] });

    const offered = screen.getAllByText('Report');
    expect(offered).toHaveLength(1);
    fireEvent.click(offered[0]);
    expect(onReport).toHaveBeenCalledWith(2);
  });

  it('is not drawn where nobody listens', () => {
    draw({ labels, comments: [comment({ viewer_can_report: true })] });
    expect(screen.queryByText('Report')).toBeNull();
  });
});
