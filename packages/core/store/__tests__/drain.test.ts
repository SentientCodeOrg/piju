import { describe, expect, it } from 'vitest';
import type { SyncPage, Transport, WireRequest, WireResponse } from '../../wire/types';
import { recorded } from '../../wire/__tests__/fixtures';
import { append, buried, depth, entries } from '../queue';
import { drain, drainAll } from '../drain';
import { applyPull, task } from '../store';
import { freshDb } from '../node';

const first = recorded.syncFirst.body as SyncPage;

/**
 * Deterministic, and different every call.
 *
 * ⚠️ `fixedRandom` WOULD MINT ONE KEY FOR EVERY BATCH, which is exactly the
 * bug two of the tests below exist to catch: a second batch must not be sent
 * under a name the server has already answered.
 */
function varyingRandom() {
  let nonce = 0;

  return (length: number): Uint8Array => {
    nonce += 1;

    return Uint8Array.from({ length }, (_, index) => (index * 7 + nonce * 31 + 3) % 256);
  };
}

const fixedRandom = varyingRandom();

async function seeded() {
  const db = await freshDb();

  await applyPull(db, 1, first);

  return db;
}

function answering(answers: (WireResponse | Error)[]) {
  const asked: WireRequest[] = [];
  let next = 0;

  const transport: Transport = async (request) => {
    asked.push(request);

    const answer = answers[Math.min(next, answers.length - 1)];

    next += 1;

    if (answer instanceof Error) {
      throw answer;
    }

    return answer;
  };

  return { transport, asked };
}

const ok = (results: unknown[]): WireResponse => ({
  status: 200, headers: {}, body: { success: true, results },
});

async function commentIds(db: Awaited<ReturnType<typeof freshDb>>): Promise<number[]> {
  const rows = await db.all<{ id: number }>('select id from comments order by id');

  return rows.map((row) => Number(row.id));
}

describe('draining', () => {
  it('sends the queue and empties it', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });
    await append(db, { tenantId: 1, type: 'task.reopen', args: { task_id: 1 } });

    const { transport, asked } = answering([recorded.commandsApplied]);
    const report = await drain(db, transport, { tenantId: 1, random: fixedRandom });

    expect(report).toMatchObject({ batches: 1, sent: 2 });
    expect(await depth(db, 1)).toBe(0);
    expect(asked[0].path).toBe('/api/v1/tasks/commands');
    expect(asked[0].headers['X-Tenant-Id']).toBe('1');
    expect(asked[0].headers['X-Idempotency-Key']).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  });

  it('sends a queued arrange with the stacks it holds', async () => {
    const db = await seeded();
    const stacks = [['today_plan', '-badges'], ['files']];

    await append(db, { tenantId: 1, type: 'home.arrange', args: { stacks } });

    const { transport, asked } = answering([recorded.commandsArrangeHome]);
    const report = await drain(db, transport, { tenantId: 1, random: fixedRandom });

    expect(report).toMatchObject({ batches: 1, sent: 1 });
    expect(await depth(db, 1)).toBe(0);

    const body = asked[0].body as { commands: { type: string; args: Record<string, unknown> }[] };

    expect(body.commands[0]).toMatchObject({ type: 'home.arrange', args: { stacks } });
  });

  it('sends a queued task.log_time with its token and settles on the recorded answer', async () => {
    const db = await seeded();

    await append(db, {
      tenantId: 1, type: 'task.log_time',
      args: { task_id: 1, minutes: 25, entry_date: '2026-09-23', client_token: 'run-token' },
    });

    const { transport, asked } = answering([recorded.commandsLogTime]);

    expect(await drain(db, transport, { tenantId: 1, random: fixedRandom })).toMatchObject({ batches: 1, sent: 1 });
    expect(await depth(db, 1)).toBe(0);

    const body = asked[0].body as { commands: { type: string; args: Record<string, unknown> }[] };

    expect(body.commands[0]).toMatchObject({ type: 'task.log_time', args: { task_id: 1, client_token: 'run-token' } });
  });

  it('leaves the batch claimed and keyed when the request never got an answer', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });

    const { transport } = answering([new Error('Network request failed')]);
    const report = await drain(db, transport, { tenantId: 1, random: fixedRandom });

    expect(report.retrying).toBe(true);

    const held = (await entries(db, 1))[0];

    // A rejection is not a failure: the request may have reached the server and
    // lost its reply on the way back.
    expect(held.batchKey).not.toBeNull();
    expect(held.tries).toBe(0);
  });

  it('sends the SAME key on the next attempt', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });

    const dead = answering([new Error('offline')]);

    await drain(db, dead.transport, { tenantId: 1, random: fixedRandom });

    const alive = answering([ok([{ id: 'c1', type: 'task.complete', status: 'ok', data: {} }])]);

    await drain(db, alive.transport, { tenantId: 1, random: fixedRandom });

    expect(alive.asked[0].headers['X-Idempotency-Key']).toBe(dead.asked[0].headers['X-Idempotency-Key']);
    expect(await depth(db, 1)).toBe(0);
  });

  it('parks the whole queue on a lapsed session rather than spending a try each', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });
    await append(db, { tenantId: 1, type: 'task.reopen', args: { task_id: 1 } });

    const { transport, asked } = answering([{ status: 401, headers: {}, body: { message: 'Unauthenticated.' } }]);
    const report = await drain(db, transport, { tenantId: 1, random: fixedRandom });

    expect(report.parked).toBe(true);
    expect(asked).toHaveLength(1);
    expect(await depth(db, 1)).toBe(2);
    expect((await entries(db, 1))[0]).toMatchObject({ batchKey: null, tries: 0 });
  });

  it('backs off on a 5xx and stops for this call', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });

    const { transport, asked } = answering([{ status: 503, headers: {}, body: {} }]);
    const report = await drain(db, transport, { tenantId: 1, now: () => 1_000, random: fixedRandom });

    expect(report.retrying).toBe(true);
    expect(asked).toHaveLength(1);
    expect((await entries(db, 1))[0].nextAt).toBe(2_000);
  });

  it('does not stop on a refusal: what is behind it goes out next', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });
    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 2 } });

    const { transport, asked } = answering([
      recorded.commandsRefused,
      ok([{ id: 'c2', type: 'task.complete', status: 'ok', data: {} }]),
    ]);

    const report = await drain(db, transport, { tenantId: 1, random: fixedRandom });

    expect(report).toMatchObject({ batches: 2, refused: 1, skipped: 1, sent: 1 });
    expect(asked).toHaveLength(2);
    // A second batch, so a second key: the first one names a body the server
    // has already answered.
    expect(asked[1].headers['X-Idempotency-Key']).not.toBe(asked[0].headers['X-Idempotency-Key']);
    expect(await depth(db, 1)).toBe(0);
    expect(await buried(db, 1)).toHaveLength(1);
  });

  it('walks a queue longer than one batch', async () => {
    const db = await seeded();

    for (let n = 0; n < 55; n += 1) {
      await append(db, { tenantId: 1, type: 'task.move', args: { task_id: 1, after_id: n } });
    }

    const { transport, asked } = answering([
      ok(Array.from({ length: 50 }, (_, i) => ({ id: `c${i + 1}`, type: 'task.move', status: 'ok', data: {} }))),
      ok(Array.from({ length: 5 }, (_, i) => ({ id: `c${i + 51}`, type: 'task.move', status: 'ok', data: {} }))),
    ]);

    const report = await drain(db, transport, { tenantId: 1, random: fixedRandom });

    expect(asked[0].body).toMatchObject({ commands: expect.any(Array) });
    expect((asked[0].body as { commands: unknown[] }).commands).toHaveLength(50);
    expect(report.sent).toBe(55);
    expect(await depth(db, 1)).toBe(0);
  });

  it('carries a create’s minted id into the store', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'task.create', args: { space_id: first.spaces[0].id, title: 'On the train' },
    });

    const { transport } = answering([ok([
      { id: `c${made.seq}`, type: 'task.create', status: 'ok', data: { task_id: 77 }, temp_id: `t${made.seq}` },
    ])]);

    const report = await drain(db, transport, { tenantId: 1, random: fixedRandom });

    expect(report.minted.get(`t${made.seq}`)).toBe(77);
    expect((await task(db, 1, 77))?.title).toBe('On the train');
    expect(await task(db, 1, made.mintedLocalId!)).toBeNull();
  });

  /**
   * ⚠️ A COMMENT IS THE SECOND THING THIS CLIENT MINTS AN ID FOR, and it is
   * settled from the command's own answer rather than through `minted` — that
   * map is keyed by the `temp_id` a create carries so LATER commands can name
   * the new task, and nothing ever names a comment.
   */
  it('renames a comment this device wrote to the id the server minted', async () => {
    const db = await seeded();

    const said = await append(db, {
      tenantId: 1, type: 'comment.create', args: { task_id: 1, body: 'Doors at seven.' },
    });

    expect(await commentIds(db)).toEqual([-said.seq]);

    const { transport } = answering([ok([
      { id: `c${said.seq}`, type: 'comment.create', status: 'ok', data: { comment_id: 501, task_id: 1 } },
    ])]);

    await drain(db, transport, { tenantId: 1, random: fixedRandom });

    expect(await commentIds(db)).toEqual([501]);
  });

  /**
   * ⚠️ THE PULL CAN WIN. The feed sends a comment the moment it exists, so the
   * server's copy may already be in the store when the batch settles — and then
   * the local row is a duplicate to drop rather than a row to become.
   */
  it('drops its own copy when the pull brought the server’s first', async () => {
    const db = await seeded();

    const said = await append(db, {
      tenantId: 1, type: 'comment.create', args: { task_id: 1, body: 'Doors at seven.' },
    });

    await applyPull(db, 1, {
      ...first,
      comments: [{
        id: 501, task_id: 1, user_id: 9, body: 'Doors at seven.', created_at: null, edited_at: null,
      }],
    });

    const { transport } = answering([ok([
      { id: `c${said.seq}`, type: 'comment.create', status: 'ok', data: { comment_id: 501, task_id: 1 } },
    ])]);

    await drain(db, transport, { tenantId: 1, random: fixedRandom });

    expect(await commentIds(db)).toEqual([501]);
  });

  /**
   * ⚠️ A REFUSED COMMENT LEAVES THE THREAD. Left there it is a line the reader
   * believes they said, on a board where nobody else can see it, for ever —
   * `forgetLocalMintWithin`'s rule for a task, applied to prose.
   */
  it('takes a refused comment back out of the thread', async () => {
    const db = await seeded();

    const said = await append(db, {
      tenantId: 1, type: 'comment.create', args: { task_id: 1, body: 'Doors at seven.' },
    });

    const { transport } = answering([ok([
      {
        id: `c${said.seq}`,
        type: 'comment.create',
        status: 'error',
        error: { code: 'forbidden', message: 'no', http_status: 403 },
      },
    ])]);

    await drain(db, transport, { tenantId: 1, random: fixedRandom });

    expect(await commentIds(db)).toEqual([]);
    expect((await buried(db)).map((one) => one.type)).toEqual(['comment.create']);
  });

  it('gives every comment a client_token, which is what stops it being said twice', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'comment.create', args: { task_id: 1, body: 'Doors at seven.' } });

    const { transport, asked } = answering([ok([])]);

    await drain(db, transport, { tenantId: 1, random: fixedRandom });

    const body = asked[0].body as { commands: { args: Record<string, unknown> }[] };

    expect(typeof body.commands[0].args.client_token).toBe('string');
  });

  it('stops and asks for a sync when the server could not keep the answer', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });

    const { transport } = answering([{
      status: 200,
      headers: { 'X-Idempotent-Replay': '1' },
      body: { success: true, replay_body_unavailable: true },
    }]);

    const report = await drain(db, transport, { tenantId: 1, random: fixedRandom });

    expect(report.requery).toBe(true);
    expect(await depth(db, 1)).toBe(0);
  });

  it('drains each workspace under its own tenant header', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });
    await append(db, { tenantId: 4, type: 'task.complete', args: { task_id: 9 } });

    const { transport, asked } = answering([
      ok([{ id: 'c1', type: 'task.complete', status: 'ok', data: {} }]),
      ok([{ id: 'c2', type: 'task.complete', status: 'ok', data: {} }]),
    ]);

    const reports = await drainAll(db, transport, { random: fixedRandom });

    expect([...reports.keys()]).toEqual([1, 4]);
    expect(asked.map((request) => request.headers['X-Tenant-Id'])).toEqual(['1', '4']);
    expect(await depth(db)).toBe(0);
  });

  it('stops rather than spinning when the answer names nothing it sent', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });

    // A 200 about some other request entirely.
    const { transport, asked } = answering([ok([{ id: 'c999', type: 'task.complete', status: 'ok', data: {} }])]);
    const report = await drain(db, transport, { tenantId: 1, random: fixedRandom });

    expect(report.stalled).toBe(true);
    expect(asked).toHaveLength(1);
    // Unclaimed and unharmed, waiting for a server that answers properly.
    expect(await depth(db, 1)).toBe(1);
    expect((await entries(db, 1))[0].batchKey).toBeNull();
  });

  it('gives every create a client_token, which is what survives a second batch', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'task.create', args: { space_id: first.spaces[0].id, title: 'On the train' },
    });

    const { transport, asked } = answering([{ status: 503, headers: {}, body: {} }]);

    await drain(db, transport, { tenantId: 1, random: fixedRandom });

    const commands = (asked[0].body as { commands: { args: Record<string, unknown>; temp_id?: string }[] }).commands;

    // The batch key covers one attempt at one body. A create put back and sent
    // again under a different key has nothing else stopping it minting twice —
    // and the server refuses a named create without one.
    expect(commands[0].temp_id).toBe(`t${made.seq}`);
    expect(commands[0].args.client_token).toMatch(/^[0-9a-f]{32}$/);

    const held = (await entries(db, 1))[0];

    expect(held.args.client_token).toBe(commands[0].args.client_token);
  });

  it('buries a batch this device should never have built rather than wedging on it', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.create', args: { space_id: 1, title: 'x' } });
    // A client_token taken back out from under it: the server would refuse the
    // named create, and `Batch.add` refuses it at this end first.
    await db.run("update queue set args = '{\"space_id\":1,\"title\":\"x\"}'");

    const { transport, asked } = answering([recorded.commandsApplied]);
    const report = await drain(db, transport, { tenantId: 1, random: fixedRandom });

    // ⚠️ NOT A THROW. Thrown, the rows keep their key, the next claim resumes
    // the same batch, rebuilds the same impossible body and throws again — the
    // queue can never move, and every workspace behind it never syncs.
    expect(report.condemned).toBe(1);
    expect(asked).toHaveLength(0);
    expect(await depth(db, 1)).toBe(0);

    const dead = await buried(db, 1);

    expect(dead[0].reason).toBe('undeliverable');
    expect(dead[0].message).toMatch(/client_token/);
    // And the optimistic row it drew is gone with it.
    expect(await db.all('select * from tasks where id < 0')).toHaveLength(0);
  });

  it('buries a batch the server refuses at the envelope', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });

    // A 422 about the body — retrying cannot fix it, and 425 and 403 are the
    // two 4xx that ARE about timing and access rather than the body.
    const { transport, asked } = answering([
      { status: 422, headers: {}, body: { success: false, error: 'Two commands share the id c1.' } },
    ]);

    const report = await drain(db, transport, { tenantId: 1, random: fixedRandom });

    expect(report.condemned).toBe(1);
    expect(asked).toHaveLength(1);
    expect(await depth(db, 1)).toBe(0);
    expect((await buried(db, 1))[0]).toMatchObject({ reason: 'undeliverable', httpStatus: 422 });
  });
});
