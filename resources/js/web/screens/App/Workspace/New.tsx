/**
 * `App/Workspace/New` — the container. `GET /workspace/new`, the only
 * ungated route in the section.
 *
 * `NewView` (Tier A, `resources/js/ui/app/workspace/NewView.tsx`) draws the
 * invitations waiting on an address, the create form and the "which one is
 * default" list; this file supplies Inertia, the app bar, the section shell
 * and `write.ts`'s three writes.
 *
 * ⚠️ `defaultPlan` NOW COMES FROM THE SERVER. `WorkspaceController::blank()`
 * sends `Plans::PLUS`'s key (fix landed in the p14 fix batch that closed this
 * file's three former findings) — passed straight through to `NewView`,
 * which falls back to `plans[0]?.key` only if it is ever absent again.
 *
 * ⚠️ `POST /invitations/{id}/accept` (`InvitationController::take()`) NOW
 * ANSWERS `settingsSaved()`'S ENVELOPE under the panel header — success
 * carries `{ok: true, reload: '/'}`, failure `{ok: false, message}` — so
 * `onAcceptInvitation` reads `saved()`'s `kind` honestly instead of reloading
 * the whole document on every outcome. `reload` is read the same way
 * `onMakeDefault` below already reads it from `ProfileController::
 * chooseWorkspace()`'s JSON.
 *
 * ⚠️ `POST /workspace/new` NOW ANSWERS `reload` TOO. `create()`'s `$extra`
 * carries `workspaceId` and `reload` — the exact destination the Blade
 * redirect used to pick (`/workspace?workspace=$id` for an admin,
 * `/workspace/new` otherwise) — so `onCreate` follows it instead of
 * re-asking this page's own `held` list.
 *
 * ⚠️ `onMakeDefault` IS THE WRITE THIS FILE'S OWN `reload` READING WAS
 * MODELLED ON. `ProfileController::chooseWorkspace()`, asked under the panel
 * header, answers `response()->json(['ok' => true, 'reload' => $back])`
 * directly — bypassing `settingsSaved()` on its own success path — so
 * `result.body.reload` (not `SavedResult`'s own shape) is read for the
 * destination, exactly as the docblock on that controller method describes.
 */

import { router } from '@inertiajs/react';
import React, { useState } from 'react';

import { NewView, type NewViewProps } from '@piju/ui/components/app/workspace/NewView';
import { AppBarPage } from '../../../chrome/AppBarPage';
import { useChrome } from '../../../chrome/useChrome';
import { SectionShell } from '../../../app/workspace/SectionShell';
import { flash as sayFlash } from '../../../seams';
import { useFlash } from '../../../system/useFlash';
import { t } from '../../../t';
import { saved } from '../../../write';
import type { WorkspaceScreenProps } from './types';

type Props = WorkspaceScreenProps<{
  plans: NewViewProps['plans'];
  /** See this file's own docblock — `blank()` now sends `Plans::PLUS`'s key. */
  defaultPlan?: string;
  awaiting: NewViewProps['awaiting'];
  held: NewViewProps['held'];
  text: NewViewProps['text'] & { collaboration: string; newLabel: string };
}>;

export default function New(props: Props): React.ReactElement {
  const { title, url, flash, plans, defaultPlan, awaiting, held, text } = props;

  useChrome(url, title, 'workspace-new');
  useFlash(flash);

  const [notices, setNotices] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [planError, setPlanError] = useState<string | undefined>(undefined);
  const [acceptingId, setAcceptingId] = useState<number | null>(null);
  const [switchingId, setSwitchingId] = useState<number | null>(null);

  async function onCreate(values: { name: string; plan: string }): Promise<void> {
    setCreating(true);
    setNameError(undefined);
    setPlanError(undefined);

    const result = await saved('/workspace/new', { name: values.name, plan: values.plan });

    setCreating(false);

    if (result.kind === 'refused') {
      const nameMessage = result.errors.name?.[0];
      const planMessage = result.errors.plan?.[0];

      setNameError(nameMessage);
      setPlanError(planMessage);
      setNotices(nameMessage === undefined && planMessage === undefined && result.error !== null ? [result.error] : []);

      return;
    }

    setNotices([]);
    if (result.message !== null) sayFlash(result.message, 'success');

    // See this file's own docblock — `create()`'s `$extra` now carries the
    // exact destination the Blade redirect used to pick.
    const reload = typeof result.body.reload === 'string' ? result.body.reload : '/workspace';
    router.visit(reload);
  }

  async function onAcceptInvitation(id: number): Promise<void> {
    setAcceptingId(id);

    const result = await saved(`/invitations/${id}/accept`, {});

    setAcceptingId(null);

    if (result.kind === 'refused') {
      setNotices([result.error ?? t('settings_save_failed')]);

      return;
    }

    setNotices([]);
    if (result.message !== null) sayFlash(result.message, 'success');

    // See this file's own docblock — `take()` now answers `reload` the same
    // way `onMakeDefault` below already reads it.
    const reload = typeof result.body.reload === 'string' ? result.body.reload : '/';
    router.visit(reload);
  }

  async function onMakeDefault(id: number): Promise<void> {
    setSwitchingId(id);

    const result = await saved('/account/workspaces/default', { tenant_id: id, from: 'workspace' });

    setSwitchingId(null);

    if (result.kind === 'refused') {
      setNotices([result.error ?? t('settings_save_failed')]);

      return;
    }

    setNotices([]);
    if (result.message !== null) sayFlash(result.message, 'success');

    const reload = typeof result.body.reload === 'string' ? result.body.reload : '/workspace';
    router.visit(reload);
  }

  return (
    <>
      {/* `new.blade.php:30-33` — the section's own chip, `app.workspace_new`
          ("Start another workspace"), already sent as `text.newLabel`. Every
          other page in the section carries a chip beside the title; without
          this one `/workspace/new` showed "Collaboration" alone. */}
      <AppBarPage title={title} chips={<span>{text.newLabel}</span>} />

      <div className="tasks-shell tasks-shell--page">
        <div className="tasks-pane tasks-pane--stack">
          <SectionShell>
            <NewView
              plans={plans}
              defaultPlan={defaultPlan}
              awaiting={awaiting}
              held={held}
              notices={notices}
              onCreate={onCreate}
              creating={creating}
              nameError={nameError}
              planError={planError}
              onAcceptInvitation={onAcceptInvitation}
              acceptingId={acceptingId}
              onMakeDefault={onMakeDefault}
              switchingId={switchingId}
              joinWaitingIcon={<i className="fas fa-envelope-open-text" aria-hidden="true" />}
              nameIcon={<i className="fas fa-building" aria-hidden="true" />}
              planIcon={<i className="fas fa-gauge-high" aria-hidden="true" />}
              workspacesIcon={<i className="fas fa-building" aria-hidden="true" />}
              joinWaitingIntroIcon={<i className="fas fa-circle-info" aria-hidden="true" />}
              acceptIcon={<i className="fas fa-check" aria-hidden="true" />}
              createIcon={<i className="fas fa-building" aria-hidden="true" />}
              workspacesIntroIcon={<i className="fas fa-circle-info" aria-hidden="true" />}
              text={text}
            />
          </SectionShell>
        </div>
      </div>
    </>
  );
}
