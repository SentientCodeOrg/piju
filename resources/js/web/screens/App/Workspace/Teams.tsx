/**
 * `App/Workspace/Teams` — the container. `GET /workspace/teams`.
 *
 * `TeamsView` (Tier A, `resources/js/ui/app/workspace/TeamsView.tsx`) draws
 * the tier line or the locked notice, and the team grid; the app bar's own
 * count chip, "Show archived" toggle and "New team" button are the
 * container's, matching `teams.blade.php:17-41` (the app-bar slot, not
 * `teams-body.blade.php`) — see that view's own docblock.
 *
 * ⚠️ SEVEN WRITES, ALL OUTSIDE `/workspace`, ALL ENVELOPE D
 * (`ResolvesTaskAccess`'s `{success}` shape) — `write.ts`'s `post()`, never
 * `saved()`, matches plan §8's own rule: this page does not port these
 * writes to `settingsSaved()`.
 *
 * ⚠️ RENAME IS OPTIMISTIC AND QUIET, MATCHING `team-admin.js`'s OWN SPLIT
 * (plan §1.5). `TeamCard`'s name field already shows whatever was typed —
 * nothing here rolls it back — so a successful rename re-asks nothing (the
 * screen already looks right) and a refused one only says so through a
 * toast (`js.settings_save_failed`), never a field error.
 *
 * ⚠️ THE CREATE-TEAM DIALOG IS THIS FILE'S OWN. `TeamsView`'s own docblock:
 * "no create-team form here either... a Tier B concern the container owns".
 * `team-admin.js`'s own UIkit modal is gone with the flip; this is a small
 * inline panel behind the app bar's "New team" button, in the same plain-DOM
 * vocabulary `DeleteDialog.tsx`/`ImagePicker.tsx` already use.
 *
 * ⚠️ THE ASSIGNABLE POOL ARRIVES ONCE AND IS SPREAD INTO EACH CARD HERE.
 * `TeamController::index()` sends one top-level `assignable` because the whole
 * list is narrowed to one workspace, so every card's pool is the same array —
 * repeating it per row cost ~400 kB at 60 teams x 150 admins, over the 200 kB
 * props budget `TeamsSettingsScreenTest` holds this screen to. Denormalising
 * on this side of the wire is what keeps `TeamsView`/`TeamCard` (Tier A)
 * reading one already-scoped `team.assignable`, unchanged: the saving is the
 * bytes, and the spread shares the one array rather than copying it.
 *
 * ⚠️ `icon` (WORK SURFACES PAGE 14 FIX BATCH) IS THE SAME
 * `(glyph: string) => <i className={glyph} aria-hidden="true" />` FACTORY
 * `Home.tsx`/`Files.tsx`/`Spaces.tsx` ALREADY DEFINE — Tier A's `TeamCard`
 * needs a real Font Awesome glyph for its archive/restore/delete buttons and
 * cannot draw `<i>` itself. The picker's placeholder and its "no
 * matches" line are `text.memberSearch`/`text.memberNoMatches`, added to
 * `TeamController`'s bag with the page: a sentence the screen cannot change
 * before the server speaks again is a prop, never a literal.
 */

import { Link, router } from '@inertiajs/react';
import React, { useMemo, useState } from 'react';

import { TeamsView, type TeamsViewProps } from '@piju/ui/components/app/workspace/TeamsView';
import { AppBarPage } from '../../../chrome/AppBarPage';
import { useChrome } from '../../../chrome/useChrome';
import { SectionShell } from '../../../app/workspace/SectionShell';
import { confirmThen, flash as sayFlash } from '../../../seams';
import { useFlash } from '../../../system/useFlash';
import { t } from '../../../t';
import { post } from '../../../write';
import type { WorkspaceScreenProps } from './types';


const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;

/** What the server sends per row — the pool is hoisted out of it. */
type ServerTeam = Omit<TeamsViewProps['teams'][number], 'assignable'>;

type Props = WorkspaceScreenProps<{
  canEditTeams: boolean;
  showArchived: boolean;
  planAllowsTeams: boolean;
  tierLine: string;
  tierChangeHref: string;
  lockedHeading: string | null;
  lockedLines: string[];
  lockedGoHref: string;
  teams: ServerTeam[];
  /** The workspace's whole pool, sent once — see this file's own docblock. */
  assignable: TeamsViewProps['teams'][number]['assignable'];
  countChip: string;
  archiveToggleHref: string;
  archiveToggleLabel: string;
  text: TeamsViewProps['text'] & { newTeam: string };
}>;

export default function Teams(props: Props): React.ReactElement {
  const { title, url, flash, canEditTeams, showArchived, planAllowsTeams, tierLine, tierChangeHref, lockedHeading, lockedLines, teams, assignable, countChip, archiveToggleHref, archiveToggleLabel, text } = props;

  useChrome(url, title, 'workspace-teams');
  useFlash(flash);

  // One array, shared by every card — never a copy per row.
  const teamsWithPool = useMemo(
    () => teams.map((team) => ({ ...team, assignable })),
    [teams, assignable]
  );

  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createBusy, setCreateBusy] = useState(false);

  function refresh(only: string[]): void {
    router.visit(window.location.href, { only, preserveState: true, preserveScroll: true, preserveUrl: true });
  }

  function reportFailure(error: string | null): void {
    sayFlash(error ?? t('settings_save_failed'), 'danger');
  }

  async function onCreate(): Promise<void> {
    if (createName.trim() === '' || createBusy) return;

    setCreateBusy(true);

    const result = await post('/teams', { name: createName.trim(), tenant_id: props.workspaceId });

    setCreateBusy(false);

    if (result.kind !== 'ok') {
      reportFailure(result.kind === 'refused' ? result.error : null);

      return;
    }

    setCreateOpen(false);
    setCreateName('');
    refresh(['teams', 'countChip']);
  }

  async function onRenameTeam(teamId: number, name: string): Promise<void> {
    const result = await post(`/teams/${teamId}/update`, { name });

    if (result.kind !== 'ok') {
      reportFailure(result.kind === 'refused' ? result.error : null);
    }
    // Quiet on success — see this file's own docblock.
  }

  async function onArchiveTeam(teamId: number): Promise<void> {
    const result = await post(`/teams/${teamId}/archive`, {});

    if (result.kind !== 'ok') {
      reportFailure(result.kind === 'refused' ? result.error : null);

      return;
    }

    refresh(['teams', 'countChip']);
  }

  async function onRestoreTeam(teamId: number): Promise<void> {
    const result = await post(`/teams/${teamId}/restore`, {});

    if (result.kind !== 'ok') {
      reportFailure(result.kind === 'refused' ? result.error : null);

      return;
    }

    refresh(['teams', 'countChip']);
  }

  async function reallyDeleteTeam(teamId: number): Promise<void> {
    const result = await post(`/teams/${teamId}/delete`, {});

    if (result.kind !== 'ok') {
      reportFailure(result.kind === 'refused' ? result.error : null);

      return;
    }

    refresh(['teams', 'countChip']);
  }

  function onDeleteTeam(teamId: number): void {
    // Plan §1.5: "Delete confirmation goes through `web/seams.ts`'s
    // `TasksConfirm` with `app.delete_team_hint` as a prop" — `text.deleteTeam`
    // (`app.delete`) and `text.deleteTeamHint` are both already-finished
    // server strings; nothing here composes a new sentence.
    confirmThen({
      title: text.deleteTeam,
      body: text.deleteTeamHint,
      danger: true,
      onConfirm: () => void reallyDeleteTeam(teamId),
    });
  }

  async function onAddMember(teamId: number, userId: number): Promise<void> {
    const result = await post(`/teams/${teamId}/members`, { admin_id: userId });

    if (result.kind !== 'ok') {
      reportFailure(result.kind === 'refused' ? result.error : null);

      return;
    }

    refresh(['teams']);
  }

  async function onRemoveMember(teamId: number, userId: number): Promise<void> {
    const result = await post(`/teams/${teamId}/members/remove`, { admin_id: userId });

    if (result.kind !== 'ok') {
      reportFailure(result.kind === 'refused' ? result.error : null);

      return;
    }

    refresh(['teams']);
  }

  const onGoToPlan = (): void => router.visit(tierChangeHref);

  return (
    <>
      <AppBarPage
        title={title}
        chips={
          <>
            <span>{countChip}</span>
            {showArchived && (
              <>
                <span className="dot" />
                <strong>{text.archived}</strong>
              </>
            )}
          </>
        }
        actions={
          <>
            <Link className="nl-btn nl-btn-ghost nl-btn-sm" href={archiveToggleHref}>
              <i className="fas fa-box-archive" aria-hidden="true" />
              {archiveToggleLabel}
            </Link>

            {canEditTeams && planAllowsTeams && (
              <button
                className="nl-btn nl-btn-primary nl-btn-sm"
                type="button"
                id="tasks-new-team"
                onClick={() => setCreateOpen((open) => !open)}
              >
                <i className="fas fa-plus" aria-hidden="true" />
                {text.newTeam}
              </button>
            )}
          </>
        }
      />

      <div className="tasks-shell tasks-shell--page">
        <div className="tasks-pane tasks-pane--stack">
          <SectionShell>
            {createOpen && (
              <div className="tasks-workspace-rename" data-testid="workspace-new-team-panel">
                <label className="tasks-drawer-label" htmlFor="new-team-name">
                  {text.teamName}
                </label>
                <input
                  className="uk-input uk-form-small"
                  id="new-team-name"
                  type="text"
                  autoFocus
                  maxLength={120}
                  disabled={createBusy}
                  value={createName}
                  onChange={(event) => setCreateName(event.target.value)}
                />
                <button
                  className="uk-button uk-button-default"
                  type="button"
                  disabled={createBusy}
                  onClick={() => {
                    setCreateOpen(false);
                    setCreateName('');
                  }}
                >
                  {/* No `app.` key for a generic Cancel exists in this screen's
                      own text bag — the same `js`-group fallback GeneralView's
                      rename form uses for its own Cancel button (plan §1.1's
                      own note on `text.cancel`). */}
                  {t('confirm_cancel')}
                </button>
                <button
                  className="nl-btn nl-btn-primary nl-btn-sm"
                  type="button"
                  disabled={createBusy || createName.trim() === ''}
                  onClick={() => void onCreate()}
                >
                  {text.newTeam}
                </button>
              </div>
            )}

            <TeamsView
              canEditTeams={canEditTeams}
              tierLine={tierLine}
              lockedHeading={lockedHeading}
              lockedLines={lockedLines}
              teams={teamsWithPool}
              text={text}
              onRenameTeam={(teamId, name) => void onRenameTeam(teamId, name)}
              onArchiveTeam={(teamId) => void onArchiveTeam(teamId)}
              onRestoreTeam={(teamId) => void onRestoreTeam(teamId)}
              onDeleteTeam={onDeleteTeam}
              onAddMember={(teamId, userId) => void onAddMember(teamId, userId)}
              onRemoveMember={(teamId, userId) => void onRemoveMember(teamId, userId)}
              onGoToPlan={onGoToPlan}
              lockIcon={<i className="fas fa-lock" aria-hidden="true" />}
              tierIcon={<i className="fas fa-gem" aria-hidden="true" />}
              emptyIcon={<i className="fas fa-users" aria-hidden="true" />}
              icon={icon}
              addMemberSearchPlaceholder={text.memberSearch}
              addMemberNoMatches={text.memberNoMatches}
            />
          </SectionShell>
        </div>
      </div>
    </>
  );
}
