/**
 * System › Overview: the `/system` landing screen — the container.
 *
 * ⚠️ THIS IS THE CONTAINER, NOT THE SCREEN. The health cards and the "Needs
 * you" list are `../../../ui/system/OverviewView`, a Tier A component that
 * takes props and callbacks and knows nothing below. This file is what is
 * left once that moved out: Inertia (`useChrome`, `router.visit`), the app
 * bar, the flash, and the two heading icons `OverviewView` cannot draw
 * itself (`<i>` is DOM). See `../Trash.tsx` for the worked example,
 * `dev-docs/2026-09-05-pijuapp-react-frontend.md` §18 for the rule, and
 * `Jobs.tsx`'s own `queueIcon` etc. for the same shape of prop.
 *
 * ⚠️ EVERY SENTENCE ARRIVES ALREADY TRANSLATED AND FORMATTED, exactly as
 * `Jobs.tsx` states for its own screen — nothing here looks anything up or
 * formats a date or a number. The whole of what this screen draws sits under
 * the one `overview` prop; this file only unpacks it onto `OverviewView` and
 * adds the callback that view has no transport of its own to make.
 *
 * ⚠️ `onOpen` IS `router.visit`, NEVER A FULL PAGE LOAD. `/system/jobs`,
 * `/system/non-profits`, `/system/spaces` and `/system/workspaces` — every
 * alert target this screen links to — are themselves React destinations
 * already in `App\Services\Chrome::REACT`, so a visit tears down only this
 * screen and mounts the next one in its place, the same shell staying put.
 * Reaching for `window.location.assign()` here would full-load the document
 * for a hop that never needed to leave React at all — see `Workspaces.tsx`'s
 * own docblock for the same distinction drawn the other way, between a
 * React destination and one that genuinely is not.
 */

import { router } from '@inertiajs/react';
import React from 'react';

import { OverviewView, type OverviewAlert, type OverviewCard } from '@piju/ui/components/system/OverviewView';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import type { SystemScreenProps } from '../../system/types';
import { useFlash } from '../../system/useFlash';

interface OverviewData {
  hint: string;
  healthLabel: string;
  attentionLabel: string;
  allClear: string;
  cards: OverviewCard[];
  alerts: OverviewAlert[];
}

export interface OverviewProps extends SystemScreenProps {
  overview: OverviewData;
}

export default function Overview({ overview, title, url, flash }: OverviewProps): React.ReactElement {
  // ⚠️ BOTH KEYS, EVERY TIME. `/system` lights the rail's `system` item and
  // this screen's own tab at once — see `useChrome`'s own docblock.
  useChrome(url, title, ['system', 'system-overview']);
  useFlash(flash);

  const onOpen = (href: string): void => {
    router.visit(href);
  };

  return (
    <>
      <AppBarPage title={title} />

      <div className="tasks-shell tasks-shell--page">
        <OverviewView
          hint={overview.hint}
          healthLabel={overview.healthLabel}
          attentionLabel={overview.attentionLabel}
          allClear={overview.allClear}
          cards={overview.cards}
          alerts={overview.alerts}
          onOpen={onOpen}
          healthIcon={<i className="fas fa-heart-pulse" aria-hidden="true" />}
          attentionIcon={<i className="fas fa-bell" aria-hidden="true" />}
        />
      </div>
    </>
  );
}
