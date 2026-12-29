/**
 * The bin — the web's own `TrashView`, over `/api/v1/trash`.
 *
 * ⚠️ `resources/js/web/screens/Trash.tsx` IS THE REFERENCE: the same rows, the
 * same confirmation before anything goes for good, the same tally sentence
 * (`@piju/ui/trash-report`), the same "Empty the trash" standing down while
 * a search narrows the list. Its writes are the web's own endpoints; the
 * server resolves every task and `actIn()`s off its row.
 *
 * ⚠️ ONLINE-ONLY: the bin is not in the feed. With no connection it draws the
 * offline line and nothing stale. A restore PULLS, so the task comes back into
 * this phone's lists.
 *
 * ⚠️ NOTES TOO, ONLY BECAUSE `KINDS` ASKS (dev-docs/2026-09-30-notes-improvements.md
 * D4): the server lists, bulk-acts on and empties notes only for a client
 * that names them. A note's row key is its NEGATIVE id, since a task and a
 * note can share one — web/desktop `trashShape.ts`'s `rowKey()`/`splitKeys()`.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';

import { TrashBulkBar } from '@piju/ui/components/TrashBulkBar';
import { TrashView } from '@piju/ui/components/TrashView';
import { taskDetailLabels, taskDetailT } from '@piju/ui/task-detail-labels';
import { reportOn, type Tally } from '@piju/ui/trash-report';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import { bin, binAct, OnlineError, type BinItem, type BinKind } from '@piju/core/wire/online';
import { mobileLabels } from '@piju/ui/mobile-labels';

import { SharedTokens } from '../SharedTokens';
import { Glyph, ICON } from '../icons';
import { Muted, useNotice } from '../parts';
import { deviceRandomBytes } from '../platform';
import { RAIL_CLEARANCE } from '../surface';
import { useTabBarInset } from '../tabBarInset';
import { colour, shadow, space, text, themed } from '../theme';
import { useApp } from '../state';

type Act = Parameters<typeof binAct>[1];

const ALL_KINDS: BinKind[] = ['task', 'note'];
const rowKey = (item: BinItem): number => (item.kind === 'note' ? -item.id : item.id);
const split = (keys: readonly number[]) => ({
  ids: keys.filter((key) => key > 0),
  noteIds: keys.filter((key) => key < 0).map((key) => -key),
});

/**
 * ⚠️ `notesOnly` (the Notes ⋯'s "Deleted notes") only picks the INITIAL filter. `kinds` means
 * exactly the kinds listed, on the read and on every act — so Empty under "Tasks" never reaches a
 * note and vice versa.
 */
export function BinScreen({ notesOnly = false }: { notesOnly?: boolean } = {}): React.ReactElement {
  const [kind, setKind] = useState<'all' | BinKind>(notesOnly ? 'note' : 'all');
  const KINDS: BinKind[] = kind === 'all' ? ALL_KINDS : [kind];
  const app = useApp();
  const t = taskDetailT(app.locale);
  const say = useNotice();
  const tabBarInset = useTabBarInset();
  const transport = app.offline ? null : app.transport;
  const [list, setList] = useState<{ items: BinItem[]; term: string | null; retentionDays: number; maxSearch: number } | null>(null);
  const [term, setTerm] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    if (transport === null) return;
    void bin(transport, term, undefined, KINDS).then((answer) => { setList(answer); setFailed(false); }).catch(() => setFailed(true));
  }, [transport, term, kind]);

  const focused = useIsFocused();
  useEffect(() => {
    if (focused) load();
  }, [focused, load]);

  /** One act, its sentence, and — when anything moved — a re-read and a pull. */
  const act = (what: Act, tell: (tally: Tally) => boolean): void => {
    if (transport === null) return;
    void binAct(transport, what, mintIdempotencyKey(deviceRandomBytes))
      .then((tally) => {
        if (!tell(tally as Tally)) return;
        setSelected(new Set());
        load();
        void app.syncNow();
      })
      .catch((error: unknown) => say(error instanceof OnlineError && error.status !== null ? error.message : taskDetailLabels(app.locale).needsConnection));
  };

  const single = (done: string) => (): boolean => { say(done); return true; };
  const tallied = (tally: Tally): boolean => {
    const report = reportOn(tally, t);
    say(report.message);

    return report.status !== 'danger';
  };

  const bulkRestore = (keys: readonly number[]): void => {
    if (keys.length > 0) act({ bulk: 'restore', ...split(keys), kinds: KINDS }, tallied);
  };
  const bulkPurge = (keys: readonly number[]): void => {
    if (keys.length > 0) confirm(t('trash_confirm_purge_many'), t('trash_purge_many_cost'), t('trash_purge_go'), () => act({ bulk: 'purge', ...split(keys), kinds: KINDS }, tallied));
  };

  /** The web's `confirmThen` with its `costs` line, as the phone asks. */
  const confirm = (title: string, cost: string, go: string, then: () => void): void => {
    Alert.alert(title, cost, [
      { text: t('confirm_cancel'), style: 'cancel' },
      { text: go, style: 'destructive', onPress: then },
    ]);
  };

  if (transport === null || failed || list === null) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.body}>
        {transport === null || failed ? <Muted style={styles.line}>{taskDetailLabels(app.locale).needsConnection}</Muted> : null}
      </ScrollView>
    );
  }

  const actionable = list.items.some((item) => item.viewer_can_restore);
  const mobile = mobileLabels(app.locale);
  const showBulkBar = actionable && selected.size > 0;

  return (
    <SharedTokens>
      <View style={styles.screen}>
        <ScrollView
          style={styles.screen}
          contentContainerStyle={[styles.body, showBulkBar ? styles.bodyWithBulkBar : null]}
          contentInsetAdjustmentBehavior="automatic"
        >
          <Muted>{t('trash_intro', { days: list.retentionDays })}</Muted>
          <TrashView
            kindFilter={{
              value: kind,
              onChange: (next) => { setKind(next); setSelected(new Set()); },
              labels: { all: mobile.filterAll, task: mobile.filterTasks, note: mobile.filterNotes },
            }}
            bulkBar="none"
            items={list.items.map((item) => ({
              id: rowKey(item),
              title: item.title,
              spaceName: item.space_name,
              subtasks: item.subtask_count > 0 ? t('trash_subtasks', { count: item.subtask_count }) : undefined,
              deletedBy: item.deleted_by_you ? t('trash_deleted_by_you') : item.deleted_by === null ? undefined : t('trash_deleted_by', { name: item.deleted_by }),
              remaining: item.days_left === null || item.days_left <= 0
                ? t('trash_expired')
                : item.days_left === 1 ? t('trash_days_left_one') : t('trash_days_left', { count: item.days_left }),
              urgent: item.days_left !== null && item.days_left <= 1,
              actionable: item.viewer_can_restore,
              selectLabel: t('trash_select_row', { title: item.title }),
              kindLabel: item.kind === 'note' ? mobile.trashKindNote : undefined,
              kindIcon: item.kind === 'note' ? <Glyph name="notes" size={ICON.inline} color={colour.muted} /> : undefined,
              restoreIcon: <Glyph name="restore" size={ICON.inline} color={colour.ink} />,
              purgeIcon: <Glyph name="bin" size={ICON.inline} color={colour.brick} />,
            }))}
            term={list.term}
            maxSearch={list.maxSearch}
            selected={selected}
            onToggle={(id) => setSelected((was) => {
              const next = new Set(was);
              if (next.has(id)) next.delete(id);
              else next.add(id);

              return next;
            })}
            onSelectAll={() => setSelected(new Set(list.items.filter((item) => item.viewer_can_restore).map(rowKey)))}
            onClearSelection={() => setSelected(new Set())}
            onSearch={(draft) => setTerm(draft.trim() === '' ? null : draft)}
            onClearSearch={() => setTerm(null)}
            onRestore={(key) => (key < 0
              ? act({ restoreNote: -key }, single(mobile.noteRestored))
              : act({ restore: key }, single(t('trash_restored'))))}
            onPurge={(key) => confirm(t('trash_confirm_purge'), t('trash_purge_cost'), t('trash_purge_go'),
              () => act(key < 0 ? { purgeNote: -key } : { purge: key }, single(t('trash_purged'))))}
            onBulkRestore={bulkRestore}
            onBulkPurge={bulkPurge}
            searchPlaceholder={t('trash_search')}
            searchLabel={t('search')}
            dismissLabel={t('search_clear')}
            dismissIcon={<Glyph name="close" size={ICON.inline} color={colour.muted} />}
            emptyMessage={t('trash_empty')}
            emptyHint={t('trash_intro', { days: list.retentionDays })}
            emptyIcon={<Glyph name="bin" size={ICON.rail} color={colour.faint} />}
            noResultsMessage={list.term === null ? undefined : t('trash_no_results', { term: list.term })}
            noResultsIcon={<Glyph name="noResults" size={ICON.rail} color={colour.faint} />}
            noRepeatNote={t('trash_no_repeat')}
            noRepeatIcon={<Glyph name="restore" size={ICON.inline} color={colour.muted} />}
            restoreLabel={t('trash_restore')}
            purgeLabel={t('trash_purge')}
            selectAllLabel={t('trash_select_all')}
            selectedWord={t('trash_selected')}
            clearSelectionLabel={t('trash_clear_selection')}
          />
          {/* ⚠️ IT STANDS DOWN WHILE A SEARCH IS ON, the web's reason: the endpoint
              empties the whole bin, not the rows a search left on screen. */}
          {actionable && list.term === null ? (
            <Pressable
              accessibilityRole="button"
              testID="bin-empty"
              onPress={() => confirm(t('trash_confirm_empty'), t('trash_empty_cost'), t('trash_empty_go'), () => act({ empty: true, kinds: KINDS }, tallied))}
              style={({ pressed }) => [styles.emptyButton, pressed ? styles.emptyButtonPressed : null]}
            >
              <Text style={[text.body, styles.danger]}>{t('trash_empty_all')}</Text>
            </Pressable>
          ) : null}
        </ScrollView>

        {/* ⚠️ PINNED OUTSIDE THE SCROLLVIEW, ON PURPOSE. `TrashView`'s own
            inline bar (`bulkBar="none"` above turns it off) sits in the
            scrolling list — ticking row twenty would put it off screen at the
            top, or shifting it in above the rows would move them under the
            reader's own finger. This one floats over the tab bar the same way
            the Fab and `Shell`'s `DoneBanner` do (`tabBarInset.ts`). */}
        {showBulkBar ? (
          <TrashBulkBar
            count={selected.size}
            selectedWord={t('trash_selected')}
            selectAllLabel={t('trash_select_all')}
            restoreLabel={t('trash_restore')}
            purgeLabel={t('trash_purge')}
            clearSelectionLabel={t('trash_clear_selection')}
            dismissIcon={<Glyph name="close" size={ICON.inline} color={colour.muted} />}
            onSelectAll={() => setSelected(new Set(list.items.filter((item) => item.viewer_can_restore).map(rowKey)))}
            onClearSelection={() => setSelected(new Set())}
            onBulkRestore={() => bulkRestore([...selected])}
            onBulkPurge={() => bulkPurge([...selected])}
            style={[styles.pinnedBar, { bottom: tabBarInset + space.sm }]}
          />
        ) : null}
      </View>
    </SharedTokens>
  );
}

// The pinned bar's own rough height (compact: two ~40pt rows, their gap and
// padding) — a fixed guess, not a measurement, because the row is drawn by
// `TrashBulkBar` outside this file's own layout. Generous on purpose: the
// cost of too much is a little more blank scroll, the cost of too little is
// the last row hidden under the bar.
const BULK_BAR_CLEARANCE = 108;

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  body: { paddingBottom: RAIL_CLEARANCE, padding: space.lg, gap: space.lg },
  bodyWithBulkBar: { paddingBottom: RAIL_CLEARANCE + BULK_BAR_CLEARANCE, padding: space.lg, gap: space.lg },
  // Surface + border + shadow, the same look `Fab`/`DoneBanner` float with
  // (`parts.tsx`) — `TrashBulkBar`'s own resting style is already a surface
  // with a border; the shadow is what lifts it off the list scrolling under it.
  pinnedBar: {
    position: 'absolute' as const,
    left: space.lg,
    right: space.lg,
    ...shadow,
  },
  line: { textAlign: 'center' as const },
  danger: { color: colour.brickInk, textAlign: 'center' as const },
  // A proper button, not a bare link — same radius as `TrashRow`'s own rows
  // (`packages/ui/components/TrashRow.tsx`), so the bin reads as one shape.
  emptyButton: {
    minHeight: 44,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'solid' as const,
    borderColor: colour.brickInk,
  },
  emptyButtonPressed: { backgroundColor: colour.brickTint },
}));
