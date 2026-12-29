/**
 * System › Orphaned spaces: the board list, its search, and the trash
 * confirmation each recoverable row can open.
 *
 * ⚠️ TIER A. Draws with `@piju/ui` and the `/system` vocabulary
 * (`resources/js/ui/system/`, imported through its own `index.ts`) only — no
 * class names, no DOM, no translator. `resources/js/web/screens/System/
 * Spaces.tsx` is the container: it owns Inertia, the search URL and the POST
 * body, and hands this component finished sentences and callbacks. See
 * `../TrashView.tsx` for the pattern this follows and
 * dev-docs/2026-09-05-pijuapp-react-frontend.md §18 for the rule.
 *
 * ⚠️ EVERY ROW ALREADY KNOWS WHETHER IT CAN BE TRASHED. `canTrash` is
 * `!suspended`, decided server-side by `App\Services\OrphanedSpaces` — a
 * suspended board's people are coming back, and pruning it destroys work they
 * are about to reach for. This component draws no button at all on that row,
 * matching `spaces.blade.php`'s own `@unless ($suspended)`: the refusal lives
 * in the controller too, so a row with no button is not the only thing
 * standing between a superadmin and a board somebody is coming back to.
 *
 * ⚠️ THE CONFIRM PANEL OPENS UNDER ITS OWN ROW'S BUTTON, NOT AS A SHARED
 * MODAL. `openId` is local UI state naming at most one row at a time —
 * pressing a second row's button closes the first panel exactly as UIkit's
 * `uk-toggle` did, without two dialogs fighting over the document.
 */

import React, { useState } from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { Button, Chip, ConfirmPanel, Hint, Pager, SearchBar, SystemTable } from './index';
import type { SystemColumn, SystemRow } from './index';
import { useTokens } from '@piju/ui/tokens';

export interface SpacesBoardRow {
  id: number;
  name: string;
  archived: boolean;
  /** The "Archived" pill's own sentence, or null when the board is not archived. */
  archivedChip: string | null;
  workspace: string;
  /** Already formatted — see `App\Support\Formatter::number()`. */
  tasks: string;
  /** One of `App\Services\OrphanedSpaces::REASON_*`. */
  reason: string;
  reasonLabel: string;
  /** The remedy sentence for the two reasons that carry one, else null. */
  reasonHint: string | null;
  /** Already formatted — see `App\Support\Formatter::date()`. */
  created: string;
  suspended: boolean;
  canTrash: boolean;
  /** The dialog's own paragraph, tasks count already baked in. */
  confirmBody: string;
  /** "Type :name to confirm", with the name already in it. */
  confirmTyped: string;
}

export interface SpacesLabels {
  colSpace: string;
  colWorkspace: string;
  colTasks: string;
  colReason: string;
  colCreated: string;
  searchLabel: string;
  searchPlaceholder: string;
  go: string;
  trash: string;
  cancel: string;
  none: string;
  pagerPrevious: string;
  pagerNext: string;
}

/** The three facts `App\Services\System\Pager::props()` hands the widget. */
export interface SpacesPagerProps {
  showing: string;
  hasPrevious: boolean;
  hasNext: boolean;
}

export interface SpacesViewProps {
  boards: SpacesBoardRow[];
  /** "3 spaces" / "one space" / "nothing orphaned" — already chosen server-side. */
  matchedChip: string;
  search: string;
  lead: string;
  retentionNote: string;
  pager: SpacesPagerProps;
  labels: SpacesLabels;

  onSearch: (term: string) => void;
  /** `typedName` is whatever the reader typed into the confirm field, unchecked. */
  onTrash: (id: number, typedName: string) => void;
  onPrevious: () => void;
  onNext: () => void;
}

export function SpacesView(props: SpacesViewProps): React.ReactElement {
  const tokens = useTokens();
  // At most one row's confirm panel open at a time — see the file's own
  // docblock for why this is state the view owns rather than the container.
  const [openId, setOpenId] = useState<number | null>(null);
  const openBoard = props.boards.find((board) => board.id === openId) ?? null;

  const styles = StyleSheet.create({
    root: {
      gap: 16,
    },
    nameCell: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    nameText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
    mutedCell: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.muted,
    },
    reasonCell: {
      gap: 4,
      paddingBlock: 2,
    },
    actionsCell: {
      alignItems: 'flex-end',
      gap: 8,
    },
  });

  const columns: SystemColumn[] = [
    { label: props.labels.colSpace, flex: 1.6, minWidth: 150 },
    { label: props.labels.colWorkspace, flex: 1.2, minWidth: 130 },
    { label: props.labels.colTasks, align: 'right', width: 90 },
    { label: props.labels.colReason, flex: 1.4, minWidth: 150 },
    { label: props.labels.colCreated, nowrap: true, width: 130 },
    { label: '', width: 140 },
  ];

  const rows: SystemRow[] = props.boards.map((board) => {
    const nameCell = (
      <View style={styles.nameCell}>
        <Text style={styles.nameText}>{board.name}</Text>
        {board.archivedChip !== null && <Chip label={board.archivedChip} />}
      </View>
    );

    const reasonCell = (
      <View style={styles.reasonCell}>
        <Chip label={board.reasonLabel} muted={board.suspended} />
        {board.reasonHint !== null && <Hint>{board.reasonHint}</Hint>}
      </View>
    );

    const actionsCell = board.canTrash ? (
      <View style={styles.actionsCell}>
        <Button
          label={props.labels.trash}
          tone="danger"
          onPress={() => setOpenId(board.id)}
          testID={`system-space-trash-open-${board.id}`}
        />

      </View>
    ) : (
      ''
    );

    return {
      key: board.id,
      testID: `system-space-row-${board.id}`,
      cells: [
        nameCell,
        <Text style={styles.mutedCell}>{board.workspace}</Text>,
        board.tasks,
        reasonCell,
        <Text style={styles.mutedCell}>{board.created}</Text>,
        actionsCell,
      ],
    };
  });

  return (
    <View style={styles.root}>
      <Hint>{props.lead}</Hint>

      <SearchBar
        label={props.labels.searchLabel}
        defaultValue={props.search}
        placeholder={props.labels.searchPlaceholder}
        goLabel={props.labels.go}
        onSearch={props.onSearch}
        testID="system-spaces-search"
      />

      <Pager
        showing={props.pager.showing}
        hasPrevious={props.pager.hasPrevious}
        hasNext={props.pager.hasNext}
        previousLabel={props.labels.pagerPrevious}
        nextLabel={props.labels.pagerNext}
        onPrevious={props.onPrevious}
        onNext={props.onNext}
        testID="system-spaces-pager"
      />

      <SystemTable
        columns={columns}
        rows={rows}
        emptyMessage={props.labels.none}
        accessibilityLabel={props.labels.colSpace}
        testID="system-spaces-table"
      />
      {/* ⚠️ BELOW THE TABLE, NOT IN THE ROW. A panel drawn inside a 140px action cell
          stands 400px tall, overlaps the column beside it and reads as a broken
          row; one panel under the table, for whichever row opened it, is what the
          users list does and what a modal was standing in for. */}
      {openBoard !== null && (
        <ConfirmPanel
          open
          title={props.labels.trash}
          body={openBoard.confirmBody}
          note={props.retentionNote}
          typedLabel={openBoard.confirmTyped}
          confirmLabel={props.labels.trash}
          cancelLabel={props.labels.cancel}
          danger
          onConfirm={(typed) => {
            setOpenId(null);
            props.onTrash(openBoard.id, typed);
          }}
          onCancel={() => setOpenId(null)}
          testID={`system-space-trash-panel-${openBoard.id}`}
        />
      )}


      <Pager
        showing={props.pager.showing}
        hasPrevious={props.pager.hasPrevious}
        hasNext={props.pager.hasNext}
        previousLabel={props.labels.pagerPrevious}
        nextLabel={props.labels.pagerNext}
        onPrevious={props.onPrevious}
        onNext={props.onNext}
        testID="system-spaces-pager-foot"
      />
    </View>
  );
}
