/**
 * System › one bug report — the container half.
 *
 * Resolve posts through `router.post` to `report.resolveUrl` when the report
 * is still open; attachment opens are full navigations to the signed URL.
 */

import { router } from '@inertiajs/react';
import React from 'react';

import {
  BugReportView,
  type BugReportDetail,
  type BugReportViewLabels,
} from '@piju/ui/components/system/BugReportView';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import type { SystemScreenProps } from '../../system/types';
import { useFlash } from '../../system/useFlash';

interface Props extends SystemScreenProps {
  report: BugReportDetail;
  labels: BugReportViewLabels;
}

export default function BugReport({
  report,
  labels,
  title,
  url,
  flash,
}: Props): React.ReactElement {
  useChrome(url, title, ['system', 'system-bugs']);
  useFlash(flash);

  const onBack = (href: string): void => {
    router.visit(href);
  };

  const onResolve = (): void => {
    if (report.resolveUrl === null) return;
    router.post(report.resolveUrl, {}, { preserveScroll: true });
  };

  const onArchive = (): void => {
    if (report.archiveUrl === null) return;
    router.post(report.archiveUrl);
  };

  const onDelete = (): void => {
    router.delete(report.deleteUrl);
  };

  const onOpenAttachment = (href: string): void => {
    window.open(href, '_blank', 'noopener,noreferrer');
  };

  return (
    <>
      <AppBarPage
        title={title}
        chips={
          <>
            <span>{report.kindLabel}</span>
            {report.severityLabel !== null && <span>{report.severityLabel}</span>}
            <span>{report.statusLabel}</span>
          </>
        }
      />

      <div className="tasks-shell tasks-shell--page">
        <BugReportView
          report={report}
          labels={labels}
          onBack={onBack}
          onResolve={onResolve}
          onArchive={onArchive}
          onDelete={onDelete}
          onOpenAttachment={onOpenAttachment}
          resolveIcon={<i className="fas fa-check" aria-hidden="true" />}
        />
      </div>
    </>
  );
}
