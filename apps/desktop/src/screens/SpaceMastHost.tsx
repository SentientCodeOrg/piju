/**
 * A board's masthead with its identity and access — A5 of
 * `dev-docs/2026-09-24-desktop-settings-and-language.md`. The web's own
 * container (`web/app/board/MastHostCore.tsx`, Inertia-free: the popovers,
 * their placement, the omit-never-null identity payload, the roster's writes)
 * over the bearer: `mast` and the identity catalogue from `GET /api/v1/spaces/
 * {id}/mast`, `access` from `/access` on the roster's first open, every write
 * through `spaceWire.ts`, and its "re-ask" a re-read.
 *
 * ⚠️ WHAT STAYS THIS DEVICE'S OWN: the pin (the queued `space.pin`, drawn at
 * once from the local board), quick add (the desktop's own box), the count.
 * Offline, or until the read lands, the local masthead is drawn — the synced
 * name and face, nothing editable.
 *
 * ⚠️ A WRITE WAKES SYNC. The name, face and colour ride the feed too — the
 * rail and the Spaces list draw them from the local store.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MastActions, MastChips, MastHeading, type IdentityCatalogue, type MastViewProps } from '@piju/ui/components/app/index';
import type { Transport } from '@piju/core/wire/types';
import type { Pickable } from '@piju/core/wire/attachments';
import { MastHostCore, type AccessWire, type MastHostParts, type MastWire } from '../../../../resources/js/web/app/board/MastHostCore';
import type { WriteResult } from '../../../../resources/js/web/write';
import { DESKTOP_BASE_URL, webUrl } from '../session/session';
import { filePickable } from '../platform/attachments';
import { openWeb } from './SettingsWorkspace';
import { spaceMirrorPath, spaceSender, writeResult } from './spaceWire';

export interface SpaceMastHostProps {
  transport: Transport;
  online: boolean;
  spaceId: number;
  /**
   * Item 5d — `DesktopWork.tsx`'s own `revision + localRevision`, the same
   * sync-tick prop `Activity`/`Habits`/`SettingsFocus` already subscribe to.
   * A bump re-reads `/mast`: another device (or this one's own queued write)
   * may have changed the name, the face or who can see the board. Absent:
   * no re-read beyond the mount and `onSaved`'s own explicit one.
   */
  revision?: number;
  /** The masthead the local board draws — the fallback, and the source of the pin, quick add and count. */
  local: MastViewProps;
  /** Where the three parts land (`AppBarPage`'s heading, chips and actions). */
  draw(parts: MastHostParts): ReactNode;
  /** The gear, and the roster's "Publish & manage" (`#tasks-publish-url`). */
  onOpenSettings(hash: string | undefined): void;
  /**
   * The masthead's own bin button (`MastActions`' bin glyph) — M1 of the bin
   * review: the web's own placement is `SpaceMast.php:128-160`'s "Trash",
   * this board's own `?view=trash`; absent (no board route to return to,
   * a preview) falls back to `openWeb`, the browser.
   */
  onOpenTrash?(): void;
  onOpenAi?(): void;
  /** A write that answered `ok`: wake sync. */
  onSaved?(): void;
  /** A URL under the web host, fetched with the token, as a `data:` URL. */
  image?(url: string): Promise<string | null>;
  /** The picture, multipart to `/api/v1/spaces/{id}/icon`; the raw answer. */
  uploadIcon?(spaceId: number, file: Pickable): Promise<{ status: number; body: unknown }>;
}

export function SpaceMastHost({ transport, online, spaceId, local, draw, onOpenSettings, onSaved, image, uploadIcon, revision, onOpenTrash, onOpenAi }: SpaceMastHostProps) {
  const [mast, setMast] = useState<{ id: number; mast: MastWire; catalogue: IdentityCatalogue } | null>(null);
  const [access, setAccess] = useState<AccessWire | undefined>();
  const [picture, setPicture] = useState<string | null>(null);

  // Item 5c — a request counter: whichever `readMast()` call is CURRENT when
  // its answer lands wins, so a slow read for a board the reader has already
  // left (or a superseded re-read of the same one) cannot overwrite a faster,
  // fresher answer that arrived first.
  const mastSeq = useRef(0);

  const readMast = useCallback(async () => {
    const seq = ++mastSeq.current;

    try {
      const answer = await transport({ method: 'GET', path: `/api/v1/spaces/${spaceId}/mast`, headers: { Accept: 'application/json' } });

      if (seq !== mastSeq.current) return;

      const body = answer.body as { mast?: MastWire; identityCatalogue?: IdentityCatalogue } | null;
      if (answer.status === 200 && body?.mast && body.identityCatalogue) setMast({ id: spaceId, mast: body.mast, catalogue: body.identityCatalogue });
    } catch { /* offline: the local masthead stays */ }
  }, [transport, spaceId]);

  const readAccess = useCallback(async () => {
    try {
      const answer = await transport({ method: 'GET', path: `/api/v1/spaces/${spaceId}/access`, headers: { Accept: 'application/json' } });
      if (answer.status === 200 && typeof answer.body === 'object' && answer.body !== null) setAccess(answer.body as AccessWire);
    } catch { /* the roster keeps its loading state */ }
  }, [transport, spaceId]);

  // A board switch drops the last board's roster; a reconnect reads again.
  useEffect(() => { setAccess(undefined); }, [spaceId]);
  useEffect(() => { if (online) void readMast(); }, [online, readMast, revision]);

  // The picture is the bearer route's, as a `data:` URL (the page's CSP; the web path is the session guard's).
  const face = mast?.id === spaceId ? mast.mast.face : null;
  useEffect(() => {
    let alive = true;
    setPicture(null);
    if (face?.kind === 'image' && image) {
      void image(`${DESKTOP_BASE_URL}/api/v1/spaces/${spaceId}/icon${face.url?.includes('?') ? face.url.slice(face.url.indexOf('?')) : ''}`)
        .then(found => { if (alive) setPicture(found); }).catch(() => undefined);
    }
    return () => { alive = false; };
  }, [face?.kind, face?.url, spaceId, image]);

  const send = useMemo(() => spaceSender(transport, spaceId), [transport, spaceId]);

  const upload = async (url: string, form: FormData): Promise<WriteResult> => {
    const file = form.get('icon');
    let mirror: string | null = null;
    try { mirror = spaceMirrorPath(spaceId, url); } catch { /* refused below */ }
    if (mirror !== `/api/v1/spaces/${spaceId}/icon` || !(file instanceof File) || !uploadIcon) return { kind: 'refused', error: null, body: {} };
    try {
      const answer = await uploadIcon(spaceId, await filePickable(file));
      return writeResult(answer.status, answer.body);
    } catch {
      return { kind: 'refused', error: null, body: {}, unreachable: true };
    }
  };

  if (!online || mast === null || mast.id !== spaceId) {
    return <>{draw({ heading: <MastHeading {...local} />, chips: <MastChips {...local} />, actions: <MastActions {...local} /> })}</>;
  }

  const wire: MastWire = {
    ...mast.mast,
    // Until the picture lands, the glyph or emoji underneath — never a broken image.
    face: mast.mast.face.kind !== 'image' ? mast.mast.face
      : picture ? { ...mast.mast.face, url: picture } : { ...mast.mast.face, kind: mast.mast.face.emoji ? 'emoji' : 'class', url: null },
    pin: local.pin === null ? null : { ...local.pin, endpoint: '' },
    quickAdd: local.quickAdd,
  };

  return <MastHostCore
    mast={wire}
    identityCatalogue={mast.catalogue}
    access={access}
    countChip={local.countChip}
    totalChip={local.totalChip}
    icon={local.icon}
    onNavigate={openWeb}
    send={send}
    upload={upload}
    reask={only => {
      // After a write (`mast` is asked for): the board changed — wake sync.
      // Item 5d folded the explicit re-read this used to also fire into the
      // `revision` effect above: `onSaved` (`bumpAndSync`) bumps the very
      // revision that effect watches, so this write's own re-read and a
      // remote one arrive through the SAME path rather than two.
      if (only.includes('mast')) onSaved?.();
      if (only.includes('access')) void readAccess();
    }}
    onOpenSettings={href => { const at = href.indexOf('#'); onOpenSettings(at < 0 ? undefined : href.slice(at)); }}
    onOpenBin={href => (onOpenTrash ? onOpenTrash() : openWeb(href))}
    linkFor={spaceUrl => webUrl(spaceUrl, true) ?? ''}
    onPin={local.onPin}
    onQuickAdd={local.onQuickAdd}
    onAiAssist={onOpenAi}
  >{draw}</MastHostCore>;
}
