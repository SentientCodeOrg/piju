/**
 * The key, on a real box.
 *
 * ⚠️ THE OTHER HALF OF `note.test.ts`, AND THE HALF THAT WAS MISSING FOR
 * YEARS. That file proves `typeIntoNote()` does what `listContinuation()`
 * decided; this one proves the description's own keydown reaches it — which
 * is the exact join that was broken, and the reason a suite full of green
 * assertions about list continuation described a feature that had never once
 * run. A test of a decision nobody applies is worth nothing, so this one
 * presses the key.
 *
 * ⚠️ THE BOX IS REACT'S NOW, AND SO IS THE JOIN. `box.ts`'s `wire()` bound a
 * keydown listener to the Blade `<textarea>`; `QuickAddHost.tsx:944` binds one
 * to the overlay's backdrop and reaches `continueQuickAddList()` from there, so
 * this file renders the real host, opens the real box through the same
 * `window.TasksQuickAdd.open()` door `web/shortcuts.ts:359` presses, and
 * dispatches a real `keydown` on the real description. Nothing here calls a
 * handler.
 *
 * ⚠️ AND THE SECOND BLOCK IS ABOUT WHAT THE BOX ITSELF LEARNS. The field
 * holding the new bullet is half the answer: unless the write reaches
 * `changeQuickAddNote()`, the draft that is saved and the brief that is filed
 * are the ones from BEFORE the key — see that block's own docblock.
 */

import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// `QuickAddHost` calls `usePage()` for the Inertia URL it closes on; there is
// no Inertia app under vitest. `QuickAddHost.test.tsx` mocks exactly this much.
vi.mock('@inertiajs/react', () => ({ usePage: () => ({ url: '/spaces', props: { reader: { region: { weekStart: 1, clock: '24h' } } } }) }));

import { QuickAddHost } from '../../chrome/QuickAddHost';
import { DRAFT_KEY, forgetQuickAdd, readQuickAdd } from '../../chrome/quickAddStore';
import type { QuickAddLabels, QuickWords } from '@piju/ui/components/app/quickAdd/quickAddView';
import type { QuickAddChromeBundle } from '../../chrome/types';

/** Every word spelt as its own member name — `quickAddStore.test.ts`'s rule. */
const NAMES = [
  'title', 'titleMany', 'removeLine', 'placeholder', 'placeholderTasks', 'filesHint', 'clear', 'close', 'moreOptions',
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
];

function labels(): QuickAddLabels {
  const held: Record<string, string> = {};

  NAMES.forEach((name) => {
    held[name] = name;
  });

  held.title = 'Add a task';

  return held as unknown as QuickAddLabels;
}

/** Nothing here parses a sentence; the description is the whole subject. */
const WORDS: QuickWords = { today: 'today', tomorrow: 'tomorrow|tmrw' };

function bundle(): QuickAddChromeBundle {
  return { labels: labels(), quickWords: WORDS };
}

/**
 * `opened()` ends in a real `fetch('/quick-add/boards')`. An answer with one
 * personal row is all it needs to finish; nothing below reads a board.
 */
function installFetch(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve({
          success: true,
          personal: { id: 3, name: 'My tasks' },
          boards: [],
          preferred: null,
          defaults: null,
          sections: [],
          labels: [],
          users: [],
        }),
      } as unknown as Response)
    )
  );
}

/** `web/shortcuts.ts:359` — the `q` key reads the global, not the seams module. */
function pressQ(): void {
  (window as unknown as { TasksQuickAdd?: { open?(text?: string): void } }).TasksQuickAdd?.open?.();
}

/**
 * Mount the host, open the box, put `value` in the description and leave the
 * caret at `caret`.
 *
 * ⚠️ THE TEXT GOES IN THROUGH THE FIELD, NOT AROUND IT. `fireEvent.change` is
 * what makes the STORE hold the brief as well as the field — the second block
 * below is about the difference, and a test that assigned `.value` here would
 * have no "before" to lose.
 *
 * ⚠️ AND IT CLEANS UP FIRST, so the two cases that open a second box do not
 * leave two descriptions on the document for `querySelector` to choose between.
 */
async function box(value: string, caret: number): Promise<HTMLTextAreaElement> {
  cleanup();
  forgetQuickAdd();

  render(createElement(QuickAddHost, { quickAdd: bundle() }));

  await act(async () => {
    pressQ();
  });

  await act(async () => {
    fireEvent.click(document.querySelector(`[aria-label="${labels().moreOptions}"]`)!);
  });

  await act(async () => {
    fireEvent.click(Array.from(document.querySelectorAll('[role="button"]')).find((element) => element.textContent === labels().note)!);
  });

  const note = document.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${labels().note}"]`)!;

  await act(async () => {
    fireEvent.change(note, { target: { value: value } });
  });

  note.focus();
  note.setSelectionRange(caret, caret);

  return note;
}

/** Press a key in the description, the way a reader does. */
function press(note: HTMLTextAreaElement, key: string, held: KeyboardEventInit = {}): boolean {
  let went = true;

  act(() => {
    went = note.dispatchEvent(new KeyboardEvent('keydown', {
      key: key,
      bubbles: true,
      cancelable: true,
      ...held,
    }));
  });

  return went;
}

/** The brief as it would be filed and as it was written to storage. */
function held(): { note: string; draft: string | null } {
  return { note: readQuickAdd().note, draft: window.sessionStorage.getItem(DRAFT_KEY) };
}

beforeEach(() => {
  window.sessionStorage.clear();
  installFetch();
  forgetQuickAdd();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Enter in the description', () => {
  it('continues the list, and swallows the key it spent', async () => {
    const note = await box('- milk', 6);

    expect(press(note, 'Enter')).toBe(false);
    expect(note.value).toBe('- milk\n- ');
    expect(note.selectionStart).toBe(9);
  });

  it('counts a numbered list on', async () => {
    const note = await box('1. one', 6);

    press(note, 'Enter');

    expect(note.value).toBe('1. one\n2. ');
  });

  /**
   * ⚠️ AND THE WAY OUT IS THE SAME KEY. An item nobody wrote anything in is
   * the reader saying the list is finished; the marker comes off and they are
   * left on the blank line it was.
   */
  it('ends the list on an empty item', async () => {
    const note = await box('- one\n- ', 8);

    expect(press(note, 'Enter')).toBe(false);
    expect(note.value).toBe('- one\n');
    expect(note.selectionStart).toBe(6);
  });

  /**
   * ⚠️ PROSE IS LEFT ALONE, which is most of what this field holds. Enter
   * there is the newline it always was — the handler must not prevent it and
   * must not write it either, or the browser's own newline is lost or
   * doubled.
   */
  it('does nothing at all on a line that is not a list item', async () => {
    const note = await box('Ask Mario for the figures.', 26);

    expect(press(note, 'Enter')).toBe(true);
    expect(note.value).toBe('Ask Mario for the figures.');
  });

  /** A selection under Enter is a replacement, not a new item. */
  it('leaves a selection alone', async () => {
    const note = await box('- milk', 6);

    note.setSelectionRange(2, 6);

    expect(press(note, 'Enter')).toBe(true);
    expect(note.value).toBe('- milk');
  });

  /**
   * ⌘/Ctrl+Enter files the task from in here, and Shift+Enter is the plain
   * newline every composer has taught. Neither may become a bullet.
   */
  it('is the list only when it is on its own', async () => {
    const shifted = await box('- milk', 6);

    press(shifted, 'Enter', { shiftKey: true });
    expect(shifted.value).toBe('- milk');

    const alted = await box('- milk', 6);

    press(alted, 'Enter', { altKey: true });
    expect(alted.value).toBe('- milk');
  });
});

/**
 * And the box has to learn what was typed on the reader's behalf.
 *
 * ⚠️ THE FIELD IS HALF THE ANSWER. `changeQuickAddNote()` is what writes the
 * draft to `sessionStorage` and what puts the brief in `state.note` — the same
 * `state.note` `payloadFor()` files as the task's description — and the only
 * thing that reaches it is the field's own change. A continued bullet the box
 * never hears about is a bullet that is on screen, absent from the saved draft
 * and absent from the task the reader then files: the Blade box's `input`
 * listener heard every one of these, so losing it is a regression, not a
 * renderer difference.
 *
 * ⚠️ AND THE TWO CASES ARE THE TWO PATHS `typeIntoNote()` HAS.
 * `quickAddStore.ts:2449` asks `document.execCommand('insertText')` first —
 * deprecated and deliberate, because assigning `.value` empties the browser's
 * undo stack — and falls back to writing the field by hand when the engine is
 * absent, refuses, or answers true and does nothing. jsdom is the third of
 * those, so the fallback is what runs here unless a browser is stood in for.
 */
describe('and the box hears it', () => {
  /** What `document.execCommand` was before a test stood in for it. */
  const was = Object.getOwnPropertyDescriptor(document, 'execCommand');

  /**
   * A browser that really types — the edit made the way a user agent makes
   * one, THROUGH the prototype's own setter and never through the property
   * React has replaced on the node, followed by the `input` event the engine
   * fires itself.
   */
  function browserTypes(): void {
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      writable: true,
      value: (command: string, _ui?: boolean, value?: string): boolean => {
        const field = document.activeElement as HTMLTextAreaElement;
        const start = field.selectionStart;
        const end = field.selectionEnd;
        const typed = command === 'delete' ? '' : (value ?? '');
        const next = field.value.slice(0, start) + typed + field.value.slice(end);

        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(field, next);
        field.setSelectionRange(start + typed.length, start + typed.length);
        field.dispatchEvent(new Event('input', { bubbles: true }));

        return true;
      },
    });
  }

  afterEach(() => {
    if (was) {
      Object.defineProperty(document, 'execCommand', was);
    } else {
      delete (document as Partial<Document>).execCommand;
    }
  });

  it('carries the continued bullet into the draft, on a browser that types it', async () => {
    const note = await box('- milk', 6);

    browserTypes();

    expect(held()).toEqual({ note: '- milk', draft: JSON.stringify({ title: '', note: '- milk', lines: null }) });

    press(note, 'Enter');

    expect(note.value).toBe('- milk\n- ');
    expect(held()).toEqual({
      note: '- milk\n- ',
      draft: JSON.stringify({ title: '', note: '- milk\n- ', lines: null }),
    });
  });

  /**
   * ⚠️ AND ON A BROWSER THAT DOES NOT — THE PATH THE FALLBACK EXISTS FOR.
   * `typeIntoNote()` ends with `field.value = wanted` and an `input` event,
   * which is exactly what the Blade box did and exactly what its own listener
   * heard. React does not: `inputValueTracking` replaces `value` on the node
   * with a setter that records what it was last given, so an assignment leaves
   * the tracker agreeing with the field, `onChange` is not dispatched for the
   * event that follows, and `onChangeText` never fires. The bullet is drawn
   * and the box does not know it exists.
   */
  it('carries it into the draft on a browser that types nothing either', async () => {
    const note = await box('- milk', 6);

    // No `execCommand` at all — jsdom's own state, and the one this fallback
    // was written for.
    expect(typeof document.execCommand).not.toBe('function');

    press(note, 'Enter');

    expect(note.value).toBe('- milk\n- ');
    expect(held()).toEqual({
      note: '- milk\n- ',
      draft: JSON.stringify({ title: '', note: '- milk\n- ', lines: null }),
    });
  });
});
