import { beforeEach, expect, it, vi } from 'vitest';

const held = vi.hoisted(() => ({ browser: vi.fn(), os: vi.fn(), navigate: vi.fn(), show: vi.fn() }));
vi.mock('../sheets/host', () => ({ nav: { isReady: () => true, navigate: held.navigate }, showTask: held.show }));
vi.mock('react-native', () => ({ Linking: { openURL: held.os } }));
vi.mock('expo-web-browser', () => ({ openBrowserAsync: held.browser }));

import { journalDoor, openHref } from '../openHref';

beforeEach(() => { journalDoor.open = null; held.browser.mockReset(); held.os.mockReset(); held.navigate.mockReset(); held.show.mockReset(); });

// ⚠️ THE EDITOR'S `open` IS UNTRUSTED: `safeHref` again, here.
it('opens what the prose rule allows, and nothing else', () => {
  openHref('https://x.test/a', 'https://piju.test');
  openHref('/items/5/open', 'https://piju.test');
  openHref('mailto:a@b.test', 'https://piju.test');
  for (const refused of ['javascript:alert(1)', 'java\tscript:alert(1)', 'data:text/html,x', '//evil.test/x', '/\\evil.test', 'intent://x', 'docs/x']) {
    openHref(refused, 'https://piju.test');
  }

  expect(held.browser.mock.calls).toEqual([['https://x.test/a'], ['https://piju.test/items/5/open']]);
  expect(held.os.mock.calls).toEqual([['mailto:a@b.test']]);
});

// Owner: a note link opens the note in the app — never another host's, never one this phone does not hold.
it('opens a held note in the app, and everything else on the web', async () => {
  const row = { tenant_id: 3, title: 'Plan', pinned_at: null, updated_at: null, folder_id: null };
  const db = { get: vi.fn(async (_sql: string, [id]: number[]) => (id === 5 ? row : null)) } as never;
  const flush = () => new Promise((done) => setTimeout(done, 0));

  openHref('/notes/5/open', 'https://piju.test', db);
  openHref('https://piju.test/notes/5/open#x', 'https://piju.test', db);
  await flush();
  expect(held.navigate).toHaveBeenCalledTimes(2);
  expect(held.navigate.mock.calls[0][1]).toMatchObject({ tenantId: 3, id: 5, title: 'Plan' });
  expect(held.browser).not.toHaveBeenCalled();

  openHref('https://evil.test/notes/5/open', 'https://piju.test', db);
  openHref('/notes/9/open', 'https://piju.test', db);
  await flush();
  expect(held.navigate).toHaveBeenCalledTimes(2);
  expect(held.browser.mock.calls).toEqual([['https://evil.test/notes/5/open'], ['https://piju.test/notes/9/open']]);
});

// Owner: a task link opens the task drawer — `/t/7`, `/items/7/open`, the legacy path; never another host's or an unknown id.
it('opens a held task in the app, and everything else on the web', async () => {
  const db = { get: vi.fn(async (_sql: string, [id]: number[]) => (id === 7 ? { tenant_id: 3 } : null)) } as never;
  const flush = () => new Promise((done) => setTimeout(done, 0));

  for (const href of ['/t/7', '/items/7/open?x=1', 'https://piju.test/tasks/items/7/open#c']) openHref(href, 'https://piju.test', db);
  await flush();
  expect(held.show.mock.calls).toEqual([[{ tenantId: 3, id: 7 }, true], [{ tenantId: 3, id: 7 }, true], [{ tenantId: 3, id: 7 }, true]]);
  expect(held.browser).not.toHaveBeenCalled();

  openHref('https://evil.test/t/7', 'https://piju.test', db);
  openHref('/t/9', 'https://piju.test', db);
  await flush();
  expect(held.show).toHaveBeenCalledTimes(3);
  expect(held.browser.mock.calls).toEqual([['https://evil.test/t/7'], ['https://piju.test/t/9']]);
});

// A task made offline has a negative local id (`/t/-5`, what a day note's header links to): it opens from the store like any other.
it('opens an unsynced task by its negative local id', async () => {
  const db = { get: vi.fn(async (_sql: string, [id]: number[]) => (id === -5 ? { tenant_id: 3 } : null)) } as never;
  const flush = () => new Promise((done) => setTimeout(done, 0));

  openHref('/t/-5', 'https://piju.test', db);
  await flush();
  expect(held.show.mock.calls).toEqual([[{ tenantId: 3, id: -5 }, true]]);
  expect(held.browser).not.toHaveBeenCalled();

  // `items/-5/open` is not a link the server ever writes: still the web.
  openHref('/items/-5/open', 'https://piju.test', db);
  openHref('/t/-x', 'https://piju.test', db);
  await flush();
  expect(held.show).toHaveBeenCalledTimes(1);
});

// The daily note (plan D1): `/notes/today` and `/notes/day/Y-m-d` open through the shell's door; anything else goes to the web.
it('opens the day note through the shell\'s door, today in the device\'s own zone, and nothing else', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 9, 29, 12, 0, 0));
  const db = { get: vi.fn() } as never;
  const open = vi.fn();

  try {
    journalDoor.open = open;
    for (const href of ['/notes/today', '/notes/today?x=1', '/notes/day/2026-10-28', 'https://piju.test/notes/day/2026-10-28#top']) openHref(href, 'https://piju.test', db);
    expect(open.mock.calls).toEqual([['2026-10-29'], ['2026-10-29'], ['2026-10-28'], ['2026-10-28']]);
    expect(held.browser).not.toHaveBeenCalled();

    // Not a real date, another host, a longer path, and no store to look in: the web, as before.
    for (const href of ['/notes/day/2026-02-30', 'https://evil.test/notes/today', '/notes/today/x', '/notes/day/2026-10-28/x']) openHref(href, 'https://piju.test', db);
    openHref('/notes/today', 'https://piju.test');
    expect(open).toHaveBeenCalledTimes(4);
    expect(held.browser.mock.calls.map(([url]) => url)).toEqual([
      'https://piju.test/notes/day/2026-02-30', 'https://evil.test/notes/today', 'https://piju.test/notes/today/x', 'https://piju.test/notes/day/2026-10-28/x', 'https://piju.test/notes/today',
    ]);

    // The shell is not up (no door): the link goes to the browser rather than nowhere.
    journalDoor.open = null;
    held.browser.mockReset();
    openHref('/notes/today', 'https://piju.test', db);
    expect(held.browser.mock.calls).toEqual([['https://piju.test/notes/today']]);
  } finally {
    vi.useRealTimers();
  }
});
