/**
 * `quickAddState` wired to a fake {@link QuickAddPort} — proof the state
 * machine talks to the port rather than to a browser, not a second spec of
 * `quickAddCalc.ts`'s own grammar (`quickAddStore.test.ts` already drives
 * that, end to end, through the real port). One sentence that parses into a
 * full task, one `create`, one `undo`.
 *
 * Run alone:
 *   npx vitest run packages/ui/__tests__/app/quickAdd/quickAddState.test.ts --testTimeout=30000
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { QuickAddLabels, QuickWords } from '@piju/ui/components/app/quickAdd/quickAddView';

import {
  configureQuickAddPort,
  changeQuickAddValue,
  forgetQuickAdd,
  openQuickAdd,
  readQuickAdd,
  resetQuickAddCaches,
  closeQuickAdd,
  keepQuickAddText,
  pickQuickAddSuggestion,
  setQuickAddChrome,
  submitQuickAdd,
  undoQuickAdd,
  type QuickAddPort,
} from '../../../components/app/quickAdd/quickAddState';

/** The box's words, each spelt as its own member — `quickAddStore.test.ts`'s own fixture shape. */
function labelsFixture(): QuickAddLabels {
  const names = [
    'title', 'titleMany', 'removeLine', 'placeholder', 'placeholderTasks', 'filesHint', 'clear', 'close',
    'notePlaceholder', 'note', 'addTask', 'addTasks', 'submitKeys',
    'pickDate', 'pickPriority', 'pickLabel', 'pickSection', 'pickBoard',
    'pickFilter', 'boardNoMatch', 'clearPriority', 'noLabels', 'noSections',
    'quickToday', 'quickTonight', 'quickTomorrow', 'quickInAWeek',
    'previousMonth', 'thisMonth', 'nextMonth',
    'dueTime', 'duration', 'repeat', 'clearDate', 'clearTime',
    'dropLead', 'dropLimit',
    'filesNone', 'saveFailed', 'undo', 'undone', 'undoFailed', 'openTask',
    'vocabularyFailed', 'repeatUnavailable', 'boardsFailed', 'useNoteLine',
    'noName', 'nameInNote', 'noWritableSpace', 'pasteSplit', 'uploading',
    'uploadingCount', 'saved', 'uploadPartial', 'remove', 'createLabel',
    'labels', 'sectionDone', 'split', 'splitStopped', 'splitDone',
    'assigneeDropped', 'sectionDropped', 'labelDropped',
    'repeatDaily', 'repeatWeekly', 'repeatMonthly', 'repeatYearly',
    'repeatWeekdays', 'repeatNone',
    'priorityUrgent', 'priorityHigh', 'priorityMedium', 'priorityLow',
    'durationUnitHour', 'durationUnitMinute',
    'suggestionsHeading', 'keepText', 'reminderChip',
  ];
  const held: Record<string, string> = {};

  names.forEach((name) => {
    held[name] = name;
  });

  return held as unknown as QuickAddLabels;
}

function wordsFixture(): QuickWords {
  return { today: 'today', tomorrow: 'tomorrow|tmrw' };
}

async function settle(times = 30): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await Promise.resolve();
  }
}

/** A port whose every method is a spy, so a case can read what was called. */
function fakePort(): QuickAddPort {
  return {
    loadBoards: vi.fn(() => Promise.resolve({
      personal: { id: null, name: 'My tasks' },
      boards: [{ id: 7, name: 'Marketing', workspace: 'Alpha Org', tenant_id: 1 }],
      preferred: 7,
      defaults: null,
    })),
    loadVocabulary: vi.fn(() => Promise.resolve({
      sections: [],
      labels: [{ id: 9, name: 'Urgent' }],
      users: [{ id: 3, name: 'Mario Rossi', username: 'mario' }],
    })),
    create: vi.fn(() => Promise.resolve({ ok: true, answer: { success: true, task_id: 42 } })),
    undo: vi.fn(() => Promise.resolve({ ok: true, answer: { success: true } })),
    attach: vi.fn(() => Promise.resolve({ success: true })),
    notifyTaskCreated: vi.fn(),
    notifyTaskUpdated: vi.fn(),
    openTask: vi.fn(),
    draft: {
      read: vi.fn(() => null),
      write: vi.fn(),
      clear: vi.fn(),
    },
    locale: vi.fn(() => 'en'),
    newToken: vi.fn(() => 'token-1'),
    pageBoardId: vi.fn(() => null),
  };
}

describe('quickAddState wired to a fake port', () => {
  let port: QuickAddPort;

  beforeEach(() => {
    forgetQuickAdd();
    port = fakePort();
    configureQuickAddPort(port);
    setQuickAddChrome({ labels: labelsFixture(), quickWords: wordsFixture() });
  });

  it('parses a full sentence and calls create() on the port with it', async () => {
    openQuickAdd();
    await settle();

    const text = 'Buy milk tomorrow /Marketing @mario #Urgent ';
    changeQuickAddValue(text, text.length);
    await settle();

    expect(readQuickAdd().destination?.name).toBe('Marketing');
    expect(readQuickAdd().parsed?.title).toBe('Buy milk');
    expect(readQuickAdd().parsed?.assignee?.name).toBe('Mario Rossi');
    expect(readQuickAdd().parsed?.labels.map((label) => label.name)).toEqual(['Urgent']);

    submitQuickAdd();
    await settle();

    expect(port.create).toHaveBeenCalledTimes(1);

    const [board, payload] = (port.create as ReturnType<typeof vi.fn>).mock.calls[0];

    expect(board.id).toBe(7);
    expect(payload).toMatchObject({
      title: 'Buy milk',
      assigned_to: 3,
      label_ids: [9],
    });
    expect(payload.due_date).toBeTruthy();
  });

  it('resetQuickAddCaches asks for the boards again and keeps the draft', async () => {
    openQuickAdd();
    await settle();
    changeQuickAddValue('Half a thought', 14);
    closeQuickAdd();

    resetQuickAddCaches();
    expect(readQuickAdd().boards).toEqual([]);
    expect(readQuickAdd().value).toBe('Half a thought');

    openQuickAdd();
    await settle();

    expect(port.loadBoards).toHaveBeenCalledTimes(2);
    expect(readQuickAdd().boards.map((board) => board.name)).toEqual(['My tasks', 'Marketing']);
    expect(readQuickAdd().value).toBe('Half a thought');
  });

  it('drops a destination the fresh board list no longer has', async () => {
    openQuickAdd();
    await settle();
    const text = 'Plan /Marketing ';
    changeQuickAddValue(text, text.length);
    await settle();
    expect(readQuickAdd().destination?.name).toBe('Marketing');

    (port.loadBoards as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      personal: { id: 5, name: 'My tasks' },
      boards: [],
      preferred: null,
      defaults: null,
    });
    resetQuickAddCaches();
    await settle();

    expect(readQuickAdd().destination?.name).toBe('My tasks');
  });

  it('ignores a board answer that lands after a reset', async () => {
    let answerOld: (value: Awaited<ReturnType<QuickAddPort['loadBoards']>>) => void = () => {};
    (port.loadBoards as ReturnType<typeof vi.fn>).mockImplementationOnce(
      () => new Promise((resolve) => { answerOld = resolve; })
    );
    openQuickAdd();
    await settle();

    resetQuickAddCaches();
    await settle();
    answerOld({ personal: { id: null, name: 'Stale' }, boards: [], preferred: null, defaults: null });
    await settle();

    expect(readQuickAdd().boards.map((board) => board.name)).toEqual(['My tasks', 'Marketing']);
  });

  it('counts "next week" from the first day the port reports', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 9, 14, 10, 0)); // a Wednesday

    try {
      setQuickAddChrome({ labels: labelsFixture(), quickWords: { ...wordsFixture(), next: 'next', week: 'week' } });
      const due = async (first: number): Promise<string | null> => {
        (port.weekStart as ReturnType<typeof vi.fn>).mockReturnValue(first);
        openQuickAdd();
        await settle();
        changeQuickAddValue('Review next week', 16);
        await settle();

        return readQuickAdd().parsed?.dueDate ?? null;
      };
      port.weekStart = vi.fn();

      expect(await due(1)).toBe('2026-10-19');
      expect(await due(7)).toBe('2026-10-18');
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a sigil token as text by its key, and the box stops resolving it', async () => {
    openQuickAdd();
    await settle();
    const text = 'Buy milk /Marketing #Urgent ';
    changeQuickAddValue(text, text.length);
    await settle();

    const mark = readQuickAdd().parsed!.marks.filter((one) => one.kind === 'label')[0];
    expect(readQuickAdd().parsed?.labels.map((label) => label.name)).toEqual(['Urgent']);

    keepQuickAddText(mark.key);
    await settle();

    expect(readQuickAdd().parsed?.labels).toEqual([]);
    expect(readQuickAdd().parsed?.title).toContain('#Urgent');
    expect(readQuickAdd().value).toBe(text);
    expect(readQuickAdd().destination?.name).toBe('Marketing');
  });

  describe('suggestions', () => {
    const DENTIST = { title: 'Call the dentist', spaceId: 7, priority: 'high', labelNames: ['Urgent'] };
    const settleTimers = async (ms: number): Promise<void> => {
      await vi.advanceTimersByTimeAsync(ms);
      await settle();
    };

    beforeEach(() => {
      vi.useFakeTimers();
      port.suggest = vi.fn(() => Promise.resolve([DENTIST]));
    });

    it('asks once, 150 ms after the last keystroke and from two characters of the title', async () => {
      openQuickAdd();
      await settleTimers(0);

      changeQuickAddValue('d', 1);
      await settleTimers(500);
      expect(port.suggest).not.toHaveBeenCalled();

      changeQuickAddValue('de', 2);
      await settleTimers(100);
      changeQuickAddValue('den', 3);
      await settleTimers(149);
      expect(port.suggest).not.toHaveBeenCalled();

      await settleTimers(1);
      expect(port.suggest).toHaveBeenCalledTimes(1);
      expect(port.suggest).toHaveBeenCalledWith('den');
      expect(readQuickAdd().suggestions).toEqual([DENTIST]);

      // The tokens are not the title: "tomorrow" is grammar, not a search term.
      changeQuickAddValue('den tomorrow', 12);
      await settleTimers(500);
      expect(port.suggest).toHaveBeenCalledTimes(1);

      closeQuickAdd();
      expect(readQuickAdd().suggestions).toEqual([]);
    });

    it('asks nothing when the chrome says the reader switched suggestions off', async () => {
      setQuickAddChrome({ labels: labelsFixture(), quickWords: wordsFixture(), suggestions: false });
      openQuickAdd();
      await settleTimers(0);

      changeQuickAddValue('dentist', 7);
      await settleTimers(500);
      expect(port.suggest).not.toHaveBeenCalled();
    });

    it('back to a title already answered, a longer ask still waiting never lands', async () => {
      const ABC = { ...DENTIST, title: 'abc thing' };
      (port.suggest as ReturnType<typeof vi.fn>).mockImplementation((term: string) => Promise.resolve(term === 'abc' ? [ABC] : [DENTIST]));
      openQuickAdd();
      await settleTimers(0);

      changeQuickAddValue('ab', 2);
      await settleTimers(200);
      expect(readQuickAdd().suggestions).toEqual([DENTIST]);

      changeQuickAddValue('abc', 3);
      await settleTimers(50);
      changeQuickAddValue('ab', 2);
      await settleTimers(500);

      expect(port.suggest).toHaveBeenCalledTimes(1);
      expect(readQuickAdd().suggestions).toEqual([DENTIST]);
    });

    it('never offers a task its own title, and drops the list when the title gets short again', async () => {
      openQuickAdd();
      await settleTimers(0);

      changeQuickAddValue('call the dentist', 16);
      await settleTimers(200);
      expect(readQuickAdd().suggestions).toEqual([]);

      changeQuickAddValue('call', 4);
      await settleTimers(200);
      expect(readQuickAdd().suggestions).toEqual([DENTIST]);

      changeQuickAddValue('c', 1);
      expect(readQuickAdd().suggestions).toEqual([]);
    });

    it('rewrites the line as title #label !p, moves to the space it came from and keeps the typed day', async () => {
      openQuickAdd();
      await settleTimers(0);
      changeQuickAddValue('den tomorrow', 12);
      await settleTimers(200);

      pickQuickAddSuggestion(0);
      await settleTimers(50);

      expect(readQuickAdd().value).toBe('Call the dentist #Urgent !2 /Marketing tomorrow ');
      expect(readQuickAdd().destination?.name).toBe('Marketing');
      expect(readQuickAdd().parsed?.title).toBe('Call the dentist');
      expect(readQuickAdd().parsed?.labels.map((label) => label.name)).toEqual(['Urgent']);
      expect(readQuickAdd().parsed?.priority).toBe('high');
      expect(readQuickAdd().parsed?.newLabels).toEqual([]);
      expect(readQuickAdd().suggestions).toEqual([]);

      submitQuickAdd();
      await settleTimers(50);

      const [board, payload] = (port.create as ReturnType<typeof vi.fn>).mock.calls[0];
      expect(board.spaceId).toBe(7);
      expect(payload).toMatchObject({ title: 'Call the dentist', label_ids: [9], priority: 'high' });
      expect(payload.new_labels).toBeUndefined();
    });

    it('drops the labels when the space it came from is not one the reader can write to', async () => {
      (port.suggest as ReturnType<typeof vi.fn>).mockResolvedValue([{ ...DENTIST, spaceId: 99 }]);
      openQuickAdd();
      await settleTimers(0);
      changeQuickAddValue('den', 3);
      await settleTimers(200);

      pickQuickAddSuggestion(0);
      await settleTimers(50);

      expect(readQuickAdd().value).toBe('Call the dentist !2 ');
      expect(readQuickAdd().parsed?.newLabels).toEqual([]);
      expect(readQuickAdd().destination?.name).toBe('My tasks');
    });

    afterEach(() => {
      vi.useRealTimers();
    });
  });

  it('invokes undo() on the port', async () => {
    openQuickAdd();
    await settle();

    undoQuickAdd(42);
    await settle();

    expect(port.undo).toHaveBeenCalledTimes(1);
    expect(port.undo).toHaveBeenCalledWith(42);
  });
});
