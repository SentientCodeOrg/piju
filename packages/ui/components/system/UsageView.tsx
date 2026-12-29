/**
 * System › Usage: how the instance is using the product, and each person's
 * share of it — the body half.
 *
 * ⚠️ TIER A. Draws with `@piju/ui` and the `/system` vocabulary
 * (`resources/js/ui/system/`, through its own `index.ts`) only — no class
 * names, no DOM, no translator, no formatted number or date built here.
 * `resources/js/web/screens/System/Usage.tsx` is the container: it owns
 * Inertia, the workspace/tier/search picker (a real DOM `<form>`, class for
 * class with the Blade original), and every heading icon this file cannot
 * draw itself. See `NonprofitsView.tsx` for the container/view split this
 * follows and `dev-docs/2026-09-05-pijuapp-react-frontend.md` §18 for the
 * rule.
 *
 * ⚠️ EVERY STRING ARRIVES TRANSLATED AND ALREADY FORMATTED.
 * `UsageController::show()` builds every card, every cell and every label
 * with `__()`/`trans_choice()` and `App\Support\Formatter` — this component
 * prints what it is given and formats nothing.
 *
 * ⚠️ THE PRIVACY CONTRACT TRAVELS WITH THE DATA, NOT WITH THIS FILE. Nothing
 * here can name a space, a task or an id that was not already in the props —
 * `TaskUsageReport` and `TaskUsageReportTest` are what hold that line; this
 * view only draws what it is handed.
 *
 * ⚠️ A PERSON'S DISC AND A HEAVIEST FILE'S GLYPH ARE NODES, NOT NAMES,
 * because Tier A does not know Font Awesome and cannot draw the product's own
 * `.tasks-person` markup. The container builds both — see its own docblock —
 * and hands them across as `disc`/`icon` on each row, the same split
 * `Chip.tsx`'s `title` prop and `Notice.tsx`'s `icon` prop already use.
 *
 * ⚠️ THE PRODUCT'S "BUSIEST WORKSPACES" TABLE AND THE PEOPLE TABLE BOTH DRAW
 * WITH `SystemTable`'S OWN EMPTY STATE, not Blade's. `usage-body.blade.php`
 * hid its people table entirely — headers included — behind an
 * `@if (empty($rows))`, showing a bare icon and a paragraph instead; this
 * follows the same rule `NonprofitsView.tsx` already established for this
 * migration (`SystemTable` always draws its header row and a single spanning
 * message underneath), which means the empty state's own icon
 * (`fa-chart-simple`) has no Tier A equivalent and is not drawn — the message
 * alone is.
 *
 * ⚠️ "BUSIEST WORKSPACES" HAS NO EMPTY MESSAGE OF ITS OWN because the Blade
 * table never had one to translate — `ProductTotals::biggest()` always
 * returns at least the reporting instance's own tenant. An empty string is
 * passed to `SystemTable` for a state neither original page nor this one can
 * actually reach.
 *
 * ⚠️ THE PRODUCT SECTION DRAWS ABOVE THE PICKER, "BECAUSE IT IS THE ONLY
 * THING HERE THE PICKER DOES NOT NARROW" — `usage-body.blade.php`'s own
 * words for it. Everything below the product's cards and its
 * busiest-workspaces table is read one workspace at a time
 * (`Reporting::asWorkspace()`), so `picker` — a `React.ReactNode` the
 * container builds as a real DOM `<form>`, since Tier A may draw none — is
 * rendered between that table and the workspace line, exactly where the
 * Blade form sat, never above the totals it does not filter.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Chip, Detail, Heading, Hint, Notice, StatCard, StatGrid, SystemTable, TextLink } from './index';
import type { SystemColumn, SystemRow } from './index';

export interface UsageStatItem {
  label: string;
  value: string;
}

export interface UsageBiggestRow {
  id: number;
  name: string;
  planChip: string;
  href: string;
  people: string;
  spaces: string;
  tasks: string;
  files: string;
  disk: string;
}

export interface UsageHeaviestRow {
  name: string;
  size: string;
  who: string;
  when: string;
  /** Built by the container from `SpaceFileLister::glyphFor()`'s class name. */
  icon: React.ReactNode;
}

export interface UsagePersonCell {
  value: string;
  /** `.tasks-usage-num.is-late` — drawn bold, in `tokens.brick`. */
  late?: boolean;
  /** The "N owned" sub-line under `spaces_member`. */
  sub?: string;
}

export interface UsagePersonColumn {
  key: string;
  label: string;
  sortUrl: string;
  sort: 'asc' | 'desc' | null;
  align?: 'right';
}

export interface UsagePersonRow {
  key: number;
  name: string;
  /** Built by the container from `initials`/`avatarUrl`/`name` — see the file's own docblock. */
  disc: React.ReactNode;
  superadmin: boolean;
  /** "deactivated" / "no longer has access", or null. Never both — see the controller. */
  chip: string | null;
  /** The twelve `TaskUsageReport::COLUMNS` cells, then last-active — in column order. */
  cells: UsagePersonCell[];
}

export interface UsageWorkspaceLine {
  kindChip: string;
  planChip: string;
  members: string;
}

export interface UsageLabels {
  dateline: string;
  /** The picker's own label ("Workspace") — drawn by the container, in the shared bag so the controller builds every sentence once. */
  workspaceLabel: string;
  workspaceSearchPlaceholder: string;
  workspaceGo: string;
  tierLabel: string;
  productHeading: string;
  productBiggestHeading: string;
  productColWorkspace: string;
  productColPeople: string;
  productColSpaces: string;
  productColTasks: string;
  productColFiles: string;
  productColDisk: string;
  spacesHeading: string;
  workHeading: string;
  filesHeading: string;
  heaviestHeading: string;
  heaviestNote: string;
  heaviestEmpty: string;
  heaviestColFile: string;
  heaviestColSize: string;
  heaviestColUploader: string;
  heaviestColWhen: string;
  peopleHeading: string;
  membersNote: string;
  empty: string;
  superadmin: string;
}

export interface UsageViewProps {
  /** The workspace/tier/search picker, a real `<form>` built by the container — rendered between the busiest-workspaces table and the workspace line, exactly where the Blade form sat. See the file's own docblock. */
  picker?: React.ReactNode;
  workspaceLine: UsageWorkspaceLine | null;
  listNote: string | null;
  privacyNote: string;
  product: { totals: UsageStatItem[]; biggest: UsageBiggestRow[] };
  spaces: UsageStatItem[];
  work: UsageStatItem[];
  files: UsageStatItem[];
  heaviest: UsageHeaviestRow[];
  people: { totals: UsageStatItem[]; columns: UsagePersonColumn[]; rows: UsagePersonRow[] };
  labels: UsageLabels;

  productIcon: React.ReactNode;
  spacesIcon: React.ReactNode;
  workIcon: React.ReactNode;
  filesIcon: React.ReactNode;
  heaviestIcon: React.ReactNode;
  peopleIcon: React.ReactNode;
  privacyIcon: React.ReactNode;

  /** A "busiest workspaces" row's name was a link into the picker's own URL. */
  onOpenWorkspace: (href: string) => void;
  /** A people column header — `column.sortUrl` is the whole request. */
  onSort: (sortUrl: string) => void;
}

export function UsageView(props: UsageViewProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    root: {
      gap: 20,
    },
    section: {
      gap: 10,
    },
    tierLine: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 8,
    },
    nameCell: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 6,
    },
    fileCell: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    personCell: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 6,
    },
    numCell: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
      textAlign: 'right',
    },
    numCellLate: {
      color: tokens.brick,
      fontWeight: 700,
    },
    numCellGroup: {
      alignItems: 'flex-end',
      gap: 2,
    },
    plain: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
  });

  const biggestColumns: SystemColumn[] = [
    { label: props.labels.productColWorkspace, flex: 1.8, minWidth: 160 },
    { label: props.labels.productColPeople, align: 'right', flex: 1, minWidth: 80 },
    { label: props.labels.productColSpaces, align: 'right', flex: 1, minWidth: 80 },
    { label: props.labels.productColTasks, align: 'right', flex: 1, minWidth: 80 },
    { label: props.labels.productColFiles, align: 'right', flex: 1, minWidth: 80 },
    { label: props.labels.productColDisk, align: 'right', flex: 1, minWidth: 80 },
  ];

  const biggestRows: SystemRow[] = props.product.biggest.map((row) => ({
    key: row.id,
    cells: [
      <View key="name" style={styles.nameCell}>
        <TextLink label={row.name} onPress={() => props.onOpenWorkspace(row.href)} />
        <Chip label={row.planChip} />
      </View>,
      row.people,
      row.spaces,
      row.tasks,
      row.files,
      row.disk,
    ],
  }));

  const heaviestColumns: SystemColumn[] = [
    { label: props.labels.heaviestColFile },
    { label: props.labels.heaviestColSize, align: 'right' },
    { label: props.labels.heaviestColUploader },
    { label: props.labels.heaviestColWhen },
  ];

  const heaviestRows: SystemRow[] = props.heaviest.map((file, index) => ({
    key: index,
    cells: [
      <View key="file" style={styles.fileCell}>
        {file.icon}
        <Text style={styles.plain}>{file.name}</Text>
      </View>,
      file.size,
      file.who,
      file.when,
    ],
  }));

  const peopleColumns: SystemColumn[] = props.people.columns.map((column, index) => ({
    label: column.label,
    align: column.align,
    // The person is the wide one; the thirteen numbers beside them each need
    // room for a heading and no more. See `SystemTable` on why a column's
    // width can never come from the text inside it.
    flex: index === 0 ? 2.4 : 1,
    minWidth: index === 0 ? 180 : 84,
    onPress: () => props.onSort(column.sortUrl),
    sort: column.sort,
    testID: `system-usage-sort-${column.key}`,
  }));

  const peopleRows: SystemRow[] = props.people.rows.map((row) => {
    const cells: React.ReactNode[] = [
      <View key="person" style={styles.personCell}>
        {row.disc}
        <Text style={styles.plain}>{row.name}</Text>
        {row.superadmin && <Chip label={props.labels.superadmin} />}
        {row.chip !== null && <Chip label={row.chip} />}
      </View>,
    ];

    row.cells.forEach((cell, index) => {
      cells.push(
        <View key={index} style={styles.numCellGroup}>
          <Text style={[styles.numCell, cell.late === true && styles.numCellLate]}>{cell.value}</Text>
          {cell.sub !== undefined && <Detail>{cell.sub}</Detail>}
        </View>
      );
    });

    return {
      key: row.key,
      testID: `system-usage-person-${row.key}`,
      cells,
    };
  });

  return (
    <View style={styles.root}>
      {/* ----------------------------------------------------- the whole product */}
      <View style={styles.section}>
        <Heading label={props.labels.productHeading} icon={props.productIcon} />

        <StatGrid>
          {props.product.totals.map((item, index) => (
            <StatCard key={index} label={item.label} value={item.value} />
          ))}
        </StatGrid>

        <Heading label={props.labels.productBiggestHeading} />

        <SystemTable
          columns={biggestColumns}
          rows={biggestRows}
          emptyMessage=""
          accessibilityLabel={props.labels.productBiggestHeading}
          testID="system-usage-product-biggest"
        />
      </View>

      {props.picker}

      {props.workspaceLine !== null && (
        <View style={styles.tierLine} testID="system-usage-tier-line">
          <Chip label={props.workspaceLine.kindChip} />
          <Chip label={props.workspaceLine.planChip} />
          <Detail>{props.workspaceLine.members}</Detail>
        </View>
      )}

      {props.listNote !== null && <Hint>{props.listNote}</Hint>}

      <Notice tone="info" icon={props.privacyIcon} testID="system-usage-privacy-note">
        {props.privacyNote}
      </Notice>

      <View style={styles.section}>
        <Heading label={props.labels.spacesHeading} icon={props.spacesIcon} />
        <StatGrid>
          {props.spaces.map((item, index) => (
            <StatCard key={index} label={item.label} value={item.value} />
          ))}
        </StatGrid>
      </View>

      <View style={styles.section}>
        <Heading label={props.labels.workHeading} icon={props.workIcon} />
        <StatGrid>
          {props.work.map((item, index) => (
            <StatCard key={index} label={item.label} value={item.value} />
          ))}
        </StatGrid>
      </View>

      <View style={styles.section}>
        <Heading label={props.labels.filesHeading} icon={props.filesIcon} />
        <StatGrid>
          {props.files.map((item, index) => (
            <StatCard key={index} label={item.label} value={item.value} />
          ))}
        </StatGrid>

        <Heading label={props.labels.heaviestHeading} icon={props.heaviestIcon} />
        <Hint>{props.labels.heaviestNote}</Hint>

        <SystemTable
          columns={heaviestColumns}
          rows={heaviestRows}
          emptyMessage={props.labels.heaviestEmpty}
          accessibilityLabel={props.labels.heaviestHeading}
          testID="system-usage-heaviest"
        />
      </View>

      <View style={styles.section}>
        <Heading label={props.labels.peopleHeading} icon={props.peopleIcon} />
        <StatGrid>
          {props.people.totals.map((item, index) => (
            <StatCard key={index} label={item.label} value={item.value} />
          ))}
        </StatGrid>

        <Hint>{props.labels.membersNote}</Hint>

        <SystemTable
          columns={peopleColumns}
          rows={peopleRows}
          emptyMessage={props.labels.empty}
          accessibilityLabel={props.labels.peopleHeading}
          testID="system-usage-people"
        />
      </View>
    </View>
  );
}
