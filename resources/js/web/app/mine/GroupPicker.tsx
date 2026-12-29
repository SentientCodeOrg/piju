/**
 * `/mine`'s grouping picker — the Tier B host, stage 6 batch 4
 * (dev-docs/vanilla-maps/stage6-build-plan.md §6, Batch 4). Owns the wrapper
 * `<div>`, the anchor-click delegation, and the mapping from
 * `toolbarChrome.groupOptions` into `MineGroupPanel.tsx` (Tier A — the
 * markup and the roving keyboard).
 *
 * ⚠️ RENDERS NOTHING ON THE CALENDAR/TIMELINE — `my-tasks.blade.php:338`'s
 * own `@if (in_array($view, ['list', 'board'], true))`.
 *
 * ⚠️ `MineScreen::toolbarChrome()` DOES NOT ALREADY ANSWER IT — THIS FILE'S
 * OWN EARLIER CLAIM HERE WAS WRONG, CHECKED AND CORRECTED, NOT ASSUMED.
 * `groupOptions` never arrives `[]` off list/board: `MyTasksController.php`'s
 * own `groupOptions` (`TaskGrouping::withFields(TaskGrouping::MINE_OPTIONS,
 * $canonicalIds)`) is computed once, unconditionally, with no `$view` check
 * at all; `MineWire`'s `COMMON_KEYS` (it lists `'groupOptions'`) plus
 * `commonProps()`'s own `foreach (self::COMMON_KEYS as $key) { $payload[$key]
 * = $data[$key] ?? null; }` copy that SAME value onto every view's payload,
 * `commonProps()` itself never gated on `$view` either; and
 * `MineScreen::toolbarChrome()`'s own `groupRows` loop
 * (`foreach (($payload['groupOptions'] ?? []) as $key) { … }`) has no `view`
 * check of its own. So `toolbarChrome.groupOptions` is the identical
 * non-empty list on every view, and an empty-array check alone never fires
 * off list/board. `view` below is therefore a required prop, read from the
 * same page data Blade's own `@if` reads, and the gate tests it directly
 * rather than trusting an emptiness that never happens.
 *
 * `Mine.tsx` (the lead's assembly) mounts all four pickers unconditionally
 * (`pickers={<><SavedViewsPicker/><FilterPicker/><SortPicker/><GroupPicker/
 * ></>}`), so this check has to live HERE — returning `null` before the
 * wrapper `<div>` even renders, exactly as Blade omits the whole `@include`
 * rather than drawing an empty picker.
 *
 * ⚠️ THE WRAPPER CARRIES `data-picker-anchor="tasks-group-btn"` NOW — see
 * `SortPicker.tsx`'s own top docblock on the toolbar-popovers plan's decision
 * A, step 2; the same ruling applies here.
 *
 * ⚠️ THE PROP SHAPE IS NARROW, NOT `page={props}` — `SavedViewsPicker.tsx`'s
 * own already-landed precedent. `groupOptions`/`groupClearHref`/`labels` are
 * on `toolbarChrome` regardless of view; `view` is the page's own top-level
 * discriminant (`MineCommonProps.view`), not a `toolbarChrome` field —
 * `<GroupPicker groupOptions={props.toolbarChrome.groupOptions}
 * groupClearHref={props.toolbarChrome.groupClearHref} view={props.view}
 * labels={props.toolbarChrome.labels} icon={icon} />`. No
 * `grouping: MineGrouping` prop — `isCurrent` on each row already answers
 * which one is in force, and `groupClearHref`'s own presence already answers
 * whether sections are (`MineScreen.php:1099-1101`: present exactly when NOT
 * sections).
 *
 * ⚠️ TWO WORDS THIS FILE ONCE COULD NOT RESOLVE ITSELF, NOW SERVER-SIDE.
 * `group` (`app.group`, "Group" — the panel head's own title always, and the
 * trigger's own label while sections are in force) and `clear_grouping`
 * (`app.clear_grouping`, "Back to sections") are ROOT-scope keys in
 * `lang/{en,it,es}/app.php`, absent from the `js` group `t()` reads
 * (`resources/js/web/t.ts`) — a direct `t()` call would answer the bare key,
 * and fail `BrowserTranslationsTest.php`'s own scan besides.
 * `MineScreen::toolbarChrome()` now resolves both into `toolbarChrome.labels`
 * (`MineToolbarLabels`, stage 6 fix round `6c04441d`), the way
 * `savedViewsChrome()` already resolves its own nineteen sentences, and this
 * file reads `props.labels.group`/`props.labels.clearGrouping` rather than a
 * literal. `close_panel` is the one word this panel needs that genuinely is
 * in the `js` group (by coincidence, shared with `MineBoardDetails`'s
 * card-details panel), and is still read through `t()` directly.
 */

import React from 'react';

import { MineGroupPanel, type MineGroupPanelOption } from '@piju/ui/components/app/mine/MineGroupPanel';
import { t } from '../../t';
import { usePickerLinks } from './usePickerLinks';
import type { MineToolbarGroupOption, MineToolbarLabels, MineView } from './props';

/** A generic grouping glyph, for the one defensive case `options` names no current row at all — never reached in practice, since `grouping.key` always matches one. */
const FALLBACK_ICON = 'fas fa-layer-group';

export interface GroupPickerProps {
  /**
   * ⚠️ NOT ALREADY `[]` OFF LIST/BOARD — see this file's own top docblock,
   * corrected there. The wire never actually empties this on
   * calendar/timeline, which is why `view` below exists.
   */
  groupOptions: readonly MineToolbarGroupOption[];
  /** Absent while sections are in force — `group-menu.blade.php:94`'s own `@unless`. */
  groupClearHref?: string;
  /**
   * Which of the four board-shaped screens this is —
   * `my-tasks.blade.php:338`'s own gate. `groupOptions` alone cannot answer
   * it (see that field's own docblock), so this is what decides whether the
   * picker draws at all.
   */
  view: MineView;
  /** The stage 6 fix round's labels object — `group`/`clearGrouping` are this panel's own two. */
  labels: MineToolbarLabels;
  icon: (glyph: string) => React.ReactNode;
}

export function GroupPicker(props: GroupPickerProps): React.ReactElement | null {
  const wrapper = usePickerLinks();

  // my-tasks.blade.php:338's own @if — see `groupOptions`'s and `view`'s own
  // docblocks on `GroupPickerProps` for why `view`, not the option list's
  // own length, is what has to decide this.
  if (props.groupOptions.length === 0 || (props.view !== 'list' && props.view !== 'board')) {
    return null;
  }

  const current = props.groupOptions.find((option) => option.isCurrent);
  const isSection = props.groupClearHref === undefined;

  // `group-menu.blade.php:74`'s own `$groupLabel`: the generic word while
  // sections are in force, else the current option's own already-resolved
  // name — never re-translated here.
  const label = isSection ? props.labels.group : (current?.name ?? props.labels.group);
  const triggerIcon = current?.icon ?? FALLBACK_ICON;

  const options: MineGroupPanelOption[] = props.groupOptions.map((option) => ({
    key: option.key,
    name: option.name,
    icon: option.icon,
    href: option.href,
    isCurrent: option.isCurrent,
  }));

  return (
    <div ref={wrapper} className="tasks-picker tasks-group-menu" data-picker-anchor="tasks-group-btn">
      <MineGroupPanel
        label={label}
        triggerIcon={triggerIcon}
        title={props.labels.group}
        options={options}
        clearHref={props.groupClearHref}
        clearLabel={props.labels.clearGrouping}
        closeLabel={t('close_panel')}
        icon={props.icon}
        testID="mine-picker-group"
      />
    </div>
  );
}
