/**
 * `write.ts`'s own six answers, and the four headers every one of them sends.
 *
 * ⚠️ `fetch` IS STUBBED WITH `vi.stubGlobal`, THE SAME SHAPE `Trash.test.tsx`
 * USES for the `post()` this file's own `post` was extracted from.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { answerConfirm, forgetPendingConfirm, readPendingConfirm } from '../chrome/confirmStore';
import { post, saved, upload } from '../write';

function answering(status: number, body: unknown): ReturnType<typeof vi.fn> {
  const fetching = vi.fn(async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  );

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

beforeEach(() => {
  document.head.innerHTML = '<meta name="csrf-token" content="test-token">';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('an accepted write', () => {
  it('answers ok, carrying the body', async () => {
    answering(200, { success: true, task_id: 1 });

    const result = await post('/items/1/complete', {});

    expect(result).toEqual({ kind: 'ok', body: { success: true, task_id: 1 } });
  });

  it('sends the CSRF token, the JSON content type, Accept and X-Requested-With', async () => {
    const fetching = answering(200, { success: true });

    await post('/items/1/complete', { due_date: '2026-09-07' });

    expect(fetching).toHaveBeenCalledTimes(1);

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/items/1/complete');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      'X-CSRF-TOKEN': 'test-token',
    });
    expect(JSON.parse(String(init.body))).toEqual({ due_date: '2026-09-07' });
  });
});

describe('a refusal', () => {
  it('is refused on a 200 carrying success: false — both checks, not response.ok alone', async () => {
    answering(200, { success: false, error: 'That box no longer matches.' });

    const result = await post('/items/1/description/box', { index: 0, checked: true });

    expect(result).toEqual({
      kind: 'refused',
      error: 'That box no longer matches.',
      body: { success: false, error: 'That box no longer matches.' },
      status: 200,
    });
  });

  it('is refused on a 500, with no error sentence when the body has none', async () => {
    answering(500, {});

    const result = await post('/items/1/complete', {});

    // The status rides along: a description fork tells a 5xx from a final 403/404/409 by it (collab P8 review B2).
    expect(result).toEqual({ kind: 'refused', error: null, body: {}, status: 500 });
  });

  it('falls back to a null error when the body carries an empty string', async () => {
    answering(422, { success: false, error: '' });

    const result = await post('/items/1/complete', {});

    expect(result).toEqual({ kind: 'refused', error: null, body: { success: false, error: '' }, status: 422 });
  });

  it('reads a plain Laravel ValidationException with no `error` key — POST /spaces/{id}/icon over the KB cap', async () => {
    const body = { message: 'The icon field must not be greater than 1024 kilobytes.', errors: { icon: ['The icon field must not be greater than 1024 kilobytes.'] } };

    answering(422, body);

    const result = await post('/spaces/1/icon', {});

    expect(result).toEqual({
      kind: 'refused',
      error: 'The icon field must not be greater than 1024 kilobytes.',
      body,
      status: 422,
    });
  });

  it('prefers `error`, then the first message in `errors`, then `message`', async () => {
    answering(422, { errors: { name: ['Required.'] }, message: 'Fallback.' });

    const result = await post('/spaces/1/update', {});

    expect(result.kind).toBe('refused');
    expect((result as { error: string | null }).error).toBe('Required.');
  });
});

describe('the outbox', () => {
  it('answers queued before either check, even though the fabricated envelope also carries success: true', async () => {
    answering(202, { success: true, queued: true });

    const result = await post('/items/1/complete', {});

    expect(result).toEqual({ kind: 'queued' });
  });
});

describe('a body that is not JSON at all', () => {
  it('is read as an empty object rather than throwing — a lapsed session answers with a sign-in page', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html>not json</html>', { status: 200 }))
    );

    const result = await post('/items/1/complete', {});

    expect(result).toEqual({ kind: 'refused', error: null, body: {}, status: 200 });
  });
});

describe('a fetch that throws', () => {
  it('never rejects — it resolves to a refusal with no message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      })
    );

    await expect(post('/items/1/complete', {})).resolves.toEqual({
      kind: 'refused',
      error: null,
      body: {},
      unreachable: true,
    });
  });
});

describe('no CSRF meta on the page', () => {
  it('still sends the header, empty', async () => {
    document.head.innerHTML = '';

    const fetching = answering(200, { success: true });

    await post('/items/1/complete', {});

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect((init.headers as Record<string, string>)['X-CSRF-TOKEN']).toBe('');
  });
});

describe('upload()', () => {
  it('sends the FormData body with no Content-Type header — the browser writes the multipart boundary itself', async () => {
    const fetching = answering(200, { success: true, icon: '', icon_emoji: null, icon_url: '/attachments/9/preview' });

    const form = new FormData();
    form.append('icon', new File(['x'], 'board.png', { type: 'image/png' }));

    const result = await upload('/spaces/1/icon', form);

    expect(fetching).toHaveBeenCalledTimes(1);

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/spaces/1/icon');
    expect(init.method).toBe('POST');
    expect(init.body).toBe(form);

    const headers = init.headers as Record<string, string>;

    expect(headers['Content-Type']).toBeUndefined();
    expect(headers.Accept).toBe('application/json');
    expect(headers['X-Requested-With']).toBe('XMLHttpRequest');
    expect(headers['X-CSRF-TOKEN']).toBe('test-token');
    expect(result).toEqual({ kind: 'ok', body: { success: true, icon: '', icon_emoji: null, icon_url: '/attachments/9/preview' } });
  });

  it('reads the same three refusal shapes as post()', async () => {
    answering(422, { message: 'The icon field must not be greater than 1024 kilobytes.', errors: { icon: ['The icon field must not be greater than 1024 kilobytes.'] } });

    const result = await upload('/spaces/1/icon', new FormData());

    expect(result).toEqual({
      kind: 'refused',
      error: 'The icon field must not be greater than 1024 kilobytes.',
      body: { message: 'The icon field must not be greater than 1024 kilobytes.', errors: { icon: ['The icon field must not be greater than 1024 kilobytes.'] } },
      status: 422,
    });
  });
});

/**
 * `saved()` — the `AnswersSettingsPanel::settingsSaved()` transport, added
 * beside `post()`/`upload()` for work surfaces page 14. §2.2 of the page's
 * plan names four envelopes; each `describe` block below is one of them.
 */
describe('saved()', () => {
  describe('envelope A — settingsSaved()', () => {
    it('answers ok with the flash message, on payload.ok === true', async () => {
      answering(200, { ok: true, message: 'Workspace saved.', status: 'success' });

      const result = await saved('/workspace', { tenant_id: 7, name: 'Marketing' });

      expect(result).toEqual({
        kind: 'ok',
        message: 'Workspace saved.',
        body: { ok: true, message: 'Workspace saved.', status: 'success' },
      });
    });

    it('answers ok with a null message when the flash carried none', async () => {
      answering(200, { ok: true, message: null, status: 'success' });

      const result = await saved('/workspace', {});

      expect(result).toEqual({
        kind: 'ok',
        message: null,
        body: { ok: true, message: null, status: 'success' },
      });
    });

    it('answers refused on payload.ok === false — a domain failure the flash recorded, not a validation one', async () => {
      answering(200, { ok: false, message: 'That name is already taken.', status: 'danger' });

      const result = await saved('/workspace', { tenant_id: 7, name: 'Marketing' });

      expect(result).toEqual({
        kind: 'refused',
        error: 'That name is already taken.',
        errors: {},
        body: { ok: false, message: 'That name is already taken.', status: 'danger' },
      });
    });

    it('sends X-Tasks-Panel, the JSON content type, and the same CSRF/Accept/X-Requested-With headers as post()', async () => {
      const fetching = answering(200, { ok: true, message: null });

      await saved('/workspace/ai?workspace=7', { ai_enabled: true });

      expect(fetching).toHaveBeenCalledTimes(1);

      const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

      expect(url).toBe('/workspace/ai?workspace=7');
      expect(init.method).toBe('POST');
      expect(init.headers).toMatchObject({
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'X-CSRF-TOKEN': 'test-token',
        'X-Tasks-Panel': '1',
      });
      expect(JSON.parse(String(init.body))).toEqual({ ai_enabled: true });
    });

    it('accepts FormData and sends no Content-Type header — the workspace picture and the waiver proof', async () => {
      const fetching = answering(200, { ok: true, message: null });

      const form = new FormData();
      form.append('image', new File(['x'], 'logo.png', { type: 'image/png' }));

      const result = await saved('/workspace/image', form);

      const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

      expect(url).toBe('/workspace/image');
      expect(init.body).toBe(form);

      const headers = init.headers as Record<string, string>;

      expect(headers['Content-Type']).toBeUndefined();
      expect(headers.Accept).toBe('application/json');
      expect(headers['X-Requested-With']).toBe('XMLHttpRequest');
      expect(headers['X-CSRF-TOKEN']).toBe('test-token');
      expect(headers['X-Tasks-Panel']).toBe('1');
      expect(result.kind).toBe('ok');
    });
  });

  describe('envelope B — FormRequest::failedValidation()', () => {
    it('reads error first, and lifts errors out as a field map', async () => {
      answering(422, {
        success: false,
        error: 'The name field is required.',
        message: 'The given data was invalid.',
        errors: { name: ['The name field is required.'], plan: ['The plan field is invalid.'] },
      });

      const result = await saved('/workspace', { tenant_id: 7 });

      expect(result).toEqual({
        kind: 'refused',
        error: 'The name field is required.',
        errors: { name: ['The name field is required.'], plan: ['The plan field is invalid.'] },
        body: {
          success: false,
          error: 'The name field is required.',
          message: 'The given data was invalid.',
          errors: { name: ['The name field is required.'], plan: ['The plan field is invalid.'] },
        },
      });
    });
  });

  describe('envelope C — a plain Request::validate() failure', () => {
    it('has no `error` key, and falls back to the first message in `errors`', async () => {
      answering(422, {
        message: 'The confirm name field does not match.',
        errors: { confirm_name: ['The confirm name field does not match.'] },
      });

      const result = await saved('/workspace/1/delete', { confirm_name: 'wrong' });

      expect(result).toEqual({
        kind: 'refused',
        error: 'The confirm name field does not match.',
        errors: { confirm_name: ['The confirm name field does not match.'] },
        body: {
          message: 'The confirm name field does not match.',
          errors: { confirm_name: ['The confirm name field does not match.'] },
        },
      });
    });
  });

  describe('envelope D — ResolvesTaskAccess, reached by mistake', () => {
    it('still reads correctly: no ok key, error present', async () => {
      answering(422, { success: false, error: 'That team was already archived.' });

      const result = await saved('/teams/1/archive', {});

      expect(result).toEqual({
        kind: 'refused',
        error: 'That team was already archived.',
        errors: {},
        body: { success: false, error: 'That team was already archived.' },
      });
    });
  });

  describe('a lapsed session', () => {
    it('redirects to /login on 401 rather than reporting a failed save', async () => {
      answering(401, {});

      const originalLocation = window.location;
      const assign = vi.fn();

      Object.defineProperty(window, 'location', { value: { assign }, writable: true, configurable: true });

      const result = await saved('/workspace/ai?workspace=7', {});

      expect(assign).toHaveBeenCalledWith('/login');
      expect(result).toEqual({ kind: 'refused', error: null, errors: {}, body: {} });

      Object.defineProperty(window, 'location', { value: originalLocation, writable: true, configurable: true });
    });

    it('redirects to /login on 419 too', async () => {
      answering(419, {});

      const originalLocation = window.location;
      const assign = vi.fn();

      Object.defineProperty(window, 'location', { value: { assign }, writable: true, configurable: true });

      const result = await saved('/workspace/reminders?workspace=7', {});

      expect(assign).toHaveBeenCalledWith('/login');
      expect(result).toEqual({ kind: 'refused', error: null, errors: {}, body: {} });

      Object.defineProperty(window, 'location', { value: originalLocation, writable: true, configurable: true });
    });
  });

  describe('a 403', () => {
    it('reads the body\'s error/message when it parses', async () => {
      answering(403, { success: false, error: 'Only an admin may change this.' });

      const result = await saved('/workspace', { tenant_id: 7 });

      expect(result).toEqual({
        kind: 'refused',
        error: 'Only an admin may change this.',
        errors: {},
        body: { success: false, error: 'Only an admin may change this.' },
      });
    });

    it('falls back to statusText when the body is not JSON — a plain "Forbidden" from middleware', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('Forbidden', { status: 403, statusText: 'Forbidden' }))
      );

      const result = await saved('/workspace', {});

      expect(result).toEqual({ kind: 'refused', error: 'Forbidden', errors: {}, body: {} });
    });
  });

  describe('a body that is not JSON at all', () => {
    it('is read as refused with no message — a stray HTML redirect', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('<html>not json</html>', { status: 200 }))
      );

      const result = await saved('/workspace/ai', {});

      expect(result).toEqual({ kind: 'refused', error: null, errors: {}, body: {} });
    });
  });

  describe('a fetch that throws', () => {
    it('never rejects — it resolves to a refusal with no message and no field errors', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          throw new TypeError('Failed to fetch');
        })
      );

      await expect(saved('/workspace', {})).resolves.toEqual({
        kind: 'refused',
        error: null,
        errors: {},
        body: {},
      });
    });
  });
});

describe('the AI consent sheet', () => {
  const refusal = { success: false, error: 'ai_consent_required', message: 'Allow first.' };

  /** One fetch stub answering each call in turn, so the retry's second answer is its own. */
  function answers(...bodies: Array<[number, unknown]>): ReturnType<typeof vi.fn> {
    let next = 0;
    const fetching = vi.fn(async () => {
      const [status, body] = bodies[next++];

      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetching);

    return fetching;
  }

  const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

  afterEach(() => forgetPendingConfirm());

  it('names Anthropic, then stores the yes and sends the same request again on Allow', async () => {
    const fetching = answers([403, refusal], [200, { success: true }], [200, { success: true, text: 'Summary' }]);

    const pending = post('/notes/9/ai/summary', {});
    await flush();

    expect(readPendingConfirm()).toMatchObject({ title: 'ai_consent_title', body: 'ai_consent_body', confirm: 'ai_consent_allow', cancel: 'ai_consent_decline' });
    answerConfirm(true);

    expect(await pending).toEqual({ kind: 'ok', body: { success: true, text: 'Summary' } });
    expect(fetching.mock.calls.map(([url]) => url)).toEqual(['/notes/9/ai/summary', '/ai-consent', '/notes/9/ai/summary']);
  });

  it('sends nothing more on Not now, and answers the sentence rather than the machine code', async () => {
    const fetching = answers([403, refusal]);

    const pending = post('/notes/9/ai/summary', {});
    await flush();
    answerConfirm(false);

    expect(await pending).toMatchObject({ kind: 'refused', error: 'Allow first.', status: 403 });
    expect(fetching).toHaveBeenCalledTimes(1);
  });

  it('asks only once per call, even if the server still refuses after Allow', async () => {
    const fetching = answers([403, refusal], [200, { success: true }], [403, refusal]);

    const pending = post('/notes/9/ai/summary', {});
    await flush();
    answerConfirm(true);

    expect(await pending).toMatchObject({ kind: 'refused' });
    expect(readPendingConfirm()).toBeNull();
    expect(fetching).toHaveBeenCalledTimes(3);
  });
});
