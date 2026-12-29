// @vitest-environment jsdom
/**
 * Manage note templates: the list (a rename in the row, delete behind a confirm,
 * a read-only row without actions), the edit page (name, title and body posted
 * as `notes/templates/{id}/update`, only what changed) and offline.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { OnlineError } from '@piju/core/wire/online';

type Button = { text: string; style?: string; onPress?: () => void };

const held = vi.hoisted(() => ({
  templates: [] as unknown[],
  workspaces: [] as unknown[],
  post: vi.fn(async (..._args: unknown[]) => ({ success: true }) as Record<string, unknown>),
  alert: vi.fn((_title: string, _body?: string, _buttons?: Button[]) => {}),
  notice: vi.fn(),
  syncAfter: vi.fn(async () => {}),
  offline: false,
  floor: false,
  rich: undefined as undefined | Record<string, any>,
  flushed: null as string | null,
  refresh: (() => {}) as () => void,
  /** Every `navigation.setOptions` call, merged: what the header holds now. */
  options: {} as Record<string, any>,
  tabOptions: vi.fn(),
  guarded: false,
  remove: undefined as undefined | ((event: { data: { action: unknown } }) => void),
}));
const nav = vi.hoisted(() => {
  const setOptions = (next: Record<string, unknown>) => { Object.assign(held.options, next); };

  return { setOptions, dispatch: vi.fn(), getParent: () => ({ setOptions: (o: unknown) => held.tabOptions(o) }), addListener: () => () => {} };
});

vi.mock('@react-navigation/native', () => ({ useNavigation: () => nav,
  usePreventRemove: (guarded: boolean, remove: typeof held.remove) => { held.guarded = guarded; held.remove = remove; },
}));
vi.mock('../../TaskHold', () => ({ NATIVE_HOLD: false }));
vi.mock('../SpaceCreateScreen', async (original) => ({ refusal: (await original<typeof import('../SpaceCreateScreen')>()).refusal }));
vi.mock('@react-navigation/elements', () => ({ useHeaderHeight: () => 0 }));
// The ⋯ as a plain row of buttons, one per item, so a test presses Edit / Rename / Delete by name.
vi.mock('../../MoreMenu', () => ({
  HoldMenu: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  MoreMenu: ({ groups, testID }: { groups: { items: { key: string; label: string; disabled?: boolean; detail?: string; onPress: () => void }[] }[]; testID: string }) => (
    <div data-testid={testID}>
      {groups[0].items.map((item) => (
        <button key={item.key} data-testid={`${testID}-${item.key}`} aria-disabled={item.disabled === true} data-detail={item.detail} onClick={item.onPress}>{item.label}</button>
      ))}
    </div>
  ),
}));

vi.mock('react-native', async () => ({ ...(await import('react-native-web' as string)),
  Platform: { OS: 'android', select: (options: Record<string, unknown>) => options.android ?? options.default },
  KeyboardAvoidingView: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Alert: { alert: held.alert },
  TextInput: ({ value, onChangeText, testID }: { value: string; onChangeText: (value: string) => void; testID: string }) =>
    <textarea data-testid={testID} value={value} onChange={(e) => onChangeText(e.target.value)} />,
}));
vi.mock('../../theme', () => ({ colour: {}, radius: {}, space: {}, text: {}, themed: () => ({}) }));
vi.mock('../../platform', () => ({ deviceRandomBytes: 'random' }));
vi.mock('../../parts', () => ({ useNotice: () => held.notice }));
vi.mock('../../editor/EditorToolbar', () => ({ EditorToolbar: () => <div data-testid="toolbar" /> }));
vi.mock('../../editor/RichEditorView', () => ({
  belowFloor: () => held.floor,
  RichEditorView: React.forwardRef((props: Record<string, any>, ref) => {
    held.rich = props;
    React.useImperativeHandle(ref, () => ({ flush: async () => held.flushed, blur: vi.fn(), command: vi.fn() }));
    React.useEffect(() => { props.onSeeded(props.stored); }, []);

    return <textarea data-testid="rich" defaultValue={props.stored} onChange={(e) => props.onInput(e.target.value)} />;
  }),
}));
vi.mock('@piju/core/wire/online', async (original) => ({ ...(await original<object>()), post: held.post }));
vi.mock('@piju/core/wire/batch', () => ({ mintIdempotencyKey: () => 'key' }));
vi.mock('@piju/core/store/store', () => ({ storedWorkspaces: async () => held.workspaces }));
vi.mock('@piju/core/view/notes', () => ({ noteTemplates: async () => held.templates }));
vi.mock('../../state', () => ({
  useApp: () => ({ db: {}, locale: 'en', offline: held.offline, transport: 'T', syncAfter: held.syncAfter }),
  useView: (read: (app: unknown) => Promise<unknown>) => {
    const [value, setValue] = React.useState<unknown>(null);
    React.useEffect(() => { held.refresh = () => { void read({ db: {} }).then(setValue); }; held.refresh(); }, []);

    return value;
  },
}));

import { NoteTemplatesScreen } from '../NoteTemplatesScreen';

const mine = mobileLabels('en');
const detail = taskDetailLabels('en');

const standup = { tenantId: 7, id: 3, name: 'Standup', title: 'Standup notes', body: '## Yesterday', canManage: true };
const readOnly = { tenantId: 8, id: 4, name: 'Elsewhere', title: 'X', body: '', canManage: false };

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  held.post.mockImplementation(async () => ({ success: true }));
  held.templates = [];
  held.workspaces = [];
  held.offline = false;
  held.floor = false;
  held.flushed = null;
  held.options = {};
});

const mount = async () => { render(<NoteTemplatesScreen />); await act(async () => {}); };
/** The stack header as the screen last set it: Cancel left, Save right, drawn into a node of their own. */
const bar = async () => {
  const o = held.options;
  const { unmount } = render(<>{o.headerLeft?.()}{o.headerRight?.()}</>);

  await act(async () => {});
  return unmount;
};
/** Press a header button: draw the header as it stands, press, tear it down. */
const press = async (id: string) => { const unmount = await bar(); await click(id); unmount(); };
const pressMenu = (key: string, item: string) => click(`note-template-menu-${key}-${item}`);
const click = async (id: string) => { await act(async () => { fireEvent.click(screen.getByTestId(id)); }); };
const type = (id: string, value: string) => act(() => { fireEvent.change(screen.getByTestId(id), { target: { value } }); });

it('lists templates, names the workspace only when there are several, and says when there are none', async () => {
  await mount();
  expect(screen.getByTestId('note-templates-empty').textContent).toBe(mine.noteTemplatesEmpty);
  cleanup();

  held.templates = [standup, readOnly];
  held.workspaces = [{ tenantId: 7, name: 'Acme' }, { tenantId: 8, name: 'Other' }];
  await mount();
  expect(screen.getByTestId('note-template-7:3').textContent).toContain('Acme');
  expect(screen.getByTestId('note-template-8:4').textContent).toContain('Other');
});

it('a read-only row shows no actions and does not open', async () => {
  held.templates = [readOnly];
  await mount();

  expect(screen.queryByTestId('note-template-menu-8:4')).toBeNull();
  await click('note-template-open-8:4');
  expect(held.options.headerRight).toBeUndefined();
});

it('edit posts only what changed — name, title and body — then notices and returns to the list', async () => {
  held.templates = [standup];
  await mount();

  await click('note-template-open-7:3');
  await type('note-template-name', 'Daily');
  await type('note-template-title', 'Daily notes');
  await type('rich', '## Today');
  await press('note-template-save');

  expect(held.post).toHaveBeenCalledWith('T', 7, 'notes/templates/3/update', { name: 'Daily', title: 'Daily notes', body: '## Today' }, 'key');
  expect(held.notice).toHaveBeenCalledWith(mine.noteTemplateUpdated);
  expect(held.syncAfter).toHaveBeenCalled();
  expect(held.options.headerRight).toBeUndefined();
  expect(held.options.title).toBe(mine.noteTemplatesTitle);
  expect(screen.getByTestId('note-template-7:3')).toBeTruthy();
});

it('edit sends only the title when only the title moved, and Cancel posts nothing', async () => {
  held.templates = [standup];
  await mount();

  await click('note-template-open-7:3');
  await type('note-template-title', 'Changed');
  await press('note-template-cancel');
  expect(held.post).not.toHaveBeenCalled();
  await act(async () => { held.alert.mock.calls[0][2]!.find(one => one.style === 'destructive')!.onPress!(); });

  await click('note-template-open-7:3');
  await type('note-template-title', 'Changed');
  await press('note-template-save');
  expect(held.post).toHaveBeenCalledWith('T', 7, 'notes/templates/3/update', { title: 'Changed' }, 'key');
});

it('below the web view floor the body is a plain field and still saves', async () => {
  held.floor = true;
  held.templates = [standup];
  await mount();

  await click('note-template-open-7:3');
  await type('note-template-body', 'plain');
  await press('note-template-save');
  expect(held.post).toHaveBeenCalledWith('T', 7, 'notes/templates/3/update', { body: 'plain' }, 'key');
});

it('a refused save stays on the edit page with the server sentence', async () => {
  held.templates = [standup];
  held.post.mockRejectedValueOnce(new OnlineError('x', 422, { error: 'Not yours.' }));
  await mount();

  await click('note-template-open-7:3');
  await type('note-template-name', 'Daily');
  await press('note-template-save');
  expect(screen.getByTestId('note-template-error').textContent).toBe('Not yours.');
  expect(held.notice).not.toHaveBeenCalled();
});

it.each(['note-template-name', 'note-template-title', 'rich', 'note-template-body'])('asks before discarding an edited %s and keeps it on cancellation', async (field) => {
  held.templates = [standup];
  held.floor = field === 'note-template-body';
  await mount();
  await click('note-template-open-7:3');
  await type(field, 'Unsaved');
  expect(held.guarded).toBe(true);
  await press('note-template-cancel');
  expect(screen.getByTestId(field)).toBeTruthy();
  expect(held.alert).toHaveBeenCalledTimes(1);
  expect(held.alert.mock.calls[0][2]!.find(one => one.style === 'cancel')).toBeTruthy();
  await act(async () => { held.alert.mock.calls[0][2]!.find(one => one.style === 'destructive')!.onPress!(); });
  expect(screen.queryByTestId(field)).toBeNull();
  expect(held.post).not.toHaveBeenCalled();
  expect(held.guarded).toBe(false);
});

it('guards native back and swipe with the same discard choice', async () => {
  held.templates = [standup];
  await mount();
  await click('note-template-open-7:3');
  await type('rich', 'Unsaved');
  const action = { type: 'GO_BACK' };
  await act(async () => { held.remove!({ data: { action } }); });
  expect(nav.dispatch).not.toHaveBeenCalled();
  await act(async () => { held.alert.mock.calls[0][2]!.find(one => one.style === 'destructive')!.onPress!(); });
  expect(nav.dispatch).toHaveBeenCalledWith(action);
});

it('holds Cancel and native navigation during a save, and keeps a refused edit guarded', async () => {
  held.templates = [standup];
  let fail!: (error: Error) => void;
  held.post.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
  await mount();
  await click('note-template-open-7:3');
  await type('note-template-name', 'Unsaved');
  await press('note-template-save');
  await press('note-template-cancel');
  await act(async () => { held.remove!({ data: { action: { type: 'GO_BACK' } } }); });
  expect(held.alert).not.toHaveBeenCalled();
  expect(nav.dispatch).not.toHaveBeenCalled();
  expect(screen.getByTestId('note-template-name')).toBeTruthy();
  await act(async () => { fail(new OnlineError('refused', 422, { error: 'Try again.' })); });
  expect(held.guarded).toBe(true);
  await press('note-template-cancel');
  expect(held.alert).toHaveBeenCalledTimes(1);
});

it('rename in the row posts the name alone', async () => {
  held.templates = [standup];
  await mount();

  await pressMenu('7:3', 'rename');
  await type('note-template-rename-input', 'Daily');
  await click('note-template-rename-save');
  expect(held.post).toHaveBeenCalledWith('T', 7, 'notes/templates/3/update', { name: 'Daily' }, 'key');
  expect(screen.queryByTestId('note-template-rename-input')).toBeNull();
});

it('a body the editor flushes at Save is the body posted', async () => {
  held.templates = [standup];
  held.flushed = '## Flushed';
  await mount();

  await click('note-template-open-7:3');
  await press('note-template-save');
  expect(held.post).toHaveBeenCalledWith('T', 7, 'notes/templates/3/update', { body: '## Flushed' }, 'key');
});

it('a store re-read with new row objects keeps the rename input and its text', async () => {
  held.templates = [standup];
  await mount();

  await pressMenu('7:3', 'rename');
  await type('note-template-rename-input', 'Dai');
  held.templates = [{ ...standup }];
  await act(async () => { held.refresh(); });
  expect((screen.getByTestId('note-template-rename-input') as HTMLTextAreaElement).value).toBe('Dai');
});

it('delete asks first, then posts', async () => {
  held.templates = [standup];
  await mount();

  await pressMenu('7:3', 'delete');
  expect(held.alert.mock.calls[0][0]).toBe(mine.noteTemplateConfirmDelete);
  expect(held.post).not.toHaveBeenCalled();
  await act(async () => { held.alert.mock.calls[0][2]!.find((one) => one.style === 'destructive')!.onPress!(); });
  expect(held.post).toHaveBeenCalledWith('T', 7, 'notes/templates/3/delete', {}, 'key');
  expect(held.syncAfter).toHaveBeenCalled();
});

it('a deleted row disappears before any store refresh; a refused delete keeps it', async () => {
  held.templates = [standup];
  held.post.mockRejectedValueOnce(new OnlineError('x', 422, { error: 'Not yours.' }));
  await mount();

  await pressMenu('7:3', 'delete');
  await act(async () => { held.alert.mock.calls[0][2]!.find((one) => one.style === 'destructive')!.onPress!(); });
  expect(screen.getByTestId('note-template-7:3')).toBeTruthy();
  await pressMenu('7:3', 'delete');
  await act(async () => { held.alert.mock.calls[1][2]!.find((one) => one.style === 'destructive')!.onPress!(); });
  expect(screen.queryByTestId('note-template-7:3')).toBeNull();
});

it('offline disables every write and says why', async () => {
  held.offline = true;
  held.templates = [standup];
  await mount();

  expect(screen.getByText(detail.needsConnection)).toBeTruthy();
  for (const id of ['note-template-menu-7:3-edit', 'note-template-menu-7:3-rename', 'note-template-menu-7:3-delete', 'note-template-open-7:3']) {
    expect((screen.getByTestId(id) as HTMLButtonElement).getAttribute('aria-disabled')).toBe('true');
  }
  expect(screen.getByTestId('note-template-menu-7:3-delete').getAttribute('data-detail')).toBe(detail.needsConnection);
  await pressMenu('7:3', 'delete');
  expect(held.alert).not.toHaveBeenCalled();
});

it('the row menu opens Edit, and the edit page puts Cancel, the title and Save in the stack header with the tab bar hidden', async () => {
  held.templates = [standup];
  await mount();

  expect(held.tabOptions).toHaveBeenCalledWith({ tabBarStyle: { display: 'none' } });
  await pressMenu('7:3', 'edit');
  expect(held.options.title).toBe(mine.noteTemplateEdit);
  expect(typeof held.options.headerLeft).toBe('function');
  const unmount = await bar();
  expect(screen.getByTestId('note-template-cancel')).toBeTruthy();
  expect(screen.getByTestId('note-template-save').getAttribute('aria-disabled')).not.toBe('true');
  unmount();
  await press('note-template-cancel');
  expect(held.options.title).toBe(mine.noteTemplatesTitle);
});

it('going offline mid-edit disables the header Save', async () => {
  held.templates = [standup];
  await mount();

  await pressMenu('7:3', 'edit');
  held.offline = true;
  await type('note-template-name', 'Daily'); // any render now sees the connection gone
  const unmount = await bar();
  expect(screen.getByTestId('note-template-save').getAttribute('aria-disabled')).toBe('true');
  unmount();
});
