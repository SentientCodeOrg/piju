/**
 * A5 of `dev-docs/2026-09-24-desktop-settings-and-language.md`: a board's
 * Settings and masthead writes over the bearer, to the mirrors
 * `@piju/core/wire/spaceMirror` maps them onto (67d7057b). Section paths are NOT
 * mirrored (`spaceMirrorPath` throws on them, on purpose): `SpaceSettingsHost`
 * routes them through `@piju/core/actions/sectionPaths` into the command queue.
 */

import type { Transport } from '@piju/core/wire/types';
import { spaceMirrorPath, type SpaceRows } from '@piju/core/wire/spaceMirror';
import type { Json, WriteResult } from '../../../../resources/js/web/write';
import { t } from '../../../../resources/js/lang/store.js';
import { bearerSender } from './Settings';

export { spaceMirrorPath, type SpaceRows };

/** `write.ts`'s `refusalMessage()` ladder: `error`, then the first field error, then `message`. */
function refusal(body: Json): string | null {
  if (typeof body.error === 'string' && body.error !== '') return body.error;
  if (body.errors !== null && typeof body.errors === 'object') {
    for (const messages of Object.values(body.errors as Record<string, unknown>)) {
      if (Array.isArray(messages) && typeof messages[0] === 'string' && messages[0] !== '') return messages[0];
    }
  }
  return typeof body.message === 'string' && body.message !== '' ? body.message : null;
}

/**
 * `write.ts`'s own reading of an answer, off one already in hand: `{success:
 * true}` on a 2xx is the only yes. A 403 with no sentence of its own is
 * `ability:WRITE` refusing a read-only pairing (`bearerSender`'s own line).
 */
export function writeResult(status: number, payload: unknown): WriteResult {
  const body = payload !== null && typeof payload === 'object' ? payload as Json : {};
  if (status >= 200 && status < 300 && body.success === true) return { kind: 'ok', body };
  const said = refusal(body);
  return { kind: 'refused', error: said ?? (status === 403 ? t('desktop_settings_read_only') : null), body };
}

/**
 * `post()` over the bearer: the container's own web path and body, sent to its
 * mirror. `rows` is read at send time — a label added a moment ago is on it.
 * An unknown path answers a refusal (and is never sent); no connection, the
 * web's own `unreachable`.
 */
export function spaceSender(transport: Transport, spaceId: number, rows: () => SpaceRows = () => ({ labels: [], fields: [] })) {
  const send = bearerSender(transport);
  return async (webPath: string, body: Json): Promise<WriteResult> => {
    let mirror: string;
    try {
      mirror = spaceMirrorPath(spaceId, webPath, rows());
    } catch {
      return { kind: 'refused', error: null, body: {} };
    }
    try {
      const answer = await send(mirror, body);
      return writeResult(answer.status, await answer.json().catch(() => null));
    } catch {
      return { kind: 'refused', error: null, body: {}, unreachable: true };
    }
  };
}
