/**
 * The tile's thumbnail — the one `<img>` on the file cabinet.
 *
 * ⚠️ TIER B, NOT TIER A, AND THAT IS THE WHOLE REASON THIS FILE EXISTS.
 * `FilesView.tsx`'s own docblock records that `TierAStaysPortableTest` refuses
 * a literal `<img>` outright and that `@piju/ui`'s `Image` has no per-row
 * route a Tier A component can reach for without knowing in advance which
 * rows need one — so `thumb` is a render-prop slot on `FilesViewProps`,
 * called only for a row whose `file.thumb` is true, and this file is what
 * `Files.tsx` hands it. Being Tier B, this file is free to render a plain DOM
 * `<img>` directly rather than going through `@piju/ui`'s `Image` — the same
 * freedom `ViewSwitch.tsx` takes for its `<Link>`/`<a>` — because
 * `objectFit: 'cover'` on a real element is the exact port of the Blade
 * tile's own `<img class="tasks-file-thumb" src="…">` and `@piju/ui`'s
 * `Image` exposes no `resizeMode`/`objectFit` route to ask for that with.
 *
 * ⚠️ `thumbHref` IS THE SERVER'S OWN ANSWER (`/attachments/{id}/preview`), and
 * this file draws nothing when it is `null` — `FileRow.tsx` only calls this
 * slot for a row whose `thumb` is true, and `thumb` is never true without a
 * `thumbHref` (`FilesController::row()`'s own pairing), so the guard below is
 * defensive rather than a state this page reaches.
 */

import React from 'react';

import type { FilesRow } from '@piju/ui/components/app/index';

export interface ThumbProps {
  file: FilesRow;
}

export function Thumb({ file }: ThumbProps): React.ReactElement | null {
  if (file.thumbHref === null) {
    return null;
  }

  return (
    <img
      src={file.thumbHref}
      alt=""
      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
      data-testid={`files-file-thumb-${file.id}`}
    />
  );
}
