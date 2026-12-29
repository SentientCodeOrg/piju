/**
 * Stats — the container half. Everything between the app bar and the page
 * edge is `StatsView`, imported from the barrel at `../../../ui/app` rather
 * than from its own file (see that barrel's own docblock for why) — a Tier A
 * component that takes props and callbacks and knows nothing below — see
 * `dev-docs/2026-09-06-pijuapp-work-surfaces.md` §5's rule ("a screen is a
 * Tier A view that takes props and callbacks and knows no transport") and
 * `Trash.tsx`/`Usage.tsx` next door, which this file mirrors.
 * `StatsController::show()` and `TaskStatsReport::forScreen()` already built
 * every sentence, date, duration and number this page draws — see
 * `../../../ui/app/StatsView.tsx`'s own docblock — so this file moves no
 * data of its own, only Inertia and the handful of things a Tier A view
 * cannot resolve by itself: a glyph class, and where three of its buttons go.
 *
 * ⚠️ THE MASTHEAD STAYS HERE, ON PURPOSE, THE WAY IT STAYS IN `Trash.tsx`.
 * `AppBarPage` portals into anchors the shell's bar draws —
 * `ReactDOM.createPortal` has no native counterpart at all, so the masthead
 * was never a candidate for the Tier A view to draw. It is reproduced class
 * for class from `stats.blade.php`'s own `<x-app-bar>`: the dateline, a
 * `.dot` and the fire-glyph `.tasks-stats-chip` when `streakChip` is not
 * null, and the "Change your goals" ghost button.
 *
 * ⚠️ THREE CALLBACKS, THREE DESTINATIONS. `/plan` and a board's own path
 * are still Blade, so `onOpenPlan` and `onOpenSpace` are
 * `window.location.assign` — the same split `Workspace.tsx` draws between
 * `onBack` and `onSeeUsage`. `onEditGoals` — the empty-state button and the
 * goals-off link — is `openSettings('account-goals')`, the React settings
 * dialog on its Goals tab, and NOT `router.visit('/account/goals')`: the
 * masthead's own `<Link>` to `goalsHref` never reaches Inertia either, because
 * `installSettingsCapture` (web/settings/capture.ts) turns every click on an
 * `/account/*` anchor into that same dialog — the browser QA of 2026-09-06
 * watched it open on this very page. Blade's empty-state anchor went through
 * the vanilla capture the same way, so a visit here would have been the one
 * door on the product that left the page for a tab every other door opens in
 * place. `/account/goals` has been in `Chrome::REACT` since Phase 5b
 * (`app/Services/Chrome.php:91`); it did not join alongside `/stats`.
 *
 * ⚠️ `icon()` IS THE ONLY TRANSLATION FROM THE WIRE TO THE VIEW. Every glyph
 * in `StatsProps` travels as a Font Awesome class string, because Tier A
 * cannot draw an `<i>` itself — `StatsViewProps.icon` hands the view a
 * function rather than one prop per glyph, since the view asks for a fresh
 * one wherever it needs it (a tile's foot, a badge, a bar's legend swatch).
 *
 * ⚠️ THE FRAME IS THE BLADE PAGE'S FRAME, CLASS FOR CLASS: `.tasks-shell
 * .tasks-shell--page` and inside it `.tasks-pane .tasks-pane--stack
 * .tasks-stats` — exactly what `stats.blade.php` wrapped its content in.
 * `body.app .tasks-pane` (app-shell.css) is the ONE scroll container on a
 * work surface and the thing that carries the page's gutter
 * (`padding: 0 var(--app-pane-pad) var(--app-pane-pad)`, plus the stack's
 * `padding-top`); without it the cards sat four pixels from the bar and the
 * window edge, which the before/after screenshots caught and the user saw at
 * once. Both boxes are plain blocks (the stack pane is deliberately NOT
 * `display: flex`, see the stylesheet), so `StatsView`'s root never meets a
 * parent that shrinks it, and no extra flex wrapper is needed.
 */

import { Link } from '@inertiajs/react';
import React from 'react';

import { StatsView, type StatsProps } from '@piju/ui/components/app/index';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import type { AppScreenProps } from '../../app/types';
import { openSettings } from '../../settings/openStore';
import { useFlash } from '../../system/useFlash';

interface Props extends AppScreenProps, StatsProps {}

export default function Stats({ title, url, flash, appShell, bodyClass, ...screenProps }: Props): React.ReactElement {
  // `appShell`/`bodyClass` ride in on `AppScreenProps` and are read by the
  // layout, never by the screen — named here only so the `...screenProps`
  // spread below does not carry them on into `StatsView` as ignored extras.
  void appShell;
  void bodyClass;

  useChrome(url, title, 'stats');
  useFlash(flash);

  const { labels, goalsHref, planHref, streakChip } = screenProps;

  const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;
  const onEditGoals = (): void => openSettings('account-goals');
  const onOpenPlan = (): void => window.location.assign(planHref);
  const onOpenSpace = (href: string): void => window.location.assign(href);

  return (
    <>
      <AppBarPage
        title={title}
        chips={
          <>
            <span>{labels.dateline}</span>
            {streakChip !== null && (
              <>
                <span className="dot" />
                <span className="tasks-stats-chip">
                  <i className="fas fa-fire" aria-hidden="true" />
                  {streakChip}
                </span>
              </>
            )}
          </>
        }
        actions={
          <Link className="nl-btn nl-btn-ghost nl-btn-sm" href={goalsHref}>
            <i className="fas fa-bullseye" aria-hidden="true" />
            {labels.editGoals}
          </Link>
        }
      />

      <div className="tasks-shell tasks-shell--page">
        <div className="tasks-pane tasks-pane--stack tasks-stats">
          <StatsView
            {...screenProps}
            icon={icon}
            onEditGoals={onEditGoals}
            onOpenPlan={onOpenPlan}
            onOpenSpace={onOpenSpace}
          />
        </div>
      </div>
    </>
  );
}
