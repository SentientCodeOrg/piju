/**
 * System › Orphaned workspaces — the container.
 *
 * ⚠️ THIS IS THE CONTAINER, NOT THE SCREEN. Everything a reader sees between
 * the app bar and the page edge is `../../../ui/system/WorkspacesView`, a
 * Tier A component that takes props and callbacks and knows nothing below.
 * This file is what is left once that moved out: Inertia (`useChrome`,
 * `router.get`/`router.post`/`router.visit`), the app bar and the flash — the
 * container/view rule dev-docs/2026-09-05-pijuapp-react-frontend.md §18
 * states as mandatory, built the way `Trash.tsx` proved it on the first
 * screen to cross.
 *
 * ⚠️ EVERY VERB IS `router.post` FOLLOWED BY A REDIRECT INERTIA FOLLOWS ON ITS
 * OWN, NOT `fetch`. Unlike Trash's write endpoints — plain JSON APIs the
 * offline outbox intercepts — `schedule`/`cancel` here are the ordinary
 * Inertia shape: the controller redirects back to a page that renders Inertia
 * too, the client follows, and the flash arrives as a fresh `flash` prop for
 * `useFlash` to print. There is no queued-write case to read here.
 *
 * ⚠️ THE HIDDEN `q` EACH VERB POSTS IS `props.search`, NOT A LIVE DRAFT. The
 * Blade form's hidden `q` input carried the search that was on the page when
 * it rendered, not whatever a reader might be mid-typing in the box — the
 * search field's own draft lives inside `SearchBar`, uncontrolled, and never
 * reaches this component. Posting `props.search` reproduces that exactly.
 *
 * ⚠️ THE WORKSPACE NAME LINK AND THE PAGER ARE TWO DIFFERENT KINDS OF
 * NAVIGATION, on purpose. Opening a workspace is `router.visit(href)` —
 * `/system/workspaces/{id}` is React, so the visit tears this component down
 * for that screen's own rather than reloading the whole document; the pager
 * and the search box are visits to THIS SAME REACT SCREEN, so both go through
 * `router.get`, exactly as `pager.previousUrl`/`nextUrl` and the Blade GET
 * form already built them. Both are Inertia visits; only the destination
 * differs.
 */

import { router } from '@inertiajs/react';
import React from 'react';

import { WorkspacesView, type WorkspaceListItem, type WorkspacesViewLabels } from '@piju/ui/components/system/WorkspacesView';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import { useFlash } from '../../system/useFlash';
import type { SystemScreenProps } from '../../system/types';

interface SystemPager {
  page: number;
  first: number;
  last: number;
  matched: number;
  needed: boolean;
  hasPrevious: boolean;
  hasNext: boolean;
  previousUrl: string | null;
  nextUrl: string | null;
  showing: string;
}

interface Props extends SystemScreenProps {
  workspaces: WorkspaceListItem[];
  matched: number;
  matchedChip: string;
  search: string;
  lead: string;
  scheduleNote: string;
  pager: SystemPager;
  labels: WorkspacesViewLabels;
}

export default function Workspaces(props: Props): React.ReactElement {
  // ⚠️ BOTH KEYS, EVERY TIME. `/system` lights the rail's `system` item and
  // this screen's own tab at once — see `useChrome`'s own docblock.
  useChrome(props.url, props.title, ['system', 'system-workspaces']);
  useFlash(props.flash);

  const onSearch = (term: string): void => {
    const query = term === '' ? '' : `?${new URLSearchParams({ q: term }).toString()}`;

    router.get(`/system/workspaces${query}`);
  };

  const onOpenWorkspace = (href: string): void => {
    router.visit(href);
  };

  const onSchedule = (id: number, typedName: string): void => {
    router.post(
      `/system/workspaces/${id}/schedule`,
      { name: typedName, q: props.search },
      { preserveScroll: true }
    );
  };

  const onCancel = (id: number): void => {
    router.post(`/system/workspaces/${id}/cancel`, { q: props.search }, { preserveScroll: true });
  };

  const onPreviousPage = (): void => {
    if (props.pager.previousUrl !== null) router.get(props.pager.previousUrl);
  };

  const onNextPage = (): void => {
    if (props.pager.nextUrl !== null) router.get(props.pager.nextUrl);
  };

  return (
    <>
      <AppBarPage title={props.title} chips={<span>{props.matchedChip}</span>} />

      <div className="tasks-shell tasks-shell--page">
        <WorkspacesView
          workspaces={props.workspaces}
          lead={props.lead}
          scheduleNote={props.scheduleNote}
          search={props.search}
          labels={props.labels}
          pager={{
            showing: props.pager.showing,
            hasPrevious: props.pager.hasPrevious,
            hasNext: props.pager.hasNext,
          }}
          onSearch={onSearch}
          onOpenWorkspace={onOpenWorkspace}
          onSchedule={onSchedule}
          onCancel={onCancel}
          onPreviousPage={onPreviousPage}
          onNextPage={onNextPage}
        />
      </div>
    </>
  );
}
