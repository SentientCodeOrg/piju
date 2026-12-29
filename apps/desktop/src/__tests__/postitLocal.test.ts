import { expect, it, vi } from 'vitest';

/** ⌃⌥N offline: the window of a note with a local id (`postit-1-n5`) speaks as that pair. */
const sent = vi.hoisted(() => [] as { event: string; payload: Record<string, unknown> }[]);
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: async (_: string, args: { event: string; payload: Record<string, unknown> }) => { sent.push(args); },
}));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({
  label: 'postit-1-n5',
  listen: async () => () => {},
  onCloseRequested: async () => () => {},
  onMoved: async () => () => {},
  onResized: async () => () => {},
}) }));

it("a local id's window asks for its own note, the negative id", async () => {
  await (await import('../postit')).started;
  expect(sent).toEqual([{ event: 'postit:ask', payload: { tenant: 1, id: -5 } }]);
});
