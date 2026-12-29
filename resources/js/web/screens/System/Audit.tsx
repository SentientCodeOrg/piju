/**
 * System › Audit: what a superadmin did, and to whom.
 *
 * ⚠️ THIS IS THE CONTAINER, NOT THE SCREEN. The table, the newest/older walk
 * and the row detail chips are `../../../ui/system/AuditView`, a Tier A
 * component that takes props and callbacks and knows nothing below. See
 * dev-docs/2026-09-05-pijuapp-react-frontend.md §18 and `Trash.tsx` for the
 * container/view rule this file follows.
 *
 * ⚠️ THE ACT FILTER IS DRAWN HERE, NOT IN THE VIEW. It is a real `<select>` —
 * DOM the Tier A view may not touch — sitting in `AppBarPage`'s actions slot,
 * exactly where `audit.blade.php`'s own `<form>` sat above the table. Picking
 * an option is a fresh `router.get`, never a form submit: this screen has no
 * verbs at all (see `audit.blade.php`'s own docblock for why), only ways to
 * ask the server for a different page of the same record.
 *
 * ⚠️ NEWEST/OLDER AND A SUBJECT LINK ARE BOTH INERTIA VISITS, BUT NOT THE SAME
 * KIND. Newest/older stay on THIS screen, so `router.get` is the right
 * transport — it re-renders the same component with fresh props. A subject
 * link LEAVES this screen for `/system/users/{id}` or `/system/workspaces/
 * {id}` — both React — so `onOpen` calls `router.visit`, which tears this
 * component down for the destination's own; a subject with no href (an
 * action with no navigable subject) never wires `onOpen` up to begin with.
 */

import { router } from '@inertiajs/react';
import React from 'react';

import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import { useFlash } from '../../system/useFlash';
import type { SystemScreenProps } from '../../system/types';
import { AuditView, type AuditEntry, type AuditLabels } from '@piju/ui/components/system/AuditView';

interface FilterOption {
  value: string;
  label: string;
}

interface Props extends SystemScreenProps {
  entries: AuditEntry[];
  actions: FilterOption[];
  action: string | null;
  topUrl: string | null;
  olderUrl: string | null;
  count: number;
  countChip: string;
  labels: AuditLabels;
}

export default function Audit({
  title,
  url,
  flash,
  entries,
  actions,
  action,
  topUrl,
  olderUrl,
  countChip,
  labels,
}: Props): React.ReactElement {
  useChrome(url, title, ['system', 'system-audit']);
  useFlash(flash);

  const filter = (event: React.ChangeEvent<HTMLSelectElement>): void => {
    const value = event.target.value;

    router.get(value === '' ? '/system/audit' : `/system/audit?action=${encodeURIComponent(value)}`);
  };

  const openSubject = (href: string): void => {
    router.visit(href);
  };

  const goNewest = (): void => {
    if (topUrl !== null) router.get(topUrl);
  };

  const goOlder = (): void => {
    if (olderUrl !== null) router.get(olderUrl);
  };

  return (
    <>
      <AppBarPage
        title={title}
        chips={<span>{countChip}</span>}
        actions={
          <label className="tasks-usage-pick">
            <i className="fas fa-filter" aria-hidden="true" />
            {labels.filter}
            <select id="system-audit-action" aria-label={labels.filter} value={action ?? ''} onChange={filter}>
              <option value="">{labels.filterAll}</option>
              {actions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        }
      />

      <div className="tasks-shell tasks-shell--page">
        <AuditView
          entries={entries}
          topUrl={topUrl}
          olderUrl={olderUrl}
          labels={labels}
          onOpen={openSubject}
          onNewest={goNewest}
          onOlder={goOlder}
        />
      </div>
    </>
  );
}
