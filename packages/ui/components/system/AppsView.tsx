/**
 * System › Desktop app / Mobile app: signed-in installs, per build and one by
 * one. Props and callbacks only — the container is
 * `resources/js/web/screens/System/Apps.tsx`.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Heading, Hint } from './Hint';
import { Pager } from './Pager';
import { StatCard, StatGrid } from './StatCard';
import { SystemTable, type SystemColumn, type SystemRow } from './SystemTable';
import { TextLink } from './TextLink';

export interface AppsCard {
  label: string;
  value: string;
}

export interface AppsVersionRow {
  app: string;
  version: string;
  installs: string;
  lastSeen: string;
}

export interface AppsInstallRow {
  id: number;
  person: string;
  email: string;
  href: string;
  device: string;
  app: string;
  version: string;
  created: string;
  lastUsed: string;
}

export interface AppsViewLabels {
  intro: string;
  versions: string;
  installs: string;
  colApp: string;
  colVersion: string;
  colInstalls: string;
  colPerson: string;
  colDevice: string;
  colSignedIn: string;
  colLastSeen: string;
  none: string;
  pagerPrevious: string;
  pagerNext: string;
}

export interface AppsViewProps {
  cards: AppsCard[];
  versions: AppsVersionRow[];
  installs: AppsInstallRow[];
  /** Mobile lists iOS and Android together, so it names the app per row. */
  showApp: boolean;
  pager: { showing: string; hasPrevious: boolean; hasNext: boolean };
  labels: AppsViewLabels;
  onOpen: (href: string) => void;
  onPreviousPage: () => void;
  onNextPage: () => void;
}

export function AppsView(props: AppsViewProps): React.ReactElement {
  const tokens = useTokens();
  const { labels, showApp } = props;
  const styles = StyleSheet.create({
    root: { gap: 16 },
    section: { gap: 12 },
    muted: { fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 18, color: tokens.muted },
  });

  const appColumn: SystemColumn[] = showApp ? [{ label: labels.colApp, width: 100 }] : [];

  const versionRows: SystemRow[] = props.versions.map((row, index) => ({
    key: index,
    cells: [...(showApp ? [row.app] : []), row.version, row.installs, row.lastSeen],
  }));

  const installRows: SystemRow[] = props.installs.map((row) => ({
    key: row.id,
    testID: `system-app-install-${row.id}`,
    cells: [
      <View key="person">
        <TextLink label={row.person} onPress={() => props.onOpen(row.href)} />
        <Text style={styles.muted}>{row.email}</Text>
      </View>,
      row.device,
      ...(showApp ? [row.app] : []),
      row.version,
      row.created,
      row.lastUsed,
    ],
  }));

  const pager = (
    <Pager
      showing={props.pager.showing}
      hasPrevious={props.pager.hasPrevious}
      hasNext={props.pager.hasNext}
      previousLabel={labels.pagerPrevious}
      nextLabel={labels.pagerNext}
      onPrevious={props.onPreviousPage}
      onNext={props.onNextPage}
    />
  );

  return (
    <View style={styles.root} testID="system-apps">
      <Hint>{labels.intro}</Hint>

      <StatGrid>
        {props.cards.map((card, index) => (
          <StatCard key={index} label={card.label} value={card.value} testID={`system-apps-card-${index}`} />
        ))}
      </StatGrid>

      <View style={styles.section}>
        <Heading label={labels.versions} />
        <SystemTable
          testID="system-apps-versions"
          accessibilityLabel={labels.versions}
          columns={[
            ...appColumn,
            { label: labels.colVersion, flex: 2, minWidth: 180 },
            { label: labels.colInstalls, width: 100, align: 'right' },
            { label: labels.colLastSeen, width: 170, nowrap: true },
          ]}
          rows={versionRows}
          emptyMessage={labels.none}
        />
      </View>

      <View style={styles.section}>
        <Heading label={labels.installs} />
        {pager}
        <SystemTable
          testID="system-apps-installs"
          accessibilityLabel={labels.installs}
          columns={[
            { label: labels.colPerson, flex: 2, minWidth: 180 },
            { label: labels.colDevice, flex: 1.2, minWidth: 130 },
            ...appColumn,
            { label: labels.colVersion, flex: 1.5, minWidth: 150 },
            { label: labels.colSignedIn, width: 120, nowrap: true },
            { label: labels.colLastSeen, width: 170, nowrap: true },
          ]}
          rows={installRows}
          emptyMessage={labels.none}
        />
        {pager}
      </View>
    </View>
  );
}
