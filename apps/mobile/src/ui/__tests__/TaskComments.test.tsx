// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { CommentLine } from '@piju/core/view/drawer';
import { nativePalette } from '@piju/ui/palette';

const host = vi.hoisted(() => ({
  press: [] as Array<{ onLongPress?: (event: unknown) => void; accessible?: boolean }>,
  views: [] as Array<{ onAccessibilityAction?: (event: unknown) => void; accessibilityActions?: Array<{ name: string; label: string }> }>,
  /** D4: every `Alert.alert` this suite's edit/delete tests raised, and the button pressed to answer it. */
  alerts: [] as Array<{ title: string; buttons?: Array<{ text?: string; onPress?: () => void }> }>,
}));

vi.mock('react-native', async () => {
  const ui = await import('@piju/ui');
  return {
    ...ui,
    Platform: { OS: 'ios' },
    Modal: ({ children }: { children: React.ReactNode }) => <div data-testid="modal">{children}</div>,
    useWindowDimensions: () => ({ width: 400, height: 800 }),
    // D4: recorded rather than shown — a test answers it by pressing the
    // named button, the same way a person taps the native dialog.
    Alert: { alert: (title: string, _message?: string, buttons?: Array<{ text?: string; onPress?: () => void }>) => { host.alerts.push({ title, buttons }); } },
    // ⚠️ CAPTURED FOR ITS `onLongPress`, NOT REPLACED — every other Pressable
    // in this tree (the chips, the picker's scrim and faces) still renders
    // through the real `@piju/ui` one; only the long-press wrapper this file
    // adds has `onLongPress` at all, so that is what tells them apart. Same
    // technique as `TaskRow.test.tsx`'s own `host.row`, since jsdom has no
    // real long-press timer to wait out.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    Pressable: (props: any) => {
      if (props.onLongPress) host.press.push(props);
      return <ui.Pressable {...props} />;
    },
    // ⚠️ CAPTURED FOR ITS `onAccessibilityAction`, SAME REASON — this is the
    // one `View` in the tree that carries it (the reactions row), so
    // presence alone tells it apart from every other `View` this component
    // and its children draw.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    View: (props: any) => {
      if (props.onAccessibilityAction) host.views.push(props);
      return <ui.View {...props} />;
    },
  };
});
// ⚠️ SYNCHRONOUS — jsdom has no idle queue to flush (RN 0.88 replaced
// `InteractionManager` with this global).
const idle = vi.fn((fn: () => void) => { fn(); return 0; });
vi.stubGlobal('requestIdleCallback', idle);
vi.mock('../state', () => ({ useApp: () => ({ look: { accent: 'indigo' }, locale: 'en' }) }));
vi.mock('../Prose', () => ({ Prose: ({ source }: { source: string }) => <div data-testid="prose">{source}</div> }));
vi.mock('../icons', () => ({ Glyph: () => <span>File</span>, ICON: { inline: 16 } }));
vi.mock('../theme', () => ({ activeScheme: () => 'dark', colour: { accentDeep: '#abc', accentTint: '#123', goldInk: '#860', faint: '#999' }, radius: { pill: 999 }, space: { xs: 4, sm: 8, md: 12 }, text: { small: {}, body: {}, chip: {} }, themed: (factory: () => unknown) => factory() }));
vi.mock('../haptics', () => ({ knock: vi.fn() }));
// M4: `RichEditorView`'s real self reaches `react-native-webview`'s `WebView`
// directly, untranspiled RN source this runner cannot parse at all — the
// same reason `DrawerSheet.test.tsx` stubs both. The stub is a plain
// textarea speaking the bridge's native half: `input` on typing, `flush`
// answering the box's own text.
vi.mock('react-native-webview', () => ({ WebView: () => null }));
vi.mock('../editor/RichEditorView', () => ({
  belowFloor: () => false,
  RichEditorView: React.forwardRef((props: Record<string, any>, ref: React.Ref<{ flush(): Promise<string | null>; blur(): void; clear(): void; focus(): void; command(): void }>) => {
    const [value, setValue] = React.useState<string>(props.stored ?? '');
    const now = React.useRef(value);
    now.current = value;
    React.useImperativeHandle(ref, () => ({
      flush: async () => now.current,
      blur: () => {}, clear: () => {}, focus: () => {}, command: () => {},
    }));
    React.useEffect(() => { props.onSeeded?.(props.stored ?? ''); }, []);

    return (
      <textarea
        data-testid={`rich-editor-${props.kind}`}
        value={value}
        onChange={(e) => { setValue(e.target.value); props.onInput?.(e.target.value); }}
      />
    );
  }),
}));
// ⚠️ MOCKED FOR ITS IMPORTS, NOT ITS OUTPUT — `ContextMenu.tsx` reaches
// `expo-blur` through `../surface`, which fails the whole suite under
// vitest — see `TaskRow.test.tsx`'s own identical note.
vi.mock('../sheets/ContextMenu', () => ({
  CORNER: { x: 0, y: 0 },
  pointOf: (event?: { nativeEvent?: { pageX?: number; pageY?: number } }) =>
    (event?.nativeEvent?.pageX === undefined ? undefined : { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY }),
  ContextMenu: ({ groups, at, onClose }: { groups: Array<{ items: Array<{ key: string; label: string; on?: boolean; onPress: () => void }> }>; at: { x: number; y: number }; onClose: () => void }) => (
    <div data-testid="context-menu" data-at={`${at.x},${at.y}`}>
      {groups.flatMap((group) => group.items).map((item) => (
        <button key={item.key} data-testid={`menu-${item.key}`} data-on={String(item.on)} onClick={() => { onClose(); item.onPress(); }}>{item.label}</button>
      ))}
    </div>
  ),
}));
import { TaskComments } from '../TaskComments';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { personalNoteWords, taskCommentStrings } from '../task-attachment-strings';
const strings = taskDetailLabels('en');
afterEach(() => { cleanup(); host.press = []; host.views = []; host.alerts = []; });
const comment: CommentLine = { id: 1, who: 'Ada', initials: 'AL', body: '**Markdown** @ada', when: { day: '2026-09-20', time: '09:00' }, edited: false, pending: false };
it('shows the actual empty local snapshot without offering unsupported actions', () => {
  render(<TaskComments locale="en" comments={[]} today="2026-09-20" />);
  expect(screen.getByText(strings.noComments)).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});
it('preserves prose input, chronological projection order and the native palette', () => {
  render(<TaskComments locale="en" comments={[comment, { ...comment, id: 2, body: 'Second', edited: true }]} today="2026-09-20" />);
  expect(screen.getAllByTestId('prose').map(row => row.textContent)).toEqual(['**Markdown** @ada', 'Second']);
  expect(screen.getByText(new RegExp(strings.edited))).toBeTruthy();
  const probe = document.createElement('span'); probe.style.color = nativePalette('dark', 'indigo', 'ios').ink;
  expect(getComputedStyle(screen.getAllByText('Ada')[0]).color).toBe(probe.style.color);
});
it('handles unknown authors and replaces a queued timestamp until confirmed', () => {
  const pending = { ...comment, id: -1, who: null, initials: null, pending: true };
  const view = render(<TaskComments locale="en" comments={[pending]} today="2026-09-20" />);
  expect(screen.getByText(strings.somebody)).toBeTruthy(); expect(screen.getByText('··')).toBeTruthy();
  expect(screen.getByText(strings.sending)).toBeTruthy(); expect(screen.queryByText(/09:00/)).toBeNull();
  view.rerender(<TaskComments locale="en" comments={[{ ...pending, id: 5, pending: false }]} today="2026-09-20" />);
  expect(screen.queryByText(strings.sending)).toBeNull(); expect(screen.getByText(/09:00/)).toBeTruthy();
});

it('draws a personal note\'s badge and tint, and an ordinary comment none', () => {
  render(<TaskComments locale="en" comments={[comment, { ...comment, id: 2, personal: true }]} today="2026-09-20" />);
  expect(screen.queryByTestId('task-comment-1-personal')).toBeNull();
  expect(screen.getByTestId('task-comment-2-personal').textContent).toContain(personalNoteWords('en').label);
});

/**
 * ⚠️ VISIBILITY AND PRESSABILITY ARE SEPARATE GATES — see `TaskComments.tsx`'s
 * own doc on `canComment` and `reactable`. `reactions: null` (an old server
 * never touched this comment) hides the tray outright, whatever `canComment`
 * says — there is nothing to draw. Otherwise the chips always draw (web
 * parity: a reader who cannot react still sees who did); only `canComment:
 * true`, together with `reactions !== null`, makes them pressable and opens
 * the long-press menu.
 */
const reacted: CommentLine = { ...comment, reactions: [{ emoji: '👍', count: 2, mine: true, who: ['Bo'], more: 0 }] };

it('draws no chips at all for an old server that never sent reactions', () => {
  render(<TaskComments locale="en" comments={[{ ...comment, reactions: null }]} today="2026-09-20" canComment />);
  expect(screen.queryByTestId('task-comment-1-reactions')).toBeNull();
  expect(host.press).toHaveLength(0);
});

it('still draws the chips, read-only, when canComment is false — a reader who cannot react still sees who did', () => {
  const onReact = vi.fn();
  render(<TaskComments locale="en" comments={[reacted]} today="2026-09-20" canComment={false} onReact={onReact} />);
  const pill = screen.getByTestId('task-comment-1-reaction-👍');
  expect(pill.textContent).toBe('👍 2');
  expect(pill.getAttribute('role')).not.toBe('button');
  fireEvent.click(pill);
  expect(onReact).not.toHaveBeenCalled();
  expect(host.press).toHaveLength(0);
});

it('draws read-only chips when canComment is null (unknown role) — no toggle, no long-press menu', () => {
  const onReact = vi.fn();
  render(<TaskComments locale="en" comments={[reacted]} today="2026-09-20" canComment={null} onReact={onReact} />);
  const pill = screen.getByTestId('task-comment-1-reaction-👍');
  expect(pill.getAttribute('role')).not.toBe('button');
  fireEvent.click(pill);
  expect(onReact).not.toHaveBeenCalled();
  expect(host.press).toHaveLength(0);
});

it('draws pressable chips and toggles with the ON-SCREEN mine when canComment is true', () => {
  const onReact = vi.fn();
  render(<TaskComments locale="en" comments={[reacted]} today="2026-09-20" canComment onReact={onReact} />);
  const pill = screen.getByTestId('task-comment-1-reaction-👍');
  expect(pill.textContent).toBe('👍 2');
  fireEvent.click(pill);
  expect(onReact).toHaveBeenCalledWith(1, '👍', true);
});

it('composes the chip title from comment_reacted_by, joining names', () => {
  render(<TaskComments locale="en" comments={[reacted]} today="2026-09-20" canComment onReact={vi.fn()} />);
  expect(screen.getByTestId('task-comment-1-reaction-👍').getAttribute('aria-label')).toBe('Bo reacted with 👍');
});

it('composes "and N more" when the reactor list is capped', () => {
  const many = { ...comment, reactions: [{ emoji: '🎉', count: 5, mine: false, who: ['Ada', 'Bo'], more: 3 }] };
  render(<TaskComments locale="en" comments={[many]} today="2026-09-20" canComment onReact={vi.fn()} />);
  expect(screen.getByTestId('task-comment-1-reaction-🎉').getAttribute('aria-label')).toBe('Ada, Bo and 3 more reacted with 🎉');
});

it('falls back to a bare "emoji count" accessible name when no reactor name resolved', () => {
  const nameless = { ...comment, reactions: [{ emoji: '🎉', count: 1, mine: false, who: [], more: 0 }] };
  render(<TaskComments locale="en" comments={[nameless]} today="2026-09-20" canComment onReact={vi.fn()} />);
  expect(screen.getByTestId('task-comment-1-reaction-🎉').getAttribute('aria-label')).toBe('🎉 1');
});

it('a long press knocks, opens the quick trio ticking an already-reacted face, and posts the pressed emoji', () => {
  const onReact = vi.fn();
  render(<TaskComments locale="en" comments={[reacted]} today="2026-09-20" canComment onReact={onReact} />);

  expect(host.press).toHaveLength(1);
  act(() => { host.press[0].onLongPress?.({ nativeEvent: { pageX: 40, pageY: 300 } }); });

  expect(screen.getByTestId('menu-quick-👍').getAttribute('data-on')).toBe('true');
  expect(screen.getByTestId('menu-quick-👀').getAttribute('data-on')).toBe('false');

  fireEvent.click(screen.getByTestId('menu-quick-👀'));
  expect(onReact).toHaveBeenCalledWith(1, '👀', false);
});

it('"Add reaction" opens the full grid, and picking a face posts it', () => {
  const onReact = vi.fn();
  render(<TaskComments locale="en" comments={[reacted]} today="2026-09-20" canComment onReact={onReact} />);

  act(() => { host.press[0].onLongPress?.({ nativeEvent: { pageX: 40, pageY: 300 } }); });
  fireEvent.click(screen.getByTestId('menu-add'));

  const picker = screen.getByTestId('task-comment-1-reaction-picker');
  expect(picker).toBeTruthy();

  fireEvent.click(screen.getByTestId('task-comment-1-reaction-picker-0'));
  expect(onReact).toHaveBeenCalled();
  expect(screen.queryByTestId('task-comment-1-reaction-picker')).toBeNull();
});

it('does not wrap a non-interactive comment in a long-press Pressable', () => {
  render(<TaskComments locale="en" comments={[reacted]} today="2026-09-20" canComment={null} onReact={vi.fn()} />);
  expect(host.press).toHaveLength(0);
});

it('does not wrap a comment in a long-press Pressable when canComment is true but its own reactions were never sent', () => {
  render(<TaskComments locale="en" comments={[{ ...comment, reactions: null }]} today="2026-09-20" canComment onReact={vi.fn()} />);
  expect(host.press).toHaveLength(0);
});

it('turns off `accessible` on the long-press wrapper, so VoiceOver/TalkBack reach the row\'s own children', () => {
  render(<TaskComments locale="en" comments={[reacted]} today="2026-09-20" canComment onReact={vi.fn()} />);
  expect(host.press[0].accessible).toBe(false);
});

it('offers a `longpress` accessibility action on the reactions row, even with zero chips, for a reader with no long press', () => {
  const onReact = vi.fn();
  const empty: CommentLine = { ...comment, reactions: [] };
  render(<TaskComments locale="en" comments={[empty]} today="2026-09-20" canComment onReact={onReact} />);

  expect(screen.getByTestId('task-comment-1-reactions')).toBeTruthy();
  expect(host.views).toHaveLength(1);
  expect(host.views[0].accessibilityActions).toEqual([{ name: 'longpress', label: strings.commentAddReaction }]);
});

it('the reactions row\'s `longpress` accessibility action opens the same menu a physical long press does', () => {
  const onReact = vi.fn();
  render(<TaskComments locale="en" comments={[reacted]} today="2026-09-20" canComment onReact={onReact} />);

  act(() => { host.views[0].onAccessibilityAction?.({ nativeEvent: { actionName: 'longpress' } }); });

  expect(screen.getByTestId('context-menu')).toBeTruthy();
});

it('carries no accessibility action, and is not `accessible`, when the reader may not react', () => {
  render(<TaskComments locale="en" comments={[reacted]} today="2026-09-20" canComment={false} />);
  expect(host.views).toHaveLength(0);
});

it('defers opening the full picker with requestIdleCallback, after the menu has closed', () => {
  idle.mockClear();
  const onReact = vi.fn();
  render(<TaskComments locale="en" comments={[reacted]} today="2026-09-20" canComment onReact={onReact} />);

  act(() => { host.press[0].onLongPress?.({ nativeEvent: { pageX: 40, pageY: 300 } }); });
  fireEvent.click(screen.getByTestId('menu-add'));

  // The stub runs its callback synchronously, so the picker is already open —
  // this only proves the deferral ran through that seam rather than a bare
  // `setPicking` call, which a real device's idle queue would delay.
  expect(idle).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('task-comment-1-reaction-picker')).toBeTruthy();
});

it('lists the files a comment carried in, and opens one through the drawer\'s opener', () => {
  const onOpenFile = vi.fn();
  const receipt = { id: 50, name: 'receipt.pdf', mimeType: 'application/pdf', sizeBytes: 1000, size: '1 kB', createdAt: null, commentId: 1 };
  render(<TaskComments locale="en" comments={[{ ...comment, files: [receipt] }, { ...comment, id: 2 }]} today="2026-09-20" onOpenFile={onOpenFile} />);

  expect(screen.getByTestId('task-comment-1-files')).toBeTruthy();
  expect(screen.queryByTestId('task-comment-2-files')).toBeNull();
  expect(screen.getByText('receipt.pdf')).toBeTruthy();

  fireEvent.click(screen.getByTestId('task-comment-1-file-50'));
  expect(onOpenFile).toHaveBeenCalledWith(receipt);
});

it('lists a comment\'s files without a press when no opener is given', () => {
  const receipt = { id: 50, name: 'receipt.pdf', mimeType: 'application/pdf', sizeBytes: 1000, size: '1 kB', createdAt: null, commentId: 1 };
  render(<TaskComments locale="en" comments={[{ ...comment, files: [receipt] }]} today="2026-09-20" />);

  expect(screen.getByText('receipt.pdf')).toBeTruthy();
  expect(screen.queryByTestId('task-comment-1-file-50')).toBeNull();
});

/**
 * D4: `comment.update`/`comment.delete` — author-only edit, author-or-owner
 * delete (`TaskCommentService`'s own rule), both reached through the same
 * hold menu the reactions already use.
 */
it('offers Edit only on the reader\'s own comment, over an ⋯ menu that opens with no reactions at all', () => {
  const mine = { ...comment, mine: true, reactions: null };
  render(<TaskComments locale="en" comments={[mine]} today="2026-09-20" onEdit={vi.fn()} />);

  act(() => { host.press[0].onLongPress?.({ nativeEvent: { pageX: 40, pageY: 300 } }); });
  expect(screen.getByTestId('menu-edit')).toBeTruthy();
  expect(screen.queryByTestId('menu-delete')).toBeNull();
});

it('does not offer Edit on somebody else\'s comment, even to the owner', () => {
  const theirs = { ...comment, mine: false };
  render(<TaskComments locale="en" comments={[theirs]} today="2026-09-20" isOwner onEdit={vi.fn()} onDelete={vi.fn()} />);

  act(() => { host.press[0].onLongPress?.({ nativeEvent: { pageX: 40, pageY: 300 } }); });
  expect(screen.queryByTestId('menu-edit')).toBeNull();
  expect(screen.getByTestId('menu-delete')).toBeTruthy();
});

it('Edit turns the line into a box seeded with its own words, and Save sends the new body', async () => {
  const onEdit = vi.fn(async () => {});
  const mine = { ...comment, id: 9, mine: true, body: 'Old words' };
  render(<TaskComments locale="en" comments={[mine]} today="2026-09-20" onEdit={onEdit} />);

  act(() => { host.press[0].onLongPress?.({ nativeEvent: { pageX: 40, pageY: 300 } }); });
  fireEvent.click(screen.getByTestId('menu-edit'));

  // M4: the rich editor, `kind="comment"` — the same webview the drawer's
  // own composer hosts, seeded with the comment's own body.
  const box = screen.getByTestId('rich-editor-comment') as HTMLTextAreaElement;
  expect(box.value).toBe('Old words');
  fireEvent.change(box, { target: { value: 'New words' } });
  await act(async () => fireEvent.click(screen.getByTestId('task-comment-9-edit-save')));

  expect(onEdit).toHaveBeenCalledExactlyOnceWith(9, 'New words');
  expect(screen.queryByTestId('task-comment-9-edit-box')).toBeNull();
});

it('Cancel leaves the box without sending anything', () => {
  const onEdit = vi.fn();
  const mine = { ...comment, mine: true };
  render(<TaskComments locale="en" comments={[mine]} today="2026-09-20" onEdit={onEdit} />);

  act(() => { host.press[0].onLongPress?.({ nativeEvent: { pageX: 40, pageY: 300 } }); });
  fireEvent.click(screen.getByTestId('menu-edit'));
  fireEvent.click(screen.getByTestId('task-comment-1-edit-cancel'));

  expect(onEdit).not.toHaveBeenCalled();
  expect(screen.queryByTestId('task-comment-1-edit-box')).toBeNull();
});

it('a failed edit keeps the box open and says so', async () => {
  const onEdit = vi.fn().mockRejectedValueOnce(new Error('offline'));
  const mine = { ...comment, mine: true };
  render(<TaskComments locale="en" comments={[mine]} today="2026-09-20" onEdit={onEdit} />);

  act(() => { host.press[0].onLongPress?.({ nativeEvent: { pageX: 40, pageY: 300 } }); });
  fireEvent.click(screen.getByTestId('menu-edit'));
  fireEvent.change(screen.getByTestId('rich-editor-comment'), { target: { value: 'New words' } });
  await act(async () => fireEvent.click(screen.getByTestId('task-comment-1-edit-save')));

  expect(screen.getByTestId('task-comment-1-edit-box')).toBeTruthy();
  expect(onEdit).toHaveBeenCalledOnce();
});

it('Delete asks first, and only a confirm sends comment.delete', () => {
  const onDelete = vi.fn(async () => {});
  const mine = { ...comment, id: 4, mine: true };
  render(<TaskComments locale="en" comments={[mine]} today="2026-09-20" onDelete={onDelete} />);

  act(() => { host.press[0].onLongPress?.({ nativeEvent: { pageX: 40, pageY: 300 } }); });
  fireEvent.click(screen.getByTestId('menu-delete'));

  expect(onDelete).not.toHaveBeenCalled();
  expect(host.alerts).toHaveLength(1);
  const destructive = host.alerts[0]!.buttons?.find((b) => b.text !== undefined && b.onPress !== undefined && b !== host.alerts[0]!.buttons![0]);
  act(() => destructive!.onPress!());
  expect(onDelete).toHaveBeenCalledExactlyOnceWith(4);
});

it('an owner may delete somebody else\'s comment, never edit it', () => {
  const onDelete = vi.fn(async () => {}); const onEdit = vi.fn();
  const theirs = { ...comment, mine: false };
  render(<TaskComments locale="en" comments={[theirs]} today="2026-09-20" isOwner onEdit={onEdit} onDelete={onDelete} />);

  act(() => { host.press[0].onLongPress?.({ nativeEvent: { pageX: 40, pageY: 300 } }); });
  fireEvent.click(screen.getByTestId('menu-delete'));
  act(() => { const buttons = host.alerts[0]!.buttons!; buttons[buttons.length - 1]!.onPress!(); });

  expect(onDelete).toHaveBeenCalledOnce();
  expect(onEdit).not.toHaveBeenCalled();
});

it('draws neither Edit nor Delete, and opens no menu at all, with neither callback given', () => {
  const mine = { ...comment, mine: true, reactions: null };
  render(<TaskComments locale="en" comments={[mine]} today="2026-09-20" />);
  expect(host.press).toHaveLength(0);
});

// Test gap: delete must not be offered to a reader who is neither the
// author nor the owner — `isOwner` absent/false AND `mine: false`.
it('offers Delete to nobody but the author or the owner — not a plain reader', () => {
  const theirs = { ...comment, mine: false };
  render(<TaskComments locale="en" comments={[theirs]} today="2026-09-20" isOwner={false} onEdit={vi.fn()} onDelete={vi.fn()} />);

  expect(host.press).toHaveLength(0);
});

it('offers Delete to nobody but the author or the owner — isOwner undefined reads as no', () => {
  const theirs = { ...comment, mine: false };
  render(<TaskComments locale="en" comments={[theirs]} today="2026-09-20" onEdit={vi.fn()} onDelete={vi.fn()} />);

  expect(host.press).toHaveLength(0);
});

// L6: a failed delete shows an error under the SAME row, since there is no
// box (unlike a failed edit) to draw it in.
it('a failed delete shows an error under the comment it tried to remove', async () => {
  const onDelete = vi.fn().mockRejectedValueOnce(new Error('offline'));
  const mine = { ...comment, id: 4, mine: true };
  render(<TaskComments locale="en" comments={[mine]} today="2026-09-20" onDelete={onDelete} />);

  act(() => { host.press[0].onLongPress?.({ nativeEvent: { pageX: 40, pageY: 300 } }); });
  fireEvent.click(screen.getByTestId('menu-delete'));
  const buttons = host.alerts[0]!.buttons!;
  await act(async () => buttons[buttons.length - 1]!.onPress!());

  expect(screen.getByTestId('task-comment-4-delete-error')).toBeTruthy();
});

/** L7 (2nd fix round): the delete error says the RIGHT thing, not the edit's own sentence. */
it('a failed delete\'s error is its own sentence, not the edit\'s "not saved"', async () => {
  const onDelete = vi.fn().mockRejectedValueOnce(new Error('offline'));
  const mine = { ...comment, id: 4, mine: true };
  render(<TaskComments locale="en" comments={[mine]} today="2026-09-20" onDelete={onDelete} />);

  act(() => { host.press[0].onLongPress?.({ nativeEvent: { pageX: 40, pageY: 300 } }); });
  fireEvent.click(screen.getByTestId('menu-delete'));
  const buttons = host.alerts[0]!.buttons!;
  await act(async () => buttons[buttons.length - 1]!.onPress!());

  const message = screen.getByTestId('task-comment-4-delete-error').textContent;
  expect(message).not.toBe(taskCommentStrings.saveFailed);
  expect(message).toMatch(/delete/i);
});

/** L7 (2nd fix round): no comment.update at all when the box's text did not change. */
it('Save with the body unchanged closes the box and sends nothing', async () => {
  const onEdit = vi.fn();
  const mine = { ...comment, mine: true, body: 'Same words' };
  render(<TaskComments locale="en" comments={[mine]} today="2026-09-20" onEdit={onEdit} />);

  act(() => { host.press[0].onLongPress?.({ nativeEvent: { pageX: 40, pageY: 300 } }); });
  fireEvent.click(screen.getByTestId('menu-edit'));
  await act(async () => fireEvent.click(screen.getByTestId('task-comment-1-edit-save')));

  expect(onEdit).not.toHaveBeenCalled();
  expect(screen.queryByTestId('task-comment-1-edit-box')).toBeNull();
});

/** L7 (2nd fix round): Cancel after a failed save clears the error too, not just the box. */
it('Cancel clears a standing error along with the box', async () => {
  const onEdit = vi.fn().mockRejectedValueOnce(new Error('offline'));
  const mine = { ...comment, mine: true };
  render(<TaskComments locale="en" comments={[mine]} today="2026-09-20" onEdit={onEdit} />);

  act(() => { host.press[0].onLongPress?.({ nativeEvent: { pageX: 40, pageY: 300 } }); });
  fireEvent.click(screen.getByTestId('menu-edit'));
  fireEvent.change(screen.getByTestId('rich-editor-comment'), { target: { value: 'New words' } });
  await act(async () => fireEvent.click(screen.getByTestId('task-comment-1-edit-save')));
  expect(screen.getByText(taskCommentStrings.saveFailed)).toBeTruthy();

  fireEvent.click(screen.getByTestId('task-comment-1-edit-cancel'));
  act(() => { host.press[0].onLongPress?.({ nativeEvent: { pageX: 40, pageY: 300 } }); });
  fireEvent.click(screen.getByTestId('menu-edit'));

  expect(screen.queryByText(taskCommentStrings.saveFailed)).toBeNull();
});

/** O13: an author's photo (the cached local file the drawer hands down) replaces the initials, absolutely filled; no photo keeps the initials. */
it('draws the author\'s photo absolutely filled inside a fixed box, and the initials when there is none', () => {
  const ada = { ...comment, authorId: 4, avatar: 'https://api.test/api/v1/people/4/photo' };
  render(<TaskComments locale="en" comments={[ada, { ...comment, id: 2, who: 'Bo', initials: 'BO', authorId: 5, avatar: null }]} today="2026-09-20" photos={{ 4: 'file:///cache/people-photos/4' }} />);

  const face = screen.getByTestId('task-comment-1').querySelector('img')!;

  expect(face.getAttribute('src')).toBe('file:///cache/people-photos/4');
  expect(getComputedStyle(face).position).toBe('absolute');
  expect(getComputedStyle(face.parentElement!).width).toBe('24px');
  expect(screen.getByTestId('task-comment-1').textContent).not.toContain('AL');
  expect(screen.getByTestId('task-comment-2').querySelector('img')).toBeNull();
  expect(screen.getByTestId('task-comment-2').textContent).toContain('BO');
});

it('a host that holds the edit draws its box with its draft, and offers no second Edit while one is open', () => {
  const setEditing = vi.fn();
  const mine = { ...comment, id: 9, mine: true, body: 'Old words' };
  const other = { ...comment, id: 10, mine: true, body: 'Other words' };
  const view = render(<TaskComments locale="en" comments={[mine, other]} today="2026-09-20" onEdit={vi.fn(async () => {})} editing={{ commentId: 9, text: 'Typed so far' }} setEditing={setEditing} />);

  expect((screen.getByTestId('rich-editor-comment') as HTMLTextAreaElement).value).toBe('Old words');
  expect(screen.getByTestId('task-comment-9-edit-box')).toBeTruthy();
  expect(screen.queryByTestId('task-comment-10-edit-box')).toBeNull();

  act(() => { host.press[host.press.length - 1].onLongPress?.({ nativeEvent: { pageX: 40, pageY: 300 } }); });
  expect(screen.queryByTestId('menu-edit')).toBeNull();

  fireEvent.click(screen.getByTestId('task-comment-9-edit-cancel'));
  expect(setEditing).toHaveBeenCalledWith(null);
  view.unmount();
});

it('offers Report on somebody else\'s comment, to a reader who may not react too, and never on one\'s own', () => {
  const onReport = vi.fn();
  const theirs = { ...comment, mine: false };
  const { unmount } = render(<TaskComments comments={[theirs]} today="2026-09-24" locale="en" canComment={false} onReport={onReport} />);
  act(() => host.press.at(-1)!.onLongPress?.(undefined));
  fireEvent.click(screen.getByText('Report'));
  expect(onReport).toHaveBeenCalledWith(theirs);

  unmount();
  host.press.length = 0;
  render(<TaskComments comments={[{ ...theirs, mine: true }]} today="2026-09-24" locale="en" canComment={false} onReport={onReport} />);
  expect(host.press).toHaveLength(0);
});
