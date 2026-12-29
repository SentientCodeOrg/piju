/**
 * Enter inside the add-task box's description.
 *
 * ⚠️ THIS IS THE TEST THE FEATURE NEVER HAD. `listContinuation()` — what
 * Enter on a list line should do — has been asserted line by line since
 * `tests/js/tasks-quick-add-payload.test.mjs` was written, and NOTHING EVER
 * APPLIED ITS ANSWER: `quick-add.js:4925` called a `typeIntoNote()` no commit
 * had ever defined, so the key was swallowed by `preventDefault()` and the
 * handler then threw. A green suite over a decision nobody carried out is the
 * shape this file exists to stop, so it asserts the field afterwards — twice,
 * once against the function and once against a real box with a real keydown
 * in it (`noteEnter.test.ts`).
 *
 * ⚠️ THE TWO HALVES LIVE IN TWO FILES NOW, AND THE SPLIT IS TIER A's.
 * `listContinuation()` is arithmetic over a string, so it came across whole
 * into `ui/app/quickAdd/quickAddCalc.ts`; `typeIntoNote()` touches a real
 * `HTMLTextAreaElement` and Tier A forbids the DOM outright, so it stayed Tier
 * B and sits in `web/chrome/quickAddStore.ts:2449` — copied from `box.ts:1123`
 * unchanged, which is why every case below survived the port verbatim.
 *
 * ⚠️ AND ONE CASE IS ABOUT A BROWSER THAT LIES. `execCommand` may answer true
 * and do nothing; the field is read back for that reason, and the test that
 * pins it is the only reason the extra read is not dead weight.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { listContinuation } from '@piju/ui/components/app/quickAdd/quickAddCalc';
import { typeIntoNote } from '../../chrome/quickAddStore';

/** What `document.execCommand` was before a test stood in for it. */
const held = Object.getOwnPropertyDescriptor(document, 'execCommand');

/** A description with `value` in it and the caret at `caret`. */
function field(value: string, caret: number): HTMLTextAreaElement {
  const note = document.createElement('textarea');

  note.setAttribute('data-qa-note', '');
  note.value = value;
  document.body.appendChild(note);
  // Focused, because that is the state the only caller runs in — a keydown
  // from this field — and because `execCommand` is asked for nothing at all
  // when the description does not hold the selection.
  note.focus();
  note.setSelectionRange(caret, caret);

  return note;
}

/** Where the caret and the text ended up, as one readable pair. */
function shown(note: HTMLTextAreaElement): { value: string; caret: number } {
  return { value: note.value, caret: note.selectionStart };
}

/**
 * Stand a browser in for jsdom, which implements `execCommand` not at all.
 *
 * @param note The field the fake types into.
 * @param real Whether it does the edit, or only says it did — a browser that
 *        answers true and changes nothing is the case this exists for.
 * @returns The commands it was asked for, in order.
 */
function browser(note: HTMLTextAreaElement, real: boolean): string[] {
  const asked: string[] = [];

  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    writable: true,
    value: (command: string, _ui?: boolean, value?: string): boolean => {
      asked.push(command);

      if (!real) {
        return true;
      }

      const start = note.selectionStart;
      const end = note.selectionEnd;
      const typed = command === 'delete' ? '' : (value ?? '');

      note.value = note.value.slice(0, start) + typed + note.value.slice(end);
      note.setSelectionRange(start + typed.length, start + typed.length);

      return true;
    },
  });

  return asked;
}

/** Count the `input` events a field fires, the way its own listener hears them. */
function heard(note: HTMLTextAreaElement): { count: number; bubbled: boolean } {
  const seen = { count: 0, bubbled: false };

  document.addEventListener('input', (event) => {
    if (event.target === note) {
      seen.count += 1;
      seen.bubbled = true;
    }
  });

  return seen;
}

afterEach(() => {
  document.body.innerHTML = '';

  if (held) {
    Object.defineProperty(document, 'execCommand', held);
  } else {
    delete (document as Partial<Document>).execCommand;
  }
});

describe('typing the continued list into the description', () => {
  it('writes the next item where the caret was', () => {
    const note = field('- milk', 6);

    typeIntoNote(note, 0, '\n- ');

    expect(shown(note)).toEqual({ value: '- milk\n- ', caret: 9 });
  });

  it('takes the marker off an empty item and leaves the caret on the line', () => {
    const note = field('- one\n- ', 8);

    typeIntoNote(note, 2, '');

    expect(shown(note)).toEqual({ value: '- one\n', caret: 6 });
  });

  /**
   * The caret is not always at the end: Enter in the middle of a written
   * brief has to keep what is under it.
   */
  it('keeps what was after the caret', () => {
    const note = field('- milk\nprose', 6);

    typeIntoNote(note, 0, '\n- ');

    expect(shown(note)).toEqual({ value: '- milk\n- \nprose', caret: 9 });
  });

  it('cannot cut past the start of the field', () => {
    const note = field('- ', 2);

    typeIntoNote(note, 999, '');

    expect(shown(note)).toEqual({ value: '', caret: 0 });
  });

  /**
   * ⚠️ THE FIELD REPAINTS NOTHING BY ITSELF. `input` is what saves the draft
   * and redraws the "this has no name" hint — `changeQuickAddNote()`, reached
   * from the description's `onChangeText` — so a write that does not say it
   * happened is a brief the box never learns about. It must BUBBLE for the
   * same reason it always had to: React binds one delegated listener at the
   * portal's container rather than one per field, exactly as the Blade box
   * delegated from `#tasks-quick-add`.
   */
  it('says it changed, once, and loudly enough to be delegated', () => {
    const note = field('- milk', 6);
    const seen = heard(note);

    typeIntoNote(note, 0, '\n- ');

    expect(seen).toEqual({ count: 1, bubbled: true });
  });
});

describe('what it asks the browser for first', () => {
  /**
   * ⚠️ UNDO IS THE WHOLE ARGUMENT. A bullet this box typed on somebody's
   * behalf has to come off with one ⌘Z; assigning `.value` empties the undo
   * stack, and the next ⌘Z would take the paragraph they wrote before it.
   */
  it('lets the browser type it, and does not announce what the browser announced', () => {
    const note = field('- milk', 6);
    const asked = browser(note, true);
    const seen = heard(note);

    typeIntoNote(note, 0, '\n- ');

    expect(asked).toEqual(['insertText']);
    expect(shown(note)).toEqual({ value: '- milk\n- ', caret: 9 });
    // The browser fires `input` itself. A second one here would save the
    // draft twice and, on a real page, measure the box before it had grown.
    expect(seen.count).toBe(0);
  });

  it('asks for a delete rather than an insert of nothing', () => {
    const note = field('- one\n- ', 8);
    const asked = browser(note, true);

    typeIntoNote(note, 2, '');

    expect(asked).toEqual(['delete']);
    expect(shown(note)).toEqual({ value: '- one\n', caret: 6 });
  });

  /**
   * ⚠️ THE RETURN VALUE IS NOT EVIDENCE. `execCommand` answers true in engines
   * that then do nothing at all, which is why the field is read back instead.
   */
  it('writes it by hand when the browser says yes and does nothing', () => {
    const note = field('- milk', 6);
    const asked = browser(note, false);
    const seen = heard(note);

    typeIntoNote(note, 0, '\n- ');

    expect(asked).toEqual(['insertText']);
    expect(shown(note)).toEqual({ value: '- milk\n- ', caret: 9 });
    expect(seen.count).toBe(1);
  });

  /**
   * ⚠️ `execCommand` TYPES INTO WHATEVER HOLDS THE SELECTION, which is not an
   * argument it takes. On a document where the description is not focused it
   * would edit whatever is — so it is not asked at all, and the field is
   * written by hand instead.
   */
  it('asks the browser nothing when the description is not the focused element', () => {
    const note = field('- milk', 6);
    const asked = browser(note, true);
    const elsewhere = document.createElement('input');

    document.body.appendChild(elsewhere);
    elsewhere.focus();

    typeIntoNote(note, 0, '\n- ');

    expect(asked).toEqual([]);
    expect(shown(note)).toEqual({ value: '- milk\n- ', caret: 9 });
  });

  it('survives a browser that refuses by throwing', () => {
    const note = field('- milk', 6);

    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      writable: true,
      value: vi.fn(() => {
        throw new Error('refused');
      }),
    });

    typeIntoNote(note, 0, '\n- ');

    expect(shown(note)).toEqual({ value: '- milk\n- ', caret: 9 });
  });
});

/**
 * The two halves against each other: what `listContinuation()` decides is
 * what the field ends up holding, for every shape it can decide.
 */
describe('the decision and the field agree', () => {
  const cases: Array<[string, string, string, number]> = [
    ['a bullet', '- milk', '- milk\n- ', 9],
    ['a numbered item, counted on', '1. one', '1. one\n2. ', 10],
    ['a checklist, unticked again', '- [x] done', '- [x] done\n- [ ] ', 17],
    ['an indent, travelling', '  * inner', '  * inner\n  * ', 14],
  ];

  cases.forEach(([name, before, after, caret]) => {
    it(name, () => {
      const note = field(before, before.length);
      const next = listContinuation(note.value, note.selectionStart);

      expect(next).not.toBeNull();
      typeIntoNote(note, next!.back, next!.insert);

      expect(shown(note)).toEqual({ value: after, caret: caret });
    });
  });

  it('ends the list on an item nobody wrote anything in', () => {
    const note = field('- one\n- ', 8);
    const next = listContinuation(note.value, note.selectionStart);

    expect(next).toEqual({ back: 2, insert: '' });
    typeIntoNote(note, next!.back, next!.insert);

    expect(shown(note)).toEqual({ value: '- one\n', caret: 6 });
  });
});
