/**
 * New space — the web's own `SpaceCreate` body, hosted as a modal screen.
 *
 * ⚠️ `web/app/spaces/SpaceCreateHost.tsx` IS THE REFERENCE: the same options
 * read (`GET spaces/create-options`, re-read with `?tenant_id=` when the
 * workspace picker moves — never `?workspace=`, which the server persists as a
 * lens), the same `POST spaces` with the draft as its body. Left out, as the
 * plan says: the free colour picker and the picture (no `colourPicker`,
 * `picture`, `picturePicker`, `onNavigate` slots).
 *
 * ⚠️ ONLINE-ONLY: with no transport it draws the needs-connection line and
 * asks nothing.
 */

import React, { useEffect, useRef, useState } from 'react';
import { ScrollView } from 'react-native';

import { SpaceCreate, type SpaceDraft, type SpacesCreateOptions } from '@piju/ui/components/app/SpaceCreate';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { OnlineError, post, read } from '@piju/core/wire/online';
import { mintIdempotencyKey } from '@piju/core/wire/batch';

import { SharedTokens } from '../SharedTokens';
import { Muted } from '../parts';
import { Glyph, ICON, type IconName } from '../icons';
import { deviceRandomBytes } from '../platform';
import { hasSpaceIcon, SpaceIcon } from '../SpaceIcon';
import { colour, space, themed } from '../theme';
import { useApp } from '../state';
import { useWorkspaceLens } from '../workspaceLens';

/** The dialog's own Font Awesome names the catalogue lacks, drawn in this app's set; the catalogue's icons are drawn from their outlines. */
const GLYPHS: Record<string, IconName> = {
  'fas fa-eye': 'reveal', 'fas fa-users': 'people', 'fas fa-plus': 'add', 'fas fa-xmark': 'close', 'fas fa-user': 'person',
};

export const icon = (name: string): React.ReactNode => {
  // The catalogue's own solid icon wins; the map only fills names it lacks.
  const drawn = hasSpaceIcon(name) ? undefined : GLYPHS[name];

  return drawn ? <Glyph name={drawn} size={ICON.inline} color={colour.inkSoft} /> : <SpaceIcon glyph={name} size={ICON.inline} color={colour.inkSoft} />;
};

/**
 * ⚠️ A REFUSAL'S OWN SENTENCE, the web's ladder (`write.ts`): `error`, else the first
 * of `errors`, else `message`. `OnlineError.message` alone reads only `error` and
 * answers "The server answered 422." to a validation refusal.
 */
export function refusal(failure: unknown, offline: string): string {
  if (!(failure instanceof OnlineError)) return offline;
  const body = (typeof failure.body === 'object' && failure.body !== null ? failure.body : {}) as Record<string, unknown>;
  const first = Object.values((body.errors ?? {}) as Record<string, unknown>)[0];
  const one = [body.error, Array.isArray(first) ? first[0] : first, body.message].find((line) => typeof line === 'string' && line !== '');

  return typeof one === 'string' ? one : failure.message;
}

export function SpaceCreateScreen({ onClose, onCreated }: {
  onClose: () => void;
  onCreated: (board: { tenantId: number; spaceId: number }) => void;
}): React.ReactElement {
  const app = useApp();
  const words = mobileLabels(app.locale);
  const transport = app.offline ? null : app.transport;
  // The lens only picks the workspace the dialog OPENS on; the reader can still change it.
  const lens = useWorkspaceLens();
  const [asked, setAsked] = useState<number | null>(lens);
  const [options, setOptions] = useState<SpacesCreateOptions | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // ⚠️ THE LAST ASK WINS: an answer for a workspace the reader has since left is dropped.
  const ticket = useRef(0);
  const sending = useRef(false);

  useEffect(() => {
    if (transport === null) return;
    const mine = ++ticket.current;

    void read<SpacesCreateOptions>(transport, `spaces/create-options${asked === null ? '' : `?tenant_id=${asked}`}`)
      .then((answer) => { if (mine === ticket.current) setOptions({ ...answer, templates: answer.templates ?? [] }); })
      .catch((failure: unknown) => { if (mine === ticket.current) setError(refusal(failure, words.needsConnection)); });
  }, [transport, asked, words.needsConnection]);

  const create = (draft: SpaceDraft): void => {
    if (transport === null || options === null || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);

    void post(transport, null, 'spaces', draft as unknown as Record<string, unknown>, mintIdempotencyKey(deviceRandomBytes))
      .then(async (result) => {
        await app.syncAfter();
        if (typeof result.space_id === 'number') onCreated({ tenantId: draft.tenant_id ?? options.workspaceId, spaceId: result.space_id });
        else onClose();
      })
      .catch((failure: unknown) => setError(refusal(failure, words.needsConnection)))
      .finally(() => { sending.current = false; setBusy(false); });
  };

  return (
    <SharedTokens>
      <ScrollView style={styles.screen} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {transport === null ? <Muted>{words.needsConnection}</Muted> : null}
        {transport !== null && options === null && error !== null ? <Muted>{error}</Muted> : null}
        {transport !== null && options !== null ? (
          <SpaceCreate
            options={options}
            busy={busy}
            error={error}
            onCreate={create}
            onCancel={onClose}
            onWorkspace={setAsked}
            icon={icon}
            testID="space-create"
          />
        ) : null}
      </ScrollView>
    </SharedTokens>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  body: { padding: space.lg },
}));
