/**
 * System › Bug reports — the container half.
 *
 * Status filter in the app bar (real `<select>`, like Audit); list body is
 * `BugReportsView`. `router.get` for filters and pager; open is `router.visit`.
 */

import { router } from '@inertiajs/react';
import React from 'react';

import {
  BugReportsView,
  type BugReportListItem,
  type BugReportsViewLabels,
} from '@piju/ui/components/system/BugReportsView';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import type { SystemScreenProps } from '../../system/types';
import { useFlash } from '../../system/useFlash';

interface FilterOption {
  value: string;
  label: string;
}

interface Pager {
  showing: string;
  hasPrevious: boolean;
  hasNext: boolean;
  previousUrl: string | null;
  nextUrl: string | null;
}

interface Props extends SystemScreenProps {
  reports: BugReportListItem[];
  status: string | null;
  statuses: FilterOption[];
  kind: string | null;
  kinds: FilterOption[];
  pager: Pager;
  countChip: string;
  labels: BugReportsViewLabels & {
    filter: string;
    filterAll: string;
    kindFilter: string;
    kindAll: string;
  };
}

export default function BugReports({
  title,
  url,
  flash,
  reports,
  status,
  statuses,
  kind,
  kinds,
  pager,
  countChip,
  labels,
}: Props): React.ReactElement {
  useChrome(url, title, ['system', 'system-bugs']);
  useFlash(flash);

  const go = (next: { status: string | null; kind: string | null }): void => {
    const query = new URLSearchParams();
    if (next.status) query.set('status', next.status);
    if (next.kind) query.set('kind', next.kind);
    const search = query.toString();
    router.get(search === '' ? '/system/bugs' : `/system/bugs?${search}`);
  };

  const filter = (event: React.ChangeEvent<HTMLSelectElement>): void => {
    go({ status: event.target.value || null, kind });
  };

  const filterKind = (event: React.ChangeEvent<HTMLSelectElement>): void => {
    go({ status, kind: event.target.value || null });
  };

  const onOpen = (href: string): void => {
    router.visit(href);
  };

  const onPreviousPage = (): void => {
    if (pager.previousUrl !== null) router.get(pager.previousUrl);
  };

  const onNextPage = (): void => {
    if (pager.nextUrl !== null) router.get(pager.nextUrl);
  };

  return (
    <>
      <AppBarPage
        title={title}
        chips={<span>{countChip}</span>}
        actions={
          <>
          <label className="tasks-usage-pick">
            <i className="fas fa-tag" aria-hidden="true" />
            {labels.kindFilter}
            <select
              id="system-bug-reports-kind"
              aria-label={labels.kindFilter}
              value={kind ?? ''}
              onChange={filterKind}
            >
              <option value="">{labels.kindAll}</option>
              {kinds.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="tasks-usage-pick">
            <i className="fas fa-filter" aria-hidden="true" />
            {labels.filter}
            <select
              id="system-bug-reports-status"
              aria-label={labels.filter}
              value={status ?? ''}
              onChange={filter}
            >
              <option value="">{labels.filterAll}</option>
              {statuses.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          </>
        }
      />

      <div className="tasks-shell tasks-shell--page">
        <BugReportsView
          reports={reports}
          pager={{
            showing: pager.showing,
            hasPrevious: pager.hasPrevious,
            hasNext: pager.hasNext,
          }}
          labels={labels}
          onOpen={onOpen}
          onPreviousPage={onPreviousPage}
          onNextPage={onNextPage}
        />
      </div>
    </>
  );
}
