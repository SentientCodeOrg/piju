/**
 * System › Desktop app / Mobile app — the container for
 * `@piju/ui/components/system/AppsView`. One screen serves both tabs; `kind`
 * says which, and lights the matching rail item.
 */

import { router } from '@inertiajs/react';
import React from 'react';

import {
  AppsView,
  type AppsCard,
  type AppsInstallRow,
  type AppsVersionRow,
  type AppsViewLabels,
} from '@piju/ui/components/system/AppsView';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import type { SystemScreenProps } from '../../system/types';
import { useFlash } from '../../system/useFlash';

interface Props extends SystemScreenProps {
  kind: 'desktop' | 'mobile';
  cards: AppsCard[];
  versions: AppsVersionRow[];
  installs: AppsInstallRow[];
  showApp: boolean;
  countChip: string;
  pager: {
    showing: string;
    hasPrevious: boolean;
    hasNext: boolean;
    previousUrl: string | null;
    nextUrl: string | null;
  };
  labels: AppsViewLabels;
}

export default function Apps({
  title,
  url,
  flash,
  kind,
  cards,
  versions,
  installs,
  showApp,
  countChip,
  pager,
  labels,
}: Props): React.ReactElement {
  useChrome(url, title, ['system', `system-apps-${kind}`]);
  useFlash(flash);

  return (
    <>
      <AppBarPage title={title} chips={<span>{countChip}</span>} />

      <div className="tasks-shell tasks-shell--page">
        <AppsView
          cards={cards}
          versions={versions}
          installs={installs}
          showApp={showApp}
          pager={pager}
          labels={labels}
          onOpen={(href) => router.visit(href)}
          onPreviousPage={() => {
            if (pager.previousUrl !== null) router.get(pager.previousUrl);
          }}
          onNextPage={() => {
            if (pager.nextUrl !== null) router.get(pager.nextUrl);
          }}
        />
      </div>
    </>
  );
}
