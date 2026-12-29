/**
 * The sheet that names Anthropic before the first AI send (App Store
 * 5.1.2(i)) — the product's own yes/no dialog (`chrome/confirmStore.ts`), so the
 * web and the desktop (which mounts the same host) draw the same one.
 * `write.ts` raises it on the server's `ai_consent_required`; the desktop
 * registers it with `@piju/core/wire/aiConsent` in `main.tsx`.
 */

import { askConfirm } from './chrome/confirmStore';
import { t } from './t';

/** Resolves true on Allow, false on Not now / ✕ / Escape. */
export function askAiConsent(): Promise<boolean> {
  return askConfirm({
    title: t('ai_consent_title'),
    body: t('ai_consent_body'),
    confirm: t('ai_consent_allow'),
    cancel: t('ai_consent_decline'),
  });
}
