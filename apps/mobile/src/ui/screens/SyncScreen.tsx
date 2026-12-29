/**
 * Sync: a sentence, not a diff.
 *
 * ⚠️ NEWS ADDRESSED TO A PERSON IS STILL NOT HERE — IT IS IN THE INBOX. A
 * conflict somebody can answer needs a reply; how many writes are queued, a
 * refusal there is no answering, and when each workspace was last pulled are
 * all facts about the machine, and the three want different amounts of a
 * reader's attention. Keeping the first apart from the other two is what
 * lets the Inbox carry a badge that means something.
 *
 * ⚠️ AND A REFUSAL IS DISMISSIBLE HERE, NOT ANSWERABLE. `leaveIt` (the same
 * verb the Inbox's own conflict rows use) drops the buried write for good;
 * there is no "try again" because the server already decided.
 *
 * ⚠️ AND THIS SCREEN IS REACHABLE FROM EXACTLY TWO PLACES (owner): the link
 * at the foot of Settings, and the Inbox's own one-line notice for a fresh
 * refusal. It is not a tab and not a pickable More entry — syncing is
 * something the app does rather than somewhere anybody goes, and nobody
 * presses a button in Todoist or Asana, because neither has one to press.
 */

import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { AppBar, Button, SectionHeading } from '../parts';
import { RAIL_CLEARANCE } from '../surface';
import { colour, space, text, themed } from '../theme';
import { strings } from '../strings';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { syncLabels } from '@piju/ui/sync-labels';
import { useApp, useView } from '../state';
import { groupLost, syncScreen, type LostItem } from '@piju/core/view/sync';
import { leaveIt } from '@piju/core/actions/write';
import { clockLabel } from '@piju/core/when/format';

/** The reason as small print: the server's own sentence when it says what to
 *  do ({@link LostItem.serverMessage}, already stripped of the web's "reload
 *  the page" copy), else this screen's own words — never {@link LostItem.message}. */
function lostReason(one: LostItem, sync: ReturnType<typeof syncLabels>): string {
  if (one.serverMessage) return one.serverMessage;
  switch (one.reason) {
    case 'unreachable': return sync.lostUnreachable;
    case 'exhausted': return sync.lostExhausted;
    case 'orphaned': return sync.lostOrphaned;
    default: return sync.lostRefused;
  }
}

function lostHeadline(one: LostItem, sync: ReturnType<typeof syncLabels>): string {
  if (!one.taskTitle) return one.type === 'profile.preferences' ? sync.preferencesLostHeadline : sync.lostGenericHeadline;
  return one.type === 'space.pin' ? sync.pinLostHeadline(one.taskTitle) : sync.lostNamedHeadline(one.taskTitle);
}

export function SyncScreen(): React.ReactElement {
  const app = useApp();
  const view = useView((held) => syncScreen(held.db, held.today));
  const sync = syncLabels(app.locale);
  const words = taskDetailLabels(app.locale);
  const [leaveError, setLeaveError] = React.useState<string | null>(null);

  async function leave(lost: LostItem[]): Promise<void> {
    try {
      for (const one of lost) await leaveIt(app.db, one.id);
      setLeaveError(null);
      app.touch();
    } catch {
      setLeaveError(words.saveFailed);
    }
  }

  const clock = (at: number): string => {
    const on = new Date(at);

    return clockLabel(`${String(on.getHours()).padStart(2, '0')}:${String(on.getMinutes()).padStart(2, '0')}`, app.clockFormat);
  };

  // ⚠️ THE WHOLE POINT OF A CALM LINE IS THAT IT REPLACES THE OTHER TWO, not
  // that it joins them — a page that says "Everything is saved" right above
  // a section that also says so, twice, reads as unsure of itself.
  const calm = view !== null && view.waiting.length === 0 && view.lost.length === 0;

  return (
    <ScrollView style={styles.screen} contentInsetAdjustmentBehavior="automatic">
      {/* ⚠️ THE TITLE IS THE NATIVE HEADER'S NOW (D9); only the status line stays. */}
      <AppBar
        note={app.syncing
          ? strings.syncing
          : (app.syncedAt === null ? null : `${strings.lastSynced} ${clock(app.syncedAt)}`)}
      />

      {calm ? <Text style={[text.small, styles.blurb]}>{sync.nothingWaiting}</Text> : null}

      {/* ⚠️ TWO STATES, TWO COLOURS, AND NEVER THE SAME SENTENCE. Offline is
          the ordinary condition this whole client was built for and is said in
          gold; a fault is said in the colour the product uses for a refusal.
          They stack, because being underground does not cancel a broken
          sync — it just explains why nothing is moving right now. */}
      {app.offline ? <Text style={[text.small, styles.waiting]}>{strings.offline}</Text> : null}
      {app.trouble ? <Text style={[text.small, styles.trouble]}>{app.trouble}</Text> : null}

      <SectionHeading label={strings.waitingToGoOut} count={view?.waiting.length} />
      {view?.waiting.map((one) => (
        <View key={one.seq} style={styles.row}>
          <Text style={text.card} numberOfLines={1}>{one.title}</Text>
          <Text style={text.small}>{`${one.what} ${clock(one.at)}`}</Text>
        </View>
      ))}

      {/* ⚠️ DISMISSIBLE, NOT ANSWERABLE (owner design). Each row is its own
          sentence naming what did not save, the reason as small print, and
          `leaveIt` — the same verb the Inbox's conflict rows use — to drop it
          for good; the section itself disappears the moment none are left. */}
      {view && view.lost.length > 0 ? (
        <>
          <SectionHeading label={strings.lost} count={view.lost.length} />
          {leaveError ? <Text style={[text.small, styles.trouble]}>{leaveError}</Text> : null}
          {groupLost(view.lost).map((group) => (
            <View key={group[0].id} style={styles.panel}>
              <Text style={[text.card, styles.headline]}>
                {lostHeadline(group[0], sync)}{group.length > 1 ? ` ×${group.length}` : ''}
              </Text>
              <Text style={text.small}>{lostReason(group[0], sync)}</Text>
              <View style={styles.answers}>
                <Button label={strings.leaveIt} onPress={() => leave(group)} />
              </View>
            </View>
          ))}
          {view.lost.length > 1 ? (
            <View style={[styles.panel, styles.answers]}>
              <Button label={sync.leaveAll} onPress={() => leave(view.lost)} />
            </View>
          ) : null}
        </>
      ) : null}

      <SectionHeading label={strings.workspaces} count={view?.workspaces.length} />
      {view?.workspaces.map((one) => (
        <View key={one.tenantId} style={styles.row}>
          <Text style={text.card}>{one.name}</Text>
          <Text style={text.small}>
            {one.pulledAt === null ? strings.neverPulled : `${strings.upToDate} · ${clock(one.pulledAt)}`}
          </Text>
        </View>
      ))}

      {/* ⚠️ KEPT, AND DEMOTED. A screen about the network with nothing to press
          reads as broken when somebody is standing in a lift wondering why
          their change has not gone; this is a shortcut past the timers, not the
          mechanism. */}
      <View style={styles.act}>
        <Button
          label={app.syncing ? strings.syncing : strings.syncNow}
          onPress={() => void app.syncNow()}
        />
      </View>

      <View style={styles.tail} />
    </ScrollView>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  waiting: { paddingHorizontal: space.lg, paddingBottom: space.md, color: colour.goldInk },
  trouble: { paddingHorizontal: space.lg, paddingBottom: space.md, color: colour.brickInk },
  panel: { marginHorizontal: space.lg, marginBottom: space.md, gap: space.sm },
  headline: { fontWeight: '600' },
  answers: { flexDirection: 'row', gap: space.sm, paddingTop: space.xs },
  act: { paddingHorizontal: space.lg, paddingTop: space.xl },
  blurb: { paddingHorizontal: space.lg, paddingBottom: space.md },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    backgroundColor: colour.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colour.line,
  },
  tail: { height: RAIL_CLEARANCE },
}));
