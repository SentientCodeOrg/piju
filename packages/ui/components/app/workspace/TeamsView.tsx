/**
 * `GET /workspace/teams`'s content — `settings/partials/teams-body.blade.php`,
 * minus the app-bar half. The plan count/lock notice, and the team grid built
 * from this directory's own `TeamCard`.
 *
 * ⚠️ TIER A. Draws with `@piju/ui`, `useTokens()` and this directory's own
 * `SettingsHeading`, `SettingsHint` and `TeamCard`.
 *
 * ⚠️ NO APP BAR HERE, ON PURPOSE — `resources/js/web/screens/Trash.tsx`'s own
 * docblock states the rule this follows: "the app bar stays [in the
 * container]... `ReactDOM.createPortal` has no native counterpart at all, so
 * the masthead was never a candidate for the view." The count chip
 * (`countChip`), the "show archived" toggle (`archiveToggleHref/Label`) and
 * the "New team" button all live in `TeamController::index()`'s app-bar slot
 * in Blade (`teams.blade.php:17-41`, not `teams-body.blade.php`) and are the
 * CONTAINER's to draw, the same way Trash's search field and bulk bar are.
 * This view owns only what `teams-body.blade.php` itself draws: the tier
 * line or the locked notice, and the grid.
 *
 * ⚠️ `canEditTeams`, NOT THE SHARED `canEdit`. `TeamController::index()`'s own
 * docblock: `canEditApp()` ("an active member of this workspace"), a
 * different question from every other screen's tenant-admin `canEdit` — see
 * plan §1.5's correction. This view takes only the one it draws with.
 *
 * ⚠️ NO CREATE-TEAM FORM HERE EITHER. Blade's create control is the app bar's
 * "New team" button, which opens a dialog `team-admin.js` builds — a Tier B
 * concern the container owns (its own dialog, its own POST to `/teams`,
 * probably followed by an Inertia reload that hands this view a longer
 * `teams` array). This view has nothing to say about how a team comes to
 * exist, only how the ones it is given are drawn and worked on.
 *
 * ⚠️ EVERY CARD ACTION FIRES UNCONTAINED — NO `window.confirm`, ANYWHERE IN
 * THIS TREE. `TeamCard`'s own docblock: `onDelete`/`onArchive`/`onRestore`/
 * `onRemoveMember` all fire on press with no gate inside it. Plan §1.5: "Delete
 * confirmation goes through `web/seams.ts`'s `TasksConfirm`" — the
 * container's job, wrapping the `onDeleteTeam` callback below before it ever
 * reaches this tree, exactly as `PeopleRow`'s own docblock states for its own
 * remove button.
 *
 * ⚠️ THIS VIEW OWNS "WHICH CARD HAS ITS PICKER OPEN", AND RAISES THAT CARD'S
 * GRID ITEM — `TeamCard`'s own `zIndex` IS NOT ENOUGH ON ITS OWN. Work
 * surfaces page 14 fix batch, found in a real browser and measured against a
 * live render, not reasoned about from the leaf:
 *
 *     the panel                        absolute  z 31
 *     the trigger's wrapper            relative  z 0
 *     `TeamCard`'s root                relative  z 30   ✓ (kept, still needed)
 *     THE GRID ITEM BELOW              relative  z 0    ← trapped it
 *
 * Every `View` here is `position: relative; z-index: 0` by default, which is
 * a stacking context: the card's 30 competed only INSIDE its own grid item,
 * and between grid items every card was 0, so DOM order decided and the next
 * card in the grid painted over the open panel. It reads on screen as the
 * panel being clipped at the card's edge — it is paint order, and nothing
 * here has `overflow: hidden`. **Never "fix" this class of bug with
 * overflow.** The rule, and it holds for every list of rows-with-popovers:
 * raising the row is inert unless every ancestor between the popover and the
 * common stacking parent is raised too, which is why `addOpen` is lifted here
 * (`openAddTeamId`) rather than left inside the card. The same lift is what
 * `PeopleView` does for its roster and its preassign block.
 *
 * ⚠️ NO TEST CAN CATCH THE ORIGINAL DEFECT. jsdom computes no stacking and a
 * programmatic `.click()` skips hit testing; `TeamsView.test.tsx` can only
 * prove the raised VALUE reaches the wrapper, and that one card is raised at
 * a time. The proof is a browser pass.
 *
 * ⚠️ `icon`, `addMemberSearchPlaceholder` AND `addMemberNoMatches` (work
 * surfaces page 14 fix batch) ARE PLAIN PASSTHROUGH TO `TeamCard` — this
 * view composes nothing from them itself. `icon` is the same
 * `(glyph: string) => React.ReactNode` factory `AccessRoster`/`FacePicker`/
 * `SpaceCard` already take (Tier A cannot draw Font Awesome itself); the two
 * strings are English literals `Teams.tsx` hardcodes behind a
 * `// TODO(lang)` because neither has a lang key yet and this batch may not
 * add one — see that file's own note.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { SettingsHeading } from './SettingsHeading';
import { SettingsHint } from './SettingsHint';
import { TeamCard, type TeamCardAssignable, type TeamCardMember } from './TeamCard';

export interface TeamsViewTeam {
  id: number;
  name: string;
  description: string | null;
  archived: boolean;
  /** Finished, pluralised — `trans_choice('app.member_count', …)`. */
  memberCountLine: string;
  /** Finished, pluralised — `trans_choice('app.space_count', …)`. */
  spaceCountLine: string;
  members: TeamCardMember[];
  /** This team's own workspace's pool — already scoped, not the whole `assignable` map. */
  assignable: TeamCardAssignable[];
}

export interface TeamsViewText {
  noTeams: string;
  noMembers: string;
  teamName: string;
  addMember: string;
  removeMember: string;
  /** The searchable add-member picker's placeholder and its empty result. */
  memberSearch: string;
  memberNoMatches: string;
  archive: string;
  restore: string;
  deleteTeam: string;
  deleteTeamHint: string;
  archived: string;
  /** `app.teams_tier_change` — the inline link at the end of the tier line. */
  tierChangeLabel: string;
  /** `app.teams_locked_go` — the button at the end of the locked notice. */
  lockedGoLabel: string;
}

export interface TeamsViewProps {
  /** `canEditApp()` — NOT `WorkspaceScreenBase.canEdit`. See this file's own docblock. */
  canEditTeams: boolean;
  /** `trans_choice('app.teams_tier_unlimited'|'_counted', …)` — finished, pluralised. */
  tierLine: string;
  /**
   * `app.teams_locked`, or null when the plan allows teams.
   *
   * ⚠️ THE ONLY SIGNAL THIS VIEW READS FOR THE BRANCH — `planAllowsTeams`
   * itself is not a prop here. `TeamController::index()` sets `lockedHeading`
   * to exactly `$planAllowsTeams ? null : __('app.teams_locked')`, so the two
   * never disagree; carrying both would be one fact stated twice.
   */
  lockedHeading: string | null;
  /** `[app.teams_tier_none, app.teams_locked_hint]`, both finished. Empty when `lockedHeading` is null. */
  lockedLines: string[];
  teams: TeamsViewTeam[];
  text: TeamsViewText;
  onRenameTeam: (teamId: number, name: string) => void;
  onArchiveTeam: (teamId: number) => void;
  onRestoreTeam: (teamId: number) => void;
  /** Fires unconditionally — the container gates this behind a confirm. */
  onDeleteTeam: (teamId: number) => void;
  onAddMember: (teamId: number, userId: number) => void;
  onRemoveMember: (teamId: number, userId: number) => void;
  /** Both the tier line's link and the locked notice's button go here — `tierChangeHref` and `lockedGoHref` are the same URL. */
  onGoToPlan: () => void;
  /** A Font Awesome node from the web container — Tier A does not know Font Awesome. Native passes nothing. */
  lockIcon?: React.ReactNode;
  tierIcon?: React.ReactNode;
  emptyIcon?: React.ReactNode;
  /** Forwarded to every `TeamCard` for its archive/restore/delete glyphs — see this file's own docblock. */
  icon: (glyph: string) => React.ReactNode;
  /** Forwarded to every `TeamCard`'s add-member search field — see this file's own docblock. */
  addMemberSearchPlaceholder: string;
  addMemberNoMatches: string;
  testID?: string;
}

export function TeamsView(props: TeamsViewProps): React.ReactElement {
  const tokens = useTokens();

  // Which card's add-member picker is open — this view's, not the card's.
  // See this file's own docblock: the grid item has to rise with the card,
  // and only the view that lays the grid out can raise it. One at a time,
  // the way a native `<select>` behaves.
  const [openAddTeamId, setOpenAddTeamId] = useState<number | null>(null);

  const styles = StyleSheet.create({
    root: {
      gap: 12.8,
    },
    locked: {
      gap: 6.4,
      padding: 14.4,
      borderRadius: 10,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['accent-tint'],
      backgroundColor: tokens['accent-tint'],
    },
    lockedLine: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      color: tokens.ink,
    },
    lockedGo: {
      alignSelf: 'flex-start',
      marginTop: 6.4,
      paddingVertical: 6.4,
      paddingHorizontal: 12.8,
      borderRadius: 6,
      backgroundColor: tokens.accent,
    },
    lockedGoHovered: {
      backgroundColor: tokens['accent-deep'],
    },
    lockedGoLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      fontWeight: 700,
      color: tokens['on-accent'],
    },
    tierRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
    },
    tierLink: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 18,
      fontWeight: 600,
      textDecorationLine: 'underline',
      color: tokens.accent,
    },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12.8,
    },
    // The grid item. `position`/`zIndex` are react-native-web's own defaults,
    // written out because they are load-bearing here rather than incidental —
    // this is the wrapper that trapped the open panel (see this file's own
    // docblock), and `cardRaised` is what lets it out.
    card: {
      flexGrow: 1,
      flexBasis: 280,
      minWidth: 260,
      position: 'relative',
      zIndex: 0,
    },
    cardRaised: {
      zIndex: 30,
    },
    empty: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 19.2,
    },
    emptyLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      color: tokens.muted,
    },
  });

  return (
    <View
      style={styles.root}
      testID={props.testID}
      // ⚠️ `teams` LIVES ON WHICHEVER BRANCH ACTUALLY DRAWS, AND NEVER ON BOTH.
      // The settings search's page hit is `/workspace/teams#teams`. The heading
      // that carries the anchor below is drawn ONLY for a plan with no teams,
      // so on every other plan the hit landed at the top of the page — the bug
      // `5122430` fixed in Blade by putting `id="teams"` on the page container
      // as well as on the locked heading (`teams-body.blade.php:69-74`, whose
      // comment records that the two branches never render together, so the id
      // stays unique). This is that same pair: the root carries it when the
      // locked heading is absent, and yields to the heading when it is there.
      id={props.lockedHeading === null ? 'teams' : undefined}
    >
      {props.lockedHeading !== null ? (
        <View style={styles.locked} testID="teams-locked">
          <SettingsHeading label={props.lockedHeading} icon={props.lockIcon} anchor="teams" />
          {props.lockedLines.map((line, index) => (
            <Text key={index} style={styles.lockedLine}>
              {line}
            </Text>
          ))}
          <Pressable
            role="button"
            onPress={props.onGoToPlan}
            accessibilityLabel={props.text.lockedGoLabel}
            style={({ hovered }) => [styles.lockedGo, hovered && styles.lockedGoHovered]}
          >
            <Text style={styles.lockedGoLabel}>{props.text.lockedGoLabel}</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.tierRow} testID="teams-tier">
          {props.tierIcon}
          <SettingsHint>
            {props.tierLine}{' '}
            <Text onPress={props.onGoToPlan} style={styles.tierLink}>
              {props.text.tierChangeLabel}
            </Text>
          </SettingsHint>
        </View>
      )}

      {props.teams.length === 0 ? (
        <View style={styles.empty}>
          {props.emptyIcon}
          <Text style={styles.emptyLabel}>{props.text.noTeams}</Text>
        </View>
      ) : (
        <View style={styles.grid}>
          {props.teams.map((team) => (
            <View
              key={team.id}
              style={[styles.card, openAddTeamId === team.id && styles.cardRaised]}
              testID={`team-${team.id}-cell`}
            >
              <TeamCard
                id={team.id}
                name={team.name}
                description={team.description}
                archived={team.archived}
                memberCountLine={team.memberCountLine}
                spaceCountLine={team.spaceCountLine}
                archivedLabel={props.text.archived}
                members={team.members}
                assignable={team.assignable}
                canEdit={props.canEditTeams}
                teamNameLabel={props.text.teamName}
                addMemberLabel={props.text.addMember}
                removeMemberLabel={props.text.removeMember}
                noMembersLabel={props.text.noMembers}
                archiveLabel={props.text.archive}
                restoreLabel={props.text.restore}
                deleteLabel={props.text.deleteTeam}
                deleteHint={props.text.deleteTeamHint}
                addMemberSearchPlaceholder={props.addMemberSearchPlaceholder}
                addMemberNoMatches={props.addMemberNoMatches}
                icon={props.icon}
                addOpen={openAddTeamId === team.id}
                onAddOpenChange={(open) => setOpenAddTeamId(open ? team.id : null)}
                onRename={(next) => props.onRenameTeam(team.id, next)}
                onArchive={() => props.onArchiveTeam(team.id)}
                onRestore={() => props.onRestoreTeam(team.id)}
                onDelete={() => props.onDeleteTeam(team.id)}
                onAddMember={(userId) => props.onAddMember(team.id, userId)}
                onRemoveMember={(userId) => props.onRemoveMember(team.id, userId)}
                testID={`team-${team.id}`}
              />
            </View>
          ))}
        </View>
      )}
    </View>
  );
}
