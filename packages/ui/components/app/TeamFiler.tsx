/**
 * Filing one board under a team, from the card it is drawn on.
 *
 * ⚠️ THIS IS THE PORT OF A PANEL THAT WAS DELETED WITHOUT ONE.
 * `space-teams-pop.blade.php` and its 410-line `space-teams.js` went with work
 * surfaces page 5; `SpaceCard.tsx` kept drawing the "Add to team" chip, and
 * `Spaces.tsx` wired it to a documented no-op. The headings on that page ARE
 * the grants, so a list bucketed by team with no way to change the bucket is a
 * list that can only be read — which is the sentence the original panel's own
 * docblock opens with, and it is still true.
 *
 * ⚠️ IT POSTS TO THE SAME ENDPOINTS THE BOARD'S OWN ACCESS ROSTER DOES
 * (`POST /spaces/{space}/teams`), so there is one rule, one service and one
 * refusal. What is new here is only where the control is.
 *
 * ⚠️ NO OWNER ROLE, and the reason is `SpaceTeam`'s own: ownership carries the
 * right to change membership and to delete the board, and that names a person
 * who can be asked about it rather than a group whose roster moves underneath
 * them. The server sends the three roles; this component draws what it is sent
 * and invents none.
 *
 * ⚠️ THE SELECTS ARE `ui/settings/Select.tsx`, WHICH IS THE FIRST TIME
 * `ui/app` HAS REACHED INTO `ui/settings` — both are Tier A, so nothing about
 * portability changes, but it is worth saying why rather than leaving it to be
 * discovered. That component draws a CAPTION over its control, which is
 * exactly what the Blade panel had (`<label>Teams`, `<label>Role`) and exactly
 * why `AccessRoster.tsx` did NOT use it: a caption over every row of a roster
 * is noise. Here there are two fields and both want naming. The alternative
 * was a third copy of the same fifty lines.
 *
 * ⚠️ TWO EMPTY MENUS, TWO SENTENCES, and they are not interchangeable — the
 * Blade original drew both. "This workspace has no teams yet" is a state to
 * fix, and the way to fix it is one page away, which is why the link to it
 * lives in this panel. "This board is already under every team there is" is
 * not a state to fix at all, and offering that link for it would be an answer
 * to a question nobody asked.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Select, type SelectOption } from '../settings/Select';

/** A team this board is not already under — `grantableTeams` minus its own grants. */
export interface TeamFilerTeam {
  id: number;
  name: string;
}

export interface TeamFilerLabels {
  /** app.add_to_team — the dialog's own accessible name. */
  title: string;
  /** app.teams — the picker's caption. */
  teams: string;
  /** app.add_team — the picker's accessible name, where it differs from the caption. */
  addTeam: string;
  /** app.role */
  role: string;
  /** app.add — the button. */
  add: string;
  /** app.manage_teams — the way out of an empty picker. */
  manageTeams: string;
  /** app.no_teams_here — this workspace has none yet. */
  noTeamsHere: string;
  /** app.every_team_already — it is under all of them. */
  everyTeamAlready: string;
}

export interface TeamFilerProps {
  teams: TeamFilerTeam[];
  roles: SelectOption[];
  labels: TeamFilerLabels;
  /**
   * Whether the workspace has teams at all. `false` with an empty `teams` is
   * "none here yet"; `true` with an empty `teams` is "already under all of
   * them" — see this file's own docblock on why one sentence cannot serve both.
   */
  workspaceHasTeams: boolean;
  /** `/workspace/teams?workspace=N` for THIS card's workspace, or null where the reader cannot manage them. */
  manageTeamsHref: string | null;
  busy: boolean;
  /** The container's read of a refused write — a 422's sentence, or its own saveFailed. */
  error: string | null;
  onAdd: (teamId: number, role: string) => void;
  /** A Blade destination — the container decides how to leave. */
  onManageTeams: (href: string) => void;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

export function TeamFiler(props: TeamFilerProps): React.ReactElement {
  const tokens = useTokens();

  const first = props.teams[0];
  const [team, setTeam] = useState<string>(first === undefined ? '' : String(first.id));
  // ⚠️ THE SERVER'S FIRST ROLE, NEVER A HARD-CODED ONE. `AccessRoster`'s own
  // add row defaulted to OWNER by doing this the other way round, and the same
  // defect was found on the Files roster a page earlier.
  const [role, setRole] = useState<string>(props.roles[0]?.value ?? '');

  const styles = StyleSheet.create({
    panel: {
      // ⚠️ NO PADDING — `.tasks-teams-pop` already carries `.8rem` of it, and
      // a second helping here would make the panel a third taller than the
      // measurement that placed it.
      gap: 12,
    },
    empty: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      color: tokens.muted,
    },
    error: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      lineHeight: 18.75,
      color: tokens['brick-ink'],
    },
    foot: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    add: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingBlock: 6,
      paddingInline: 12,
      borderRadius: 8,
      backgroundColor: tokens.accent,
    },
    addBusy: {
      opacity: 0.6,
    },
    // `.nl-btn-primary:hover` (`dispatch-shell.css:221`) — the deleted
    // `space-teams-pop.blade.php:66`'s Add wore `nl-btn nl-btn-primary nl-btn-sm`;
    // the class survives in the shared button stylesheet even though that
    // panel's own markup and JS did not.
    addHovered: {
      backgroundColor: tokens['accent-deep'],
    },
    addText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: 600,
      color: tokens['on-accent'],
    },
    manage: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginLeft: 'auto',
      paddingBlock: 6,
      paddingInline: 10,
      borderRadius: 8,
    },
    manageText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      color: tokens.muted,
    },
    // `.nl-btn-ghost:hover` (`dispatch-shell.css:249`) — Manage wore the same
    // ghost class, but this control draws borderless (no reserved border,
    // unlike `AccessRoster.tsx`'s foot buttons), so the neutral tint stands
    // in, matching `NotePane.tsx`'s `toolBtnHovered`.
    manageHovered: {
      backgroundColor: tokens.hover,
    },
  });

  const options: SelectOption[] = props.teams.map((one) => ({
    value: String(one.id),
    label: one.name,
  }));

  const empty = props.teams.length === 0;

  return (
    <View style={styles.panel} testID={props.testID ?? 'team-filer'}>
      {empty ? (
        <Text style={styles.empty} testID="team-filer-empty">
          {props.workspaceHasTeams ? props.labels.everyTeamAlready : props.labels.noTeamsHere}
        </Text>
      ) : (
        <>
          <Select
            label={props.labels.teams}
            value={team}
            options={options}
            onChange={setTeam}
            disabled={props.busy}
            testID="team-filer-team"
          />

          <Select
            label={props.labels.role}
            value={role}
            options={props.roles}
            onChange={setRole}
            disabled={props.busy}
            testID="team-filer-role"
          />
        </>
      )}

      {props.error !== null && (
        <Text style={styles.error} testID="team-filer-error">
          {props.error}
        </Text>
      )}

      <View style={styles.foot}>
        {!empty && (
          <Pressable
            style={({ hovered }) => [styles.add, hovered && styles.addHovered, props.busy && styles.addBusy]}
            disabled={props.busy || team === ''}
            onPress={() => props.onAdd(Number(team), role)}
            accessibilityLabel={props.labels.addTeam}
            testID="team-filer-add"
          >
            <Text style={styles.addText}>{props.labels.add}</Text>
          </Pressable>
        )}

        {/* ⚠️ ONLY WHERE THE READER CAN ACTUALLY MANAGE TEAMS — the href is
            null otherwise, drawn on the same fact the route's own middleware
            reads, so this is never a link to a 403. */}
        {props.manageTeamsHref !== null && (
          <Pressable
            style={({ hovered }) => [styles.manage, hovered && styles.manageHovered]}
            role="link"
            onPress={() => props.onManageTeams(props.manageTeamsHref as string)}
            testID="team-filer-manage"
          >
            {props.icon('fas fa-user-group')}
            <Text style={styles.manageText}>{props.labels.manageTeams}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}
