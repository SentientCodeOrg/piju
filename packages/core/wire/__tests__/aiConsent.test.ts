import { afterEach, describe, expect, it, vi } from 'vitest';

import { setAiConsentAsker, withdrawAiConsent } from '../aiConsent';
import { extractPlan, OnlineError, post } from '../online';
import type { WireResponse } from '../types';
import { replaying } from './fixtures';

const KEY = 'a'.repeat(32);
const refusal: WireResponse = { status: 403, headers: {}, body: { success: false, error: 'ai_consent_required', message: 'Allow first.' } };
const ok = (body: unknown): WireResponse => ({ status: 200, headers: {}, body });

afterEach(() => setAiConsentAsker(null));

describe('the AI consent retry', () => {
  it('asks once, stores the yes, and sends the same request again', async () => {
    const ask = vi.fn(async () => true);
    setAiConsentAsker(ask);
    const { transport, asked } = replaying([refusal, ok({ success: true }), ok({ success: true, text: 'Summary' })]);

    const answer = await post(transport, 3, 'notes/9/ai/summary', {}, KEY);

    expect(answer.text).toBe('Summary');
    expect(ask).toHaveBeenCalledTimes(1);
    expect(asked.map((request) => request.path)).toEqual(['/api/v1/notes/9/ai/summary', '/api/v1/ai-consent', '/api/v1/notes/9/ai/summary']);
  });

  it('sends nothing more on Not now, and the refusal stands', async () => {
    setAiConsentAsker(async () => false);
    const { transport, asked } = replaying([refusal]);

    await expect(post(transport, 3, 'notes/9/ai/summary', {}, KEY)).rejects.toBeInstanceOf(OnlineError);
    expect(asked).toHaveLength(1);
  });

  it('keeps the refusal when no client has registered a sheet', async () => {
    const { transport, asked } = replaying([refusal]);

    expect(await extractPlan(transport, 4, 'Minutes', KEY)).toEqual({ ok: false, body: refusal.body });
    expect(asked).toHaveLength(1);
  });

  it('serves Plan with AI after Allow', async () => {
    setAiConsentAsker(async () => true);
    const { transport, asked } = replaying([refusal, ok({ success: true }), ok({ success: true, space_id: 4, tasks: [{ title: 'Book the hall' }] })]);

    const answer = await extractPlan(transport, 4, 'Minutes', KEY);

    expect(answer.ok).toBe(true);
    expect(answer.body.tasks).toEqual([{ title: 'Book the hall' }]);
    expect(asked[1].path).toBe('/api/v1/ai-consent');
  });

  it('does not ask for any other refusal', async () => {
    const ask = vi.fn(async () => true);
    setAiConsentAsker(ask);
    const { transport } = replaying([{ status: 403, headers: {}, body: { success: false, error: 'disabled' } }]);

    await expect(post(transport, 3, 'notes/9/ai/summary', {}, KEY)).rejects.toBeInstanceOf(OnlineError);
    expect(ask).not.toHaveBeenCalled();
  });
});

describe('withdrawing the consent', () => {
  it('sends DELETE /api/v1/ai-consent and reports whether it landed', async () => {
    const { transport, asked } = replaying([ok({ success: true }), { status: 500, headers: {}, body: {} }]);

    expect(await withdrawAiConsent(transport)).toBe(true);
    expect(await withdrawAiConsent(transport)).toBe(false);
    expect(asked.map((request) => [request.method, request.path])).toEqual([['DELETE', '/api/v1/ai-consent'], ['DELETE', '/api/v1/ai-consent']]);
  });
});
