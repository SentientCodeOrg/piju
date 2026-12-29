// @vitest-environment jsdom
/**
 * The native half of the bridge: what `RichEditorView` does with each page
 * message, and that it does nothing with one it cannot trust. D4 of
 * `dev-docs/2026-09-23-rich-editor-on-every-client.md`.
 */
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AttachmentError } from '@piju/core/wire/attachments';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';

const held = vi.hoisted(() => ((globalThis as { __DEV__?: boolean }).__DEV__ = false, {
  os: 'ios',
  web: null as null | Record<string, any>,
  inject: vi.fn(),
  requestFocus: vi.fn(),
  open: vi.fn(),
  pickMedia: vi.fn(),
  pickDocument: vi.fn(),
  links: vi.fn(),
  mounts: 0,
  keyboard: {} as Record<string, Array<() => void>>,
  image: vi.fn(async (..._args: unknown[]): Promise<string | null> => 'data:image/png;base64,AAAA'),
}));
vi.mock('react-native', async () => ({ ...await import('@piju/ui'), Platform: { get OS() { return held.os; } },
  Keyboard: { addListener: (event: string, fn: () => void) => { (held.keyboard[event] ??= []).push(fn); return { remove: () => { held.keyboard[event] = held.keyboard[event].filter((one) => one !== fn); } }; } },
}));
vi.mock('react-native-webview', () => ({
  WebView: React.forwardRef((props: Record<string, any>, ref) => {
    held.web = props;
    React.useImperativeHandle(ref, () => ({ injectJavaScript: held.inject, requestFocus: held.requestFocus, reload: vi.fn() }));
    React.useEffect(() => { held.mounts += 1; }, []);

    return null;
  }),
}));
vi.mock('../../state', () => ({
  useApp: () => ({ db: 'db', locale: 'en', serverUrl: 'https://piju.test', pairing: { token: 'tok' }, look: { theme: 'dark', accent: 'teal' } }),
}));
vi.mock('../../theme', () => ({ colour: { paper: '#101010' }, activeScheme: () => 'dark', ACCENT_NAMES: ['indigo', 'teal'], DEFAULT_ACCENT: 'indigo' }));
vi.mock('../../attach', () => ({ pickMedia: held.pickMedia, pickDocument: held.pickDocument }));
vi.mock('../../openHref', () => ({ openHref: held.open }));
vi.mock('@piju/core/view/linkOptions', () => ({ linkOptions: held.links }));
vi.mock('@piju/core/view/wikiTargets', () => ({ wikiTargets: async () => new Map([['cash-up', 40]]) }));
vi.mock('../generated', () => ({ EDITOR_HTML: '<!doctype html><p>page</p>' }));
vi.mock('../images', () => ({ imageDataUrl: held.image }));

import { RichEditorView, belowFloor, type RichEditorHandle, type RichEditorViewProps } from '../RichEditorView';

const words = richEditorChrome.en;

function mount(over: Partial<RichEditorViewProps> = {}) {
  const props: RichEditorViewProps = {
    kind: 'description', tenantId: 7, spaceId: 3, stored: 'Old', draft: null, people: [{ id: 4, name: 'Ada' }],
    onSeeded: vi.fn(), onInput: vi.fn(), onCommit: vi.fn(), onFocus: vi.fn(), onBlur: vi.fn(), onFloor: vi.fn(),
    onSubtask: vi.fn(), say: vi.fn(), ...over,
  };
  const ref = React.createRef<RichEditorHandle>();
  const view = render(<RichEditorView ref={ref} {...props} />);

  return { props, ref, rerender: (more: Partial<RichEditorViewProps>) => view.rerender(<RichEditorView ref={ref} {...props} {...more} />) };
}

/** What the page would post, as the WebView hands it to `onMessage`. */
function post(message: unknown, url = 'about:blank') {
  return act(async () => { held.web!.onMessage({ nativeEvent: { url, data: JSON.stringify(message) } }); });
}

/** What the OS says about the keyboard, to every listener. */
const fire = (event: string) => (held.keyboard[event] ?? []).forEach((fn) => fn());

/** Every message injected into the page so far. */
function injected(): Array<Record<string, any>> {
  return held.inject.mock.calls.map(([script]) => JSON.parse(/^window\.__piju&&window\.__piju\((.*)\);true;$/s.exec(String(script))![1]));
}

afterEach(cleanup);
beforeEach(() => {
  held.os = 'ios';
  held.inject.mockReset(); held.requestFocus.mockReset(); held.open.mockReset();
  held.pickMedia.mockReset(); held.pickDocument.mockReset(); held.links.mockReset();
  held.mounts = 0; held.keyboard = {};
  vi.useRealTimers();
});

it('loads the page from a string with no baseUrl, and allows no navigation but about:blank', () => {
  mount();

  expect(held.web!.source).toEqual({ html: '<!doctype html><p>page</p>' });
  expect(held.web!.originWhitelist).toEqual(['*']);
  expect(held.web!.onShouldStartLoadWithRequest({ url: 'about:blank' })).toBe(true);
  for (const url of ['mailto:a@b.test', 'https://evil.test/', 'intent://x', 'piju://x']) {
    expect(held.web!.onShouldStartLoadWithRequest({ url })).toBe(false);
  }
  expect(held.web!.setSupportMultipleWindows).toBe(false);
  expect(held.web!.javaScriptCanOpenWindowsAutomatically).toBe(false);
  expect(held.web!.allowFileAccess).toBe(false);
  expect(held.web!.domStorageEnabled).toBe(false);
});

it('hands every array-typed native prop an array on both platforms (a string aborts Android)', () => {
  for (const os of ['ios', 'android']) {
    held.os = os;
    mount();
    expect(Array.isArray(held.web?.dataDetectorTypes), os).toBe(true);
    expect(Array.isArray(held.web?.originWhitelist), os).toBe(true);
  }
});

it('ignores a message from another document, of an unknown type, or of the wrong shape', async () => {
  const { props } = mount();

  await post({ type: 'commit', markdown: 'x' }, 'https://evil.test/');
  await post({ type: 'say', message: 'x' });
  await post({ type: 'commit', markdown: 42 });
  await post({ type: 'open', href: 'https://x.test' }, 'data:text/html,x');

  expect(props.onCommit).not.toHaveBeenCalled();
  expect(held.open).not.toHaveBeenCalled();
  await post({ type: 'commit', markdown: 'x' });
  expect(props.onCommit).toHaveBeenCalledWith('x');
});

it('ready → seed: the stored text, the draft, the board\'s people and notes, the app\'s look — no token, no server', async () => {
  mount({ draft: 'Unsaved' });

  await post({ type: 'ready', rich: true });
  const seed = injected().find((one) => one.type === 'seed')!;

  expect(seed).toMatchObject({
    stored: 'Old', draft: 'Unsaved', people: [{ id: 4, name: 'Ada' }], wiki: [['cash-up', 40]], scheme: 'dark',
    links: true, uploads: false, mentionUnknown: words.mentionUnknown, spec: words.specs.description,
  });
  expect(seed.tokens.accent).toBeTruthy();
  expect(JSON.stringify(injected())).not.toContain('piju.test');
});

it('seeded: hands the baseline back and focuses the box — the view first, on Android', async () => {
  held.os = 'android';
  const { props } = mount();

  await post({ type: 'seeded', baseline: 'Old' });

  expect(props.onSeeded).toHaveBeenCalledWith('Old');
  expect(held.requestFocus).toHaveBeenCalledOnce();
  expect(injected().at(-1)).toEqual({ type: 'focusBox' });
});

it('below the floor: no seed, the host draws its plain field, and every later box knows', async () => {
  const { props } = mount();

  await post({ type: 'ready', rich: false });

  expect(props.onFloor).toHaveBeenCalledOnce();
  expect(injected().some((one) => one.type === 'seed')).toBe(false);
  expect(belowFloor()).toBe(true);
});

it('input, commit, focus and blur reach the host', async () => {
  const { props } = mount();

  await post({ type: 'focus' });
  await post({ type: 'input', markdown: 'a' });
  await post({ type: 'commit', markdown: 'ab' });
  await post({ type: 'blur' });

  expect(props.onFocus).toHaveBeenCalledOnce();
  expect(props.onInput).toHaveBeenCalledWith('a');
  expect(props.onCommit).toHaveBeenCalledWith('ab');
  expect(props.onBlur).toHaveBeenCalledOnce();
});

it('flush: null before the box is seeded, the page\'s answer after, and null — never a hang — without one', async () => {
  const { ref } = mount();

  await expect(ref.current!.flush()).resolves.toBeNull();
  await post({ type: 'seeded', baseline: 'Old' });

  const answered = ref.current!.flush();
  const asked = injected().at(-1)!;
  expect(asked.type).toBe('flush');
  await post({ type: 'flushed', seq: asked.seq, markdown: 'moved' });
  await expect(answered).resolves.toBe('moved');

  vi.useFakeTimers();
  const silent = ref.current!.flush();
  vi.advanceTimersByTime(1500);
  await expect(silent).resolves.toBeNull();
});

it('open: through openHref, with the paired server for a path', async () => {
  mount();

  await post({ type: 'open', href: 'mailto:a@b.test' });

  expect(held.open).toHaveBeenCalledWith('mailto:a@b.test', 'https://piju.test', 'db');
});

it('subtask: the selection to the host; none selected is the sentence', async () => {
  const { props } = mount();

  await post({ type: 'subtask', title: '  ' });
  await post({ type: 'subtask', title: 'Buy milk' });

  expect(props.say).toHaveBeenCalledWith(words.subtaskNeedsSelection);
  expect(props.onSubtask).toHaveBeenCalledWith('Buy milk');
});

it('linkQuery → links: the local search, labelled; none for a task on no board', async () => {
  held.links.mockResolvedValue([{ key: 'tasks', items: [{ title: 'Plan', url: '/items/5/open', done: false }] }]);
  mount();

  await post({ type: 'linkQuery', seq: 3, query: 'pl' });

  expect(held.links).toHaveBeenCalledWith('db', { tenantId: 7, spaceId: 3, query: 'pl' });
  expect(injected().at(-1)).toEqual({ type: 'links', seq: 3, groups: [{ key: 'tasks', label: words.linkGroups.tasks, items: [{ title: 'Plan', url: '/items/5/open', done: false }] }] });
});

it('pick → upload: native holds the file, the page gets its name, the stored url comes back', async () => {
  const photo = { uri: 'file:///p.png', name: 'p.png', type: 'image/png', size: 3 };
  const onUpload = vi.fn(async () => ({ id: 9, name: 'p.png' }));
  held.pickMedia.mockResolvedValue(photo);
  mount({ onUpload });

  await post({ type: 'pick', seq: 2, image: true });
  expect(injected().at(-1)).toEqual({ type: 'picked', seq: 2, names: ['p.png'] });

  await post({ type: 'upload', seq: 3, pick: 2, index: 0 });
  expect(onUpload).toHaveBeenCalledWith(photo);
  expect(injected().at(-1)).toEqual({ type: 'uploaded', seq: 3, stored: { id: 9, name: 'p.png', url: '/attachments/9/preview' } });

  // A pick the page invents names nothing native holds.
  await post({ type: 'upload', seq: 4, pick: 99, index: 0 });
  expect(injected().at(-1)).toEqual({ type: 'uploaded', seq: 4, stored: null });
});

it('a note\'s box (inlineUploads) seeds inline uploads, and its Image takes any file — the editor links what is not a picture', async () => {
  const video = { uri: 'file:///v.mov', name: 'v.mov', type: 'video/quicktime', size: 3 };
  held.pickMedia.mockResolvedValue(video);
  mount({ onUpload: vi.fn(async () => ({ id: 9, name: 'v.mov' })), inlineUploads: true });

  await post({ type: 'ready', rich: true });
  expect(injected().find((one) => one.type === 'seed')!.uploads).toBe('inline');
  await post({ type: 'pick', seq: 2, image: true });
  expect(injected().at(-1)).toEqual({ type: 'picked', seq: 2, names: ['v.mov'] });
});

it('image: the page asks by id; native fetches with the pairing for THIS workspace and answers the data URL — or null', async () => {
  mount();

  await post({ type: 'image', seq: 5, id: 12 });
  expect(held.image).toHaveBeenCalledWith({ token: 'tok' }, 'https://piju.test', 7, 12);
  expect(injected().at(-1)).toEqual({ type: 'image', seq: 5, url: 'data:image/png;base64,AAAA' });

  held.image.mockResolvedValueOnce(null);
  await post({ type: 'image', seq: 6, id: 13 });
  expect(injected().at(-1)).toEqual({ type: 'image', seq: 6, url: null });
  // A wrong-shaped ask never reaches the fetch.
  await post({ type: 'image', seq: 7, id: 'x' });
  expect(held.image).toHaveBeenCalledTimes(2);
});

it('readOnly: seeds a read-only, bar-less box and never takes focus', async () => {
  mount({ readOnly: true });

  await post({ type: 'ready', rich: true });
  expect(injected().find((one) => one.type === 'seed')).toMatchObject({ readOnly: true, uploads: false });
  await post({ type: 'seeded', baseline: 'Old' });
  expect(injected().some((one) => one.type === 'focusBox')).toBe(false);
});

it('an upload refused offline says its sentence and answers null', async () => {
  const say = vi.fn();
  held.pickDocument.mockResolvedValue({ uri: 'file:///a.pdf', name: 'a.pdf', type: 'application/pdf', size: 1 });
  mount({ say, onUpload: async () => { throw new AttachmentError('Attaching needs a connection.'); } });

  await post({ type: 'pick', seq: 1, image: false });
  await post({ type: 'upload', seq: 2, pick: 1, index: 0 });

  expect(say).toHaveBeenCalledWith('Attaching needs a connection.');
  expect(injected().at(-1)).toEqual({ type: 'uploaded', seq: 2, stored: null });
});

it('Android: a message from the string-loaded page\'s opaque origin, "null", is the page\'s own', async () => {
  held.os = 'android';
  const { props } = mount();

  await post({ type: 'commit', markdown: 'x' }, 'null');

  expect(props.onCommit).toHaveBeenCalledWith('x');
});

it('a page that never says seeded is a plain field after a few seconds; one that does never is', async () => {
  vi.useFakeTimers();
  const silent = mount();
  await act(async () => { vi.advanceTimersByTime(4000); });
  expect(silent.props.onFloor).toHaveBeenCalledOnce();
  cleanup();

  const answering = mount();
  await post({ type: 'seeded', baseline: 'Old' });
  await act(async () => { vi.advanceTimersByTime(10000); });
  expect(answering.props.onFloor).not.toHaveBeenCalled();
});

it('draws its cover (the prose it replaces) until seeded, the web view out of flow behind it', async () => {
  const view = render(<RichEditorView kind="description" tenantId={7} spaceId={3} stored="Old" draft={null} people={[]}
    onSeeded={vi.fn()} onInput={vi.fn()} onCommit={vi.fn()} onFocus={vi.fn()} onBlur={vi.fn()} onFloor={vi.fn()} say={vi.fn()}
    cover={<span data-testid="cover">Old prose</span>} />);

  expect(view.queryByTestId('cover')).not.toBeNull();
  expect(StyleSheetFlat(held.web!.style).position).toBe('absolute');
  await post({ type: 'seeded', baseline: 'Old' });
  expect(view.queryByTestId('cover')).toBeNull();
  expect(StyleSheetFlat(held.web!.style).position).toBeUndefined();
});

it('a dead web process is replaced by a new web view (never reloaded), re-seeded from the draft against the held baseline, not the moved store', async () => {
  const { props, rerender } = mount({ stored: 'Old', draft: 'Unsaved', baseline: () => 'Old' });
  await post({ type: 'ready', rich: true });
  expect(injected().find((one) => one.type === 'seed')).toMatchObject({ stored: 'Old', draft: 'Unsaved' });
  await post({ type: 'seeded', baseline: 'Old' });
  expect(held.mounts).toBe(1);

  // A pull moved the store (a colleague's edit) under the dirty draft.
  rerender({ stored: 'Theirs' });
  held.inject.mockReset();
  await act(async () => { held.web!.onRenderProcessGone({ nativeEvent: { didCrash: true } }); });
  expect(held.mounts).toBe(2);
  await post({ type: 'ready', rich: true });

  expect(injected().find((one) => one.type === 'seed')).toMatchObject({ stored: 'Old', draft: 'Unsaved' });
  expect(props.onFloor).not.toHaveBeenCalled();
});

it('iOS: a terminated content process is replaced the same way', async () => {
  mount();
  await post({ type: 'seeded', baseline: 'Old' });
  await act(async () => { held.web!.onContentProcessDidTerminate({ nativeEvent: {} }); });

  expect(held.mounts).toBe(2);
});

it('the first seed is the stored text, whatever an earlier box left as the host\'s baseline', async () => {
  mount({ stored: 'Fresh', baseline: () => 'Stale from the last box' });
  await post({ type: 'ready', rich: true });

  expect(injected().find((one) => one.type === 'seed')).toMatchObject({ stored: 'Fresh' });
});

it('a new box handed a dirty draft is seeded on the host\'s baseline, not the store a pull moved', async () => {
  mount({ stored: 'Theirs', draft: 'Unsaved', baseline: () => 'Old' });
  await post({ type: 'ready', rich: true });

  expect(injected().find((one) => one.type === 'seed')).toMatchObject({ stored: 'Old', draft: 'Unsaved' });
});

it('blur(): the page blurs its box ("Done")', () => {
  const { ref } = mount();

  ref.current!.blur();

  expect(injected().at(-1)).toEqual({ type: 'blurBox' });
});

it('once the keyboard is up, asks the page for the caret again', async () => {
  mount();
  fire('keyboardDidShow');
  expect(injected()).toEqual([]);

  await post({ type: 'seeded', baseline: 'Old' });
  fire('keyboardDidShow');

  expect(injected().at(-1)).toEqual({ type: 'caret' });
});

it('Android: no pinch zoom, no form autofill; the app\'s theme is on :root before the page paints', () => {
  mount();

  expect(held.web!.setBuiltInZoomControls).toBe(false);
  expect(held.web!.saveFormDataDisabled).toBe(true);
  const early = String(held.web!.injectedJavaScriptBeforeContentLoaded);
  const root = { style: { setProperty: vi.fn(), colorScheme: '' }, dataset: {} as Record<string, string> };
  new Function('document', early)({ documentElement: root });
  expect(root.dataset.theme).toBe('dark');
  expect(root.style.colorScheme).toBe('dark');
  expect(root.style.setProperty).toHaveBeenCalledWith('--accent', expect.any(String));
});

function StyleSheetFlat(style: unknown): Record<string, unknown> {
  return Array.isArray(style) ? Object.assign({}, ...style.map(StyleSheetFlat)) : (style as Record<string, unknown>) ?? {};
}

it('focus is retried until the KEYBOARD is up — not the page\'s focus report — a bounded number of times', async () => {
  vi.useFakeTimers();
  held.os = 'android';
  mount();
  await post({ type: 'seeded', baseline: 'Old' });
  const asks = () => injected().filter((one) => one.type === 'focusBox').length;

  expect(asks()).toBe(1);
  await act(async () => { vi.advanceTimersByTime(600); });
  expect(asks()).toBe(3);
  expect(held.requestFocus).toHaveBeenCalledTimes(3);
  // ⚠️ The DOM took focus with no keyboard: that is the case the retry is for.
  await post({ type: 'focus' });
  await act(async () => { vi.advanceTimersByTime(300); });
  expect(asks()).toBe(4);
  act(() => fire('keyboardDidShow'));
  await act(async () => { vi.advanceTimersByTime(3000); });
  expect(asks()).toBe(4);

  // A keyboard that never rises: asked ten times, then left alone.
  held.inject.mockReset();
  mount();
  await post({ type: 'seeded', baseline: 'Old' });
  await act(async () => { vi.advanceTimersByTime(10000); });
  expect(asks()).toBe(10);
});

it('iOS: the retry ends on keyboardWillShow', async () => {
  vi.useFakeTimers();
  mount();
  await post({ type: 'seeded', baseline: 'Old' });
  const asks = () => injected().filter((one) => one.type === 'focusBox').length;

  act(() => fire('keyboardWillShow'));
  await act(async () => { vi.advanceTimersByTime(3000); });
  expect(asks()).toBe(1);
});

it('a keyboard already up (another field held it) takes the first ask, and no retry follows', async () => {
  vi.useFakeTimers();
  held.os = 'android';
  mount();
  act(() => fire('keyboardDidShow'));
  await post({ type: 'seeded', baseline: 'Old' });
  await act(async () => { vi.advanceTimersByTime(3000); });

  expect(injected().filter((one) => one.type === 'focusBox')).toHaveLength(1);
});

for (const [why, stop] of [
  ['blur() (hide-keyboard, a Cancel\'s alert)', (ref: React.RefObject<RichEditorHandle | null>) => { ref.current!.blur(); }],
  ['the page\'s blur (another field took focus)', async () => { await post({ type: 'blur' }); }],
  ['unmount', () => { cleanup(); }],
] as const) {
  it(`a pending focus retry ends on ${why}`, async () => {
    vi.useFakeTimers();
    held.os = 'android';
    const { ref } = mount();
    await post({ type: 'seeded', baseline: 'Old' });
    const asks = () => injected().filter((one) => one.type === 'focusBox').length;
    expect(asks()).toBe(1);

    await stop(ref);
    await act(async () => { vi.advanceTimersByTime(3000); });

    expect(asks()).toBe(1);
    expect(held.requestFocus).toHaveBeenCalledOnce();
  });
}

it('Android: every command gives the web view focus first, or a press after hide-keyboard formats with no keyboard', async () => {
  held.os = 'android';
  const { ref } = mount({ bare: true });
  await post({ type: 'seeded', baseline: 'Old' });
  held.requestFocus.mockReset();

  ref.current!.command('bold');

  expect(held.requestFocus).toHaveBeenCalledOnce();
  expect(injected().at(-1)).toEqual({ type: 'command', do: 'bold' });
});

it('bare: seeds without the web bar, fills its parent and scrolls itself, and focuses only when the host asks — before or after seeded', async () => {
  vi.useFakeTimers();
  const { ref, props } = mount({ bare: true, onActive: vi.fn() });

  await post({ type: 'ready', rich: true });
  await act(async () => { await vi.runOnlyPendingTimersAsync(); });
  expect(injected().find((one) => one.type === 'seed')).toMatchObject({ bare: true });
  expect(held.web!.scrollEnabled).toBe(true);
  expect(held.web!.style).toContainEqual({ flex: 1 });

  // The host asks while the screen is still arriving: nothing yet, then on seeded.
  ref.current!.focus();
  expect(injected().some((one) => one.type === 'focusBox')).toBe(false);
  await post({ type: 'seeded', baseline: 'Old' });
  expect(injected().filter((one) => one.type === 'focusBox')).toHaveLength(1);

  ref.current!.command('h2');
  expect(injected().at(-1)).toEqual({ type: 'command', do: 'h2' });

  await post({ type: 'active', formats: ['bold'] });
  await post({ type: 'active', formats: ['nope'] });
  expect(props.onActive).toHaveBeenCalledTimes(1);
  expect(props.onActive).toHaveBeenCalledWith(['bold']);
});

it('not bare: seeded focuses on its own, and the web view is as tall as its page', async () => {
  mount();
  await post({ type: 'height', px: 300 });
  await post({ type: 'seeded', baseline: 'Old' });

  expect(injected().filter((one) => one.type === 'focusBox')).toHaveLength(1);
  expect(held.web!.scrollEnabled).toBe(false);
  expect(held.web!.style).toContainEqual({ height: 300 });
});

it('nativeBar (the drawer composer): seeds nobar and the host placeholder, keeps its own height, focuses on seeded', async () => {
  vi.useFakeTimers();
  mount({ kind: 'comment', nativeBar: true, placeholder: 'Ask a question or post an update…' });

  await post({ type: 'ready', rich: true });
  await act(async () => { await vi.runOnlyPendingTimersAsync(); });
  const seed = injected().find((one) => one.type === 'seed') as Record<string, any>;
  expect(seed).toMatchObject({ nobar: true, bare: false, spec: { placeholder: 'Ask a question or post an update…', mentions: true } });
  await post({ type: 'height', px: 90 });
  await post({ type: 'seeded', baseline: '' });

  expect(injected().filter((one) => one.type === 'focusBox')).toHaveLength(1);
  expect(held.web!.scrollEnabled).toBe(false);
  expect(held.web!.style).toContainEqual({ height: 90 });
});
