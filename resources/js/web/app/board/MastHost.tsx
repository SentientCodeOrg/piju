/**
 * The masthead on the web: `MastHostCore.tsx` (the popovers, the placement and
 * every write — its own docblock is the long one) over Inertia. What only the
 * web has lives here, so the desktop can mount the core without it:
 *
 * - the re-ask is a partial Inertia visit (`preserveState`/`preserveScroll`/
 *   `preserveUrl`, never `router.reload`);
 * - the gear (and the roster's "Publish & manage") opens `SpaceSettingsModal`
 *   OVER the board, so the reader keeps the board's scroll;
 * - the bin is an Inertia visit (`TrashController::forSpace()` answers
 *   Inertia), never a document load;
 * - writes are the web's own `post`/`upload`.
 */

import { router } from '@inertiajs/react';
import React, { useState } from 'react';

import { post, upload } from '../../write';
import { SpaceSettingsModal } from '../mine/SpaceSettingsModal';
import { MastHostCore, type MastHostProps } from './MastHostCore';

export type { AccessWire, MastHostParts, MastHostProps, MastWire, MastWirePin, MastWireWrites } from './MastHostCore';

function reask(only: string[]): void {
  router.visit(window.location.href, {
    only,
    preserveUrl: true,
    preserveState: true,
    preserveScroll: true,
  });
}

export function MastHost(props: MastHostProps): React.ReactElement {
  const [settingsHref, setSettingsHref] = useState<string | null>(null);

  return (
    <>
      {settingsHref !== null && (
        <SpaceSettingsModal href={settingsHref} label={props.mast.labels.settings} onClose={() => setSettingsHref(null)} />
      )}
      <MastHostCore
        {...props}
        send={post}
        upload={upload}
        reask={reask}
        onOpenSettings={setSettingsHref}
        onOpenBin={(href) => router.visit(href)}
        linkFor={(spaceUrl) => `${window.location.origin}${spaceUrl}`}
      />
    </>
  );
}
