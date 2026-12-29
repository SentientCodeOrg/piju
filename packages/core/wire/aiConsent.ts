/**
 * "Allow" before the first AI send (App Store 5.1.2(i)) — the part the phone
 * and the desktop share. The server refuses every AI send with
 * `{error: 'ai_consent_required'}` until the person has allowed it once
 * (`App\Services\Ai\AiConsent`); the answer here is to show the client's own
 * sheet, store the yes, and send the same request again.
 *
 * ⚠️ THE SHEET IS THE CLIENT'S, registered once with {@link setAiConsentAsker}
 * (the desktop's yes/no dialog, the phone's native Alert); this file knows no
 * UI. "Not now" resolves false: nothing is stored and the refusal stands.
 */

import { mintIdempotencyKey } from './batch';
import { IDEMPOTENCY_HEADER, type Transport } from './types';

export const AI_CONSENT_REQUIRED = 'ai_consent_required';

let ask: (() => Promise<boolean>) | null = null;

/** Register how this client asks. Resolves true on Allow, false on Not now. */
export function setAiConsentAsker(asker: (() => Promise<boolean>) | null): void {
  ask = asker;
}

/** `POST /api/v1/ai-consent` — store the person's yes. */
export async function grantAiConsent(transport: Transport): Promise<boolean> {
  const response = await transport({
    method: 'POST',
    path: '/api/v1/ai-consent',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', [IDEMPOTENCY_HEADER]: mintIdempotencyKey() },
    body: {},
  });

  return response.status >= 200 && response.status < 300;
}

/** `DELETE /api/v1/ai-consent` — take the yes back (GDPR Art. 7(3)); the next send asks again. */
export async function withdrawAiConsent(transport: Transport): Promise<boolean> {
  const response = await transport({
    method: 'DELETE',
    path: '/api/v1/ai-consent',
    headers: { Accept: 'application/json', [IDEMPOTENCY_HEADER]: mintIdempotencyKey() },
  });

  return response.status >= 200 && response.status < 300;
}

/**
 * Send; when the server refuses for want of consent, ask, store the yes and
 * send again. The first answer stands when nobody can ask or the person says no.
 */
export async function withAiConsent<R extends { body: unknown }>(transport: Transport, send: () => Promise<R>): Promise<R> {
  const first = await send();
  const refused = typeof first.body === 'object' && first.body !== null && (first.body as { error?: unknown }).error === AI_CONSENT_REQUIRED;

  return refused && ask !== null && await ask() && await grantAiConsent(transport) ? send() : first;
}
