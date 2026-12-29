/**
 * System › one account — the container half.
 *
 * ⚠️ THIS IS THE CONTAINER, NOT THE SCREEN. Identity, workspaces, teams,
 * sign-in, invitations, the footprint, the two verbs and recovery are
 * `../../../ui/system/UserView`, a Tier A component that takes props and
 * callbacks and knows nothing below. This file is what is left once that
 * moved out: Inertia (`useChrome`, `router.post`, `router.visit`) and the
 * flash. Both navigations this screen offers — back to the list, and out to
 * a workspace — land on React destinations (`/system/users`,
 * `/system/workspaces/{id}`), so both go through `router.visit` and keep the
 * shell mounted. See `resources/js/web/screens/Trash.tsx` and
 * `dev-docs/2026-09-05-pijuapp-react-frontend.md` §13/§18.
 *
 * ⚠️ `returnToken` IS A PROP, NOT A LITERAL. `SystemUsersController::
 * RETURN_PERSON` decides the one string this page must post back as `return`
 * so a REFUSAL lands here instead of on the list — a mistyped address is
 * corrected where it was typed. Hard-coding `'person'` here would silently
 * drift the day the controller's constant changed; a deletion that WORKS
 * never sends it at all, because the account it would return to has gone.
 *
 * ⚠️ VERBS POST THROUGH `router.post`, NOT `fetch` — see `Users.tsx`'s own
 * docblock for why `/system` never needed the offline outbox Trash still
 * reads.
 */

import { router } from '@inertiajs/react';
import React from 'react';

import { UserView, type UserViewLabels, type UserViewPerson } from '@piju/ui/components/system/UserView';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import type { SystemScreenProps } from '../../system/types';
import { useFlash } from '../../system/useFlash';

interface Props extends SystemScreenProps {
  person: UserViewPerson;
  returnToken: string;
  labels: UserViewLabels;
}

export default function User({ person, returnToken, labels, title, url, flash }: Props): React.ReactElement {
  useChrome(url, title, ['system', 'system-users']);
  useFlash(flash);

  const onBack = (href: string): void => {
    router.visit(href);
  };

  const onOpenWorkspace = (href: string): void => {
    router.visit(href);
  };

  const onSuspend = (): void => {
    // ⚠️ THE BODY THE HIDDEN INPUTS ALWAYS SENT: the account's CURRENT active
    // state (a request to flip it) plus `return`, so a refusal answers on
    // this same page rather than on the list.
    router.post(
      `/system/users/${person.id}/suspend`,
      { suspended: person.active ? 1 : 0, return: returnToken },
      { preserveScroll: true }
    );
  };

  const onDelete = (typed: string): void => {
    // ⚠️ `return` IS SENT ANYWAY, EVEN THOUGH A DELETION THAT WORKS IGNORES
    // IT. `destroy()` answers every REFUSAL — the wrong address, a blocker
    // that appeared between page loads — through the same `answer()` the
    // suspend verb uses, which honours `return` and sends it back here rather
    // than to the list; only a deletion that actually succeeds bypasses that
    // and always lands on the list, because the account it would return to
    // has gone. Leaving `return` out would be correct for the one outcome
    // that matters least and wrong for the three that matter most.
    router.post(
      `/system/users/${person.id}/delete`,
      { email: typed, return: returnToken },
      { preserveScroll: true }
    );
  };

  const onRecover = (key: string, typed: string): void => {
    // ⚠️ `return` IS SENT HERE FOR THE SAME REASON AS `onSuspend`'s, NOT
    // `onDelete`'s: every recovery verb answers in place — a two-factor
    // reset, a session revoke, a superadmin grant refused by the guard rail
    // — so a REFUSAL must land back on THIS page, not on the list.
    //
    // ⚠️ `email` RIDES ALONG FOR EVERY VERB, NOT JUST THE ONE THAT READS IT.
    // Only `superadmin-grant` asks the reader to type the account's address
    // back — the same guard `onDelete` already used, now applied to the
    // largest privilege escalation in the product — but `UserView` hands
    // back `''` for every verb whose panel drew no typed field at all, so
    // there is no branch to get wrong here: this always sends `email`, and
    // the controller reads it only where it asked for it.
    router.post(
      `/system/users/${person.id}/recovery`,
      { verb: key, email: typed, return: returnToken },
      { preserveScroll: true }
    );
  };

  return (
    <>
      <AppBarPage title={title} chips={person.chips.map((chip, index) => <span key={index}>{chip}</span>)} />

      <div className="tasks-shell tasks-shell--page">
        <UserView
          person={person}
          labels={labels}
          onBack={onBack}
          onOpenWorkspace={onOpenWorkspace}
          onSuspend={onSuspend}
          onDelete={onDelete}
          onRecover={onRecover}
        />
      </div>
    </>
  );
}
