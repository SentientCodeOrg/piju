/**
 * `/mine`'s sort picker — the Tier B host, stage 6 batch 4
 * (dev-docs/vanilla-maps/stage6-build-plan.md §6, Batch 4). Owns the wrapper
 * `<div>`, the anchor-click delegation, and the mapping from
 * `toolbarChrome`'s sort fields into `MineSortPanel.tsx` (Tier A, the
 * markup and the keyboard).
 *
 * ⚠️ THE WRAPPER NO LONGER GOES `display: contents` — toolbar-popovers plan
 * (dev-docs/2026-09-26-toolbar-popovers.md), decision A, step 2. It carries
 * `data-picker-anchor="tasks-sort-btn"` now and stays a real
 * `position: relative` box at every moment, open or shut, that its own panel
 * anchors under (`shared/mine.css`'s own "anchored popovers" block). §2.0's
 * "the wrapper stays Tier B" ruling is unchanged — only what CSS does with
 * the wrapper moved.
 *
 * ⚠️ `usePickerLinks()` IS CONSUMED, NEVER REWRITTEN — §2.0a. One
 * capture-phase listener on the wrapper turns a plain left click on any
 * descendant `<a href>` into a `preserveState`/`preserveScroll` Inertia
 * visit, and leaves every other gesture to the browser.
 *
 * ⚠️ THE PROP SHAPE IS NARROW, NOT `page={props}` — following
 * `SavedViewsPicker.tsx`'s own already-landed precedent (its own top
 * docblock: "a decision the contract left open"). Every field lives on
 * `toolbarChrome` regardless of which view is on screen, so the lead's
 * assembly step is a plain destructure: `<SortPicker
 * sortRows={props.toolbarChrome.sortRows}
 * sortAdd={props.toolbarChrome.sortAdd}
 * sortClearHref={props.toolbarChrome.sortClearHref}
 * sortsCountLabel={props.toolbarChrome.sortsCountLabel}
 * labels={props.toolbarChrome.labels} icon={icon} />`. No `sort: MineSort`
 * prop — `sortRows.length` already answers everything `sort.sorts.length`
 * would (`MineScreen::toolbarChrome()` builds `sortRows` by iterating
 * `$sort->sorts` one for one), and re-deriving the same count from a second
 * field is how two counts come to disagree.
 *
 * ⚠️ EIGHT WORDS THIS PANEL NEEDS. `sort`, `sort_manual` and `close_panel`
 * are (by coincidence, not design — a sub-tasks menu and the card-details
 * panel already needed them) the only three that live in the `js` group
 * `t()` reads (`resources/js/web/t.ts`); `sorts_count`, `clear_sorts`,
 * `add_sort`, `remove_sort`, `move_sort_up` and `move_sort_down` are
 * ROOT-scope only, invisible to `t()`/`tChoice()` — a direct call for any of
 * the six would answer the bare key and fail `BrowserTranslationsTest.php`'s
 * own scan besides (that file's own docblock: it cannot tell a comment from
 * code either, so say what a call would do here rather than spelling out
 * how one is written).
 *
 * `MineScreen::toolbarChrome()` now resolves all six server-side —
 * `toolbarChrome.labels` (`MineToolbarLabels`) for five of them,
 * `toolbarChrome.sortsCountLabel` for the sixth, since that one is not a
 * static word but `trans_choice('app.sorts_count', $sortCount)` run against
 * THIS response's own count (stage 6 fix round, `6c04441d`) — the way
 * `savedViewsChrome()` already resolves its own nineteen sentences. This
 * file reads both off its own props rather than a literal or a `tChoice`
 * call; see `sort-menu.blade.php:103-106`'s own `$sortLabel` for the exact
 * two-branch rule `label` below reproduces.
 */

import React from 'react';
import { router } from '@inertiajs/react';

import { MineSortPanel, type MineSortPanelAddOption, type MineSortPanelRow } from '@piju/ui/components/app/mine/MineSortPanel';
import { t } from '../../t';
import { usePickerLinks } from './usePickerLinks';
import { armSortDrag } from './sortDrag';
import type { MineToolbarLabels, MineToolbarSortAddOption, MineToolbarSortRow } from './props';

export interface SortPickerProps {
  sortRows: readonly MineToolbarSortRow[];
  sortAdd: readonly MineToolbarSortAddOption[];
  /** Absent when nothing is sorted — `sort-menu.blade.php:123`'s own gate. */
  sortClearHref?: string;
  /**
   * `trans_choice('app.sorts_count', $sortCount)`, resolved server-side
   * against THIS response's own count (`MineToolbarChrome.sortsCountLabel`).
   * Read only while `sortRows` is non-empty — see `sort-menu.blade.php:
   * 103-106`'s own `$sortLabel` and this file's own top docblock.
   */
  sortsCountLabel: string;
  /** The stage 6 fix round's labels object — `addSort`/`clearSorts`/`removeSort`/`moveSortUp`/`moveSortDown` are this panel's own five. */
  labels: MineToolbarLabels;
  icon: (glyph: string) => React.ReactNode;
}

export function SortPicker(props: SortPickerProps): React.ReactElement {
  const pickerLinks = usePickerLinks();
  const wrapper = (node: HTMLDivElement | null): void => {
    pickerLinks(node);
    if (node !== null) {
      void armSortDrag(node, (href) => router.visit(href, { preserveState: true, preserveScroll: true }));
    }
  };
  const count = props.sortRows.length;

  // `sort-menu.blade.php:103-106`'s own `$sortLabel`: "Sort" with nothing
  // sorted, else the server's own resolved choice string ("2 sorts") —
  // `toolbarChrome.sortsCountLabel`. Never `tChoice('sorts_count', count)`
  // here: `sorts_count` is root-scope, invisible to the browser translator,
  // and that call used to surface the bare key — see this file's own top
  // docblock.
  const label = count === 0 ? t('sort') : props.sortsCountLabel;

  const rows: MineSortPanelRow[] = props.sortRows.map((row) => ({
    key: row.key,
    name: row.name,
    icon: row.icon,
    dirLabel: row.dirLabel,
    dirHref: row.dirHref,
    upHref: row.upHref,
    downHref: row.downHref,
    dropHref: row.dropHref,
  }));

  const addOptions: MineSortPanelAddOption[] = props.sortAdd.map((option) => ({
    key: option.key,
    name: option.name,
    icon: option.icon,
    href: option.href,
  }));

  return (
    <div ref={wrapper} className="tasks-picker tasks-sort-menu" data-picker-anchor="tasks-sort-btn">
      <MineSortPanel
        label={label}
        // sort-menu.blade.php:139 — the panel head's own title is the bare
        // word, UNCONDITIONALLY, never the count-bearing `label` above.
        title={t('sort')}
        rows={rows}
        addOptions={addOptions}
        clearHref={props.sortClearHref}
        clearLabel={props.labels.clearSorts}
        // `sort-menu.blade.php` draws no ✕ of its own — `toolbar-picker.js`
        // injects one at runtime for every panel, which the Inertia host
        // never loads. §1.3 row 4 gives every picker a real one instead —
        // `SavedViewsPicker.tsx:77` reads the same `close_panel` key for
        // its own close ✕, and this one genuinely is in the `js` group.
        closeLabel={t('close_panel')}
        manualLabel={t('sort_manual')}
        addCaption={props.labels.addSort}
        removeLabel={props.labels.removeSort}
        moveUpLabel={props.labels.moveSortUp}
        moveDownLabel={props.labels.moveSortDown}
        reorderLabel={props.labels.reorderSort}
        icon={props.icon}
        testID="mine-picker-sort"
      />
    </div>
  );
}
