/** Plan with AI and the bin: the web's own paths, headers and answers. */
import { describe, expect, it } from 'vitest';

import { bin, binAct, extractPlan, OnlineError, PLAN_FILE_MAX_BYTES } from '../online';
import type { UploadRequest } from '../attachments';
import { IDEMPOTENCY_HEADER, TENANT_HEADER, type WireResponse } from '../types';
import { replaying } from './fixtures';

const KEY = 'b'.repeat(32);
const response = (status: number, body: unknown): WireResponse => ({ status, headers: {}, body });

describe('the bin', () => {
  it('reads the list, with the search only when there is one', async () => {
    const { transport, asked } = replaying([
      response(200, { success: true, items: [], term: null, retentionDays: 90, maxSearch: 100 }),
      response(200, { success: true, items: [], term: 'a b', retentionDays: 90, maxSearch: 100 }),
    ]);

    expect((await bin(transport, null)).retentionDays).toBe(90);
    await bin(transport, 'a b');
    expect(asked.map((one) => one.path)).toEqual(['/api/v1/trash', '/api/v1/trash?q=a%20b']);
  });

  it('posts each act to the web path, keyed, naming no workspace', async () => {
    const { transport, asked } = replaying(Array.from({ length: 4 }, () => response(200, { success: true, restored: 1 })));

    await binAct(transport, { restore: 7 }, KEY);
    await binAct(transport, { purge: 8 }, KEY);
    await binAct(transport, { bulk: 'purge', ids: [1, 2] }, KEY);
    await binAct(transport, { empty: true }, KEY);

    expect(asked.map((one) => [one.path, one.body])).toEqual([
      ['/api/v1/tasks/7/restore', {}],
      ['/api/v1/tasks/8/purge', {}],
      ['/api/v1/trash/bulk', { task_ids: [1, 2], action: 'purge' }],
      ['/api/v1/trash/empty', {}],
    ]);
    expect(asked[0].headers?.[IDEMPOTENCY_HEADER]).toBe(KEY);
    expect(asked[0].headers?.[TENANT_HEADER]).toBeUndefined();
  });

  it('throws the server sentence on a refusal', async () => {
    const { transport } = replaying([response(403, { success: false, error: 'You may not.' })]);

    await expect(binAct(transport, { restore: 7 }, KEY)).rejects.toThrow('You may not.');
  });
});

describe('plan with AI', () => {
  it('sends the material as JSON and hands back the proposals', async () => {
    const { transport, asked } = replaying([response(200, { success: true, space_id: 4, tasks: [{ title: 'Book the hall' }] })]);

    const answer = await extractPlan(transport, 4, 'Minutes', KEY);

    expect(answer.ok).toBe(true);
    expect(answer.body.tasks?.[0].title).toBe('Book the hall');
    expect(asked[0]).toMatchObject({ method: 'POST', path: '/api/v1/plan/extract', body: { space_id: 4, text: 'Minutes' } });
    expect(asked[0].headers?.[IDEMPOTENCY_HEADER]).toBe(KEY);
  });

  it('answers a refusal with its sentence rather than throwing', async () => {
    const { transport } = replaying([response(403, { success: false, error: 'disabled', message: 'AI is off.' })]);

    expect(await extractPlan(transport, 4, 'Minutes', KEY)).toEqual({ ok: false, body: { success: false, error: 'disabled', message: 'AI is off.' } });
  });

  it('sends a document as multipart through the uploader, with the fields beside it', async () => {
    const { transport, asked } = replaying([]);
    const sent: UploadRequest[] = [];
    const upload = async (request: UploadRequest) => {
      sent.push(request);

      return { status: 200, body: { success: true, space_id: 4, tasks: [] } };
    };
    const file = { uri: 'file:///brief.pdf', name: 'brief.pdf', type: 'application/pdf' };

    await extractPlan(transport, 4, 'See attached', KEY, { upload, baseUrl: 'https://piju.test', token: 'tok', file });

    expect(asked).toEqual([]);
    expect(sent[0]).toMatchObject({
      url: 'https://piju.test/api/v1/plan/extract', file, fieldName: 'files[]', fields: { space_id: '4', text: 'See attached' },
      headers: { Authorization: 'Bearer tok', [IDEMPOTENCY_HEADER]: KEY },
    });
  });

  it('refuses a document over the plan limit before uploading it', async () => {
    const { transport } = replaying([]);
    const sent: UploadRequest[] = [];
    const upload = async (request: UploadRequest) => { sent.push(request); return { status: 200, body: {} }; };
    const file = { uri: 'file:///big.pdf', name: 'big.pdf', type: 'application/pdf', size: PLAN_FILE_MAX_BYTES + 1 };

    expect(await extractPlan(transport, 4, 'x', KEY, { upload, baseUrl: 'https://piju.test', token: 'tok', file }))
      .toEqual({ ok: false, body: { success: false, error: 'file_too_big' } });
    expect(sent).toEqual([]);
  });

  it('throws only when there was no answer at all', async () => {
    const transport = async () => { throw new Error('offline'); };

    await expect(extractPlan(transport, 4, 'x', KEY)).rejects.toBeInstanceOf(OnlineError);
  });
});

describe('the bin and notes', () => {
  it('names kinds only when asked, and posts the note verbs', async () => {
    const { transport, asked } = replaying([
      response(200, { success: true, items: [], term: null, retentionDays: 90, maxSearch: 100 }),
      ...Array.from({ length: 4 }, () => response(200, { success: true })),
    ]);

    await bin(transport, null, undefined, ['task', 'note']);
    await binAct(transport, { restoreNote: 5 }, KEY);
    await binAct(transport, { purgeNote: 6 }, KEY);
    await binAct(transport, { bulk: 'restore', ids: [1], noteIds: [5], kinds: ['task', 'note'] }, KEY);
    await binAct(transport, { empty: true, kinds: ['task', 'note'] }, KEY);

    expect(asked[0].path).toBe('/api/v1/trash?kinds=task,note');
    expect(asked.slice(1).map((one) => [one.path, one.body])).toEqual([
      ['/api/v1/notes/5/restore', {}],
      ['/api/v1/notes/6/purge', {}],
      ['/api/v1/trash/bulk', { task_ids: [1], note_ids: [5], kinds: ['task', 'note'], action: 'restore' }],
      ['/api/v1/trash/empty', { kinds: ['task', 'note'] }],
    ]);
  });
});
