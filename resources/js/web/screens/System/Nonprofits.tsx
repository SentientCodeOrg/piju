/**
 * System › Non-profits: the waiver queue, and the two decisions a superadmin
 * may make about an application.
 *
 * ⚠️ THIS IS THE CONTAINER, NOT THE SCREEN. Everything between the app bar
 * and the page edge is `../../../ui/system/NonprofitsView`, a Tier A
 * component that takes props and callbacks and knows nothing below. See
 * dev-docs/2026-09-05-pijuapp-react-frontend.md §18 and `Trash.tsx` for the
 * container/view rule this file follows.
 *
 * ⚠️ `SystemNonprofitsController::show()` ALREADY BUILT THE VIEW'S OWN SHAPE.
 * Unlike Trash's `items`, which the container reshapes from the server's raw
 * columns, `rows` here arrives pre-translated and pre-formatted — the
 * controller's `rowProps()` is the one place that decision is made — so this
 * file passes it straight through.
 *
 * ⚠️ GRANT AND REFUSE ARE `router.post`, NOT A FULL FORM SUBMIT, because both
 * simply redirect back to this same screen — the trait's `flash` prop is what
 * `useFlash` then prints, exactly as every other `/system` write does.
 *
 * ⚠️ THE PROOF LINK IS A FULL PAGE LOAD, NEVER AN INERTIA VISIT. It downloads
 * a file (`response()->download()` in the controller), which Inertia's
 * `router.get` cannot express — see the migration plan's rule that a
 * file-download link stays a plain navigation. `NonprofitsView` cannot reach
 * for `window` itself (Tier A), so it calls `onOpenProof(url)` and this file
 * does the navigating.
 */

import { router } from '@inertiajs/react';
import React from 'react';

import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import { useFlash } from '../../system/useFlash';
import type { SystemScreenProps } from '../../system/types';
import { NonprofitsView, type NonprofitsLabels, type NonprofitsRow } from '@piju/ui/components/system/NonprofitsView';

interface Props extends SystemScreenProps {
  rows: NonprofitsRow[];
  pending: number;
  pendingChip: string;
  hint: string;
  defaultMonths: number;
  labels: NonprofitsLabels;
}

export default function Nonprofits({
  title,
  url,
  flash,
  rows,
  pendingChip,
  hint,
  defaultMonths,
  labels,
}: Props): React.ReactElement {
  // ⚠️ THE RAIL AND THE TAB FOLLOW THE SCREEN, WHICH THEY DO NOT DO BY
  // THEMSELVES — see `useChrome`. `/system` lights two things at once: the
  // rail's own `system` item, and this screen's tab.
  useChrome(url, title, ['system', 'system-non-profits']);
  useFlash(flash);

  const grant = (tenantId: number): void => {
    router.post(`/system/non-profits/${tenantId}/grant`, { months: defaultMonths }, { preserveScroll: true });
  };

  const refuse = (tenantId: number, note: string): void => {
    router.post(`/system/non-profits/${tenantId}/refuse`, { note }, { preserveScroll: true });
  };

  const openProof = (proofUrl: string): void => {
    window.location.assign(proofUrl);
  };

  return (
    <>
      <AppBarPage title={title} chips={<span>{pendingChip}</span>} />

      <div className="tasks-shell tasks-shell--page">
        <NonprofitsView
          rows={rows}
          hint={hint}
          labels={labels}
          onGrant={grant}
          onRefuse={refuse}
          onOpenProof={openProof}
        />
      </div>
    </>
  );
}
