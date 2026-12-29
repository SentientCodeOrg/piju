/**
 * System › Orphaned workspaces — the ones nobody is in, and the clock.
 *
 * ⚠️ TIER A. Draws with `@piju/ui` primitives and the `./` vocabulary only —
 * `SystemTable`, `Pager`, `SearchBar`, `Chip`, `Hint`, `Button`, `TextLink`,
 * `ConfirmPanel` — no class names, no DOM, no translator. Every string this
 * component draws arrives already translated and already formatted; see
 * `resources/js/web/screens/System/Workspaces.tsx` for the container that
 * builds them and carries the transport.
 *
 * ⚠️ `verb` DECIDES THE ACTION CELL AND NOTHING ELSE DOES. The controller
 * computed it with the Blade page's own branch — cancel when a clock is
 * running, schedule when neither that nor a suspension is true, nothing when
 * it is — so this component never re-derives it from `suspended` or from
 * whether a due chip is present. Re-deriving it here would be a second place
 * that rule lives, and the two would eventually disagree about a row.
 *
 * ⚠️ ONE ROW'S CONFIRM PANEL OPEN AT A TIME, KEPT AS THIS COMPONENT'S OWN
 * STATE. The Blade page opened one UIkit modal at a time too — a second
 * `uk-toggle` target just sat closed — and which row's dialog is showing is
 * pure presentation with no async outcome riding on it, unlike `TrashView`'s
 * `selected` (see that file's own docblock for the distinction).
 *
 * ⚠️ THE WORKSPACE NAME IS A CALLBACK, NOT AN `<a href>`. Tier A has no DOM at
 * all, so opening another screen — a full page load, never an Inertia visit,
 * per dev-docs/2026-09-05-pijuapp-react-frontend.md §18 — is something the
 * container does in response to `onOpenWorkspace(href)`, exactly as the search
 * box hands its typed term back rather than navigating itself.
 */

import React, { useState } from 'react';
import { Text, View, StyleSheet } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button } from '@piju/ui/components/system/Button';
import { Chip } from './Chip';
import { ConfirmPanel } from './ConfirmPanel';
import { Hint } from './Hint';
import { Pager } from './Pager';
import { SearchBar } from './SearchBar';
import { SystemTable, type SystemColumn, type SystemRow } from './SystemTable';
import { TextLink } from './TextLink';

export interface WorkspaceListItem {
  id: number;
  name: string;
  /** `/system/workspaces/{id}` — a full page load, never an Inertia visit. */
  href: string;
  /** The `system_workspace_due` sentence with the date baked in, or null. */
  dueChip: string | null;
  plan: string;
  members: string;
  spaces: string;
  tasks: string;
  reasonLabel: string;
  /** The suspended/dangling remedy sentence, or null for a plain "nobody". */
  reasonHint: string | null;
  suspended: boolean;
  created: string;
  /** The Blade page's exact branch — see this file's own docblock. */
  verb: 'cancel' | 'schedule' | null;
  /** `system_workspace_schedule_body`, grace days/name/counts already baked in. */
  confirmBody: string;
  /** `system_workspace_schedule_confirm`, the name already baked in. */
  confirmTyped: string;
}

export interface WorkspacesViewLabels {
  colWorkspace: string;
  colPlan: string;
  colMembers: string;
  colSpaces: string;
  colTasks: string;
  colReason: string;
  colCreated: string;
  searchLabel: string;
  searchPlaceholder: string;
  go: string;
  /** `system_workspace_cancel` — "Stop the clock". */
  cancel: string;
  /** `system_workspace_schedule` — "Start the clock", reused as the dialog title/confirm. */
  schedule: string;
  dialogCancel: string;
  none: string;
  pagerPrevious: string;
  pagerNext: string;
}

export interface WorkspacesViewPager {
  showing: string;
  hasPrevious: boolean;
  hasNext: boolean;
}

export interface WorkspacesViewProps {
  workspaces: WorkspaceListItem[];
  /** `system_workspaces_lead`. */
  lead: string;
  /** `system_workspace_schedule_note`, shown inside the schedule dialog. */
  scheduleNote: string;
  search: string;
  maxSearch?: number;
  labels: WorkspacesViewLabels;
  pager: WorkspacesViewPager;

  onSearch: (term: string) => void;
  onOpenWorkspace: (href: string) => void;
  onSchedule: (id: number, typedName: string) => void;
  onCancel: (id: number) => void;
  onPreviousPage: () => void;
  onNextPage: () => void;
}

export function WorkspacesView(props: WorkspacesViewProps): React.ReactElement {
  const tokens = useTokens();
  // Which row's schedule dialog is open, or none. See the file's own docblock.
  const [openId, setOpenId] = useState<number | null>(null);
  const openItem = props.workspaces.find((item) => item.id === openId) ?? null;

  const styles = StyleSheet.create({
    root: {
      gap: 14,
    },
    stack: {
      gap: 4,
    },
    inline: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6,
    },
    muted: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.muted,
    },
    action: {
      gap: 8,
      alignItems: 'flex-start',
    },
  });

  const columns: SystemColumn[] = [
    { label: props.labels.colWorkspace, minWidth: 160 },
    { label: props.labels.colPlan, width: 90 },
    { label: props.labels.colMembers, align: 'right', width: 64 },
    { label: props.labels.colSpaces, align: 'right', width: 64 },
    { label: props.labels.colTasks, align: 'right', width: 64 },
    { label: props.labels.colReason, width: 200 },
    { label: props.labels.colCreated, width: 100 },
    { label: '', width: 150 },
  ];

  const rows: SystemRow[] = props.workspaces.map((item) => {
    // ⚠️ THE DUE CHIP GOES UNDER THE NAME, NOT BESIDE IT. Eight columns at
    // 1280px leave the name about 140px; "QA Winding Up Co · Deleting
    // 12/09/2026" on one line pushed the action column off the right edge.
    const nameCell = (
      <View style={styles.stack}>
        <TextLink label={item.name} onPress={() => props.onOpenWorkspace(item.href)} />
        {item.dueChip !== null && <Chip label={item.dueChip} />}
      </View>
    );

    const reasonCell = (
      <View style={styles.stack}>
        <Chip label={item.reasonLabel} muted={item.suspended} />
        {item.reasonHint !== null && <Hint>{item.reasonHint}</Hint>}
      </View>
    );

    const actionCell =
      item.verb === 'cancel' ? (
        <TextLink
          label={props.labels.cancel}
          onPress={() => props.onCancel(item.id)}
          testID={`system-workspace-cancel-${item.id}`}
        />
      ) : item.verb === 'schedule' ? (
        <View style={styles.action}>
          <Button
            label={props.labels.schedule}
            tone="danger"
            onPress={() => setOpenId(item.id)}
            testID={`system-workspace-schedule-open-${item.id}`}
          />
        </View>
      ) : null;

    return {
      key: item.id,
      testID: `system-workspace-row-${item.id}`,
      cells: [
        nameCell,
        <Text style={styles.muted}>{item.plan}</Text>,
        item.members,
        item.spaces,
        item.tasks,
        reasonCell,
        <Text style={styles.muted}>{item.created}</Text>,
        actionCell,
      ],
    };
  });

  const pagerProps = {
    showing: props.pager.showing,
    hasPrevious: props.pager.hasPrevious,
    hasNext: props.pager.hasNext,
    previousLabel: props.labels.pagerPrevious,
    nextLabel: props.labels.pagerNext,
    onPrevious: props.onPreviousPage,
    onNext: props.onNextPage,
  };

  return (
    <View style={styles.root}>
      <Hint>{props.lead}</Hint>

      <SearchBar
        label={props.labels.searchLabel}
        defaultValue={props.search}
        placeholder={props.labels.searchPlaceholder}
        goLabel={props.labels.go}
        maxLength={props.maxSearch}
        onSearch={props.onSearch}
        testID="system-workspaces-search"
      />

      <Pager {...pagerProps} testID="system-workspaces-pager" />

      <SystemTable
        columns={columns}
        rows={rows}
        emptyMessage={props.labels.none}
        accessibilityLabel={props.labels.colWorkspace}
        testID="system-workspaces-table"
      />
      {/* ⚠️ BELOW THE TABLE, NOT IN THE ROW. A panel drawn inside a 140px action cell
          stands 400px tall, overlaps the column beside it and reads as a broken
          row; one panel under the table, for whichever row opened it, is what the
          users list does and what a modal was standing in for. */}
      {openItem !== null && (
        <ConfirmPanel
          open
          title={props.labels.schedule}
          body={openItem.confirmBody}
          note={props.scheduleNote}
          typedLabel={openItem.confirmTyped}
          confirmLabel={props.labels.schedule}
          cancelLabel={props.labels.dialogCancel}
          danger
          onConfirm={(typed) => {
            setOpenId(null);
            props.onSchedule(openItem.id, typed);
          }}
          onCancel={() => setOpenId(null)}
          testID={`system-workspace-schedule-${openItem.id}`}
        />
      )}


      <Pager {...pagerProps} testID="system-workspaces-pager-foot" />
    </View>
  );
}
