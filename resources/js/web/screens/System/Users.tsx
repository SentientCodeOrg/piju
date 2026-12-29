/**
 * System › Users: every account in the product, and the two things a
 * superadmin may do to one — the container half.
 *
 * ⚠️ THIS IS THE CONTAINER, NOT THE SCREEN. The search bar, the pager and the
 * table are `../../../ui/system/UsersView`, a Tier A component that takes
 * props and callbacks and knows nothing below. This file is what is left once
 * that moved out: Inertia (`useChrome`, `router.get`/`router.post`/
 * `router.visit`) and the flash. See
 * `dev-docs/2026-09-05-pijuapp-react-frontend.md` §13/§18 and
 * `resources/js/web/screens/Trash.tsx` for the worked example this follows.
 *
 * ⚠️ UNLIKE TRASH, THE WRITES GO THROUGH `router.post`, NOT `fetch`. Trash
 * predates `RendersSystemScreen` and keeps the JSON endpoints the Blade page
 * used, because `transport-interceptor.js`'s offline outbox only understands
 * those. `/system` never shipped an offline path — a superadmin suspending or
 * erasing an account needs a signal on screen, not a queued write from a
 * device that lost the network — so a verb here is a plain Inertia POST: the
 * controller redirects to itself, Inertia follows, and the flash a Blade
 * redirect used to carry in the session arrives as the `flash` prop instead.
 * See `RendersSystemScreen` and `useFlash`.
 *
 * ⚠️ EVERY VERB'S BODY IS EXACTLY WHAT THE BLADE `<form>` POSTED, hidden
 * inputs included: suspend sends `{ suspended, q }`, delete sends
 * `{ email, q }`. The search term travelling with a verb is what let a
 * superadmin narrow to one account, suspend it, and land back on the same
 * narrowed list rather than the unfiltered one.
 *
 * ⚠️ THE ⋯ MENU'S OPEN ROW IS HELD HERE, BECAUSE DISMISSING IT IS A DOCUMENT
 * LISTENER. `UsersView` is Tier A: it can draw the menu and close it on its
 * own two presses (the ⋯ again, an item) but not on a press somewhere else on
 * the page, which is what everybody expects of a menu and what `web/menu/row.ts`
 * does for the product's own rows. So `openMenuId` lives in this file and a
 * press outside `[data-system-row-menu]` closes it.
 *
 * ⚠️ AND THE LISTENER IS `pointerdown` IN THE CAPTURE PHASE. A `Pressable`
 * calls `stopPropagation()` on the click it handles (see
 * `docs/handbook/frontend/react.md` on what that broke for the vanilla
 * modules), so a bubbling `click` listener on the document never hears a press
 * that landed on a row's link — and the menu would stay open over the page it
 * had just navigated. Capture runs before any of that.
 *
 * ⚠️ A NAME IS AN INERTIA VISIT, NOT A FULL PAGE LOAD. `/system/users/{id}` is
 * React too, so `onOpenPerson` calls `router.visit(href)` rather than
 * `window.location.assign()` — tearing the shell down to redraw it identically
 * would buy nothing. See `App\Services\Chrome::REACT`, which is what a link
 * anywhere in the chrome answers this same question by.
 */

import { router } from '@inertiajs/react';
import React, { useEffect, useState } from 'react';

import {
  UsersView,
  type UsersViewColumn,
  type UsersViewLabels,
  type UsersViewPerson,
} from '@piju/ui/components/system/UsersView';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import type { SystemScreenProps } from '../../system/types';
import { useFlash } from '../../system/useFlash';

interface Pager {
  hasPrevious: boolean;
  hasNext: boolean;
  previousUrl: string | null;
  nextUrl: string | null;
  showing: string;
}

interface Props extends SystemScreenProps {
  people: UsersViewPerson[];
  columns: UsersViewColumn[];
  me: number;
  matched: number;
  matchedChip: string;
  search: string;
  pager: Pager;
  labels: UsersViewLabels;
}

export default function Users({
  people,
  columns,
  matchedChip,
  search,
  pager,
  labels,
  title,
  url,
  flash,
}: Props): React.ReactElement {
  // ⚠️ TWO KEYS AT ONCE — the rail's `system` item and this screen's own tab.
  // See `useChrome`'s own docblock on why `/system` names a set rather than
  // one key.
  useChrome(url, title, ['system', 'system-users']);
  useFlash(flash);

  const [openMenuId, setOpenMenuId] = useState<number | null>(null);

  // ⚠️ ATTACHED ONLY WHILE ONE IS OPEN, and never for the press that opened it:
  // the effect runs after that press has finished dispatching, so a menu cannot
  // close itself on its own opening click. A press on ANOTHER row's ⋯ lands
  // inside `[data-system-row-menu]` too, which is what lets it swap rows in one
  // press rather than needing a first press to dismiss.
  useEffect(() => {
    if (openMenuId === null) return;

    const dismiss = (event: Event): void => {
      const target = event.target;

      if (target instanceof Element && target.closest('[data-system-row-menu]') !== null) return;

      setOpenMenuId(null);
    };

    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpenMenuId(null);
    };

    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('keydown', onKey, true);

    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [openMenuId]);

  // ⚠️ AND A VISIT CLOSES IT. Search, a page turn, a sort and a verb all
  // redraw this screen through Inertia while the component stays mounted —
  // `preserveScroll` on the two verbs keeps the reader where they were, and
  // without this the menu they pressed from would still be hanging open over
  // the answer.
  useEffect(() => setOpenMenuId(null), [url, people]);

  const onSearch = (term: string): void => {
    const query = new URLSearchParams();

    // ⚠️ NO `q` WHEN EMPTY, exactly as the Blade `<form method="GET">` sent
    // none rather than `q=`.
    if (term !== '') query.set('q', term);

    const search = query.toString();

    router.get(search === '' ? '/system/users' : `/system/users?${search}`);
  };

  const onPreviousPage = (): void => {
    if (pager.previousUrl !== null) router.get(pager.previousUrl);
  };

  const onNextPage = (): void => {
    if (pager.nextUrl !== null) router.get(pager.nextUrl);
  };

  const onOpenPerson = (href: string): void => {
    router.visit(href);
  };

  // ⚠️ THE WHOLE URL COMES FROM THE SERVER, headings and all — it is the one
  // that knows which way a second press flips a column, and it carries the
  // search term the reader had already narrowed to. The same shape
  // `/system/usage`'s own sortable table uses.
  const onSort = (sortUrl: string): void => {
    router.get(sortUrl);
  };

  const onSuspend = (id: number): void => {
    const person = people.find((candidate) => candidate.id === id);

    if (person === undefined) return;

    // ⚠️ THE BODY THE HIDDEN INPUT ALWAYS SENT: the account's CURRENT active
    // state, which is a request to flip it. An account already suspended
    // posts `suspended: 0` — "let them back in" — not `1` again.
    router.post(
      `/system/users/${id}/suspend`,
      { suspended: person.active ? 1 : 0, q: search },
      { preserveScroll: true }
    );
  };

  const onDelete = (id: number, typed: string): void => {
    router.post(`/system/users/${id}/delete`, { email: typed, q: search }, { preserveScroll: true });
  };

  return (
    <>
      <AppBarPage title={title} chips={<span>{matchedChip}</span>} />

      <div className="tasks-shell tasks-shell--page">
        <UsersView
          people={people}
          columns={columns}
          search={search}
          pager={pager}
          labels={labels}
          onSearch={onSearch}
          onPreviousPage={onPreviousPage}
          onNextPage={onNextPage}
          onOpenPerson={onOpenPerson}
          onSort={onSort}
          openMenuId={openMenuId}
          onOpenMenu={setOpenMenuId}
          onCloseMenu={() => setOpenMenuId(null)}
          onSuspend={onSuspend}
          onDelete={onDelete}
        />
      </div>
    </>
  );
}
