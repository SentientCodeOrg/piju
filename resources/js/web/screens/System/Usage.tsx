/**
 * System › Usage: how the instance is using the product, and each person's
 * share of it — the container half.
 *
 * ⚠️ THIS IS THE CONTAINER, NOT THE SCREEN. The product totals, the workspace
 * line, the privacy note, the spaces/work/files cards, the heaviest-files
 * table and the sortable people table are
 * `../../../ui/system/UsageView`, a Tier A component that takes props and
 * callbacks and knows nothing below. See
 * `dev-docs/2026-09-05-pijuapp-react-frontend.md` §18 and `Nonprofits.tsx`
 * for the container/view rule this file follows.
 *
 * ⚠️ THE WORKSPACE/TIER/SEARCH PICKER IS DRAWN HERE, NOT IN THE VIEW — real
 * DOM, class for class with `usage-body.blade.php`'s own
 * `<form class="tasks-usage-pick">` (Tier A may not draw a `<select>`,
 * `<form>` or `<input type="search">` — see `Audit.tsx` for the same rule
 * applied to a single filter `<select>`) — but handed across as `UsageView`'s
 * `picker` prop rather than drawn above it, so it lands between the
 * busiest-workspaces table and the workspace line, exactly where the Blade
 * form sat. Drawing it above the view instead reads as the picker's
 * workspace governing the seven product cards under it, which it never has —
 * see `UsageView`'s own docblock for the Blade ⚠️ this follows.
 *
 * ⚠️ AND IT REPLACES TOM SELECT WITH A DEBOUNCED FETCH, NOT WITH NOTHING.
 * Blade enhanced the workspace `<select>` with Tom Select
 * (`resources/js/app/workspace-select.js`, deleted by the settings-dialog
 * flip), which ran at document load and would not have touched a
 * React-drawn element — mounting it here would mean handing
 * a DOM node Tom Select rebuilds out from under React, which is a guaranteed
 * "removeChild on a node that is not a child" the moment this screen
 * re-renders. Instead, typing into the search box debounces 250ms and asks
 * `GET /system/workspaces/picker` (the same JSON `UsageController::
 * workspaces()` always answered) for a fresh set of options, which replace
 * the `<select>`'s own — EXCEPT the workspace actually being reported on,
 * which is put back at the head (under its existing label) whenever the
 * refill drops it. `UsageController::show()` does the same thing to the
 * list it sends on the very first load, for the reason its own comment
 * gives: a controlled `<select>` whose value matches no option draws empty,
 * and the next submit would silently move the report to whatever the
 * browser drew selected instead. Choosing an option,
 * changing the tier, pressing Enter in the search box, or pressing Go all do
 * what the plain `<form method="GET">` fallback always did: a full
 * `router.get` back to this same screen, carrying `workspace`, `tier` and `q`
 * and nothing else — a fresh selection resets the sort, exactly as the Blade
 * form did.
 *
 * ⚠️ `UsageController::show()` ALREADY BUILT THE VIEW'S OWN SHAPE. `product`,
 * `spaces`, `work`, `files`, `people.totals` and `people.columns` arrive
 * pre-translated and pre-formatted and pass straight through; only the
 * per-row person disc and the per-file glyph need a DOM node built here (Tier
 * A cannot draw either) before reaching the view — see `disc()` and the
 * `heaviest` mapping below.
 *
 * ⚠️ A PERSON'S DISC IS BUILT ELEMENT FOR ELEMENT WITH
 * `app/partials/person-disc.blade.php`, so `resources/css/app.css` styles it
 * identically: `.tasks-person.tasks-person--sm.is-assignee`, `is-photo` only
 * when there is a photo, the image under the letters rather than instead of
 * them. The two letters and the photo URL both travel from the controller
 * (`PersonInitials::of()`, `AvatarService::urlFor()`), never recomputed here.
 *
 * ⚠️ A SORT AND A "BUSIEST WORKSPACES" ROW BOTH STAY ON THIS SCREEN, SO BOTH
 * ARE `router.get`, NEVER `router.visit` — the same distinction `Audit.tsx`
 * draws between newest/older (`router.get`) and a subject link
 * (`router.visit`). `column.sortUrl` and a biggest-row's `href` are both
 * `/system/usage?...` already built by the controller; this file only visits
 * them.
 */

import { router } from '@inertiajs/react';
import React, { useEffect, useRef, useState } from 'react';

import {
  UsageView,
  type UsageBiggestRow,
  type UsageHeaviestRow,
  type UsageLabels,
  type UsagePersonCell,
  type UsagePersonColumn,
  type UsagePersonRow,
  type UsageStatItem,
  type UsageWorkspaceLine,
} from '@piju/ui/components/system/UsageView';
import { Heading, SystemTable } from '@piju/ui/components/system';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import type { SystemScreenProps } from '../../system/types';
import { useFlash } from '../../system/useFlash';

interface WorkspaceOption {
  id: number;
  label: string;
}

interface TierOption {
  value: string;
  label: string;
}

/** The wire shape of a person row, before this file builds its disc. */
interface UsagePersonRowProp {
  key: number;
  name: string;
  initials: string;
  avatarUrl: string | null;
  superadmin: boolean;
  chip: string | null;
  cells: UsagePersonCell[];
}

/** The wire shape of a heaviest-file row, before this file builds its icon. */
interface UsageHeaviestRowProp {
  name: string;
  size: string;
  who: string;
  when: string;
  iconClass: string;
}

interface Props extends SystemScreenProps {
  workspace: number;
  workspaceName: string;
  workspaceLine: UsageWorkspaceLine | null;
  workspaces: WorkspaceOption[];
  tier: string;
  tiers: TierOption[];
  search: string;
  listNote: string | null;
  privacyNote: string;
  product: { totals: UsageStatItem[]; biggest: UsageBiggestRow[] };
  spaces: UsageStatItem[];
  work: UsageStatItem[];
  files: UsageStatItem[];
  heaviest: UsageHeaviestRowProp[];
  people: { totals: UsageStatItem[]; columns: UsagePersonColumn[]; rows: UsagePersonRowProp[] };
  /** Product-wide Home card counters, already formatted by the server. Absent on a page object restored from before it existed. */
  homeCards?: { heading: string; empty: string; columns: string[]; rows: Array<{ card: string; cells: string[] }> };
  labels: UsageLabels;
}

/**
 * One person, drawn as the disc every screen in this product draws them as —
 * see the file's own docblock and `app/partials/person-disc.blade.php`.
 */
function disc(row: { initials: string; avatarUrl: string | null }): React.ReactNode {
  return (
    <span className={`tasks-person tasks-person--sm is-assignee ${row.avatarUrl !== null ? 'is-photo' : ''}`} aria-hidden="true">
      {row.avatarUrl !== null && <img className="tasks-person-img" src={row.avatarUrl} alt="" loading="lazy" width={20} height={20} />}
      <span className="tasks-person-letters">{row.initials !== '' ? row.initials : '?'}</span>
    </span>
  );
}

export default function Usage({
  title,
  url,
  flash,
  workspace,
  workspaceName,
  workspaceLine,
  workspaces,
  tier,
  tiers,
  search,
  listNote,
  privacyNote,
  product,
  spaces,
  work,
  files,
  heaviest,
  people,
  homeCards,
  labels,
}: Props): React.ReactElement {
  // ⚠️ THE RAIL AND THE `/system` TAB STRIP BOTH FOLLOW THE SCREEN — see `useChrome`.
  useChrome(url, title, ['system', 'system-usage']);
  useFlash(flash);

  const [workspaceValue, setWorkspaceValue] = useState<string>(String(workspace));
  const [tierValue, setTierValue] = useState<string>(tier);
  const [options, setOptions] = useState<WorkspaceOption[]>(workspaces);
  const searchDraft = useRef<string>(search);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // ⚠️ A FRESH VISIT REPLACES EVERY LOCAL DRAFT. `workspace`/`tier`/`search`/
  // `workspaces` only change when the server has answered a fresh
  // `/system/usage` request — a sort, a picker submit, a "busiest
  // workspaces" link — so the picker's own local state (built for the
  // debounced search alone) must not survive past that point.
  useEffect(() => {
    setWorkspaceValue(String(workspace));
    setTierValue(tier);
    setOptions(workspaces);
    searchDraft.current = search;
  }, [workspace, tier, search, workspaces]);

  useEffect(() => {
    return () => {
      if (debounceRef.current !== undefined) clearTimeout(debounceRef.current);
    };
  }, []);

  const goTo = (nextWorkspace: string, nextTier: string, nextSearch: string): void => {
    const params = new URLSearchParams({ workspace: nextWorkspace, tier: nextTier });

    // ⚠️ NO `q` WHEN EMPTY, exactly as the Blade `<form method="GET">` sent none.
    if (nextSearch !== '') params.set('q', nextSearch);

    router.get(`/system/usage?${params.toString()}`);
  };

  const onWorkspaceChange = (event: React.ChangeEvent<HTMLSelectElement>): void => {
    const next = event.target.value;

    setWorkspaceValue(next);
    goTo(next, tierValue, searchDraft.current);
  };

  const onTierChange = (event: React.ChangeEvent<HTMLSelectElement>): void => {
    const next = event.target.value;

    setTierValue(next);
    goTo(workspaceValue, next, searchDraft.current);
  };

  const onSearchChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    searchDraft.current = event.target.value;

    if (debounceRef.current !== undefined) clearTimeout(debounceRef.current);

    debounceRef.current = setTimeout(() => {
      const params = new URLSearchParams({ tier: tierValue, q: searchDraft.current });

      fetch(`/system/workspaces/picker?${params.toString()}`, {
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
        credentials: 'same-origin',
      })
        .then((response) => response.json())
        .then((data: { workspaces: Array<{ value: string; text: string; detail: string }> }) => {
          const refilled: WorkspaceOption[] = data.workspaces.map((row) => ({
            id: Number(row.value),
            label: row.detail === '' ? row.text : `${row.text} — ${row.detail}`,
          }));

          // ⚠️ THE CHOSEN WORKSPACE NEVER FALLS OUT OF THE LIST — see the
          // file's own docblock and `UsageController::show()`'s own
          // `array_unshift`. Read the PREVIOUS options from the updater
          // rather than the closed-over `options`, since several keystrokes
          // can share one closure while state has already moved on.
          setOptions((current) => {
            const selectedId = Number(workspaceValue);

            if (refilled.some((option) => option.id === selectedId)) return refilled;

            const kept = current.find((option) => option.id === selectedId);

            return kept === undefined ? refilled : [kept, ...refilled];
          });
        })
        .catch(() => {
          // A failed lookup leaves the options exactly as they were —
          // the Go button and Enter still submit the plain round trip below.
        });
    }, 250);
  };

  const onFormSubmit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    goTo(workspaceValue, tierValue, searchDraft.current);
  };

  const onSort = (sortUrl: string): void => {
    router.get(sortUrl);
  };

  const onOpenWorkspace = (href: string): void => {
    router.get(href);
  };

  const heaviestRows: UsageHeaviestRow[] = heaviest.map((file) => ({
    name: file.name,
    size: file.size,
    who: file.who,
    when: file.when,
    icon: <i className={`fas ${file.iconClass}`} aria-hidden="true" />,
  }));

  const peopleRows: UsagePersonRow[] = people.rows.map((row) => ({
    key: row.key,
    name: row.name,
    disc: disc({ initials: row.initials, avatarUrl: row.avatarUrl }),
    superadmin: row.superadmin,
    chip: row.chip,
    cells: row.cells,
  }));

  // ⚠️ A NODE, NOT DRAWN HERE — see the file's own docblock and
  // `UsageView`'s: this form is handed across as `picker` so it lands
  // between the busiest-workspaces table and the workspace line, exactly
  // where `usage-body.blade.php`'s own form sat, rather than above the view.
  const picker = (
    <form className="tasks-usage-pick" onSubmit={onFormSubmit}>
      <label className="uk-form-label uk-text-muted" htmlFor="tasks-usage-workspace">
        <i className="fas fa-building" aria-hidden="true" />
        {labels.workspaceLabel}
      </label>

      <select
        className="uk-select uk-form-small"
        id="tasks-usage-workspace"
        name="workspace"
        value={workspaceValue}
        onChange={onWorkspaceChange}
      >
        {options.map((option) => (
          <option key={option.id} value={String(option.id)}>
            {option.label}
          </option>
        ))}
      </select>

      <select
        className="uk-select uk-form-small"
        name="tier"
        aria-label={labels.tierLabel}
        value={tierValue}
        onChange={onTierChange}
      >
        {tiers.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>

      <input
        key={search}
        className="uk-input uk-form-small"
        type="search"
        name="q"
        defaultValue={search}
        placeholder={labels.workspaceSearchPlaceholder}
        aria-label={labels.workspaceSearchPlaceholder}
        autoComplete="off"
        spellCheck={false}
        onChange={onSearchChange}
      />

      <button className="nl-btn nl-btn-primary nl-btn-sm" type="submit">
        <i className="fas fa-magnifying-glass" aria-hidden="true" />
        {labels.workspaceGo}
      </button>
    </form>
  );

  return (
    <>
      <AppBarPage
        title={title}
        chips={
          <>
            <strong>{workspaceName}</strong>
            <span className="dot" />
            <span>{labels.dateline}</span>
          </>
        }
      />

      <div className="tasks-shell tasks-shell--page">
        <UsageView
          picker={picker}
          workspaceLine={workspaceLine}
          listNote={listNote}
          privacyNote={privacyNote}
          product={product}
          spaces={spaces}
          work={work}
          files={files}
          heaviest={heaviestRows}
          people={{ totals: people.totals, columns: people.columns, rows: peopleRows }}
          labels={labels}
          productIcon={<i className="fas fa-globe" aria-hidden="true" />}
          spacesIcon={<i className="fas fa-table-columns" aria-hidden="true" />}
          workIcon={<i className="fas fa-list-check" aria-hidden="true" />}
          filesIcon={<i className="fas fa-paperclip" aria-hidden="true" />}
          heaviestIcon={<i className="fas fa-weight-hanging" aria-hidden="true" />}
          peopleIcon={<i className="fas fa-users" aria-hidden="true" />}
          privacyIcon={<i className="fas fa-shield-halved" aria-hidden="true" />}
          onOpenWorkspace={onOpenWorkspace}
          onSort={onSort}
        />

        {homeCards ? (
          <>
            <Heading label={homeCards.heading} />
            <SystemTable
              columns={homeCards.columns.map((label, index) => ({
                label,
                align: index === 0 ? 'left' : 'right',
                flex: index === 0 ? 1.8 : 1,
                minWidth: index === 0 ? 160 : 80,
              }))}
              rows={homeCards.rows.map((row) => ({ key: row.card, cells: [row.card, ...row.cells] }))}
              emptyMessage={homeCards.empty}
              accessibilityLabel={homeCards.heading}
              testID="system-usage-home-cards"
            />
          </>
        ) : null}
      </div>
    </>
  );
}
