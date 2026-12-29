/**
 * `HabitsView`, exercised the way the container actually drives it: props and
 * callbacks in, no transport. Every string below arrives already finished,
 * exactly as `HabitsController::show()` would hand it over.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

// ⚠️ `node:fs`, NOT `?raw` — `useMineTimelineZoom.test.ts` reads a source
// file with `?raw` because Vite serves that query straight from disk; under
// THIS runner (Vitest + jsdom) a `.css` import is stubbed to an empty string
// by default regardless of the query, to keep ordinary component tests from
// paying to parse real stylesheets — confirmed empirically (`habits.css?raw`
// resolves with `.length === 0` here). Finding 9's fix lives in this
// stylesheet, which vitest never executes either way, so the closest thing
// to a regression test for it is reading the rule's own text off disk.
// `node:fs` needed a `@ts-expect-error` here when this file lived under
// `resources/js/ui/` — moved to `packages/ui/__tests__/` with the rest of
// `HabitsView` 2026-09-22, whose own `tsconfig.json` resolves `node:fs`
// without one (a different `typescript` install than the root program's);
// vite-node still runs this file in real Node regardless.
import { readFileSync } from 'node:fs';

import {
  HabitsView,
  type HabitDraft,
  type HabitRow,
  type HabitsLabels,
  type HabitsViewProps,
} from '../../components/app/HabitsView';

// ⚠️ THE VARIABLE, NOT THE INLINE EXPRESSION. Vite's dev/SSR transform of
// `import.meta.url` resolves correctly when it is read into a variable
// first; inlined directly as `new URL(x, import.meta.url)`'s second
// argument, it silently resolves against jsdom's default document origin
// instead (`http://localhost:3000/...`) — confirmed empirically. Assigning
// it here, once, is what makes the path below land on the real file.
const testModuleUrl = import.meta.url;
const habitsCss = readFileSync(
  new URL('../../../../resources/css/shared/habits.css', testModuleUrl),
  'utf8',
) as string;
const appCss = readFileSync(new URL('../../../../resources/css/app.css', testModuleUrl), 'utf8') as string;
const desktopStylesCss = readFileSync(
  new URL('../../../../apps/desktop/src/styles.css', testModuleUrl),
  'utf8',
) as string;

const LABELS: HabitsLabels = {
  dateline: 'What you keep doing, day after day',
  empty: 'No habits yet',
  emptyHint: 'Add one you want to keep.',
  new: 'New habit',
  edit: 'Edit habit',
  archive: 'Archive',
  title: 'Name',
  frequency: 'How often',
  frequencyDaily: 'Daily',
  frequencyWeekly: 'Weekly',
  frequencyInterval: 'Every N days',
  schedule: 'Days',
  timesPerWeek: 'Times per week',
  everyDays: 'Every N days',
  goal: 'Goal',
  goalBinary: 'Done or not',
  goalCount: 'Count',
  goalTarget: 'Target',
  goalUnit: 'Unit',
  checkMode: 'How to check in',
  checkAuto: 'Auto',
  checkManual: 'Manual',
  checkCompleteAll: 'Fill',
  duration: 'How long',
  durationForever: 'Forever',
  durationCustom: 'Until…',
  endsOn: 'Ends on',
  reminders: 'Reminders',
  remindersAdd: 'Add',
  remindersHint: 'Time (HH:MM)',
  note: 'Note',
  noteSave: 'Save note',
  amountPrompt: 'How much today?',
  reward: 'Reward stash',
  rewardHint: 'Earn play money when you keep the habit.',
  rewardUnit: 'Per kept day',
  rewardAim: 'What you are saving for',
  rewardTarget: 'Target',
  streak: 'Streak',
  checkIn: 'Check in',
  uncheck: 'Undo check-in',
  amountSave: 'Save amount',
  save: 'Save',
  cancel: 'Cancel',
  saveFailed: 'Could not save that habit.',
  skip: 'Skip today',
  skipAlreadyKept: 'Already checked in today.',
  pause: 'Pause',
  pauseUntil: 'Pause until',
  resume: 'Resume',
  pausedUntil: 'Paused until',
  restore: 'Restore',
  archived: 'Archived',
  reorderUp: 'Move up',
  reorderDown: 'Move down',
  colour: 'Colour',
  ledger: 'Stash activity',
  ledgerEmpty: 'No stash activity yet.',
  ledgerReasons: {
    kept: 'Kept the habit',
    miss: 'Missed the habit',
  },
  quotes: 'Quotes',
  quotesHint: 'A line for the day.',
  quotesAddStock: 'Add a stock quote',
  quotesAddCustom: 'Add your own',
  quotesCustomPlaceholder: 'Your quote',
  quotesAnother: 'Another',
  diary: 'Diary',
  diaryEmpty: 'No notes yet.',
  diaryOpen: 'Diary',
  diaryBack: 'Back',
  diaryKept: 'Kept that day',
  diarySkipped: 'Skipped that day',
  month: 'Recent days',
  noteModalTitle: 'Add a note?',
  noteModalSave: 'Save note',
  noteModalLater: 'Later',
  noteAdd: 'Add a note…',
  noteEdit: "Edit today's note",
  noteNeedsCheckIn: 'Check in or skip today first.',
  diaryEdit: 'Edit this note',
  noteDayHeading: 'Note for :day',
  noteDayRefused: 'That day has no check-in, so its note was not saved.',
  noteDelete: 'Delete note',
  noteDeleted: 'Note deleted',
  noteUndo: 'Undo',
  rowMenu: 'Habit actions',
  pauseUntilAction: 'Pause until…',
  quoteOn: 'Quote live',
  quoteOff: 'Quote muted',
  weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
};

function icon(glyph: string): React.ReactNode {
  return <i data-testid={`icon:${glyph}`} aria-hidden />;
}

function draft(overrides: Partial<HabitDraft> = {}): HabitDraft {
  return {
    title: '',
    frequency: 'daily',
    days: [1, 2, 3, 4, 5, 6, 7],
    timesPerWeek: '3',
    everyDays: '2',
    goalKind: 'binary',
    goalTarget: '1',
    goalUnitName: '',
    checkMode: 'auto',
    durationPreset: 'forever',
    endsOn: '',
    reminders: [],
    rewardEnabled: false,
    rewardUnit: '10',
    rewardAim: '',
    rewardTarget: '',
    color: null,
    quotes: [],
    ...overrides,
  };
}

function habit(overrides: Partial<HabitRow> = {}): HabitRow {
  const today = '2026-09-14';
  const weekDays = [
    { day: '2026-09-14', expected: true, kept: false, isToday: true, canToggle: true },
    { day: '2026-09-15', expected: true, kept: false, isToday: false, canToggle: false },
    { day: '2026-09-16', expected: true, kept: false, isToday: false, canToggle: false },
    { day: '2026-09-17', expected: true, kept: false, isToday: false, canToggle: false },
    { day: '2026-09-18', expected: true, kept: false, isToday: false, canToggle: false },
    { day: '2026-09-19', expected: true, kept: false, isToday: false, canToggle: false },
    { day: '2026-09-20', expected: true, kept: false, isToday: false, canToggle: false },
  ];

  return {
    id: 1,
    title: 'Morning stretch',
    color: null,
    frequency: 'daily',
    schedule: { days: [1, 2, 3, 4, 5, 6, 7] },
    goalKind: 'binary',
    goalTarget: null,
    goalUnitName: null,
    checkMode: 'auto',
    durationKind: 'forever',
    durationDays: null,
    startsOn: today,
    endsOn: null,
    reminders: [],
    streak: 3,
    streakLongest: 5,
    week: weekDays,
    month: [{ day: today, kept: false, isToday: true }],
    todayAmount: 0,
    todayNote: null,
    todayMet: false,
    countProgress: null,
    reward: {
      enabled: true,
      unit: 10,
      aim: 'New shoes',
      target: 100,
      balance: 40,
      balanceLabel: '$40',
      progress: 0.4,
    },
    ...overrides,
  };
}

function defaultProps(overrides: Partial<HabitsViewProps> = {}): HabitsViewProps {
  return {
    today: '2026-09-14',
    habits: [],
    urls: {
      store: '/habits',
      update: '/habits/__ID__',
      archive: '/habits/__ID__/archive',
      checkin: '/habits/__ID__/checkin',
      uncheck: '/habits/__ID__/uncheck',
      note: '/habits/__ID__/note',
    },
    labels: LABELS,
    sheetOpen: false,
    sheetMode: 'create',
    editingId: null,
    draft: draft(),
    noteModalHabitId: null,
    pauseHabitId: null,
    onOpenPause: vi.fn(),
    onClosePause: vi.fn(),
    icon,
    onToggleToday: vi.fn(),
    onAdjustToday: vi.fn(),
    onSetAmount: vi.fn(),
    onSaveNote: vi.fn(),
    onCloseNoteModal: vi.fn(),
    onOpenCreate: vi.fn(),
    onOpenEdit: vi.fn(),
    onCloseSheet: vi.fn(),
    onDraftChange: vi.fn(),
    onToggleDraftDay: vi.fn(),
    onAddReminder: vi.fn(),
    onRemoveReminder: vi.fn(),
    onSave: vi.fn(),
    onArchive: vi.fn(),
    archived: [],
    ledger: [],
    quoteCatalogue: [],
    ...overrides,
  };
}

describe('HabitsView', () => {
  it('renders the empty state', () => {
    render(<HabitsView {...defaultProps()} />);

    expect(screen.getByTestId('habits-empty')).toBeTruthy();
    expect(screen.getByText('No habits yet')).toBeTruthy();
    expect(screen.getByText('Add one you want to keep.')).toBeTruthy();
  });

  it('renders a habit with its reward balance', () => {
    render(<HabitsView {...defaultProps({ habits: [habit()] })} />);

    expect(screen.getByText('Morning stretch')).toBeTruthy();
    expect(screen.getByTestId('habit-balance-1').textContent).toBe('$40');
    expect(screen.getByText('New shoes')).toBeTruthy();
    expect(screen.getByTestId('habit-meter-1')).toBeTruthy();
  });

  it('heads the list with today\'s summary: weekly habits left out, an ended pause still counted', () => {
    const kept = habit({ id: 1 });
    const keptWeek = kept.week.map((d) => (d.isToday ? { ...d, kept: true } : d));
    render(
      <HabitsView
        {...defaultProps({
          labels: { ...LABELS, todaySummary: ':done of :total done today' },
          habits: [
            { ...kept, week: keptWeek, todayMet: true },
            habit({ id: 2, pausedUntil: '2026-09-01' }),
            habit({ id: 3, frequency: 'weekly' }),
          ],
        })}
      />,
    );

    expect(screen.getByTestId('habits-today').textContent).toBe('1 of 2 done today');
  });

  it('fires the check-in callback for today', () => {
    const onToggleToday = vi.fn();
    const row = habit();

    render(<HabitsView {...defaultProps({ habits: [row], onToggleToday })} />);

    fireEvent.click(screen.getByTestId('habit-day-1-2026-09-14'));

    expect(onToggleToday).toHaveBeenCalledTimes(1);
    expect(onToggleToday).toHaveBeenCalledWith(row);
  });

  it('shows count progress when the habit has a count goal', () => {
    render(
      <HabitsView
        {...defaultProps({
          habits: [
            habit({
              goalKind: 'count',
              goalTarget: 8,
              goalUnitName: 'pages',
              countProgress: { amount: 3, target: 8, label: '3/8 pages' },
            }),
          ],
        })}
      />,
    );

    expect(screen.getByTestId('habit-progress-1').textContent).toBe('3/8 pages');
  });

  it('shows count amount in day cells when not yet kept', () => {
    const row = habit({
      goalKind: 'count',
      goalTarget: 8,
      todayAmount: 3,
      week: [
        { day: '2026-09-14', expected: true, kept: false, amount: 3, isToday: true, canToggle: true },
        { day: '2026-09-15', expected: true, kept: false, isToday: false, canToggle: false },
        { day: '2026-09-16', expected: true, kept: false, isToday: false, canToggle: false },
        { day: '2026-09-17', expected: true, kept: false, isToday: false, canToggle: false },
        { day: '2026-09-18', expected: true, kept: false, isToday: false, canToggle: false },
        { day: '2026-09-19', expected: true, kept: false, isToday: false, canToggle: false },
        { day: '2026-09-20', expected: true, kept: false, isToday: false, canToggle: false },
      ],
    });

    render(<HabitsView {...defaultProps({ habits: [row] })} />);

    expect(screen.getByTestId('habit-day-1-2026-09-14').textContent).toContain('3');
  });

  it('shows a checkmark when a count day is kept', () => {
    const row = habit({
      goalKind: 'count',
      goalTarget: 8,
      todayAmount: 8,
      todayMet: true,
      week: [
        { day: '2026-09-14', expected: true, kept: true, amount: 8, isToday: true, canToggle: true },
        { day: '2026-09-15', expected: true, kept: false, isToday: false, canToggle: false },
        { day: '2026-09-16', expected: true, kept: false, isToday: false, canToggle: false },
        { day: '2026-09-17', expected: true, kept: false, isToday: false, canToggle: false },
        { day: '2026-09-18', expected: true, kept: false, isToday: false, canToggle: false },
        { day: '2026-09-19', expected: true, kept: false, isToday: false, canToggle: false },
        { day: '2026-09-20', expected: true, kept: false, isToday: false, canToggle: false },
      ],
    });

    render(<HabitsView {...defaultProps({ habits: [row] })} />);

    expect(screen.getByTestId('habit-day-1-2026-09-14').textContent).toContain('✓');
  });

  it('prefers statusOverrides for today amount', () => {
    const row = habit({
      goalKind: 'count',
      goalTarget: 8,
      todayAmount: 2,
    });

    render(
      <HabitsView
        {...defaultProps({
          habits: [row],
          statusOverrides: { 1: { kept: false, balance: 0, balanceLabel: '$0', streak: 3, amount: 5 } },
        })}
      />,
    );

    expect(screen.getByTestId('habit-day-1-2026-09-14').textContent).toContain('5');
  });

  it('fires onSetAmount for manual count habits', () => {
    const onSetAmount = vi.fn();
    const row = habit({ goalKind: 'count', goalTarget: 8, checkMode: 'manual' });

    render(<HabitsView {...defaultProps({ habits: [row], onSetAmount })} />);

    fireEvent.change(screen.getByTestId('habits-field-amount-1'), { target: { value: '6' } });
    fireEvent.click(screen.getByTestId('habit-amount-save-1'));

    expect(onSetAmount).toHaveBeenCalledTimes(1);
    expect(onSetAmount).toHaveBeenCalledWith(row, 6);
  });

  it('shows a − / + stepper for auto count habits', () => {
    const onAdjustToday = vi.fn();
    const row = habit({
      goalKind: 'count',
      goalTarget: 3,
      checkMode: 'auto',
      todayAmount: 1,
      countProgress: { amount: 1, target: 3, label: '1/3' },
    });

    render(<HabitsView {...defaultProps({ habits: [row], onAdjustToday })} />);

    expect(screen.getByTestId('habit-step-value-1').textContent).toBe('1/3');
    fireEvent.click(screen.getByTestId('habit-step-plus-1'));
    fireEvent.click(screen.getByTestId('habit-step-minus-1'));

    expect(onAdjustToday).toHaveBeenNthCalledWith(1, row, 1);
    expect(onAdjustToday).toHaveBeenNthCalledWith(2, row, -1);
  });

  it('does not show pause or note blocks without opening the menu or modals', () => {
    const row = habit();

    render(<HabitsView {...defaultProps({ habits: [row], onPause: vi.fn() })} />);

    expect(screen.queryByTestId('habit-note-block-1')).toBeNull();
    expect(screen.queryByTestId('habit-pause-block-1')).toBeNull();
    expect(screen.queryByTestId('habit-pause-panel-1')).toBeNull();
    expect(screen.queryByTestId('habit-note-modal-1')).toBeNull();
  });

  it('exposes skip, pause, edit and diary from the row menu when open', () => {
    const onSkip = vi.fn();
    const onOpenEdit = vi.fn();
    const row = habit();

    render(
      <HabitsView
        {...defaultProps({
          habits: [row],
          onSkip,
          onPause: vi.fn(),
          onOpenEdit,
        })}
      />,
    );

    fireEvent.click(screen.getByTestId('habit-menu-1-trigger'));

    expect(screen.getByTestId('habit-menu-skip-1')).toBeTruthy();
    expect(screen.getByTestId('habit-menu-pause-1')).toBeTruthy();
    expect(screen.getByTestId('habit-menu-edit-1')).toBeTruthy();
    expect(screen.getByTestId('habit-menu-diary-1')).toBeTruthy();

    fireEvent.click(screen.getByTestId('habit-menu-skip-1'));
    expect(onSkip).toHaveBeenCalledWith(row);
  });

  it('disables skip today when the habit is already kept', () => {
    const onSkip = vi.fn();
    const base = habit();
    const row = habit({
      todayMet: true,
      week: base.week.map((day) =>
        day.isToday ? { ...day, kept: true } : day,
      ),
    });

    render(
      <HabitsView
        {...defaultProps({
          habits: [row],
          onSkip,
          onPause: vi.fn(),
        })}
      />,
    );

    fireEvent.click(screen.getByTestId('habit-menu-1-trigger'));

    expect(screen.getByTitle('Already checked in today.')).toBeTruthy();
    fireEvent.click(screen.getByTestId('habit-menu-skip-1'));
    expect(onSkip).not.toHaveBeenCalled();
  });

  it('shows the note modal when noteModalHabitId is set', () => {
    const onCloseNoteModal = vi.fn();
    const onSaveNote = vi.fn();
    const row = habit();

    render(
      <HabitsView
        {...defaultProps({
          habits: [row],
          noteModalHabitId: 1,
          onCloseNoteModal,
          onSaveNote,
        })}
      />,
    );

    expect(screen.getByTestId('habit-note-modal-1')).toBeTruthy();
    expect(screen.getByTestId('habit-note-modal-content-1')).toBeTruthy();
    expect(screen.getByText('Add a note?')).toBeTruthy();

    fireEvent.click(screen.getByTestId('habit-note-modal-later'));
    expect(onCloseNoteModal).toHaveBeenCalled();
  });

  it('does not close the note modal itself on Save — the note endpoint can refuse, so only the container decides after the write settles', () => {
    const onCloseNoteModal = vi.fn();
    const onSaveNote = vi.fn();
    const row = habit();

    render(
      <HabitsView
        {...defaultProps({
          habits: [row],
          noteModalHabitId: 1,
          onCloseNoteModal,
          onSaveNote,
        })}
      />,
    );

    fireEvent.click(screen.getByTestId('habit-note-modal-save'));

    expect(onSaveNote).toHaveBeenCalledWith(row, '');
    // A `success: false` response means the note was not saved (the day's
    // check-in can be undone elsewhere while this modal is open); this view
    // has no way to know the outcome yet, so it must not close pre-emptively.
    expect(onCloseNoteModal).not.toHaveBeenCalled();
  });

  it('shows today\'s Delete note button only when todayNote actually holds text — never for an empty note, and never for a freshly-typed unsaved draft', () => {
    const withNote = habit({ todayNote: 'Felt fine.' });

    const { rerender } = render(
      <HabitsView
        {...defaultProps({
          habits: [withNote],
          noteModalHabitId: withNote.id,
          onSaveNote: vi.fn(),
          onDeleteNote: vi.fn(),
        })}
      />,
    );

    expect(screen.getByTestId('habit-note-modal-delete')).toBeTruthy();

    const empty = habit({ todayNote: null });

    rerender(
      <HabitsView
        {...defaultProps({
          habits: [empty],
          noteModalHabitId: empty.id,
          onSaveNote: vi.fn(),
          onDeleteNote: vi.fn(),
        })}
      />,
    );

    expect(screen.queryByTestId('habit-note-modal-delete')).toBeNull();

    // ⚠️ TYPING A DRAFT MUST NOT SUMMON THE BUTTON. The field itself reads
    // `noteValue`, which layers `noteDrafts` on top of the stored note; the
    // delete button reads `storedNoteFor` directly, skipping that layer on
    // purpose — a reader who types into an empty day's field must not be
    // offered a delete for text the server has never seen.
    const field = screen.getByTestId(`habits-field-note-${empty.id}`) as HTMLTextAreaElement;
    fireEvent.change(field, { target: { value: 'Just typed, not saved yet.' } });

    expect(screen.queryByTestId('habit-note-modal-delete')).toBeNull();
  });

  it('fires onDeleteNote with no day argument from today\'s row-menu modal, mirroring onSaveNote\'s own "absent means today" contract', () => {
    const onDeleteNote = vi.fn();
    const row = habit({ todayNote: 'Felt fine.' });

    render(
      <HabitsView
        {...defaultProps({
          habits: [row],
          noteModalHabitId: row.id,
          onSaveNote: vi.fn(),
          onDeleteNote,
        })}
      />,
    );

    fireEvent.click(screen.getByTestId('habit-note-modal-delete'));

    expect(onDeleteNote).toHaveBeenCalledWith(row, undefined);
  });

  it('⚠️ never draws Delete note when onDeleteNote is not supplied, even though the day has a stored note — the optional prop the two visibility tests above used to pin as a dead button', () => {
    const row = habit({ todayNote: 'Felt fine.' });

    render(
      <HabitsView
        {...defaultProps({
          habits: [row],
          noteModalHabitId: row.id,
          onSaveNote: vi.fn(),
        })}
      />,
    );

    expect(screen.queryByTestId('habit-note-modal-delete')).toBeNull();
  });

  it('shows the daily quote when quoteToday is present', () => {
    const row = habit({
      quoteToday: 'Small steps still count.',
      quotes: [
        {
          id: 1,
          source: 'stock',
          stockKey: 'small_steps',
          body: 'Small steps still count.',
          enabled: true,
          position: 0,
        },
      ],
    });

    render(<HabitsView {...defaultProps({ habits: [row] })} />);

    expect(screen.getByTestId('habit-quote-1').textContent).toContain('Small steps still count.');
  });

  it('flips the habit card to show the diary', () => {
    const row = habit({
      diary: [
        {
          day: '2026-09-13',
          dayLabel: 'Sunday 13 September 2026',
          note: 'Felt good.',
          kept: true,
          skipped: false,
          amount: 1,
        },
        {
          day: '2026-09-12',
          dayLabel: 'Saturday 12 September 2026',
          note: 'Skipped travel.',
          kept: false,
          skipped: true,
          amount: 0,
        },
      ],
    });

    render(<HabitsView {...defaultProps({ habits: [row], onPause: vi.fn() })} />);

    fireEvent.click(screen.getByTestId('habit-menu-1-trigger'));
    fireEvent.click(screen.getByTestId('habit-menu-diary-1'));

    expect(screen.getByTestId('habit-diary-back-1')).toBeTruthy();
    expect(screen.getByTestId('habit-diary-entry-1-2026-09-13').textContent).toContain(
      'Sunday 13 September 2026',
    );
    expect(screen.getByTestId('habit-diary-entry-1-2026-09-13').textContent).toContain('Felt good.');
    expect(screen.getByTestId('habit-diary-entry-1-2026-09-12').textContent).toContain(
      'Saturday 12 September 2026',
    );

    fireEvent.click(screen.getByTestId('habit-diary-back-close-1'));
    expect(screen.getByTestId('habit-front-1')).toBeTruthy();
  });

  // --- Editing an OLDER day's note from the diary, not only today's ---

  it('shows an edit control on each diary entry, and pressing it opens the note modal for THAT day — never today', () => {
    const onOpenNote = vi.fn();
    const row = habit({
      diary: [
        {
          day: '2026-09-13',
          dayLabel: 'Sunday 13 September 2026',
          note: 'Felt good.',
          kept: true,
          skipped: false,
          amount: 1,
        },
        {
          day: '2026-09-12',
          dayLabel: 'Saturday 12 September 2026',
          note: 'Skipped travel.',
          kept: false,
          skipped: true,
          amount: 0,
        },
      ],
    });

    render(<HabitsView {...defaultProps({ habits: [row], onPause: vi.fn(), onOpenNote })} />);

    fireEvent.click(screen.getByTestId('habit-menu-1-trigger'));
    fireEvent.click(screen.getByTestId('habit-menu-diary-1'));

    fireEvent.click(screen.getByTestId('habit-diary-edit-1-2026-09-13'));
    expect(onOpenNote).toHaveBeenCalledWith(row, '2026-09-13');

    fireEvent.click(screen.getByTestId('habit-diary-edit-1-2026-09-12'));
    expect(onOpenNote).toHaveBeenCalledWith(row, '2026-09-12');
  });

  it("a diary row for TODAY takes the today path end to end: its pencil passes undefined, never its own entry.day", () => {
    const onOpenNote = vi.fn();
    const row = habit({
      diary: [
        {
          day: '2026-09-14',
          dayLabel: 'Monday 14 September 2026',
          note: 'Stale text from the server-props diary snapshot.',
          kept: true,
          skipped: false,
          amount: 1,
        },
        {
          day: '2026-09-13',
          dayLabel: 'Sunday 13 September 2026',
          note: 'Felt good.',
          kept: true,
          skipped: false,
          amount: 1,
        },
      ],
    });

    render(<HabitsView {...defaultProps({ habits: [row], onPause: vi.fn(), onOpenNote })} />);

    fireEvent.click(screen.getByTestId('habit-menu-1-trigger'));
    fireEvent.click(screen.getByTestId('habit-menu-diary-1'));

    // ⚠️ THE DATA-LOSS BUG THIS PINS: the diary is ordered day-DESC with no
    // upper bound, so today's own entry is its first row. Reverting the fix
    // passes this row's literal `entry.day` (`'2026-09-14'`) instead of
    // `undefined` — the container's `isPastDay` then reads true for TODAY,
    // seeds the field from this stale `habit.diary` snapshot instead of
    // `statusOverrides`/`todayNote`, and patches nothing on save, silently
    // dropping whatever was typed.
    fireEvent.click(screen.getByTestId('habit-diary-edit-1-2026-09-14'));
    expect(onOpenNote).toHaveBeenCalledWith(row, undefined);

    // The row right below it, for an actual past day, is unaffected.
    fireEvent.click(screen.getByTestId('habit-diary-edit-1-2026-09-13'));
    expect(onOpenNote).toHaveBeenCalledWith(row, '2026-09-13');
  });

  it('a diary entry with an empty note renders the day and its kept/skipped/amount meta with no note text, and its pencil reads "add" rather than "edit"', () => {
    const row = habit({
      diary: [
        {
          day: '2026-09-13',
          dayLabel: 'Sunday 13 September 2026',
          note: '',
          kept: true,
          skipped: false,
          amount: 2,
        },
      ],
    });

    render(
      <HabitsView {...defaultProps({ habits: [row], onPause: vi.fn(), onOpenNote: vi.fn() })} />,
    );

    fireEvent.click(screen.getByTestId('habit-menu-1-trigger'));
    fireEvent.click(screen.getByTestId('habit-menu-diary-1'));

    const entry = screen.getByTestId('habit-diary-entry-1-2026-09-13');
    expect(entry.textContent).toContain('Sunday 13 September 2026');
    expect(entry.textContent).toContain(LABELS.diaryKept);
    expect(entry.textContent).toContain('2');

    expect(screen.getByTestId('habit-diary-edit-1-2026-09-13').getAttribute('aria-label')).toBe(
      LABELS.noteAdd,
    );
  });

  it('a diary entry that already carries a note keeps showing the note text, and its pencil reads "edit" — the same noteAdd/noteEdit split the row menu already makes', () => {
    const row = habit({
      diary: [
        {
          day: '2026-09-13',
          dayLabel: 'Sunday 13 September 2026',
          note: 'Felt good.',
          kept: true,
          skipped: false,
          amount: 1,
        },
      ],
    });

    render(
      <HabitsView {...defaultProps({ habits: [row], onPause: vi.fn(), onOpenNote: vi.fn() })} />,
    );

    fireEvent.click(screen.getByTestId('habit-menu-1-trigger'));
    fireEvent.click(screen.getByTestId('habit-menu-diary-1'));

    expect(screen.getByTestId('habit-diary-entry-1-2026-09-13').textContent).toContain('Felt good.');
    expect(screen.getByTestId('habit-diary-edit-1-2026-09-13').getAttribute('aria-label')).toBe(
      LABELS.noteEdit,
    );
  });

  it('renders no diary edit control when the container offers no onOpenNote — a modal this view cannot open needs no button to open it', () => {
    const row = habit({
      diary: [
        {
          day: '2026-09-13',
          dayLabel: 'Sunday 13 September 2026',
          note: 'Felt good.',
          kept: true,
          skipped: false,
          amount: 1,
        },
      ],
    });

    render(<HabitsView {...defaultProps({ habits: [row], onPause: vi.fn() })} />);

    fireEvent.click(screen.getByTestId('habit-menu-1-trigger'));
    fireEvent.click(screen.getByTestId('habit-menu-diary-1'));

    expect(screen.queryByTestId('habit-diary-edit-1-2026-09-13')).toBeNull();
  });

  it('seeds the note modal from a PAST day\'s own diary note, not today\'s, and heads itself with that day rather than "Add a note?"/"Edit today\'s note"', () => {
    const row = habit({
      todayNote: "Today's own note — must not leak into a past day's field.",
      diary: [
        {
          day: '2026-09-13',
          dayLabel: 'Sunday 13 September 2026',
          note: 'Felt good that day.',
          kept: true,
          skipped: false,
          amount: 1,
        },
      ],
    });

    render(
      <HabitsView
        {...defaultProps({
          habits: [row],
          noteModalHabitId: row.id,
          noteModalDay: '2026-09-13',
          onOpenNote: vi.fn(),
        })}
      />,
    );

    const field = screen.getByTestId(`habits-field-note-${row.id}`) as HTMLTextAreaElement;

    expect(field.value).toBe('Felt good that day.');
    // ⚠️ `noteDayHeading` ARRIVES AS A `:day` TEMPLATE, NEVER PRE-FILLED — the
    // controller hands it over as a fixed string with a literal `:day` (no
    // Laravel-side replacement array), so this view fills it in with the
    // diary entry's own `dayLabel` itself.
    expect(screen.getByText('Note for Sunday 13 September 2026')).toBeTruthy();
    expect(screen.queryByText("Today's own note — must not leak into a past day's field.")).toBeNull();
  });

  it('hands the day back on Save from a past-day modal', () => {
    const onSaveNote = vi.fn();
    const row = habit({
      diary: [
        {
          day: '2026-09-13',
          dayLabel: 'Sunday 13 September 2026',
          note: 'Felt good.',
          kept: true,
          skipped: false,
          amount: 1,
        },
      ],
    });

    render(
      <HabitsView
        {...defaultProps({
          habits: [row],
          noteModalHabitId: row.id,
          noteModalDay: '2026-09-13',
          onOpenNote: vi.fn(),
          onSaveNote,
        })}
      />,
    );

    fireEvent.click(screen.getByTestId('habit-note-modal-save'));

    expect(onSaveNote).toHaveBeenCalledWith(row, 'Felt good.', '2026-09-13');
  });

  it('shows Delete only for a past diary day that already carries a note, reading that entry\'s own note rather than today\'s — todayNote must not leak the button onto an empty diary day', () => {
    const row = habit({
      todayNote: "Today's own note — must not leak into a past day's Delete button.",
      diary: [
        {
          day: '2026-09-13',
          dayLabel: 'Sunday 13 September 2026',
          note: 'Felt good.',
          kept: true,
          skipped: false,
          amount: 1,
        },
        {
          day: '2026-09-12',
          dayLabel: 'Saturday 12 September 2026',
          note: '',
          kept: false,
          skipped: true,
          amount: 0,
        },
      ],
    });

    const { rerender } = render(
      <HabitsView
        {...defaultProps({
          habits: [row],
          noteModalHabitId: row.id,
          noteModalDay: '2026-09-13',
          onOpenNote: vi.fn(),
          onDeleteNote: vi.fn(),
        })}
      />,
    );

    expect(screen.getByTestId('habit-note-modal-delete')).toBeTruthy();

    rerender(
      <HabitsView
        {...defaultProps({
          habits: [row],
          noteModalHabitId: row.id,
          noteModalDay: '2026-09-12',
          onOpenNote: vi.fn(),
          onDeleteNote: vi.fn(),
        })}
      />,
    );

    expect(screen.queryByTestId('habit-note-modal-delete')).toBeNull();
  });

  it('fires onDeleteNote with the diary entry\'s own day from a past-day modal, not today\'s "absent" convention', () => {
    const onDeleteNote = vi.fn();
    const row = habit({
      diary: [
        {
          day: '2026-09-13',
          dayLabel: 'Sunday 13 September 2026',
          note: 'Felt good.',
          kept: true,
          skipped: false,
          amount: 1,
        },
      ],
    });

    render(
      <HabitsView
        {...defaultProps({
          habits: [row],
          noteModalHabitId: row.id,
          noteModalDay: '2026-09-13',
          onOpenNote: vi.fn(),
          onDeleteNote,
        })}
      />,
    );

    fireEvent.click(screen.getByTestId('habit-note-modal-delete'));

    expect(onDeleteNote).toHaveBeenCalledWith(row, '2026-09-13');
  });

  it('remounts the note field when a restore lands while the modal stays open, keyed off storedNoteFor (statusOverrides), never the raw todayNote a delete/Undo never touches', () => {
    const row = habit({ id: 42, todayNote: 'Old text.' });

    const { rerender } = render(
      <HabitsView
        {...defaultProps({
          habits: [row],
          noteModalHabitId: row.id,
          onSaveNote: vi.fn(),
        })}
      />,
    );

    expect((screen.getByTestId(`habits-field-note-${row.id}`) as HTMLTextAreaElement).value).toBe('Old text.');

    // An Undo (or any container write) patches `statusOverrides`, never
    // `habit.todayNote` — `habit` itself is the server-rendered snapshot,
    // untouched without a `reload()`. Keying the field off the raw
    // `todayNote` would leave this remount key unchanged and the field
    // would still show the text from before the restore.
    rerender(
      <HabitsView
        {...defaultProps({
          habits: [row],
          noteModalHabitId: row.id,
          onSaveNote: vi.fn(),
          statusOverrides: {
            [row.id]: { kept: true, balance: 0, balanceLabel: '€0', streak: 0, note: 'Restored text.' },
          },
        })}
      />,
    );

    expect((screen.getByTestId(`habits-field-note-${row.id}`) as HTMLTextAreaElement).value).toBe(
      'Restored text.',
    );
  });

  it('keeps a draft typed for one day out of the modal when it reopens for a different day of the same habit — noteDrafts is keyed by day, not by habit id alone', () => {
    const row = habit({
      diary: [
        {
          day: '2026-09-13',
          dayLabel: 'Sunday 13 September 2026',
          note: 'Original the 13th.',
          kept: true,
          skipped: false,
          amount: 1,
        },
        {
          day: '2026-09-12',
          dayLabel: 'Saturday 12 September 2026',
          note: 'Original the 12th.',
          kept: false,
          skipped: true,
          amount: 0,
        },
      ],
    });

    const { rerender } = render(
      <HabitsView
        {...defaultProps({
          habits: [row],
          noteModalHabitId: row.id,
          noteModalDay: '2026-09-13',
          onOpenNote: vi.fn(),
        })}
      />,
    );

    const field13 = screen.getByTestId(`habits-field-note-${row.id}`) as HTMLTextAreaElement;
    fireEvent.change(field13, { target: { value: 'Typed for the 13th only.' } });
    expect(field13.value).toBe('Typed for the 13th only.');

    // Reopen the SAME modal for a different day of the SAME habit — a
    // `noteDrafts` keyed by habit id alone would still answer with the text
    // just typed above.
    rerender(
      <HabitsView
        {...defaultProps({
          habits: [row],
          noteModalHabitId: row.id,
          noteModalDay: '2026-09-12',
          onOpenNote: vi.fn(),
        })}
      />,
    );

    const field12 = screen.getByTestId(`habits-field-note-${row.id}`) as HTMLTextAreaElement;
    expect(field12.value).toBe('Original the 12th.');
  });

  it('swaps the diary face without a 3D turn when reduceMotion is on', () => {
    const row = habit({
      diary: [
        {
          day: '2026-09-13',
          dayLabel: 'Sunday 13 September 2026',
          note: 'Felt good.',
          kept: true,
          skipped: false,
          amount: 1,
        },
      ],
    });

    render(
      <HabitsView {...defaultProps({ habits: [row], onPause: vi.fn(), reduceMotion: true })} />,
    );

    fireEvent.click(screen.getByTestId('habit-menu-1-trigger'));
    fireEvent.click(screen.getByTestId('habit-menu-diary-1'));

    expect(screen.getByTestId('habit-diary-back-1')).toBeTruthy();
    expect(screen.getByTestId('habit-diary-entry-1-2026-09-13').textContent).toContain('Felt good.');
    expect(screen.getByTestId('habit-flip-1').getAttribute('style') ?? '').not.toMatch(
      /rotateY\(180deg\)/i,
    );
  });

  it('draws a datepicker for pause until when the container supplies one', () => {
    const row = habit();
    const onChange = vi.fn();

    render(
      <HabitsView
        {...defaultProps({
          habits: [row],
          onPause: vi.fn(),
          // ⚠️ `pauseHabitId` IS A PROP, NOT SOMETHING A MENU PRESS FLIPS ON
          // ITS OWN — see the two tests right below. The container owns it,
          // the same as `sheetOpen` / `noteModalHabitId`, so this test opens
          // the panel the way the container would: by supplying the prop.
          pauseHabitId: row.id,
          renderPauseDateInput: (field) => (
            <input
              type="date"
              defaultValue={field.defaultValue}
              min={field.min}
              aria-label={field.label}
              data-testid={field.testID}
              onChange={(event) => {
                field.onChange(event.currentTarget.value);
                onChange(event.currentTarget.value);
              }}
            />
          ),
        })}
      />,
    );

    const input = screen.getByTestId('habits-field-pause-1');
    expect(input.getAttribute('type')).toBe('date');
    expect(input.getAttribute('min')).toBe('2026-09-14');
    fireEvent.change(input, { target: { value: '2026-09-20' } });
    expect(onChange).toHaveBeenCalledWith('2026-09-20');
  });

  it('calls onOpenPause when the pause menu item is pressed, rather than opening its own panel', () => {
    const onOpenPause = vi.fn();
    const row = habit();

    render(
      <HabitsView
        {...defaultProps({ habits: [row], onPause: vi.fn(), onOpenPause, pauseHabitId: null })}
      />,
    );

    fireEvent.click(screen.getByTestId('habit-menu-1-trigger'));
    fireEvent.click(screen.getByTestId('habit-menu-pause-1'));

    expect(onOpenPause).toHaveBeenCalledWith(row);
    // A view-held `useState` would have opened the panel regardless of the
    // prop; onOpenPause is a spy here, so this proves there is none left.
    expect(screen.queryByTestId('habit-pause-panel-1')).toBeNull();
  });

  it('exposes a content testID inside the pause panel, distinct from its backdrop, for the container’s outside-click check', () => {
    const row = habit();

    render(
      <HabitsView {...defaultProps({ habits: [row], onPause: vi.fn(), pauseHabitId: row.id })} />,
    );

    expect(screen.getByTestId('habit-pause-panel-content-1')).toBeTruthy();
  });

  it('calls onClosePause when the pause panel’s own close controls are pressed', () => {
    const row = habit();

    const onClosePauseViaX = vi.fn();
    const { unmount } = render(
      <HabitsView
        {...defaultProps({
          habits: [row],
          onPause: vi.fn(),
          pauseHabitId: row.id,
          onClosePause: onClosePauseViaX,
        })}
      />,
    );
    fireEvent.click(screen.getByTestId('habit-pause-close'));
    expect(onClosePauseViaX).toHaveBeenCalledTimes(1);
    unmount();

    const onClosePauseViaCancel = vi.fn();
    render(
      <HabitsView
        {...defaultProps({
          habits: [row],
          onPause: vi.fn(),
          pauseHabitId: row.id,
          onClosePause: onClosePauseViaCancel,
        })}
      />,
    );
    fireEvent.click(screen.getByTestId('habit-pause-cancel'));
    expect(onClosePauseViaCancel).toHaveBeenCalledTimes(1);
  });

  it('uses uncheck accessibility label when today is kept', () => {
    const row = habit({
      week: [
        { day: '2026-09-14', expected: true, kept: true, isToday: true, canToggle: true },
        { day: '2026-09-15', expected: true, kept: false, isToday: false, canToggle: false },
        { day: '2026-09-16', expected: true, kept: false, isToday: false, canToggle: false },
        { day: '2026-09-17', expected: true, kept: false, isToday: false, canToggle: false },
        { day: '2026-09-18', expected: true, kept: false, isToday: false, canToggle: false },
        { day: '2026-09-19', expected: true, kept: false, isToday: false, canToggle: false },
        { day: '2026-09-20', expected: true, kept: false, isToday: false, canToggle: false },
      ],
    });

    render(<HabitsView {...defaultProps({ habits: [row] })} />);

    expect(screen.getByTestId('habit-day-1-2026-09-14').getAttribute('aria-label')).toBe('Undo check-in');
  });

  it('shows a dash in day cells when the day was skipped', () => {
    const row = habit({
      todaySkipped: true,
      week: [
        {
          day: '2026-09-14',
          expected: true,
          kept: false,
          skipped: true,
          isToday: true,
          canToggle: true,
        },
        { day: '2026-09-15', expected: true, kept: false, isToday: false, canToggle: false },
        { day: '2026-09-16', expected: true, kept: false, isToday: false, canToggle: false },
        { day: '2026-09-17', expected: true, kept: false, isToday: false, canToggle: false },
        { day: '2026-09-18', expected: true, kept: false, isToday: false, canToggle: false },
        { day: '2026-09-19', expected: true, kept: false, isToday: false, canToggle: false },
        { day: '2026-09-20', expected: true, kept: false, isToday: false, canToggle: false },
      ],
    });

    render(<HabitsView {...defaultProps({ habits: [row], onSkip: vi.fn() })} />);

    expect(screen.getByTestId('habit-day-1-2026-09-14').textContent).toContain('–');
  });

  it('fires onRestore when an archived habit restore button is pressed', () => {
    const onRestore = vi.fn();

    render(
      <HabitsView
        {...defaultProps({
          habits: [habit()],
          archived: [{ id: 9, title: 'Old habit', endsOn: null, archivedAt: '2026-09-01T00:00:00Z', ended: false }],
          onRestore,
        })}
      />,
    );

    fireEvent.click(screen.getByTestId('habits-archived-toggle'));
    fireEvent.click(screen.getByTestId('habit-restore-9'));

    expect(onRestore).toHaveBeenCalledTimes(1);
    expect(onRestore).toHaveBeenCalledWith(9);
  });

  it('renders ledger entries', () => {
    render(
      <HabitsView
        {...defaultProps({
          habits: [habit()],
          ledger: [
            {
              habitId: 1,
              habitTitle: 'Morning stretch',
              day: '2026-09-14',
              reason: 'kept',
              kind: 'credit',
              amount: 10,
              signedAmount: 10,
              label: '$10',
            },
          ],
        })}
      />,
    );

    const panel = screen.getByTestId('habits-ledger');
    expect(panel.textContent).toContain('Morning stretch');
    expect(panel.textContent).toContain('$10');
    expect(panel.textContent).toContain('Kept the habit');
  });

  it('formats the reward preview with the account currency', () => {
    render(
      <HabitsView
        {...defaultProps({
          preferences: { enabled: true, rewardCurrency: 'EUR', currencies: ['EUR', 'USD'] },
          sheetOpen: true,
          sheetMode: 'create',
          draft: draft({ rewardEnabled: true, rewardUnit: '10' }),
        })}
      />,
    );

    expect(screen.getByTestId('habits-reward-preview').textContent).toContain('+€10');
    expect(screen.getByTestId('habits-reward-preview').textContent).toContain('−€20');
  });

  it('exposes a content testID inside the sheet, distinct from its backdrop, for the container’s outside-click check', () => {
    render(<HabitsView {...defaultProps({ sheetOpen: true, sheetMode: 'create' })} />);

    expect(screen.getByTestId('habits-sheet-content')).toBeTruthy();
  });

  it('uses the localized diary meta labels for kept and skipped days, never the hardcoded English', () => {
    const row = habit({
      diary: [
        {
          day: '2026-09-13',
          dayLabel: 'Sunday 13 September 2026',
          note: 'Felt good.',
          kept: true,
          skipped: false,
          amount: 0,
        },
        {
          day: '2026-09-12',
          dayLabel: 'Saturday 12 September 2026',
          note: 'Skipped travel.',
          kept: false,
          skipped: true,
          amount: 0,
        },
      ],
    });

    render(<HabitsView {...defaultProps({ habits: [row], onPause: vi.fn() })} />);

    fireEvent.click(screen.getByTestId('habit-menu-1-trigger'));
    fireEvent.click(screen.getByTestId('habit-menu-diary-1'));

    expect(screen.getByTestId('habit-diary-entry-1-2026-09-13').textContent).toContain(
      LABELS.diaryKept,
    );
    expect(screen.getByTestId('habit-diary-entry-1-2026-09-12').textContent).toContain(
      LABELS.diarySkipped,
    );
    // Regression guard for the old hardcoded fallback at the skipped branch:
    // `labels.skip` ("Skip today" — the wrong tense for a past day).
    expect(screen.getByTestId('habit-diary-entry-1-2026-09-12').textContent).not.toContain(
      LABELS.skip,
    );
  });

  it('uses the localized quote-on label, never the hardcoded "On"', () => {
    const onDraftChange = vi.fn();

    render(
      <HabitsView
        {...defaultProps({
          sheetOpen: true,
          sheetMode: 'create',
          draft: draft({
            quotes: [{ source: 'custom', stockKey: null, body: 'Keep going', enabled: true }],
          }),
          onDraftChange,
        })}
      />,
    );

    expect(screen.getByTestId('habits-quote-enabled-0').textContent).toContain(LABELS.quoteOn);
    expect(screen.getByTestId('habits-quote-enabled-0').textContent).not.toContain('On');

    // The draft is a prop, not view-held state (like `sheetOpen` and
    // `pauseHabitId` above) — pressing the toggle reports the flip upward
    // rather than re-rendering itself, so this checks the callback rather
    // than expecting the label to flip to quoteOff without a re-render.
    fireEvent.click(screen.getByTestId('habits-quote-enabled-0-label'));
    expect(onDraftChange).toHaveBeenCalledWith('quotes', [
      { source: 'custom', stockKey: null, body: 'Keep going', enabled: false },
    ]);
  });

  it('uses the localized quote-off label, never the hardcoded "Off"', () => {
    render(
      <HabitsView
        {...defaultProps({
          sheetOpen: true,
          sheetMode: 'create',
          draft: draft({
            quotes: [{ source: 'custom', stockKey: null, body: 'Keep going', enabled: false }],
          }),
        })}
      />,
    );

    expect(screen.getByTestId('habits-quote-enabled-0').textContent).toContain(LABELS.quoteOff);
    expect(screen.getByTestId('habits-quote-enabled-0').textContent).not.toContain('Off');
  });

  // --- Finding 9: the pause panel and note modal must pin to the viewport,
  // the same way the sheet already does --------------------------------

  it('gives the pause panel and note modal backdrops the testID prefix habits.css pins to the viewport, kept distinct from their own content box', () => {
    const row = habit();

    render(
      <HabitsView
        {...defaultProps({
          habits: [row],
          onPause: vi.fn(),
          pauseHabitId: row.id,
          noteModalHabitId: row.id,
        })}
      />,
    );

    const pauseBackdrop = screen.getByTestId(`habit-pause-panel-${row.id}`);
    const pauseContent = screen.getByTestId(`habit-pause-panel-content-${row.id}`);
    const noteBackdrop = screen.getByTestId(`habit-note-modal-${row.id}`);
    const noteContent = screen.getByTestId(`habit-note-modal-content-${row.id}`);

    // habits.css reaches the BACKDROP through `data-habit-overlay="true"` (see
    // the test below), and these two testIDs are what the CONTAINER's own
    // outside-press check reads — `-content-` in one and not the other is
    // what tells a press inside the panel from a press on the backdrop.
    expect(pauseBackdrop.getAttribute('data-testid')).not.toContain('-content-');
    expect(pauseContent.getAttribute('data-testid')).toContain('-content-');
    expect(noteBackdrop.getAttribute('data-testid')).not.toContain('-content-');
    expect(noteContent.getAttribute('data-testid')).toContain('-content-');

    // And the content box must stay the backdrop's DESCENDANT — habits.css pins
    // the backdrop with `inset: 0`, and `styles.sheetBackdrop` centres its
    // child, so the content box only lands in the middle of the viewport
    // while it is still nested inside the (now fixed) backdrop.
    expect(pauseBackdrop.contains(pauseContent)).toBe(true);
    expect(noteBackdrop.contains(noteContent)).toBe(true);
  });

  it('keeps the create/edit sheet backdrop testID exactly "habits-sheet" — habits.css matches it by exact value, not a prefix', () => {
    render(<HabitsView {...defaultProps({ sheetOpen: true, sheetMode: 'create' })} />);

    expect(screen.getByTestId('habits-sheet').getAttribute('data-testid')).toBe('habits-sheet');
  });

  it('pins the three habits backdrops to the viewport in habits.css through `data-habit-overlay`, and through nothing else — a stylesheet vitest cannot execute, so this pins the rule’s actual text instead of its effect', () => {
    const rule = habitsCss.match(
      /\.tasks-habits \[data-habit-overlay="true"\][^{]*\{[^}]*\}/,
    );

    expect(rule).not.toBeNull();
    const ruleText = rule?.[0] ?? '';

    expect(ruleText).toMatch(/position:\s*fixed\s*!important/);
    expect(ruleText).toMatch(/inset:\s*0\s*!important/);

    // ⚠️ AND NO RULE IN THE STYLESHEET MAY GO BACK TO THE testID PREFIX. It
    // read `[data-testid^="habit-note-modal-"]:not([data-testid*="-content-"])`
    // until 2026-09-15, and the modal's own controls — `habit-note-modal-save`,
    // `-later`, `-close` — wear that prefix and carry no `-content-`. All three
    // were pinned `fixed; inset: 0`; Save, the last of them in the DOM, painted
    // its accent fill over the entire viewport, so the note field could not be
    // seen or typed into and the screen was a block of colour reading "Save
    // note". A prefix that an id extends must never select an overlay.
    // Comments are stripped first: the paragraph above this rule in habits.css
    // quotes the old selector to say why it must not come back.
    const cssWithoutComments = habitsCss.replace(/\/\*[\s\S]*?\*\//g, '');

    expect(cssWithoutComments).not.toMatch(/\[data-testid\^="habit-note-modal-"\]/);
    expect(cssWithoutComments).not.toMatch(/\[data-testid\^="habit-pause-panel-"\]/);
  });

  it('wires habits.css into both app.css and the desktop stylesheet, and keeps the stacking release rule that lets the overlay clear the rail', () => {
    expect(appCss).toMatch(/^@import '\.\/shared\/habits\.css';$/m);
    expect(desktopStylesCss).toMatch(/^@import '\.\.\/\.\.\/\.\.\/resources\/css\/shared\/habits\.css';$/m);

    const stacking = habitsCss.match(
      /\.tasks-habits:has\(\[data-habit-overlay="true"\]\) > \*[^{]*\{[^}]*\}/,
    );

    expect(stacking).not.toBeNull();
    expect(stacking?.[0] ?? '').toMatch(/z-index:\s*auto\s*!important/);
  });

  it('marks the backdrop — and only the backdrop — with `data-habit-overlay`, so app.css cannot pin the modal’s own buttons to the viewport', () => {
    const row = habit();

    render(
      <HabitsView
        {...defaultProps({
          habits: [row],
          onPause: vi.fn(),
          pauseHabitId: row.id,
          noteModalHabitId: row.id,
        })}
      />,
    );

    const overlays = Array.from(
      document.querySelectorAll('[data-habit-overlay="true"]'),
    ).map((node) => node.getAttribute('data-testid'));

    expect(overlays).toEqual([
      `habit-pause-panel-${row.id}`,
      `habit-note-modal-${row.id}`,
    ]);

    for (const testID of ['habit-note-modal-save', 'habit-note-modal-later', 'habit-note-modal-close']) {
      expect(screen.getByTestId(testID).getAttribute('data-habit-overlay')).toBeNull();
    }
  });

  // --- Today's note is editable after the check-in that offered it ---

  it('offers the note entry in the row menu and opens the modal through the container', () => {
    const onOpenNote = vi.fn();
    const base = habit();
    const row = habit({
      todayMet: true,
      week: base.week.map((day) => (day.isToday ? { ...day, kept: true } : day)),
    });

    render(<HabitsView {...defaultProps({ habits: [row], onOpenNote })} />);

    fireEvent.click(screen.getByTestId('habit-menu-1-trigger'));
    fireEvent.click(screen.getByTestId('habit-menu-note-1'));

    expect(onOpenNote).toHaveBeenCalledWith(row);
  });

  it('names the note entry for what pressing it does — “Add” with no note today, “Edit” once there is one', () => {
    const base = habit();
    const kept = habit({
      todayMet: true,
      week: base.week.map((day) => (day.isToday ? { ...day, kept: true } : day)),
    });

    const { rerender } = render(
      <HabitsView {...defaultProps({ habits: [kept], onOpenNote: vi.fn() })} />,
    );
    fireEvent.click(screen.getByTestId('habit-menu-1-trigger'));
    expect(screen.getByTestId('habit-menu-note-1').textContent).toContain('Add a note…');

    // No second trigger press: the menu is open, and pressing it again closes it.
    rerender(
      <HabitsView
        {...defaultProps({
          habits: [{ ...kept, todayNote: 'Went further than yesterday.' }],
          onOpenNote: vi.fn(),
        })}
      />,
    );
    expect(screen.getByTestId('habit-menu-note-1').textContent).toContain("Edit today's note");
  });

  it('disables the note entry on a day with no check-in — `setNote` has no row to write to and would answer `saved: false`', () => {
    const onOpenNote = vi.fn();

    render(<HabitsView {...defaultProps({ habits: [habit()], onOpenNote })} />);

    fireEvent.click(screen.getByTestId('habit-menu-1-trigger'));
    expect(screen.getByTitle('Check in or skip today first.')).toBeTruthy();

    fireEvent.click(screen.getByTestId('habit-menu-note-1'));
    expect(onOpenNote).not.toHaveBeenCalled();
  });

  it('shows the note the day already carries when the modal is opened to edit it, and heads it as an edit', () => {
    const base = habit();
    const row = habit({
      todayMet: true,
      todayNote: 'Went further than yesterday.',
      week: base.week.map((day) => (day.isToday ? { ...day, kept: true } : day)),
    });

    render(
      <HabitsView {...defaultProps({ habits: [row], noteModalHabitId: row.id, onOpenNote: vi.fn() })} />,
    );

    const field = screen.getByTestId(`habits-field-note-${row.id}`) as HTMLTextAreaElement;

    expect(field.value).toBe('Went further than yesterday.');
    expect(screen.getByText("Edit today's note")).toBeTruthy();
  });

  it('keeps an emptied note empty — a container patch of `note: null` is an answer, not a missing key', () => {
    const base = habit();
    const row = habit({
      todayMet: true,
      todayNote: 'Written this morning.',
      week: base.week.map((day) => (day.isToday ? { ...day, kept: true } : day)),
    });

    render(
      <HabitsView
        {...defaultProps({
          habits: [row],
          noteModalHabitId: row.id,
          onOpenNote: vi.fn(),
          statusOverrides: {
            [row.id]: {
              kept: true,
              balance: row.reward.balance,
              balanceLabel: row.reward.balanceLabel,
              streak: row.streak,
              note: null,
            },
          },
        })}
      />,
    );

    const field = screen.getByTestId(`habits-field-note-${row.id}`) as HTMLTextAreaElement;

    expect(field.value).toBe('');
  });

  // --- Finding 4: the create/edit sheet must never lose a half-filled form
  // to a stray outside press, and only to Escape when nothing was typed ---

  it('reports the sheet as pristine the instant it opens, before anything is typed', () => {
    const onDraftPristineChange = vi.fn();

    render(
      <HabitsView
        {...defaultProps({
          sheetOpen: true,
          sheetMode: 'create',
          draft: draft(),
          onDraftPristineChange,
        })}
      />,
    );

    expect(onDraftPristineChange).toHaveBeenCalledWith(true);
  });

  it('reports the sheet as no longer pristine once the draft changes — the signal the container is expected to gate Escape-dismissal on', () => {
    const onDraftPristineChange = vi.fn();

    const { rerender } = render(
      <HabitsView
        {...defaultProps({
          sheetOpen: true,
          sheetMode: 'create',
          draft: draft(),
          onDraftPristineChange,
        })}
      />,
    );
    onDraftPristineChange.mockClear();

    // What the container's own re-render looks like one keystroke after
    // `onDraftChange('title', 'R')` — same open sheet, a new `draft` object.
    rerender(
      <HabitsView
        {...defaultProps({
          sheetOpen: true,
          sheetMode: 'create',
          draft: draft({ title: 'Read a page' }),
          onDraftPristineChange,
        })}
      />,
    );

    expect(onDraftPristineChange).toHaveBeenLastCalledWith(false);
  });

  it('reports the sheet as dirty once the reminder-adder holds uncommitted text, even though draft.reminders has not changed — that text lives only in this view and would be lost too', () => {
    const onDraftPristineChange = vi.fn();

    render(
      <HabitsView
        {...defaultProps({
          sheetOpen: true,
          sheetMode: 'create',
          draft: draft(),
          onDraftPristineChange,
        })}
      />,
    );
    onDraftPristineChange.mockClear();

    fireEvent.change(screen.getByTestId('habits-field-reminder'), { target: { value: '08:0' } });

    expect(onDraftPristineChange).toHaveBeenLastCalledWith(false);
  });

  it('clears a leftover, never-added reminder draft when the sheet closes, so the NEXT sheet does not start out already "dirty"', () => {
    const onDraftPristineChange = vi.fn();

    const { rerender } = render(
      <HabitsView
        {...defaultProps({
          sheetOpen: true,
          sheetMode: 'create',
          draft: draft(),
          onDraftPristineChange,
        })}
      />,
    );
    fireEvent.change(screen.getByTestId('habits-field-reminder'), { target: { value: '08:0' } });

    // Closed (Cancel, ×, or a save) without ever pressing "Add".
    rerender(
      <HabitsView
        {...defaultProps({
          sheetOpen: false,
          sheetMode: 'create',
          draft: draft(),
          onDraftPristineChange,
        })}
      />,
    );

    // Reopened later, for a new habit.
    onDraftPristineChange.mockClear();
    rerender(
      <HabitsView
        {...defaultProps({
          sheetOpen: true,
          sheetMode: 'create',
          draft: draft(),
          onDraftPristineChange,
        })}
      />,
    );

    expect(onDraftPristineChange).toHaveBeenLastCalledWith(true);
  });

  it('re-baselines against the freshly opened draft when the sheet is reused to edit a different habit, rather than comparing against the previous one', () => {
    const onDraftPristineChange = vi.fn();

    const { rerender } = render(
      <HabitsView
        {...defaultProps({
          sheetOpen: true,
          sheetMode: 'edit',
          editingId: 1,
          draft: draft({ title: 'Morning stretch' }),
          onDraftPristineChange,
        })}
      />,
    );

    rerender(
      <HabitsView
        {...defaultProps({
          sheetOpen: false,
          sheetMode: 'edit',
          editingId: 1,
          draft: draft({ title: 'Morning stretch' }),
          onDraftPristineChange,
        })}
      />,
    );

    // Reopened for a DIFFERENT habit, pre-filled with ITS OWN title — not a
    // change against the first habit's, so this must read as pristine again.
    onDraftPristineChange.mockClear();
    rerender(
      <HabitsView
        {...defaultProps({
          sheetOpen: true,
          sheetMode: 'edit',
          editingId: 2,
          draft: draft({ title: 'Evening walk' }),
          onDraftPristineChange,
        })}
      />,
    );

    expect(onDraftPristineChange).toHaveBeenLastCalledWith(true);
  });

  it('still closes the sheet unconditionally via Cancel and × even with a dirty draft — only the container’s document-level Escape/outside-click dismissal is meant to be gated, never the explicit controls', () => {
    const onCloseSheet = vi.fn();

    render(
      <HabitsView
        {...defaultProps({
          sheetOpen: true,
          sheetMode: 'create',
          draft: draft({ title: 'Half-typed habit' }),
          onCloseSheet,
        })}
      />,
    );

    fireEvent.click(screen.getByTestId('habits-cancel'));
    expect(onCloseSheet).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('habits-sheet-close'));
    expect(onCloseSheet).toHaveBeenCalledTimes(2);
  });
});
