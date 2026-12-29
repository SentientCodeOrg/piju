/**
 * Account › Calendars, as a full Inertia page.
 *
 * ⚠️ A WRAPPER, NOT A SCREEN. Everything between the app bar and the page edge
 * is `../../settings/tabs/CalendarFeeds` — the SAME container the settings
 * dialog renders, which in turn draws the Tier A `CalendarFeedsView`. That is
 * the whole point of the module layout in
 * dev-docs/2026-09-05-react-settings-dialog.md §3.4: the form logic exists
 * once, and this file is the ~25 lines that give it a masthead and a rail.
 *
 * ⚠️ THE SECTION SWITCH IS AN INERTIA VISIT HERE, AND ONLY HERE. `?section=`
 * is a URL somebody can bookmark and the server builds only the section it
 * names, so on a page it has to move the address bar; inside the dialog the
 * container re-fetches instead, because the dialog deliberately puts nothing
 * in the address bar at all (plan §8).
 *
 * ⚠️ THE WRITES ARE STILL `fetch`, NOT `router.post` — see the container's own
 * docblock. What this file adds is the seam the answers go through:
 * `applyAnswer` is the one place a whole-page consequence is applied, on both
 * hosts.
 *
 * ⚠️ IN `Chrome::REACT` SINCE THE FLIP. `/account/calendar-feeds` is an
 * Inertia visit now, not the full page load every batch commit deliberately
 * kept it as while the vanilla modal was still shipping (plan §5).
 */

import { router } from '@inertiajs/react';
import React, { useCallback } from 'react';

import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import { useFlash } from '../../system/useFlash';
import { applyAnswer, type SettingsAnswer } from '../../settings/answers';
import CalendarFeeds, { type CalendarFeedsProps } from '../../settings/tabs/CalendarFeeds';

const TAB = 'account-calendar-feeds';

export default function CalendarFeedsScreen(props: CalendarFeedsProps): React.ReactElement {
  useChrome(props.url, props.title, ['account', TAB]);
  useFlash(props.flash);

  const onAnswer = useCallback((answer: SettingsAnswer): void => {
    applyAnswer(answer, { host: 'inertia', currentTab: TAB });
  }, []);

  const onSection = useCallback((section: string): void => {
    router.get(`/account/calendar-feeds?section=${encodeURIComponent(section)}`);
  }, []);

  return (
    <>
      <AppBarPage title={props.title} chips={<span>{props.dateline}</span>} />

      <div className="tasks-shell tasks-shell--page tasks-feeds">
        <CalendarFeeds props={props} onAnswer={onAnswer} onSection={onSection} />
      </div>
    </>
  );
}
