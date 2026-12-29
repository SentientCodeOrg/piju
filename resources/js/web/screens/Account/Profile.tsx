/**
 * Account › Profile, as a full page.
 *
 * ⚠️ TWENTY-FIVE LINES, BECAUSE THE FORM LOGIC IS THE CONTAINER'S — the
 * settings dialog's pane renders the same `../../settings/tabs/Profile`
 * with props from its own fetch. See
 * dev-docs/2026-09-05-react-settings-dialog.md §3.4: the container is the
 * shared unit, not only the view.
 *
 * ⚠️ `applyAnswer` IS CALLED HERE, BECAUSE ON THIS HOST THERE IS NO DIALOG TO
 * DO IT. The container forwards every write's answer to `onAnswer`; the
 * dialog hands that to `applyAnswer` with `host: 'blade' | 'inertia'`, and so
 * does this — a language change reloads, a photo redraws the chrome through
 * `router.reload({ only: ['chrome'] })`, an account deletion says so before
 * it navigates.
 *
 * ⚠️ AND INERTIA'S SHARED ERROR BAG IS DRAWN, because two writes on this tab
 * can still land here with one: a photo the service refused and a deletion
 * whose typed address did not match both `redirect()->withErrors()` when the
 * caller was not the panel. Blade rendered `$errors` at the top of the body;
 * this passes the same messages to the view's `notices`.
 */

import { usePage } from '@inertiajs/react';
import React from 'react';

import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import { applyAnswer } from '../../settings/answers';
import ProfileTab, { TAB, type ProfileTabProps } from '../../settings/tabs/Profile';
import { useFlash, type Flash } from '../../system/useFlash';

interface Props extends ProfileTabProps {
  title: string;
  dateline: string;
  url: string;
  flash: Flash | null;
}

export default function Profile(props: Props): React.ReactElement {
  const { title, dateline, url, flash } = props;

  useChrome(url, title, ['account', TAB]);
  useFlash(flash);

  const shared = usePage().props as unknown as { errors?: Record<string, string> };
  const notices = Object.values(shared.errors ?? {});

  return (
    <>
      <AppBarPage title={title} chips={<span>{dateline}</span>} />

      <div className="tasks-shell tasks-shell--page">
        <ProfileTab
          props={props}
          notices={notices}
          onAnswer={(answer) => applyAnswer(answer, { host: 'inertia', currentTab: TAB })}
        />
      </div>
    </>
  );
}
