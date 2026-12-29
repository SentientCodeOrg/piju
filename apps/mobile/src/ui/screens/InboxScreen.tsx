/**
 * The inbox: what happened while you were away, and what could not be sent.
 *
 * ⚠️ ASANA'S RAIL HAS ONE OF THESE AND IT IS THE RIGHT HOME FOR A CONFLICT. A
 * refusal is news addressed to a person; the rest of what the network did is a
 * fact about the machine and lives under More. Splitting them is what lets the
 * tab carry a dot that means something — a badge that lit up for "two writes
 * are queued" would be lit most of the time and read by nobody.
 *
 * ⚠️ AND IT IS NEWS WITH AN UNDO, NOT A MERGE TOOL. The server already refused
 * and the task already says what it says; nobody is being asked to arbitrate.
 * The words conflict, yours, theirs, version and resolve appear nowhere.
 *
 * ⚠️ BOTH HALVES OF THAT FIRST LINE ARE DRAWN NOW, AND ONLY ONE OF THEM IS
 * FINISHED. For a long time this screen knew only what THIS device had failed
 * to send — which on a healthy account is nothing, so a tab in the rail was
 * permanently empty and the sentence above was half a promise. The other half
 * is {@link happenings}, built from the mirror: work of yours that moved, and
 * what somebody else said about it. Real mentions and approvals need a feed
 * bucket the server does not yet send, recorded as capability follow-on 6 in
 * `dev-docs/2026-09-21-client-ui-parity.md`.
 *
 * ⚠️ AND IT IS READ WHEN THE READER SAYS SO, NOT WHEN THE SCREEN OPENS. News
 * that cleared itself on arrival would be gone in the second it took to look
 * away, and the badge would be a light that never meant anything twice. The
 * mark moves on "Mark all as read" — and once, silently, the first time this
 * screen is ever opened, because the alternative is greeting somebody with
 * every task they hold and every comment ever left on one.
 */

import React, { useEffect } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';

import { Button, Card as Panel, completedTaskNews, SectionHeading, useDone } from '../parts';
import { TaskSwipe, type TaskSwipeActs } from '../rowPickers';
import { closeOpenSwipe } from '../swipeOpen';
import { Glyph, ICON } from '../icons';
import { RAIL_CLEARANCE } from '../surface';
import { colour, space, text, themed } from '../theme';
import { strings } from '../strings';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { syncLabels } from '@piju/ui/sync-labels';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { taskRowLabels } from '@piju/ui/task-row-labels';
import { useApp, useView } from '../state';
import { syncScreen } from '@piju/core/view/sync';
import { inboxNews } from '@piju/core/view/inbox';
import { INBOX_MARK, readMark, writeMark } from '@piju/core/store/store';
import { changeItBack, completeTask, leaveIt, removeAnyway } from '@piju/core/actions/write';
import { MILESTONE, cardsWhereEditable, pendingKeys, type Card } from '@piju/core/view/cards';
import { clockLabel, localMoment, shortDay } from '@piju/core/when/format';

// ⚠️ THE INBOX'S OWN DISMISS, NOT `leaveIt`'S (owner). This mark only hides
// the one-line notice below a refusal a reader has already noticed; the
// buried write itself is untouched and stays listed on the Sync page until
// `leaveIt` there drops it for good. A fresh refusal — any `dead.id` above
// the one stored here — brings the notice back on its own.
const LOST_DISMISS_MARK = 'lost_dismissed_id';

export function InboxScreen({ onOpen, onOpenSync }: {
  onOpen: (task: { tenantId: number; id: number }) => void;
  onOpenSync: () => void;
}): React.ReactElement {
  const app = useApp();
  const navigation = useNavigation();
  const words = taskDetailLabels(app.locale);
  const sync = syncLabels(app.locale);
  const view = useView((held) => syncScreen(held.db, held.today));
  const rowWords = taskRowLabels(app.locale);
  const { eventSomeone: someone } = mobileLabels(app.locale);
  const sayDone = useDone();
  // ⚠️ THE ROWS AND THEIR CARDS IN ONE READ, so a swipe never acts on a card
  // read for a different list. `cardsWhereEditable` is what says read-only.
  const inbox = useView(async (held) => {
    const items = await inboxNews(held.db, someone);
    const pairs = JSON.stringify(items.map((one) => [one.tenantId, one.taskId]));
    const cards = items.length === 0 ? [] : await cardsWhereEditable(
      held.db,
      '(t.tenant_id, t.id) in (select json_extract(value, \'$[0]\'), json_extract(value, \'$[1]\') from json_each(?))',
      [pairs], held.today, await pendingKeys(held.db), held.clockFormat
    );

    return { items, cards: new Map(cards.map((card) => [`${card.tenantId}:${card.id}`, card])) };
  }, [someone]);
  const [dismissedLostId, setDismissedLostId] = React.useState(0);
  const [leaveError, setLeaveError] = React.useState<string | null>(null);

  // ⚠️ ONCE, AND ONLY IF THERE IS NOTHING THERE. See the note above on why a
  // device with no mark is shown nothing rather than everything.
  React.useEffect(() => {
    let alive = true;

    void (async () => {
      if (await readMark(app.db, INBOX_MARK) !== null) {
        return;
      }

      await writeMark(app.db, INBOX_MARK, new Date().toISOString());

      if (alive) {
        app.touch();
      }
    })();

    return () => { alive = false; };
  }, [app]);

  React.useEffect(() => {
    let alive = true;

    void readMark(app.db, LOST_DISMISS_MARK).then((raw) => {
      if (alive) setDismissedLostId(raw ? Number(raw) || 0 : 0);
    });

    return () => { alive = false; };
  }, [app.db]);

  const read = async (): Promise<void> => {
    await writeMark(app.db, INBOX_MARK, new Date().toISOString());
    app.touch();
  };

  const happened = inbox?.items ?? [];
  const lost = (view?.lost ?? []).filter((one) => one.id > dismissedLostId);
  const dismissLost = async (): Promise<void> => {
    const ids = (view?.lost ?? []).map((one) => one.id);

    if (ids.length === 0) {
      return;
    }

    const maxId = Math.max(...ids);

    await writeMark(app.db, LOST_DISMISS_MARK, String(maxId));
    setDismissedLostId(maxId);
  };
  const empty = view !== null
    && view.news.length === 0
    && lost.length === 0
    && happened.length === 0;

  // ⚠️ NATIVE NOW (D9, P3), AND A WORD, NOT A GLYPH: "Mark all as read" is
  // offered only while there is something to clear, on either platform.
  useEffect(() => {
    const shown = happened.length > 0;

    navigation.setOptions({
      headerRight: shown ? () => (
        <Pressable
          onPress={() => void read()}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel={strings.inboxMarkRead}
          testID="inbox-mark-read"
        >
          <Text style={[text.body, styles.markRead]}>{strings.inboxMarkRead}</Text>
        </Pressable>
      ) : undefined,
      unstable_headerRightItems: shown ? () => [{
        type: 'button',
        label: strings.inboxMarkRead,
        accessibilityLabel: strings.inboxMarkRead,
        onPress: () => void read(),
      }] : () => [],
    });
    // ⚠️ THE REAL DEPS OF `read` (adversarial review), not the whole `app`
    // object — `app.db`/`app.touch` are what it closes over, and listing
    // `app` itself would re-run this on every field it carries, most of
    // which have nothing to do with the header.
  }, [navigation, happened.length, app.db, app.touch]);

  // ⚠️ HOME'S RULES, NOT A NEW SET. A row whose card is missing, done,
  // read-only or a milestone cannot be completed from here; a swipe needs
  // only an editable card.
  const complete = async (card: Card): Promise<void> => {
    await completeTask(app.db, card.tenantId, card.id);
    app.touch();
    sayDone(await completedTaskNews(app, card));
  };
  const when = (at: number): string => {
    const moment = localMoment(new Date(at).toISOString());

    return moment === null ? '' : moment.day === app.today ? clockLabel(moment.time, app.clockFormat) : shortDay(moment.day, app.today);
  };

  return (
    <ScrollView style={styles.screen} contentInsetAdjustmentBehavior="automatic" onScrollBeginDrag={closeOpenSwipe}>
      {empty ? (
        <View style={styles.empty}>
          <Text style={text.body}>{strings.inboxEmpty}</Text>
          <Text style={text.small}>{strings.inboxBlurb}</Text>
        </View>
      ) : null}

      {view?.news.map((item) => (
        <Panel key={`${item.id}:${item.field}`} style={styles.panel}>
          <Text style={[text.card, styles.headline]}>{item.headline}</Text>
          <Text style={text.small}>
            {/* ⚠️ NOBODY NAMED, NO `:names` SENTENCE: the server's own words instead. */}
            {item.confirm && item.confirm.atRisk.length > 0
              ? words.boardConfirmAssignee.replaceAll(':names', item.confirm.atRisk.map((one) => one.name).join(', '))
              : item.body}
          </Text>
          <View style={styles.answers}>
            {/* ⚠️ A STRANDED ASSIGNEE HAS NOTHING TO CHANGE BACK: the unlink
                never happened. The answer is to send it again, knowingly. */}
            {item.confirm ? (
              <Button
                label={words.boardRemove}
                onPress={async () => {
                  await removeAnyway(app.db, item.id);
                  app.touch();
                }}
              />
            ) : (
              <Button
                label={strings.changeItBack}
                onPress={async () => {
                  await changeItBack(app.db, item.id);
                  app.touch();
                }}
              />
            )}
            <Button
              label={strings.leaveIt}
              onPress={async () => {
                try {
                  await leaveIt(app.db, item.id);
                  setLeaveError(null);
                  app.touch();
                } catch {
                  setLeaveError(words.saveFailed);
                }
              }}
            />
          </View>
        </Panel>
      ))}

      {leaveError ? <Text style={[text.small, styles.leaveError]}>{leaveError}</Text> : null}

      {happened.length > 0 ? (
        <>
          {/* ⚠️ THE COUNT IS ON THE BADGE ON iOS; Android's badge is a dot. */}
          <SectionHeading label={strings.inboxSince} count={Platform.OS === 'android' ? happened.length : undefined} />
          {happened.map((item) => {
            const card = inbox?.cards.get(`${item.tenantId}:${item.taskId}`);
            const editable = card !== undefined && card.canEdit !== false;
            const doable = editable && !card.done && card.type !== MILESTONE;
            const second = item.what ?? (item.said !== null ? (item.who ? `${item.who}: ${item.said}` : item.said) : strings.inboxChanged);
            const third = [when(item.at), item.space].filter(Boolean).join(' · ');
            // O21: an editable row swipes to When / Priority and Move, and says the same as actions.
            const row = (acts?: TaskSwipeActs) => {
              const actions = [...(doable ? [{ name: 'complete', label: rowWords.complete }] : []), ...(acts?.actions ?? [])];

              return (
              <Pressable
                style={styles.row}
                accessibilityRole="button"
                accessibilityLabel={[item.taskTitle, second, third].filter(Boolean).join(', ')}
                accessibilityActions={actions.length > 0 ? [{ name: 'activate' }, ...actions] : undefined}
                onAccessibilityAction={(event) => {
                  const name = event.nativeEvent.actionName;

                  if (name === 'complete' && doable) void complete(card);
                  else if (name === 'activate') onOpen({ tenantId: item.tenantId, id: item.taskId });
                  else acts?.run(name);
                }}
                testID={`inbox-${item.key}`}
                onPress={() => onOpen({ tenantId: item.tenantId, id: item.taskId })}
              >
                <Text style={text.card} numberOfLines={1}>{item.taskTitle}</Text>
                <Text style={text.small} numberOfLines={2}>{second}</Text>
                {third ? <Text style={text.small} numberOfLines={1}>{third}</Text> : null}
              </Pressable>
              );
            };

            return editable
              ? <TaskSwipe key={item.key} card={card}>{row}</TaskSwipe>
              : <React.Fragment key={item.key}>{row()}</React.Fragment>;
          })}
        </>
      ) : null}

      {/* ⚠️ ONE LINE, NEVER THE LIST (owner). The list of what could not be
          sent is the Sync page's now; this is only news that it exists, and
          it stays until either a tap opens that page or ✕ dismisses it — a
          fresh refusal (a higher `dead.id`) brings it straight back. */}
      {lost.length > 0 ? (
        <View style={styles.noticeRow}>
          <Pressable
            style={styles.noticeTextButton}
            accessibilityRole="button"
            accessibilityLabel={sync.lostNotice(lost.length)}
            testID="inbox-lost-notice"
            onPress={onOpenSync}
          >
            <Text style={[text.small, styles.noticeText]} numberOfLines={2}>{sync.lostNotice(lost.length)}</Text>
          </Pressable>
          <Pressable
            style={styles.dismissButton}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={strings.dismiss}
            testID="inbox-lost-dismiss"
            onPress={() => void dismissLost()}
          >
            <Glyph name="close" size={ICON.inline} color={colour.faint} />
          </Pressable>
        </View>
      ) : null}

      <View style={styles.tail} />
    </ScrollView>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  empty: { padding: space.xl, gap: space.sm },
  panel: { marginHorizontal: space.lg, marginBottom: space.md, gap: space.sm },
  headline: { fontWeight: '600' },
  markRead: { color: colour.accentDeep },
  answers: { flexDirection: 'row', gap: space.sm, paddingTop: space.xs },
  row: {
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    gap: 2,
    backgroundColor: colour.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colour.line,
  },
  noticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    backgroundColor: colour.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colour.line,
  },
  noticeTextButton: { flex: 1 },
  noticeText: { color: colour.brickInk },
  // ⚠️ 44pt MINIMUM TAP TARGET, not the 18pt glyph it draws — VoiceOver and a
  // thumb both need the padding, not just the icon.
  dismissButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  leaveError: { paddingHorizontal: space.lg, paddingBottom: space.sm, color: colour.brickInk },
  tail: { height: RAIL_CLEARANCE },
}));
