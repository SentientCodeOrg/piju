/**
 * `App/Join` — the container for the signed-in half of `GET /join/{token}`,
 * the last work-surface Blade page to cross
 * (`resources/views/app/join.blade.php`, now gone).
 * `JoinView` (Tier A, `resources/js/ui/app/JoinView.tsx`) draws the five
 * states `InvitationController::joinAppProps()` already resolved; this file
 * supplies Inertia, the app bar and the accept write. The guest half of the
 * same route (nobody signed in) is `Auth/Join` over `ui/auth/JoinView` — a
 * narrow centred card, not this work surface — and is untouched.
 *
 * ⚠️ `onAccept` IS `router.post`, NOT `saved()`. `InvitationController::
 * accept()` is a plain `redirect('/join/'.$token)->withErrors(...)` on
 * refusal or `redirect('/')` on success — exactly the document POST-redirect
 * `join.blade.php`'s own `<form method="POST" action="...">` made — so
 * Inertia's router follows the same redirect and re-renders whichever page
 * it lands on, flash and all, rather than reading a JSON envelope no route
 * here sends.
 *
 * ⚠️ `error` READS THE SAME SHARED `errors` PROP THE AUTH SCREENS DO
 * (`Object.values(props.errors)[0] ?? null`) — `HandleInertiaRequests`
 * extends Inertia's own `Middleware`, which shares `errors` on every
 * response, so a refused accept's flashed `withErrors(['invitation' => ...])`
 * arrives here the same way it already does on `ResetPassword`/`Login`. This
 * is `$errors->first()`, Blade's own top-of-page `uk-alert-danger`.
 *
 * ⚠️ `icon()` IS THE ONLY TRANSLATION FROM THE WIRE TO THE VIEW, same as
 * every other work-surface screen — every glyph on this page travels as a
 * full Font Awesome class string.
 */

import { router } from '@inertiajs/react';
import React from 'react';

import { JoinView, type JoinState } from '@piju/ui/components/app/JoinView';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import type { AppScreenProps } from '../../app/types';
import { useFlash } from '../../system/useFlash';

interface Props extends AppScreenProps {
  token: string;
  /** `$invitation['tenant_name']` — the app-bar chip, `null` in the `unknown` state only (Blade's own `@if ($invitation !== null)`). */
  tenantChip: string | null;
  state: JoinState;
  errors: Record<string, string>;
}

export default function Join({ title, url, flash, token, tenantChip, state, errors }: Props): React.ReactElement {
  useChrome(url, title, null);
  useFlash(flash);

  const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;
  const error = Object.values(errors)[0] ?? null;

  function onAccept(): void {
    router.post(`/join/${token}`);
  }

  function onGoHome(): void {
    router.visit('/');
  }

  function onSeeWorkspaces(): void {
    router.visit('/workspace/new');
  }

  return (
    <>
      <AppBarPage title={title} chips={tenantChip === null ? undefined : <span>{tenantChip}</span>} />

      <div className="tasks-shell tasks-shell--page tasks-join">
        <JoinView state={state} error={error} icon={icon} onAccept={onAccept} onGoHome={onGoHome} onSeeWorkspaces={onSeeWorkspaces} />
      </div>
    </>
  );
}
