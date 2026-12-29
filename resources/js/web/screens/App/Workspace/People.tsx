/**
 * `App/Workspace/People` — the container. `GET /workspace/people`.
 *
 * `PeopleView` (Tier A, `resources/js/ui/app/workspace/PeopleView.tsx`) draws
 * the roster, the add-or-invite box, the pending-invitations list and the
 * preassign block; this file supplies Inertia, the app bar, the section
 * shell and `write.ts`'s five writes, plus the two DOM acts the view's own
 * docblock names as the container's: the empty-box mint confirm and the
 * clipboard copy.
 *
 * ⚠️ A HARD REQUIREMENT, NAMED BY THE ORCHESTRATOR: `PeopleView` MUST BE
 * REMOUNTED WITH A FRESH `key` AFTER A SUCCESSFUL ADD. `@piju/ui`'s
 * `TextInput` is uncontrolled — no `value` prop, only `defaultValue` — so
 * resetting this container's own `personValue`/`roleValue`/etc. state alone
 * leaves whatever was typed still on screen; only a remount clears the DOM
 * node's own value. `viewKey` increments on every successful `onAddMember`.
 *
 * ⚠️ THE EMPTY-BOX CONFIRM IS READ OFF THE SAME ARGUMENT `onAddMember`
 * RECEIVES, never off a container's own separate copy of what was typed —
 * `PeopleView`'s own docblock: "the container reads `input.person.trim() ===
 * ''` off the SAME argument this view hands it". `people.blade.php:215`'s
 * `onsubmit` confirm, reproduced without a DOM call.
 *
 * ⚠️ `invite-link.js`'S COPY ACKNOWLEDGEMENT WAS READ BEFORE GUESSING THE
 * KEY, per plan §1.3/§9: `js.invite_copied` / `js.invite_copy_failed`
 * (`resources/js/app/invite-link.js:58-61,74`), both already in the `js`
 * group. `text.inviteCopy` (a controller prop) is a different string
 * entirely — the button's own static label.
 */

import { router } from '@inertiajs/react';
import React, { useState } from 'react';

import { PeopleView, type PeopleViewProps } from '@piju/ui/components/app/workspace/PeopleView';
import { AppBarPage } from '../../../chrome/AppBarPage';
import { useChrome } from '../../../chrome/useChrome';
import { SectionShell } from '../../../app/workspace/SectionShell';
import { confirmThen, flash as sayFlash } from '../../../seams';
import { useFlash } from '../../../system/useFlash';
import { t } from '../../../t';
import { saved } from '../../../write';
import type { WorkspaceScreenProps } from './types';

type Props = WorkspaceScreenProps<{
  workspaceName: string;
  seatsChip: string;
  me: PeopleViewProps['me'];
  members: PeopleViewProps['members'];
  memberRoles: PeopleViewProps['memberRoles'];
  invitationUrl: string;
  invitationFor: string | null;
  invitationsPending: PeopleViewProps['invitationsPending'];
  preassign: PeopleViewProps['preassign'];
  text: PeopleViewProps['text'];
}>;

export default function People(props: Props): React.ReactElement {
  const { title, url, flash, workspaceId, canEdit, workspaceName, seatsChip, me, members, memberRoles, invitationUrl, invitationFor, invitationsPending, preassign, text } = props;

  useChrome(url, title, 'workspace-people');
  useFlash(flash);

  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [addingMember, setAddingMember] = useState(false);
  const [viewKey, setViewKey] = useState(0);

  function refresh(only: string[]): void {
    router.visit(window.location.href, { only, preserveState: true, preserveScroll: true, preserveUrl: true });
  }

  function reportRefusal(error: string | null, errors: Record<string, string[]>): void {
    const messages = error !== null ? [error] : Object.values(errors).flat();

    setFormErrors(messages.length > 0 ? messages : [t('settings_save_failed')]);
  }

  async function reallyAddMember(input: {
    role: string;
    person: string;
    teamIds: number[];
    spaceGrants: Array<{ id: number; role: string }>;
  }): Promise<void> {
    setAddingMember(true);
    setFormErrors([]);

    const spacesRole: Record<string, string> = {};
    for (const grant of input.spaceGrants) {
      spacesRole[String(grant.id)] = grant.role;
    }

    const result = await saved(`/workspace/${workspaceId}/people/add`, {
      person: input.person,
      role: input.role,
      teams: input.teamIds,
      spaces: input.spaceGrants.map((grant) => grant.id),
      spaces_role: spacesRole,
    });

    setAddingMember(false);

    if (result.kind === 'refused') {
      reportRefusal(result.error, result.errors);

      return;
    }

    if (result.message !== null) sayFlash(result.message, 'success');
    // See this file's own docblock — the fresh key is what clears the
    // uncontrolled `TextInput`s the add form holds.
    setViewKey((key) => key + 1);
    refresh(['members', 'invitationUrl', 'invitationFor', 'invitationsPending', 'seatsChip']);
  }

  function onAddMember(input: {
    role: string;
    person: string;
    teamIds: number[];
    spaceGrants: Array<{ id: number; role: string }>;
  }): void {
    if (input.person.trim() === '') {
      confirmThen({
        title: text.addLinkConfirm,
        confirm: text.addDo,
        danger: false,
        onConfirm: () => void reallyAddMember(input),
      });

      return;
    }

    void reallyAddMember(input);
  }

  async function onRoleSave(memberId: number, role: string): Promise<void> {
    const result = await saved(`/workspace/${workspaceId}/people/role`, { user_id: memberId, role });

    if (result.kind === 'refused') {
      reportRefusal(result.error, result.errors);

      return;
    }

    setFormErrors([]);
    if (result.message !== null) sayFlash(result.message, 'success');
    refresh(['members']);
  }

  async function onSuspendToggle(memberId: number): Promise<void> {
    const member = members.find((row) => row.id === memberId);

    if (member === undefined) return;

    const result = await saved(`/workspace/${workspaceId}/people/suspend`, {
      user_id: memberId,
      suspended: !member.suspended,
    });

    if (result.kind === 'refused') {
      reportRefusal(result.error, result.errors);

      return;
    }

    setFormErrors([]);
    if (result.message !== null) sayFlash(result.message, 'success');
    refresh(['members']);
  }

  async function reallyRemoveMember(memberId: number): Promise<void> {
    const result = await saved(`/workspace/${workspaceId}/people/remove`, { user_id: memberId });

    if (result.kind === 'refused') {
      reportRefusal(result.error, result.errors);

      return;
    }

    setFormErrors([]);
    if (result.message !== null) sayFlash(result.message, 'success');

    if (memberId === me) {
      // Leaving — this reader can no longer see this workspace's people page.
      router.visit('/workspace');

      return;
    }

    refresh(['members', 'seatsChip']);
  }

  function onRemoveMember(memberId: number): void {
    const member = members.find((row) => row.id === memberId);

    if (member === undefined) return;

    confirmThen({
      title: member.removeConfirm,
      confirm: member.removeLabel,
      danger: true,
      onConfirm: () => void reallyRemoveMember(memberId),
    });
  }

  async function onRevokeInvitation(invitationId: number): Promise<void> {
    const result = await saved(`/workspace/${workspaceId}/invitations/${invitationId}/revoke`, {});

    if (result.kind === 'refused') {
      reportRefusal(result.error, result.errors);

      return;
    }

    setFormErrors([]);
    if (result.message !== null) sayFlash(result.message, 'success');
    refresh(['invitationsPending']);
  }

  function onCopyInviteLink(): void {
    if (invitationUrl === '' || typeof navigator === 'undefined' || navigator.clipboard === undefined) {
      sayFlash(t('invite_copy_failed'), 'warning');

      return;
    }

    navigator.clipboard.writeText(invitationUrl).then(
      () => sayFlash(t('invite_copied'), 'success'),
      () => sayFlash(t('invite_copy_failed'), 'warning')
    );
  }

  return (
    <>
      <AppBarPage
        title={title}
        chips={
          <>
            <span>{workspaceName}</span>
            <span className="dot" />
            <span>{seatsChip}</span>
          </>
        }
      />

      <div className="tasks-shell tasks-shell--page">
        <div className="tasks-pane tasks-pane--stack">
          <SectionShell>
            <PeopleView
              key={viewKey}
              me={me}
              canEdit={canEdit}
              members={members}
              memberRoles={memberRoles}
              invitationUrl={invitationUrl}
              invitationFor={invitationFor}
              onCopyInviteLink={onCopyInviteLink}
              invitationsPending={invitationsPending}
              preassign={preassign}
              onAddMember={onAddMember}
              addingMember={addingMember}
              onRoleSave={onRoleSave}
              onSuspendToggle={onSuspendToggle}
              onRemoveMember={onRemoveMember}
              onRevokeInvitation={onRevokeInvitation}
              formErrors={formErrors}
              peopleIcon={<i className="fas fa-users" aria-hidden="true" />}
              addIcon={<i className="fas fa-user-plus" aria-hidden="true" />}
              copyIcon={<i className="fas fa-copy" aria-hidden="true" />}
              addDoIcon={<i className="fas fa-user-plus" aria-hidden="true" />}
              text={text}
            />
          </SectionShell>
        </div>
      </div>
    </>
  );
}
