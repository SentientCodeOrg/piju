/**
 * System › Orphaned spaces: the container.
 *
 * ⚠️ THIS IS THE CONTAINER, NOT THE SCREEN. Everything a reader sees between
 * the app bar and the page edge — the lead sentence, the search box, the
 * pager, the table, the per-row trash confirmation — is
 * `../../../ui/system/SpacesView`, a Tier A component that takes props and
 * callbacks and knows nothing below. This file is what is left once that
 * moved out: Inertia, the search URL and the POST body — see
 * `../Trash.tsx` for the worked example this follows and
 * dev-docs/2026-09-05-pijuapp-react-frontend.md §18 for the rule.
 *
 * ⚠️ EVERY SENTENCE ARRIVES ALREADY TRANSLATED AND FORMATTED. Unlike `Trash`,
 * this screen and every other `/system` one read no browser translator at
 * all — `App\Http\Controllers\SystemSpacesController::show()` builds every
 * label, date and count server-side and hands them over as `labels` and
 * per-row strings. There is nothing here to look up and nothing to format.
 *
 * ⚠️ SEARCH AND THE PAGER ARE INERTIA VISITS, NOT FULL PAGE LOADS. `Trash`'s
 * own search stayed a `window.location.href` assignment because it was never
 * an Inertia visit to begin with; this screen has no such history, so
 * `router.get()` is the whole of it.
 *
 * ⚠️ THE VERB POSTS TO THE SAME ENDPOINT THE BLADE `<form>` DID, WITH THE
 * SAME BODY — `name` (what the reader typed into the confirm field) and `q`
 * (the search the list is reading), exactly as the hidden input carried it.
 * The controller redirects back to `/system/spaces` with the search
 * preserved; Inertia follows, and the flash arrives as a fresh `flash` prop
 * for `useFlash` to print.
 */

import { router } from '@inertiajs/react';
import React from 'react';

import { SpacesView, type SpacesBoardRow, type SpacesLabels } from '@piju/ui/components/system/SpacesView';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import { useFlash } from '../../system/useFlash';
import type { SystemScreenProps } from '../../system/types';

/** The shape `App\Services\System\Pager::props()` sends over the wire. */
interface PagerProp {
  showing: string;
  hasPrevious: boolean;
  hasNext: boolean;
  previousUrl: string | null;
  nextUrl: string | null;
}

export interface SpacesProps extends SystemScreenProps {
  boards: SpacesBoardRow[];
  matched: number;
  matchedChip: string;
  search: string;
  lead: string;
  retentionNote: string;
  pager: PagerProp;
  labels: SpacesLabels;
}

export default function Spaces({
  boards,
  matchedChip,
  search,
  lead,
  retentionNote,
  pager,
  labels,
  url,
  title,
  flash,
}: SpacesProps): React.ReactElement {
  // ⚠️ THE RAIL AND THE `/system` TAB STRIP BOTH FOLLOW THE SCREEN, which they
  // do not do by themselves — see `useChrome`.
  useChrome(url, title, ['system', 'system-spaces']);
  useFlash(flash);

  // ⚠️ A FRESH QUERY, NOT AN APPENDED ONE. The Blade `<form method="GET">`
  // always started from `/system/spaces`, so a new search replaces whatever
  // page or term was there — never carries a stale `page` forward.
  const onSearch = (term: string): void => {
    const query = new URLSearchParams();

    if (term !== '') query.set('q', term);

    const search = query.toString();

    router.get(search === '' ? '/system/spaces' : `/system/spaces?${search}`);
  };

  const onTrash = (id: number, typedName: string): void => {
    router.post(`/system/spaces/${id}/trash`, { name: typedName, q: search }, { preserveScroll: true });
  };

  const onPrevious = (): void => {
    if (pager.previousUrl !== null) router.get(pager.previousUrl);
  };

  const onNext = (): void => {
    if (pager.nextUrl !== null) router.get(pager.nextUrl);
  };

  return (
    <>
      <AppBarPage title={title} chips={<span>{matchedChip}</span>} />

      <div className="tasks-shell tasks-shell--page">
        <SpacesView
          boards={boards}
          matchedChip={matchedChip}
          search={search}
          lead={lead}
          retentionNote={retentionNote}
          pager={{ showing: pager.showing, hasPrevious: pager.hasPrevious, hasNext: pager.hasNext }}
          labels={labels}
          onSearch={onSearch}
          onTrash={onTrash}
          onPrevious={onPrevious}
          onNext={onNext}
        />
      </div>
    </>
  );
}
