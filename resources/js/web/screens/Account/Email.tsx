/**
 * Account › Email, as a full page.
 *
 * ⚠️ TWENTY-FIVE LINES, BECAUSE THE FORM LOGIC IS THE CONTAINER'S — the
 * settings dialog's pane renders the same `../../settings/tabs/Email` with
 * props from its own fetch. See dev-docs/2026-09-05-react-settings-dialog.md
 * §3.4: the container is the shared unit, not only the view. `Profile.tsx`
 * is the worked example this follows.
 *
 * ⚠️ `applyAnswer` IS CALLED HERE, BECAUSE ON THIS HOST THERE IS NO DIALOG TO
 * DO IT. The container forwards every write's answer to `onAnswer`; the
 * dialog hands that to `applyAnswer` with `host: 'blade' | 'inertia'`, and so
 * does this — though this tab's own two writes never carry a `shell` or a
 * `reload`, only `{ok, message, status}` (`MailSettingsController::
 * regenerate()`/`enabled()`, both through `settingsSaved()` unchanged), so in
 * practice this only ever surfaces the flash toast.
 */

import React from 'react';

import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import { applyAnswer } from '../../settings/answers';
import EmailTab, { TAB, type EmailTabProps } from '../../settings/tabs/Email';
import { useFlash, type Flash } from '../../system/useFlash';

interface Props extends EmailTabProps {
  title: string;
  dateline: string;
  url: string;
  flash: Flash | null;
}

export default function Email(props: Props): React.ReactElement {
  const { title, dateline, url, flash } = props;

  useChrome(url, title, ['account', TAB]);
  useFlash(flash);

  return (
    <>
      <AppBarPage title={title} chips={<span>{dateline}</span>} />

      <div className="tasks-shell tasks-shell--page">
        <EmailTab props={props} onAnswer={(answer) => applyAnswer(answer, { host: 'inertia', currentTab: TAB })} />
      </div>
    </>
  );
}
