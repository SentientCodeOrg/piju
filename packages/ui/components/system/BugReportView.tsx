/**
 * System › one bug report or feature suggestion — description, context,
 * attachments, resolve, archive, delete.
 *
 * ⚠️ TIER A. Finished sentences from props; the container owns Inertia.
 */

import React, { useState } from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button } from '@piju/ui/components/system/Button';
import { Chip } from './Chip';
import { ConfirmPanel } from './ConfirmPanel';
import { Heading, Hint } from './Hint';
import { StatCard, StatGrid } from './StatCard';
import { TextLink } from './TextLink';

export interface BugReportAttachment {
  name: string;
  size: string;
  url: string;
}

export interface BugReportDetail {
  id: number;
  title: string;
  description: string;
  kindLabel: string;
  severityLabel: string | null;
  statusLabel: string;
  reporter: string;
  email: string | null;
  workspace: string | null;
  pageUrl: string | null;
  pageTitle: string | null;
  routeName: string | null;
  viewport: string | null;
  userAgent: string | null;
  locale: string | null;
  ip: string | null;
  at: string;
  resolvedAt: string | null;
  attachments: BugReportAttachment[];
  open: boolean;
  resolveUrl: string | null;
  archiveUrl: string | null;
  deleteUrl: string;
  back: string;
}

export interface BugReportViewLabels {
  back: string;
  description: string;
  context: string;
  reporter: string;
  attachments: string;
  noAttachments: string;
  resolve: string;
  archive: string;
  delete: string;
  deleteBody: string;
  cancel: string;
  resolvedAt: string;
  contextPage: string;
  contextPageTitle: string;
  contextRoute: string;
  contextBrowser: string;
  contextViewport: string;
  contextLocale: string;
  contextIp: string;
  contextReceived: string;
  download: string;
  email: string;
  workspace: string;
}

export interface BugReportViewProps {
  report: BugReportDetail;
  labels: BugReportViewLabels;
  onBack: (href: string) => void;
  onResolve: () => void;
  onArchive: () => void;
  onDelete: () => void;
  onOpenAttachment: (url: string) => void;
  resolveIcon?: React.ReactNode;
}

export function BugReportView(props: BugReportViewProps): React.ReactElement {
  const tokens = useTokens();
  const { report, labels } = props;
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const styles = StyleSheet.create({
    root: {
      gap: 20,
    },
    chipsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 18,
      fontWeight: 700,
      color: tokens.ink,
      lineHeight: 24,
    },
    section: {
      gap: 10,
    },
    body: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 20,
      color: tokens.ink,
    },
    attachmentRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 8,
    },
    attachmentSize: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
    },
    actions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
  });

  const contextCards: Array<{ label: string; value: string }> = [
    report.pageUrl ? { label: labels.contextPage, value: report.pageUrl } : null,
    report.pageTitle ? { label: labels.contextPageTitle, value: report.pageTitle } : null,
    report.routeName ? { label: labels.contextRoute, value: report.routeName } : null,
    report.userAgent ? { label: labels.contextBrowser, value: report.userAgent } : null,
    report.viewport ? { label: labels.contextViewport, value: report.viewport } : null,
    report.locale ? { label: labels.contextLocale, value: report.locale } : null,
    report.ip ? { label: labels.contextIp, value: report.ip } : null,
    { label: labels.contextReceived, value: report.at },
  ].filter((card): card is { label: string; value: string } => card !== null);

  const reporterCards: Array<{ label: string; value: string }> = [
    { label: labels.reporter, value: report.reporter },
    report.email ? { label: labels.email, value: report.email } : null,
    report.workspace ? { label: labels.workspace, value: report.workspace } : null,
  ].filter((card): card is { label: string; value: string } => card !== null);

  return (
    <View style={styles.root} testID="system-bug-report">
      <TextLink label={labels.back} onPress={() => props.onBack(report.back)} testID="system-bug-report-back" />

      <View style={styles.chipsRow}>
        <Chip label={report.kindLabel} />
        {report.severityLabel !== null && <Chip label={report.severityLabel} />}
        <Chip label={report.statusLabel} />
      </View>

      <Text style={styles.title} testID="system-bug-report-title">
        {report.title}
      </Text>

      <View style={styles.section}>
        <Heading label={labels.description} />
        <Text style={styles.body} testID="system-bug-report-description">
          {report.description}
        </Text>
      </View>

      <View style={styles.section}>
        <Heading label={labels.reporter} />
        <StatGrid>
          {reporterCards.map((card, index) => (
            <StatCard key={index} label={card.label} value={card.value} />
          ))}
        </StatGrid>
      </View>

      <View style={styles.section}>
        <Heading label={labels.context} />
        <StatGrid>
          {contextCards.map((card, index) => (
            <StatCard key={index} label={card.label} value={card.value} />
          ))}
        </StatGrid>
      </View>

      <View style={styles.section}>
        <Heading label={labels.attachments} />
        {report.attachments.length === 0 ? (
          <Hint>{labels.noAttachments}</Hint>
        ) : (
          report.attachments.map((attachment, index) => (
            <View key={`${attachment.name}-${index}`} style={styles.attachmentRow}>
              <TextLink
                label={attachment.name}
                onPress={() => props.onOpenAttachment(attachment.url)}
              />
              <Text style={styles.attachmentSize}>{attachment.size}</Text>
              <TextLink
                label={labels.download}
                onPress={() => props.onOpenAttachment(attachment.url)}
              />
            </View>
          ))
        )}
      </View>

      {report.resolvedAt !== null && report.resolvedAt !== '' && (
        <Hint>
          {labels.resolvedAt}: {report.resolvedAt}
        </Hint>
      )}

      <View style={styles.actions}>
        {report.open && report.resolveUrl !== null && (
          <Button
            label={labels.resolve}
            onPress={props.onResolve}
            tone="primary"
            icon={props.resolveIcon}
            testID="system-bug-report-resolve"
          />
        )}
        {report.archiveUrl !== null && (
          <Button
            label={labels.archive}
            onPress={props.onArchive}
            tone="ghost"
            testID="system-bug-report-archive"
          />
        )}
        <Button
          label={labels.delete}
          onPress={() => setConfirmingDelete(true)}
          tone="danger"
          testID="system-bug-report-delete"
        />
      </View>

      {confirmingDelete && (
        <ConfirmPanel
          open
          title={labels.delete}
          body={labels.deleteBody}
          confirmLabel={labels.delete}
          cancelLabel={labels.cancel}
          danger
          onConfirm={() => {
            setConfirmingDelete(false);
            props.onDelete();
          }}
          onCancel={() => setConfirmingDelete(false)}
          testID="system-bug-report-delete-panel"
        />
      )}
    </View>
  );
}
