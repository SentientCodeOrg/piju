/**
 * System › AI spend: what AI assist is costing, workspace by workspace — the
 * container half.
 *
 * ⚠️ THIS IS THE CONTAINER, NOT THE SCREEN. The cards, the search box, the
 * pager and the table are `../../../ui/system/AiUsageView`, a Tier A
 * component that takes props and callbacks and knows nothing below. See
 * dev-docs/2026-09-05-pijuapp-react-frontend.md §18 and `Nonprofits.tsx` for
 * the container/view rule this file follows.
 *
 * ⚠️ THE TIER `<select>` IS DRAWN HERE, NOT IN THE VIEW, exactly as
 * `Audit.tsx` draws its own act filter: real DOM, in `AppBarPage`'s actions
 * slot, where `ai-usage-body.blade.php`'s own `<form class="tasks-usage-pick">`
 * sat above the table. Picking a plan is a fresh `router.get`, carrying
 * whatever search term is already typed — read from a `searchDraft` ref kept
 * current by `SearchBar`'s own `onDraft`, never from the `search` prop (the
 * server's LAST answered term), which is what a term typed but not yet
 * submitted would otherwise lose the instant the tier changed — the same
 * body the Blade `<form>` submitted (`tier` and `q` together).
 *
 * ⚠️ `AiUsageController::show()` ALREADY BUILT THE VIEW'S OWN SHAPE. `rows`,
 * `totals` and `labels` arrive pre-translated and pre-formatted, so this file
 * passes them straight through.
 */

import { router } from '@inertiajs/react';
import React, { useEffect, useRef } from 'react';

import { AiUsageView, type AiUsageLabels, type AiUsageRow, type AiUsageStat } from '@piju/ui/components/system/AiUsageView';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import type { SystemScreenProps } from '../../system/types';
import { useFlash } from '../../system/useFlash';

/** The shape `App\Services\System\Pager::props()` sends over the wire. */
interface PagerProp {
  page: number;
  first: number;
  last: number;
  matched: number;
  needed: boolean;
  hasPrevious: boolean;
  hasNext: boolean;
  previousUrl: string | null;
  nextUrl: string | null;
  showing: string;
}

interface TierOption {
  value: string;
  label: string;
}

interface Props extends SystemScreenProps {
  dateline: string;
  note: string;
  totals: AiUsageStat[];
  rows: AiUsageRow[];
  matched: number;
  pager: PagerProp;
  tier: string;
  tiers: TierOption[];
  search: string;
  emptyMessage: string;
  labels: AiUsageLabels;
}

export default function AiUsage({
  title,
  url,
  flash,
  dateline,
  note,
  totals,
  rows,
  pager,
  tier,
  tiers,
  search,
  emptyMessage,
  labels,
}: Props): React.ReactElement {
  // ⚠️ TWO KEYS AT ONCE — the rail's `system` item and this screen's own tab.
  useChrome(url, title, ['system', 'system-ai-usage']);
  useFlash(flash);

  // ⚠️ WHAT IS TYPED BUT NOT YET SUBMITTED, kept for the tier `<select>`
  // alone — `SearchBar`'s own draft lives in a ref it never exposes, so this
  // is this file's own copy, fed by `onSearchDraft` below. A fresh visit
  // (the server answering a new `/system/ai-usage` request) replaces it,
  // exactly as `Usage.tsx`'s own `searchDraft` resets on a fresh `search`.
  const searchDraft = useRef<string>(search);

  useEffect(() => {
    searchDraft.current = search;
  }, [search]);

  // ⚠️ BOTH PARAMS, ALWAYS — matching what the Blade `<form>` actually sent.
  // `onchange="this.form.submit()"` on the tier `<select>` submitted the
  // WHOLE form natively, `q` included at whatever it held (blank when
  // nothing was typed); the search input's own submit did the same the
  // other way around. `URLSearchParams` reproduces that: `q: ''` still
  // serialises to `q=`, not to no `q` at all.
  const buildUrl = (nextTier: string, nextSearch: string): string =>
    '/system/ai-usage?' + new URLSearchParams({ tier: nextTier, q: nextSearch }).toString();

  const onTierChange = (event: React.ChangeEvent<HTMLSelectElement>): void => {
    router.get(buildUrl(event.target.value, searchDraft.current));
  };

  const onSearch = (term: string): void => {
    router.get(buildUrl(tier, term));
  };

  const onSearchDraft = (term: string): void => {
    searchDraft.current = term;
  };

  const onPrevious = (): void => {
    if (pager.previousUrl !== null) router.get(pager.previousUrl);
  };

  const onNext = (): void => {
    if (pager.nextUrl !== null) router.get(pager.nextUrl);
  };

  return (
    <>
      <AppBarPage
        title={title}
        chips={<span>{dateline}</span>}
        actions={
          <label className="tasks-usage-pick">
            <i className="fas fa-building" aria-hidden="true" />
            {labels.tierLabel}
            <select
              id="system-ai-usage-tier"
              className="uk-select uk-form-small"
              aria-label={labels.tierLabel}
              value={tier}
              onChange={onTierChange}
            >
              {tiers.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        }
      />

      <div className="tasks-shell tasks-shell--page">
        <AiUsageView
          note={note}
          totals={totals}
          rows={rows}
          pager={{ showing: pager.showing, hasPrevious: pager.hasPrevious, hasNext: pager.hasNext }}
          search={search}
          emptyMessage={emptyMessage}
          labels={labels}
          noteIcon={<i className="fas fa-circle-info" aria-hidden="true" />}
          productIcon={<i className="fas fa-wand-magic-sparkles" aria-hidden="true" />}
          workspacesIcon={<i className="fas fa-building" aria-hidden="true" />}
          emptyIcon={<i className="fas fa-building" aria-hidden="true" />}
          onSearch={onSearch}
          onSearchDraft={onSearchDraft}
          onPrevious={onPrevious}
          onNext={onNext}
        />
      </div>
    </>
  );
}
