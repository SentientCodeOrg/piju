/**
 * System › Users' body: the search bar, the pager (twice), and the table of
 * every account in the product.
 *
 * ⚠️ TIER A. Draws with `@piju/ui` primitives and the shared `/system`
 * vocabulary — `SystemTable`, `Pager`, `SearchBar`, `RowMenu`, `Chip`,
 * `ConfirmPanel` — and reads colours from `useTokens()`. The app bar, the
 * masthead's account count, and the transport (`router.get`/`router.post`,
 * the CSRF token) stay in the container,
 * `resources/js/web/screens/System/Users.tsx`. See
 * `dev-docs/2026-09-05-pijuapp-react-frontend.md` §13/§18 for the split this
 * follows, and `TrashView.tsx` for the worked example it was lifted from.
 *
 * ⚠️ EVERY STRING ARRIVES TRANSLATED AND ALREADY FORMATTED.
 * `SystemUsersController::show()` builds `created`, `lastLogin`, `workspaces`,
 * `tier.label`, `stateLabel` and every label with `App\Support\Formatter` and
 * `__()` — this component prints what it is given and formats nothing, the
 * rule `docs/handbook/frontend/react.md` states for every `/system`
 * screen. There is no translator import here and there must never be one.
 *
 * ⚠️ NEITHER VERB IS OFFERED AGAINST YOURSELF. `person.verbs` is `null` for
 * the signed-in superadmin's own row — the controller's `refusalFor()` would
 * say no to both anyway; this only stops drawing a button whose answer always
 * is.
 *
 * ⚠️ ONE `ConfirmPanel`, NOT ONE PER ROW. The Blade page opened a UIkit modal
 * per row, layered over the table; Tier A has no modal and no portal target
 * (see `ConfirmPanel`'s own docblock), so this component keeps at most one
 * row's id open at a time and draws a single panel under the table for
 * whichever row that is — a superadmin can only be typing one address into
 * one dialog at once regardless of how the confirmation is drawn.
 *
 * ⚠️ THE ROW'S VERBS LIVE IN A ⋯ MENU, NOT IN THE CELL. Drawn in the cell they
 * were a stacked link and button that made every row two lines tall — see
 * `RowMenu`'s own docblock for what was tried before it. At most one is open,
 * the same way at most one `ConfirmPanel` is.
 *
 * ⚠️ AND WHICH ONE IS OPEN IS THE CONTAINER'S STATE, NOT THIS FILE'S, unlike
 * the delete dialog beside it. Closing a menu when the reader presses
 * somewhere else on the page means listening on the document, which is the
 * web's business and not Tier A's — so `openMenuId` arrives as a prop and the
 * two callbacks go back out. `resources/js/web/screens/System/Users.tsx` holds
 * the number and owns the outside press; a native screen would hold it in
 * whatever a sheet dismisses through there. The delete dialog stays local
 * because nothing outside this component can dismiss it: it is confirmed or
 * cancelled by its own two buttons.
 *
 * ⚠️ THE COLUMNS ARRIVE FROM THE CONTROLLER, THE LAYOUT DOES NOT. A column's
 * heading, its sort URL and which way it is sorted are the server's — it is
 * the one that can answer a re-query — while the width, the weight and the
 * alignment are this file's, in `LAYOUT` below. A controller that had to
 * choose pixel widths would be deciding what a phone looks like.
 *
 * ⚠️ A NAME IS A CALLBACK, NOT AN `<a>`. Tier A renders no HTML elements at
 * all, so the link to `/system/users/{id}` is `TextLink.onPress` calling
 * `onOpenPerson(person.href)` — the container turns that into
 * `window.location.assign(href)`, a full page load, because the destination
 * may still be a Blade page while the four batches porting `/system` run in
 * parallel.
 */

import React, { useState } from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Chip } from './Chip';
import { ConfirmPanel } from './ConfirmPanel';
import { Pager } from './Pager';
import { RowMenu, type RowMenuItem } from './RowMenu';
import { SearchBar } from './SearchBar';
import { SystemTable, type SystemColumn, type SystemRow } from './SystemTable';
import { TextLink } from './TextLink';

export interface UsersViewPerson {
  id: number;
  href: string;
  name: string;
  superadmin: boolean;
  isMe: boolean;
  email: string;
  created: string;
  lastLogin: string;
  workspaces: string;
  tier: { label: string; chip: boolean };
  active: boolean;
  stateLabel: string;
  verbs: null | {
    suspendLabel: string;
    delete: null | { body: string; note: string; typedLabel: string };
  };
}

export interface UsersViewLabels {
  searchLabel: string;
  searchPlaceholder: string;
  go: string;
  delete: string;
  rowMenu: string;
  dialogCancel: string;
  none: string;
  you: string;
  superadmin: string;
  pagerPrevious: string;
  pagerNext: string;
  emptyTable: string;
}

/** One heading as the controller sends it: the word, the request that re-sorts by it, and which way it is sorted now. */
export interface UsersViewColumn {
  key: string;
  label: string;
  sortUrl: string;
  sort: 'asc' | 'desc' | null;
}

/**
 * What each column is worth in width — see `SystemTable`'s docblock on why a
 * column's size can never come from the text inside it.
 */
const LAYOUT: Record<string, Pick<SystemColumn, 'flex' | 'minWidth' | 'width' | 'align' | 'nowrap'>> = {
  name: { flex: 2.2, minWidth: 150 },
  email: { flex: 2.6, minWidth: 180 },
  created: { flex: 1.1, minWidth: 96, nowrap: true },
  last_login: { flex: 1.3, minWidth: 130, nowrap: true },
  workspaces: { width: 100, align: 'right' },
  tier: { flex: 1, minWidth: 90 },
  state: { flex: 1, minWidth: 96 },
};

export interface UsersViewProps {
  people: UsersViewPerson[];
  columns: UsersViewColumn[];
  search: string;
  /** Whose ⋯ menu is open, if any — see this file's own docblock on why the container holds it. */
  openMenuId: number | null;
  pager: {
    showing: string;
    hasPrevious: boolean;
    hasNext: boolean;
  };
  labels: UsersViewLabels;

  onSearch: (term: string) => void;
  onPreviousPage: () => void;
  onNextPage: () => void;
  onOpenPerson: (href: string) => void;
  /** A heading press — the whole re-query, built by the controller. */
  onSort: (sortUrl: string) => void;
  onOpenMenu: (id: number) => void;
  onCloseMenu: () => void;
  onSuspend: (id: number) => void;
  onDelete: (id: number, typed: string) => void;
}

export function UsersView(props: UsersViewProps): React.ReactElement {
  const tokens = useTokens();
  const [openDeleteId, setOpenDeleteId] = useState<number | null>(null);

  const styles = StyleSheet.create({
    root: {
      gap: 16,
    },
    personCell: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6,
    },
    mutedInline: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
    },
    // ⚠️ A ⋯ AND NOTHING ELSE. Two verbs drawn in the cell needed 220px side
    // by side — which pushed the last column past the right edge at 1280px,
    // behind a horizontal scroll nothing hinted at — and stacked they made
    // every row two lines tall. See `RowMenu`.
    actionsCell: {
      alignItems: 'flex-end',
    },
  });

  const openPerson = props.people.find((person) => person.id === openDeleteId) ?? null;

  const rows: SystemRow[] = props.people.map((person, index) => {
    const verbs = person.verbs;

    // ⚠️ THE LAST TWO ROWS OPEN UPWARDS. The table scrolls sideways, so it
    // clips anything hanging below its own last row — see `RowMenu`.
    const dropUp = props.people.length > 3 && index >= props.people.length - 2;

    const items: RowMenuItem[] = [];

    if (verbs !== null) {
      items.push({
        key: 'suspend',
        label: verbs.suspendLabel,
        onPress: () => props.onSuspend(person.id),
        testID: `system-user-suspend-${person.id}`,
      });

      if (verbs.delete !== null) {
        items.push({
          key: 'delete',
          label: props.labels.delete,
          danger: true,
          onPress: () => setOpenDeleteId(person.id),
          testID: `system-user-delete-open-${person.id}`,
        });
      }
    }

    return {
      key: person.id,
      testID: `system-user-row-${person.id}`,
      // ⚠️ THE ROW RISES, NOT THE MENU. Every row is its own stacking context
      // — see `SystemTable`'s docblock — so an open menu is painted over by
      // the row below it unless the row it belongs to is raised.
      raised: props.openMenuId === person.id,
      cells: [
        <View key="person" style={styles.personCell}>
          <TextLink label={person.name} onPress={() => props.onOpenPerson(person.href)} />
          {person.superadmin && <Chip label={props.labels.superadmin} />}
          {person.isMe && <Text style={styles.mutedInline}>{props.labels.you}</Text>}
        </View>,
        person.email,
        person.created,
        person.lastLogin,
        person.workspaces,
        person.tier.chip ? <Chip key="tier" label={person.tier.label} /> : person.tier.label,
        person.active ? person.stateLabel : <Chip key="state" label={person.stateLabel} />,
        items.length === 0 ? (
          ''
        ) : (
          <View key="actions" style={styles.actionsCell}>
            <RowMenu
              label={props.labels.rowMenu}
              items={items}
              open={props.openMenuId === person.id}
              dropUp={dropUp}
              onOpen={() => props.onOpenMenu(person.id)}
              onClose={props.onCloseMenu}
              testID={`system-user-menu-${person.id}`}
            />
          </View>
        ),
      ],
    };
  });

  const columns: SystemColumn[] = [
    ...props.columns.map((column) => ({
      ...(LAYOUT[column.key] ?? {}),
      label: column.label,
      sort: column.sort,
      onPress: () => props.onSort(column.sortUrl),
      testID: `system-users-sort-${column.key}`,
    })),
    // The ⋯ column: no heading, and nothing to sort by.
    { label: '', width: 56 },
  ];

  return (
    <View style={styles.root}>
      <SearchBar
        label={props.labels.searchLabel}
        defaultValue={props.search}
        placeholder={props.labels.searchPlaceholder}
        goLabel={props.labels.go}
        onSearch={props.onSearch}
        testID="system-users-search"
      />

      <Pager
        showing={props.pager.showing}
        hasPrevious={props.pager.hasPrevious}
        hasNext={props.pager.hasNext}
        previousLabel={props.labels.pagerPrevious}
        nextLabel={props.labels.pagerNext}
        onPrevious={props.onPreviousPage}
        onNext={props.onNextPage}
        testID="system-users-pager"
      />

      <SystemTable
        accessibilityLabel={props.columns[0]?.label}
        testID="system-users-table"
        columns={columns}
        rows={rows}
        emptyMessage={props.labels.emptyTable}
      />

      {/* ⚠️ ONE PANEL FOR WHICHEVER ROW OPENED IT — see the file's own docblock. */}
      {openPerson !== null && openPerson.verbs !== null && openPerson.verbs.delete !== null && (
        <ConfirmPanel
          open
          title={props.labels.delete}
          body={openPerson.verbs.delete.body}
          note={openPerson.verbs.delete.note}
          typedLabel={openPerson.verbs.delete.typedLabel}
          confirmLabel={props.labels.delete}
          cancelLabel={props.labels.dialogCancel}
          danger
          onConfirm={(typed) => {
            props.onDelete(openPerson.id, typed);
            setOpenDeleteId(null);
          }}
          onCancel={() => setOpenDeleteId(null)}
          testID={`system-user-delete-${openPerson.id}`}
        />
      )}

      <Pager
        showing={props.pager.showing}
        hasPrevious={props.pager.hasPrevious}
        hasNext={props.pager.hasNext}
        previousLabel={props.labels.pagerPrevious}
        nextLabel={props.labels.pagerNext}
        onPrevious={props.onPreviousPage}
        onNext={props.onNextPage}
        testID="system-users-pager-foot"
      />
    </View>
  );
}
