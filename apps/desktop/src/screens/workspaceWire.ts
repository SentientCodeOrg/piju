/**
 * A4 of `dev-docs/2026-09-24-desktop-settings-and-language.md`: how the
 * desktop's workspace settings reach `/api/v1/workspace/{tenant}/…`.
 *
 * ⚠️ AN EXPLICIT MAP, NEVER A PREFIX. The web's writes mostly name no
 * workspace (`/workspace/reminders?workspace=7`) and the mirrors always do,
 * in a different place (`/workspace/7/reminders`); `/api/v1` + the web path
 * would hit a route that does not exist, or — for the few web paths that do
 * carry an id — the wrong workspace. A web path this table does not know is
 * a thrown error, never a guessed URL; one naming another workspace than the
 * one being edited is refused the same way.
 */

import type { Transport } from '@piju/core/wire/types';
import type { Json, SavedResult } from '../../../../resources/js/web/write';
import { t } from '../../../../resources/js/lang/store.js';
import { bearerSender } from './Settings';

export type WorkspaceTab = 'general' | 'people' | 'teams' | 'reminders' | 'ai' | 'templates';

/** Web path (query stripped) → mirror path under `/api/v1`; `named` marks a web path that carries its own workspace id in group 1. */
const WRITES: { web: RegExp; mirror: (tenant: number, m: RegExpMatchArray) => string; named?: true }[] = [
  { web: /^\/workspace$/, mirror: tenant => `/workspace/${tenant}/general` },
  { web: /^\/workspace\/language$/, mirror: tenant => `/workspace/${tenant}/language` },
  { web: /^\/workspace\/image$/, mirror: tenant => `/workspace/${tenant}/image` },
  { web: /^\/workspace\/image\/remove$/, mirror: tenant => `/workspace/${tenant}/image/remove` },
  { web: /^\/workspace\/(\d+)\/people\/(add|role|suspend|remove)$/, mirror: (tenant, m) => `/workspace/${tenant}/people/${m[2]}`, named: true },
  { web: /^\/workspace\/(\d+)\/invitations\/(\d+)\/revoke$/, mirror: (tenant, m) => `/workspace/${tenant}/invitations/${m[2]}/revoke`, named: true },
  { web: /^\/workspace\/reminders$/, mirror: tenant => `/workspace/${tenant}/reminders` },
  { web: /^\/workspace\/ai$/, mirror: tenant => `/workspace/${tenant}/ai` },
  { web: /^\/workspace\/templates\/(\d+)\/(update|delete)$/, mirror: (tenant, m) => `/workspace/${tenant}/templates/${m[1]}/${m[2]}` },
];

/** The mirror a web write path lands on, for the workspace being edited — `/api/v1/workspace/{tenant}/…`. */
export function mirrorPath(tenant: number, webPath: string): string {
  const path = new URL(webPath, 'https://piju.invalid').pathname;
  for (const row of WRITES) {
    const m = path.match(row.web);
    if (!m) continue;
    if (row.named && Number(m[1]) !== tenant) throw new Error(`${path} names another workspace than ${tenant}`);
    return `/api/v1${row.mirror(tenant, m)}`;
  }
  throw new Error(`no workspace mirror for ${path}`);
}

/** Every refusal's `{field: string[]}` map. */
function fieldErrors(errors: unknown): Record<string, string[]> {
  if (errors === null || typeof errors !== 'object') return {};
  const out: Record<string, string[]> = {};
  for (const [field, messages] of Object.entries(errors as Record<string, unknown>)) {
    if (Array.isArray(messages)) out[field] = messages.filter((one): one is string => typeof one === 'string');
  }
  return out;
}

/**
 * `write.ts`'s `saved()` reading, off an answer already in hand. Two envelopes
 * say yes: `settingsSaved()`'s `{ok: true}` and the templates' `{success: true}`
 * (the web reads those through `post()`); every other body is a refusal, told
 * by `error`, then the first field error, then `message` — `refusalMessage()`'s ladder.
 */
export function readSaved(status: number, payload: unknown): SavedResult {
  if (payload === null || typeof payload !== 'object') {
    return { kind: 'refused', error: status === 403 ? t('desktop_settings_read_only') : null, errors: {}, body: {} };
  }
  const body = payload as Json;
  const message = typeof body.message === 'string' && body.message !== '' ? body.message : null;
  if (status >= 200 && status < 300 && (body.ok === true || body.success === true)) return { kind: 'ok', message, body };
  const errors = fieldErrors(body.errors);
  const said = typeof body.error === 'string' && body.error !== '' ? body.error : null;
  // A 403 with no sentence of its own is `ability:WRITE` refusing a read-only pairing (`bearerSender`'s own line).
  if (status === 403 && said === null) return { kind: 'refused', error: t('desktop_settings_read_only'), errors, body };
  const error = said ?? Object.values(errors)[0]?.[0] ?? message;
  return { kind: 'refused', error, errors, body };
}

export type WorkspaceSaver = (webPath: string, body: Json) => Promise<SavedResult>;

/** `saved()` over the bearer: the web container's own path and body, sent to its mirror by `bearerSender`. */
export function workspaceSaver(transport: Transport, tenant: number): WorkspaceSaver {
  const send = bearerSender(transport);
  return async (webPath, body) => {
    try {
      const answer = await send(mirrorPath(tenant, webPath), body);
      return readSaved(answer.status, await answer.json().catch(() => null));
    } catch {
      return { kind: 'refused', error: null, errors: {}, body: {} };
    }
  };
}
