import { describe, expect, it } from 'vitest';
import type { SyncPage, Transport, WireRequest, WireResponse, WorkspaceRow } from '../../wire/types';
import { recorded } from '../../wire/__tests__/fixtures';
import type { Db } from '../../store/db';
import { freshDb } from '../../store/node';
import { append, buried, depth, entries } from '../../store/queue';
import { board, cursorFor, knownWorkspaces, task } from '../../store/store';
import { SyncError, sync } from '../sync';

const first = recorded.syncFirst.body as SyncPage;

const blank = (over: Partial<SyncPage> = {}): SyncPage => ({
  cursor: 'c', reset: false, more: false,
  spaces: [], sections: [], tasks: [], links: [], labels: [], label_links: [], pins: [],
  notes: [], note_folders: [], attachments: [], comments: [],
  tombstones: { space: [], section: [], task: [] },
  ...over,
});

/**
 * A server that answers `/workspaces` from a list and `/tasks/sync` from a
 * function of the workspace asked for; commands always apply.
 */
function server(options: {
  workspaces: WorkspaceRow[];
  page?: (tenantId: number, cursor: string | null) => SyncPage;
  echo?: (tenantId: number) => number;
  onCommands?: (request: WireRequest) => WireResponse;
}) {
  const asked: WireRequest[] = [];

  const transport: Transport = async (request) => {
    asked.push(request);

    if (request.path === '/api/v1/workspaces') {
      return { status: 200, headers: {}, body: { success: true, workspaces: options.workspaces } };
    }

    if (request.path === '/api/v1/tasks/commands') {
      if (options.onCommands) {
        return options.onCommands(request);
      }

      const commands = (request.body as { commands: { id: string; type: string }[] }).commands;

      return {
        status: 200,
        headers: {},
        body: {
          success: true,
          results: commands.map((command) => ({
            id: command.id, type: command.type, status: 'ok', data: { task_id: 1 },
          })),
        },
      };
    }

    const tenantId = Number(request.headers['X-Tenant-Id']);
    const page = options.page ? options.page(tenantId, request.query?.cursor ?? null) : blank({ cursor: `c${tenantId}` });

    return {
      status: 200,
      headers: { 'X-Tenant-Id': String(options.echo ? options.echo(tenantId) : tenantId) },
      body: page,
    };
  };

  return { transport, asked };
}

const ONE: WorkspaceRow[] = [{ id: 1, name: 'Test Org', is_default: true }];
const TWO: WorkspaceRow[] = [
  { id: 1, name: 'Test Org', is_default: true },
  { id: 2, name: 'Second Org', is_default: false },
];

describe('a first sync', () => {
  it.each(['task.update', 'task.delete'] as const)('recovers a refused %s overlay even when the unchanged server row is absent from deltas', async type => {
    const db = await freshDb();
    const id = first.tasks[0].id;
    await sync(db, server({ workspaces: ONE, page: () => ({ ...first, cursor: 'before' }) }).transport);
    await append(db, { tenantId: 1, type, args: { task_id: id, title: 'Rejected title' } });
    const remote = server({
      workspaces: ONE,
      page: (_tenant, cursor) => cursor === null ? { ...first, cursor: 'after' } : blank({ cursor: 'after' }),
      onCommands: request => ({ status: 200, headers: {}, body: { success: false,
        results: (request.body as { commands: { id: string; type: string }[] }).commands.map(command => ({
          ...command, status: 'error', error: { code: 'invalid', message: 'Refused', http_status: 422 },
        })),
      } }),
    });
    await sync(db, remote.transport);
    expect((await task(db, 1, id))?.title).toBe(first.tasks[0].title);
    expect(await depth(db, 1)).toBe(0);
    expect((await buried(db))[0].reason).toBe('refused');
    await db.close();
  });
  it('pulls every workspace under its own header and files a cursor each', async () => {
    const db = await freshDb();
    const { transport, asked } = server({
      workspaces: TWO,
      page: (tenantId) => ({ ...first, cursor: `cursor-${tenantId}` }),
    });

    const report = await sync(db, transport);

    expect(report.added).toEqual([1, 2]);
    expect(report.results.map((row) => row.tenantId)).toEqual([1, 2]);

    // One cursor per membership: SyncCursor refuses a cursor issued for
    // another tenant, so one cannot span two.
    expect(await cursorFor(db, 1)).toBe('cursor-1');
    expect(await cursorFor(db, 2)).toBe('cursor-2');

    const syncs = asked.filter((request) => request.path === '/api/v1/tasks/sync');

    expect(syncs.map((request) => request.headers['X-Tenant-Id'])).toEqual(['1', '2']);
  });

  it('asks who this account is before it asks for anything else', async () => {
    const db = await freshDb();
    const { transport, asked } = server({ workspaces: ONE });

    await sync(db, transport);

    expect(asked[0].path).toBe('/api/v1/workspaces');
    expect(asked[0].headers['X-Tenant-Id']).toBeUndefined();
  });

  it('refuses a feed the server says it answered for somebody else', async () => {
    const db = await freshDb();
    const { transport } = server({ workspaces: TWO, echo: () => 99 });

    // Merging a feed into the wrong workspace applies its tombstones to the
    // wrong board, and the next pull of the real one deletes every row of it.
    await expect(sync(db, transport)).rejects.toThrow(SyncError);
  });
});

describe('the gate: a second workspace appears without a reinstall', () => {
  it('picks up a workspace the account was added to after the first sync', async () => {
    const db = await freshDb();

    await sync(db, server({ workspaces: ONE, page: () => ({ ...first, cursor: 'one' }) }).transport);

    expect(await knownWorkspaces(db)).toEqual([1]);

    // Somebody accepts an invitation on the web. Nothing is reinstalled and
    // nothing is re-paired: the next sync simply asks again.
    const second = server({
      workspaces: TWO,
      page: (tenantId) => ({ ...first, cursor: `cursor-${tenantId}` }),
    });

    const report = await sync(db, second.transport);

    expect(report.added).toEqual([2]);
    expect(await knownWorkspaces(db)).toEqual([1, 2]);
    expect(report.results.find((row) => row.tenantId === 2)?.name).toBe('Second Org');

    // And its rows really are there, under their own tenant.
    expect(await task(db, 2, first.tasks[0].id)).not.toBeNull();
  });

  it('lets go of a workspace the account was removed from', async () => {
    const db = await freshDb();

    await sync(db, server({ workspaces: TWO, page: () => ({ ...first, cursor: 'x' }) }).transport);
    await append(db, { tenantId: 2, type: 'task.complete', args: { task_id: first.tasks[0].id } });

    const report = await sync(db, server({ workspaces: ONE }).transport);

    expect(report.gone).toEqual([2]);
    expect(await knownWorkspaces(db)).toEqual([1]);
    expect(await task(db, 2, first.tasks[0].id)).toBeNull();

    // ⚠️ The unsent write is buried, not deleted. It was the reader's, it never
    // went, and it never can — deleting it quietly leaves nobody able to say
    // what was lost.
    expect(report.abandoned).toBe(1);
    expect(await depth(db, 2)).toBe(0);
    expect((await buried(db, 2)).map((row) => row.reason)).toEqual(['unreachable']);
  });

  it('never asks the server about a workspace it has just let go of', async () => {
    const db = await freshDb();

    await sync(db, server({ workspaces: TWO, page: () => ({ ...first, cursor: 'x' }) }).transport);
    await append(db, { tenantId: 2, type: 'task.complete', args: { task_id: 1 } });

    const after = server({ workspaces: ONE });

    await sync(db, after.transport);

    // Reconciled before anything is drained, so a lost membership costs no
    // refused round trip — and not one per sync for ever.
    expect(after.asked.every((request) => request.headers['X-Tenant-Id'] !== '2')).toBe(true);
  });
});

describe('the queue and the pull', () => {
  it('sends what is held before it asks what changed', async () => {
    const db = await freshDb();

    await sync(db, server({ workspaces: ONE, page: () => ({ ...first, cursor: 'a' }) }).transport);
    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: first.tasks[0].id } });

    const second = server({ workspaces: ONE, page: () => ({ ...first, cursor: 'b' }) });

    await sync(db, second.transport);

    const paths = second.asked.map((request) => request.path);

    // Pulling first asks the server about a task it is about to be told the
    // truth of, and shows the reader one round of stale values for nothing.
    expect(paths.indexOf('/api/v1/tasks/commands')).toBeLessThan(paths.indexOf('/api/v1/tasks/sync'));
  });

  it('lays an unsent edit back over the rows the pull just wrote', async () => {
    const db = await freshDb();
    const id = first.tasks[0].id;

    await sync(db, server({ workspaces: ONE, page: () => ({ ...first, cursor: 'a' }) }).transport);
    await append(db, { tenantId: 1, type: 'task.update', args: { task_id: id, title: 'Typed on the train' } });

    // The server has never heard of the edit and keeps answering the old title.
    const report = await sync(db, server({
      workspaces: ONE,
      page: () => ({ ...first, cursor: 'b' }),
      onCommands: () => ({ status: 503, headers: {}, body: {} }),
    }).transport);

    expect(report.results[0].applied.replayed).toBe(1);
    // Without the replay the reader watches their own work disappear and does
    // it again — while the pending marker still says it is queued.
    expect((await task(db, 1, id))?.title).toBe('Typed on the train');
    expect(await depth(db, 1)).toBe(1);
  });

  it('brings a locally created task back after a reset', async () => {
    const db = await freshDb();

    await sync(db, server({ workspaces: ONE, page: () => ({ ...first, cursor: 'a' }) }).transport);

    const made = await append(db, {
      tenantId: 1, type: 'task.create',
      args: { space_id: first.spaces[0].id, title: 'Made with no signal' },
    });

    // A reset drops every row of the workspace — including the negative-id one
    // no server has heard of — while the queue is deliberately kept.
    const report = await sync(db, server({
      workspaces: ONE,
      page: () => ({ ...first, cursor: 'after-reset', reset: true }),
      onCommands: () => ({ status: 503, headers: {}, body: {} }),
    }).transport);

    expect(report.results[0].applied.reset).toBe(true);
    expect(await depth(db, 1)).toBe(1);
    expect((await task(db, 1, made.mintedLocalId!))?.title).toBe('Made with no signal');
    // And it is on a board again, or nobody would ever see it.
    expect((await board(db, 1, first.spaces[0].id)).some((card) => card.id === made.mintedLocalId)).toBe(true);
  });

  it('replays in seq order, so the store shows what the server will end up with', async () => {
    const db = await freshDb();
    const id = first.tasks[0].id;

    await sync(db, server({ workspaces: ONE, page: () => ({ ...first, cursor: 'a' }) }).transport);
    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: id } });
    await append(db, { tenantId: 1, type: 'task.reopen', args: { task_id: id } });

    await sync(db, server({
      workspaces: ONE,
      page: () => ({ ...first, cursor: 'b' }),
      onCommands: () => ({ status: 503, headers: {}, body: {} }),
    }).transport);

    // Two writes to one field are not commutative; the last one is the truth.
    expect((await task(db, 1, id))?.completed_at).toBeNull();
    expect((await entries(db, 1)).map((entry) => entry.type)).toEqual(['task.complete', 'task.reopen']);
  });

  it('stops the whole sync when the credential has lapsed', async () => {
    const db = await freshDb();

    await sync(db, server({ workspaces: TWO, page: () => ({ ...first, cursor: 'a' }) }).transport);
    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });

    const dead = server({
      workspaces: TWO,
      onCommands: () => ({ status: 401, headers: {}, body: { message: 'Unauthenticated.' } }),
    });

    const report = await sync(db, dead.transport);

    expect(report.parked).toBe(true);
    // Every other workspace carries the same dead credential.
    expect(report.results).toHaveLength(0);
    // And nothing was lost.
    expect(await depth(db, 1)).toBe(1);
    expect((await entries(db, 1))[0].batchKey).toBeNull();
  });

  it('skips the drain entirely on a first sync after pairing', async () => {
    const db = await freshDb();
    const { transport, asked } = server({ workspaces: ONE, page: () => ({ ...first, cursor: 'a' }) });

    await sync(db, transport, { pullOnly: true });

    expect(asked.some((request) => request.path === '/api/v1/tasks/commands')).toBe(false);
  });
});

/**
 * ⚠️ THE DEFECT THIS PINS COST A REAL PERSON TWO DAYS OF EDITS. A pairing had
 * minted a READ-ONLY token; every write answered 403; the drain reported
 * `forbidden`; and `sync()` read that as "the membership was taken away" and
 * called `abandon()`, which buried the entire queue under the sentence "you
 * are no longer in that workspace". The membership had never been touched.
 * Every sync destroyed that sync's work, silently, for as long as it lasted.
 *
 * ⚠️ SO THE MEMBERSHIP LIST IS NOW THE ONLY THING THAT MAY DESTROY A QUEUE.
 * A 403 is the answer a read-only token, a proxy, a deploy window and a lost
 * membership all give; `GET /api/v1/workspaces` distinguishes them, and it is
 * already asked at the top of every sync.
 */
describe('a workspace that refuses this device its writes', () => {
  const readOnly = () => server({
    workspaces: TWO,
    page: () => ({ ...first, cursor: 'y' }),
    onCommands: (request) => request.headers['X-Tenant-Id'] === '2'
      ? { status: 403, headers: {}, body: { success: false, error: 'That workspace is not yours.' } }
      : { status: 200, headers: {}, body: { success: true, results: [] } },
  });

  async function paired(): Promise<Db> {
    const db = await freshDb();

    await sync(db, server({ workspaces: TWO, page: () => ({ ...first, cursor: 'x' }) }).transport);
    await append(db, { tenantId: 2, type: 'task.complete', args: { task_id: first.tasks[0].id } });

    return db;
  }

  it('keeps the write instead of burying it, and says so', async () => {
    const db = await paired();

    const report = await sync(db, readOnly().transport);

    expect(report.refused).toEqual([2]);
    expect(report.gone).not.toContain(2);
    expect(report.abandoned).toBe(0);
    // ⚠️ THE WRITE IS STILL THERE — queued, unclaimed, and nothing is buried.
    expect(await depth(db, 2)).toBe(1);
    expect(await buried(db, 2)).toEqual([]);
    expect(await knownWorkspaces(db)).toEqual([1, 2]);
    await db.close();
  });

  it('still reads the workspace it may not write to', async () => {
    const db = await paired();

    // A device that cannot write can very often still read perfectly well, and
    // stopping its reads as well would turn a refusal into a dead app.
    const report = await sync(db, readOnly().transport);

    expect(report.results.map((row) => row.tenantId)).toEqual([1, 2]);
    expect(await task(db, 2, first.tasks[0].id)).not.toBeNull();
    await db.close();
  });

  it('sends what it held the moment the refusal stops', async () => {
    const db = await paired();

    await sync(db, readOnly().transport);
    const report = await sync(db, server({ workspaces: TWO, page: () => blank({ cursor: 'z' }) }).transport);

    expect(report.refused).toEqual([]);
    expect(await depth(db, 2)).toBe(0);
    expect(report.results.find((row) => row.tenantId === 2)?.drained?.sent).toBe(1);
    await db.close();
  });

  it('buries the queue only once the membership list itself drops the workspace', async () => {
    const db = await paired();

    await sync(db, readOnly().transport);
    const report = await sync(db, server({ workspaces: ONE }).transport);

    expect(report.gone).toEqual([2]);
    expect(report.abandoned).toBe(1);
    expect(await knownWorkspaces(db)).toEqual([1]);
    expect((await buried(db, 2)).map((row) => row.reason)).toEqual(['unreachable']);
    await db.close();
  });

  it('skips a workspace whose feed refuses it, rather than taking the sync down', async () => {
    const db = await paired();
    // Both halves refused — which is exactly what a membership that really HAS
    // gone away answers, and the case the old destructive branch was written
    // for. It still must not cost the queue: the list at the top of the next
    // sync is what says whether this was a lapse or a leaving.
    const under = readOnly();
    const transport: Transport = async (request) =>
      request.path === '/api/v1/tasks/sync' && request.headers['X-Tenant-Id'] === '2'
        ? { status: 403, headers: {}, body: { success: false } }
        : under.transport(request);

    const report = await sync(db, transport);

    expect(report.refused).toEqual([2]);
    expect(report.abandoned).toBe(0);
    expect(await depth(db, 2)).toBe(1);
    // ⚠️ AND WORKSPACE 1 WAS STILL SYNCED. A thrown `PullError` here takes the
    // whole run down and leaves every workspace after this one untouched.
    expect(report.results.map((row) => row.tenantId)).toEqual([1]);
    await db.close();
  });
});

/**
 * ⚠️ THE BUG THIS PINS: dark chosen in a tunnel, light again on the platform.
 * `setLook` repaints and PATCHes best-effort; when that PATCH got no answer the
 * next sync asked `GET /v1/appearance`, was told the desk's old look, and wrote
 * it over the reader's. So what this phone still owes is sent before anything
 * is asked, and nothing is asked until it has landed.
 */
describe('the look this phone still owes the server', () => {
  const noAnswer = (): Error => {
    const error = new Error('nothing came back');
    error.name = 'TransportError';

    return error;
  };

  function looks(options: {
    patch: (body: unknown) => WireResponse | Error;
    held: { theme: string; accent: string };
  }) {
    const inner = server({ workspaces: ONE });
    const asked: WireRequest[] = [];
    let onServer = { ...options.held };

    const transport: Transport = async (request) => {
      if (request.path !== '/api/v1/appearance') {
        return inner.transport(request);
      }

      asked.push(request);

      if (request.method === 'PATCH') {
        const answer = options.patch(request.body);

        if (answer instanceof Error) {
          throw answer;
        }

        if (answer.status === 200) {
          onServer = { ...onServer, ...(request.body as { theme?: string; accent?: string }) };
        }

        return answer;
      }

      return {
        status: 200,
        headers: {},
        body: { success: true, appearance: { ...onServer, themes: [], accents: [] } },
      };
    };

    return { transport, asked };
  }

  it('sends what is owed before it asks, and the answer that follows agrees', async () => {
    const db = await freshDb();
    const { holdUnsentLook, rememberAppearance, storedAppearance, unsentLook } = await import('../../store/store');

    await rememberAppearance(db, { theme: 'dark', accent: 'amber' });
    await holdUnsentLook(db, { theme: 'dark', accent: 'amber' });

    const { transport, asked } = looks({
      held: { theme: 'light', accent: 'indigo' },
      patch: () => ({ status: 200, headers: {}, body: { success: true, appearance: { theme: 'dark', accent: 'amber', themes: [], accents: [] } } }),
    });

    await sync(db, transport);

    expect(asked.map((request) => request.method)).toEqual(['PATCH', 'GET']);
    expect(asked[0].body).toEqual({ theme: 'dark', accent: 'amber' });
    expect(await unsentLook(db)).toBeNull();
    expect(await storedAppearance(db)).toEqual({
      theme: 'dark', accent: 'amber', highContrast: false, density: 'comfortable', muteColours: false, reduceMotion: false,
      textSize: 'default', pureBlack: false, postitColour: 'yellow',
    });
  });

  it('asks nothing while the send gets no answer, so the local look stands', async () => {
    const db = await freshDb();
    const { holdUnsentLook, rememberAppearance, storedAppearance, unsentLook } = await import('../../store/store');

    await rememberAppearance(db, { theme: 'dark', accent: 'amber' });
    await holdUnsentLook(db, { theme: 'dark', accent: 'amber' });

    const { transport, asked } = looks({
      held: { theme: 'light', accent: 'indigo' },
      patch: () => noAnswer(),
    });

    await sync(db, transport);

    expect(asked.map((request) => request.method)).toEqual(['PATCH']);
    expect(await unsentLook(db)).toEqual({
      theme: 'dark', accent: 'amber',
      highContrast: undefined, density: undefined, muteColours: undefined, reduceMotion: undefined, textSize: undefined,
      pureBlack: undefined,
    });
    expect(await storedAppearance(db)).toEqual({
      theme: 'dark', accent: 'amber', highContrast: false, density: 'comfortable', muteColours: false, reduceMotion: false,
      textSize: 'default', pureBlack: false, postitColour: 'yellow',
    });
  });

  /**
   * ⚠️ REFUSED IS NOT UNANSWERED. A read-only pairing is refused every time;
   * holding the choice would hold every future ask hostage to it.
   */
  it('drops a refused choice and follows the server again', async () => {
    const db = await freshDb();
    const { holdUnsentLook, rememberAppearance, storedAppearance, unsentLook } = await import('../../store/store');

    await rememberAppearance(db, { theme: 'dark', accent: 'amber' });
    await holdUnsentLook(db, { theme: 'dark', accent: 'amber' });

    const { transport, asked } = looks({
      held: { theme: 'light', accent: 'indigo' },
      patch: () => ({ status: 403, headers: {}, body: { success: false } }),
    });

    await sync(db, transport);

    expect(asked.map((request) => request.method)).toEqual(['PATCH', 'GET']);
    expect(await unsentLook(db)).toBeNull();
    expect(await storedAppearance(db)).toEqual({
      theme: 'light', accent: 'indigo', highContrast: false, density: 'comfortable', muteColours: false, reduceMotion: false,
      textSize: 'default', pureBlack: false, postitColour: 'yellow',
    });
  });

  it('asks straight away when nothing is owed', async () => {
    const db = await freshDb();
    const { storedAppearance } = await import('../../store/store');

    const { transport, asked } = looks({
      held: { theme: 'light', accent: 'forest' },
      patch: () => ({ status: 200, headers: {}, body: {} }),
    });

    await sync(db, transport);

    expect(asked.map((request) => request.method)).toEqual(['GET']);
    expect(await storedAppearance(db)).toEqual({
      theme: 'light', accent: 'forest', highContrast: false, density: 'comfortable', muteColours: false, reduceMotion: false,
      textSize: 'default', pureBlack: false, postitColour: 'yellow',
    });
  });

  // ⚠️ THE OS READ NEVER TOUCHES THIS PATH — sync only ever carries the
  // stored setting; the OR with `AccessibilityInfo` happens in `state.tsx`,
  // which is what `applyPalette`'s own contrast argument is for.
  it('carries a true high_contrast the server answers with, into the stored look', async () => {
    const db = await freshDb();
    const { storedAppearance } = await import('../../store/store');

    const { transport } = looks({
      held: { theme: 'light', accent: 'forest' },
      patch: () => ({ status: 200, headers: {}, body: {} }),
    });

    const withContrast: Transport = async (request) => {
      const answer = await transport(request);

      if (request.path === '/api/v1/appearance' && request.method === 'GET' && answer.status === 200) {
        const held = (answer.body as { appearance: Record<string, unknown> }).appearance;

        return { ...answer, body: { success: true, appearance: { ...held, high_contrast: true } } };
      }

      return answer;
    };

    await sync(db, withContrast);

    expect(await storedAppearance(db)).toEqual({
      theme: 'light', accent: 'forest', highContrast: true, density: 'comfortable', muteColours: false, reduceMotion: false,
      textSize: 'default', pureBlack: false, postitColour: 'yellow',
    });
  });

  it('carries density, mute_colours, reduce_motion and text_size the server answers with, into the stored look', async () => {
    const db = await freshDb();
    const { storedAppearance } = await import('../../store/store');

    const { transport } = looks({
      held: { theme: 'light', accent: 'forest' },
      patch: () => ({ status: 200, headers: {}, body: {} }),
    });

    const withExtras: Transport = async (request) => {
      const answer = await transport(request);

      if (request.path === '/api/v1/appearance' && request.method === 'GET' && answer.status === 200) {
        const held = (answer.body as { appearance: Record<string, unknown> }).appearance;

        return {
          ...answer,
          body: { success: true, appearance: { ...held, density: 'compact', mute_colours: true, reduce_motion: true, text_size: 'large' } },
        };
      }

      return answer;
    };

    await sync(db, withExtras);

    expect(await storedAppearance(db)).toEqual({
      theme: 'light', accent: 'forest',
      highContrast: false, density: 'compact', muteColours: true, reduceMotion: true, textSize: 'large', pureBlack: false, postitColour: 'yellow',
    });
  });

  it('sends a post-it colour still owed, then stores the one the server answers with', async () => {
    const db = await freshDb();
    const { storedAppearance, holdUnsentLook } = await import('../../store/store');
    await holdUnsentLook(db, { theme: 'dark', accent: 'forest', postitColour: 'green' });
    const sent: unknown[] = [];

    const { transport } = looks({ held: { theme: 'dark', accent: 'forest' }, patch: () => ({ status: 200, headers: {}, body: {} }) });
    const withColour: Transport = async (request) => {
      if (request.method === 'PATCH') sent.push(request.body);
      const answer = await transport(request);
      if (request.path === '/api/v1/appearance' && request.method === 'GET' && answer.status === 200) {
        const held = (answer.body as { appearance: Record<string, unknown> }).appearance;
        return { ...answer, body: { success: true, appearance: { ...held, postit_colour: 'orange' } } };
      }
      return answer;
    };

    await sync(db, withColour);

    expect(sent).toEqual([expect.objectContaining({ postit_colour: 'green' })]);
    expect((await storedAppearance(db))?.postitColour).toBe('orange');
  });

  it('carries a true pure_black the server answers with, into the stored look', async () => {
    const db = await freshDb();
    const { storedAppearance } = await import('../../store/store');

    const { transport } = looks({
      held: { theme: 'dark', accent: 'forest' },
      patch: () => ({ status: 200, headers: {}, body: {} }),
    });

    const withBlack: Transport = async (request) => {
      const answer = await transport(request);

      if (request.path === '/api/v1/appearance' && request.method === 'GET' && answer.status === 200) {
        const held = (answer.body as { appearance: Record<string, unknown> }).appearance;

        return { ...answer, body: { success: true, appearance: { ...held, pure_black: true } } };
      }

      return answer;
    };

    await sync(db, withBlack);

    expect(await storedAppearance(db)).toEqual({
      theme: 'dark', accent: 'forest',
      highContrast: false, density: 'comfortable', muteColours: false, reduceMotion: false, textSize: 'default', pureBlack: true, postitColour: 'yellow',
    });
  });
});
