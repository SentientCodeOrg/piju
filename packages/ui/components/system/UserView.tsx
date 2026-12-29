/**
 * System › one account's body: everything a superadmin needs to answer "what
 * is wrong with THIS one" — identity, workspaces, teams, how they sign in,
 * invitations, what an erasure would take, the two verbs, and recovery.
 *
 * ⚠️ TIER A. Draws with `@piju/ui` primitives and the shared `/system`
 * vocabulary — `SystemTable`, `Heading`, `Hint`, `StatCard`/`StatGrid`,
 * `Chip`, `TextLink`, `Button`, `ConfirmPanel` — and reads colours from
 * `useTokens()`. The app bar and the transport
 * (`router.get`/`router.post`) stay in the container,
 * `resources/js/web/screens/System/User.tsx`.
 *
 * ⚠️ EVERY SENTENCE ARRIVES FINISHED. `SystemUsersController::person()`
 * builds every date, count and translated word server-side and decides
 * `verb` itself from `last_admin_of` — this component draws
 * from that word and never re-derives it. See
 * `docs/handbook/frontend/react.md` §13.
 *
 * ⚠️ `verb` IS ONE OF THREE WORDS, NOT TWO BOOLEANS. `'self'` draws neither
 * verb — the reader is looking at their own account, and the controller
 * refuses both anyway. `'last-admin'` still offers suspend
 * (the controller allows it) but explain, instead of drawing the delete
 * button, why a deletion would be refused; `'open'` offers it.
 *
 * ⚠️ RECOVERY VERBS ARE OPAQUE TO THIS COMPONENT, THE SAME AS `verb` ABOVE.
 * `person.recovery.verbs` already IS the list of what this reader may do to
 * this account — which keys exist, whether one is `danger`, and what its
 * dialog says are all decided server-side. This component only draws the
 * array in the order it arrives and confirms whichever entry was pressed; it
 * never filters, reorders or invents a reason one is missing.
 *
 * ⚠️ `pending` IS A DISCRIMINATED UNION, NOT A BARE STRING — closing a real
 * defect. The first pass named `pending` as `string | null` with `'delete'`
 * as a sentinel sharing the same namespace as `person.recovery.verbs[].key`,
 * a server-supplied value this component never validates. A recovery verb
 * happening to be keyed `'delete'` would have matched the sentinel — because
 * `deletePending` was checked before `pendingVerb` — and pressing it would
 * have opened the ACCOUNT-DELETION dialog, confirming which erases the
 * account across every workspace it is in. Only naming discipline in a
 * hand-written controller array kept that from happening; nothing in this
 * file did. `PendingVerb` below (`{ kind: 'delete' }` vs
 * `{ kind: 'recovery', key: string }`) makes the two spaces incapable of
 * overlapping by construction — a recovery verb keyed `'delete'` now carries
 * `kind: 'recovery'` and can never be read as the deletion sentinel, whatever
 * string `key` holds.
 *
 * ⚠️ ONE `ConfirmPanel` IS EVER MOUNTED, BUT IT RENDERS IN TWO PLACES — under
 * the verbs section for a deletion, under the recovery section for a
 * recovery verb — so the dialog always sits next to the button that opened
 * it rather than at the bottom of the page, off-screen on a short viewport.
 * `pending`'s single state slot is still what keeps two confirmations from
 * ever being open at once over the same account: `pending.kind` selects
 * which of the two call sites actually renders a panel, and the other
 * renders nothing, so only one `ConfirmPanel` is ever in the tree.
 */

import React, { useState } from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button } from '@piju/ui/components/system/Button';
import { Chip } from './Chip';
import { ConfirmPanel } from './ConfirmPanel';
import { Heading, Hint } from './Hint';
import { StatCard, StatGrid } from './StatCard';
import { SystemTable, type SystemRow } from './SystemTable';
import { TextLink } from './TextLink';

export interface UserViewLabelValue {
  label: string;
  value: string;
}

export interface UserViewWorkspaceRow {
  id: number;
  href: string;
  name: string;
  personalChip: string | null;
  role: string;
  plan: string;
  joined: string;
  state: { label: string; chip: boolean };
}

export interface UserViewDeviceRow {
  device: string;
  when: string;
  trusted: string;
}

export interface UserViewAppRow {
  app: string;
  device: string;
  version: string;
  lastUsed: string;
}

export interface UserViewRecoveryVerb {
  key: string;
  label: string;
  tone: 'ghost' | 'danger';
  title: string;
  body: string;
  note: string | null;
  /** ⚠️ NULL FOR EVERY VERB BUT `superadmin-grant`. Granting superadmin is
   *  the largest privilege escalation in the product, so the controller now
   *  asks for it to be typed back, the same way a deletion does; every other
   *  verb stays a plain confirm. `null` here draws no typed field at all —
   *  see the mapping onto `ConfirmPanel.typedLabel` below. */
  typedLabel: string | null;
  confirmLabel: string;
  danger: boolean;
}

export interface UserViewPerson {
  id: number;
  name: string;
  /** Already public in `chips`' last entry — carried again so the container
   *  can build the suspend verb's body without parsing translated text. */
  active: boolean;
  chips: string[];
  back: string;
  identity: UserViewLabelValue[];
  workspaces: UserViewWorkspaceRow[];
  noWorkspaces: string;
  workspacesCapped: string | null;
  teams: string[];
  noTeams: string;
  teamsCapped: string | null;
  signin: { note: string; cards: UserViewLabelValue[] };
  identities: string[];
  identitiesCapped: string | null;
  devices: UserViewDeviceRow[];
  devicesCapped: string | null;
  apps: UserViewAppRow[];
  invitations: UserViewLabelValue[];
  footprint: {
    goes: UserViewLabelValue[];
    goesHint: string;
    none: string;
    stays: UserViewLabelValue[];
    staysHint: string;
  };
  verb: 'self' | 'last-admin' | 'open';
  verbHint: string | null;
  suspendLabel: string | null;
  delete: { body: string; note: string; typedLabel: string } | null;
  recovery: { verbs: UserViewRecoveryVerb[]; blockedHint: string | null };
}

export interface UserViewLabels {
  back: string;
  identity: string;
  workspaces: string;
  colWorkspace: string;
  colRole: string;
  colTier: string;
  colJoined: string;
  colState: string;
  teams: string;
  signin: string;
  identities: string;
  devices: string;
  colDevice: string;
  colWhen: string;
  colTrusted: string;
  apps: string;
  noApps: string;
  colApp: string;
  colAppDevice: string;
  colVersion: string;
  colLastSeen: string;
  invitations: string;
  footprint: string;
  verbs: string;
  delete: string;
  dialogCancel: string;
  recovery: string;
  recoveryNote: string;
}

export interface UserViewProps {
  person: UserViewPerson;
  labels: UserViewLabels;

  onBack: (href: string) => void;
  onOpenWorkspace: (href: string) => void;
  onSuspend: () => void;
  onDelete: (typed: string) => void;
  /** `typed` is whatever the panel's typed field held on confirm — the
   *  address of a superadmin grant it drew one for, or `''` when the pressed
   *  verb's `typedLabel` was `null` and no field was drawn at all. */
  onRecover: (key: string, typed: string) => void;
}

/**
 * Which confirmation dialog `UserView`'s one `pending` state slot names, or
 * neither (`null`). `kind` is the whole point: `'delete'` and `'recovery'`
 * are drawn from a fixed, hand-written set of two, so a server-supplied
 * `person.recovery.verbs[].key` — arbitrary, opaque `string`, per the file's
 * own docblock — can never be mistaken for the deletion sentinel merely by
 * matching its spelling. See the ⚠️ at the top of this file for the defect
 * this closed.
 */
type PendingVerb = { kind: 'delete' } | { kind: 'recovery'; key: string };

export function UserView(props: UserViewProps): React.ReactElement {
  const tokens = useTokens();
  // Which verb's dialog is open, or none. See the file's own docblock on why
  // this is a discriminated union rather than a bare string sentinel — the
  // shape itself is what stops a recovery verb keyed 'delete' from ever
  // being read as the deletion sentinel.
  const [pending, setPending] = useState<PendingVerb | null>(null);
  const { person, labels } = props;

  const pendingVerb =
    pending !== null && pending.kind === 'recovery'
      ? (person.recovery.verbs.find((verb) => verb.key === pending.key) ?? null)
      : null;
  const deletePending = pending !== null && pending.kind === 'delete' && person.delete !== null;

  // ⚠️ TWO SEPARATE PANEL DESCRIPTORS, NOT ONE SHARED ONE — each is drawn
  // from its own section below (verbs for delete, recovery for a recovery
  // verb) so the dialog sits next to the button that opened it. `pending`'s
  // single state slot still guarantees at most one of the two is non-null at
  // a time, so at most one `ConfirmPanel` is ever mounted.
  const deleteConfirmPanel =
    deletePending && person.delete !== null
      ? {
          title: labels.delete,
          body: person.delete.body,
          note: person.delete.note as string | undefined,
          typedLabel: person.delete.typedLabel as string | undefined,
          confirmLabel: labels.delete,
          danger: true,
          testID: 'system-user-delete',
        }
      : null;

  const recoveryConfirmPanel =
    pendingVerb !== null
      ? {
          title: pendingVerb.title,
          body: pendingVerb.body as string | undefined,
          note: pendingVerb.note ?? undefined,
          // ⚠️ NULL MAPS TO `undefined`, THE SAME AS `note` ABOVE — a verb
          // with no `typedLabel` must draw no typed field, exactly as before
          // this contract existed. Only `superadmin-grant` sets one.
          typedLabel: pendingVerb.typedLabel ?? undefined,
          confirmLabel: pendingVerb.confirmLabel,
          danger: pendingVerb.danger,
          testID: `system-user-recovery-${pendingVerb.key}`,
        }
      : null;

  const styles = StyleSheet.create({
    root: {
      gap: 20,
    },
    chipsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    workspaceCell: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6,
    },
    section: {
      gap: 10,
    },
  });

  const workspaceRows: SystemRow[] = person.workspaces.map((workspace) => ({
    key: workspace.id,
    testID: `system-user-workspace-${workspace.id}`,
    cells: [
      <View key="name" style={styles.workspaceCell}>
        <TextLink label={workspace.name} onPress={() => props.onOpenWorkspace(workspace.href)} />
        {workspace.personalChip !== null && <Chip label={workspace.personalChip} />}
      </View>,
      workspace.role,
      <Chip key="plan" label={workspace.plan} />,
      workspace.joined,
      workspace.state.chip ? <Chip key="state" label={workspace.state.label} /> : workspace.state.label,
    ],
  }));

  const deviceRows: SystemRow[] = person.devices.map((device, index) => ({
    key: index,
    cells: [device.device, device.when, device.trusted],
  }));

  const appRows: SystemRow[] = person.apps.map((app, index) => ({
    key: index,
    cells: [app.app, app.device, app.version, app.lastUsed],
  }));

  return (
    <View style={styles.root}>
      <TextLink label={labels.back} onPress={() => props.onBack(person.back)} testID="system-user-back" />

      <View style={styles.chipsRow} testID="system-user-chips">
        {person.chips.map((chip, index) => (
          <Chip key={index} label={chip} />
        ))}
      </View>

      <View style={styles.section}>
        <Heading label={labels.identity} />
        <StatGrid>
          {person.identity.map((item, index) => (
            <StatCard key={index} label={item.label} value={item.value} />
          ))}
        </StatGrid>
      </View>

      <View style={styles.section}>
        <Heading label={labels.workspaces} />
        {person.workspaces.length === 0 ? (
          <Hint>{person.noWorkspaces}</Hint>
        ) : (
          <>
            <SystemTable
              testID="system-user-workspaces"
              accessibilityLabel={labels.workspaces}
              columns={[
                { label: labels.colWorkspace, flex: 1.8, minWidth: 160 },
                { label: labels.colRole, flex: 1, minWidth: 100 },
                { label: labels.colTier, flex: 1, minWidth: 90 },
                { label: labels.colJoined, flex: 1, minWidth: 110 },
                { label: labels.colState, flex: 1, minWidth: 100 },
              ]}
              rows={workspaceRows}
              emptyMessage={person.noWorkspaces}
            />
            {person.workspacesCapped !== null && <Hint>{person.workspacesCapped}</Hint>}
          </>
        )}
      </View>

      <View style={styles.section}>
        <Heading label={labels.teams} />
        {person.teams.length === 0 ? (
          <Hint>{person.noTeams}</Hint>
        ) : (
          <>
            <View style={styles.chipsRow}>
              {person.teams.map((team, index) => (
                <Chip key={index} label={team} />
              ))}
            </View>
            {person.teamsCapped !== null && <Hint>{person.teamsCapped}</Hint>}
          </>
        )}
      </View>

      <View style={styles.section}>
        <Heading label={labels.signin} />
        <Hint>{person.signin.note}</Hint>
        <StatGrid>
          {person.signin.cards.map((card, index) => (
            <StatCard key={index} label={card.label} value={card.value} />
          ))}
        </StatGrid>
      </View>

      {person.identities.length > 0 && (
        <View style={styles.section}>
          <Heading label={labels.identities} />
          <View style={styles.chipsRow}>
            {person.identities.map((identity, index) => (
              <Chip key={index} label={identity} />
            ))}
          </View>
          {person.identitiesCapped !== null && <Hint>{person.identitiesCapped}</Hint>}
        </View>
      )}

      {person.devices.length > 0 && (
        <View style={styles.section}>
          <Heading label={labels.devices} />
          <SystemTable
            testID="system-user-devices"
            accessibilityLabel={labels.devices}
            columns={[
              { label: labels.colDevice, flex: 2, minWidth: 180 },
              { label: labels.colWhen, flex: 1.2, minWidth: 130 },
              { label: labels.colTrusted, flex: 1, minWidth: 100 },
            ]}
            rows={deviceRows}
            emptyMessage=""
          />
          {person.devicesCapped !== null && <Hint>{person.devicesCapped}</Hint>}
        </View>
      )}

      <View style={styles.section}>
        <Heading label={labels.apps} />
        <SystemTable
          testID="system-user-apps"
          accessibilityLabel={labels.apps}
          columns={[
            { label: labels.colApp, width: 100 },
            { label: labels.colAppDevice, flex: 1.5, minWidth: 150 },
            { label: labels.colVersion, flex: 1.5, minWidth: 150 },
            { label: labels.colLastSeen, width: 170, nowrap: true },
          ]}
          rows={appRows}
          emptyMessage={labels.noApps}
        />
      </View>

      <View style={styles.section}>
        <Heading label={labels.invitations} />
        <StatGrid>
          {person.invitations.map((item, index) => (
            <StatCard key={index} label={item.label} value={item.value} />
          ))}
        </StatGrid>
      </View>

      <View style={styles.section}>
        <Heading label={labels.footprint} />
        {person.footprint.goes.length === 0 ? (
          <Hint>{person.footprint.none}</Hint>
        ) : (
          <>
            <Hint>{person.footprint.goesHint}</Hint>
            <View style={styles.chipsRow}>
              {person.footprint.goes.map((item, index) => (
                <Chip key={index} label={`${item.label}: ${item.value}`} />
              ))}
            </View>
          </>
        )}

        {person.footprint.stays.length > 0 && (
          <>
            <Hint>{person.footprint.staysHint}</Hint>
            <View style={styles.chipsRow}>
              {person.footprint.stays.map((item, index) => (
                <Chip key={index} label={`${item.label}: ${item.value}`} />
              ))}
            </View>
          </>
        )}
      </View>

      <View style={styles.section} testID="system-user-verbs">
        <Heading label={labels.verbs} />

        {person.verb === 'self' ? (
          <Hint>{person.verbHint}</Hint>
        ) : (
          <>
            <Button
              label={person.suspendLabel ?? ''}
              tone="ghost"
              onPress={props.onSuspend}
              testID="system-user-suspend"
            />

            {person.verb === 'open' ? (
              <Button
                label={labels.delete}
                tone="danger"
                onPress={() => setPending({ kind: 'delete' })}
                testID="system-user-delete-open"
              />
            ) : (
              <Hint>{person.verbHint}</Hint>
            )}
          </>
        )}

        {/* ⚠️ MOUNTED HERE, NOT AT THE PAGE ROOT — a lost-behaviour defect
            this closed. The delete confirmation used to render below the
            whole recovery section, off-screen on a short viewport and
            visually disconnected from the button that opened it. It now sits
            directly under that button, the same as before the recovery
            section existed. */}
        {deleteConfirmPanel !== null && (
          <ConfirmPanel
            open
            title={deleteConfirmPanel.title}
            body={deleteConfirmPanel.body}
            note={deleteConfirmPanel.note}
            typedLabel={deleteConfirmPanel.typedLabel}
            confirmLabel={deleteConfirmPanel.confirmLabel}
            cancelLabel={labels.dialogCancel}
            danger={deleteConfirmPanel.danger}
            onConfirm={(typed) => {
              props.onDelete(typed);
              setPending(null);
            }}
            onCancel={() => setPending(null)}
            testID={deleteConfirmPanel.testID}
          />
        )}
      </View>

      {/* ⚠️ NO HEADING WHEN THERE IS NOTHING UNDER IT. An account with an
          empty `verbs` array and a null `blockedHint` draws neither — the
          controller decided this reader has no recovery verb worth showing
          and no reason worth explaining either, which is different from
          `verbs` being temporarily empty while a reason is still owed. */}
      {(person.recovery.verbs.length > 0 || person.recovery.blockedHint !== null) && (
        <View style={styles.section} testID="system-user-recovery">
          <Heading label={labels.recovery} />
          <Hint>{labels.recoveryNote}</Hint>

          {person.recovery.verbs.length > 0 ? (
            person.recovery.verbs.map((verb) => (
              <Button
                key={verb.key}
                label={verb.label}
                tone={verb.tone}
                onPress={() => setPending({ kind: 'recovery', key: verb.key })}
                testID={`system-user-recovery-open-${verb.key}`}
              />
            ))
          ) : (
            <Hint>{person.recovery.blockedHint}</Hint>
          )}

          {/* ⚠️ MOUNTED HERE, UNDER THIS SECTION — see the matching note by
              the delete panel above. A recovery verb's dialog belongs next to
              the button that opened it, the same as deletion's. */}
          {recoveryConfirmPanel !== null && pendingVerb !== null && (
            <ConfirmPanel
              open
              title={recoveryConfirmPanel.title}
              body={recoveryConfirmPanel.body}
              note={recoveryConfirmPanel.note}
              typedLabel={recoveryConfirmPanel.typedLabel}
              confirmLabel={recoveryConfirmPanel.confirmLabel}
              cancelLabel={labels.dialogCancel}
              danger={recoveryConfirmPanel.danger}
              onConfirm={(typed) => {
                props.onRecover(pendingVerb.key, typed);
                setPending(null);
              }}
              onCancel={() => setPending(null)}
              testID={recoveryConfirmPanel.testID}
            />
          )}
        </View>
      )}
    </View>
  );
}
