/**
 * System › AI spend: what AI assist is costing, workspace by workspace — the
 * body.
 *
 * ⚠️ TIER A. See dev-docs/2026-09-05-pijuapp-react-frontend.md §18 and
 * `NonprofitsView.tsx` for the container/view split this follows: the
 * container, `resources/js/web/screens/System/AiUsage.tsx`, owns Inertia,
 * the app bar and the tier `<select>` (real DOM, drawn in the app bar's
 * actions slot); this file owns nothing but the props and callbacks it is
 * handed.
 *
 * ⚠️ EVERY STRING ARRIVES TRANSLATED AND ALREADY FORMATTED.
 * `AiUsageController::show()` builds `note`, `totals`, `rows`, `labels` and
 * `emptyMessage` with `__()`/`App\Support\Formatter`/`Carbon::translatedFormat()`
 * — there is no translator import here and there must never be one.
 *
 * ⚠️ AN `idle` ROW DRAWS EVERY DIRECTLY-AUTHORED CELL IN `tokens.muted`,
 * matching `ai-usage-body.blade.php`'s own `.tasks-usage-row--idle` class
 * (`td { color: var(--muted) }`) for a workspace that has never spent a
 * cent. `Chip` and `Detail` keep their own component colours — both are
 * already de-emphasised on their own, and neither takes a colour override.
 *
 * ⚠️ THE EMPTY STATE KEEPS BLADE'S ICON, WHICH IS WHY IT IS NOT
 * `SystemTable`'S OWN. `ai-usage-body.blade.php` hid the whole table —
 * headers included — behind `@if (empty($rows))` and drew a
 * `fa-building` icon beside the sentence; `SystemTable`'s own empty row has
 * no icon slot at all, so this file swaps the table out for that icon+
 * sentence block itself rather than dropping the icon (contrast
 * `NonprofitsView.tsx`, whose Blade original had no icon in its own empty
 * state and so had nothing to keep by using `SystemTable`'s plain one).
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Chip } from './Chip';
import { Detail, Heading } from './Hint';
import { Notice } from '@piju/ui/components/system/Notice';
import { Pager } from './Pager';
import { SearchBar } from './SearchBar';
import { StatCard, StatGrid } from './StatCard';
import { SystemTable, type SystemColumn, type SystemRow } from './SystemTable';

export interface AiUsageStat {
  label: string;
  value: string;
}

export interface AiUsageRow {
  key: number;
  name: string;
  isPersonal: boolean;
  personalChip: string;
  ownerEmail: string | null;
  planChip: string;
  calls: string;
  tokensIn: string;
  tokensOut: string;
  usdMonth: string;
  usdAllTime: string;
  /** A formatted "j M Y, H:i", or null when this workspace has never called. */
  lastUsed: string | null;
  /** Never spent a cent — see the file's own docblock on how this is drawn. */
  idle: boolean;
}

export interface AiUsageLabels {
  productHeading: string;
  workspacesHeading: string;
  tierLabel: string;
  searchPlaceholder: string;
  go: string;
  never: string;
  colWorkspace: string;
  colPlan: string;
  colCalls: string;
  colTokensIn: string;
  colTokensOut: string;
  colMonth: string;
  colAllTime: string;
  colLastUsed: string;
  pagerPrevious: string;
  pagerNext: string;
}

export interface AiUsagePager {
  showing: string;
  hasPrevious: boolean;
  hasNext: boolean;
}

export interface AiUsageViewProps {
  note: string;
  /** The container passes an `<i>` node; native passes nothing. */
  noteIcon?: React.ReactNode;
  productIcon?: React.ReactNode;
  workspacesIcon?: React.ReactNode;
  emptyIcon?: React.ReactNode;
  totals: AiUsageStat[];
  rows: AiUsageRow[];
  pager: AiUsagePager;
  search: string;
  emptyMessage: string;
  labels: AiUsageLabels;
  onSearch: (term: string) => void;
  /** Every keystroke, so the container can carry the drafted term when the tier `<select>` beside this box changes — see `SearchBar`'s own `onDraft`. */
  onSearchDraft?: (term: string) => void;
  onPrevious: () => void;
  onNext: () => void;
}

export function AiUsageView(props: AiUsageViewProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    root: {
      gap: 16,
    },
    cell: {
      gap: 2,
    },
    // ⚠️ A COLOUR, ALWAYS — a bare <Text> is black under react-native-web,
    // and black on the dark ground is a cell that looks empty.
    plainText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
    idleText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.muted,
    },
    mutedText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.muted,
    },
    personalRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6,
    },
    empty: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingBlock: 24,
    },
    emptyText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.muted,
    },
  });

  const columns: SystemColumn[] = [
    { label: props.labels.colWorkspace, flex: 1.8, minWidth: 160 },
    { label: props.labels.colPlan, flex: 0.9, minWidth: 90 },
    { label: props.labels.colCalls, align: 'right', flex: 0.9, minWidth: 90 },
    { label: props.labels.colTokensIn, align: 'right', flex: 0.9, minWidth: 90 },
    { label: props.labels.colTokensOut, align: 'right', flex: 0.9, minWidth: 90 },
    { label: props.labels.colMonth, align: 'right', flex: 0.9, minWidth: 90 },
    { label: props.labels.colAllTime, align: 'right', flex: 0.9, minWidth: 90 },
    { label: props.labels.colLastUsed, flex: 1.2, minWidth: 120 },
  ];

  const rows: SystemRow[] = props.rows.map((row) => {
    const textStyle = row.idle ? styles.idleText : styles.plainText;

    return {
      key: row.key,
      testID: `system-ai-usage-row-${row.key}`,
      cells: [
        <View key="workspace" style={styles.cell}>
          <Text style={textStyle}>{row.name}</Text>
          {/* ⚠️ THE KIND, ON THE ROW — the same two words /system/usage puts
              above its own numbers. The owner's address is what tells two
              people of the same name apart. */}
          {row.isPersonal && (
            <View style={styles.personalRow}>
              <Chip label={row.personalChip} />
              {row.ownerEmail !== null && <Detail>{row.ownerEmail}</Detail>}
            </View>
          )}
        </View>,

        <Chip key="plan" label={row.planChip} />,

        <Text key="calls" style={textStyle}>
          {row.calls}
        </Text>,
        <Text key="tokensIn" style={textStyle}>
          {row.tokensIn}
        </Text>,
        <Text key="tokensOut" style={textStyle}>
          {row.tokensOut}
        </Text>,
        <Text key="usdMonth" style={textStyle}>
          {row.usdMonth}
        </Text>,
        <Text key="usdAllTime" style={textStyle}>
          {row.usdAllTime}
        </Text>,

        row.lastUsed === null ? (
          <Text key="lastUsed" style={styles.mutedText}>
            {props.labels.never}
          </Text>
        ) : (
          <Text key="lastUsed" style={textStyle}>
            {row.lastUsed}
          </Text>
        ),
      ],
    };
  });

  return (
    <View style={styles.root}>
      <Notice tone="info" icon={props.noteIcon}>
        {props.note}
      </Notice>

      <Heading label={props.labels.productHeading} icon={props.productIcon} />
      <StatGrid>
        {props.totals.map((stat) => (
          <StatCard key={stat.label} label={stat.label} value={stat.value} />
        ))}
      </StatGrid>

      <Heading label={props.labels.workspacesHeading} icon={props.workspacesIcon} />

      <SearchBar
        label={props.labels.searchPlaceholder}
        defaultValue={props.search}
        placeholder={props.labels.searchPlaceholder}
        goLabel={props.labels.go}
        onSearch={props.onSearch}
        onDraft={props.onSearchDraft}
        testID="system-ai-usage-search"
      />

      <Pager
        showing={props.pager.showing}
        hasPrevious={props.pager.hasPrevious}
        hasNext={props.pager.hasNext}
        previousLabel={props.labels.pagerPrevious}
        nextLabel={props.labels.pagerNext}
        onPrevious={props.onPrevious}
        onNext={props.onNext}
        testID="system-ai-usage-pager"
      />

      {props.rows.length === 0 ? (
        <View style={styles.empty} testID="system-ai-usage-empty">
          {props.emptyIcon}
          <Text style={styles.emptyText}>{props.emptyMessage}</Text>
        </View>
      ) : (
        <SystemTable
          accessibilityLabel={props.labels.colWorkspace}
          testID="system-ai-usage-table"
          columns={columns}
          rows={rows}
          emptyMessage={props.emptyMessage}
        />
      )}
    </View>
  );
}
