/// <reference types="node" />
/**
 * H9 in a live room (collaborative-editing plan §4.5, §5.6, §7 P6): the desktop task panel's
 * description, through the real `RichBox` -> prose engine -> `collab.ts`, against the REAL
 * collaboration server over real WebSockets, Laravel stubbed at its internal door.
 *
 * What is the panel's own here: the ticket comes from the task's door and waits for this device's
 * outbox, a bound box queues no `task.update` and still whispers "editing", a store of the room
 * reaches the local row, and text a room never stored leaves as a `fork` save on the server's word.
 */
import { createHash, createHmac } from 'node:crypto';

import { fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
// @ts-expect-error -- `ws` ships no types; only its constructor is used here.
import WebSocket from 'ws';
import { GALA } from '@piju/core/view/__tests__/world';
import { EDITING } from '@piju/core/wire/live';
import type { Transport } from '@piju/core/wire/types';
import type { Answer } from '../../../../../collab/src/laravel';
import { createCollab } from '../../../../../collab/src/server';
import { contextOf } from '../../../../../resources/js/web/proseEditor/mount';
import { openerOver } from '../../live/taskLive';
import type { LivePort } from '../../live/socket';
import { richBox } from '../../rich/__tests__/richTest';
import { readLocal } from '../../screens/localProjection';
import { workLabels } from '../../screens/workLabels';
import { DesktopTaskPanel } from '../DesktopTaskPanel';
import { localDb, ownEverything, TODAY } from './fixture';

const SECRET = 'ticket-secret';
const RETAINED = { retainCompletedSince: '2026-01-01', calendarFrom: '2026-01-01', calendarTo: '2027-01-01' };
const PEOPLE = { people: [], wiki: new Map<string, number>(), links: async () => [] };
const sha1 = (s: string): string => createHash('sha1').update(s).digest('hex');
const servers: Array<ReturnType<typeof createCollab>['server']> = [];

beforeAll(() => {
  document.head.innerHTML = '<meta name="piju-editor" content="prose on">';
  delete (window as { TasksRichEditor?: unknown }).TasksRichEditor;
  // ⚠️ jsdom's global WebSocket is Node's, whose events jsdom cannot carry: `ws`, with the page's Origin.
  (globalThis as { WebSocket: unknown }).WebSocket = class extends WebSocket {
    constructor(url: string, protocols?: string | string[]) {
      super(url, protocols, { headers: { Origin: window.location.origin } });
    }
  };
});

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(servers.splice(0).map((s) => s.destroy()));
});

function mint(role = 'rw'): string {
  const json = Buffer.from(JSON.stringify({ u: 1, t: GALA, d: 'task.3', r: role, s: 1, e: Math.floor(Date.now() / 1000) + 300 }));

  return json.toString('base64url') + '.' + createHmac('sha256', SECRET).update(json).digest('base64url');
}

/** `CollabDocs` for one task description. */
async function serve(column: string): Promise<{ port: number; column: () => string }> {
  let now = column;
  let state: string | null = null;
  const { server } = createCollab({
    port: 0, ticketSecret: SECRET, origins: new Set([window.location.origin]), pollMs: 60_000, debounceMs: 30, maxDebounceMs: 100, descIdleMs: 30, descMaxMs: 100, backoff: () => 30, log: () => undefined,
    internal: async (verb, p): Promise<Answer> => {
      const sha = sha1(now);
      if (verb === 'load') return { status: 200, body: { id: state ? 7 : null, markdown: now, sha, state, state_sha: sha } };
      if (verb === 'head') return { status: 200, body: { unchanged: true } };
      if (p.base_sha !== sha) return { status: 409, body: { markdown: now, sha } };
      const echo = p.seed === true || p.markdown === now;
      if (!echo) now = p.markdown as string;
      state = p.state as string;
      return { status: 200, body: { id: 7, sha: sha1(now), markdown: now, echo, updated_at: '2030-02-03T04:05:06+00:00' } };
    },
  });
  await server.listen();
  servers.push(server);

  return { port: server.address.port, column: () => now };
}

async function panel(extra: { transport?: Transport; drained?: () => Promise<boolean>; takeFresh?: (task: unknown) => Promise<boolean>; online?: boolean; viewer?: boolean }) {
  // A task window holds no store: it asks main (`drained`). Main's own panel holds it (`db`).
  const db = await localDb();
  await ownEverything(db);
  const task = await readLocal(db, { kind: 'task', tenantId: GALA, taskId: 3 }, TODAY, RETAINED);
  if (task.kind !== 'task' || !task.data) throw new Error('missing task');
  const port: LivePort = { watch: vi.fn(() => () => {}), whisper: vi.fn(() => true) };
  const onCommand = vi.fn(async () => true);
  const { viewer, online = true, ...rest } = extra;
  // A reader without edit rights (D9).
  const data = viewer ? { ...task.data, canEdit: false } : task.data;
  const view = render(<DesktopTaskPanel data={data} online={online} panel={task.panel} today={TODAY} attachments={task.attachments} labels={workLabels()} prose={PEOPLE}
    onOpenTask={() => {}} onCommand={onCommand} onDraftChange={() => {}} openLive={openerOver(port)} {...(extra.drained ? {} : { db })} {...rest} />);
  const boxId = `desktop-${GALA}-${task.data.clientToken ?? task.data.card.id}-description-box`;

  return { db, task: task.data, port, onCommand, view, boxId };
}

/** The task door's answer: a ticket for this room, on this local server. */
const door = (port: number, role = 'rw'): Transport => vi.fn(async () => ({
  status: 200,
  body: { collab: true, ticket: mint(role), schema: 1, doc: 'task.3', role, url: `ws://127.0.0.1:${port}/collab/` },
})) as unknown as Transport;

describe('the desktop task panel\'s description in a live room', () => {
  it('asks the task\'s own door, queues no task.update while bound, still whispers editing, and a store reaches the local row', async () => {
    const { port, column } = await serve('Book the hall');
    const transport = door(port);
    const takeFresh = vi.fn(async () => true);
    const { task, port: live, onCommand, boxId } = await panel({ transport, takeFresh });
    const input = await richBox('Description');

    await waitFor(() => expect(contextOf(boxId)?.mode).toBe('room'));
    expect(vi.mocked(transport).mock.calls[0]![0]).toMatchObject({ method: 'POST', path: `/api/v1/tasks/${task.card.id}/collab-ticket` });

    const { view } = contextOf(boxId)!;

    view.dispatch(view.state.tr.insertText(' on Friday', view.state.doc.firstChild!.nodeSize - 1));
    fireEvent.blur(input);

    await waitFor(() => expect(column()).toBe('Book the hall on Friday'));
    await waitFor(() => expect(takeFresh).toHaveBeenCalledWith({ tenantId: GALA, id: task.card.id, description: 'Book the hall on Friday', updatedAt: '2030-02-03T04:05:06+00:00' }));
    expect(onCommand).not.toHaveBeenCalled();
    expect(live.whisper).toHaveBeenCalledWith(task.card.spaceId, EDITING, expect.anything());
  });

  it('a task window\'s box waits for main\'s outbox before it asks for a ticket (outbox first, then join)', async () => {
    const { port } = await serve('Book the hall');
    const transport = door(port);
    let release!: (value: boolean) => void;
    const drained = vi.fn(() => new Promise<boolean>((resolve) => { release = resolve; }));
    const { boxId } = await panel({ transport, drained });

    await richBox('Description');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(drained).toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();

    release(true);
    await waitFor(() => expect(contextOf(boxId)?.mode).toBe('room'));
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('a box that leaves its room with text the server never had sends a fork save on the server\'s last word', async () => {
    const { task, onCommand } = await panel({ transport: door(1), drained: async () => false });
    const input = await richBox('Description');
    const box = input.closest('[data-rich]')!;
    const field = document.getElementById(box.getAttribute('data-rich-value')!) as HTMLTextAreaElement;

    field.value = 'Mine, never stored';
    box.dispatchEvent(new CustomEvent('prose:room', { detail: { bound: false, stored: 'Stored by the room', keep: true } }));

    await waitFor(() => expect(onCommand).toHaveBeenCalledWith({
      tenantId: GALA, taskId: task.card.id, type: 'task.update',
      edits: { description: 'Mine, never stored' }, base: { description: 'Stored by the room' }, fork: true,
    }));
  });

  // D9: a reader who may not write watches the room read-only. The box is the room's, never the rendered prose.
  describe('for a reader without edit rights', () => {
    const wired = () => document.querySelector('[data-testid$="-description"] [data-rich-wired="1"]');
    const watching = () => document.querySelector('[data-testid$="-description"] [data-rich]');

    it('watches: a read-only box asks the task\'s door, joins the room, queues nothing and a store reaches the local row', async () => {
      const { port } = await serve('Book the hall');
      const transport = door(port, 'ro');
      const takeFresh = vi.fn(async () => true);
      const { task, onCommand, boxId } = await panel({ transport, takeFresh, viewer: true });

      await waitFor(() => expect(contextOf(boxId)?.mode).toBe('room'));
      expect(vi.mocked(transport).mock.calls[0]![0]).toMatchObject({ method: 'POST', path: `/api/v1/tasks/${task.card.id}/collab-ticket` });
      expect(contextOf(boxId)!.input.getAttribute('contenteditable')).toBe('false');
      expect(contextOf(boxId)!.input.textContent).toBe('Book the hall');
      expect(watching()).not.toBeNull();
      // The room's box, not the rendered prose beside it.
      expect(document.querySelector('[data-testid$="-description"] .tasks-markdown:not([data-rich-input])')).toBeNull();
      expect(onCommand).not.toHaveBeenCalled();
      // A store of the room reaches the local row, as an editor's does.
      watching()!.dispatchEvent(new CustomEvent('prose:stored', { detail: { markdown: 'Book the hall now', sha: '', updatedAt: '2030-02-03T04:05:06+00:00' } }));
      expect(takeFresh).toHaveBeenCalledWith({ tenantId: GALA, id: task.card.id, description: 'Book the hall now', updatedAt: '2030-02-03T04:05:06+00:00' });
    });

    it('collab off, or the old engine: the rendered prose, no box and no ticket', async () => {
      const transport = door(1, 'ro');

      for (const said of ['prose off', 'rich on']) {
        document.head.innerHTML = `<meta name="piju-editor" content="${said}">`;
        const { view } = await panel({ transport, viewer: true });

        expect(watching()).toBeNull();
        expect(view.container.querySelector('[data-testid$="-description"] .tasks-markdown')?.textContent).toContain('side room');
        view.unmount();
      }
      expect(transport).not.toHaveBeenCalled();
      document.head.innerHTML = '<meta name="piju-editor" content="prose on">';
    });

    it('offline: the rendered prose, no box and no ticket', async () => {
      const transport = door(1, 'ro');
      const { view } = await panel({ transport, viewer: true, online: false });

      expect(watching()).toBeNull();
      expect(wired()).toBeNull();
      expect(view.container.querySelector('[data-testid$="-description"] .tasks-markdown')?.textContent).toContain('side room');
      expect(transport).not.toHaveBeenCalled();
    });
  });
});
