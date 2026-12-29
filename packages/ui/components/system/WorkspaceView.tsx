/**
 * System › one workspace — who is in it, what plan, is a clock running, what
 * is it costing.
 *
 * ⚠️ TIER A. Draws with `@piju/ui` primitives and the `./` vocabulary —
 * `Heading`, `StatCard`/`StatGrid`, `Chip`, `Hint`, `TextLink`, `Button`,
 * `ConfirmPanel`, `SystemTable` — no class names, no DOM, no translator. Every
 * string here arrives already translated and every date/number already
 * formatted; see `resources/js/web/screens/System/Workspace.tsx` for the
 * container that builds them, wires the two verbs and carries the app bar's
 * chips (which are the Blade page's `<x-slot:chips>`, drawn by the container
 * rather than this view — see that file's own docblock).
 *
 * ⚠️ `verb` IS FOUR-WAY, NOT TWO, because the page reaches every workspace
 * while the verbs do not. `'occupied'`/`'suspended'` each carry a `verbHint`
 * sentence instead of a button — the Blade page's `@elseif` chain said the
 * same thing with a paragraph where a button would otherwise be, and a
 * refusal is what a superadmin needs to see, not a button that would answer
 * no. This component never asks whether a row COULD be scheduled; the
 * controller already asked, exactly once, for the same reason the row list
 * does — see `WorkspacesView`'s own docblock.
 *
 * ⚠️ "BACK" AND "SEE USAGE" ARE CALLBACKS, NOT `<a href>`s, for the reason
 * every cross-screen link in this batch is: Tier A has no DOM, and both are
 * full page loads rather than Inertia visits (dev-docs/2026-09-05-pijuapp-
 * react-frontend.md §18). A person's row is the same shape — `onOpenPerson`
 * takes the href the controller already built rather than an id, because
 * `/system/users/{id}` is not this component's address to know.
 */

import React, { useState } from 'react';
import { Text, View, StyleSheet } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button } from '@piju/ui/components/system/Button';
import { Chip } from './Chip';
import { ConfirmPanel } from './ConfirmPanel';
import { Heading, Hint } from './Hint';
import { StatCard, StatGrid } from './StatCard';
import { SystemTable } from './SystemTable';
import { TextLink } from './TextLink';

export interface WorkspaceFact {
  label: string;
  value: string;
}

export interface WorkspaceWaiver {
  /** The raw waiver code — see this file's own note on why it is not translated. */
  status: string;
  until: string | null;
  note: string | null;
}

export interface WorkspacePersonState {
  label: string;
  /** True draws a `Chip`; false draws quiet text — the Blade page's own split. */
  chip: boolean;
}

export interface WorkspacePerson {
  id: number;
  /** `/system/users/{id}` — a full page load. */
  href: string;
  name: string;
  email: string;
  role: string;
  lastLogin: string;
  state: WorkspacePersonState;
}

export type WorkspaceVerb = 'cancel' | 'schedule' | 'occupied' | 'suspended';

export interface WorkspaceViewLabels {
  back: string;
  seeUsage: string;
  factsHeading: string;
  nonprofitsHeading: string;
  peopleHeading: string;
  teamsHeading: string;
  workHeading: string;
  aiHeading: string;
  verbsHeading: string;
  /** `system_workspace_schedule_note`, shown inside the schedule dialog. */
  scheduleNote: string;
  colPerson: string;
  colEmail: string;
  colRole: string;
  colLastLogin: string;
  colState: string;
  cancel: string;
  schedule: string;
  dialogCancel: string;
}

export interface WorkspaceViewProps {
  facts: WorkspaceFact[];
  waiver: WorkspaceWaiver | null;
  people: WorkspacePerson[];
  peopleCapped: string | null;
  /** `system_workspace_nobody`, shown in place of the people table when empty. */
  nobody: string;
  /** Each team as one finished sentence — the chip's own text, archived word included. */
  teams: string[];
  noTeams: string;
  teamsCapped: string | null;
  counts: WorkspaceFact[];
  ai: WorkspaceFact[];
  verb: WorkspaceVerb;
  /** Set only for `'occupied'` and `'suspended'`. */
  verbHint: string | null;
  confirmBody: string;
  confirmTyped: string;
  labels: WorkspaceViewLabels;

  onBack: () => void;
  onSeeUsage: () => void;
  onOpenPerson: (href: string) => void;
  onCancel: () => void;
  onSchedule: (typedName: string) => void;

  factsIcon?: React.ReactNode;
  nonprofitsIcon?: React.ReactNode;
  peopleIcon?: React.ReactNode;
  teamsIcon?: React.ReactNode;
  workIcon?: React.ReactNode;
  aiIcon?: React.ReactNode;
  verbsIcon?: React.ReactNode;
}

export function WorkspaceView(props: WorkspaceViewProps): React.ReactElement {
  const tokens = useTokens();
  const [scheduleOpen, setScheduleOpen] = useState(false);

  const styles = StyleSheet.create({
    root: {
      gap: 4,
    },
    links: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBlockEnd: 8,
    },
    // ⚠️ `lineHeight` PINNED, LIKE `StepList.tsx`'s GLYPH — this Text's whole
    // content is the '·' separator glyph, and a family swap moves a lone
    // glyph inside its own line box even though the row centers it.
    dot: {
      fontFamily: tokens['font-sans'],
      color: tokens.faint,
      fontSize: 13,
      lineHeight: 13,
    },
    section: {
      gap: 10,
      marginBlockEnd: 4,
    },
    chipsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    muted: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.muted,
    },
    action: {
      gap: 8,
      alignItems: 'flex-start',
    },
  });

  return (
    <View style={styles.root}>
      <View style={styles.links}>
        <TextLink label={props.labels.back} onPress={props.onBack} />
        <Text style={styles.dot}>·</Text>
        <TextLink label={props.labels.seeUsage} onPress={props.onSeeUsage} />
      </View>

      <View style={styles.section}>
        <Heading label={props.labels.factsHeading} icon={props.factsIcon} />
        <StatGrid>
          {props.facts.map((fact, index) => (
            <StatCard key={index} label={fact.label} value={fact.value} />
          ))}
        </StatGrid>
      </View>

      {props.waiver !== null && (
        <View style={styles.section}>
          <Heading label={props.labels.nonprofitsHeading} icon={props.nonprofitsIcon} />
          <View style={styles.chipsRow}>
            <Chip label={props.waiver.status} />
            {props.waiver.until !== null && <Chip label={props.waiver.until} />}
          </View>
          {props.waiver.note !== null && <Hint>{props.waiver.note}</Hint>}
        </View>
      )}

      <View style={styles.section}>
        <Heading label={props.labels.peopleHeading} icon={props.peopleIcon} />

        {props.people.length === 0 ? (
          <Hint>{props.nobody}</Hint>
        ) : (
          <>
            <SystemTable
              columns={[
                { label: props.labels.colPerson, flex: 1.4, minWidth: 150 },
                { label: props.labels.colEmail, flex: 1.8, minWidth: 180 },
                { label: props.labels.colRole, width: 110 },
                { label: props.labels.colLastLogin, width: 160 },
                { label: props.labels.colState, width: 130 },
              ]}
              rows={props.people.map((person) => ({
                key: person.id,
                testID: `system-workspace-person-${person.id}`,
                cells: [
                  <TextLink label={person.name} onPress={() => props.onOpenPerson(person.href)} />,
                  <Text style={styles.muted}>{person.email}</Text>,
                  person.role,
                  <Text style={styles.muted}>{person.lastLogin}</Text>,
                  person.state.chip ? (
                    <Chip label={person.state.label} />
                  ) : (
                    <Text style={styles.muted}>{person.state.label}</Text>
                  ),
                ],
              }))}
              emptyMessage={props.nobody}
              testID="system-workspace-people"
            />
            {props.peopleCapped !== null && <Hint>{props.peopleCapped}</Hint>}
          </>
        )}
      </View>

      <View style={styles.section}>
        <Heading label={props.labels.teamsHeading} icon={props.teamsIcon} />

        {props.teams.length === 0 ? (
          <Hint>{props.noTeams}</Hint>
        ) : (
          <>
            <View style={styles.chipsRow}>
              {props.teams.map((team, index) => (
                <Chip key={index} label={team} />
              ))}
            </View>
            {props.teamsCapped !== null && <Hint>{props.teamsCapped}</Hint>}
          </>
        )}
      </View>

      <View style={styles.section}>
        <Heading label={props.labels.workHeading} icon={props.workIcon} />
        <StatGrid>
          {props.counts.map((count, index) => (
            <StatCard key={index} label={count.label} value={count.value} />
          ))}
        </StatGrid>
      </View>

      <View style={styles.section}>
        <Heading label={props.labels.aiHeading} icon={props.aiIcon} />
        <StatGrid>
          {props.ai.map((row, index) => (
            <StatCard key={index} label={row.label} value={row.value} />
          ))}
        </StatGrid>
      </View>

      <View style={styles.section}>
        <Heading label={props.labels.verbsHeading} icon={props.verbsIcon} />

        {props.verb === 'cancel' && (
          <Button label={props.labels.cancel} tone="ghost" onPress={props.onCancel} testID="system-workspace-cancel" />
        )}

        {(props.verb === 'occupied' || props.verb === 'suspended') && props.verbHint !== null && (
          <Hint>{props.verbHint}</Hint>
        )}

        {props.verb === 'schedule' && (
          <View style={styles.action}>
            <Button
              label={props.labels.schedule}
              tone="danger"
              onPress={() => setScheduleOpen(true)}
              testID="system-workspace-schedule-open"
            />
            <ConfirmPanel
              open={scheduleOpen}
              title={props.labels.schedule}
              body={props.confirmBody}
              note={props.labels.scheduleNote}
              typedLabel={props.confirmTyped}
              confirmLabel={props.labels.schedule}
              cancelLabel={props.labels.dialogCancel}
              danger
              onConfirm={(typed) => {
                setScheduleOpen(false);
                props.onSchedule(typed);
              }}
              onCancel={() => setScheduleOpen(false)}
              testID="system-workspace-schedule"
            />
          </View>
        )}
      </View>
    </View>
  );
}
