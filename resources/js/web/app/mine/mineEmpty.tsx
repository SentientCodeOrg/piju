/**
 * The empty state under a Mine board, timeline or list: "Nothing here yet"
 * with Add a task, or "Nothing matches these filters" with Clear filters.
 * One builder, so the three hosts cannot disagree.
 */

import React from 'react';
import { router } from '@inertiajs/react';
import { EmptyState } from '@piju/ui/components/system/EmptyState';

import { openQuickAdd } from '../../chrome/quickAddStore';
import { t } from '../../t';
import { mineFilterKeeps } from './mineFilterKeeps';
import { mineFilterQuery } from './mineFilterQuery';
import type { MineFilters, MineProps } from './props';

/**
 * `App\Services\SpaceFilters::narrows()` ported — N8's fix. That class'
 * `narrows()` is `isActive() || search !== null`, and `isActive()` is
 * `set() !== []`, where `set()` (`SpaceFilters.php:468-490`) is every one of
 * TWELVE fields, filtered to non-null (`hideDone` counted only when `true`,
 * never `false`) — `assignee, creator, priority, label, hideDone, due,
 * created, modified, completed, space, workspace, field`. `fieldOp`/
 * `fieldValue`/`fieldType`/`fieldIds` are deliberately NOT in that list:
 * `set()`'s own comment says why — "the field and its value count ONCE
 * between them… listing both halves would make the button overstate every
 * board that uses fields." `search` is checked separately in `narrows()`
 * itself, never inside `set()` — "the search term is the reason a caller is
 * asking at all," `narrowsBeyond()`'s own docblock two lines down from
 * `narrows()`.
 *
 * Exported for its own test — the one PHP method this file has to keep in
 * step with by hand, since nothing generates this from the server's own
 * class.
 */
export function mineFiltersNarrow(filters: MineFilters): boolean {
  const active = [
    filters.assignee,
    filters.creator,
    filters.priority,
    filters.kind,
    filters.label,
    filters.hideDone && !filters.hideDoneByDefault ? true : null,
    filters.due,
    filters.created,
    filters.modified,
    filters.completed,
    filters.space,
    filters.workspace,
    filters.field,
  ].some((value) => value !== null);

  return active || filters.search !== null;
}

/** The state a clear keeps: the view, scope, sort and grouping, none of the narrowing. */
const KEPT = ['view', 'scope', 'sort', 'group'];

export function mineEmptyState(page: MineProps, icon: (glyph: string) => React.ReactNode): React.ReactElement {
  const narrowed = mineFiltersNarrow(page.filters) || page.filters.pinned === true || page.filters.held === true;

  // Everything here is done, and the list's default hides it: bring them back, the toolbar's `done=show`.
  if (!narrowed && page.hiddenDone === true) {
    return (
      <EmptyState
        icon={icon('fas fa-circle-check')}
        text={t('empty_all_done')}
        action={{ label: t('empty_show_completed'), onPress: () => router.visit(mineFilterQuery(window.location.pathname, { ...mineFilterKeeps(page), done: 'show' })) }}
        testID="mine-empty"
      />
    );
  }

  if (!narrowed) {
    return (
      <EmptyState
        icon={icon('fas fa-list-check')}
        text={t('empty_mine')}
        action={{ label: t('empty_add_task'), onPress: () => { openQuickAdd(); } }}
        testID="mine-empty"
      />
    );
  }

  const keeps = Object.fromEntries(Object.entries(mineFilterKeeps(page)).filter(([key]) => KEPT.includes(key)));

  return (
    <EmptyState
      icon={icon('fas fa-filter')}
      text={t('empty_filtered')}
      action={{ label: t('empty_clear_filters'), onPress: () => router.visit(mineFilterQuery(window.location.pathname, keeps)) }}
      testID="mine-empty"
    />
  );
}
