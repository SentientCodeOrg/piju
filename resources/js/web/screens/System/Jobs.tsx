/**
 * System › Jobs: the container.
 *
 * ⚠️ THIS IS THE CONTAINER, NOT THE SCREEN. Everything between the app bar
 * and the page edge — the queue cards, the push cards, the schedule table,
 * the failed-jobs table and its per-row retry/forget — is
 * `../../../ui/system/JobsView`, a Tier A component that takes props and
 * callbacks and knows nothing below. This file is what is left once that
 * moved out: Inertia, the two verbs, the pager, and the four heading icons
 * `JobsView` cannot draw itself (`<i>` is DOM). See `../Trash.tsx` for the
 * worked example and dev-docs/2026-09-05-pijuapp-react-frontend.md §18 for
 * the rule.
 *
 * ⚠️ EVERY SENTENCE ARRIVES ALREADY TRANSLATED AND FORMATTED, exactly as
 * `Spaces.tsx` states for its own screen — nothing here looks anything up or
 * formats a date or a number.
 *
 * ⚠️ RETRY POSTS WITH NO CONFIRMATION, MATCHING THE BLADE `<form>` IT
 * REPLACES. Forget is the destructive one and asks first — inside
 * `JobsView`'s own `ConfirmPanel`, not here — so `onForget` below only ever
 * runs once the reader has agreed.
 */

import { router } from '@inertiajs/react';
import React from 'react';

import { JobsView, type JobsFailedRow, type JobsLabels, type JobsPush, type JobsQueue, type JobsSsr, type JobsTaskRow } from '@piju/ui/components/system/JobsView';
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

export interface JobsProps extends SystemScreenProps {
  queue: JobsQueue;
  queueHint: string | null;
  batchesHint: string | null;
  push: JobsPush;
  ssr: JobsSsr;
  scheduleNote: string;
  tasks: JobsTaskRow[];
  failed: JobsFailedRow[];
  pager: PagerProp;
  late: number;
  failedTotal: number;
  lateChip: string;
  failedChip: string;
  labels: JobsLabels;
}

export default function Jobs({
  queue,
  queueHint,
  batchesHint,
  push,
  ssr,
  scheduleNote,
  tasks,
  failed,
  pager,
  lateChip,
  failedChip,
  labels,
  url,
  title,
  flash,
}: JobsProps): React.ReactElement {
  // ⚠️ THE RAIL AND THE `/system` TAB STRIP BOTH FOLLOW THE SCREEN, which they
  // do not do by themselves — see `useChrome`.
  useChrome(url, title, ['system', 'system-jobs']);
  useFlash(flash);

  const onRetry = (uuid: string): void => {
    router.post('/system/jobs/retry', { uuid }, { preserveScroll: true });
  };

  const onForget = (uuid: string): void => {
    router.post('/system/jobs/forget', { uuid }, { preserveScroll: true });
  };

  const onPrevious = (): void => {
    if (pager.previousUrl !== null) router.get(pager.previousUrl);
  };

  const onNext = (): void => {
    if (pager.nextUrl !== null) router.get(pager.nextUrl);
  };

  return (
    <>
      <AppBarPage
        title={title}
        chips={
          <>
            <span>{lateChip}</span>
            <span>{failedChip}</span>
          </>
        }
      />

      <div className="tasks-shell tasks-shell--page">
        <JobsView
          queue={queue}
          queueHint={queueHint}
          batchesHint={batchesHint}
          push={push}
          ssr={ssr}
          scheduleNote={scheduleNote}
          tasks={tasks}
          failed={failed}
          pager={{ showing: pager.showing, hasPrevious: pager.hasPrevious, hasNext: pager.hasNext }}
          labels={labels}
          queueIcon={<i className="fas fa-inbox" aria-hidden="true" />}
          pushIcon={<i className="fas fa-mobile-screen" aria-hidden="true" />}
          ssrIcon={<i className="fas fa-server" aria-hidden="true" />}
          scheduleIcon={<i className="fas fa-clock" aria-hidden="true" />}
          failedIcon={<i className="fas fa-triangle-exclamation" aria-hidden="true" />}
          onRetry={onRetry}
          onForget={onForget}
          onPrevious={onPrevious}
          onNext={onNext}
        />
      </div>
    </>
  );
}
