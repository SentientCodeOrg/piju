/**
 * System › Bug reports — the table of inbound bug reports and feature
 * suggestions.
 *
 * ⚠️ TIER A. Finished strings and callbacks only; the container owns Inertia
 * and the status filter `<select>`.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Chip } from './Chip';
import { Hint } from './Hint';
import { Pager } from './Pager';
import { SystemTable, type SystemColumn, type SystemRow } from './SystemTable';
import { TextLink } from './TextLink';

export interface BugReportListItem {
  id: number;
  title: string;
  kindLabel: string;
  severityLabel: string | null;
  statusLabel: string;
  reporter: string;
  workspace: string | null;
  at: string;
  href: string;
}

export interface BugReportsPager {
  showing: string;
  hasPrevious: boolean;
  hasNext: boolean;
}

export interface BugReportsViewLabels {
  intro: string;
  colWhen: string;
  colTitle: string;
  colKind: string;
  colSeverity: string;
  colStatus: string;
  colReporter: string;
  colWorkspace: string;
  none: string;
  pagerPrevious: string;
  pagerNext: string;
  workspaceNone?: string;
}

export interface BugReportsViewProps {
  reports: BugReportListItem[];
  pager: BugReportsPager;
  labels: BugReportsViewLabels;
  onOpen: (href: string) => void;
  onPreviousPage: () => void;
  onNextPage: () => void;
}

export function BugReportsView(props: BugReportsViewProps): React.ReactElement {
  const tokens = useTokens();
  const styles = StyleSheet.create({
    root: {
      gap: 12,
    },
    plain: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
    muted: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.muted,
    },
  });

  const columns: SystemColumn[] = [
    { label: props.labels.colWhen, width: 170, nowrap: true },
    { label: props.labels.colKind, width: 90 },
    { label: props.labels.colTitle, flex: 2, minWidth: 160 },
    { label: props.labels.colSeverity, width: 110 },
    { label: props.labels.colStatus, width: 120 },
    { label: props.labels.colReporter, flex: 1, minWidth: 120 },
    { label: props.labels.colWorkspace, flex: 1, minWidth: 120 },
  ];

  const rows: SystemRow[] = props.reports.map((report) => ({
    key: report.id,
    testID: `system-bug-report-${report.id}`,
    cells: [
      report.at,
      <Chip key="kind" label={report.kindLabel} />,
      <TextLink
        key="title"
        label={report.title}
        onPress={() => props.onOpen(report.href)}
        testID={`system-bug-report-open-${report.id}`}
      />,
      report.severityLabel !== null ? (
        <Chip key="severity" label={report.severityLabel} />
      ) : (
        <Text key="severity" style={styles.muted}>
          —
        </Text>
      ),
      <Chip key="status" label={report.statusLabel} />,
      <Text key="reporter" style={styles.plain}>
        {report.reporter}
      </Text>,
      report.workspace !== null && report.workspace !== '' ? (
        <Text key="workspace" style={styles.plain}>
          {report.workspace}
        </Text>
      ) : (
        <Text key="workspace" style={styles.muted}>
          {props.labels.workspaceNone ?? '—'}
        </Text>
      ),
    ],
  }));

  return (
    <View style={styles.root} testID="system-bug-reports">
      <Hint>{props.labels.intro}</Hint>

      <Pager
        showing={props.pager.showing}
        hasPrevious={props.pager.hasPrevious}
        hasNext={props.pager.hasNext}
        previousLabel={props.labels.pagerPrevious}
        nextLabel={props.labels.pagerNext}
        onPrevious={props.onPreviousPage}
        onNext={props.onNextPage}
      />

      <SystemTable columns={columns} rows={rows} emptyMessage={props.labels.none} />

      <Pager
        showing={props.pager.showing}
        hasPrevious={props.pager.hasPrevious}
        hasNext={props.pager.hasNext}
        previousLabel={props.labels.pagerPrevious}
        nextLabel={props.labels.pagerNext}
        onPrevious={props.onPreviousPage}
        onNext={props.onNextPage}
      />
    </View>
  );
}
