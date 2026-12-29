/**
 * Habits — the opt-in tab hosting the web's own `HabitsView` (C of
 * dev-docs/2026-09-23-mobile-web-parity.md, D14/D15).
 *
 * ⚠️ OFFLINE. The rows are the feed's `habits` in this device's store
 * (`@piju/core/view/habits`), and a tick is `habit.checkin` — an absolute
 * amount for a NAMED day, queued like any write, so a tick made tonight and
 * sent tomorrow lands tonight. Any past day of the week strip toggles (D15);
 * the streak and the stash stay what the server last said until the pull.
 *
 * ⚠️ EVERY VERB IS QUEUED TOO: the web's own sheet creates and edits
 * (`habit.create` under a `-seq` id until it settles, `habit.update` with only
 * the fields changed), and archive/restore, skip, note, pause
 * and reorder are `habit.*` commands. Archived rows stay restorable here until
 * the next pull. Reminders are already server push; the phone schedules none.
 *
 * ⚠️ QUOTES STAY ON THE WEB: the feed carries no habit's quote list (the
 * first page's budget), so the form hides its quotes editor (`hideQuotes`) and
 * an edit never sends `quotes`; a create sends the web's empty default.
 *
 * ⚠️ TODAY'S NOTE IS OFFLINE (the feed's `habit_notes`, and `habit.note` draws
 * at once), so the editor opens on what was written. THE DIARY AND THE LEDGER
 * ARE ONLINE: `/api/v1/habits/diary` (the latest thirty days) and `/ledger`,
 * read on each visit and when the connection returns. Until one answers the
 * ledger is left out rather than drawn empty, and offline the screen says so;
 * the diary's today shows a note held here for today, which may be newer.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView } from 'react-native';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { CalendarCheck, Fire, PencilSimple } from 'phosphor-react-native';

import {
  HabitsView, addDraftReminder, emptyHabitDraft, habitDraftFrom, habitDraftPayload, toggleDraftDay, type HabitDraft, type HabitsViewProps,
} from '@piju/ui/components/app/HabitsView';
import { habitsLabels } from '@piju/ui/generated/habits';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import {
  archiveHabit, checkInHabit, createHabit, noteHabit, pauseHabit, reorderHabits, skipHabit, updateHabit,
} from '@piju/core/actions/write';
import { habitsScreen, tapAmount, type HabitScreenRow } from '@piju/core/view/habits';
import { habitsDiary, habitsLedger, type HabitDiaryDay, type HabitLedgerLine } from '@piju/core/wire/online';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';

import { SharedTokens } from '../SharedTokens';
import { Glyph, ICON } from '../icons';
import { Muted } from '../parts';
import type { FormSheetProps } from '../sheets/FormSheet';
import { useControlledSheet } from '../sheets/host';
import { RAIL_CLEARANCE } from '../surface';
import { colour, space, themed } from '../theme';
import { useApp, useView } from '../state';

/** The view's Font Awesome names, drawn in this app's set — `FocusScreen`'s `glyphFor`. */
function glyphFor(name: string): React.ReactNode {
  switch (name) {
    case 'fas fa-calendar-check': return <CalendarCheck size={28} color={colour.faint} />;
    case 'fas fa-fire': return <Fire size={14} weight="fill" color={colour.accentDeep} />;
    case 'fas fa-pen': return <PencilSimple size={12} color={colour.faint} />;
    default: return null;
  }
}

/** Fields sent together, so the server never reads one without its partner. */
const TOGETHER = [['frequency', 'schedule'], ['duration_kind', 'duration_days', 'ends_on']];

/**
 * `habit.update`'s fields: every form field the reader changed, the title
 * included only when it did — never `quotes` (see the header).
 */
export function changedFields(was: HabitDraft, now: HabitDraft): Record<string, unknown> {
  const before = habitDraftPayload(was);
  const after = habitDraftPayload(now);
  const changed = new Set(Object.keys(after).filter((key) => JSON.stringify(after[key]) !== JSON.stringify(before[key])));

  for (const group of TOGETHER) {
    if (group.some((key) => changed.has(key))) group.forEach((key) => changed.add(key));
  }
  changed.delete('quotes');

  return Object.fromEntries([...changed].map((key) => [key, after[key]]));
}

interface Sheet {
  mode: 'create' | 'edit';
  id: number | null;
  opened: HabitDraft;
  draft: HabitDraft;
}

export function HabitsScreen(): React.ReactElement {
  const app = useApp();
  // ⚠️ THE READER'S TODAY, FROM THE FEED (`from` + 42), NEVER `app.today`:
  // a phone a zone ahead would name a day the server refuses as future.
  const view = useView((held) => habitsScreen(held.db), []);
  const rows = view?.rows ?? [];
  const labels = habitsLabels[app.locale] ?? habitsLabels.en;
  const today = view?.today ?? app.today;
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [note, setNote] = useState<{ id: number; day: string | null } | null>(null);
  const [pauseId, setPauseId] = useState<number | null>(null);
  const scroller = useRef<ScrollView>(null);
  const transport = app.offline ? null : app.transport;
  const [online, setOnline] = useState<{ diary: Record<string, HabitDiaryDay[]>; ledger: HabitLedgerLine[] } | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    if (!transport) return;
    void Promise.all([habitsDiary(transport), habitsLedger(transport)])
      .then(([diary, ledger]) => { setOnline({ diary: diary.diary, ledger: ledger.ledger }); setFailed(false); })
      .catch(() => setFailed(true));
  }, [transport]);
  const focused = useIsFocused();
  useEffect(() => {
    if (focused) load();
  }, [focused, load]);

  // The view's panels are drawn over its own box, so bring its top into view.
  useEffect(() => {
    if (note !== null || pauseId !== null) scroller.current?.scrollTo?.({ y: 0, animated: false });
  }, [note !== null, pauseId !== null]);

  const done = (written: Promise<unknown>): void => {
    void written.then(() => app.touch());
  };
  const check = (id: number, day: string, amount: (row: HabitScreenRow) => number | null): void => {
    const row = rows.find((one) => one.id === id);
    const next = row === undefined ? null : amount(row);

    if (row === undefined || next === null) return;
    done(checkInHabit(app.db, row.tenantId, row.id, day, next));
  };
  const edit = (change: (draft: HabitDraft) => HabitDraft): void => setSheet((was) => (was === null ? was : { ...was, draft: change(was.draft) }));
  const open = (mode: Sheet['mode'], id: number | null, draft: HabitDraft): void => setSheet({ mode, id, opened: draft, draft });

  /** True once written; a failed write says so and keeps the draft open (`FormSheet` stays). */
  const onSave = async (): Promise<boolean> => {
    // The web's own check: no title, no save — the sheet stays open.
    if (sheet === null || sheet.draft.title.trim() === '') return false;

    const fields = changedFields(sheet.opened, sheet.draft);

    try {
      if (sheet.mode === 'create' || sheet.id === null) await createHabit(app.db, { ...habitDraftPayload(sheet.draft), starts_on: today });
      else if (Object.keys(fields).length > 0) await updateHabit(app.db, sheet.id, fields);
    } catch (error) {
      Alert.alert(labels.saveFailed, error instanceof Error ? error.message : undefined);

      return false;
    }
    app.touch();
    setSheet(null);

    return true;
  };
  const onNote = (id: number, day: string | undefined, text: string | null): void => {
    done(noteHabit(app.db, id, day ?? today, text === null || text.trim() === '' ? null : text));
    setNote(null);
  };

  const common: HabitsViewProps = {
    today,
    // Display-only (D13): the habit ROWS/weekly targets stay ISO Monday
    // everywhere in core; only the reminder chips' clock and the reordered
    // weekday discs follow the reader — the web's own `Habits.tsx` passes
    // both the same way.
    firstDay: app.first,
    timeFormat: app.clockFormat,
    habits: online === null ? rows : rows.map((row) => ({
      ...row,
      // Only a note held here for today (`todayNote` is non-null only when the
      // stored `habit_notes` day is today); otherwise the server's line stands.
      diary: (online.diary[String(row.id)] ?? []).map((entry) => (entry.day === today && row.todayNote !== null ? { ...entry, note: row.todayNote } : entry)),
    })),
    archived: view?.archived ?? [],
    ledger: online?.ledger,
    hideLedger: online === null,
    hideQuotes: true,
    urls: { store: '', update: '', archive: '', checkin: '', uncheck: '', note: '' },
    labels,
    sheetOpen: sheet !== null,
    sheetMode: sheet?.mode ?? 'create',
    editingId: sheet?.id ?? null,
    draft: sheet?.draft ?? emptyHabitDraft(),
    noteModalHabitId: note?.id ?? null,
    noteModalDay: note?.day ?? null,
    pauseHabitId: pauseId,
    onOpenPause: (habit) => setPauseId(habit.id),
    onClosePause: () => setPauseId(null),
    icon: glyphFor,
    onToggleToday: (habit) => check(habit.id, today, (row) => tapAmount(row, today)),
    onToggleDay: (habit, day) => check(habit.id, day, (row) => tapAmount(row, day)),
    onAdjustToday: (habit, delta) => check(habit.id, today, (row) => Math.max(0, row.todayAmount + delta)),
    onSetAmount: (habit, amount) => check(habit.id, today, () => amount),
    onSkip: (habit) => done(skipHabit(app.db, habit.id, today)),
    onOpenNote: (habit, day) => setNote({ id: habit.id, day: day ?? null }),
    onSaveNote: (habit, text, day) => onNote(habit.id, day, text),
    onDeleteNote: (habit, day) => onNote(habit.id, day, null),
    onCloseNoteModal: () => setNote(null),
    // The web's date input only ever says Y-m-d, as `habit.pause` validates.
    onPause: (habit, until) => { if (until === null || /^\d{4}-\d{2}-\d{2}$/.test(until)) done(pauseHabit(app.db, habit.id, until)); },
    onResume: (habit) => done(pauseHabit(app.db, habit.id, null)),
    onRestore: (id) => done(archiveHabit(app.db, id, false)),
    onReorder: (ids) => done(reorderHabits(app.db, ids)),
    onOpenCreate: () => open('create', null, emptyHabitDraft()),
    onOpenEdit: (habit) => open('edit', habit.id, habitDraftFrom(habit)),
    onCloseSheet: () => setSheet(null),
    onDraftChange: (field, value) => edit((draft) => ({ ...draft, [field]: value })),
    onToggleDraftDay: (day) => edit((draft) => toggleDraftDay(draft, day)),
    onAddReminder: (hhmm) => edit((draft) => addDraftReminder(draft, hhmm)),
    onRemoveReminder: (hhmm) => edit((draft) => ({ ...draft, reminders: draft.reminders.filter((one) => one !== hhmm) })),
    onSave: () => void onSave(),
    onArchive: () => {
      if (sheet?.id != null) done(archiveHabit(app.db, sheet.id, true));
      setSheet(null);
    },
  };

  // ⚠️ THE FORM IS ITS OWN NATIVE SHEET (`FormSheet`), NOT THE WEB'S CARD: the
  // list draws none (`sheetOpen={false}`); New and Edit share this one, flat.
  // ⚠️ THE LAST OPEN SHEET WHILE IT ANIMATES OUT: redrawn from `null` it would
  // flash an empty, autofocused "New habit" on its way down.
  const lastSheet = useRef<Sheet | null>(null);
  if (sheet !== null) lastSheet.current = sheet;
  const shown = sheet ?? lastSheet.current;
  const dirty = sheet !== null && (sheet.mode === 'create'
    ? JSON.stringify(sheet.draft) !== JSON.stringify(sheet.opened)
    : Object.keys(changedFields(sheet.opened, sheet.draft)).length > 0);
  const words = richEditorChrome[app.locale] ?? richEditorChrome.en;
  const form: FormSheetProps = {
    title: shown?.mode === 'edit' ? labels.edit : labels.new,
    cancelLabel: labels.cancel,
    applyLabel: labels.save,
    // No name, or an edit that changes nothing: ✓ dimmed.
    canApply: sheet !== null && sheet.draft.title.trim() !== '' && (sheet.mode === 'create' || dirty),
    dirty,
    discard: { title: words.page.discardTitle, keep: words.page.keepEditing, go: words.page.discard },
    form: (
      <SharedTokens>
        <HabitsView
          {...common}
          formOnly
          sheetMode={shown?.mode ?? 'create'}
          editingId={shown?.id ?? null}
          draft={shown?.draft ?? emptyHabitDraft()}
        />
      </SharedTokens>
    ),
    closed: sheet === null,
    onApply: onSave,
    onClose: () => setSheet(null),
    testID: 'habits-sheet',
  };
  const openForm = useControlledSheet<FormSheetProps>('formSheet', form);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (sheet === null) {
      wasOpen.current = false;
    } else if (!wasOpen.current) {
      // ⚠️ REFUSED WHILE THE LAST ONE IS STILL ANIMATING OUT (`host.ts`'s one
      // at a time): nothing opened, so nothing is held open either — the tap
      // is dropped and the next one opens.
      if (openForm()) wasOpen.current = true; else setSheet(null);
    }
  }, [sheet, openForm]);

  // The web's app-bar "New habit", as a native header "+" — `InboxScreen`'s
  // header-button pattern: a `Pressable` for Android and older iOS, the
  // native item where iOS draws one.
  const navigation = useNavigation();
  const newLabel = labels.new;
  const openNew = useRef(() => {});
  openNew.current = () => open('create', null, emptyHabitDraft());

  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <Pressable onPress={() => openNew.current()} hitSlop={12} accessibilityRole="button" accessibilityLabel={newLabel} testID="habits-new">
          <Glyph name="add" size={ICON.rail} color={colour.accentDeep} />
        </Pressable>
      ),
      unstable_headerRightItems: () => [{
        type: 'button',
        label: newLabel,
        icon: { type: 'sfSymbol', name: 'plus' },
        accessibilityLabel: newLabel,
        onPress: () => openNew.current(),
      }],
    });
  }, [navigation, newLabel]);

  return (
    <SharedTokens>
      <ScrollView ref={scroller} style={styles.screen} contentContainerStyle={styles.body} contentInsetAdjustmentBehavior="automatic">
        <HabitsView {...common} sheetOpen={false} testID="habits-screen" />
        {online === null && (!transport || failed) ? (
          <Muted style={styles.line}>{taskDetailLabels(app.locale).needsConnection}</Muted>
        ) : null}
      </ScrollView>
    </SharedTokens>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  // The phone's side gutter, as every other list screen has.
  body: { flexGrow: 1, paddingHorizontal: space.lg, paddingBottom: RAIL_CLEARANCE },
  line: { textAlign: 'center' as const },
}));
