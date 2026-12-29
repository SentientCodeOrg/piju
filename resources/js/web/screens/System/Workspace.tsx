/**
 * System › one workspace — the container.
 *
 * ⚠️ THIS IS THE CONTAINER, NOT THE SCREEN. Everything between the app bar and
 * the page edge is `../../../ui/system/WorkspaceView`, a Tier A component that
 * takes props and callbacks and knows nothing below — see
 * `dev-docs/2026-09-05-pijuapp-react-frontend.md` §18 and `Workspaces.tsx`
 * next door, which this file mirrors.
 *
 * ⚠️ THE APP BAR'S CHIPS ARE BUILT HERE, NOT IN THE VIEW. The Blade page's
 * `<x-slot:chips>` drew plain `<span>`s with no separator between them — see
 * `components/app-bar.blade.php`, whose stylesheet inserts a dot only for a
 * sibling `.dot` element the page adds itself, which this page never did.
 * Reproducing that means mapping `workspace.chips` to bare spans, not
 * threading a separator in.
 *
 * ⚠️ `returnToken` RIDES ON EVERY VERB THIS SCREEN POSTS, so the controller's
 * `answer()` redirects back to THIS workspace rather than to the list — see
 * `SystemWorkspacesController::RETURN_WORKSPACE`. Nothing here hard-codes its
 * value.
 *
 * ⚠️ "BACK" AND EVERY PERSON ROW ARE INERTIA VISITS; "SEE USAGE" STAYS A FULL
 * PAGE LOAD. `workspace.links.back` (`/system/workspaces`) and a person's own
 * `href` (`/system/users/{id}`) are both React, so `onBack` and
 * `onOpenPerson` call `router.visit`. `workspace.links.usage` points at
 * `/system/usage`, which is still Blade — see `App\Services\Chrome::REACT` —
 * so `onSeeUsage` keeps `window.location.assign`.
 */

import { router } from '@inertiajs/react';
import React from 'react';

import {
  WorkspaceView,
  type WorkspaceFact,
  type WorkspacePerson,
  type WorkspaceVerb,
  type WorkspaceViewLabels,
  type WorkspaceWaiver,
} from '@piju/ui/components/system/WorkspaceView';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import { useFlash } from '../../system/useFlash';
import type { SystemScreenProps } from '../../system/types';

interface WorkspaceRecord {
  id: number;
  name: string;
  chips: string[];
  links: { back: string; usage: string };
  facts: WorkspaceFact[];
  waiver: WorkspaceWaiver | null;
  people: WorkspacePerson[];
  peopleCapped: string | null;
  nobody: string;
  teams: string[];
  noTeams: string;
  teamsCapped: string | null;
  counts: WorkspaceFact[];
  ai: WorkspaceFact[];
  verb: WorkspaceVerb;
  verbHint: string | null;
  confirmBody: string;
  confirmTyped: string;
}

interface Props extends SystemScreenProps {
  workspace: WorkspaceRecord;
  returnToken: string;
  labels: WorkspaceViewLabels;
}

export default function Workspace(props: Props): React.ReactElement {
  const { workspace, labels, returnToken } = props;

  useChrome(props.url, props.title, ['system', 'system-workspaces']);
  useFlash(props.flash);

  const onBack = (): void => router.visit(workspace.links.back);
  const onSeeUsage = (): void => window.location.assign(workspace.links.usage);
  const onOpenPerson = (href: string): void => router.visit(href);

  const onCancel = (): void => {
    router.post(`/system/workspaces/${workspace.id}/cancel`, { return: returnToken }, { preserveScroll: true });
  };

  const onSchedule = (typedName: string): void => {
    router.post(
      `/system/workspaces/${workspace.id}/schedule`,
      { name: typedName, return: returnToken },
      { preserveScroll: true }
    );
  };

  return (
    <>
      <AppBarPage
        title={props.title}
        chips={
          <>
            {workspace.chips.map((chip, index) => (
              <span key={index}>{chip}</span>
            ))}
          </>
        }
      />

      <div className="tasks-shell tasks-shell--page">
        <WorkspaceView
          facts={workspace.facts}
          waiver={workspace.waiver}
          people={workspace.people}
          peopleCapped={workspace.peopleCapped}
          nobody={workspace.nobody}
          teams={workspace.teams}
          noTeams={workspace.noTeams}
          teamsCapped={workspace.teamsCapped}
          counts={workspace.counts}
          ai={workspace.ai}
          verb={workspace.verb}
          verbHint={workspace.verbHint}
          confirmBody={workspace.confirmBody}
          confirmTyped={workspace.confirmTyped}
          labels={labels}
          onBack={onBack}
          onSeeUsage={onSeeUsage}
          onOpenPerson={onOpenPerson}
          onCancel={onCancel}
          onSchedule={onSchedule}
          factsIcon={<i className="fas fa-building" aria-hidden="true" />}
          nonprofitsIcon={<i className="fas fa-hand-holding-heart" aria-hidden="true" />}
          peopleIcon={<i className="fas fa-users" aria-hidden="true" />}
          teamsIcon={<i className="fas fa-people-group" aria-hidden="true" />}
          workIcon={<i className="fas fa-list-check" aria-hidden="true" />}
          aiIcon={<i className="fas fa-coins" aria-hidden="true" />}
          verbsIcon={<i className="fas fa-triangle-exclamation" aria-hidden="true" />}
        />
      </div>
    </>
  );
}
