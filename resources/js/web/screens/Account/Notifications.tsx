/**
 * Account › Notifications, the full Inertia page — see `Appearance.tsx`
 * (this directory) for the pattern every account tab's screen follows.
 */

import React from 'react';

import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import { applyAnswer, type SettingsAnswer } from '../../settings/answers';
import NotificationsContainer, { type NotificationsTabProps } from '../../settings/tabs/Notifications';
import type { NotificationsLabels } from '@piju/ui/components/settings/NotificationsView';
import { useFlash, type Flash } from '../../system/useFlash';

const TAB = 'account-notifications';

interface Props extends Omit<NotificationsTabProps, 'labels'> {
  title: string;
  url: string;
  flash: Flash | null;
  labels: NotificationsLabels & { dateline: string };
}

export default function Notifications({ title, url, flash, ...tabProps }: Props): React.ReactElement {
  useChrome(url, title, ['account', TAB]);
  useFlash(flash);

  const onAnswer = (answer: SettingsAnswer): void => {
    applyAnswer(answer, { host: 'inertia', currentTab: TAB });
  };

  return (
    <>
      <AppBarPage title={title} chips={<span>{tabProps.labels.dateline}</span>} />

      <div className="tasks-shell tasks-shell--page">
        <NotificationsContainer props={tabProps} onAnswer={onAnswer} />
      </div>
    </>
  );
}
