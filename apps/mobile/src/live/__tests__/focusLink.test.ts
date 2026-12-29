/** `focusLink.ts`: `piju://focus`, cold (the launch URL, once) or warm (the `'url'` event), routes to Focus through `when`. */
import { beforeEach, expect, it, vi } from 'vitest';

const linking = vi.hoisted(() => ({
  initial: null as string | null,
  listener: null as ((event: { url: string }) => void) | null,
}));

vi.mock('react-native', () => ({
  Linking: {
    getInitialURL: async () => linking.initial,
    addEventListener: (_type: string, listener: (event: { url: string }) => void) => {
      linking.listener = listener;

      return { remove: () => { linking.listener = null; } };
    },
  },
}));

let link: typeof import('../focusLink');

beforeEach(async () => {
  linking.initial = null;
  linking.listener = null;
  vi.resetModules();
  link = await import('../focusLink');
});

const when = (go: () => void): void => go();

it('a cold launch from the activity opens Focus, once per process', async () => {
  linking.initial = 'piju://focus';
  const open = vi.fn();

  link.onFocusLink(when, open)();
  await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(1));

  link.onFocusLink(when, open);
  await Promise.resolve();
  expect(open).toHaveBeenCalledTimes(1);
});

it('a warm tap opens Focus; any other URL does nothing', () => {
  const open = vi.fn();

  link.onFocusLink(when, open);
  linking.listener!({ url: 'exp+piju-mobile://expo-development-client/?url=x' });
  linking.listener!({ url: 'piju://focusing' });
  expect(open).not.toHaveBeenCalled();

  linking.listener!({ url: link.FOCUS_URL });
  expect(open).toHaveBeenCalledTimes(1);
});

it('unsubscribes on cleanup', () => {
  link.onFocusLink(when, vi.fn())();

  expect(linking.listener).toBeNull();
});

it('a stop link opens Focus AND stops the run, carrying its token; a plain link never stops anything', () => {
  const open = vi.fn();
  const stop = vi.fn();

  link.onFocusLink(when, open, stop);

  linking.listener!({ url: link.FOCUS_URL });
  expect(open).toHaveBeenCalledTimes(1);
  expect(stop).not.toHaveBeenCalled();

  linking.listener!({ url: 'piju://focus?stop=tok-abc123' });
  expect(open).toHaveBeenCalledTimes(2);
  expect(stop).toHaveBeenCalledTimes(1);
  expect(stop).toHaveBeenCalledWith('tok-abc123');
});

it('with no stop callback given, a stop link still just opens Focus', () => {
  const open = vi.fn();

  link.onFocusLink(when, open);
  linking.listener!({ url: 'piju://focus?stop=tok-abc123' });

  expect(open).toHaveBeenCalledTimes(1);
});

it('a cold launch on the stop link opens Focus and stops the run, once per process', async () => {
  linking.initial = 'piju://focus?stop=tok-abc123';
  const open = vi.fn();
  const stop = vi.fn();

  link.onFocusLink(when, open, stop)();
  await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(1));

  expect(stop).toHaveBeenCalledTimes(1);
  expect(stop).toHaveBeenCalledWith('tok-abc123');

  link.onFocusLink(when, open, stop);
  await Promise.resolve();
  expect(open).toHaveBeenCalledTimes(1);
  expect(stop).toHaveBeenCalledTimes(1);
});

it('an empty or missing token never reaches `stopRun`', () => {
  const open = vi.fn();
  const stop = vi.fn();

  link.onFocusLink(when, open, stop);

  linking.listener!({ url: 'piju://focus?stop=' });
  linking.listener!({ url: 'piju://focus?stop' });

  expect(stop).not.toHaveBeenCalled();
  expect(open).toHaveBeenCalledTimes(2);
});

it('a widget row link names a task by ids alone; extra params are ignored, a malformed one is nothing', () => {
  expect(link.taskLinkOf('piju://task?t=3&id=12')).toEqual({ tenantId: 3, id: 12 });
  expect(link.taskLinkOf('piju://task?id=-5&x=1&t=3#frag')).toEqual({ tenantId: 3, id: -5 });
  expect(link.taskLinkOf('piju://task?t=1&id=-5&ct=a%20b')).toEqual({ tenantId: 1, id: -5, clientToken: 'a b' });
  expect(link.taskLinkOf('piju://task?t=1&id=-5&ct=%E0')).toEqual({ tenantId: 1, id: -5 });
  expect(link.taskLinkOf('piju://task?t=3')).toBeNull();
  expect(link.taskLinkOf('piju://task?t=a&id=1')).toBeNull();
  expect(link.taskLinkOf('piju://focus?t=3&id=12')).toBeNull();
});

it('a Spaces widget row link names a space by ids alone; extra params are ignored, a malformed one is nothing', () => {
  expect(link.spaceLinkOf('piju://space?t=3&id=12')).toEqual({ tenantId: 3, id: 12 });
  expect(link.spaceLinkOf('piju://space/?id=12&name=x&t=3#frag')).toEqual({ tenantId: 3, id: 12 });
  expect(link.spaceLinkOf('piju://space?t=3&id=-1')).toBeNull();
  expect(link.spaceLinkOf('piju://space?t=3')).toBeNull();
  expect(link.spaceLinkOf('piju://task?t=3&id=12')).toBeNull();
  expect(link.spaceLinkOf('piju://spaces?t=3&id=12')).toBeNull();
});

it('the widget links reach their doors, warm or cold, and never open Focus', async () => {
  linking.initial = 'piju://task?t=1&id=7&title=x';
  const open = vi.fn();
  const doors = { openTask: vi.fn(), openSpace: vi.fn(), openHome: vi.fn(), openCapture: vi.fn(), openWeb: vi.fn() };

  link.onFocusLink(when, open, undefined, doors);
  await vi.waitFor(() => expect(doors.openTask).toHaveBeenCalledWith({ tenantId: 1, id: 7 }));

  linking.listener!({ url: 'piju://home' });
  linking.listener!({ url: 'piju://task?t=1' });
  linking.listener!({ url: 'piju://space?t=2&id=20' });
  linking.listener!({ url: 'piju://space?t=2' });
  linking.listener!({ url: 'piju://capture' });
  linking.listener!({ url: 'piju://captures' });

  expect(doors.openHome).toHaveBeenCalledTimes(1);
  expect(doors.openCapture).toHaveBeenCalledTimes(1);
  expect(doors.openTask).toHaveBeenCalledTimes(1);
  expect(doors.openSpace.mock.calls).toEqual([[{ tenantId: 2, id: 20 }]]);
  expect(open).not.toHaveBeenCalled();
});

it('a universal link (https) goes to openWeb through `when`; http and other schemes do not', () => {
  const doors = { openTask: vi.fn(), openSpace: vi.fn(), openHome: vi.fn(), openCapture: vi.fn(), openWeb: vi.fn() };
  const held: (() => void)[] = [];

  link.onFocusLink((go) => { held.push(go); }, vi.fn(), undefined, doors);
  linking.listener!({ url: 'http://web.piju.app/items/1/open' });
  linking.listener!({ url: 'https://web.piju.app/items/30494/open' });
  expect(doors.openWeb).not.toHaveBeenCalled();

  held.forEach((go) => go());
  expect(doors.openWeb.mock.calls).toEqual([['https://web.piju.app/items/30494/open']]);
});
