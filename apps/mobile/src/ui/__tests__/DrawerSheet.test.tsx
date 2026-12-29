// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render as mount, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { forgetLens, patchLens, setWorkspaceDirectory } from '../workspaceLens';
import { drawerRows, shapeDrawer, type Drawer } from '@piju/core/view/drawer';
import { freshDb } from '@piju/core/store/node';
const held = vi.hoisted(() => ({
  toggleProps: null as any,
  edit: vi.fn(), touch: vi.fn(), create: vi.fn(async () => ({ seq: 1 })), view: null as Drawer | null, locale: 'en',
  /** The header's workspace name (owner change): off by default, a test flips it on. */
  manyWorkspaces: false,
  // R2p: `useApp().db` — held stable across renders, the same as the real
  // hook's own `useState`. A fresh `{}` per render (the shape this held to
  // before) makes any `useEffect` keyed on `[app.db]` re-fire every render —
  // the drawer's own reminder-environment read among them — and never settle.
  db: {} as Record<string, never>,
  /** `usePersonPhotos`'s own fetch — a resolved uri by default; a test sets its own answer to prove the cache is used. */
  cachePersonPhoto: vi.fn(async (_id: number, _url: string, _token: string) => null as string | null),
  files: [] as Array<{ id: number; name: string; mimeType: string | null; sizeBytes: number; size: string; createdAt: string | null; canDelete?: boolean }>,
  open: vi.fn(async (_port: unknown, _options: unknown) => 'file:///cache/opened-attachments/brief.pdf'),
  share: vi.fn(async () => {}),
  text: vi.fn(async () => 'plain words'),
  removed: vi.fn(async () => ({ seq: 1 })),
  /** `sayOnTask`, captured so a test can read the exact Markdown `comment.create` queued. */
  comment: vi.fn(async () => ({ seq: 1 })),
  // A2/E: the approval bar, the Repeat row's write and the Time section's delete.
  repeatTask: vi.fn(async () => ({ seq: 1 })),
  /** R2p: the reader's own reminders, the whole set — `task.reminders`. */
  setReminders: vi.fn(async () => ({ seq: 1 })),
  /** Fix round: the note under the reminders row — a test sets its own. */
  reminderNote: null as 'notifications' | 'push' | 'exact' | null,
  reminderOpened: [] as string[],
  approveTask: vi.fn(async () => ({ seq: 1 })),
  deleteTimeEntry: vi.fn(async () => ({ seq: 1 })),
  /** Every choice sheet the drawer has raised, newest last. */
  sheets: [] as Array<{ title: string; choices: Array<{ value: string; label: string }>; onChoose: (value: string) => void }>,
  /** Every held-row menu it has raised. */
  menus: [] as Array<{
    groups: Array<{ key: string; items: Array<{ key: string; label: string; danger?: boolean; disabled?: boolean; onPress: () => void }> }>;
  }>,
  /** Every `TaskActions` the drawer has opened, newest last — a sub-task's hold and the place switcher land here (the header ⋯ no longer does; see `more` below). */
  actions: [] as Array<{ card: { id: number; tenantId: number }; at?: { x: number; y: number }; opening?: string; drawerAdds?: Array<{ key: string; run: () => void }>; drawer?: unknown; move?: { canUp: boolean; canDown: boolean; onUp: () => Promise<void>; onDown: () => Promise<void> }; onMade?: (made: unknown) => void; beforeOnline?: () => Promise<boolean>; onClose: () => void }>,
  /**
   * Whole-round review: `useTaskActionGroups`'s own last call — the drawer's
   * ⋯, now `MoreMenu`. Unconditional (feeds `MoreMenu` on every render, not
   * only a press), so this is the LATEST props object, not a log — reading
   * it after a click is exactly what the header ⋯'s own tests want.
   */
  holds: new Map<number, { card: { id: number }; move?: { canUp: boolean; canDown: boolean; onUp: () => Promise<void>; onDown: () => Promise<void> } }>(),
  more: null as null | { card: { id: number; tenantId: number }; at?: { x: number; y: number }; drawerAdds?: Array<{ key: string; run: () => void }>; drawer?: unknown; onMade?: (made: unknown) => void; beforeOnline?: () => Promise<boolean>; onClose: () => void },
  /** Every anchored one-question menu — priority, reminder, assignee, attach. */
  choices: [] as Array<{ at: { x: number; y: number }; chosen?: unknown; choices: Array<{ value: unknown; label: string }>; onChoose: (value: unknown) => void }>,
  /** The last `Prose` the drawer drew — its read-mode description. */
  prose: null as null | { source: string; onToggleTask?: (index: number) => void },
  /** The drawer's own read, and what it was keyed on, so a test can run it. */
  drawerRead: null as null | ((held: unknown) => Promise<unknown>),
  drawerDeps: [] as unknown[],
  loaded: null as null | { task: Drawer | null; real: number | null },
  drawer: vi.fn(),
  realIdFor: vi.fn(),
  done: vi.fn(),
  // ⚠️ ONE SECTION BY DEFAULT — most tests want the place switcher pressable;
  // the one test about a sectionless board sets this to `[]` itself.
  sections: [{ id: 1, name: 'To do' }] as Array<{ id: number; name: string }>,
  keyboardListeners: {} as Record<string, () => void>,
  /** The description's rich editor, as the drawer last drew it — its props are the bridge. */
  rich: null as null | Record<string, any>,
  /** How the box spells what it was filled with; the stored text itself by default. */
  spell: null as null | ((stored: string) => string),
  /** What a flush answers; the field's own text when undefined. */
  flushed: undefined as undefined | string | null,
  /** Awaited by every flush before it answers — a test holds a flush open with it. */
  flushGate: null as null | (() => Promise<void>),
  floor: false,
  /** The params each `descriptionEditor` route was opened with, oldest first. */
  editorParams: [] as unknown[],
  /** One object per test: the kept comment drafts are keyed on it, so none leaks between tests. */
  pairing: { baseUrl: 'https://piju.test', token: 'device-token' },
  /** Every sentence handed to VoiceOver — `DoneBanner`'s own iOS-only announce path. */
  announce: vi.fn(),
  /** The workspace directory (`storedPeople`, unscoped). */
  people: [] as Array<{ id: number; name: string; initials: string; avatar?: string | null }>,
  /** `storedPeople(..., spaceId)` — the task's board's viewers; `people` above when unset. */
  boardPeople: null as null | Array<{ id: number; name: string; initials: string; avatar?: string | null }>,
  /** Fix round item 5: simulates that read still being in flight. */
  boardPeopleLoading: false,
  /** D3: the board's own labels — `boardLabels` in `DrawerSheet.tsx`. */
  boardLabels: [] as Array<{ id: number; name: string; color: string | null }>,
  /** D4: a subtask's real sibling rank — `subtaskOrder()`. */
  subtaskOrder: [] as number[],
  /** D4: the home board's custom fields and this task's own answers — `taskFields()`. */
  taskFields: [] as Array<{ id: number; name: string; type: string; choices: string[]; choiceColors: Record<string, string>; value: string | null }>,
  /** D4: every other open task on the board — the dependency add picker's own candidates. */
  dependencyCandidates: [] as Array<{ id: number; title: string }>,
  /** The `WhenSheet` route's own props, last opened — test gap: `start_date: view.startDate` dropped. */
  whenProps: null as null | {
    value: { start_date?: string | null; due_date: string | null; repeat?: unknown };
    onRepeat?: (rule: unknown) => void | Promise<unknown>;
    onClose?: () => void;
  },
  /** The `AccessSheet` route's own props, last opened — the eye's own trigger. */
  accessProps: null as null | { tenantId: number; taskId: number; canEdit: boolean; onAddToSpace: () => void; onClose: () => void; following?: { on: boolean | null; onToggle: (next: boolean) => void; people: Array<{ id: number; name: string; initials: string }>; photos: Record<number, string | null>; onRemove?: (id: number) => void; onAdd?: () => void } },
  /** Owner feedback: the follow bell's own light haptic. */
  knock: vi.fn(),
  /** `attachForComment`: the comment's files uploaded, their ids answered. */
  upload: vi.fn(async (..._args: any[]): Promise<number[]> => []),
  /** Every command the composer's bar sent the box. */
  commands: [] as string[],
  /** The thread, as the drawer last drew it. */
  thread: null as null | Record<string, any>,
  /** iOS with the native hold built in, unless a test says otherwise. */
  native: true,
  /** Every `PanResponder` config built, and each drag-wrapped `Animated.View`'s props by testID. */
  pans: [] as Array<{ config: any; handlers: any }>,
  /** The sheet's root box's props — where the drag's responder is spread. */
  sheetRoot: null as null | Record<string, any>,
  animated: {} as Record<string, any>,
  /** The subtask list's native drop zone, and each native row's props by the task it wraps. */
  zone: null as null | Record<string, any>,
  dragRows: new Map<number, Record<string, any>>(),
  /** Each `TaskRow`'s props by card id — its `onPressOut` is the drag's let-go. */
  rows: new Map<number, Record<string, any>>(),
  /** The live notices: what the drawer asked to join, and the lines/`say` it is handed. */
  liveAt: undefined as unknown,
  livePeople: undefined as unknown,
  live: { typingLine: '', editingLine: '', say: vi.fn() },
  /** The online read the Activity feed makes: none by default, so a bare task draws no Activity. */
  transport: null as unknown,
  offline: false,
}));
// react-native-web under @piju/ui: `@react-navigation/native` reads Linking, BackHandler and I18nManager.
vi.mock('react-native', async () => { const web: any = await import('react-native-web' as string); const ui: any = await import('@piju/ui'); return { ...web, ...ui,
  // Captured for P1b: `@piju/ui`'s web Pressable drops `accessibilityRole`, so the toggle's own props are read here.
  Pressable: (props: any) => { if (props.testID === 'task-drawer-completion-toggle') held.toggleProps = props; return React.createElement(ui.Pressable, props); },
  // Captured for the subtask drag: its root responder's config, and each row's measured box.
  PanResponder: { create: (config: any) => { const made = web.PanResponder.create(config); held.pans.push({ config, handlers: made.panHandlers }); return made; } },
  Animated: { ...web.Animated, View: React.forwardRef((props: any, ref) => {
    if (props.testID) held.animated[props.testID] = props;

    return React.createElement(web.Animated.View, { ...props, ref });
  }) },
  Platform: { OS: 'ios', select: (options: Record<string, unknown>) => options.ios ?? options.default },
  AccessibilityInfo: { announceForAccessibility: held.announce },
  KeyboardAvoidingView: ({ children, ...props }: { children: React.ReactNode }) => { held.sheetRoot = props; return <div>{children}</div>; },
  TextInput: ({ value, onChangeText, onBlur, onFocus, testID, editable, placeholder, autoFocus }: { value: string; onChangeText: (value: string) => void; onBlur: () => void; onFocus?: () => void; testID: string; editable?: boolean; placeholder?: string; autoFocus?: boolean }) => <textarea data-testid={testID} placeholder={placeholder} data-autofocus={autoFocus ? 'yes' : 'no'} value={value} disabled={editable === false} onChange={e => onChangeText(e.target.value)} onBlur={onBlur} onFocus={onFocus} />,
  // ⚠️ HELD, NOT DISCARDED — a test fires these itself to move the bottom
  // bar's padding, the way a real keyboard event would.
  Keyboard: { addListener: (event: string, fn: () => void) => { held.keyboardListeners[event] = fn; return { remove: () => {} }; } },
}; });
// iOS's `drag-menu` module, stood in: the native row and the list's drop zone, as their props.
vi.mock('../../../modules/drag-menu', () => ({
  DragMenuRow: (props: any) => { held.dragRows.set(props.children.props.card.id, props); return <div>{props.children}</div>; },
  DropZone: (props: any) => { held.zone = props; return <div>{props.children}</div>; },
}));
vi.mock('../state', () => ({
  useApp: () => ({ transport: held.transport, offline: held.offline, db: held.db, today: '2026-09-21', locale: held.locale, touch: held.touch, baseUrl: 'https://where-this-build-signs-in.test', serverUrl: 'https://piju.test', pairing: held.pairing, manyWorkspaces: held.manyWorkspaces }),
  useView: (read: (arg: unknown) => unknown, deps?: unknown[]) => {
    const source = read.toString();

    if (source.includes('drawer')) {
      held.drawerRead = read as never; held.drawerDeps = deps ?? [];

      return held.loaded ?? { task: held.view, real: null };
    }

    if (source.includes('attachedTo')) return held.files;
    // Fix round item 5: `undefined` while `useView`'s own real read is still
    // in flight — `held.boardPeopleLoading` stands in for that race, distinct
    // from `held.boardPeople` staying `null` (a resolved "no scope", the
    // pre-existing case just below).
    if (source.includes('storedPeople') && source.includes('spaceId')) {
      return held.boardPeopleLoading ? undefined : (held.boardPeople ?? held.people);
    }
    if (source.includes('storedPeople')) return held.people;
    if (source.includes('.sections')) return held.sections;
    // D3/D4: the board's existing labels, a subtask's real sibling order, and
    // the home board's custom fields — each defaults to empty, like every
    // other read this mock does not otherwise recognise.
    if (source.includes('from labels')) return held.boardLabels;
    if (source.includes('subtaskOrder')) return held.subtaskOrder;
    if (source.includes('taskFields')) return held.taskFields;
    if (source.includes('from tasks')) return held.dependencyCandidates;

    return [];
  },
}));
vi.mock('@piju/core/view/drawer', async (original) => ({
  ...await original<object>(),
  drawer: held.drawer,
  // D4: a subtask's real sibling rank and a board's custom fields — neither
  // feature this suite exercises, so an empty answer is enough to keep every
  // OTHER test (which never asked for either) from crashing on `undefined`.
  subtaskOrder: vi.fn(async () => []),
  taskFields: vi.fn(async () => []),
}));
vi.mock('@piju/core/store/store', async (original) => ({ ...await original<object>(), realIdFor: held.realIdFor }));
// D4: the dependency-add cycle guard's own two reads — this suite's fake
// `app.db` (`{}`) has no `.all` for them to call. `null` from `dependencyWalk`
// is "cannot say", which lets the write through unrefused, same as an old
// server that never sent `space_roles` reads elsewhere in this file.
vi.mock('@piju/core/store/apply', async (original) => ({
  // L3 (fix round): `null` now REFUSES (a walk that could not verify is not
  // safe, matching the desktop's own guard) — an empty `Set` is "no upstream
  // at all", the ordinary case every add-a-dependency test wants.
  ...await original<object>(), dependencyWalk: vi.fn(async () => new Set()),
}));
vi.mock('@piju/core/actions/write', () => ({
  editTask: held.edit, createTask: held.create, assignTask: vi.fn(), completeTask: vi.fn(), reopenTask: vi.fn(),
  sayOnTask: held.comment, scheduleTask: vi.fn(), setReminders: held.setReminders, removeAttachment: held.removed,
  // D3/D4: this suite does not drive labels, followers, dependencies, comment
  // edit/delete or custom fields — stubbed only so DrawerSheet's own import
  // of them does not leave the giant existing suite calling `undefined`.
  followTask: vi.fn(async () => ({ seq: 1 })), setTaskFollower: vi.fn(async () => ({ seq: 1 })),
  dependOn: vi.fn(async () => ({ seq: 1 })), editComment: vi.fn(async () => ({ seq: 1 })),
  deleteComment: vi.fn(async () => ({ seq: 1 })), setTaskField: vi.fn(async () => ({ seq: 1 })),
  setTaskLabels: vi.fn(async () => ({ seq: 1 })), moveTask: vi.fn(async () => ({ seq: 1 })),
  // A2/E: repeat, approve and the Time section's own delete and clock —
  // stubbed the same way the row above already is.
  repeatTask: held.repeatTask, approveTask: held.approveTask, deleteTimeEntry: held.deleteTimeEntry,
  settleRun: vi.fn(async () => 0),
}));
// A2/E: the REAL `useFocusTimer` polls `storedFocusRun`/`reconcileRun` every
// second against `app.db`, which this suite's own `useApp` answers with `{}`
// — a real hook here would leave a live `setInterval` and a rejected promise
// behind every one of this file's fifty-odd mounts. Stubbed to "no run",
// `MoreMenu`'s own reason for a fake `@expo/ui/swift-ui`.
vi.mock('../focus-timer', () => ({ useFocusTimer: () => ({ running: null, owner: null }) }));
// R2p: `reminder-notify` reaches `expo-notifications` and the exact-alarms
// native module — stood in wholesale, the same reason `@expo/ui/swift-ui` is
// below: no native module behind either under vitest.
vi.mock('../reminder-notify', () => ({
  reminderEnvironment: async () => ({ note: held.reminderNote, zone: 'UTC', allDayHour: 9 }),
  openReminderSettings: (note: string) => { held.reminderOpened.push(note); },
}));
// Fix round: `useNotice`/`NoticeBanner`/`NoticeContext`/`useNoticeHost` are
// the REAL ones (spread from the actual module) — the drawer's own follow
// notice now goes through B1's shared context rather than local state, and
// the test proving it needs a live context to read back, same as `Wrapped`
// below provides.
vi.mock('../parts', async (original) => ({
  ...await original<object>(),
  Button: ({ label, onPress }: any) => <button onClick={onPress}>{label}</button>,
  // ⚠️ A REAL BUTTON, NOT `null`. Priority and reminder are drawn as chips
  // now that they share one row — a test opening their pickers has to press
  // one, which a mock rendering nothing cannot be. `testID` carried through:
  // the second layout round's own chip row is found by it (`task-drawer-chip-*`).
  Chip: ({ label, onPress, testID }: any) => <button data-testid={testID} onClick={onPress}>{label}</button>,
  GhostChip: ({ label, onPress }: any) => <button onClick={onPress}>{`+ ${label}`}</button>,
  SendButton: ({ label, enabled, onPress }: { label: string; enabled: boolean; onPress: () => void }) =>
    <button data-testid="task-drawer-say-send" disabled={!enabled} onClick={onPress}>{label}</button>,
  useDone: () => held.done,
  DoneBanner: () => null,
}));
vi.mock('../icons', () => ({ Glyph: ({ name }: { name: string }) => <i data-glyph={name} />, ICON: {} }));
// Fix round: the drawer's own ⋯ is `MoreMenu` now — a real import pulls in
// `@expo/ui/swift-ui`, which throws under jsdom (`__DEV__ is not defined`)
// with no native module behind it. Stood in exactly as `MoreMenu.test.tsx`
// does; this suite never runs the iOS branch (Platform.OS is not 'ios' here).
vi.mock('@expo/ui/swift-ui', () => ({
  Host: ({ children, testID }: { children: React.ReactNode; testID?: string }) => <div data-testid={testID ?? 'swift-host'}>{children}</div>,
  Menu: ({ label, children }: { label: React.ReactNode; children: React.ReactNode }) => <div data-testid="swift-menu">{label}{children}</div>,
  Section: ({ title, children }: { title?: string; children: React.ReactNode }) => <section aria-label={title}>{children}</section>,
  Button: ({ label, onPress, children }: { label?: string; onPress?: () => void; children?: React.ReactNode }) => <button onClick={onPress}>{label}{children}</button>,
  Toggle: ({ label, isOn, onIsOnChange }: { label?: string; isOn?: boolean; onIsOnChange?: (on: boolean) => void }) => <button aria-pressed={isOn} onClick={() => onIsOnChange?.(true)}>{label}</button>,
  Text: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
  Image: () => null,
  RNHostView: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@expo/ui/swift-ui/modifiers', () => {
  const mod = (m: string) => (v?: unknown) => ({ m, v });

  return {
    accessibilityLabel: mod('a11y'), buttonStyle: mod('buttonStyle'), disabled: mod('disabled'), frame: mod('frame'),
    menuIndicator: mod('menuIndicator'), menuOrder: mod('menuOrder'), menuStyle: mod('menuStyle'), glassEffect: mod('glassEffect'),
  };
});
// Fix round: `../parts` is now spread from its real module (for `useNotice`/
// `NoticeBanner`), which pulls in `Chrome` — its own native material ladder,
// `surface.test.tsx`'s to prove — so this stands in with a plain wrapper.
vi.mock('../surface', () => ({
  RAIL_CLEARANCE: 0,
  Chrome: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useMaterial: () => ({}),
}));
vi.mock('../theme', () => ({
  colour: {}, radius: {}, space: {}, text: {},
  // Plain stand-in; only the personal-note tints name a colour, so a test can see them.
  themed: () => new Proxy({}, { get: (_, key) => (String(key).endsWith('Personal') ? { backgroundColor: 'rgb(1, 2, 3)' } : undefined) }), priorityStripe: (one: string) => (one === 'urgent' ? 'red' : null),
  // `MoreMenu`'s own iOS branch — this suite's `Platform.OS` is 'ios' (below).
  activeScheme: () => 'light',
  muteColour: (hex: string | null) => hex,
}));
vi.mock('../platform', () => ({
  deviceRandomBytes: vi.fn(), deviceFileFetcher: vi.fn(), deviceFileText: held.text, shareDeviceFile: held.share,
  cachePersonPhoto: held.cachePersonPhoto,
}));
vi.mock('../attach', () => ({ attach: vi.fn(), attachForComment: held.upload, commentFile: (file: { name: string }) => ({ file, key: `key-${file.name}` }), pickDocument: vi.fn(), pickMedia: vi.fn() }));
vi.mock('../haptics', () => ({ knock: held.knock }));
vi.mock('../SharedTokens', () => ({ SharedTokens: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
// react-native-webview ships untranspiled RN source, which this runner does not
// transform — and a PDF preview is not what these tests are about.
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }) }));
vi.mock('react-native-webview', () => ({ WebView: () => null }));
// ⚠️ THE WEB VIEW, AS ITS PROPS: a textarea that speaks the bridge's native
// half — `input` on typing, `commit` then `blur` on leaving, `seeded` once
// mounted, and a `flush` that answers what the box says.
vi.mock('../editor/RichEditorView', () => ({
  belowFloor: () => held.floor,
  RichEditorView: React.forwardRef((props: Record<string, any>, ref: React.Ref<{ flush(): Promise<string | null>; blur(): void; clear(): void; focus(): void; command(what: string): void }>) => {
    held.rich = props;
    const [text, setText] = React.useState<string>(props.draft ?? (held.spell ? held.spell(props.stored) : props.stored));
    const now = React.useRef(text);
    now.current = text;
    const box = React.useRef<HTMLTextAreaElement | null>(null);
    React.useImperativeHandle(ref, () => ({
      flush: async () => { await held.flushGate?.(); return held.flushed === undefined ? now.current : held.flushed; },
      // The page's own blur: its `focusout` commits, then says `blur`.
      blur: () => { props.onCommit(now.current); props.onBlur(); },
      // `fill(box, '', '', true)`, native's own `clear`: a commit of ''.
      clear: () => { setText(''); now.current = ''; props.onCommit(''); },
      focus: () => box.current?.focus(),
      command: (what: string) => { held.commands.push(what); },
    }));
    // `seeded` always calls `focusBox()`, native side — the box the reader
    // tapped (or the bottom bar revealed) comes up with the keyboard already.
    React.useEffect(() => { props.onSeeded(held.spell ? held.spell(props.stored) : props.stored); box.current?.focus(); }, []);

    return <textarea ref={box} data-testid={props.kind === 'description' ? 'task-drawer-description' : 'task-drawer-say'} value={text}
      onFocus={() => props.onFocus()}
      onChange={(e) => { setText(e.target.value); props.onInput(e.target.value); }}
      onBlur={() => { props.onCommit(now.current); props.onBlur(); }} />;
  }),
}));
vi.mock('../Prose', () => ({
  Prose: (props: { source: string; onToggleTask?: (index: number) => void }) => {
    held.prose = props;

    return null;
  },
}));
// D24 (S3): Add subtask opens Capture over this drawer instead of an inline
// composer — `Composer` is no longer imported by `DrawerSheet.tsx`.
vi.mock('../sheets/CaptureSheet', () => ({ openCapture: vi.fn() }));
vi.mock('../TaskRow', () => ({
  TaskRow: ({ card, onToggle, onOpen, onLongPress, bare, ...rest }: { card: { id: number }; onToggle?: () => void; onOpen?: () => void; onLongPress?: (at: unknown) => void; bare?: boolean; onPressOut?: () => void }) => <>
    {void held.rows.set(card.id, { onLongPress, ...rest })}
    {onToggle ? <button data-testid={`task-row-toggle-${card.id}`} onClick={onToggle}>toggle</button> : null}
    {onOpen ? <button data-testid={`task-row-open-${card.id}`} data-bare={bare ? 'yes' : 'no'} onClick={onOpen}>open</button> : null}
    {/* OWNER FIX ROUND: the subtask's own long press — the ONE way its ⋯ (real `TaskActions`, `move` prop and all) opens now. */}
    {onLongPress ? <button data-testid={`task-row-hold-${card.id}`} onClick={() => onLongPress({ x: 10, y: 20 })}>hold</button> : null}
  </>,
}));
// iOS with the native hold built in: the sub-task rows carry no JS long press.
vi.mock('../TaskHold', () => ({ get NATIVE_HOLD() { return held.native; } }));
vi.mock('../TaskActions', () => ({
  TaskActions: (props: typeof held.actions[number]) => {
    held.actions.push(props);

    return null;
  },
  // Whole-round review: the drawer's own ⋯ is `MoreMenu` now, this hook's own
  // dedicated call — captured into `held.more`, NEVER `held.actions`. Unlike
  // the old `<TaskActions acting=… />`, this call is UNCONDITIONAL (it feeds
  // `MoreMenu` on every render, not only after a press), so sharing
  // `held.actions` would push on every keystroke and break every assertion
  // that counts entries or reads "the last press".
  useTaskActionGroups: (props: typeof held.actions[number]) => {
    // The drawer's own ⋯ carries `drawer`; a sub-task row's native hold menu
    // (`SubtaskHold`) does not, and is kept per row.
    if ((props as { drawer?: unknown }).drawer === undefined) held.holds.set(props.card.id, props); else held.more = props;
    // A real hook, as the real one has many: a call site below an early
    // return must fail here the way it failed on the Pixel.
    React.useRef(null);

    // ⚠️ EMPTY GROUPS, ON PURPOSE. Every test below reads the hook's INPUT —
    // `held.more!.card`/`.at`/`.drawer`/`.onMade` — the same shape
    // `<TaskActions>`'s own mock captures; none exercises `MoreMenu`'s real
    // rendering, which `MoreMenu.test.tsx` already owns.
    return { groups: [], asking: null, render: () => null };
  },
}));
vi.mock('../TaskAttachments', () => ({ TaskAttachments: ({ files, notice, onOpen, onHold, fold }: any) => <div data-testid="attachments" data-fold={String(fold === true)}>
  {(files ?? []).map((file: any) => <span key={file.id}>
    <button data-testid={`open-${file.id}`} onClick={() => onOpen?.(file)}>{file.name}</button>
    {/* The hold is a real long press on a device; here it is the callback the
        row is handed, which is the only part this file owns. */}
    <button data-testid={`hold-${file.id}`} onClick={() => onHold?.(file, { x: 120, y: 340 })}>hold</button>
  </span>)}
  {notice ? <span data-testid={`notice-${notice.kind}`}>{notice.message}</span> : null}
</div> }));
vi.mock('../task-attachment-open', () => ({ fetchAttachment: held.open }));
vi.mock('../live/useTaskPresence', () => ({ useTaskPresence: (at: unknown, people: unknown) => { held.liveAt = at; held.livePeople = people; return held.live; } }));
vi.mock('../TaskComments', () => ({ TaskComments: (props: Record<string, any>) => { held.thread = props; return null; } }));
vi.mock('../sheets/WhenSheet', () => ({ WhenSheet: () => <div data-testid="when-sheet" />, DAY_HEIGHT: 44 }));
// ⚠️ MOCKED FOR ITS IMPORTS, NOT ONLY ITS OUTPUT. `ContextMenu` draws on
// `../surface`, which reaches expo-blur and through it expo-modules-core, and
// that reads `__DEV__` at import time — undefined under vitest, so the whole
// suite fails to load rather than failing a test.
vi.mock('../sheets/ContextMenu', () => ({
  ContextMenu: (props: {
    groups: Array<{ key: string; items: Array<{ key: string; label: string; danger?: boolean; onPress: () => void }> }>;
  }) => {
    held.menus.push(props);

    return null;
  },
  ChoiceMenu: (props: typeof held.choices[number]) => {
    held.choices.push(props);

    return null;
  },
  pointOf: (event?: { nativeEvent?: { pageX?: number; pageY?: number } }) => ({ x: event?.nativeEvent?.pageX ?? 0, y: event?.nativeEvent?.pageY ?? 0 }),
  CORNER: { x: 0, y: 0 },
}));
// Captured rather than drawn: the removal confirmation is the one ChoiceSheet
// left here, and what these tests are about is that it was raised.
vi.mock('../sheets/ChoiceSheet', () => ({
  ChoiceSheet: (props: { title: string; choices: Array<{ value: string; label: string }>; onChoose: (value: string) => void }) => {
    held.sheets.push(props);

    return null;
  },
}));
import { DrawerSheet } from '../sheets/DrawerSheet';
import { NoticeContext, useNoticeHost } from '../parts';

/** Fix round: a real `NoticeContext.Provider` — `Shell.tsx`'s own, in miniature — for the one test that reads the follow notice back. */
function WithNotice({ children }: { children: React.ReactNode }): React.ReactElement {
  const host = useNoticeHost();

  return <NoticeContext.Provider value={host}>{children}</NoticeContext.Provider>;
}

/** Item 11: a sibling of `DrawerSheet`, so it reads `WithNotice`'s OUTER (Shell-standin) context rather than the drawer's own re-wrapped one. */
function OuterNoticeProbe(): React.ReactElement {
  const { message } = React.useContext(NoticeContext);

  return <div data-testid="outer-notice">{message ?? ''}</div>;
}
import { openCapture } from '../sheets/CaptureSheet';
import { CommonActions, NavigationContainer, StackActions, useRoute } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { nav, useSheetRoute } from '../sheets/host';
import { FilePreviewSheetRoute } from '../sheets/FilePreviewSheet';

/**
 * ⚠️ EVERY DRAWER HERE IS A ROUTE (D21), over a `home` route so a back has
 * somewhere to go, on the thin navigators (`navigators.tsx`) with the REAL
 * router — and its pickers are the root-stack routes they open. When is a
 * marker; the removal confirm is captured into `held.sheets`; the preview is
 * the real route.
 */
const Root = createNativeStackNavigator();
function WhenStub(): React.ReactElement {
  const { props } = useSheetRoute<{
    value: { start_date?: string | null; due_date: string | null; repeat?: unknown };
    onRepeat?: (rule: unknown) => void | Promise<unknown>;
    onClose: () => void;
  }>();
  held.whenProps = props ?? null;

  return <div data-testid="when-sheet" />;
}
function ChoiceStub(): null {
  const { props, settle } = useSheetRoute<{ title: string; choices: Array<{ value: string; label: string }>; onChoose: (value: string) => void; onClose: () => void }>();

  React.useEffect(() => { if (props) held.sheets.push({ ...props, onChoose: (value) => settle(() => props.onChoose(value)) }); }, []);

  return null;
}
function EditorStub(): null { const params = useRoute().params; React.useEffect(() => { held.editorParams.push(params); }, []); return null; }
function AccessStub(): React.ReactElement {
  const { props, settle } = useSheetRoute<NonNullable<typeof held.accessProps>>();
  held.accessProps = props ?? null;

  return (
    <div data-testid="access-sheet">
      {props ? <button data-testid="access-sheet-add" onClick={() => settle(props.onAddToSpace)}>add</button> : null}
    </div>
  );
}
/** One tap on the Following control opens the panel; answers what it offers, by act. */
function openFollowing(): Record<string, () => void> {
  fireEvent.click(screen.getByTestId('task-drawer-following'));
  const following = held.accessProps?.following;

  return {
    ...(following && following.on !== null ? { follow: () => following.onToggle(!following.on) } : {}),
    ...(following?.onAdd ? { 'add-follower': following.onAdd } : {}),
    access: () => {},
  };
}
function pressFollowing(key: string): void {
  const run = openFollowing()[key];

  act(() => run());
}
function Routed({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <NavigationContainer ref={nav} initialState={{ index: 1, routes: [{ name: 'home' }, { name: 'task' }] }}>
      <Root.Navigator>
        <Root.Screen name="home">{() => null}</Root.Screen>
        <Root.Screen name="task">{() => children}</Root.Screen>
        <Root.Screen name="whenSheet" component={WhenStub} />
        <Root.Screen name="choiceSheet" component={ChoiceStub} />
        <Root.Screen name="filePreview" component={FilePreviewSheetRoute} />
        <Root.Screen name="descriptionEditor" component={EditorStub} />
        <Root.Screen name="accessSheet" component={AccessStub} />
      </Root.Navigator>
    </NavigationContainer>
  );
}
const render = (ui: React.ReactElement) => mount(ui, { wrapper: Routed });
import { scheduleLabels, reminderNames } from '@piju/ui/schedule-labels';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { mineLabels } from '@piju/ui/mine-labels';
import { taskRowLabels } from '@piju/ui/task-row-labels';
import {
  completeTask, dependOn, editComment, deleteComment, followTask, moveTask, setTaskField, setTaskFollower, setTaskLabels,
} from '@piju/core/actions/write';
import { dependencyWalk } from '@piju/core/store/apply';
import { strings } from '../strings';
import { AttachmentError } from '@piju/core/wire/attachments';
import type { AttachedFile } from '@piju/core/view/notes';
import { attach, pickDocument, pickMedia } from '../attach';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { taskDetailStrings } from '@piju/ui/generated/task-detail';
const extra = (key: string) => taskDetailStrings.en![key]!;
afterEach(cleanup);
beforeEach(() => {
  held.edit.mockReset(); held.touch.mockReset();
  held.open.mockReset(); held.open.mockResolvedValue('file:///cache/opened-attachments/brief.pdf');
  held.share.mockReset(); held.share.mockResolvedValue(undefined);
  held.text.mockReset(); held.text.mockResolvedValue('plain words');
  held.removed.mockReset(); held.removed.mockResolvedValue({ seq: 1 });
  held.comment.mockReset(); held.comment.mockResolvedValue({ seq: 1 });
  held.repeatTask.mockReset(); held.repeatTask.mockResolvedValue({ seq: 1 });
  held.setReminders.mockReset(); held.setReminders.mockResolvedValue({ seq: 1 });
  held.reminderNote = null; held.reminderOpened = [];
  held.approveTask.mockReset(); held.approveTask.mockResolvedValue({ seq: 1 });
  held.deleteTimeEntry.mockReset(); held.deleteTimeEntry.mockResolvedValue({ seq: 1 });
  held.files = [];
  held.boardLabels = [];
  held.subtaskOrder = [];
  held.taskFields = [];
  held.dependencyCandidates = [];
  held.whenProps = null;
  held.accessProps = null;
  held.knock.mockReset();
  held.sheets = [];
  held.menus = [];
  held.actions = [];
  held.holds.clear();
  held.choices = [];
  held.prose = null;
  held.locale = 'en';
  held.manyWorkspaces = false;
  held.loaded = null;
  held.drawer.mockReset(); held.realIdFor.mockReset(); held.done.mockReset();
  held.sections = [{ id: 1, name: 'To do' }];
  held.keyboardListeners = {};
  held.rich = null; held.spell = null; held.flushed = undefined; held.flushGate = null; held.floor = false; held.editorParams = [];
  held.pairing = { baseUrl: 'https://piju.test', token: 'device-token' };
  held.announce.mockReset();
  held.liveAt = undefined; held.livePeople = undefined; held.live = { typingLine: '', editingLine: '', say: vi.fn() };
  held.people = []; held.boardPeople = null; held.boardPeopleLoading = false; held.commands = []; held.thread = null;
  held.transport = null; held.offline = false;
  held.cachePersonPhoto.mockReset(); held.cachePersonPhoto.mockResolvedValue(null);
  held.upload.mockReset(); held.upload.mockResolvedValue([]);
  held.native = true; held.pans = []; held.sheetRoot = null; held.animated = {}; held.zone = null; held.dragRows.clear(); held.rows.clear();
  vi.mocked(attach).mockReset();
  vi.mocked(pickMedia).mockReset();
  vi.mocked(pickDocument).mockReset();
  held.view = { card: { id: 12, tenantId: 7, title: 'Original', spaceId: 1, priority: 'medium', assignee: null, labels: [] },
    description: null, when: null, schedule: '', reminderOffsetMinutes: null, homeSpaceName: null, homeSectionName: null,
    alsoOn: [], subtasks: [], comments: [], heldSince: null, offered: [], waitingFor: [], waitingOnThis: [] } as unknown as Drawer;
});
it('keeps the title after a failed close, then saves it durably on retry', async () => {
  held.edit.mockRejectedValueOnce(new Error('disk full')).mockResolvedValueOnce(undefined);
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  fireEvent.change(screen.getByTestId('task-drawer-title'), { target: { value: 'Changed' } });
  // OWNER REDESIGN (item 1): no back/close button any more — the native
  // gesture is `nav.goBack()` here, same as every D22 test below.
  await act(async () => { nav.goBack(); });
  expect(screen.getByText(scheduleLabels('en').saveFailed)).toBeTruthy();
  expect((screen.getByTestId('task-drawer-title') as HTMLTextAreaElement).value).toBe('Changed');
  expect(nav.getRootState()!.routes.map((one) => one.name)).toEqual(['home', 'task']);
  await act(async () => { nav.goBack(); });
  expect(held.edit).toHaveBeenLastCalledWith({}, 7, 12, { title: 'Changed' });
  expect(screen.queryByTestId('task-drawer-title')).toBeNull();
});

it('clean fields follow a refreshed projection without writing stale prose on close', async () => {
  const view = render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  held.view = { ...held.view!, card: { ...held.view!.card, title: 'Synced title' }, description: 'Synced prose' };
  view.rerender(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  expect((screen.getByTestId('task-drawer-title') as HTMLTextAreaElement).value).toBe('Synced title');
  await act(async () => { nav.goBack(); });
  expect(held.edit).not.toHaveBeenCalled();
  expect(screen.queryByTestId('task-drawer-title')).toBeNull();
});
// ⚠️ THE PIXEL CRASH: the ⋯ menu's hook sat below the `!view` early return,
// so the render that first had a task threw "Rendered more hooks than during
// the previous render". Every other test here mounts with the task already held.
it('opens loading, then draws the task once it arrives', async () => {
  const task = held.view; held.view = null;
  const close = vi.fn(); const view = render(<DrawerSheet tenantId={7} taskId={12} onClose={close} />);
  held.view = task;
  await act(async () => view.rerender(<DrawerSheet tenantId={7} taskId={12} onClose={close} />));
  expect((screen.getByTestId('task-drawer-title') as HTMLTextAreaElement).value).toBe('Original');
});
// ⚠️ CLOSES ITSELF, RATHER THAN SHOWING "no longer available" FOREVER — when
// nothing is unsaved. The ⋯ menu's own Delete is the common way this happens:
// the row leaves the local store the moment the command is queued.
it('closes itself once the task it is about leaves the local store, if nothing is unsaved', async () => {
  const close = vi.fn(); const view = render(<DrawerSheet tenantId={7} taskId={12} onClose={close} />);
  held.view = null;
  await act(async () => view.rerender(<DrawerSheet tenantId={7} taskId={12} onClose={close} />));
  expect(held.edit).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledOnce();
});

// ⚠️ BUT NOT OVER A DRAFT: a remote delete mid-sentence keeps the words.
it('keeps a dirty draft on screen, says the task is gone, and closes on the native gesture without saving', async () => {
  held.view = { ...held.view!, description: 'My words' };
  const view = render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  fireEvent.change(screen.getByTestId('task-drawer-title'), { target: { value: 'Draft' } });
  held.view = null;
  await act(async () => view.rerender(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />));

  expect(screen.getByText(taskDetailLabels('en').missingTask)).toBeTruthy();
  expect(screen.getByTestId('task-drawer-gone-title').textContent).toBe('Draft');
  expect(screen.getByTestId('task-drawer-gone-description').textContent).toBe('My words');

  // `view === null`: `usePreventRemove`'s own guard is off (it only holds
  // while there IS a view), so the native gesture pops the route at once,
  // same as it always did over a gone task — no save, nothing held.
  await act(async () => { nav.goBack(); });
  expect(held.edit).not.toHaveBeenCalled();
  expect(screen.queryByTestId('task-drawer-gone-title')).toBeNull();
});

// ⚠️ A TASK MADE ON THIS PHONE IS RENAMED WHEN ITS CREATE SETTLES. The sheet
// follows it by `client_token` rather than closing mid-sentence.
it('follows a task made on this phone to its real id when the create settles, keeping the draft', async () => {
  const local = { ...held.view!, card: { ...held.view!.card, id: -7 }, clientToken: 'tok' } as Drawer;
  const real = { ...local, card: { ...local.card, id: 77 } } as Drawer;
  held.view = local;
  const view = render(<DrawerSheet tenantId={7} taskId={-7} onClose={vi.fn()} />);
  fireEvent.change(screen.getByTestId('task-drawer-title'), { target: { value: 'Draft title' } });

  // The read itself: the old id answers nothing, the token finds the new one.
  held.drawer.mockImplementation(async (_db: unknown, _tenant: number, id: number) => (id === 77 ? real : null));
  held.realIdFor.mockResolvedValue(77);
  await expect(held.drawerRead!({ db: 'db', today: '2026-09-21' })).resolves.toEqual({ task: real, real: 77 });
  expect(held.realIdFor).toHaveBeenCalledWith('db', 7, 'tok');

  held.loaded = { task: real, real: 77 };
  await act(async () => view.rerender(<DrawerSheet tenantId={7} taskId={-7} onClose={vi.fn()} />));

  expect(held.drawerDeps).toEqual([7, 77]);
  expect((screen.getByTestId('task-drawer-title') as HTMLTextAreaElement).value).toBe('Draft title');

  held.edit.mockResolvedValue(undefined);
  await act(async () => { nav.goBack(); });
  expect(held.edit).toHaveBeenLastCalledWith({}, 7, 77, { title: 'Draft title' });
  expect(screen.queryByTestId('task-drawer-title')).toBeNull();
});

// The top-left ✕: the same save-then-close as the gesture.
it('closes through the top-left ✕', async () => {
  const close = vi.fn();
  render(<DrawerSheet tenantId={7} taskId={12} onClose={close} />);
  await act(async () => { fireEvent.click(screen.getByLabelText(taskDetailLabels('en').close, { selector: '[data-testid="task-drawer-dismiss"]' })); });
  expect(close).toHaveBeenCalledOnce();
});
it('closing waits for a blur write and does not submit the same snapshot twice', async () => {
  let finish!: () => void;
  held.edit.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  const input = screen.getByTestId('task-drawer-title');
  fireEvent.change(input, { target: { value: 'Changed' } }); fireEvent.blur(input);
  act(() => { nav.goBack(); });
  expect(held.edit).toHaveBeenCalledOnce();
  expect(screen.getByTestId('task-drawer-title')).toBeTruthy();
  await act(async () => finish());
  expect(held.edit).toHaveBeenCalledOnce();
  expect(screen.queryByTestId('task-drawer-title')).toBeNull();
});
it('closing serializes newer edits behind a pending blur snapshot', async () => {
  let finish!: () => void;
  held.edit.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; })).mockResolvedValue(undefined);
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  const input = screen.getByTestId('task-drawer-title');
  fireEvent.change(input, { target: { value: 'First' } }); fireEvent.blur(input);
  fireEvent.change(input, { target: { value: 'Newer' } }); act(() => { nav.goBack(); });
  expect(held.edit).toHaveBeenCalledOnce();
  await act(async () => finish());
  expect(held.edit.mock.calls.map(call => call[3])).toEqual([{ title: 'First' }, { title: 'Newer' }]);
  expect(screen.queryByTestId('task-drawer-title')).toBeNull();
});
it('a failed pending blur keeps the close draft for explicit retry', async () => {
  let reject!: (error: Error) => void;
  held.edit.mockImplementationOnce(() => new Promise<void>((_, fail) => { reject = fail; })).mockResolvedValue(undefined);
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  const input = screen.getByTestId('task-drawer-title');
  fireEvent.change(input, { target: { value: 'Changed' } }); fireEvent.blur(input); act(() => { nav.goBack(); });
  await act(async () => reject(new Error('disk full')));
  expect(held.edit).toHaveBeenCalledOnce();
  expect(screen.getByTestId('task-drawer-title')).toBeTruthy();
  expect((screen.getByTestId('task-drawer-title') as HTMLTextAreaElement).value).toBe('Changed');
  await act(async () => { nav.goBack(); });
  expect(held.edit).toHaveBeenCalledTimes(2);
  expect(screen.queryByTestId('task-drawer-title')).toBeNull();
});

it('restores the original value if it was retyped while an older save was pending', async () => {
  let finish!: () => void;
  held.edit.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; })).mockResolvedValue(undefined);
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  const input = screen.getByTestId('task-drawer-title');
  fireEvent.change(input, { target: { value: 'First' } }); fireEvent.blur(input);
  fireEvent.change(input, { target: { value: 'Original' } }); fireEvent.blur(input);
  act(() => { nav.goBack(); });
  expect(held.edit).toHaveBeenCalledOnce();
  await act(async () => finish());
  expect(held.edit.mock.calls.map(call => call[3])).toEqual([{ title: 'First' }, { title: 'Original' }]);
  expect(screen.queryByTestId('task-drawer-title')).toBeNull();
});


const FILE: AttachedFile = { id: 4, name: 'brief.pdf', mimeType: 'application/pdf', sizeBytes: 1200, size: '1.2 kB', createdAt: null };

it('opens a file with this phone\'s token, in the workspace the drawer is open in', async () => {
  held.files = [FILE];
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  await act(async () => fireEvent.click(screen.getByTestId('open-4')));

  expect(held.open).toHaveBeenCalledOnce();
  const options = held.open.mock.calls[0][1] as any;
  // The PAIRED server, never the address this build signs in at: a phone
  // paired by QR against another deployment holds a token only that server
  // knows, and the bytes live there too.
  expect(options).toMatchObject({ baseUrl: 'https://piju.test', token: 'device-token', tenantId: 7, file: FILE });
  expect(options.labels.gone).toBe(taskDetailLabels('en').fileGone);
  // The line clears itself once the OS has the file.
  expect(screen.queryByTestId('notice-pending')).toBeNull();
});

// ⚠️ THE APP SHOWS IT. Fetching used to hand the bytes straight to the OS share
// sheet, which meant PiJu could never draw somebody their own attachment.
it('shows the file it fetched, rather than handing it to the OS', async () => {
  held.files = [FILE];
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  // Owner: the drawer's files are folded behind their heading.
  expect(screen.getByTestId('attachments').getAttribute('data-fold')).toBe('true');

  await act(async () => fireEvent.click(screen.getByTestId('open-4')));

  expect(screen.getByTestId('file-preview')).toBeTruthy();
  expect(screen.getAllByText('brief.pdf').length).toBeGreaterThan(0);
  expect(held.share).not.toHaveBeenCalled();
});

it('hands the file to the OS when the preview asks it to', async () => {
  held.files = [FILE];
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  await act(async () => fireEvent.click(screen.getByTestId('open-4')));
  await act(async () => fireEvent.click(screen.getByText(taskDetailLabels('en').shareFile)));

  expect(held.share).toHaveBeenCalledWith('file:///cache/opened-attachments/brief.pdf', 'brief.pdf', 'application/pdf');
});

// ⚠️ QUEUED, WITH THE WORKSPACE. Two workspaces are two id spaces, so an
// attachment 4 in one is not the attachment 4 in the other.
/**
 * ⚠️ THE PREVIEW ASKS BY CLOSING, and the two halves of that are the point. The
 * bin used to sit under Share and confirm itself in place, which put the thing
 * you press most and the thing you cannot undo a thumb's width apart. Now the
 * preview stands down first and the drawer's own sheet asks — never a modal
 * raised over the modal showing the file it is about.
 */
it('closes the preview and asks before it queues a removal', async () => {
  held.files = [{ ...FILE, canDelete: true }];
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  await act(async () => fireEvent.click(screen.getByTestId('open-4')));
  await act(async () => fireEvent.click(screen.getByTestId('file-preview-remove')));

  expect(held.removed).not.toHaveBeenCalled();
  expect(screen.queryByTestId('file-preview')).toBeNull();
  // ⚠️ NOT WHILE THE FULL-SCREEN PREVIEW STILL SLIDES AWAY: iOS would drop it.
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 100)); });
  expect(held.sheets).toHaveLength(0);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 450)); });

  const asked = held.sheets.at(-1)!;

  expect(asked.title).toBe(FILE.name);

  await act(async () => asked.onChoose('remove'));

  expect(held.removed).toHaveBeenCalledWith({}, 7, 4);
});

/**
 * ⚠️ THE HOLD MENU IS THE THIRD WAY IN, and it offers only what the server
 * allows: Share for anybody who can read the file, Remove only where
 * `viewer_can_delete` came back true.
 */
it('offers open, share and remove on a held row, and no remove where removal is refused', async () => {
  held.files = [{ ...FILE, canDelete: true }];
  const { unmount } = render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  await act(async () => fireEvent.click(screen.getByTestId('hold-4')));

  expect(held.menus.at(-1)!.groups[0].items.map((one) => one.key)).toEqual(['open', 'share', 'remove']);
  expect(held.menus.at(-1)!.groups[0].items.find((one) => one.key === 'remove')!.danger).toBe(true);

  await act(async () => held.menus.at(-1)!.groups[0].items.find((one) => one.key === 'share')!.onPress());

  expect(held.share).toHaveBeenCalledWith('file:///cache/opened-attachments/brief.pdf', FILE.name, FILE.mimeType);

  // Open is the row's own tap, offered again where the hold lands.
  await act(async () => held.menus.at(-1)!.groups[0].items.find((one) => one.key === 'open')!.onPress());

  expect(screen.getByTestId('file-preview')).toBeTruthy();

  unmount();
  held.menus = [];
  held.files = [FILE];
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  await act(async () => fireEvent.click(screen.getByTestId('hold-4')));

  expect(held.menus.at(-1)!.groups[0].items.map((one) => one.key)).toEqual(['open', 'share']);
});

it('offers no removal for a file the server did not grant one for', async () => {
  held.files = [FILE];
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  await act(async () => fireEvent.click(screen.getByTestId('open-4')));

  expect(screen.queryByTestId('file-preview-remove')).toBeNull();
});

// ⚠️ ONE AT A TIME: the device sweeps its cache directory on the way in, so a
// second open started under the first would delete the file that one is
// writing — and two attachments called `scan.pdf` would then share a path.
it('ignores a second press while the first open is still in flight', async () => {
  held.files = [FILE, { ...FILE, id: 5, name: 'clip.mov' }];
  let finish!: () => void;
  held.open.mockImplementation(() => new Promise<string>(resolve => { finish = () => resolve('file:///cache/brief.pdf'); }));
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  act(() => { fireEvent.click(screen.getByTestId('open-4')); fireEvent.click(screen.getByTestId('open-5')); });

  expect(held.open).toHaveBeenCalledOnce();
  expect(screen.getByTestId('notice-pending').textContent).toBe(taskDetailLabels('en').openingFile);

  await act(async () => { finish(); });
  expect(screen.queryByTestId('notice-pending')).toBeNull();
});

it('prints the sentence the open failed with', async () => {
  held.files = [FILE];
  held.open.mockRejectedValue(new AttachmentError('that file is gone'));
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  await act(async () => fireEvent.click(screen.getByTestId('open-4')));

  expect(screen.getByTestId('notice-error').textContent).toBe('that file is gone');
});

// The fetch is what closing cancels — the share sheet, once the OS holds the
// file, is not this app's to take back.
it('aborts an open the reader walked away from', async () => {
  held.files = [FILE];
  held.open.mockImplementation(() => new Promise<string>(() => {}));
  const view = render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  act(() => { fireEvent.click(screen.getByTestId('open-4')); });
  const { signal } = (held.open.mock.calls[0][1] as any);
  expect(signal.aborted).toBe(false);

  view.unmount();

  expect(signal.aborted).toBe(true);
});

it('the header ⋯ (MoreMenu) opens the same task action groups, for the task the drawer is about', () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-more'));

  expect(held.more!.card).toMatchObject({ id: 12, tenantId: 7 });
  // Measured from the ⋯ button (`MoreMenu`'s own pattern), CORNER while unmeasured — never a press point.
  expect(held.more!.at).toEqual({ x: 0, y: 0 });
});

it('hands its own ⋯ the drawer it is, and opens a task the menu made over it, its own draft kept (D21)', async () => {
  const opened = vi.fn();
  const close = vi.fn();
  render(<DrawerSheet tenantId={7} taskId={12} onClose={close} onOpenTask={opened} />);
  fireEvent.change(screen.getByTestId('task-drawer-title'), { target: { value: 'Retitled' } });

  fireEvent.click(screen.getByTestId('task-drawer-more'));
  expect(held.more!.drawer).toBe(held.view);

  // ⚠️ ANOTHER DRAWER OVER THIS ONE, which stays mounted with its words.
  await act(async () => held.more!.onMade!({ kind: 'task', id: 99 }));
  expect(opened).toHaveBeenCalledWith({ tenantId: 7, id: 99, clientToken: null });
  expect(held.drawerDeps).toEqual([7, 12]);
  expect((screen.getByTestId('task-drawer-title') as HTMLTextAreaElement).value).toBe('Retitled');
  expect(close).not.toHaveBeenCalled();
});

it('saves a dirty draft before an online verb, and refuses the verb when that save fails', async () => {
  held.edit.mockRejectedValueOnce(new Error('disk full'));
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  fireEvent.change(screen.getByTestId('task-drawer-title'), { target: { value: 'Retitled' } });
  fireEvent.click(screen.getByTestId('task-drawer-more'));

  let settled: boolean | undefined;
  await act(async () => { settled = await held.more!.beforeOnline!(); });
  expect(held.edit).toHaveBeenCalledWith({}, 7, 12, { title: 'Retitled' });
  expect(settled).toBe(false);
});

it('closes and opens the space or the note a conversion made', async () => {
  const close = vi.fn();
  const board = vi.fn();
  const note = vi.fn();
  render(<DrawerSheet tenantId={7} taskId={12} onClose={close} onOpenBoard={board} onOpenNote={note} />);
  fireEvent.click(screen.getByTestId('task-drawer-more'));

  await act(async () => held.more!.onMade!({ kind: 'space', id: 8 }));
  expect(close).toHaveBeenCalled();
  expect(board).toHaveBeenCalledWith({ tenantId: 7, spaceId: 8 });

  await act(async () => held.more!.onMade!({ kind: 'note', note: { id: 70 } }));
  expect(note).toHaveBeenCalledWith({ id: 70 });
});

// Second layout round: the ⋯'s own "Add …" rows are gone — every one of them
// is reachable through the chip row, the always-open Subtasks section or the
// pinned comment composer now. Fix round, finding 2 (corrected): one
// exception — attaching to the TASK moved back here, since the pinned bar's
// own paperclip now attaches to the comment instead — so `drawerAdds` carries
// exactly that one row, whatever this device may or may not do.
it('feeds the ⋯ only "Add attachment" — every other Add row is gone', () => {
  const drawerAddsFor = (over: Partial<Drawer>) => {
    held.view = { ...held.view!, ...over };
    render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('task-drawer-more'));
    const keys = held.more!.drawerAdds!.map((one) => one.key);
    cleanup();

    return keys;
  };

  expect(drawerAddsFor({ canEdit: null, canComment: null })).toEqual(['add-attachment']);
  expect(drawerAddsFor({ canEdit: false, canComment: true })).toEqual(['add-attachment']);
  expect(drawerAddsFor({ canEdit: false, canComment: false })).toEqual(['add-attachment']);
});

// Second layout round: the missing-detail chip row replaces those same rows
// — one outlined pill per detail the task does not have yet, gated the same
// way the old "Add …" rows were.
it('the chip row lists only missing details, gated the same way the old Add rows were', () => {
  const chipsFor = (over: Partial<Drawer>) => {
    held.view = { ...held.view!, ...over };
    render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
    const keys = screen.queryAllByTestId(/^task-drawer-chip-/).map((el) => el.getAttribute('data-testid')!.replace('task-drawer-chip-', ''));
    cleanup();

    return keys;
  };

  // Decision 4: with no time entries and nothing running, Start is offered
  // here too (`add-time`) — the Time section itself stays hidden until there
  // is something to show.
  expect(chipsFor({ canEdit: null, canComment: null })).toEqual([
    'add-description', 'add-when', 'add-priority', 'add-notify', 'add-assign', 'add-blocked-by', 'add-blocking', 'add-time',
  ]);
  // Fix round, finding 4: canEdit: false now also drops description/when/
  // priority/assign — a viewer offered them would open a sheet that writes
  // nowhere it is let to — leaving only Notify me (ungated) and, while
  // canComment stays true, Start.
  expect(chipsFor({ canEdit: false, canComment: true })).toEqual(['add-notify', 'add-time']);
  // canComment: false drops Start too (`offerStartElsewhere`'s own gate).
  expect(chipsFor({ canEdit: false, canComment: false })).toEqual(['add-notify']);
});

// OWNER REDESIGN (item 4): clear singular words on the chip row — "Label"
// and "Follower", never the row headings' own plural "Labels"/"Add person"
// (the web/desktop's shared ghost). "Blocked by"/"Blocks" are the SAME
// `waitingFor`/`waitingOnThis` words the dependency sections' own headings
// already read — the lang value changed, not the code.
it('words the chip row Label, Follower, Blocked by and Blocks', () => {
  held.people = [{ id: 9, name: 'Bo', initials: 'B' }];
  held.boardLabels = [{ id: 1, name: 'Ops', color: null }];
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.getByTestId('task-drawer-chip-add-labels').textContent).toBe(taskDetailLabels('en').chipLabel);
  expect(screen.getByTestId('task-drawer-chip-add-labels').textContent).not.toBe(taskDetailLabels('en').labels);
  // P8: the "+ Follower" chip is gone — the Following control's sheet carries it.
  expect(screen.queryByTestId('task-drawer-chip-add-followers')).toBeNull();
  expect(openFollowing()['add-follower']).toBeTypeOf('function');
  expect(screen.getByTestId('task-drawer-chip-add-blocked-by').textContent).toBe('Blocked by');
  expect(screen.getByTestId('task-drawer-chip-add-blocking').textContent).toBe('Blocks');
});

// Fix round, finding 4: `assignee` is the DIRECTORY's resolved person, null
// even for an assigned task once that person leaves — `assignedTo`, the id,
// is the one that says whether anyone is assigned.
it('does not offer the assign chip for a task assigned to someone who left the directory', () => {
  held.view = { ...held.view!, card: { ...held.view!.card, assignedTo: 5, assignee: null } };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.queryByTestId('task-drawer-chip-add-assign')).toBeNull();
});

// Second layout round: each chip does exactly what its old toolbar
// button/ghost offer did — proven one at a time, off the default (bare)
// fixture, which carries every one of these chips at once.
it('each chip in the row runs its own act', async () => {
  held.people = [{ id: 9, name: 'Bo', initials: 'B' }];
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  // Description opens the note editor's own page.
  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-chip-add-description')));
  expect(held.editorParams).toHaveLength(1);
  cleanup();

  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  // When opens the When sheet.
  fireEvent.click(screen.getByTestId('task-drawer-chip-add-when'));
  expect(screen.getByTestId('when-sheet')).toBeTruthy();
  cleanup();

  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  // Priority opens the anchored priority menu, same as the header flag.
  fireEvent.click(screen.getByTestId('task-drawer-chip-add-priority'));
  expect(held.choices.at(-1)!.chosen).toBe('medium');
  cleanup();

  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  // Remind me opens the reminders panel.
  expect(screen.getByTestId('task-drawer-chip-add-notify').textContent).toBe(mobileLabels('en').remindMe);
  fireEvent.click(screen.getByTestId('task-drawer-chip-add-notify'));
  expect(screen.getByTestId('task-drawer-reminders-panel')).toBeTruthy();
  cleanup();

  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  // Assign opens the assignee picker, Nobody first.
  fireEvent.click(screen.getByTestId('task-drawer-chip-add-assign'));
  expect(held.choices.at(-1)!.choices).toContainEqual({ value: -1, label: strings.nobody });
  cleanup();

  held.boardLabels = [{ id: 5, name: 'Ops', color: null }];
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  // Labels opens the label picker.
  fireEvent.click(screen.getByTestId('task-drawer-chip-add-labels'));
  expect(held.choices.at(-1)!.choices).toEqual([{ value: 5, label: 'Ops' }]);
  cleanup();

  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  // Followers opens the add-person picker, from the Following control's sheet.
  pressFollowing('add-follower');
  expect(held.choices.at(-1)!.choices).toEqual([{ value: 9, label: 'Bo', avatar: { initials: 'B', avatar: null } }]);
  cleanup();

  held.dependencyCandidates = [{ id: 40, title: 'Book the van' }];
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  // Blocked by / Blocking open the dependency picker for their own direction.
  fireEvent.click(screen.getByTestId('task-drawer-chip-add-blocked-by'));
  expect(screen.getByText('Book the van')).toBeTruthy();
  // Time — same `onStartRun` the old bottom-bar/⋯ "add-time" row ran; not
  // exercised further here (this suite never drives `saveFocusRun`/the real
  // clock — see the Time section's own tests for that).
  expect(screen.getByTestId('task-drawer-chip-add-time')).toBeTruthy();
});

it('completes from the status line check and says so to the done banner', async () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-completion-toggle')));

  expect(completeTask).toHaveBeenCalledWith({}, 7, 12);
  expect(held.touch).toHaveBeenCalled();
  // `completedTaskNews` (the real one — this suite spreads `../parts`)
  // normalises a missing `clientToken` to `null`, same as `useDoneHost`'s own `say()`.
  expect(held.done).toHaveBeenCalledWith({ tenantId: 7, id: 12, clientToken: null });
});

it('A2: draws the approval bar instead of the plain check for an approval task, and decides through it', async () => {
  held.view = { ...held.view!, card: { ...held.view!.card, type: 'approval' }, approvalStatus: null, canComplete: true } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.queryByTestId('task-drawer-completion-toggle')).toBeNull();

  await act(async () => fireEvent.click(screen.getByRole('button', { name: extra('approve') })));

  expect(held.approveTask).toHaveBeenCalledWith({}, 7, 12, 'approved');
  expect(held.touch).toHaveBeenCalled();
  expect(held.done).toHaveBeenCalled();
});

it('A2: hides the approval bar entirely when this device may not decide — never a disabled one', () => {
  held.view = { ...held.view!, card: { ...held.view!.card, type: 'approval' }, approvalStatus: null, canComplete: false } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.queryByTestId('task-drawer-approval-bar')).toBeNull();
  expect(screen.queryByTestId('task-drawer-completion-toggle')).toBeNull();
});

it('E: lists a task’s time entries and withdraws one through the ✕', async () => {
  held.view = {
    ...held.view!,
    timeEntries: [{ id: 9, minutes: 45, entryDate: '2026-09-05', note: 'call', who: 'Marta Rossi', viewerCanDelete: true }],
  } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.getByTestId('task-drawer-time-entry-9').textContent).toContain('Marta Rossi');

  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-time-entry-9-delete')));

  expect(held.deleteTimeEntry).toHaveBeenCalledWith({}, 7, 9);
  expect(held.touch).toHaveBeenCalled();
});

it('E: an entry this device may not delete carries no ✕', () => {
  held.view = {
    ...held.view!,
    timeEntries: [{ id: 9, minutes: 45, entryDate: '2026-09-05', note: null, who: null, viewerCanDelete: false }],
  } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.queryByTestId('task-drawer-time-entry-9-delete')).toBeNull();
  // No name — an erased account's hours (`user_id` 0) — reads "Former member".
  expect(screen.getByTestId('task-drawer-time-entry-9').textContent).toContain('Former member');
});

// Decision 4: the section only draws once there is something in it — an
// entry, or this task's own run — the same "drawn only with content" rule
// Subtasks/Comments/Attachments already follow; Start stays reachable through
// the ⋯/bar instead (`add-time`, covered by the "gates its Add rows" test).
it('E: hides the Time section with no entries and nothing running, but shows it once an entry lands', () => {
  const view = render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.queryByText(taskDetailLabels('en').timeSection)).toBeNull();

  held.view = {
    ...held.view!,
    timeEntries: [{ id: 9, minutes: 45, entryDate: '2026-09-05', note: null, who: 'Marta Rossi', viewerCanDelete: true }],
  } as unknown as Drawer;
  view.rerender(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.getByText(taskDetailLabels('en').timeSection)).toBeTruthy();
});

it('A2: the When sheet gets the stored rule and writes a change through task.repeat', async () => {
  held.view = {
    ...held.view!, recurrence: { frequency: 'daily', interval: 1, weekdays: '' }, parent: null, canEdit: true,
  } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-chip-add-when'));
  expect(held.whenProps?.value).toMatchObject({ repeat: { frequency: 'daily', interval: 1, weekdays: '' } });

  await act(async () => held.whenProps?.onRepeat?.(null));
  expect(held.repeatTask).toHaveBeenCalledWith({}, 7, 12, null);
  expect(held.touch).toHaveBeenCalled();
});

it('fix round, finding 5: offers no onRepeat for a sub-task, or when this device may not edit', async () => {
  held.view = { ...held.view!, parent: { id: 3, title: 'Parent' } } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-chip-add-when'));
  expect(held.whenProps?.onRepeat).toBeUndefined();
  cleanup();

  held.view = { ...held.view!, parent: null, canEdit: false } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  // Fix round, finding 4: the chip itself is gone for a viewer now (it is an
  // edit). Fix round item 3: the status line's own press over an existing
  // due date is now disabled too — a viewer has no way left to open it.
  expect(screen.queryByTestId('task-drawer-chip-add-when')).toBeNull();
  held.view = { ...held.view!, when: '10 Jan', card: { ...held.view!.card, dueDate: '2099-01-10' } } as unknown as Drawer;
  cleanup();
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-when'));
  expect(screen.queryByTestId('when-sheet')).toBeNull();
});

// Fix round item 3: a viewer (canEdit: false) must not reach the When sheet
// or the priority picker from the date row either — both presses disabled.
// iOS: the add-chip is the label of the system's own menu — a row there writes.
it('writes the priority a native menu row picks', async () => {
  held.edit.mockResolvedValue(undefined);
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  // No day, so no date row and no flag: the add-chip's menu is the one.
  fireEvent.click(screen.getByRole('button', { name: taskRowLabels('en').priorities.high }));

  await waitFor(() => expect(held.edit).toHaveBeenCalledWith({}, 7, 12, { priority: 'high' }));
});

it('disables the date row\'s date and priority presses for a viewer', () => {
  held.view = {
    ...held.view!, canEdit: false, when: '10 Jan', card: { ...held.view!.card, dueDate: '2099-01-10', priority: 'high' },
  } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-when'));
  expect(screen.queryByTestId('when-sheet')).toBeNull();

  fireEvent.click(screen.getByTestId('task-drawer-priority'));
  expect(held.choices).toEqual([]);
});

it('completing a subtask inside the drawer says so to the done banner too', async () => {
  held.view = { ...held.view!, subtasks: [{ id: 30, tenantId: 7, done: false, clientToken: 'local-30' }] } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  await act(async () => fireEvent.click(screen.getByTestId('task-row-toggle-30')));

  expect(completeTask).toHaveBeenCalledWith({}, 7, 30);
  expect(held.done).toHaveBeenCalledWith({ tenantId: 7, id: 30, clientToken: 'local-30' });
});

it('wears the labels the drawer view carries', () => {
  held.view = { ...held.view!, card: { ...held.view!.card, labels: [{ id: 1, name: 'Blocked', color: '#0000ff' }] } };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.getByText('Blocked')).toBeTruthy();
});

// D4: `DependencyList`'s own rule — an editor still needs the ⊕ over an
// empty list, so BOTH headings stay drawn once the reader may add a link;
// only the ROWS come and go with what each list holds.
// OWNER FIX ROUND: neither heading at all with nothing in either list —
// adding one now goes through the chip row (`add-blocked-by`/`add-blocking`,
// tested with the rest of `chips` above), never an always-drawn empty section.
it('draws neither dependency heading with nothing in either list', () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  // Not `queryByText`: the chip row now offers "Blocked by"/"Blocks"
  // as chips (same words, a plain `<button>` in this suite's mock),
  // which a text query cannot tell apart from the heading it never draws.
  expect(screen.queryByRole('heading', { name: taskDetailLabels('en').waitingFor })).toBeNull();
  expect(screen.queryByRole('heading', { name: taskDetailLabels('en').waitingOnThis })).toBeNull();
});

it('the chip for a direction is gone once it has something in it, but the other stays', () => {
  held.view = { ...held.view!, waitingFor: [{ id: 40, title: 'Book the van', done: false }] };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.queryByTestId('task-drawer-chip-add-blocked-by')).toBeNull();
  expect(screen.getByTestId('task-drawer-chip-add-blocking')).toBeTruthy();
});

it('draws a dependency row for the direction that has something in it', () => {
  held.view = {
    ...held.view!,
    waitingFor: [{ id: 1, title: 'Book the van', done: false }],
    waitingOnThis: [],
  };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.getByText(taskDetailLabels('en').waitingFor)).toBeTruthy();
  expect(screen.getByText('Book the van')).toBeTruthy();
});

// ⚠️ 'it' AS WELL AS 'en': an English-only check passes with the lookup deleted.
// OWNER REDESIGN (item 3): the priority control moved off the header onto
// the date row's own trailing end — same anchored picker, `ask('priority', …)`.
it.each(['en', 'it'])('the date row\'s priority flag opens the anchored priority menu, labelled from taskRowLabels (%s)', (locale) => {
  held.locale = locale;
  const rowLabels = taskRowLabels(locale);
  held.view = { ...held.view!, card: { ...held.view!.card, priority: 'high' } };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-priority'));

  expect(held.choices.at(-1)!.chosen).toBe('high');
  expect(held.choices.at(-1)!.choices.map((one) => one.label)).toEqual([
    rowLabels.priorities.low, rowLabels.priorities.medium, rowLabels.priorities.high, rowLabels.priorities.urgent,
  ]);
});

// The date row carries both controls on one line now — the calendar glyph
// opens the When sheet, the flag at its trailing end opens the SAME priority
// picker the old header flag did; either shows the row even alone.
it('carries the date and the priority on one field row, each opening its own picker', () => {
  held.view = {
    ...held.view!, when: '7 Sep', card: { ...held.view!.card, dueDate: '2026-09-07', priority: 'urgent' },
  } as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  const row = screen.getByTestId('task-drawer-field-date');

  expect(row.contains(screen.getByTestId('task-drawer-when'))).toBe(true);
  expect(row.contains(screen.getByTestId('task-drawer-priority'))).toBe(true);
  expect(row.textContent).toContain('7 Sep');
  expect(row.textContent).toContain(taskRowLabels('en').priorities.urgent);

  fireEvent.click(screen.getByTestId('task-drawer-when'));
  expect(screen.getByTestId('when-sheet')).toBeTruthy();
  cleanup();

  held.view = { ...held.view!, when: '7 Sep', card: { ...held.view!.card, dueDate: '2026-09-07', priority: 'urgent' } } as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  fireEvent.click(screen.getByTestId('task-drawer-priority'));
  expect(held.choices.at(-1)!.chosen).toBe('urgent');
});

// Fix round item 2: the date press's accessibility label used to be the
// "Add a date" chip word always — VoiceOver announced "Add a date" over an
// actual due date. It now speaks the date (and lateness) shown on screen,
// and falls back to "Add a date" only for the empty (no-date) chip.
it('gives the date press the date text as its accessibility label, not "Add a date"', () => {
  held.view = {
    ...held.view!, when: '10 Jan', card: { ...held.view!.card, dueDate: '2099-01-10' },
  } as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.getByTestId('task-drawer-when').getAttribute('aria-label')).toBe('10 Jan');
  cleanup();

  // No date yet, but a non-default priority keeps the row (and its empty
  // date chip) on screen — that chip alone still says "Add a date".
  held.view = { ...held.view!, when: null, card: { ...held.view!.card, dueDate: null, priority: 'low' } } as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.getByTestId('task-drawer-when').getAttribute('aria-label')).toBe(taskDetailLabels('en').addWhen);
});

// Todoist rule (item 3): no date and the default ('medium') priority hides
// the whole row — the chip row offers "Date"/priority instead. A priority
// away from the default keeps the row reachable even with no date, so
// nothing the old header flag reached becomes unreachable.
it('hides the date row only when there is neither a date nor an unusual priority', () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  expect(screen.queryByTestId('task-drawer-field-date')).toBeNull();
  cleanup();

  held.view = { ...held.view!, card: { ...held.view!.card, priority: 'low' } };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  expect(screen.getByTestId('task-drawer-field-date')).toBeTruthy();
  // The calendar side still opens the When sheet (there is simply no date
  // text to show yet); only the priority side names anything.
  expect(screen.getByTestId('task-drawer-when').textContent).toBe('');
  expect(screen.getByTestId('task-drawer-priority').textContent).toContain(taskRowLabels('en').priorities.low);
});

// ⚠️ THE DESCRIPTION IS WRITTEN ON ITS OWN PAGE (D4, `descriptionEditor`):
// the drawer draws prose, a tap navigates, and its save/discard rules are that
// screen's own suite. The drawer mounts no web view for it and never waits on it.
it('a tap on the description opens its page with the drawer\'s identity, and mounts no web view here', async () => {
  held.view = { ...held.view!, description: 'Old', clientToken: 'T12' } as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} clientToken="T12" onClose={vi.fn()} />);

  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-description-read')));

  expect(held.editorParams).toEqual([{ tenantId: 7, id: 12, clientToken: 'T12' }]);
  expect(names()).toEqual(['home', 'task', 'descriptionEditor']);
  expect(held.rich).toBeNull();
  expect(screen.queryByTestId('task-drawer-description')).toBeNull();
});

it('a reader who may not edit reads the description; the tap opens nothing', async () => {
  held.view = { ...held.view!, description: 'Old', canEdit: false } as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-description-read')));

  expect(held.editorParams).toEqual([]);
  expect(names()).toEqual(['home', 'task']);
});

// Second layout round: an empty description draws no placeholder LINE any
// more (Todoist rule) — its "Description" chip is the one place a bare task
// offers to write one, and it opens the exact same page.
it('the "Description" chip opens the page too, with nothing yet to show as a placeholder line', async () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  expect(screen.queryByTestId('task-drawer-description-read')).toBeNull();

  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-chip-add-description')));

  expect(held.editorParams).toEqual([{ tenantId: 7, id: 12, clientToken: null }]);
  expect(held.rich).toBeNull();
});

it('a phone-made task opens its page by the real id it adopted, with the token that followed it', async () => {
  const local = { ...held.view!, card: { ...held.view!.card, id: -7 }, clientToken: 'tok' } as Drawer;
  held.view = local;
  const view = render(<DrawerSheet tenantId={7} taskId={-7} onClose={vi.fn()} />);
  held.loaded = { task: { ...local, card: { ...local.card, id: 77 } }, real: 77 };
  await act(async () => view.rerender(<DrawerSheet tenantId={7} taskId={-7} onClose={vi.fn()} />));

  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-chip-add-description')));

  expect(held.editorParams).toEqual([{ tenantId: 7, id: 77, clientToken: 'tok' }]);
});

it('back from the page, the drawer draws the saved description and closes without waiting on it', async () => {
  held.view = { ...held.view!, description: 'Old' };
  const { rerender } = render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-description-read')));
  await act(async () => { nav.goBack(); });
  expect(names()).toEqual(['home', 'task']);

  // The page's Save wrote the store and touched the app: the drawer's read answers the new text.
  held.view = { ...held.view!, description: 'Saved on the page' };
  rerender(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  expect(held.prose!.source).toBe('Saved on the page');

  // Nothing of the description is held here: the drawer goes at once, writing nothing.
  await act(async () => { nav.goBack(); });
  expect(names()).toEqual(['home']);
  expect(held.edit).not.toHaveBeenCalled();
});

it('a second back while the first is still saving waits for it and removes the drawer once (D22)', async () => {
  let finish!: () => void;
  held.edit.mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
  const close = vi.fn();
  render(<DrawerSheet tenantId={7} taskId={12} onClose={close} />);
  fireEvent.change(screen.getByTestId('task-drawer-title'), { target: { value: 'Changed' } });

  act(() => { nav.goBack(); nav.goBack(); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });

  expect(held.edit).toHaveBeenCalledOnce();
  expect(screen.getByTestId('task-drawer-title')).toBeTruthy();
  await act(async () => { finish(); await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(screen.queryByTestId('task-drawer-title')).toBeNull();
  expect(nav.getRootState()!.routes.map((one) => one.name)).toEqual(['home']);
  // ⚠️ THE HELD ACTION IS DISPATCHED, NOT `onClose` — that is the ✕'s own path.
  expect(close).not.toHaveBeenCalled();
});

/**
 * ⚠️ D22: back, Android's back and the iOS swipe (`preventNativeDismiss`) all
 * reach `beforeRemove`. A dirty drawer is held there until the save lands; a
 * refused save keeps it, words and all. Without `usePreventRemove` the route
 * goes at once and nothing is saved.
 */
it('a dirty draft blocks removal until closing() resolves, and a failed save keeps the drawer', async () => {
  let finish!: () => void;
  held.edit.mockRejectedValueOnce(new Error('disk full')).mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  fireEvent.change(screen.getByTestId('task-drawer-title'), { target: { value: 'Changed' } });

  await act(async () => { nav.goBack(); });
  expect(held.edit).toHaveBeenCalledWith({}, 7, 12, { title: 'Changed' });
  expect(screen.getByText(scheduleLabels('en').saveFailed)).toBeTruthy();
  expect((screen.getByTestId('task-drawer-title') as HTMLTextAreaElement).value).toBe('Changed');
  expect(nav.getRootState()!.routes.map((one) => one.name)).toEqual(['home', 'task']);

  await act(async () => { nav.goBack(); });
  expect(held.edit).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId('task-drawer-title')).toBeTruthy();

  await act(async () => { finish(); await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(screen.queryByTestId('task-drawer-title')).toBeNull();
});

it('a clean drawer goes at once, with nothing to save', async () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  await act(async () => { nav.goBack(); });
  expect(held.edit).not.toHaveBeenCalled();
  expect(screen.queryByTestId('task-drawer-title')).toBeNull();
});

it('below the WebView floor the description still opens its page (which has its own plain field); the composer is plain here', async () => {
  held.floor = true;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-chip-add-description')));
  expect(held.editorParams).toEqual([{ tenantId: 7, id: 12, clientToken: null }]);
  expect(screen.queryByTestId('task-drawer-description')).toBeNull();
  expect(held.rich).toBeNull();
});

// ⚠️ ITEM 3: a read-mode tick. `Prose` is mocked to capture its props rather
// than draw anything (see `held.prose` above); calling `onToggleTask` is the
// same call a pressed checklist box makes.
it('a checklist tick in read mode flips the box and writes it straight through, without a dirty draft', async () => {
  held.view = { ...held.view!, description: '- [ ] one' };
  held.edit.mockResolvedValue(undefined);
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(held.prose!.source).toBe('- [ ] one');
  await act(async () => held.prose!.onToggleTask!(0));

  expect(held.edit).toHaveBeenCalledWith({}, 7, 12, { description: '- [x] one' });
  expect(held.touch).toHaveBeenCalled();
  // A dirty draft would block the drawer from closing itself silently once
  // the row leaves the local store — this write must not leave one behind.
  await act(async () => { nav.goBack(); });
  expect(held.edit).toHaveBeenCalledOnce();
});

// Two ticks inside one render: the second must build on the first, not on the render's text.
it('two fast checklist ticks both land', async () => {
  held.view = { ...held.view!, description: '- [ ] one\n- [ ] two' };
  held.edit.mockResolvedValue(undefined);
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  const toggle = held.prose!.onToggleTask!;

  await act(async () => { toggle(0); toggle(1); });

  expect(held.edit).toHaveBeenLastCalledWith({}, 7, 12, { description: '- [x] one\n- [x] two' });
});

// A local task whose create settled before the sheet's first read has no token
// to follow; the sheet says so and waits for the ✕ rather than vanishing.
it('does not close itself over a local task it never read', async () => {
  held.view = null;
  const close = vi.fn();
  render(<DrawerSheet tenantId={7} taskId={-9} onClose={close} />);

  expect(close).not.toHaveBeenCalled();
  expect(screen.getByText(taskDetailLabels('en').missingTask)).toBeTruthy();
});

it('shows the save-failed error when a checklist tick cannot be written', async () => {
  held.view = { ...held.view!, description: '- [ ] one' };
  held.edit.mockRejectedValue(new Error('disk full'));
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  await act(async () => held.prose!.onToggleTask!(0));

  expect(screen.getByText(scheduleLabels('en').saveFailed)).toBeTruthy();
});

// R2p: the reader's own reminders (`my_reminders`), a `ReminderCell`/
// `ReminderPanel` row rather than the old single-offset chip and menu.
it.each(['en', 'it'])('shows the reader’s own reminders, offset chips named from reminderNames (%s)', (locale) => {
  held.locale = locale;
  const named = reminderNames(locale);
  held.view = { ...held.view!, card: { ...held.view!.card, dueDate: '2099-01-10' }, reminders: [{ offset: 30 }] };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.getByText(named(30))).toBeTruthy();
});

it('adding a reminder from the panel queues task.reminders with the whole set', async () => {
  held.view = { ...held.view!, card: { ...held.view!.card, dueDate: '2099-01-10' }, reminders: [{ offset: 30 }] };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByText(`+ ${taskDetailLabels('en').reminderAdd}`));
  fireEvent.click(screen.getByTestId('task-drawer-reminders-panel-offset-60'));

  await waitFor(() => expect(held.setReminders).toHaveBeenCalledWith({}, 7, 12, [{ offset: 30 }, { offset: 60 }]));
  expect(held.touch).toHaveBeenCalled();
});

// Fix round, finding 13: a tap outside the panel closes it, and does not
// also reach whatever row sits under the scrim.
it('closes the reminders panel on a tap outside it, without acting on the row underneath', () => {
  held.view = { ...held.view!, card: { ...held.view!.card, dueDate: '2099-01-10' }, reminders: [{ offset: 30 }] };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByText(`+ ${taskDetailLabels('en').reminderAdd}`));
  expect(screen.getByTestId('task-drawer-reminders-panel')).toBeTruthy();

  fireEvent.click(screen.getByTestId('task-drawer-reminders-scrim'));

  expect(screen.queryByTestId('task-drawer-reminders-panel')).toBeNull();
  // The tap landed on the scrim, not the reminder line it sits over.
  expect(held.setReminders).not.toHaveBeenCalled();
});

it('removing a reminder sends the whole set without it', async () => {
  held.view = { ...held.view!, card: { ...held.view!.card, dueDate: '2099-01-10' }, reminders: [{ offset: 30 }, { offset: 60 }] };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-reminders-remove-0'));

  await waitFor(() => expect(held.setReminders).toHaveBeenCalledWith({}, 7, 12, [{ offset: 60 }]));
});

// Second layout round: with no reminders yet, the Notify me ROW is hidden
// (Todoist rule) — "Notify me" is a chip instead, still ungated on canEdit.
it('a viewer without edit rights still gets the "Notify me" chip — the reader’s own, not gated on canEdit', () => {
  held.view = { ...held.view!, canEdit: false, reminders: [] };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.getByTestId('task-drawer-chip-add-notify')).toBeTruthy();
});

// Second layout round: the chip opens the same panel a first reminder used
// to reveal through the row's own "+ Add" — no separate empty-state control.
it('the "Notify me" chip opens the reminders panel', () => {
  held.view = { ...held.view!, card: { ...held.view!.card, dueDate: '2099-01-10' }, reminders: [] };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-chip-add-notify'));

  expect(screen.getByTestId('task-drawer-reminders-panel')).toBeTruthy();
});

// Fix round finding 10(a): `WhenSheet`'s old past-offset coverage, ported onto
// the drawer's own panel — due today, UTC zone, `allDayHour` 9 from the
// mocked `reminderEnvironment`, so every offset off an all-day due is gone by
// the real clock the test runs under.
it('an already-past reminder offset is aria-disabled in the panel', () => {
  held.view = { ...held.view!, card: { ...held.view!.card, dueDate: '2026-09-21', dueTime: null }, reminders: [] };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-chip-add-notify'));

  expect(screen.getByTestId('task-drawer-reminders-panel-offset-0').getAttribute('aria-disabled')).toBe('true');
});

// Fix round finding 10(b): the permission note, ported off `WhenSheet`'s own
// identical test — shown only once the reader actually holds a reminder
// (`remindersNote`'s own gate), with its Settings button wired to
// `openReminderSettings`.
it('shows the permission note under the reminders, with its Settings button, once the reader holds one', async () => {
  held.reminderNote = 'exact';
  held.view = { ...held.view!, card: { ...held.view!.card, dueDate: '2099-01-10' }, reminders: [{ offset: 30 }] };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  const labels = scheduleLabels('en');

  expect(await screen.findByText(labels.reminderExactOff)).toBeTruthy();
  fireEvent.click(screen.getByText(labels.reminderExactAllow));
  expect(held.reminderOpened).toEqual(['exact']);
});

it('shows no permission note while the reader holds no reminders yet', async () => {
  held.reminderNote = 'exact';
  held.view = { ...held.view!, reminders: [] };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(screen.queryByText(scheduleLabels('en').reminderExactOff)).toBeNull();
});

// Fix round finding 5: an unhandled rejection used to leave the reader with
// no sign the write never happened — the drawer's own `saveFailed` pattern.
it('a rejected setReminders shows the save-failed message', async () => {
  held.setReminders.mockRejectedValueOnce(new Error('offline'));
  held.view = { ...held.view!, card: { ...held.view!.card, dueDate: '2099-01-10' }, reminders: [{ offset: 30 }] };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-reminders-remove-0'));

  expect(await screen.findByText(scheduleLabels('en').saveFailed)).toBeTruthy();
});

// Fix round finding 4: a second ✕ pressed before the first write's re-read
// lands used to compute its "next set" off the same stale list and undo the
// first removal. The drawer now ignores a press while one write is in flight.
it('two quick ✕ taps do not resurrect the first-removed reminder', async () => {
  held.setReminders.mockImplementation(() => new Promise((resolve) => { setTimeout(() => resolve({ seq: 1 }), 10); }));
  held.view = { ...held.view!, card: { ...held.view!.card, dueDate: '2099-01-10' }, reminders: [{ offset: 30 }, { offset: 60 }] };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-reminders-remove-0'));
  fireEvent.click(screen.getByTestId('task-drawer-reminders-remove-1'));

  await waitFor(() => expect(held.setReminders).toHaveBeenCalledTimes(1));
  expect(held.setReminders).toHaveBeenCalledWith({}, 7, 12, [{ offset: 60 }]);
});

// ---- the TickTick polish: header, status line, hidden sections, one bottom bar.

it('heads the sheet with no back control, the home board as a Move switcher, and ⋯ (item 1: native gesture only)', () => {
  held.view = { ...held.view!, homeSpaceName: 'Gala', homeSectionName: 'To do' };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.queryByTestId('task-drawer-close')).toBeNull();
  expect(screen.getByTestId('task-drawer-place').textContent).toBe('Gala· To do');

  // iOS: the trail is the label of the system's own menu, its rows the board's sections.
  fireEvent.click(screen.getByRole('button', { name: 'To do' }));
  expect(moveTask).toHaveBeenCalledWith({}, 7, 12, { sectionId: 1, at: 'end' });
});

it('heads the Move menu with the whole space name and ticks the section the task is in', () => {
  held.view = { ...held.view!, homeSpaceName: 'A very long space name', homeSectionName: 'To do', homeSectionId: 1 };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  const menu = screen.getByTestId('task-drawer-place').closest('[data-testid="swift-host"]')!;
  expect(menu.querySelector('section')!.getAttribute('aria-label')).toBe('A very long space name');
  // The real Toggle draws the system checkmark on the one `isOn`.
  expect(screen.getByRole('button', { name: 'To do' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('button', { name: mineLabels('en').unsectioned }).getAttribute('aria-pressed')).toBe('false');

  // Second layout round: the ⋯ carries no "Add …" rows any more, save one
  // (fix round, finding 2: "Add attachment" moved back here).
  fireEvent.click(screen.getByTestId('task-drawer-more'));
  expect(held.more!.drawerAdds!.map((one) => one.key)).toEqual(['add-attachment']);
});

it('the place switcher is not pressable on a board with no sections, unlike TaskActions’ own "Move to…" rule', () => {
  held.sections = [];
  held.view = { ...held.view!, homeSpaceName: 'Gala', homeSectionName: null };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  const place = screen.getByTestId('task-drawer-place');

  expect(place.textContent).toBe('Gala');
  // ⚠️ NOT `role="button"` — a `View`, not a `Pressable`, draws it. Clicking it
  // must open nothing, the same rule `TaskActions` follows for its own row.
  expect(place.getAttribute('role')).not.toBe('button');
  fireEvent.click(place);
  expect(held.actions).toHaveLength(0);
});

// Owner change (revised decision 3): the workspace name moved into the
// header's own top row, beside the flag/eye/⋯ — never in the trail row below
// it, and never at all with one workspace or on a personal-only task.
it('names the workspace in the header row only with many workspaces and a task that is not personal-only', () => {
  held.view = { ...held.view!, card: { ...held.view!.card, workspaceName: 'Studio legale' }, onlyMine: false };

  held.manyWorkspaces = false;
  const view = render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  expect(screen.queryByTestId('task-drawer-workspace')).toBeNull();

  held.manyWorkspaces = true;
  view.rerender(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  // O15: the picture stands for the workspace; its name is the accessible label.
  expect(screen.getByTestId('task-drawer-workspace').getAttribute('aria-label')).toBe('Studio legale');
});

it('draws the workspace picture, named for VoiceOver, when the workspace has one (O15)', () => {
  onTestFinished(forgetLens);
  setWorkspaceDirectory([{ tenantId: 7, name: 'Studio legale', isDefault: true, image: 'https://x/w7' }, { tenantId: 8, name: 'Gala', isDefault: false }]);
  patchLens({ pictures: { 7: 'file:///w7.png' } });
  held.manyWorkspaces = true;
  held.view = { ...held.view!, card: { ...held.view!.card, workspaceName: 'Studio legale' }, onlyMine: false };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  const mark = screen.getByTestId('task-drawer-workspace');

  expect(mark.getAttribute('aria-label')).toBe('Studio legale');
  expect(mark.outerHTML).toContain('w7.png');
  expect(mark.textContent).toBe('');
});

it('hides the header workspace name on a personal-only task, even with many workspaces', () => {
  held.manyWorkspaces = true;
  held.view = { ...held.view!, card: { ...held.view!.card, workspaceName: 'Studio legale' }, onlyMine: true };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.queryByTestId('task-drawer-workspace')).toBeNull();
});

// OWNER REDESIGN (item 1): the workspace name and the trail (home board or
// sub-task parent) are ONE line now, joined by " · " — never two rows.
it('joins the workspace name and the trail on one header line with " · "', () => {
  held.manyWorkspaces = true;
  held.view = { ...held.view!, card: { ...held.view!.card, workspaceName: 'Studio legale' }, onlyMine: false, homeSpaceName: 'Gala', homeSectionName: 'To do' };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  const workspace = screen.getByTestId('task-drawer-workspace');
  const place = screen.getByTestId('task-drawer-place');

  expect(workspace.getAttribute('aria-label')).toBe('Studio legale');
  expect(place.textContent).toBe('Gala· To do');
  // Same row: the workspace name's next sibling (the " · " separator) leads
  // straight into the trail, never a second row underneath the head.
  // iOS: the trail is hosted in its native menu, whose host is the workspace name's sibling.
  expect(place.closest('[data-testid="swift-host"]')!.parentElement).toBe(workspace.parentElement);
});

it('says how late a due day is on the status line, and a tap there is the When sheet', () => {
  held.view = { ...held.view!, when: '7 Sep 18:45', card: { ...held.view!.card, dueDate: '2026-09-07' } } as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.getByTestId('task-drawer-when').textContent).toBe(`7 Sep 18:45 · ${taskDetailLabels('en').daysLate(14)}`);
  expect(taskDetailLabels('en').daysLate(14)).toBe('14 days late');
  expect(taskDetailLabels('it').daysLate(1)).toBe('1 giorno di ritardo');

  fireEvent.click(screen.getByTestId('task-drawer-when'));
  expect(screen.getByTestId('when-sheet')).toBeTruthy();
});

// Owner feedback: "Held on this phone since HH:MM" is gone — queued state
// stays visible on the Sync screen instead.
it('draws no "Held on this phone since" line even when the task carries an unsent write', () => {
  held.view = { ...held.view!, heldSince: Date.now() } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.queryByText(/Held on this phone/)).toBeNull();
});

it('offers a "When" chip (second layout round: moved off the status line) when there is no day', () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-chip-add-when'));
  expect(screen.getByTestId('when-sheet')).toBeTruthy();
});

// Test gap: `start_date: view.startDate` dropped from the When sheet's seed.
it('seeds the When sheet with this task\'s own start_date, never omitting it', () => {
  held.view = { ...held.view!, startDate: '2026-09-01', when: '7 Sep', card: { ...held.view!.card, dueDate: '2026-09-07' } } as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-when'));
  expect(held.whenProps!.value.start_date).toBe('2026-09-01');
});

it('seeds start_date null (never undefined) when the task has none, so Capture\'s own row-hiding rule cannot mistake this for "no opinion"', () => {
  held.view = { ...held.view!, startDate: null, when: '7 Sep', card: { ...held.view!.card, dueDate: '2026-09-07' } } as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-when'));
  expect(held.whenProps!.value.start_date).toBeNull();
});

// Second layout round: Subtasks (for an editor) and the pinned composer (for
// a commenter) are always drawn now, even on a bare task — only the Comments
// heading and Attachments still wait for something to hold.
it('draws Subtasks and the pinned composer even on a bare task, but no Comments heading or Attachments', () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.getByText(taskDetailLabels('en').subtasks)).toBeTruthy();
  expect(screen.getByTestId('task-drawer-add-subtask-inline')).toBeTruthy();
  expect(screen.getByTestId('task-drawer-say-open')).toBeTruthy();
  expect(screen.queryByText(taskDetailLabels('en').comments)).toBeNull();
  expect(screen.queryByTestId('attachments')).toBeNull();
});

// The Activity feed is the comments AND, online, the changes: a bare task draws it once there is a
// connection to read them over, and not when offline or when there is nothing to read them with.
it('draws the Activity section on a bare task only when it can read the changes', async () => {
  // A real transport answers `{ status, body }`, never the body alone.
  held.transport = async () => ({ status: 200, body: { success: true, timeline: [], timeline_limit: 50, timeline_more: false, history_filter: 'all' } });
  const view = render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.getByTestId('task-activity')).toBeTruthy();
  expect(screen.getByText(taskDetailLabels('en').activity)).toBeTruthy();
  await waitFor(() => expect(screen.getByTestId('task-activity-empty')).toBeTruthy());
  expect(screen.queryByTestId('task-activity-offline')).toBeNull();
  view.unmount();

  held.offline = true;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  expect(screen.queryByTestId('task-activity')).toBeNull();
});

// A reader who may not edit gets neither the section nor the always-open row.
it('hides the Subtasks section entirely for a reader who may not edit, with none yet', () => {
  held.view = { ...held.view!, canEdit: false };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.queryByText(taskDetailLabels('en').subtasks)).toBeNull();
  expect(screen.queryByTestId('task-drawer-add-subtask-inline')).toBeNull();
});

// The live notices (plan 2026-10-02): joined only for a reader KNOWN to may edit or comment.
it('joins the live channel only for a reader known to may edit or comment, and never for a local id', () => {
  const at = (rights: { canEdit?: boolean | null; canComment?: boolean | null }, id = 12) => {
    held.view = { ...held.view!, card: { ...held.view!.card, id }, ...rights } as Drawer;
    held.loaded = { task: held.view, real: null };
    cleanup();
    render(<DrawerSheet tenantId={7} taskId={id} onClose={vi.fn()} />);

    return held.liveAt;
  };

  expect(at({ canEdit: null, canComment: null })).toBeNull();
  expect(at({ canEdit: false, canComment: false })).toBeNull();
  expect(at({ canEdit: true, canComment: false })).toEqual({ spaceId: 1, taskId: 12 });
  expect(at({ canEdit: false, canComment: true })).toEqual({ spaceId: 1, taskId: 12 });
  expect(at({ canEdit: true, canComment: true }, -7)).toBeNull();
});

it('draws the editing line under the description and the typing line by the composer', () => {
  held.view = { ...held.view!, canEdit: true, canComment: true, description: 'Words' } as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  expect(screen.queryByTestId('task-drawer-editing')).toBeNull();
  expect(screen.queryByTestId('task-drawer-typing')).toBeNull();
  cleanup();

  held.live = { ...held.live, typingLine: 'Marta is writing…', editingLine: 'Sara is editing the description…' };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  expect(screen.getByTestId('task-drawer-editing').textContent).toBe('Sara is editing the description…');
  expect(screen.getByTestId('task-drawer-bar').contains(screen.getByTestId('task-drawer-typing'))).toBe(true);

  fireEvent.click(screen.getByTestId('task-drawer-say-open'));
  expect(screen.getByTestId('task-drawer-composer').contains(screen.getByTestId('task-drawer-typing'))).toBe(true);
});

it('whispers typing for a changed, non-empty comment by a reader who may comment, and nothing else', () => {
  held.view = { ...held.view!, canEdit: true, canComment: true } as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  fireEvent.click(screen.getByTestId('task-drawer-say-open'));
  const box = screen.getByTestId('task-drawer-say');

  held.rich!.onInput('');
  expect(held.live.say).not.toHaveBeenCalled();
  fireEvent.change(box, { target: { value: 'Hi' } });
  expect(held.live.say).toHaveBeenCalledWith('typing');
  expect(held.live.say).toHaveBeenCalledTimes(1);
  held.rich!.onInput('Hi');
  expect(held.live.say).toHaveBeenCalledTimes(1);
  expect(held.live.say).not.toHaveBeenCalledWith('editing');
});

it('does not whisper typing when the right to comment is unknown or absent', () => {
  held.view = { ...held.view!, canEdit: true, canComment: null } as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  fireEvent.click(screen.getByTestId('task-drawer-say-open'));
  fireEvent.change(screen.getByTestId('task-drawer-say'), { target: { value: 'Hi' } });

  expect(held.live.say).not.toHaveBeenCalled();
});

// A reader who may not comment gets no pinned composer at all.
it('draws no pinned composer for a reader who may not comment', () => {
  held.view = { ...held.view!, canComment: false };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.queryByTestId('task-drawer-say-open')).toBeNull();
  expect(screen.queryByTestId('task-drawer-bar')).toBeNull();
});

// OWNER REDESIGN (item 6): the collapsed comment bar is one rounded pill —
// the paperclip inside it on the left, the field, and Send mounted inside
// it on the right only once there is text (never merely dimmed).
it('draws the comment pill with an inner paperclip and no Send until there is text', () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.getByTestId('task-drawer-bar').contains(screen.getByTestId('task-drawer-bar-add-attachment'))).toBe(true);
  expect(screen.getByTestId('task-drawer-bar').contains(screen.getByTestId('task-drawer-say-open'))).toBe(true);
  expect(screen.queryByTestId('task-drawer-say-send')).toBeNull();

  // Write, then blur back to the collapsed pill: Send appears inside it now
  // there is something to send.
  fireEvent.click(screen.getByTestId('task-drawer-say-open'));
  fireEvent.change(screen.getByTestId('task-drawer-say'), { target: { value: 'Hi' } });
  fireEvent.blur(screen.getByTestId('task-drawer-say'));

  expect(screen.getByTestId('task-drawer-bar').contains(screen.getByTestId('task-drawer-say-send'))).toBe(true);
});

// OWNER REDESIGN (item 5): "N/M" and a thin progress bar replace the bold
// "N of M complete" badge — the heading itself stays normal case (no
// uppercase tracking), unlike every other section's `DetailSectionHeading`.
it('shows the Sub-tasks count as a plain fraction with a proportional progress bar', () => {
  held.view = {
    ...held.view!,
    subtasks: [
      { id: 30, tenantId: 7, done: true }, { id: 31, tenantId: 7, done: false },
      { id: 32, tenantId: 7, done: false }, { id: 33, tenantId: 7, done: false },
    ],
  } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  const heading = screen.getByTestId('task-drawer-subtasks-heading');

  expect(heading.textContent).toContain(taskDetailLabels('en').subtasks);
  expect(heading.textContent).toContain('1/4');
  expect(heading.textContent).not.toMatch(/of.*complete/i);
});

// No subtasks at all: no fraction, no bar — nothing to count.
it('draws the Sub-tasks heading with no fraction and no bar when the checklist is empty', () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  const heading = screen.getByTestId('task-drawer-subtasks-heading');

  expect(heading.textContent).toBe(taskDetailLabels('en').subtasks);
});

it('always draws a section that has something in it', () => {
  held.files = [{ id: 4, name: 'brief.pdf', mimeType: null, sizeBytes: 1, size: '1 B', createdAt: null }];
  held.view = { ...held.view!, subtasks: [{ id: 30, tenantId: 7, done: false }], comments: [{ id: 1, body: 'hi' }] } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.getByText(taskDetailLabels('en').subtasks)).toBeTruthy();
  expect(screen.getByText(taskDetailLabels('en').comments)).toBeTruthy();
  expect(screen.getByTestId('attachments')).toBeTruthy();
});

it('opens Capture over the drawer, preset to this task, from the always-open Subtasks row (D24) — and the pinned composer focuses on a tap', () => {
  render(<DrawerSheet tenantId={7} taskId={12} clientToken="T12" onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-add-subtask-inline'));
  expect(openCapture).toHaveBeenCalledWith({ spaceId: 1 }, { id: 12, clientToken: 'T12' });

  fireEvent.click(screen.getByTestId('task-drawer-say-open'));
  expect(held.rich!.kind).toBe('comment');
  expect(document.activeElement).toBe(screen.getByTestId('task-drawer-say'));
});

// Phase 5 (`dev-docs/2026-09-23-rich-editor-on-every-client.md`): the phone
// comment composer is the description's own placeholder-then-box pattern,
// `kind="comment"`, `uploads: false`.
it('sends an offline comment as `comment.create` with mention and link Markdown, clears the box, and draws no paperclip', async () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-say-open'));
  expect(held.rich!.kind).toBe('comment');
  // No `onUpload` handed to the box: `uploads: false`, so the page draws no paperclip.
  expect(held.rich!.onUpload).toBeUndefined();

  const body = 'Ping <@42>, see [the doc](https://example.test/doc)';
  fireEvent.change(screen.getByTestId('task-drawer-say'), { target: { value: body } });
  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-say-send')));

  // ⚠️ QUEUED, NOT SENT: `sayOnTask` appends to the local outbox regardless of
  // connectivity — there is no network call to fake being offline for.
  expect(held.comment).toHaveBeenCalledWith({}, 7, 12, body, undefined, expect.anything(), [], false);
  expect((screen.getByTestId('task-drawer-say') as HTMLTextAreaElement).value).toBe('');
});

it('sends a personal note as `personal`, whispers no typing, offers no files, and resets the switch after Send', async () => {
  held.view = { ...held.view!, canEdit: true, canComment: true, followerIds: [42], me: 1 } as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  fireEvent.click(screen.getByTestId('task-drawer-say-open'));
  expect(screen.getByTestId('editor-toolbar-say-photo')).toBeTruthy();
  const on = () => screen.getByRole('switch') as HTMLInputElement;
  const ground = () => screen.getByTestId('task-drawer-composer').style.backgroundColor;
  const glyph = () => screen.getByTestId('task-drawer-say-send').querySelector('[data-glyph]')?.getAttribute('data-glyph');
  const plain = ground();
  expect(glyph()).toBe('send');

  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-say-personal-label')));
  expect(on().checked).toBe(true);
  // The docked composer takes the gold tint, and Send wears the lock.
  expect(ground()).toBe('rgb(1, 2, 3)');
  expect(plain).toBe('');
  expect(glyph()).toBe('lock');
  // No photo or file route while a note is being written.
  expect(screen.queryByTestId('editor-toolbar-say-photo')).toBeNull();
  expect(screen.queryByTestId('editor-toolbar-say-file')).toBeNull();
  // Nobody is told about it: not a typing notice, not the "who is notified" line.
  fireEvent.change(screen.getByTestId('task-drawer-say'), { target: { value: 'Remember the side room' } });
  expect(held.live.say).not.toHaveBeenCalled();
  expect(screen.queryByTestId('task-drawer-notified')).toBeNull();

  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-say-send')));
  expect(held.comment).toHaveBeenCalledWith({}, 7, 12, 'Remember the side room', undefined, expect.anything(), [], true);
  expect(on().checked).toBe(false);
  expect(ground()).toBe('');
  expect(glyph()).toBe('send');
  expect(screen.getByTestId('editor-toolbar-say-photo')).toBeTruthy();
});

it('drops a picked file when the personal switch goes on', async () => {
  vi.mocked(pickMedia).mockResolvedValue(PICKED);
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  fireEvent.click(screen.getByTestId('task-drawer-say-open'));
  await act(async () => fireEvent.click(screen.getByTestId('editor-toolbar-say-photo')));
  expect(screen.getByTestId('task-drawer-say-file-0')).toBeTruthy();

  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-say-personal-label')));
  expect(screen.queryByTestId('task-drawer-say-file-0')).toBeNull();
});

it('shelves the personal switch with the unsent words: reopening the task keeps the note personal', async () => {
  held.view = { ...held.view!, canEdit: true, canComment: true, followerIds: [42], me: 1 } as Drawer;
  const first = render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  fireEvent.click(screen.getByTestId('task-drawer-say-open'));
  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-say-personal-label')));
  fireEvent.change(screen.getByTestId('task-drawer-say'), { target: { value: 'Keep this to myself' } });
  first.unmount();

  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  fireEvent.click(screen.getByTestId('task-drawer-say-open'));
  expect((screen.getByRole('switch') as HTMLInputElement).checked).toBe(true);
  expect((screen.getByTestId('task-drawer-say') as HTMLTextAreaElement).value).toBe('Keep this to myself');

  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-say-send')));
  expect(held.comment).toHaveBeenCalledWith({}, 7, 12, 'Keep this to myself', undefined, expect.anything(), [], true);
});

it('opening the description flushes and unmounts the composer first, keeping its draft unsent', async () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-say-open'));
  fireEvent.change(screen.getByTestId('task-drawer-say'), { target: { value: 'Half a thought' } });

  // One web view across the stack: the page mounts its own, so the composer's goes first.
  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-chip-add-description')));
  expect(held.editorParams).toHaveLength(1);
  expect(screen.queryByTestId('task-drawer-say')).toBeNull();
  expect(held.comment).not.toHaveBeenCalled();
  // The kept draft is drawn as prose (a mention is a name, not `<@42>`), on a labelled button.
  expect(held.prose!.source).toBe('Half a thought');
  // OWNER REDESIGN (item 6): the collapsed pill's own one-word placeholder,
  // never the expanded composer's longer sentence.
  expect(screen.getByTestId('task-drawer-say-open').getAttribute('aria-label')).toBe(taskDetailLabels('en').commentPlaceholder);
  expect(screen.getByTestId('task-drawer-say-open').getAttribute('role')).toBe('button');

  // Back on the drawer, the composer comes back exactly as it was left.
  await act(async () => { nav.goBack(); });
  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-say-open')));
  expect(held.rich!.kind).toBe('comment');
  expect((screen.getByTestId('task-drawer-say') as HTMLTextAreaElement).value).toBe('Half a thought');
});

it('hide keyboard blurs the composer without sending: it goes, its words stay, and the Add acts come back', async () => {
  held.view = { ...held.view!, comments: [{ id: 1 }] as never };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-say-open')));
  expect(screen.queryByTestId('task-drawer-say-open')).toBeNull();
  fireEvent.change(screen.getByTestId('task-drawer-say'), { target: { value: 'Half a thought' } });

  await act(async () => fireEvent.click(screen.getByTestId('editor-toolbar-hide-keyboard')));
  expect(screen.queryByTestId('task-drawer-say')).toBeNull();
  expect(screen.queryByTestId('editor-toolbar')).toBeNull();
  expect(screen.getByTestId('task-drawer-say-open')).toBeTruthy();
  expect(held.comment).not.toHaveBeenCalled();
  expect(held.prose!.source).toBe('Half a thought');
});

it('the composer goes away after its blur, keeping its words, and "Add comment" brings it back focused', async () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  fireEvent.click(screen.getByTestId('task-drawer-say-open'));
  fireEvent.change(screen.getByTestId('task-drawer-say'), { target: { value: 'Half a thought' } });
  act(() => (screen.getByTestId('task-drawer-say') as HTMLTextAreaElement).blur());

  expect(screen.queryByTestId('task-drawer-say')).toBeNull();
  fireEvent.click(screen.getByTestId('task-drawer-say-open'));
  expect(document.activeElement).toBe(screen.getByTestId('task-drawer-say'));
  expect((screen.getByTestId('task-drawer-say') as HTMLTextAreaElement).value).toBe('Half a thought');
});

it('a second tap on Send while the box is still flushing queues the comment once, and Send is off meanwhile', async () => {
  let open!: () => void;
  held.flushGate = () => new Promise<void>((resolve) => { open = resolve; });
  held.flushed = 'Hello';
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  fireEvent.click(screen.getByTestId('task-drawer-say-open'));
  fireEvent.change(screen.getByTestId('task-drawer-say'), { target: { value: 'Hello' } });

  const send = screen.getByTestId('task-drawer-say-send') as HTMLButtonElement;
  const first = open;
  await act(async () => fireEvent.click(send));
  const second = open === first ? null : open;
  expect(send.disabled).toBe(true);
  await act(async () => fireEvent.click(send));
  await act(async () => { first?.(); second?.(); open(); });

  expect(held.comment).toHaveBeenCalledOnce();
});

it('a typed comment survives the native back gesture: the next open of the task has it back, unsent', async () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  fireEvent.click(screen.getByTestId('task-drawer-say-open'));
  fireEvent.change(screen.getByTestId('task-drawer-say'), { target: { value: 'Half a thought' } });
  await act(async () => { nav.goBack(); });
  expect(screen.queryByTestId('task-drawer-title')).toBeNull();
  cleanup();

  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  expect(held.comment).not.toHaveBeenCalled();
  expect(held.prose!.source).toBe('Half a thought');

  // A new account starts from nothing — the pinned composer is still there
  // (second layout round: always mounted for a reader who may comment), but
  // draws its bare placeholder rather than the kept draft.
  cleanup();
  held.pairing = { baseUrl: 'https://piju.test', token: 'somebody-else' };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  expect(screen.getByTestId('task-drawer-say-open').textContent).toBe(taskDetailLabels('en').commentPlaceholder);
});

it('a typed comment survives a route pop too: the drawer opened again has it back, unsent', async () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  fireEvent.click(screen.getByTestId('task-drawer-say-open'));
  fireEvent.change(screen.getByTestId('task-drawer-say'), { target: { value: 'Half a thought' } });

  await act(async () => { nav.goBack(); });
  expect(screen.queryByTestId('task-drawer-title')).toBeNull();

  held.prose = null;
  act(() => { nav.dispatch(StackActions.push('task')); });
  expect(held.comment).not.toHaveBeenCalled();
  expect(held.prose!.source).toBe('Half a thought');
});

it('a remote delete keeps the sheet over a typed comment, with the words to copy', () => {
  const close = vi.fn();
  const { rerender } = render(<DrawerSheet tenantId={7} taskId={12} onClose={close} />);
  fireEvent.click(screen.getByTestId('task-drawer-say-open'));
  fireEvent.change(screen.getByTestId('task-drawer-say'), { target: { value: 'Half a thought' } });

  held.loaded = { task: null, real: null };
  rerender(<DrawerSheet tenantId={7} taskId={12} onClose={close} />);

  expect(close).not.toHaveBeenCalled();
  expect(screen.getByTestId('task-drawer-gone-comment').textContent).toBe('Half a thought');
});

it('a second "Add subtask" opens Capture again, preset the same way (D24)', () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-add-subtask-inline'));
  fireEvent.click(screen.getByTestId('task-drawer-add-subtask-inline'));

  expect(openCapture).toHaveBeenNthCalledWith(1, { spaceId: 1 }, expect.objectContaining({ id: 12 }));
  expect(openCapture).toHaveBeenNthCalledWith(2, { spaceId: 1 }, expect.objectContaining({ id: 12 }));
});

it('opens the photo-or-file menu from the bottom bar’s attach, anchored', () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-bar-add-attachment'));
  expect(held.choices.at(-1)!.choices.map((one) => one.value)).toEqual(['media', 'file']);
});

it('presents the picker only once the photo-or-file menu has gone', () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-bar-add-attachment'));
  // A picker presented while the menu's controller is still up dies with it.
  expect((held.choices.at(-1) as { afterDismiss?: boolean }).afterDismiss).toBe(true);
});

const PICKED = { uri: 'file:///cache/photo.jpg', name: 'photo.jpg', type: 'image/jpeg', size: 10 };

// Fix round, finding 2: attaching to the TASK moved to the ⋯ menu's own
// "Add attachment" row (`drawerAdds`) — the pinned bar's paperclip attaches
// to the comment now (its own test below).
const openTaskAttachMenu = () => act(() => { held.more!.drawerAdds!.find((one) => one.key === 'add-attachment')!.run(); });

it('shows uploading progress, then the small success line — the notice `TaskAttachments` already draws', async () => {
  let settle!: (value: { id: number; name: string }) => void;
  vi.mocked(pickMedia).mockResolvedValue(PICKED);
  vi.mocked(attach).mockReturnValue(new Promise((resolve) => { settle = resolve; }));
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  openTaskAttachMenu();
  act(() => { void held.choices.at(-1)!.onChoose('media'); });

  await waitFor(() => expect(screen.getByTestId('notice-pending').textContent).toBe(strings.uploading('photo.jpg')));

  await act(async () => { settle({ id: 9, name: 'photo.jpg' }); });
  await waitFor(() => expect(screen.getByTestId('notice-success').textContent).toContain('Attached photo.jpg'));
});

it('a failed upload draws a banner, not just the small line — announced, with retry and dismiss', async () => {
  vi.mocked(pickMedia).mockResolvedValue(PICKED);
  vi.mocked(attach).mockRejectedValue(new AttachmentError('There was no connection, so nothing was uploaded.', true));
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  openTaskAttachMenu();
  await act(async () => held.choices.at(-1)!.onChoose('media'));

  const banner = screen.getByTestId('task-drawer-attach-error');
  expect(banner.textContent).toContain('There was no connection, so nothing was uploaded.');
  // The small notice line is NOT also drawn for this failure — one place to look, not two.
  expect(screen.queryByTestId('notice-error')).toBeNull();
  expect(held.announce).toHaveBeenCalledWith('There was no connection, so nothing was uploaded.');

  vi.mocked(attach).mockResolvedValue({ id: 9, name: 'photo.jpg' });
  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-attach-retry')));
  // Retry re-sends the SAME picked file, without asking the picker again.
  expect(attach).toHaveBeenCalledTimes(2);
  expect(vi.mocked(attach).mock.calls[1]![3]).toEqual(PICKED);
  expect(screen.queryByTestId('task-drawer-attach-error')).toBeNull();
});

it('an unretryable upload failure draws no retry button; dismiss clears the banner', async () => {
  vi.mocked(pickMedia).mockResolvedValue(PICKED);
  vi.mocked(attach).mockRejectedValue(new AttachmentError('This device may not attach files to that task.'));
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  openTaskAttachMenu();
  await act(async () => held.choices.at(-1)!.onChoose('media'));

  expect(screen.getByTestId('task-drawer-attach-error')).toBeTruthy();
  expect(screen.queryByTestId('task-drawer-attach-retry')).toBeNull();

  fireEvent.click(screen.getByTestId('task-drawer-attach-dismiss'));
  expect(screen.queryByTestId('task-drawer-attach-error')).toBeNull();
});

// Fix round, finding 2: the bar's own paperclip now attaches to the COMMENT
// (`pickForSay`), never the task.
it('the pinned bar’s paperclip attaches to the comment, not the task', async () => {
  vi.mocked(pickMedia).mockResolvedValue(PICKED);
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-bar-add-attachment'));
  await act(async () => held.choices.at(-1)!.onChoose('media'));

  expect(attach).not.toHaveBeenCalled();
  expect(screen.getByTestId('task-drawer-say-file-0').textContent).toBe('photo.jpg');
});

it('links a subtask to its parent, opened as another drawer; no link without one', async () => {
  const opened = vi.fn();
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} onOpenTask={opened} />);
  expect(screen.queryByTestId('task-drawer-parent')).toBeNull();
  cleanup();

  held.view = { ...held.view!, parent: { id: -4, title: 'Plan the raffle', clientToken: 'parent-tok' } } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} onOpenTask={opened} />);
  const parentLink = screen.getByTestId('task-drawer-parent');

  expect(parentLink.textContent).toBe(mineLabels('en').subtaskOf('Plan the raffle'));
  expect(parentLink.textContent).toBe('Sub-task of Plan the raffle');
  expect(parentLink.getAttribute('role')).toBe('button');
  expect(parentLink.getAttribute('aria-label')).toBe(strings.openParentTask('Plan the raffle'));

  // Its create handle rides along, so the parent's drawer follows it like an offline subtask.
  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-parent')));
  expect(opened).toHaveBeenCalledWith({ tenantId: 7, id: -4, clientToken: 'parent-tok' });
});

it('the header shows the parent, not the space, on a sub-task — even one on a named space', () => {
  held.view = { ...held.view!,
    homeSpaceName: 'Gala', homeSectionName: 'To do',
    parent: { id: -4, title: 'Plan the raffle', clientToken: null },
  } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.getByTestId('task-drawer-parent').textContent).toBe('Sub-task of Plan the raffle');
  // ⚠️ ONE ROW, NOT BOTH. The owner's ask is a replacement, not an addition —
  // the old `task-drawer-place` row is gone for a sub-task, not just muted.
  expect(screen.queryByTestId('task-drawer-place')).toBeNull();
});

it('two subtasks tapped in one breath stack one drawer, not two', async () => {
  held.view = { ...held.view!, subtasks: [
    { id: 30, tenantId: 7, done: false, clientToken: null },
    { id: 31, tenantId: 7, done: false, clientToken: null },
  ] } as unknown as Drawer;
  const opened = vi.fn();
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} onOpenTask={opened} />);

  await act(async () => {
    fireEvent.click(screen.getByTestId('task-row-open-30'));
    fireEvent.click(screen.getByTestId('task-row-open-31'));
  });
  expect(opened.mock.calls).toEqual([[{ tenantId: 7, id: 30, clientToken: null }]]);
});

it('draws a subtask as a bare row, and a tap opens it as another drawer, an offline one by its create handle', async () => {
  held.view = { ...held.view!, subtasks: [
    { id: 30, tenantId: 7, done: false, clientToken: null },
    { id: -31, tenantId: 7, done: false, clientToken: 'local-31' },
  ] } as unknown as Drawer;
  const opened = vi.fn();
  const close = vi.fn();
  render(<DrawerSheet tenantId={7} taskId={12} onClose={close} onOpenTask={opened} />);

  expect(screen.getByTestId('task-row-open-30').getAttribute('data-bare')).toBe('yes');
  await act(async () => fireEvent.click(screen.getByTestId('task-row-open-30')));
  await act(async () => fireEvent.click(screen.getByTestId('task-row-open--31')));

  expect(opened.mock.calls).toEqual([[{ tenantId: 7, id: 30, clientToken: null }], [{ tenantId: 7, id: -31, clientToken: 'local-31' }]]);
  expect(close).not.toHaveBeenCalled();
});

it('the bottom bar steps aside while the composer is focused — it carries its own toolbar', () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-say-open'));
  fireEvent.focus(screen.getByTestId('task-drawer-say'));
  expect(screen.queryByTestId('task-drawer-say-open')).toBeNull();

  fireEvent.blur(screen.getByTestId('task-drawer-say'));
  expect(screen.getByTestId('task-drawer-say-open')).toBeTruthy();
});

it('the bottom bar’s safe-area padding follows the keyboard, not which field last had focus', () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(held.keyboardListeners['keyboardWillShow']).toBeTypeOf('function');
  expect(held.keyboardListeners['keyboardWillHide']).toBeTypeOf('function');

  const bar = () => screen.getByTestId('task-drawer-bar');

  // ⚠️ THE TITLE CAN BLUR ITSELF (`onSubmitEditing`) WHILE THE KEYBOARD STAYS
  // UP — `activeField` alone used to read that as "nothing focused" and draw
  // the safe-area gap under an open keyboard. Here nothing has focus, yet the
  // keyboard is up, and the padding must still be gone.
  act(() => held.keyboardListeners['keyboardWillShow']());
  expect(bar().style.paddingBottom).toBe('');

  act(() => held.keyboardListeners['keyboardWillHide']());
  expect(bar().style.paddingBottom).toBe('34px');
});

it('the native back gesture still saves a dirty draft before it closes', async () => {
  held.edit.mockResolvedValue(undefined);
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.change(screen.getByTestId('task-drawer-title'), { target: { value: 'Retitled' } });
  await act(async () => { nav.goBack(); });

  expect(held.edit).toHaveBeenCalledWith({}, 7, 12, { title: 'Retitled' });
  expect(screen.queryByTestId('task-drawer-title')).toBeNull();
});

// The opener's card token: a phone-made task is followable before the sheet ever read it.
it('follows a phone-made task by the token its card carried, before any read', async () => {
  held.view = null;
  held.drawer.mockResolvedValue(null);
  held.realIdFor.mockResolvedValue(77);
  render(<DrawerSheet tenantId={7} taskId={-9} clientToken="tok" onClose={vi.fn()} />);

  await held.drawerRead!({ db: 'db', today: '2026-09-21' });
  expect(held.realIdFor).toHaveBeenCalledWith('db', 7, 'tok');
});

/** The root stack's route names, bottom first. */
const names = (): string[] => nav.getRootState()!.routes.map((one) => one.name);

it('a task the ⋯ made after a sync opens nothing once this drawer is covered or gone (D21)', async () => {
  const opened = vi.fn();
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} onOpenTask={opened} />);
  fireEvent.click(screen.getByTestId('task-drawer-more'));
  const onMade = held.more!.onMade!;

  act(() => { nav.dispatch(StackActions.push('whenSheet')); });
  await act(async () => onMade({ kind: 'task', id: 99 }));
  expect(opened).not.toHaveBeenCalled();

  act(() => { nav.dispatch(CommonActions.reset({ index: 0, routes: [{ name: 'home' }] })); });
  await act(async () => onMade({ kind: 'task', id: 99 }));
  expect(opened).not.toHaveBeenCalled();
});

it('flushes and unmounts its own web view before another drawer mounts one (D4)', async () => {
  /** Whether the composer's box was still up when the next drawer was asked for. */
  const up: boolean[] = [];
  const opened = vi.fn(() => { up.push(screen.queryByTestId('task-drawer-say') !== null); });
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} onOpenTask={opened} />);
  fireEvent.click(screen.getByTestId('task-drawer-say-open'));
  held.flushed = 'Typed';
  fireEvent.click(screen.getByTestId('task-drawer-more'));

  await act(async () => held.more!.onMade!({ kind: 'task', id: 99 }));
  expect(up).toEqual([false]);
  expect(held.prose!.source).toBe('Typed');
  expect(held.comment).not.toHaveBeenCalled();
});

it('writes the real id it adopted onto its route, so the same task is found again by it (D21)', async () => {
  const local = { ...held.view!, card: { ...held.view!.card, id: -7 }, clientToken: 'tok' } as Drawer;
  held.view = local;
  const view = render(<DrawerSheet tenantId={7} taskId={-7} onClose={vi.fn()} />);

  held.loaded = { task: { ...local, card: { ...local.card, id: 77 } }, real: 77 };
  await act(async () => view.rerender(<DrawerSheet tenantId={7} taskId={-7} onClose={vi.fn()} />));
  expect(nav.getRootState()!.routes.at(-1)!.params).toEqual({ real: 77 });
});

it('the native back gesture over a dirty draft saves once and goes (the guard does not settle it again)', async () => {
  let edits = 0;
  held.edit.mockImplementation(async () => { edits += 1; });
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  fireEvent.change(screen.getByTestId('task-drawer-title'), { target: { value: 'Typed' } });

  await act(async () => { nav.goBack(); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(names()).toEqual(['home']);
  // One save: a second settle would write again.
  expect(edits).toBe(1);
});

it('a reset past a dirty drawer saves it before the route goes, and a failed save keeps it (D22)', async () => {
  let finish!: () => void;
  held.edit.mockRejectedValueOnce(new Error('disk full')).mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  fireEvent.change(screen.getByTestId('task-drawer-title'), { target: { value: 'Changed' } });
  const reset = () => nav.dispatch(CommonActions.reset({ index: 0, routes: [{ name: 'home' }] }));

  await act(async () => { reset(); });
  expect(held.edit).toHaveBeenCalledWith({}, 7, 12, { title: 'Changed' });
  expect(names()).toEqual(['home', 'task']);
  expect((screen.getByTestId('task-drawer-title') as HTMLTextAreaElement).value).toBe('Changed');

  await act(async () => { reset(); });
  expect(names()).toEqual(['home', 'task']);
  await act(async () => { finish(); await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(names()).toEqual(['home']);
});

// The Asana-style composer: docked on the keyboard — who will be told, the
// box, its bar (hide keyboard, photo, file, @, link, B | Send).
const composer = richEditorChrome.en.composer;
const ROSTER = [
  { id: 1, name: 'Me', initials: 'ME' }, { id: 2, name: 'Ada', initials: 'AD' }, { id: 3, name: 'Ben', initials: 'BE' },
  { id: 4, name: 'Cy', initials: 'CY' }, { id: 5, name: 'Dee', initials: 'DE' }, { id: 6, name: 'Eve', initials: 'EV' },
];
const writeComment = () => fireEvent.click(screen.getByTestId('task-drawer-say-open'));
const dockedSend = () => screen.getByTestId('task-drawer-say-send');

it('docks the composer when writing: the notified line, the box with the new placeholder, then the short bar with Send', () => {
  held.people = ROSTER; held.view = { ...held.view!, followerIds: [2], me: 1 };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  expect(screen.queryByTestId('task-drawer-composer')).toBeNull();
  writeComment();

  const dock = screen.getByTestId('task-drawer-composer');
  expect(dock.contains(screen.getByTestId('task-drawer-notified'))).toBe(true);
  expect(dock.contains(screen.getByTestId('task-drawer-say'))).toBe(true);
  expect(held.rich).toMatchObject({ kind: 'comment', nativeBar: true, placeholder: composer.placeholder });
  expect(composer.placeholder).toBe('Ask a question or post an update…');
  // The shared bar steps aside for the composer's own.
  expect(screen.queryByTestId('task-drawer-bar')).toBeNull();
  const buttons = [...screen.getByTestId('editor-toolbar').querySelectorAll('[data-testid^="editor-toolbar-"]')]
    .map((one) => one.getAttribute('data-testid')!.replace('editor-toolbar-', ''));
  expect(buttons).toEqual(['hide-keyboard', 'say-photo', 'say-file', 'mention', 'link', 'bold']);
  expect(screen.getByTestId('editor-toolbar').contains(dockedSend())).toBe(true);
});

it('@, link and B drive the box’s own commands', () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  writeComment();

  for (const one of ['mention', 'link', 'bold']) fireEvent.click(screen.getByTestId(`editor-toolbar-${one}`));
  expect(held.commands).toEqual(['mention', 'link', 'bold']);
});

it('below the floor the bar keeps hide keyboard, photo, file and Send around the plain field', () => {
  held.floor = true;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  writeComment();

  expect(held.rich).toBeNull();
  expect(screen.getByTestId('task-drawer-say').getAttribute('placeholder')).toBe(composer.placeholder);
  const buttons = [...screen.getByTestId('editor-toolbar').querySelectorAll('[data-testid^="editor-toolbar-"]')]
    .map((one) => one.getAttribute('data-testid')!.replace('editor-toolbar-', ''));
  expect(buttons).toEqual(['hide-keyboard', 'say-photo', 'say-file']);
  expect(dockedSend()).toBeTruthy();
});

it.each([
  ['nobody but the author follows', [1], '', null],
  ['one follower', [1, 2], '', 'Ada will be notified'],
  ['two', [2, 1, 3], '', 'Ada and Ben will be notified'],
  ['three', [2, 3, 4], '', 'Ada, Ben and Cy will be notified'],
  ['many, the author excluded', [1, 2, 3, 4, 5, 6], '', 'Ada, Ben and 3 others will be notified'],
  ['somebody named in the draft, after the followers, once', [2], 'Hi <@3> and <@2>', 'Ada and Ben will be notified'],
  ['a name inside code is not a mention', [2], 'see `<@3>`', 'Ada will be notified'],
  ['a follower this phone cannot name', [2, 99], '', 'Ada will be notified'],
] as const)('the notified line: %s', (_what, followers, draft, line) => {
  held.people = ROSTER; held.view = { ...held.view!, followerIds: [...followers], me: 1 };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  writeComment();
  if (draft) fireEvent.change(screen.getByTestId('task-drawer-say'), { target: { value: draft } });

  if (line === null) expect(screen.queryByTestId('task-drawer-notified')).toBeNull();
  else expect(screen.getByTestId('task-drawer-notified').textContent).toBe(line);
});

it('Send is off with nothing to say — files alone too, since the server requires a body', async () => {
  vi.mocked(pickMedia).mockResolvedValue(PICKED);
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  writeComment();
  expect(dockedSend().getAttribute('aria-disabled')).toBe('true');

  await act(async () => fireEvent.click(screen.getByTestId('editor-toolbar-say-photo')));
  expect(screen.getByTestId('task-drawer-say-file-0').textContent).toBe('photo.jpg');
  expect(dockedSend().getAttribute('aria-disabled')).toBe('true');

  fireEvent.change(screen.getByTestId('task-drawer-say'), { target: { value: 'Look' } });
  expect(dockedSend().getAttribute('aria-disabled')).not.toBe('true');
});

it('photo and file become chips, removable before Send', async () => {
  vi.mocked(pickMedia).mockResolvedValue(PICKED);
  vi.mocked(pickDocument).mockResolvedValue({ uri: 'file:///cache/brief.pdf', name: 'brief.pdf', type: 'application/pdf', size: 20 });
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  writeComment();

  await act(async () => fireEvent.click(screen.getByTestId('editor-toolbar-say-photo')));
  await act(async () => fireEvent.click(screen.getByTestId('editor-toolbar-say-file')));
  expect(screen.getByTestId('task-drawer-say-file-1').textContent).toBe('brief.pdf');

  fireEvent.click(screen.getByTestId('task-drawer-say-file-0'));
  expect(screen.getByTestId('task-drawer-say-file-0').textContent).toBe('brief.pdf');
  expect(screen.queryByTestId('task-drawer-say-file-1')).toBeNull();
});

it('Send uploads the chips first, then queues comment.create naming their ids, and clears box and chips', async () => {
  vi.mocked(pickMedia).mockResolvedValue(PICKED);
  held.upload.mockResolvedValue([55]);
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  writeComment();
  await act(async () => fireEvent.click(screen.getByTestId('editor-toolbar-say-photo')));
  fireEvent.change(screen.getByTestId('task-drawer-say'), { target: { value: 'The photo' } });

  await act(async () => fireEvent.click(dockedSend()));

  expect(held.upload).toHaveBeenCalledWith(expect.anything(), 7, 12, [{ file: PICKED, key: 'key-photo.jpg' }]);
  expect(held.comment).toHaveBeenCalledWith({}, 7, 12, 'The photo', undefined, expect.anything(), [55], false);
  expect(held.upload.mock.invocationCallOrder[0]).toBeLessThan(held.comment.mock.invocationCallOrder[0]);
  expect((screen.getByTestId('task-drawer-say') as HTMLTextAreaElement).value).toBe('');
  expect(screen.queryByTestId('task-drawer-say-file-0')).toBeNull();
});

it('a failed upload sends nothing, keeps words and chips, and says why in the composer — Retry sends it', async () => {
  vi.mocked(pickMedia).mockResolvedValue(PICKED);
  held.upload.mockRejectedValue(new AttachmentError('There was no connection, so nothing was uploaded.', true));
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  writeComment();
  await act(async () => fireEvent.click(screen.getByTestId('editor-toolbar-say-photo')));
  fireEvent.change(screen.getByTestId('task-drawer-say'), { target: { value: 'The photo' } });

  await act(async () => fireEvent.click(dockedSend()));

  expect(held.comment).not.toHaveBeenCalled();
  expect((screen.getByTestId('task-drawer-say') as HTMLTextAreaElement).value).toBe('The photo');
  expect(screen.getByTestId('task-drawer-say-file-0').textContent).toBe('photo.jpg');
  const banner = screen.getByTestId('task-drawer-attach-error');
  expect(screen.getByTestId('task-drawer-composer').contains(banner)).toBe(true);
  expect(banner.textContent).toContain('There was no connection, so nothing was uploaded.');

  held.upload.mockResolvedValue([55]);
  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-attach-retry')));
  expect(held.comment).toHaveBeenCalledWith({}, 7, 12, 'The photo', undefined, expect.anything(), [55], false);
  expect(screen.queryByTestId('task-drawer-attach-error')).toBeNull();
});

it('a comment with no files uploads nothing', async () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  writeComment();
  fireEvent.change(screen.getByTestId('task-drawer-say'), { target: { value: 'Words only' } });
  await act(async () => fireEvent.click(dockedSend()));

  expect(held.upload).not.toHaveBeenCalled();
  expect(held.comment).toHaveBeenCalledWith({}, 7, 12, 'Words only', undefined, expect.anything(), [], false);
});

it('a comment’s files open from the thread, through the drawer’s own preview', async () => {
  held.view = { ...held.view!, comments: [{ id: 1 }] as never };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  await act(async () => held.thread!.onOpenFile({ id: 4, name: 'brief.pdf', mimeType: 'application/pdf', sizeBytes: 1, size: '1 B', createdAt: null }));
  expect(held.open).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ tenantId: 7, file: expect.objectContaining({ id: 4 }) }));
});

it('Send and the bar’s buttons are named in the reader’s language, and a chip says what it removes', async () => {
  held.locale = 'it';
  vi.mocked(pickMedia).mockResolvedValue(PICKED);
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  writeComment();
  await act(async () => fireEvent.click(screen.getByTestId('editor-toolbar-say-photo')));

  const it = richEditorChrome.it.composer;
  expect(dockedSend().getAttribute('aria-label')).toBe(it.send);
  expect(it.send).toBe('Pubblica');
  expect(screen.getByTestId('editor-toolbar-say-photo').getAttribute('aria-label')).toBe(it.photo);
  expect(screen.getByTestId('editor-toolbar-say-file').getAttribute('aria-label')).toBe(it.file);
  expect(screen.getByTestId('task-drawer-say-file-0').getAttribute('aria-label')).toBe('Togli photo.jpg');
});

it('refuses a file past the twentieth before the picker opens, and says so', async () => {
  vi.mocked(pickMedia).mockResolvedValue(PICKED);
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  writeComment();
  for (let n = 0; n < 20; n++) await act(async () => fireEvent.click(screen.getByTestId('editor-toolbar-say-photo')));
  expect(screen.getByTestId('task-drawer-say-file-19')).toBeTruthy();

  await act(async () => fireEvent.click(screen.getByTestId('editor-toolbar-say-photo')));

  expect(vi.mocked(pickMedia)).toHaveBeenCalledTimes(20);
  expect(screen.queryByTestId('task-drawer-say-file-20')).toBeNull();
  expect(screen.getByText('A comment can carry at most 20 files.')).toBeTruthy();
});

it('a failed upload from the collapsed line is a banner under that line', async () => {
  vi.mocked(pickMedia).mockResolvedValue(PICKED);
  held.upload.mockRejectedValue(new AttachmentError('There was no connection, so nothing was uploaded.', true));
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  writeComment();
  await act(async () => fireEvent.click(screen.getByTestId('editor-toolbar-say-photo')));
  fireEvent.change(screen.getByTestId('task-drawer-say'), { target: { value: 'The photo' } });
  fireEvent.blur(screen.getByTestId('task-drawer-say'));
  expect(screen.queryByTestId('task-drawer-composer')).toBeNull();

  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-say-send')));

  expect(held.comment).not.toHaveBeenCalled();
  expect(screen.getByTestId('task-drawer-attach-error').textContent).toContain('There was no connection, so nothing was uploaded.');
});

it('Retry hands the same picked entries back, so a file that uploaded keeps its id and is not sent again', async () => {
  vi.mocked(pickMedia).mockResolvedValue(PICKED);
  held.upload.mockImplementationOnce(async (_app, _tenant, _task, files: Array<{ id?: number }>) => {
    files[0].id = 55;
    throw new AttachmentError('There was no connection, so nothing was uploaded.', true);
  });
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  writeComment();
  await act(async () => fireEvent.click(screen.getByTestId('editor-toolbar-say-photo')));
  fireEvent.change(screen.getByTestId('task-drawer-say'), { target: { value: 'The photo' } });
  await act(async () => fireEvent.click(dockedSend()));

  held.upload.mockResolvedValue([55]);
  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-attach-retry')));

  expect(held.upload.mock.calls[1][3][0]).toBe(held.upload.mock.calls[0][3][0]);
  expect(held.upload.mock.calls[1][3][0]).toMatchObject({ id: 55, key: 'key-photo.jpg' });
});

it('picked files outlive the drawer with the words, and come back on the next open', async () => {
  vi.mocked(pickMedia).mockResolvedValue(PICKED);
  const { unmount } = render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  writeComment();
  await act(async () => fireEvent.click(screen.getByTestId('editor-toolbar-say-photo')));
  fireEvent.change(screen.getByTestId('task-drawer-say'), { target: { value: 'see attached' } });
  unmount();

  held.upload.mockResolvedValue([55]);
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.getByTestId('task-drawer-say-file-0').textContent).toBe('photo.jpg');
  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-say-send')));
  expect(held.comment).toHaveBeenCalledWith({}, 7, 12, 'see attached', undefined, expect.anything(), [55], false);
});

it('a send that finishes after the drawer closed does not bring its words back on the next open', async () => {
  vi.mocked(pickMedia).mockResolvedValue(PICKED);
  let land!: (ids: number[]) => void;
  held.upload.mockImplementation(() => new Promise<number[]>((resolve) => { land = resolve; }));
  const { unmount } = render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  writeComment();
  await act(async () => fireEvent.click(screen.getByTestId('editor-toolbar-say-photo')));
  fireEvent.change(screen.getByTestId('task-drawer-say'), { target: { value: 'The photo' } });
  await act(async () => { fireEvent.click(dockedSend()); });
  unmount();

  await act(async () => { land([55]); await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(held.comment).toHaveBeenCalledWith({}, 7, 12, 'The photo', undefined, expect.anything(), [55], false);

  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  expect(screen.queryByTestId('task-drawer-say-file-0')).toBeNull();
  // The pinned composer is still there (always mounted), but bare.
  expect(screen.getByTestId('task-drawer-say-open').textContent).toBe(taskDetailLabels('en').commentPlaceholder);
});

/**
 * D3: board labels — pick from the board's EXISTING labels only, `task.labels`
 * sent as the whole set, `TaskSurface.tsx`'s own `onPickLabel`/`onRemoveLabel`.
 */
it('offers only the board\'s unworn labels, and picking one sends the whole set', () => {
  held.boardLabels = [{ id: 5, name: 'Ops', color: null }, { id: 6, name: 'Blocked', color: '#ff0000' }];
  held.view = { ...held.view!, card: { ...held.view!.card, labels: [{ id: 6, name: 'Blocked', color: '#ff0000' }] } };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByText(`+ ${extra('add_label')}`));
  expect(held.choices.at(-1)!.choices).toEqual([{ value: 5, label: 'Ops' }]);

  act(() => { void held.choices.at(-1)!.onChoose(5); });
  expect(setTaskLabels).toHaveBeenCalledExactlyOnceWith({}, 7, 12, [6, 5]);
});

it('offers no "add label" once every board label is already worn', () => {
  held.boardLabels = [{ id: 6, name: 'Blocked', color: null }];
  held.view = { ...held.view!, card: { ...held.view!.card, labels: [{ id: 6, name: 'Blocked', color: null }] } };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.queryByText(`+ ${extra('add_label')}`)).toBeNull();
});

// L5: an EXPLICIT ✕, not a press on the whole chip.
it('a tap on a worn label\'s own ✕ removes it — the whole set again, less that one', () => {
  held.boardLabels = [{ id: 5, name: 'Ops', color: null }, { id: 6, name: 'Blocked', color: null }];
  held.view = { ...held.view!, card: { ...held.view!.card, labels: [{ id: 5, name: 'Ops', color: null }, { id: 6, name: 'Blocked', color: null }] } };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  const remove = screen.getByTestId('task-drawer-label-Ops-remove');
  expect(remove.getAttribute('aria-label')).toBe(`${taskDetailLabels('en').removeLabel} Ops`);
  fireEvent.click(remove);
  expect(setTaskLabels).toHaveBeenCalledExactlyOnceWith({}, 7, 12, [6]);
});

it('draws no ✕ on a label chip when the reader may not edit', () => {
  held.view = { ...held.view!, canEdit: false, card: { ...held.view!.card, labels: [{ id: 5, name: 'Ops', color: null }] } };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.getByText('Ops')).toBeTruthy();
  expect(screen.queryByTestId('task-drawer-label-Ops-remove')).toBeNull();
});

/**
 * D4: followers — the reader's own follow is `task.follow`; anybody else on
 * the task is `task.followers`, added or removed one at a time.
 */
/** Owner change: Follow/Following moved to the header, ahead of the flag — never gated on canEdit (M2). */
it('toggles the reader\'s own follow from the header icon — task.follow, on then off', () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  const button = screen.getByTestId('task-drawer-following');
  expect(button.getAttribute('aria-label')).toBe(taskDetailLabels('en').follow);
  expect(screen.queryByTestId('access-sheet')).toBeNull();
  // ONE tap opens the panel, with the switch (the reader's follow) in it; toggling it appends task.follow.
  pressFollowing('follow');
  expect(screen.getByTestId('access-sheet')).toBeTruthy();
  expect(held.accessProps!.following!.on).toBe(false);
  expect(followTask).toHaveBeenCalledExactlyOnceWith({}, 7, 12, true);
});

it('offers the header follow icon even when the reader may not edit', () => {
  held.view = { ...held.view!, canEdit: false };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.getByTestId('task-drawer-following')).toBeTruthy();
  expect(Object.keys(openFollowing())).toEqual(['follow', 'access']);
});

it('the header follow icon\'s own state flips once the store says the reader follows', () => {
  const view = render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  const button = () => screen.getByTestId('task-drawer-following');

  expect(button().getAttribute('aria-selected')).toBe('false');
  expect(button().getAttribute('aria-label')).toBe(taskDetailLabels('en').follow);

  held.view = { ...held.view!, following: true };
  view.rerender(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(button().getAttribute('aria-selected')).toBe('true');
  expect(button().getAttribute('aria-label')).toBe(taskDetailLabels('en').following);
});

// 2nd fix round (item 4): pressing the bell while already following unfollows.
it('pressing the bell while already following sends task.follow with on: false', () => {
  held.view = { ...held.view!, following: true };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  pressFollowing('follow');
  expect(followTask).toHaveBeenCalledExactlyOnceWith({}, 7, 12, false);
});

/**
 * Owner feedback: a light haptic, and a transient notice explaining the
 * toggle in each direction. Fix round: through B1's shared `useNotice()` /
 * `NoticeBanner` (`parts.tsx`) — `WithNotice` stands in for `Shell.tsx`'s own
 * `NoticeContext.Provider`, which a bare `<DrawerSheet>` render has none of.
 */
it('pressing the bell knocks lightly and shows the right notice, in each direction', () => {
  render(<WithNotice><DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} /></WithNotice>);

  pressFollowing('follow');
  expect(held.knock).toHaveBeenCalledExactlyOnceWith('light');
  expect(screen.getByTestId('notice-banner').textContent)
    .toBe("You'll be notified about changes to this task");

  cleanup();
  held.view = { ...held.view!, following: true };
  render(<WithNotice><DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} /></WithNotice>);
  pressFollowing('follow');

  expect(screen.getByTestId('notice-banner').textContent)
    .toBe("You won't be notified about this task anymore");
});

/**
 * Whole-round review, item 11: `NoticeBanner` used to be mounted in both
 * Shell and the drawer on the SAME context — both alive at once while the
 * drawer is open, both wired to `AccessibilityInfo.announceForAccessibility`,
 * so VoiceOver said the follow notice twice. The drawer's own
 * `NoticeContext.Provider` (`DrawerSheet.tsx`) shadows Shell's for every
 * descendant, so pressing the bell must never reach the OUTER (Shell-level)
 * host at all.
 */
it('the bell\'s notice never reaches Shell\'s own notice host — the drawer answers its own', () => {
  render(
    <WithNotice>
      <OuterNoticeProbe />
      <DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />
    </WithNotice>
  );

  pressFollowing('follow');

  expect(screen.getByTestId('notice-banner').textContent)
    .toBe("You'll be notified about changes to this task");
  expect(screen.getByTestId('outer-notice').textContent).toBe('');
});

/**
 * The eye — "who can see this task", matching web/desktop. Ungated, like
 * there (`TaskDetailAccessProps`'s own docblock): shown whether or not the
 * reader may edit, and a press opens `accessSheet` with the task named.
 */
it('the eye opens the access sheet, labelled "Who can see this task"', () => {
  held.view = { ...held.view!, canEdit: false };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.queryByTestId('access-sheet')).toBeNull();
  openFollowing();

  // One tap: the access content is already there, no second act to pick.
  expect(screen.getByTestId('access-sheet')).toBeTruthy();
  expect(held.accessProps).toMatchObject({ tenantId: 7, taskId: 12, canEdit: false });
});

// Finding 6: the same gate `TaskActions`' own "Add to space" row uses — null
// (an old server) draws no Add either.
it('the eye passes canEdit: true only when the drawer itself says true', () => {
  held.view = { ...held.view!, canEdit: null as unknown as boolean };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  pressFollowing('access');

  expect(held.accessProps).toMatchObject({ canEdit: false });
});

/**
 * Finding 2: "Add to space" hands off to the drawer's own ⋯ "spaces" step
 * (`TaskActions`'s `asking === 'spaces'`) rather than driving a simplified
 * flow of its own — transfer, subtask inclusion and make-home/remove come
 * with it for free.
 */
it('add to space closes the access sheet, then opens the drawer\'s own spaces step', async () => {
  held.view = { ...held.view!, canEdit: true };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  pressFollowing('access');
  expect(screen.getByTestId('access-sheet')).toBeTruthy();

  fireEvent.click(screen.getByTestId('access-sheet-add'));
  // The access sheet's own pop settles before `TaskActions` opens over it
  // (mirrors `MergeSheet`'s post-`settle` `onMerged`).
  expect(screen.queryByTestId('access-sheet')).toBeNull();
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

  expect(held.actions.at(-1)).toMatchObject({ card: { id: 12 }, opening: 'spaces', drawer: { canEdit: true } });
});

// L5 (2nd fix round): an explicit ✕, not a bare tap on the whole chip.
it('a follower\'s own ✕ removes that one person — task.followers, on: false', () => {
  held.view = { ...held.view!, people: [{ id: 9, name: 'Bo', initials: 'B', assignee: false }] } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  const remove = screen.getByTestId('task-drawer-follower-Bo-remove');
  expect(remove.getAttribute('aria-label')).toBe(taskDetailLabels('en').peopleRemove('Bo'));
  fireEvent.click(remove);
  expect(setTaskFollower).toHaveBeenCalledExactlyOnceWith({}, 7, 12, 9, false);
});

/**
 * Owner-approved change: a task where every board it is on is the reader's
 * own personal board (`view.onlyMine`, `packages/core/view/drawer.ts`'s
 * `onlyMine()`) has no audience but the reader, so Follow, the follower chips
 * and "add person" are controls over nobody — and "add person" was a control
 * the server always refused there.
 */
it('hides the bell, follower chips and "add person" on a personal-only task', () => {
  held.people = ROSTER;
  held.view = {
    ...held.view!, onlyMine: true, following: true, followerIds: [2], me: 1,
    people: [{ id: 9, name: 'Bo', initials: 'B', assignee: false }],
  } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  // The control stays (who can see this task), but neither follow act is on its sheet.
  expect(Object.keys(openFollowing())).toEqual(['access']);
  expect(screen.queryByTestId('task-drawer-follower-Bo-remove')).toBeNull();
  expect(screen.queryByText(`+ ${taskDetailLabels('en').chipFollower}`)).toBeNull();
});

it('shows them again once the same task is linked to a shared board', () => {
  held.people = ROSTER;
  held.view = {
    ...held.view!, onlyMine: false, following: true, followerIds: [2], me: 1,
    people: [{ id: 9, name: 'Bo', initials: 'B', assignee: false }],
  } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(Object.keys(openFollowing())).toContain('follow');
  expect(screen.getByTestId('task-drawer-follower-Bo-remove')).toBeTruthy();
  // OWNER REDESIGN (item 4): the row's own "+" ghost reads the same singular
  // "Follower" word as the chip now, never the web/desktop's `addPerson`.
  expect(screen.getByText(`+ ${taskDetailLabels('en').chipFollower}`)).toBeTruthy();
});

/**
 * Fix round: through the REAL store — `drawerRows`/`shapeDrawer`/`onlyMine`
 * (`@piju/core/view/drawer`, not mocked by this file's own top `vi.mock` of
 * that module, which only overrides `drawer`/`subtaskOrder`/`taskFields`) —
 * rather than a fixture with `onlyMine` set by hand. Proves the hardening
 * (item 2 of the fix round: followers ⊆ {me}, assignee null or me) actually
 * reaches the drawer, not just that the UI reacts to the flag correctly.
 */
it('hides the controls on a personal-only task computed by the real store, and shows them once a colleague is on it', async () => {
  const db = await freshDb();
  const PERSONAL = 90;

  await db.run(
    `insert into spaces (tenant_id, id, name, color, icon, icon_emoji, icon_url, visibility,
                         is_personal_mine, archived_at, updated_at)
     values (?,?,?,?,?,?,?,?,?,?,?)`,
    [7, PERSONAL, 'My board', null, null, null, null, 'private', 1, null, null]
  );
  await db.run(
    "insert into tasks (tenant_id, id, space_id, title, type, priority) values (?,?,?,?,?,?)",
    [7, 12, PERSONAL, 'Solo errand', 'task', 'medium']
  );
  await db.run(
    'insert into links (tenant_id, task_id, space_id, section_id, rank, is_home) values (?,?,?,?,?,?)',
    [7, 12, PERSONAL, null, 'a', 1]
  );
  await db.run('insert into identity (who, id, name, initials) values (1,?,?,?)', [1, 'Me', 'M']);

  const solo = shapeDrawer((await drawerRows(db, 7, 12))!, '2026-09-21');
  expect(solo.onlyMine).toBe(true);

  held.view = solo;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  // The control stays (who can see this task), but neither follow act is on its sheet.
  expect(Object.keys(openFollowing())).toEqual(['access']);

  cleanup();

  // A colleague follows it — this device just never pulled the (now shared,
  // or lost) board that says so; the followers row alone must bring it back.
  await db.run('insert into followers (tenant_id, task_id, user_id) values (?,?,?)', [7, 12, 999]);

  const withColleague = shapeDrawer((await drawerRows(db, 7, 12))!, '2026-09-21');
  expect(withColleague.onlyMine).toBe(false);

  held.view = withColleague;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(Object.keys(openFollowing())).toContain('follow');
});

it('never offers to remove the assignee as a follower — that reassigns, elsewhere', () => {
  held.view = { ...held.view!, people: [{ id: 9, name: 'Bo', initials: 'B', assignee: true }] } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  // Only the header's own priority/⋯ and the Follow/add-person chips remain.
  expect(screen.queryByText('Bo')).toBeNull();
});

// Second layout round: no follower yet means no Followers row (Todoist rule)
// — the "Followers" chip opens the same picker the row's own ghost used to.
it('adds a follower from the workspace directory through the "Followers" chip — task.followers, on: true', () => {
  held.people = [{ id: 9, name: 'Bo', initials: 'B' }];
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.queryByTestId('task-drawer-field-followers')).toBeNull();
  expect(screen.queryByTestId('task-drawer-chip-add-followers')).toBeNull();
  pressFollowing('add-follower');
  expect(held.choices.at(-1)!.choices).toEqual([{ value: 9, label: 'Bo', avatar: { initials: 'B', avatar: null } }]);

  act(() => { void held.choices.at(-1)!.onChoose(9); });
  expect(setTaskFollower).toHaveBeenCalledExactlyOnceWith({}, 7, 12, 9, true);
});

// OWNER REDESIGN (item 3), fix round item 2: "Assigned to" is the icon's own
// accessibility label now, not the row's — a plain (non-`accessible`) View's
// `accessibilityLabel` is invisible to VoiceOver on iOS, so the label moved
// onto the `fieldIcon` box itself (see DrawerSheet.tsx). The disc and bare
// name are the row's visible value. The disc is initials-only: the local
// `people` table carries no avatar URL for any phone build yet
// (`packages/core/store/schema.ts`'s `people` table), so `Avatar` always
// falls back the same way it does for anybody with no photo.
it('draws Assigned to as the row\'s icon\'s own accessibility label, first, with the disc and name as its value', () => {
  held.view = { ...held.view!, card: { ...held.view!.card, assignee: { id: 5, name: 'Dee', initials: 'DE' } } };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.getByTestId('task-drawer-field-assignee').querySelector('[aria-label]')?.getAttribute('aria-label')).toBe(taskDetailLabels('en').assignedTo);
  expect(screen.getByTestId('task-drawer-assignee').textContent).toContain('Dee');
  // The pill (still the initials disc's fallback text beside it) never repeats the row's own label.
  expect(screen.getByTestId('task-drawer-assignee').textContent).not.toContain(taskDetailLabels('en').assignedTo);
});

// OWNER REDESIGN (item 3), fix round item 2: every icon-led row's icon
// carries the old label word as its own accessibility label, Notify
// me/Labels/Followers included — see the note above on why it is the icon,
// not the row.
it('carries the old label words as each field row\'s icon\'s own accessibility label', () => {
  held.people = [{ id: 9, name: 'Bo', initials: 'B' }];
  held.view = {
    ...held.view!,
    card: { ...held.view!.card, labels: [{ id: 1, name: 'Ops', color: null }], dueDate: '2099-01-10' },
    reminders: [{ offset: 30 }],
    people: [{ id: 9, name: 'Bo', initials: 'B', assignee: false }],
  } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  expect(screen.getByTestId('task-drawer-field-notify').querySelector('[aria-label]')?.getAttribute('aria-label')).toBe(taskDetailLabels('en').notifyMe);
  expect(screen.getByTestId('task-drawer-field-labels').querySelector('[aria-label]')?.getAttribute('aria-label')).toBe(taskDetailLabels('en').labels);
  expect(screen.getByTestId('task-drawer-field-followers').querySelector('[aria-label]')?.getAttribute('aria-label')).toBe(taskDetailLabels('en').followersLabel);
});

// Decision 1: one labelled row per field, Assigned to first, then Notify me,
// then Labels, then Followers (each its own `fieldRow`).
it('lists the field rows in order: Assigned to, Notify me, Labels, then Followers', () => {
  held.view = {
    ...held.view!,
    card: { ...held.view!.card, assignee: { id: 5, name: 'Dee', initials: 'DE' }, labels: [{ id: 1, name: 'Ops', color: null }], dueDate: '2099-01-10' },
    // Second layout round: every row hides itself once empty, so all four
    // need a value to prove their ORDER rather than their presence.
    reminders: [{ offset: 30 }],
    people: [{ id: 9, name: 'Bo', initials: 'B', assignee: false }],
  };
  held.people = [{ id: 6, name: 'Eve', initials: 'EV' }];
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  const order = ['task-drawer-field-assignee', 'task-drawer-field-notify', 'task-drawer-field-labels', 'task-drawer-field-followers']
    .map((id) => screen.getByTestId(id));

  for (let i = 1; i < order.length; i += 1) {
    expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
});

it('opening the assignee picker offers Nobody, then every person with their own disc', () => {
  held.people = [{ id: 5, name: 'Dee', initials: 'DE' }, { id: 6, name: 'Eve', initials: 'EV' }];
  held.view = { ...held.view!, card: { ...held.view!.card, assignee: { id: 5, name: 'Dee', initials: 'DE' } } };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-assignee'));
  expect(held.choices.at(-1)!.choices).toEqual([
    { value: -1, label: strings.nobody },
    { value: 5, label: 'Dee', avatar: { initials: 'DE', avatar: null } },
    { value: 6, label: 'Eve', avatar: { initials: 'EV', avatar: null } },
  ]);
});

/**
 * Owner bug (8eef9d32): the assignee picker offered every workspace member,
 * not just who can see the task's board. `storedPeople(db, tenant, spaceId)`
 * narrows the OFFER; a colleague off the board still needs a NAME when an
 * existing @mention in a comment points at them (the composer's `people`,
 * `onBoard: false`, never dropped outright).
 */
it('offers only the task\'s board in the assignee picker, and keeps naming an off-board colleague for mentions', () => {
  held.people = [{ id: 5, name: 'Dee', initials: 'DE' }, { id: 6, name: 'Eve', initials: 'EV' }];
  held.boardPeople = [{ id: 5, name: 'Dee', initials: 'DE' }];
  held.view = { ...held.view!, card: { ...held.view!.card, assignee: { id: 5, name: 'Dee', initials: 'DE' } } };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-assignee'));
  expect(held.choices.at(-1)!.choices).toEqual([
    { value: -1, label: strings.nobody },
    { value: 5, label: 'Dee', avatar: { initials: 'DE', avatar: null } },
  ]);

  fireEvent.click(screen.getByTestId('task-drawer-say-open'));
  expect(held.rich!.people).toEqual([
    { id: 5, name: 'Dee', initials: 'DE', onBoard: true },
    { id: 6, name: 'Eve', initials: 'EV', onBoard: false },
  ]);
});

/**
 * Fix round item 5: `storedPeople(..., spaceId)` still being read (mount, or
 * a board change) must not read as "nobody's on the board" — the editor's
 * mention seed is sent once, so an @ list that opened empty here never gets a
 * second chance. Everyone stays offered/named until the real answer lands.
 */
it('offers and names everyone while the board-scoped read is still in flight, never an empty list', () => {
  held.people = [{ id: 5, name: 'Dee', initials: 'DE' }, { id: 6, name: 'Eve', initials: 'EV' }];
  held.boardPeopleLoading = true;
  held.view = { ...held.view!, card: { ...held.view!.card, assignee: { id: 5, name: 'Dee', initials: 'DE' } } };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-assignee'));
  expect(held.choices.at(-1)!.choices).toEqual([
    { value: -1, label: strings.nobody },
    { value: 5, label: 'Dee', avatar: { initials: 'DE', avatar: null } },
    { value: 6, label: 'Eve', avatar: { initials: 'EV', avatar: null } },
  ]);

  fireEvent.click(screen.getByTestId('task-drawer-say-open'));
  expect(held.rich!.people).toEqual([
    { id: 5, name: 'Dee', initials: 'DE', onBoard: true },
    { id: 6, name: 'Eve', initials: 'EV', onBoard: true },
  ]);
});

/**
 * Owner ask: real photos. `PersonRow.avatar` is a remote, bearer-only URL
 * (`GET /api/v1/people/{id}/photo`) — `usePersonPhotos` fetches it with the
 * device's own credential (`cachePersonPhoto`, mirroring `cacheOwnPhoto`) and
 * only the LOCAL file it hands back reaches `Avatar`.
 */
it('fetches a colleague\'s photo with the device credential and draws the cached file, not the bare URL', async () => {
  held.cachePersonPhoto.mockResolvedValue('file:///cache/people-photos/5');
  held.people = [{ id: 5, name: 'Dee', initials: 'DE', avatar: 'https://piju.test/api/v1/people/5/photo' }];
  held.view = {
    ...held.view!,
    card: { ...held.view!.card, assignee: { id: 5, name: 'Dee', initials: 'DE', avatar: 'https://piju.test/api/v1/people/5/photo' } },
  };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  await waitFor(() => expect(held.cachePersonPhoto).toHaveBeenCalledWith(5, 'https://piju.test/api/v1/people/5/photo', 'device-token', 7, 'https://piju.test'));

  await waitFor(() => {
    const image = screen.getByTestId('task-drawer-assignee').querySelector('img');

    expect(image?.getAttribute('src')).toBe('file:///cache/people-photos/5');
  });

  fireEvent.click(screen.getByTestId('task-drawer-assignee'));
  expect(held.choices.at(-1)!.choices).toContainEqual(
    { value: 5, label: 'Dee', avatar: { initials: 'DE', avatar: 'file:///cache/people-photos/5' } }
  );
});

/**
 * Adversarial round finding: `usePersonPhotos` reads `people` through
 * `useView`, which answers a NEW array on every `app.revision` bump (a sync
 * landing, a queue draining) whether or not anybody's own row changed. The
 * old code's effect cleanup set `alive = false` on its OWN in-flight fetch
 * when the re-render re-ran the effect — and because `fetchedUrl` had
 * already marked that url done, the re-run skipped it too, so the fetch that
 * was still on its way resolved into a closure nobody was listening to any
 * more and the face never appeared. A `mounted` ref that goes false only on
 * unmount fixes it — this pins the regression by re-rendering mid-fetch.
 */
it('still shows the photo after a re-render lands mid-fetch, and fetches it only once', async () => {
  let settle!: (uri: string | null) => void;
  held.cachePersonPhoto.mockReturnValue(new Promise<string | null>((resolve) => { settle = resolve; }));
  held.people = [{ id: 5, name: 'Dee', initials: 'DE', avatar: 'https://piju.test/api/v1/people/5/photo' }];
  held.view = {
    ...held.view!,
    card: { ...held.view!.card, assignee: { id: 5, name: 'Dee', initials: 'DE', avatar: 'https://piju.test/api/v1/people/5/photo' } },
  };
  const view = render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  await waitFor(() => expect(held.cachePersonPhoto).toHaveBeenCalledTimes(1));

  // A sync landing while the fetch above is still in flight: `storedPeople`
  // answers a fresh array, same content, the shape `useView` actually takes.
  held.people = [{ id: 5, name: 'Dee', initials: 'DE', avatar: 'https://piju.test/api/v1/people/5/photo' }];
  await act(async () => view.rerender(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />));

  await act(async () => settle('file:///cache/people-photos/5-abc'));

  await waitFor(() => {
    const image = screen.getByTestId('task-drawer-assignee').querySelector('img');

    expect(image?.getAttribute('src')).toBe('file:///cache/people-photos/5-abc');
  });

  // Deduped by url — the re-render must not have started a second fetch.
  expect(held.cachePersonPhoto).toHaveBeenCalledTimes(1);
});

/**
 * Adversarial round finding: fetching the WHOLE roster on every open asked
 * the network (and wrote a file) for every colleague in the workspace,
 * whether or not this visit ever drew them — nothing but the assignee has a
 * face on screen until a picker opens.
 */
it('fetches only the assignee up front; the rest of the roster only once the assign picker opens', async () => {
  held.cachePersonPhoto.mockResolvedValue('file:///cache/people-photos/x');
  held.people = [
    { id: 5, name: 'Dee', initials: 'DE', avatar: 'https://piju.test/api/v1/people/5/photo' },
    { id: 6, name: 'Eve', initials: 'EV', avatar: 'https://piju.test/api/v1/people/6/photo' },
  ];
  held.view = {
    ...held.view!,
    card: { ...held.view!.card, assignee: { id: 5, name: 'Dee', initials: 'DE', avatar: 'https://piju.test/api/v1/people/5/photo' } },
  };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  await waitFor(() => expect(held.cachePersonPhoto).toHaveBeenCalledWith(5, expect.any(String), expect.any(String), expect.any(Number), expect.any(String)));
  expect(held.cachePersonPhoto).not.toHaveBeenCalledWith(6, expect.any(String), expect.any(String), expect.any(Number), expect.any(String));

  fireEvent.click(screen.getByTestId('task-drawer-assignee'));

  await waitFor(() => expect(held.cachePersonPhoto).toHaveBeenCalledWith(
    6, 'https://piju.test/api/v1/people/6/photo', 'device-token', 7, 'https://piju.test'
  ));
});

/**
 * A fetch that fails (offline, a revoked token, a 404) is silent —
 * `cachePersonPhoto`'s own rule, "a face is decoration". The initials the
 * server already sent are drawn either way.
 */
it('keeps the initials disc when the photo fetch fails, without erroring', async () => {
  held.cachePersonPhoto.mockResolvedValue(null);
  held.people = [{ id: 5, name: 'Dee', initials: 'DE', avatar: 'https://piju.test/api/v1/people/5/photo' }];
  held.view = {
    ...held.view!,
    card: { ...held.view!.card, assignee: { id: 5, name: 'Dee', initials: 'DE', avatar: 'https://piju.test/api/v1/people/5/photo' } },
  };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  await waitFor(() => expect(held.cachePersonPhoto).toHaveBeenCalled());

  expect(screen.getByTestId('task-drawer-assignee').querySelector('img')).toBeNull();
  expect(screen.getByTestId('task-drawer-assignee').textContent).toContain('DE');
});

/**
 * D4: dependencies, both directions — `task.depend`, hosting the shared
 * `DependencyList` (real component, not mocked: its own "+" and "✕" carry
 * their documented `testID`s).
 */
// Second layout round: no dependency exists yet, so the ONLY way to add one
// is the chip row now (the ⋯ carries no drawerAdds any more) — see the
// "hides entirely when empty" tests above.
it('adds a "blocked by" link from a same-board candidate, from the chip row — task.depend, on: true', async () => {
  held.dependencyCandidates = [{ id: 40, title: 'Book the van' }];
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-chip-add-blocked-by'));
  expect(screen.getByText('Book the van')).toBeTruthy();

  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-depend-option-40')));
  expect(dependOn).toHaveBeenCalledExactlyOnceWith({}, 7, 12, 40, true);
});

it('adds a "blocking" link naming the OTHER task as task_id, from the chip row — task.depend, on: true', async () => {
  held.dependencyCandidates = [{ id: 40, title: 'Book the van' }];
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-chip-add-blocking'));
  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-depend-option-40')));

  expect(dependOn).toHaveBeenCalledExactlyOnceWith({}, 7, 40, 12, true);
});

// L4 (2nd fix round): the search field filters candidates as the reader types.
it('the dependency picker\'s search field filters candidates by title as the reader types', () => {
  held.dependencyCandidates = [{ id: 40, title: 'Book the van' }, { id: 41, title: 'Print flyers' }];
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-chip-add-blocked-by'));

  expect(screen.getByText('Book the van')).toBeTruthy();
  expect(screen.getByText('Print flyers')).toBeTruthy();

  fireEvent.change(screen.getByTestId('task-drawer-depend-search'), { target: { value: 'van' } });

  expect(screen.getByText('Book the van')).toBeTruthy();
  expect(screen.queryByText('Print flyers')).toBeNull();
});

it('removing a "blocked by" link keeps this task as task_id', () => {
  held.view = { ...held.view!, waitingFor: [{ id: 40, title: 'Book the van', done: false }] };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-dependencies-blocked_by-40-remove'));
  expect(dependOn).toHaveBeenCalledExactlyOnceWith({}, 7, 12, 40, false);
});

it('removing a "blocking" link names the OTHER task as task_id', () => {
  held.view = { ...held.view!, waitingOnThis: [{ id: 40, title: 'Book the van', done: false }] };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-dependencies-blocking-40-remove'));
  expect(dependOn).toHaveBeenCalledExactlyOnceWith({}, 7, 40, 12, false);
});

it('never offers a task already linked, in either direction, as a candidate to add', () => {
  held.dependencyCandidates = [{ id: 40, title: 'Book the van' }, { id: 41, title: 'Print flyers' }];
  held.view = { ...held.view!, waitingFor: [{ id: 40, title: 'Book the van', done: false }] };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-dependencies-blocked_by-add'));
  expect(screen.queryByTestId('task-drawer-depend-option-40')).toBeNull();
  expect(screen.getByTestId('task-drawer-depend-option-41')).toBeTruthy();
});

// L3, test gap: `dependencyWalk` returning `null` (too deep to verify) REFUSES
// — it must not read as "cannot say, allow it", the desktop's own rule.
it('refuses to add a dependency when the cycle walk cannot say (null), both directions', async () => {
  vi.mocked(dependencyWalk).mockResolvedValueOnce(null);
  held.dependencyCandidates = [{ id: 40, title: 'Book the van' }];
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-chip-add-blocked-by'));
  await act(async () => fireEvent.click(screen.getByTestId('task-drawer-depend-option-40')));

  expect(dependOn).not.toHaveBeenCalled();
  expect(screen.getByText('That would make a loop')).toBeTruthy();
});

/**
 * D4: custom fields — the home board's own, hosting the shared
 * `CustomFieldList` (real component). `task.field` carries whatever it reports.
 */
it('a text field saves on blur — task.field with the typed value', () => {
  held.taskFields = [{ id: 3, name: 'PO number', type: 'text', choices: [], choiceColors: {}, value: null }];
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  const field = screen.getByTestId('task-drawer-fields-3-control');
  fireEvent.change(field, { target: { value: '4471' } });
  fireEvent.blur(field);

  expect(setTaskField).toHaveBeenCalledExactlyOnceWith({}, 7, 12, 3, '4471');
});

it('a checkbox field saves the instant it is pressed', () => {
  held.taskFields = [{ id: 3, name: 'Urgent?', type: 'checkbox', choices: [], choiceColors: {}, value: null }];
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-fields-3-control'));
  expect(setTaskField).toHaveBeenCalledExactlyOnceWith({}, 7, 12, 3, '1');
});

/**
 * Fix round: the date field's own calendar — `CustomFieldDatePicker.calc`
 * narrowed to `ScheduleCalendarCalc` (packages/ui, this round) is what makes
 * a real grid open here at all, over `WhenSheet.tsx`'s own identical
 * calculator (`fieldCalc`).
 */
it('a date field opens the real calendar and saves the picked day', () => {
  held.taskFields = [{ id: 3, name: 'Due', type: 'date', choices: [], choiceColors: {}, value: null }];
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-fields-3-control-open'));
  fireEvent.click(screen.getByTestId(`task-drawer-fields-3-control-calendar-day-${'2026-09-21'}`));

  expect(setTaskField).toHaveBeenCalledExactlyOnceWith({}, 7, 12, 3, '2026-09-21');
});

/**
 * D4/D8: subtask reorder — Move up / Move down over the real sibling rank
 * (`subtaskOrder()`), never the drawer's own done-then-id display order.
 */
/**
 * OWNER FIX ROUND: no separate ⋯ — a subtask's own long press opens the same
 * `TaskActions` any row's hold does (`held.actions`, the shared mock), now
 * handed `move` when it is one of THIS task's subtasks.
 */
it('Move down sends task.move naming the new previous sibling as after_id', async () => {
  held.view = {
    ...held.view!,
    subtasks: [
      { id: 30, tenantId: 7, done: false, clientToken: null },
      { id: 31, tenantId: 7, done: false, clientToken: null },
      { id: 32, tenantId: 7, done: false, clientToken: null },
    ],
  } as unknown as Drawer;
  held.subtaskOrder = [30, 31, 32];
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  // iOS: the row's native hold menu (`SubtaskHold`) carries the rows — no JS long press.
  expect(screen.queryByTestId('task-row-hold-30')).toBeNull();
  const move = held.holds.get(30)!.move!;

  expect(move.canUp).toBe(false);
  expect(move.canDown).toBe(true);
  await act(async () => move.onDown());

  expect(moveTask).toHaveBeenCalledExactlyOnceWith({}, 7, 30, { afterId: 31 });
});

it('Move up on the first sibling is disabled; on the second it sends before_id, the new first', async () => {
  held.view = {
    ...held.view!,
    subtasks: [
      { id: 30, tenantId: 7, done: false, clientToken: null },
      { id: 31, tenantId: 7, done: false, clientToken: null },
    ],
  } as unknown as Drawer;
  held.subtaskOrder = [30, 31];
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  // iOS: the row's native hold menu (`SubtaskHold`) carries the rows.
  const move = held.holds.get(31)!.move!;

  expect(move.canUp).toBe(true);
  await act(async () => move.onUp());

  expect(moveTask).toHaveBeenCalledExactlyOnceWith({}, 7, 31, { beforeId: 30 });
});

// OWNER FIX ROUND, 2nd fix round (item 3): the inline "Add sub-task" row
// under the last sub-task — the SAME path as the bottom bar's own, never a
// second inline-field one.
it('the inline "Add sub-task" row opens Capture, preset to this task, the same as the bottom bar\'s', () => {
  held.view = { ...held.view!, subtasks: [{ id: 30, tenantId: 7, done: false, clientToken: null }] } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} clientToken="T12" onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-add-subtask-inline'));
  expect(openCapture).toHaveBeenCalledWith({ spaceId: 1 }, { id: 12, clientToken: 'T12' });
});

it('hands the drawer\'s OWN ⋯ no move at all — that is the subtask\'s alone', () => {
  held.view = { ...held.view!, subtasks: [{ id: 30, tenantId: 7, done: false, clientToken: null }] } as unknown as Drawer;
  held.subtaskOrder = [30];
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  fireEvent.click(screen.getByTestId('task-drawer-more'));
  expect(held.more!.card).toBeTruthy();
  expect(held.more).not.toHaveProperty('move');
});

/**
 * D4: comment edit/delete, wired through to the queue writers — the sheet's
 * own drive is `TaskComments.test.tsx`; this proves DrawerSheet hands it the
 * real commands rather than a placeholder.
 */
it('wires the comment thread\'s edit and delete to comment.update and comment.delete', async () => {
  held.view = { ...held.view!, comments: [{ id: 8, who: 'Ada', initials: 'A', body: 'Old', when: null, edited: false, pending: false, mine: true }] };
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  await act(async () => held.thread!.onEdit(8, 'New'));
  expect(editComment).toHaveBeenCalledExactlyOnceWith({}, 7, 8, 'New');

  await act(async () => held.thread!.onDelete(8));
  expect(deleteComment).toHaveBeenCalledExactlyOnceWith({}, 7, 8);
});

/**
 * Long-press, then move: the subtask checklist is `useDragReorder`'s own lane,
 * as My tasks' rows are — on iOS the native row's drag over the list's drop
 * zone, elsewhere the JS lift (menu on the let-go, drag once the finger
 * moves). Rows are 50pt, stacked in drawing order; a drop is `task.move`
 * among the siblings, as the web drawer's own `subtaskDrag.ts` drop is.
 */
const threeSubtasks = (): void => {
  held.view = {
    ...held.view!,
    subtasks: [30, 31, 32].map((id) => ({ id, tenantId: 7, done: false, clientToken: null })),
  } as unknown as Drawer;
  held.subtaskOrder = [30, 31, 32];
};

function layOutSubtasks(): void {
  [30, 31, 32].forEach((id, at) => act(() => held.animated[`drag-row:${id}`].onLayout({ nativeEvent: { layout: { x: 0, y: at * 50, width: 320, height: 50 } } })));
}

async function settle(): Promise<void> {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

it('iOS: a subtask dragged by its native hold to the top is task.move before the first sibling', async () => {
  vi.mocked(moveTask).mockClear();
  threeSubtasks();
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  layOutSubtasks();

  expect(held.dragRows.get(32)!.draggable).toBe(true);
  act(() => held.dragRows.get(32)!.onDragBegin());
  act(() => held.zone!.onDragMove({ nativeEvent: { y: 10, windowY: 10 } }));
  act(() => held.zone!.onDrop());
  act(() => held.dragRows.get(32)!.onDragEnd());
  await settle();

  expect(moveTask).toHaveBeenCalledExactlyOnceWith({}, 7, 32, { beforeId: 30 });
  expect(held.touch).toHaveBeenCalled();
});

it('elsewhere: a long press lets go into the menu, and moved on it drags, as a My tasks row does', async () => {
  vi.mocked(moveTask).mockClear();
  held.native = false;
  threeSubtasks();
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  layOutSubtasks();
  // The drag's responder is the one spread on the sheet's root, found by its own handler.
  const root = held.pans.find((one) => one.handlers.onMoveShouldSetResponderCapture === held.sheetRoot!.onMoveShouldSetResponderCapture)!.config;

  // Held and let go where it was pressed: the row's menu, and no write.
  act(() => held.rows.get(31)!.onLongPress({ x: 10, y: 20 }));
  act(() => held.rows.get(31)!.onPressOut());
  expect(held.actions.at(-1)!.card.id).toBe(31);
  expect(moveTask).not.toHaveBeenCalled();

  // Held, then moved up past its neighbour: a drag, and no menu.
  act(() => held.rows.get(32)!.onLongPress({ x: 10, y: 20 }));
  let claimed = false;

  act(() => { claimed = root.onMoveShouldSetPanResponderCapture({}, { dx: 0, dy: 10 }); });
  act(() => held.rows.get(32)!.onPressOut());
  act(() => root.onPanResponderMove({}, { dx: 0, dy: -70, moveY: 300 }));
  act(() => root.onPanResponderRelease({}, { dx: 0, dy: -70 }));
  await settle();

  expect(claimed).toBe(true);
  expect(held.actions.some((one) => one.card.id === 32)).toBe(false);
  expect(moveTask).toHaveBeenCalledExactlyOnceWith({}, 7, 32, { afterId: 30 });
});

it('the completion toggle is a checkbox named for the task', async () => {
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  await screen.findByTestId('task-drawer-completion-toggle');

  expect(held.toggleProps.accessibilityRole).toBe('checkbox');
  expect(held.toggleProps.accessibilityLabel).toBe(held.toggleProps.accessibilityLabel.trim());
  expect(held.toggleProps.accessibilityLabel).not.toMatch(/^(Mark done|Reopen)/i);
});

/** P8: the panel's "+ Follower" is offered to an editor while somebody is left to add, and never to a reader who may not edit (nor its ✕). */
it('offers "+ Follower" and ✕ on the panel only to a reader who may edit', () => {
  held.people = [{ id: 9, name: 'Bo', initials: 'B' }, { id: 10, name: 'Cy', initials: 'C' }];
  held.view = { ...held.view!, people: [{ id: 9, name: 'Bo', initials: 'B', assignee: false }] } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  expect(Object.keys(openFollowing())).toEqual(['follow', 'add-follower', 'access']);
  expect(held.accessProps!.following!.onRemove).toBeTypeOf('function');
  cleanup();

  held.view = { ...held.view!, canEdit: false } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  expect(Object.keys(openFollowing())).toEqual(['follow', 'access']);
  expect(held.accessProps!.following!.onRemove).toBeUndefined();
});

/** The panel's ✕ appends task.followers off, exactly as the chip's own does. */
it('removes a follower from the panel — task.followers, on: false', () => {
  held.view = { ...held.view!, people: [{ id: 9, name: 'Bo', initials: 'B', assignee: false }] } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);
  openFollowing();

  expect(held.accessProps!.following!.people).toEqual([{ id: 9, name: 'Bo', initials: 'B' }]);
  act(() => held.accessProps!.following!.onRemove!(9));
  expect(setTaskFollower).toHaveBeenCalledExactlyOnceWith({}, 7, 12, 9, false);
});

/**
 * O13: a follower chip and a comment author draw the person's photo (the cached
 * local file, through the one `usePersonPhotos` path), initials otherwise — and
 * the image is absolutely filled inside a box with an explicit size, so a
 * full-resolution photo cannot size its own box (0438b603's stripe).
 */
it('draws follower chips with their cached photo and hands the thread the authors\' photos, absolutely filled; initials without one', async () => {
  held.cachePersonPhoto.mockImplementation(async (id: number) => (id === 9 ? 'file:///cache/people-photos/9' : null));
  held.view = {
    ...held.view!,
    people: [
      { id: 9, name: 'Bo', initials: 'BO', avatar: 'https://piju.test/api/v1/people/9/photo', assignee: false },
      { id: 8, name: 'Cy', initials: 'CY', avatar: null, assignee: false },
    ],
    comments: [{
      id: 5, who: 'Bo', initials: 'BO', authorId: 9, avatar: 'https://piju.test/api/v1/people/9/photo', body: 'hi', when: null,
      edited: false, pending: false, mine: false, reactions: null, files: [],
    }],
  } as unknown as Drawer;
  render(<DrawerSheet tenantId={7} taskId={12} onClose={vi.fn()} />);

  await waitFor(() => expect(screen.getByTestId('task-drawer-field-followers').querySelector('img')).toBeTruthy());
  const chipFace = screen.getByTestId('task-drawer-field-followers').querySelector('img');

  expect(chipFace?.getAttribute('src')).toBe('file:///cache/people-photos/9');
  expect(getComputedStyle(chipFace!).position).toBe('absolute');
  expect(getComputedStyle(chipFace!.parentElement!).width).toBe('18px');
  // The comment thread is handed the same cached file, by author id.
  expect(held.thread!.photos[9]).toBe('file:///cache/people-photos/9');
  // Cy has no photo: the initials stay.
  expect(screen.getByTestId('task-drawer-field-followers').textContent).toContain('CY');
  expect(held.cachePersonPhoto).toHaveBeenCalledTimes(1);
});
