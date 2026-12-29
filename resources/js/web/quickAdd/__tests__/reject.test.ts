/**
 * Pressing a mark, on a real box.
 *
 * `quickAdd/parse.ts` has always supported a `rejected` list — `keyFor()`
 * stamps every mark, `accept()` refuses one whose key is in the list — but for
 * years nothing wired a gesture to it. This drives the real host, the way
 * `noteEnter.test.ts` does for the description's Enter key, because a test of
 * `rejectQuickAddMark()` called directly would prove nothing about whether a
 * press on the real field ever reaches it.
 *
 * ⚠️ THE GESTURE CROSSES THREE FILES NOW, AND THAT IS WHY THIS ONE IS STILL
 * WORTH ITS LINES. `@piju/ui`'s `TextInput` decides a plain press from the end
 * of a drag and reports the caret; `QuickAddBox.tsx` hands it on as
 * `onRejectMark`; `quickAddStore.ts:2141`'s `rejectQuickAddMark()` decides
 * whether that caret is strictly inside a mark it is allowed to un-make; and
 * the mirror `QuickAddBox` draws is where the reader sees the answer. Each of
 * those halves is asserted on its own — `QuickAddBox.test.tsx:345`/`:358` for
 * the press, `quickAddStore.test.ts:934`/`:959`/`:978` for the arithmetic —
 * and NOTHING joins them end to end but this file.
 *
 * ⚠️ WHAT IS READ IS THE MIRROR, NOT THE PARSE. `markKinds()` used to count
 * `<mark data-kind>` elements the vanilla painter wrote; the React mirror is
 * nested `<Text>` runs, so {@see marked} reads back the tokens it paints with a
 * highlight of their own. Same question, same layer: what the reader can see.
 *
 * ⚠️ NO BOARD AND NO VOCABULARY. Every sentence here parses against the
 * personal row alone, so a `/board`, `@person` or `>section` mark cannot be
 * made — which is exactly the kind this gesture leaves alone anyway, because
 * the caret landing inside one of those already reopens ITS menu.
 */

import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// `QuickAddHost` calls `usePage()` for the Inertia URL it closes on; there is
// no Inertia app under vitest. `QuickAddHost.test.tsx` mocks exactly this much.
vi.mock('@inertiajs/react', () => ({ usePage: () => ({ url: '/spaces', props: { reader: { region: { weekStart: 1, clock: '24h' } } } }) }));

import { QuickAddHost } from '../../chrome/QuickAddHost';
import { forgetQuickAdd, readQuickAdd } from '../../chrome/quickAddStore';
import type { QuickAddLabels, QuickWords } from '@piju/ui/components/app/quickAdd/quickAddView';
import type { QuickAddChromeBundle } from '../../chrome/types';

/** Every word spelt as its own member name — `quickAddStore.test.ts`'s rule. */
const NAMES = [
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

const TITLE = 'Add a task';

function labels(): QuickAddLabels {
  const held: Record<string, string> = {};

  NAMES.forEach((name) => {
    held[name] = name;
  });

  held.title = TITLE;

  return held as unknown as QuickAddLabels;
}

/** The words this suite's sentences need, plus a repeat rule's two. */
const WORDS: QuickWords = {
  today: 'today',
  tomorrow: 'tomorrow|tmrw',
  every: 'every|each',
  week: 'week|weeks',
};

function bundle(): QuickAddChromeBundle {
  return { labels: labels(), quickWords: WORDS };
}

/**
 * `opened()` ends in a real `fetch('/quick-add/boards')`, and the vocabulary
 * read follows it. One personal row and three empty lists is all either needs.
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

/** The sentence field, by the accessible name the contract gives it. */
function sentence(): HTMLInputElement {
  return document.querySelector<HTMLInputElement>(`input[aria-label="${TITLE}"]`)!;
}

/**
 * The mirror, which carries no `data-testid` of its own because the host hands
 * `QuickAddBox` no `testID` — it is the one `aria-hidden` box inside the field
 * the sentence is drawn in, which is what `pointerEvents="none"` is on.
 */
function mirror(): HTMLElement {
  return sentence().parentElement!.querySelector<HTMLElement>('[aria-hidden="true"]')!;
}

/**
 * The tokens the mirror is painting with a highlight of their own — the React
 * answer to the vanilla painter's `<mark data-kind>`.
 *
 * ⚠️ THE PENDING SIGIL IS NOT ONE OF THEM. A token under the caret whose menu
 * is open is drawn `backgroundColor: 'transparent'` with an underline, so the
 * filter is on a real background rather than on having a style at all.
 *
 * ⚠️ AND THE SPACES COME BACK. `preserveSpaces()` writes U+00A0 into the mirror
 * so a run of them survives layout; a two-word rule reads back as one.
 */
function marked(): string[] {
  return Array.from(mirror().querySelectorAll<HTMLElement>('span[style]'))
    .filter((run) => run.style.backgroundColor !== '' && run.style.backgroundColor !== 'transparent')
    .map((run) => (run.textContent ?? '').replace(/\u00a0/g, ' '));
}

/**
 * Mount the host, open the box and type `value` into the sentence.
 *
 * ⚠️ IT CLEANS UP FIRST AND FORGETS THE STORE, which is this suite's answer to
 * the old harness's `vi.resetModules()` plus a fresh `import()`: the store is a
 * module singleton, and `forgetQuickAdd()` is the door it offers for exactly
 * this. `sessionStorage` is deliberately NOT cleared here — the last case in
 * this file is about a draft surviving into a second box.
 */
async function box(value: string): Promise<HTMLInputElement> {
  cleanup();
  forgetQuickAdd();

  render(createElement(QuickAddHost, { quickAdd: bundle() }));

  await act(async () => {
    pressQ();
  });

  if (value !== '') {
    await act(async () => {
      fireEvent.change(sentence(), { target: { value: value } });
    });
  }

  return sentence();
}

/** A press at character `at`, the way a reader's mouse makes one. */
function pressAt(at: number): void {
  const field = sentence();

  field.focus();
  field.setSelectionRange(at, at);

  act(() => {
    fireEvent.click(field);
  });
}

/**
 * A drag that selects `[start, end)` and releases — the same `click` fires on
 * mouse-up as a plain press does, but `selectionStart`/`selectionEnd` are NOT
 * equal, which is exactly what tells the two apart.
 */
function dragSelect(start: number, end: number): void {
  const field = sentence();

  field.focus();
  field.setSelectionRange(start, end);

  act(() => {
    fireEvent.click(field);
  });
}

/** Type over what is in the field, the way a reader carries on writing. */
async function retype(value: string): Promise<void> {
  await act(async () => {
    fireEvent.change(sentence(), { target: { value: value } });
  });
}

beforeEach(() => {
  window.sessionStorage.clear();
  installFetch();
  forgetQuickAdd();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a press on a mark rejects it', () => {
  it('un-matches a date under the caret, and its words stay in the title', async () => {
    const input = await box('Books tomorrow');

    expect(marked()).toEqual(['tomorrow']);
    expect(readQuickAdd().parsed?.dueDate).not.toBe(null);

    // "Books tomorrow" — "tomorrow" runs from 6 to 14; land in the middle.
    pressAt(9);

    expect(marked()).toEqual([]);
    expect(readQuickAdd().parsed?.dueDate).toBe(null);
    expect(input.value).toBe('Books tomorrow');
  });

  it('un-matches a priority the same way', async () => {
    const input = await box('Ship it !1');

    expect(marked()).toEqual(['!1']);

    // "!1" starts at 8; land on the digit.
    pressAt(9);

    expect(marked()).toEqual([]);
    expect(readQuickAdd().parsed?.priority).toBe(null);
    expect(input.value).toBe('Ship it !1');
  });

  it('un-matches a repeat rule the same way', async () => {
    const input = await box('Standup every week');

    expect(marked()).toEqual(['every week']);

    // "every week" starts at 8; land inside "every".
    pressAt(10);

    expect(marked()).toEqual([]);
    expect(readQuickAdd().parsed?.repeat).toBe(null);
    expect(input.value).toBe('Standup every week');
  });

  it('leaves a press outside every mark alone', async () => {
    await box('Books tomorrow');

    expect(marked()).toEqual(['tomorrow']);

    // Land inside "Books", nowhere near the date.
    pressAt(2);

    expect(marked()).toEqual(['tomorrow']);
  });

  /**
   * ⚠️ THE REGRESSION THIS TABLE PINS. `mark.end` is EXCLUSIVE — the caret
   * position immediately AFTER the token's last character — and for a
   * trailing match that is `value.length`: the caret a press in the field's
   * own blank area, to the right of every word, lands on. Testing
   * `caret >= mark.end` as `caret > mark.end` silently and permanently
   * dropped the due date from "Books tomorrow" on a press nowhere near the
   * word — two independent reviewers reproduced it, and this table is the
   * fix. `mark.start` is symmetric at the other edge: that caret sits
   * immediately BEFORE the token, which is a press on whatever came before
   * it, not on it. `rejectQuickAddMark`'s own docblock states which reader
   * intent is ambiguous (`mark.start`) and which is not (`mark.end`); both
   * are read as OUTSIDE the token either way.
   */
  it.each([
    { kind: 'date', sentence: 'Books tomorrow', token: 'tomorrow', start: 6, end: 14 },
    { kind: 'time', sentence: 'Standup 10:30', token: '10:30', start: 8, end: 13 },
    { kind: 'priority', sentence: 'Ship it !1', token: '!1', start: 8, end: 10 },
    { kind: 'repeat', sentence: 'Standup every week', token: 'every week', start: 8, end: 18 },
  ])('a press exactly at $kind\'s own start or end does not reject it', async ({ sentence: text, token, start, end }) => {
    await box(text);

    expect(marked()).toEqual([token]);
    pressAt(start);
    expect(marked()).toEqual([token]);

    await box(text);

    expect(marked()).toEqual([token]);
    pressAt(end);
    expect(marked()).toEqual([token]);
  });

  /**
   * ⚠️ THE LITERAL REPRODUCTION: a press in the field's own blank area, to
   * the right of the last word, is `value.length` — which for a sentence
   * ending in a date is that mark's own `end`. Kept as its own test beside
   * the table above because this is the exact gesture a reader makes pressing
   * anywhere past the end of what they typed, not a boundary chosen for the
   * table's sake.
   */
  it('a press past the end of the text does not drop a trailing date', async () => {
    const input = await box('Books tomorrow');

    expect(marked()).toEqual(['tomorrow']);
    pressAt(input.value.length);
    expect(marked()).toEqual(['tomorrow']);
  });

  /**
   * ⚠️ A DRAG IS NOT A PRESS. `click` fires on mouse-up after a drag selects
   * text too, and `selectionStart` there is where the drag BEGAN, not a caret
   * — reading it as one would reject whatever the drag's start happened to
   * land inside, on a gesture the reader made to select and copy text. The
   * guard is `@piju/ui`'s now rather than a hand-written check in `box.ts`
   * (`QuickAddBox.tsx`'s `onPressCaret` docblock names the move), and this is
   * what says it still holds with the whole box standing.
   */
  it('leaves a mark alone when the press is the end of a drag-selection', async () => {
    const input = await box('Books tomorrow');

    expect(marked()).toEqual(['tomorrow']);

    // ⚠️ THE DRAG STARTS STRICTLY INSIDE THE MARK (9, between "tomorrow"'s
    // 6 and 14) ON PURPOSE — starting it AT a boundary (0, 6, 14, …) would
    // pass this test whether or not the selection check exists at all,
    // since the boundary fix above already excludes those positions on
    // their own. Only an interior `selectionStart` actually exercises the
    // selection-collapse guard: a press, not a guard, and it would be
    // wrongly rejected here.
    dragSelect(9, input.value.length);

    expect(marked()).toEqual(['tomorrow']);
  });

  /**
   * ⚠️ THE PRESS MOVES THE CARET FIRST, and this is what the box actually
   * relies on: the same `selectionStart` a plain press leaves behind is what
   * says which token was pressed, and it is not a coordinate a marked run
   * ever sees, because the mirror is `pointerEvents: none` and sits BEHIND
   * the real field. This is the fact `QuickAddBox.tsx`'s `onPressCaret`
   * docblock and `rejectQuickAddMark`'s both state; the assertions above are
   * what prove it holds on a real box.
   */
  it('reads the caret a press leaves behind, not the element pressed', async () => {
    const input = await box('Books tomorrow');

    // ⚠️ READ COMPUTED, NOT INLINE. react-native-web turns `pointerEvents` into
    // a class of its own (`r-pointerEvents-…`) rather than an inline style, so
    // `.style.pointerEvents` is the empty string on an element that really is
    // transparent to the mouse.
    expect(window.getComputedStyle(mirror()).pointerEvents).toBe('none');

    input.setSelectionRange(9, 9);

    act(() => {
      fireEvent.click(input);
    });

    expect(marked()).toEqual([]);
  });

  it('survives typing elsewhere in the same draft', async () => {
    await box('Books tomorrow');

    pressAt(9);
    expect(marked()).toEqual([]);

    // Typing AFTER "tomorrow" does not move its start index, so the same
    // key still matches it and the rejection still holds.
    await retype('Books tomorrow please');

    expect(marked()).toEqual([]);
    expect(sentence().value).toBe('Books tomorrow please');
  });

  /**
   * ⚠️ THE DOCUMENTED LIMITATION, carried forward rather than fixed: a
   * rejection keyed by `start:text` does not survive an edit that shifts the
   * token's own index. `quickAdd/parse.ts`'s `keyFor()` docblock and
   * `dev-docs/proposals/2026-08-23-tasks-quick-add-design.md` both record it.
   */
  it('does not survive an edit that shifts the rejected token', async () => {
    await box('Books tomorrow');

    pressAt(9);
    expect(marked()).toEqual([]);

    // A word typed in FRONT of "tomorrow" moves its start index, so the old
    // key no longer matches and the date comes back.
    await retype('Get the books tomorrow');

    expect(marked()).toEqual(['tomorrow']);
  });

  it('does not leak into the next draft after Clear', async () => {
    await box('Books tomorrow');

    pressAt(9);
    expect(marked()).toEqual([]);

    act(() => {
      fireEvent.click(document.querySelector<HTMLElement>('[aria-label="clear"]')!);
    });

    await retype('Books tomorrow');

    expect(marked()).toEqual(['tomorrow']);
  });

  /**
   * ⚠️ A SIGIL MARK IS LEFT ALONE ON PURPOSE. The caret landing inside an
   * `assignee`, `board`, `section` or `label` mark already reopens that
   * token's own menu — `rejectQuickAddMark`'s docblock states why fighting
   * that gesture would be worse than not having this one on those four kinds.
   * This suite has no vocabulary loaded to resolve one against, so the
   * assertion is the negative it can still make: a press on the one kind
   * available without vocabulary, `new-label`, changes nothing either.
   */
  it('does not reject a label mark under the caret', async () => {
    await box('Books #errands');

    expect(marked()).toEqual(['#errands']);

    // "#errands" starts at 6; land inside it.
    pressAt(8);

    expect(marked()).toEqual(['#errands']);
    expect(readQuickAdd().rejected).toEqual([]);
  });
});

/** The ✕ on a mark's chip, by the name the box gives it. */
function keepButton(words: string): HTMLElement {
  return document.querySelector<HTMLElement>(`[aria-label="keepText: ${words}"]`)!;
}

describe('the ✕ on every parse mark keeps that token as text', () => {
  it('works for a date, which the caret path also reaches', async () => {
    const input = await box('Books tomorrow');

    expect(keepButton('tomorrow')).not.toBe(null);

    act(() => {
      fireEvent.click(keepButton('tomorrow'));
    });

    expect(marked()).toEqual([]);
    expect(readQuickAdd().parsed?.dueDate).toBe(null);
    expect(readQuickAdd().parsed?.title).toBe('Books tomorrow');
    expect(input.value).toBe('Books tomorrow');
    expect(keepButton('tomorrow')).toBe(null);
  });

  it('works for a #label, which a press in the sentence deliberately does not', async () => {
    const input = await box('Books #errands tomorrow');

    expect(marked()).toEqual(['#errands', 'tomorrow']);

    act(() => {
      fireEvent.click(keepButton('#errands'));
    });

    expect(marked()).toEqual(['tomorrow']);
    expect(readQuickAdd().parsed?.newLabels).toEqual([]);
    expect(readQuickAdd().parsed?.title).toBe('Books #errands');
    expect(input.value).toBe('Books #errands tomorrow');
  });

  it('keeps a token at the very end of the sentence, where the caret sits', async () => {
    await box('Books #errands');

    act(() => {
      fireEvent.click(keepButton('#errands'));
    });

    expect(readQuickAdd().rejected).toHaveLength(1);
    expect(readQuickAdd().parsed?.marks).toEqual([]);
    expect(readQuickAdd().parsed?.title).toBe('Books #errands');
  });
});

describe('a restored draft does not remember what was rejected', () => {
  /**
   * ⚠️ THE DECISION, WRITTEN DOWN. `keepDraft()` persists `{title, note}` and
   * NOTHING else — its own docblock says so ("THE TEXT AND NOTHING ELSE") for
   * `picked`/`pickedSection`/the resolved assignee, all reset rather than
   * restored in `opened()` because they were resolved against a vocabulary
   * that may have changed by the time the draft comes back. `state.rejected`
   * is reset there for the same reason, one step further: `keyFor()` keys a
   * rejection by `start:text` (carried forward from `quickAdd/parse.ts`,
   * not invented here), so even handing back the EXACT SAME STRING proves
   * nothing about where in it the reader pressed — there is no vocabulary to
   * re-check here, only a position the restore path has no way to re-derive.
   *
   * ⚠️ WHAT THE READER EXPERIENCES: reject a date, close the box (or reload
   * the page) before submitting, reopen it — the SENTENCE comes back exactly
   * as typed, but the date is matched and highlighted again, exactly as if the
   * press had never happened. Their words survive; their correction does not.
   * This is deliberate rather than an oversight — the same trade `keepDraft()`'s
   * docblock already makes for `picked` — and this test is what pins it as a
   * decision rather than an untested side effect.
   */
  it('re-matches a rejected date once the draft it belonged to is restored', async () => {
    await box('Books tomorrow');

    expect(marked()).toEqual(['tomorrow']);
    pressAt(9);
    expect(marked()).toEqual([]);

    // A second, empty box — a fresh store the way a reload leaves one —
    // sharing the SAME sessionStorage the rejection's draft was written to.
    await box('');

    expect(sentence().value).toBe('Books tomorrow');
    expect(marked()).toEqual(['tomorrow']);
  });
});
