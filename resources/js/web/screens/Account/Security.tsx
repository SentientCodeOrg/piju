/**
 * Account › Security, as a full page.
 *
 * ⚠️ A WRAPPER, BECAUSE THE FORM LOGIC IS THE CONTAINER'S — the settings
 * dialog's pane renders the same `../../settings/tabs/Security` with props
 * from its own fetch. dev-docs/2026-09-05-react-settings-dialog.md §3.4: the
 * container is the shared unit, not only the view.
 *
 * ⚠️ `applyAnswer` IS CALLED HERE, BECAUSE ON THIS HOST THERE IS NO DIALOG TO
 * DO IT. The container forwards every write's answer to `onAnswer`; the dialog
 * hands that to `applyAnswer` with `host: 'blade' | 'inertia'`, and so does
 * this — which on this tab means the flash for a factor turned on, a device
 * forgotten or a passkey registered.
 *
 * ⚠️ AND INERTIA'S SHARED ERROR BAG IS DRAWN, because this page is where a
 * round trip that is NOT this tab's own form comes back to:
 * `/login/{slug}/link` finishes at
 * `/account/security#profile-identities`, and a refused link arrives as
 * `withErrors(['identity' => …])` on a full navigation. Blade rendered
 * `$errors` at the top of the body; this passes the same messages down.
 */

import { usePage } from '@inertiajs/react';
import React from 'react';

import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import { applyAnswer } from '../../settings/answers';
import SecurityTab, { TAB, type SecurityTabProps } from '../../settings/tabs/Security';
import { useFlash, type Flash } from '../../system/useFlash';

interface Props extends SecurityTabProps {
  title: string;
  dateline: string;
  url: string;
  flash: Flash | null;
}

export default function Security(props: Props): React.ReactElement {
  const { title, dateline, url, flash } = props;

  useChrome(url, title, ['account', TAB]);
  useFlash(flash);

  const shared = usePage().props as unknown as { errors?: Record<string, string> };
  const notices = Object.values(shared.errors ?? {});

  return (
    <>
      <AppBarPage title={title} chips={<span>{dateline}</span>} />

      <div className="tasks-shell tasks-shell--page">
        <SecurityTab
          props={props}
          notices={notices}
          onAnswer={(answer) => applyAnswer(answer, { host: 'inertia', currentTab: TAB })}
        />
      </div>
    </>
  );
}
