/**
 * The record's three selects — board, kind, window — reproduced from
 * `activity.blade.php`'s `<form class="tasks-activity-filters" method="get">`
 * minus the form itself: a change here is a visit, the way `activity.js`'s
 * `liveFilters()` already made every one of these selects behave once loaded,
 * and there is no no-JS fallback left to keep, because there is no page
 * without JS on this screen at all. Tier B, not Tier A: a real `<select
 * className="uk-select">` is the product's own control, and `@piju/ui` has no
 * select primitive yet — the checkpoint question this leaves open for a later
 * page that wants one.
 *
 * ⚠️ EVERY OPTION'S `href` IS ALREADY THE ANSWER. `App\Services\ActivityScreen`
 * built each one as "the form with this value changed and every other field as
 * it is" — see the props contract's own "Option hrefs" section — so this
 * component never composes a query string; `onChange` only looks the chosen
 * option up by its `value` and hands `onVisit` the `href` that was already
 * sitting on it.
 *
 * ⚠️ THE DELETED STYLESHEET'S NUMBERS LIVE HERE NOW, INLINE.
 * `resources/css/app-activity.css` is the one sheet the flip deletes (work-
 * surfaces §4.2); `.tasks-activity-filters`, `.tasks-activity-filter`, its
 * `.uk-select` and the 640px rule are reproduced as plain style objects
 * because there is no stylesheet left for the classes to mean anything —
 * `uk-select`/`uk-form-label`/`uk-text-muted` still ride along on the markup
 * for parity with the Blade form, but nothing here depends on them being
 * styled by anyone else.
 *
 * ⚠️ A NULL-LABELLED GROUP DRAWS FLAT, WITH NO `<optgroup>` — the contract's
 * own rule for `ActivityGroup.label`, restating `Workspaces::several()`:
 * everybody in exactly one workspace sees one flat list, and only a reader in
 * several sees the boards grouped by which workspace they belong to.
 */

import React, { useEffect, useState } from 'react';

import type { ActivityFilters as ActivityFiltersShape, ActivityOption } from '@piju/ui/components/app/index';

export interface ActivityFiltersProps {
  filters: ActivityFiltersShape;
  onVisit: (href: string) => void;
}

const NARROW_QUERY = '(max-width: 640px)';

function readNarrow(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;

  return window.matchMedia(NARROW_QUERY).matches;
}

/** `window.matchMedia('(max-width: 640px)')`, the deleted sheet's own breakpoint — see `Host.tsx`'s identical reading. */
function useNarrow(): boolean {
  const [narrow, setNarrow] = useState<boolean>(readNarrow);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

    const mql = window.matchMedia(NARROW_QUERY);
    setNarrow(mql.matches);

    const onChange = (event: MediaQueryListEvent): void => setNarrow(event.matches);
    mql.addEventListener('change', onChange);

    return () => mql.removeEventListener('change', onChange);
  }, []);

  return narrow;
}

function pick(options: ActivityOption[], value: string): ActivityOption | undefined {
  return options.find((option) => option.value === value);
}

export function ActivityFilters({ filters, onVisit }: ActivityFiltersProps): React.ReactElement {
  const narrow = useNarrow();

  const cardStyle: React.CSSProperties = {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    gap: '10px 14px',
    padding: '12px 14px',
    background: 'var(--surface)',
    border: '1px solid var(--line)',
    borderRadius: 12,
    boxShadow: 'var(--shadow-sm)',
  };

  const fieldStyle: React.CSSProperties = narrow
    ? { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, flex: '1 1 140px' }
    : { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 160 };

  // ⚠️ 40, NOT THE DELETED SHEET'S 34. `.tasks-activity-filter .uk-select
  // { height: 34px }` never applied on the Blade page: UIkit's own
  // `.uk-select:not([multiple]):not([size])` is more specific and holds 40px,
  // which is what the Blade page measured (a 91px card to this file's 85 at
  // 34). The number the page actually drew is the one kept.
  const selectStyle: React.CSSProperties = { height: 40, fontSize: '.875rem' };

  const boardOptions: ActivityOption[] =
    filters.board === null ? [] : [filters.board.all, ...filters.board.groups.flatMap((group) => group.options)];

  const onChangeBoard = (event: React.ChangeEvent<HTMLSelectElement>): void => {
    const option = pick(boardOptions, event.target.value);

    if (option !== undefined) onVisit(option.href);
  };

  const onChangeKind = (event: React.ChangeEvent<HTMLSelectElement>): void => {
    const option = pick(filters.kind.options, event.target.value);

    if (option !== undefined) onVisit(option.href);
  };

  const onChangeWindow = (event: React.ChangeEvent<HTMLSelectElement>): void => {
    const option = pick(filters.window.options, event.target.value);

    if (option !== undefined) onVisit(option.href);
  };

  return (
    <div className="tasks-activity-filters" style={cardStyle} data-testid="activity-filters">
      {filters.board !== null && (
        <label className="tasks-activity-filter" style={fieldStyle}>
          <span className="uk-form-label uk-text-muted">{filters.board.label}</span>
          <select
            className="uk-select"
            style={selectStyle}
            value={filters.board.value}
            onChange={onChangeBoard}
            data-testid="activity-filter-board"
          >
            <option value={filters.board.all.value}>{filters.board.all.label}</option>
            {filters.board.groups.map((group, index) =>
              group.label === null ? (
                group.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))
              ) : (
                <optgroup key={`${group.label}-${index}`} label={group.label}>
                  {group.options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </optgroup>
              )
            )}
          </select>
        </label>
      )}

      <label className="tasks-activity-filter" style={fieldStyle}>
        <span className="uk-form-label uk-text-muted">{filters.kind.label}</span>
        <select
          className="uk-select"
          style={selectStyle}
          value={filters.kind.value}
          onChange={onChangeKind}
          data-testid="activity-filter-kind"
        >
          {filters.kind.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      <label className="tasks-activity-filter" style={fieldStyle}>
        <span className="uk-form-label uk-text-muted">{filters.window.label}</span>
        <select
          className="uk-select"
          style={selectStyle}
          value={filters.window.value}
          onChange={onChangeWindow}
          data-testid="activity-filter-window"
        >
          {filters.window.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
