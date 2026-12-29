import { describe, expect, it } from 'vitest';

import { Batch, BatchError, KEY_PATTERN, mintClientToken, mintIdempotencyKey } from '../batch';
import { IDEMPOTENCY_HEADER, MAX_COMMANDS, TENANT_HEADER } from '../types';
import { fixedRandom } from './fixtures';

const create = (id: string, tempId?: string, token = 'tok-1') => ({
  id,
  type: 'task.create' as const,
  temp_id: tempId,
  args: { space_id: 1, title: 'From the phone', client_token: token },
});

describe('the idempotency key', () => {
  it('matches the pattern the server accepts', () => {
    expect(mintIdempotencyKey(fixedRandom)).toMatch(KEY_PATTERN);
  });

  /**
   * ⚠️ A MALFORMED KEY IS TREATED AS NO KEY AT ALL, SILENTLY. The server does
   * not refuse it — refusing would turn a client bug into lost work — so a key
   * outside the pattern buys no idempotency and nothing anywhere says so.
   */
  it('is inside the pattern rather than merely long', () => {
    const key = mintIdempotencyKey(fixedRandom);

    expect(key.length).toBeGreaterThanOrEqual(16);
    expect(key.length).toBeLessThanOrEqual(64);
    expect(key).not.toMatch(/[^A-Za-z0-9_-]/);
  });

  /**
   * ⚠️ THE KEY SURVIVES THE RETRY OR IT IS NOT IDEMPOTENCY. A batch that mints
   * a fresh key per attempt has never been seen by the server under that key,
   * so a lost reply becomes a second execution of the same writes.
   */
  it('is minted once and returned unchanged on every retry', () => {
    const batch = new Batch({ tenantId: 3, random: fixedRandom }).add(create('c1'));

    const first = batch.request();
    const second = batch.request();

    expect(first.headers[IDEMPOTENCY_HEADER]).toBe(batch.key);
    expect(second.headers[IDEMPOTENCY_HEADER]).toBe(batch.key);
  });
});

describe('the client token', () => {
  it('is hex and long enough to be globally unique', () => {
    expect(mintClientToken(fixedRandom)).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe('Batch', () => {
  it('names the workspace it wants', () => {
    const request = new Batch({ tenantId: 4, random: fixedRandom }).add(create('c1')).request();

    expect(request.headers[TENANT_HEADER]).toBe('4');
    expect(request.method).toBe('POST');
    expect(request.path).toBe('/api/v1/tasks/commands');
  });

  it('leaves the header off when no workspace was chosen', () => {
    const request = new Batch({ random: fixedRandom }).add(create('c1')).request();

    expect(request.headers[TENANT_HEADER]).toBeUndefined();
  });

  it('sends the commands in the order they were added', () => {
    const request = new Batch({ random: fixedRandom })
      .add(create('c1', 'draft-a'))
      .add({ id: 'c2', type: 'task.complete', args: { task_id: 'draft-a' } })
      .request();

    expect((request.body as { commands: { id: string }[] }).commands.map((c) => c.id)).toEqual(['c1', 'c2']);
  });

  it('refuses an empty batch rather than sending a 422', () => {
    expect(() => new Batch({ random: fixedRandom }).request()).toThrow(BatchError);
  });

  it('caps at the number the server caps at', () => {
    const batch = new Batch({ random: fixedRandom });

    for (let i = 0; i < MAX_COMMANDS; i++) {
      batch.add({ id: `c${i}`, type: 'task.complete', args: { task_id: i + 1 } });
    }

    expect(batch.full).toBe(true);
    expect(() => batch.add({ id: 'one-more', type: 'task.complete', args: { task_id: 1 } })).toThrow(/at most 50/);
  });

  it('refuses two commands sharing an id, which is what the result is matched back to', () => {
    const batch = new Batch({ random: fixedRandom }).add(create('c1'));

    expect(() => batch.add(create('c1'))).toThrow(/share the id/);
  });

  it('refuses to grow after it has been sent', () => {
    const batch = new Batch({ random: fixedRandom }).add(create('c1'));
    batch.request();

    expect(() => batch.add(create('c2'))).toThrow(/already been sent/);
  });
});

describe('the three refusals that make a temp id unambiguous', () => {
  /**
   * ⚠️ AN ALL-DIGIT NAME WOULD OVERLAP THE SET OF REAL IDS. Refused here so the
   * reader is told by their own client, rather than by a 422 arriving after the
   * queue has already stopped at its head.
   */
  it('refuses an all-digit name', () => {
    expect(() => new Batch({ random: fixedRandom }).add(create('c1', '4021'))).toThrow(/all digits/);
  });

  it('refuses a duplicate name, because the last bind would silently win', () => {
    const batch = new Batch({ random: fixedRandom }).add(create('c1', 'draft-a'));

    expect(() => batch.add(create('c2', 'draft-a', 'tok-2'))).toThrow(/share|declare/);
  });

  /**
   * ⚠️ A temp_id NEEDS A client_token BECAUSE THE BATCH IS NOT TRANSACTIONAL.
   * An untokened create makes a second task on the retry, the name binds to the
   * duplicate, and the complete queued behind it ticks the wrong row.
   */
  it('refuses a name with no client_token beside it', () => {
    const batch = new Batch({ random: fixedRandom });

    expect(() =>
      batch.add({ id: 'c1', type: 'task.create', temp_id: 'draft-a', args: { space_id: 1, title: 'X' } })
    ).toThrow(/client_token/);
  });

  /**
   * ⚠️ ONLY A CREATE MAY BE NAMED. The server's first cut let all nine bind,
   * because all nine return a task_id — and the client_token requirement was
   * being satisfied by eight commands that strip it and never read it, so the
   * gate passed while providing nothing.
   */
  it('refuses a name on a command that mints nothing', () => {
    const batch = new Batch({ random: fixedRandom });

    expect(() =>
      batch.add({ id: 'c1', type: 'task.complete', temp_id: 'draft-a', args: { task_id: 1, client_token: 'tok' } })
    ).toThrow(/mints no task/);
  });
});

describe('a batch given a key it already had', () => {
  /**
   * ⚠️ THIS IS HOW A BATCH SURVIVES THE PROCESS THAT BUILT IT. A durable queue
   * commits the key onto its rows BEFORE the request goes out, so a client
   * killed mid-send reopens holding a batch that knows its own name — see
   * `src/store/queue.ts` and its crash test.
   */
  it('uses it rather than minting one', () => {
    const key = 'abcdefghijklmnop';
    const batch = new Batch({ key, random: fixedRandom });

    batch.add({ id: 'c1', type: 'task.complete', args: { task_id: 1 } });

    expect(batch.key).toBe(key);
    expect(batch.request().headers['X-Idempotency-Key']).toBe(key);
  });

  it('refuses one the server would silently ignore', () => {
    // `IdempotentWrite` treats a malformed key as NO key — so a batch built
    // with one has no idempotency at all and nothing anywhere says so.
    expect(() => new Batch({ key: 'short', random: fixedRandom })).toThrow(/idempotency key/);
    expect(() => new Batch({ key: 'has spaces in it here', random: fixedRandom })).toThrow(/idempotency key/);
  });
});
