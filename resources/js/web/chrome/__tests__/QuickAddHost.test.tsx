/**
 * `QuickAddHost` — the container's own half of round 4b-ii's review: the effect
 * that hands the words over, the drop veil's counter, the pasted address, and
 * the sigil menu's place on the Escape stack.
 * `SearchOverlayHost.test.tsx` is the template for the mechanics;
 * `quickAddStore.test.ts` covers the arithmetic behind every one of these.
 *
 * ⚠️ AND IT IS HALF THE PROOF, DELIBERATELY. jsdom has no selection model, no
 * focus semantics worth trusting and no composition events, so the four
 * findings that are about the KEYBOARD — Enter over an open menu, Tab into the
 * brief, Shift+Tab back, ⌘/Ctrl+Enter, and an input method mid-word — are
 * driven against a real Chrome by `scratchpad/fixstore/drive.mjs` instead. A
 * green case here would have said nothing about any of them. What jsdom CAN
 * answer is dispatched as real DOM events on the real portal, never by calling
 * a handler.
 *
 * ⚠️ MOUNTING THIS FILE IS NOT MOUNTING THE BOX. `Shell.tsx` still does not
 * render the host and `Chrome::dialogs()` still does not send the bundle —
 * `quickAddStore.test.ts`'s own `nothing mounts it yet` block is what holds
 * that line, and it reads the four production modules rather than this
 * directory.
 *
 * ⚠️ `usePage` IS MOCKED, NOT INERTIA, and `../seams` is NOT: the paste goes
 * through `linkTitle()` and the seam reading `window.TasksLinkTitle` is exactly
 * the wiring under test. A stubbed module would have proved the mock.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { pageUrl } = vi.hoisted(() => ({ pageUrl: { value: '/spaces' } }));
// `usePage().props.reader.region` — plan §5. `24h`/Monday, which reproduces
// every existing expectation in this file unchanged.
vi.mock('@inertiajs/react', () => ({
  usePage: () => ({ url: pageUrl.value, props: { reader: { region: { weekStart: 1, clock: '24h' } } } }),
}));

/**
 * The props the host hands the box, recorded at the boundary — and the REAL
 * box rendered with them, unchanged.
 *
 * ⚠️ A SPY ON A SEAM, NOT A STAND-IN FOR ONE. `importOriginal()` is what gets
 * rendered, so every case in this file still drives the real `QuickAddBox`,
 * the real panels and the real store; this only reads what crosses. It exists
 * for the ONE prop with no rendered consequence yet — `repeatText`, which
 * `panels/DatePanel.tsx` does not consume at the time of writing (its
 * `repeatValueText()` still takes `rule` + `labels` alone). The host's half of
 * that contract is testable now and the panel's half is the panels agent's, so
 * the seam is where this asks its question rather than inventing a rendered
 * fact that is not there yet. When the panel is wired, the readout itself
 * becomes the better assertion and this one can go.
 */
const { boxProps } = vi.hoisted(() => ({ boxProps: [] as Array<Record<string, unknown>> }));

vi.mock('@piju/ui/components/app/quickAdd/QuickAddBox', async (importOriginal) => {
  const real = await importOriginal<typeof import('@piju/ui/components/app/quickAdd/QuickAddBox')>();

  return {
    ...real,
    QuickAddBox: (props: Record<string, unknown>) => {
      boxProps.push(props);

      return React.createElement(real.QuickAddBox, props as never);
    },
  };
});

import { QuickAddHost } from '../QuickAddHost';
import { forgetQuickAdd, readQuickAdd, submitQuickAdd } from '../quickAddStore';
import type { QuickAddChromeBundle } from '../types';
import type { QuickAddLabels, QuickWords } from '@piju/ui/components/app/quickAdd/quickAddView';

// ─────────────────────────────────────────────────────────────────────────
// The harness.
// ─────────────────────────────────────────────────────────────────────────

/** Every word spelt as its own member name — `quickAddStore.test.ts`'s rule. */
const NAMES = [
  'title', 'titleMany', 'removeLine', 'placeholder', 'placeholderTasks', 'filesHint', 'clear', 'close',
  'notePlaceholder', 'note', 'addTask', 'addTasks', 'submitKeys',
  'pickDate', 'pickPriority', 'pickLabel', 'pickSection', 'pickBoard', 'pickAssignee',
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

function labels(): QuickAddLabels {
  const held: Record<string, string> = {};

  NAMES.forEach((name) => {
    held[name] = name;
  });

  held.title = 'Add a task';
  held.saved = 'Added to :board.';

  return held as unknown as QuickAddLabels;
}

/**
 * `app.quick_add_words`, cut to what these cases match on — but in
 * `lang/en/app.php:6129-6149`'s OWN spellings, pipes and all. With the
 * singulars alone "every 2 weeks" parses to no rule at all, which is the
 * harness deciding that the one sentence the repeat readout exists for cannot
 * be written. `quickAddStore.test.ts`'s own `words()` carries the same list.
 */
const WORDS: QuickWords = {
  today: 'today',
  tomorrow: 'tomorrow|tmrw',
  every: 'every|each',
  day: 'day|days',
  week: 'week|weeks',
  month: 'month|months',
  year: 'year|years',
  weekday: 'weekday|weekdays',
};

/** A fresh object every time, which is the whole subject of the first block. */
function bundle(): QuickAddChromeBundle {
  return { labels: labels(), quickWords: WORDS };
}

interface Windowish {
  TasksQuickAdd?: { open?(text?: string): void };
  TasksLinkTitle?: unknown;
}

function host(): Windowish {
  return window as unknown as Windowish;
}

/** `web/shortcuts.ts:359` — the `q` key reads the global, not the seams module. */
function pressQ(): void {
  host().TasksQuickAdd?.open?.();
}

let asked: string[] = [];

function installFetch(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const at = String(url);

      asked.push(at);

      const body = at.indexOf('/quick-add/boards') !== -1
        ? {
          success: true,
          personal: { id: 3, name: 'My tasks' },
          boards: [{ id: 7, name: 'Marketing', workspace: '', tenant_id: 2 }],
          preferred: null,
          defaults: null,
        }
        : {
          success: true,
          sections: [],
          labels: [],
          // Two people, so `@` has something to offer — the sigil menu is what
          // the Escape case below is about.
          users: [
            { id: 1, name: 'Mario Rossi', username: 'mario' },
            { id: 2, name: 'Anna Bianchi', username: 'anna' },
          ],
          task_id: 42,
        };

      return Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as unknown as Response);
    })
  );
}

function backdrop(): HTMLElement {
  return document.querySelector('[data-testid="piju-quick-add-backdrop"]') as HTMLElement;
}

function sentence(): HTMLInputElement {
  return document.querySelector('input[aria-label="Add a task"]') as HTMLInputElement;
}

/** A `DataTransfer` jsdom will hand back — it implements none of its own. */
function carrying(files: File[]): unknown {
  return { types: ['Files'], files, dropEffect: 'none' };
}

async function mountOpen(): Promise<{ rerender: (ui: React.ReactElement) => void; unmount: () => void }> {
  const view = render(<QuickAddHost quickAdd={bundle()} />);

  await act(async () => {
    pressQ();
  });

  return view;
}

beforeEach(() => {
  document.body.innerHTML = '';
  document.body.style.overflow = '';
  pageUrl.value = '/spaces';
  asked = [];
  boxProps.length = 0;
  installFetch();
  forgetQuickAdd();
  delete host().TasksLinkTitle;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ─────────────────────────────────────────────────────────────────────────
// 0. `[data-quick-add-open]` — the delegate that came off `box.ts`'s foot.
// ─────────────────────────────────────────────────────────────────────────

/**
 * ⚠️ THE ONE THING THE FLIP WOULD HAVE DROPPED IN COMPLETE SILENCE.
 * `web/screens/App/Home.tsx` draws `<button data-quick-add-open>` as plain DOM
 * — no `onPress`, no seam call — and the only listener that ever answered it
 * was a `document` click delegate at the foot of `web/quickAdd/box.ts`, which
 * round 4b-ii deleted. Without the port below the button keeps its glyph, its
 * label and its tooltip and opens nothing, and no other suite in this
 * repository asks the question: `Mast.test.tsx` asserts the three React
 * mastheads do NOT carry the attribute (they go through the seam, because
 * react-native-web's `PressResponder` stops propagation first), and Home's own
 * suite renders the button without a host on the document.
 *
 * `app/plan/PlanWithAiHost.tsx` keeps `[data-plan-ai-open]` alive the same way
 * for the window beside it — the two buttons in that masthead are written
 * alike, and this is what keeps them that way.
 */
describe('a plain-DOM opener', () => {
  function opener(seed?: string): HTMLButtonElement {
    const press = document.createElement('button');

    press.type = 'button';
    press.setAttribute('data-quick-add-open', '');

    if (seed !== undefined) {
      press.setAttribute('data-quick-add-seed', seed);
    }

    document.body.appendChild(press);

    return press;
  }

  it('opens the box when something carrying the attribute is pressed', async () => {
    render(<QuickAddHost quickAdd={bundle()} />);

    const press = opener();

    expect(readQuickAdd().open).toBe(false);

    await act(async () => {
      fireEvent.click(press);
    });

    expect(readQuickAdd().open).toBe(true);
  });

  it('answers a press on a child of the opener, which is what a glyph is', async () => {
    render(<QuickAddHost quickAdd={bundle()} />);

    const press = opener();
    const glyph = document.createElement('i');

    press.appendChild(glyph);

    await act(async () => {
      fireEvent.click(glyph);
    });

    expect(readQuickAdd().open).toBe(true);
  });

  /**
   * ⚠️ `data-quick-add-seed` IS READ, AND ABSENT MEANS `''` RATHER THAN
   * `undefined`. `box.ts` spelt it `getAttribute(…) || ''` and passed the
   * result positionally, so a button with no seed opened an EMPTY box rather
   * than one restoring whatever the seed argument defaults to. Ported
   * verbatim; the difference is visible only when a draft is in storage.
   */
  it('carries the seed the opener names into the sentence', async () => {
    render(<QuickAddHost quickAdd={bundle()} />);

    await act(async () => {
      fireEvent.click(opener('Draft the brief'));
    });

    expect(readQuickAdd().value).toBe('Draft the brief');
  });

  it('leaves a press that is not on an opener alone', async () => {
    render(<QuickAddHost quickAdd={bundle()} />);

    const elsewhere = document.createElement('button');

    document.body.appendChild(elsewhere);

    await act(async () => {
      fireEvent.click(elsewhere);
    });

    expect(readQuickAdd().open).toBe(false);
  });

  /**
   * ⚠️ AND IT IS BOUND ONLY WHILE THE BOX IS OFFERED, which is the Blade's own
   * behaviour rather than a gate invented here: `box.ts` bound this inside
   * `wire()`, past the `#tasks-quick-add` guard, so a page without the partial
   * — every section page — carried no delegate either. `Shell.tsx` hands this
   * host `null` on exactly those pages.
   */
  it('does nothing at all when the host has no words', async () => {
    render(<QuickAddHost quickAdd={null} />);

    await act(async () => {
      fireEvent.click(opener());
    });

    expect(readQuickAdd().open).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 1. The words, and the re-render that used to close the box.
// ─────────────────────────────────────────────────────────────────────────

describe('the chrome effect', () => {
  /**
   * ⚠️ THE EFFECT WAS KEYED ON THE PROP OBJECT, AND ITS CLEANUP CLOSES THE BOX.
   * `setQuickAddChrome(null)` calls `closeQuickAdd()` — a host that stops
   * drawing must not leave a dialog nobody can close — so every re-render that
   * handed over a FRESH `chrome` with the same words in it put a half-written
   * task away. Every live reask under `web/app` uses `only`, which is what kept
   * this latent; eleven `router.visit(window.location.href)` calls do not, and
   * `SearchOverlayHost.tsx:169` keys on a boolean for exactly this reason.
   */
  it('keeps an open box through a page object that arrived whole', async () => {
    const view = await mountOpen();

    expect(readQuickAdd().open).toBe(true);
    expect(backdrop()).not.toBe(null);

    // A new object, the same words — an Inertia response with no `only`.
    await act(async () => {
      view.rerender(<QuickAddHost quickAdd={bundle()} />);
    });

    expect(readQuickAdd().open).toBe(true);
    expect(backdrop()).not.toBe(null);
  });

  /** And withdrawing the offer still closes it, which is the rule that pays for it. */
  it('closes the box when the words themselves go away', async () => {
    const view = await mountOpen();

    await act(async () => {
      view.rerender(<QuickAddHost quickAdd={null} />);
    });

    expect(readQuickAdd().open).toBe(false);

    // And the seam answers truthfully to a caller that suppressed a real press.
    await act(async () => {
      pressQ();
    });

    expect(readQuickAdd().open).toBe(false);
  });

  it('closes the box when the host unmounts', async () => {
    const view = await mountOpen();

    await act(async () => {
      view.unmount();
    });

    expect(readQuickAdd().open).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 2. The drop veil, driven as real drag events on the real backdrop.
// ─────────────────────────────────────────────────────────────────────────

describe('a file dragged over the box', () => {
  /**
   * ⚠️ THE VEIL STUCK, AND THE GUARD THAT CAUSED IT LOOKED LIKE THE FIX.
   * `onDragLeave` ignored any event not aimed at the backdrop ITSELF — which
   * keeps the veil from strobing as the pointer crosses the dialog, and leaves
   * it up for ever when the drag leaves the WINDOW from over that dialog: the
   * last `dragleave` is aimed at the dialog, and is dropped. `box.ts:5487`
   * counts instead.
   */
  it('lowers the veil when the drag leaves the window from over the dialog', async () => {
    await mountOpen();

    const veil = backdrop();
    const dialog = document.querySelector('[data-testid="piju-quick-add-dialog"]') as HTMLElement;

    fireEvent.dragEnter(veil, { dataTransfer: carrying([]) });

    expect(readQuickAdd().dragging).toBe(true);

    // Over the dialog: one more enter, and the leave that matches the backdrop.
    fireEvent.dragEnter(dialog, { dataTransfer: carrying([]) });
    fireEvent.dragLeave(veil, { dataTransfer: carrying([]) });

    expect(readQuickAdd().dragging).toBe(true);

    // And out of the window, from over the dialog — the event the guard ate.
    fireEvent.dragLeave(dialog, { dataTransfer: carrying([]) });

    expect(readQuickAdd().dragging).toBe(false);
  });

  /** A drop takes the files and the veil, in that order. */
  it('takes the files and lowers the veil on a drop', async () => {
    await mountOpen();

    const veil = backdrop();
    const file = new File(['x'], 'brief.pdf', { type: 'application/pdf' });

    fireEvent.dragEnter(veil, { dataTransfer: carrying([file]) });
    fireEvent.drop(veil, { dataTransfer: carrying([file]) });

    expect(readQuickAdd().dragging).toBe(false);
    expect(readQuickAdd().files.map((held) => held.file.name)).toEqual(['brief.pdf']);
  });

  /**
   * ⚠️ AND A DROP THAT CARRIED NOTHING STILL LOWERS IT. `addQuickAddFiles()`
   * returns at its own guard with an empty list, so leaving the veil to it left
   * the box dimmed with nothing being dragged anywhere.
   */
  it('lowers the veil on a drop this box then ignores', async () => {
    await mountOpen();

    const veil = backdrop();

    fireEvent.dragEnter(veil, { dataTransfer: carrying([]) });
    fireEvent.drop(veil, { dataTransfer: carrying([]) });

    expect(readQuickAdd().dragging).toBe(false);
    expect(readQuickAdd().files).toEqual([]);
  });

  /**
   * ⚠️ NOT WHILE A WRITE IS IN FLIGHT — `box.ts:5513`/`:5559`. The box is shut
   * for the length of a send, and an invitation to drop into a draft that has
   * already gone is an invitation to lose a file.
   */
  it('refuses a drop made while the task is on the wire', async () => {
    await mountOpen();

    const veil = backdrop();
    const file = new File(['x'], 'late.pdf', { type: 'application/pdf' });

    // A create that never answers, so `sending` is still true underneath.
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)));

    await act(async () => {
      fireEvent.change(sentence(), { target: { value: 'Buy milk' } });
    });

    await act(async () => {
      submitQuickAdd();
    });

    expect(readQuickAdd().sending).toBe(true);

    fireEvent.dragEnter(veil, { dataTransfer: carrying([file]) });

    expect(readQuickAdd().dragging).toBe(false);

    fireEvent.drop(veil, { dataTransfer: carrying([file]) });

    expect(readQuickAdd().files).toEqual([]);
  });

  /** A drag carrying a selection rather than files is left to the browser. */
  it('ignores a drag that is not carrying files', async () => {
    await mountOpen();

    fireEvent.dragEnter(backdrop(), { dataTransfer: { types: ['text/plain'], files: [] } });

    expect(readQuickAdd().dragging).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 3. The pasted address — the feature that had no caller at all.
// ─────────────────────────────────────────────────────────────────────────

describe('an address pasted into the sentence', () => {
  /**
   * `window.TasksLinkTitle`, stubbed to the one member this host reaches for —
   * `ListHost.test.tsx:1736`'s own shape. `handlePaste` is driven by the
   * behaviour each case hands in, which is how the real module's two hooks fire.
   */
  function stubLinkTitle(
    behave: (input: HTMLInputElement, hooks: {
      pending?: (url: string) => void;
      settled?: (found: { url: string; title: string; host: string } | null, held: boolean) => void;
    }) => void
  ): ReturnType<typeof vi.fn> {
    const handlePaste = vi.fn((input: HTMLInputElement, _event: unknown, hooks: never) => {
      behave(input, hooks);
    });

    host().TasksLinkTitle = { handlePaste };

    return handlePaste as unknown as ReturnType<typeof vi.fn>;
  }

  /**
   * ⚠️ THE WHOLE FEATURE WAS ABSENT, NOT MERELY DIFFERENT. Nothing called
   * `TasksLinkTitle.handlePaste` and nothing called `holdQuickAddLink`, so a
   * pasted URL got no chip, no swap to the page's name and — the part no reader
   * can work around — NO `source_url` on the created task.
   */
  it('holds the address before anything is asked, and wears the page name when it answers', async () => {
    await mountOpen();

    stubLinkTitle((input, hooks) => {
      hooks.pending?.('https://laravel.com/docs/releases');

      // What the real module does a second later: it writes the page's name
      // into the box in script, which fires no `input` event at all.
      input.value = 'Release Notes';
      hooks.settled?.({ url: 'https://laravel.com/docs/releases', title: 'Release Notes', host: 'laravel.com' }, true);
    });

    await act(async () => {
      fireEvent.paste(sentence(), {
        clipboardData: { getData: () => 'https://laravel.com/docs/releases' },
      });
    });

    expect(readQuickAdd().link).toEqual({
      url: 'https://laravel.com/docs/releases',
      title: 'Release Notes',
      asking: false,
    });

    // ⚠️ AND THE SWAP REACHED THE STORE. `handlePaste` assigns `input.value`
    // directly, so without the push the parse, the chips and the payload would
    // all still be holding the raw address.
    expect(readQuickAdd().value).toBe('Release Notes');
  });

  /** The chip pulses while the server is being asked — `Held.asking`. */
  it('pulses while the answer is out', async () => {
    await mountOpen();

    stubLinkTitle((_input, hooks) => {
      hooks.pending?.('https://laravel.com/docs/releases');
    });

    await act(async () => {
      fireEvent.paste(sentence(), {
        clipboardData: { getData: () => 'https://laravel.com/docs/releases' },
      });
    });

    expect(readQuickAdd().link?.asking).toBe(true);
    expect(readQuickAdd().link?.title).toBe('https://laravel.com/docs/releases');
  });

  /**
   * ⚠️ `held` IS THE QUESTION THIS CALLER CANNOT ASK FOR ITSELF. The reader
   * typed over the address while the server was being asked, so the link
   * belongs to a sentence that is gone — filing it would file a link somebody
   * had just deleted, which is the defect the list's inline rename paid for
   * once already.
   */
  it('lets the address go when the reader typed over it', async () => {
    await mountOpen();

    stubLinkTitle((_input, hooks) => {
      hooks.pending?.('https://laravel.com/docs/releases');
      hooks.settled?.(null, false);
    });

    await act(async () => {
      fireEvent.paste(sentence(), {
        clipboardData: { getData: () => 'https://laravel.com/docs/releases' },
      });
    });

    expect(readQuickAdd().link).toBe(null);
  });

  /** A refusal stops the pulse and keeps the address — the chip, not the name. */
  it('stops pulsing when nothing came back, and keeps what it had', async () => {
    await mountOpen();

    stubLinkTitle((_input, hooks) => {
      hooks.pending?.('https://laravel.com/docs/releases');
      hooks.settled?.(null, true);
    });

    await act(async () => {
      fireEvent.paste(sentence(), {
        clipboardData: { getData: () => 'https://laravel.com/docs/releases' },
      });
    });

    expect(readQuickAdd().link).toEqual({
      url: 'https://laravel.com/docs/releases',
      title: 'https://laravel.com/docs/releases',
      asking: false,
    });
  });

  /**
   * ⚠️ A MULTI-LINE PASTE IS THE SPLIT, AND IT NEVER REACHES THE LINK. The
   * title/brief split prevents the browser's own paste, so there is no address
   * left in the box to look up — `box.ts` returns before `TasksLinkTitle` for
   * exactly that reason.
   */
  it('does not ask about a paste that became a title and a brief', async () => {
    await mountOpen();

    const handlePaste = stubLinkTitle(() => undefined);

    await act(async () => {
      fireEvent.paste(sentence(), {
        clipboardData: { getData: () => 'Ship the release\nthe notes are in the drive' },
      });
    });

    expect(handlePaste).not.toHaveBeenCalled();
    expect(readQuickAdd().note).toBe('the notes are in the drive');
  });

  /** A document served by a deploy older than the module keeps a plain paste. */
  it('leaves the paste alone where the module is not on the document', async () => {
    await mountOpen();

    await act(async () => {
      fireEvent.paste(sentence(), {
        clipboardData: { getData: () => 'https://laravel.com/docs/releases' },
      });
    });

    expect(readQuickAdd().link).toBe(null);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 4. Escape, one layer at a time.
// ─────────────────────────────────────────────────────────────────────────

describe('Escape over an open sigil menu', () => {
  /**
   * ⚠️ IT WAS CLOSING THE WHOLE BOX. The box's own Escape is an
   * `openOverlay()` entry bound on `window` in the CAPTURE phase, so nothing
   * this file binds can get in front of it — the only thing that can is another
   * entry, standing higher on the same stack. A reader who typed `@ma`, saw the
   * names and changed their mind lost the half-written task to one keystroke.
   * `box.ts:5428` stops the event so UIkit does not take the modal with it.
   */
  it('puts the list away and leaves the task', async () => {
    await mountOpen();

    await act(async () => {
      fireEvent.change(sentence(), { target: { value: 'Draft the brief @' } });
    });

    // The caret is what makes a sigil pending, and the view cannot report one.
    await act(async () => {
      sentence().setSelectionRange(17, 17);
      fireEvent.keyUp(sentence(), { key: 'a' });
    });

    expect(readQuickAdd().options.length).toBeGreaterThan(0);

    await act(async () => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });

    expect(readQuickAdd().options).toEqual([]);
    expect(readQuickAdd().open).toBe(true);
    expect(readQuickAdd().value).toBe('Draft the brief @');

    // And the next Escape, with no menu, is the box's own.
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });

    expect(readQuickAdd().open).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 5. Presentation — the host settles the viewport, the view stays portable.
// ─────────────────────────────────────────────────────────────────────────

describe('the responsive presentation', () => {
  it('hands the portable view its mobile layout when the viewport is narrow', async () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));

    await mountOpen();

    expect(boxProps[boxProps.length - 1]?.presentation).toBe('mobile');
  });

  it('hands the box `reader.region.clock` as `timeFormat` — plan D9/D10', async () => {
    await mountOpen();

    expect(boxProps[boxProps.length - 1]?.timeFormat).toBe('24h');
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 6. The repeat readout — the one prop whose whole point is the words.
// ─────────────────────────────────────────────────────────────────────────

describe('what the repeat row is handed', () => {
  /** The last render's value for one prop. {@see boxProps} */
  function handed(name: string): unknown {
    return boxProps.length === 0 ? undefined : boxProps[boxProps.length - 1][name];
  }

  /**
   * ⚠️ "Every week" FOR A SENTENCE THAT SAYS "every 2 weeks" IS WRONG IN A WAY
   * THAT READS RIGHT. A panel handed only the parsed `Repeat` can do no better
   * than the bare frequency word, so the interval is dropped from the one place
   * the reader could check it before filing. `box.ts:3379` slices the words out
   * of the box, and the host is where that slice has to be chosen — see
   * `QuickAddBoxProps.repeatText`: picking between the sentence's own words and
   * the preset's TRANSLATED label needs `js`-group words Tier A cannot reach.
   */
  it('hands over the sentence\u2019s own words for a rule the list cannot tick', async () => {
    await mountOpen();

    await act(async () => {
      fireEvent.change(sentence(), { target: { value: 'Pay rent every 2 weeks' } });
    });

    expect(readQuickAdd().parsed?.repeat?.interval).toBe(2);
    expect(handed('repeatText')).toBe('every 2 weeks');
  });

  /** ⋯ → Assignee states the caret after the `@` it wrote; the DOM's is stale. */
  it('takes a caret the box states over the field\'s own', async () => {
    await mountOpen();

    await act(async () => {
      // ⚠️ A CARET THAT IS NOT THE LENGTH, or a host that ignored it and
      // read the length (or the field) would pass too.
      (handed('onChangeValue') as (value: string, caret: number | null) => void)('Buy milk @', 4);
    });

    expect(readQuickAdd().caret).toBe(4);
  });

  /** And null for one of the five, which wears its own translated word. */
  it('hands over nothing for a rule one of the five rows already draws', async () => {
    await mountOpen();

    await act(async () => {
      fireEvent.change(sentence(), { target: { value: 'Pay rent every week' } });
    });

    expect(readQuickAdd().parsed?.repeat?.frequency).toBe('weekly');
    expect(handed('repeatText')).toBe(null);
  });

  /** A sentence with no rule has nothing to read out. */
  it('hands over nothing when the sentence carries no rule', async () => {
    await mountOpen();

    await act(async () => {
      fireEvent.change(sentence(), { target: { value: 'Pay rent' } });
    });

    expect(handed('repeatText')).toBe(null);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 7. Suggestions — the reader's own finished tasks, typed into the real box.
// ─────────────────────────────────────────────────────────────────────────

describe('suggestions from the reader\u2019s own finished tasks', () => {
  const posts: Array<{ url: string; body: Record<string, unknown> }> = [];

  beforeEach(() => {
    posts.length = 0;
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const at = String(url);
      let body: Record<string, unknown> = { success: true, sections: [], labels: [{ id: 9, name: 'Urgent' }], users: [], task_id: 42 };

      if (init?.method === 'POST') posts.push({ url: at, body: JSON.parse(String(init.body)) });
      if (at.indexOf('/quick-add/boards') !== -1) {
        body = { success: true, personal: { id: 3, name: 'My tasks' }, boards: [{ id: 7, name: 'Marketing', workspace: '', tenant_id: 2 }], preferred: null, defaults: null };
      } else if (at.indexOf('/quick-add/suggestions') !== -1) {
        body = { success: true, suggestions: [{ title: 'Call the dentist', space_id: 7, priority: 'high', labels: ['Urgent'] }] };
      }

      return Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as unknown as Response);
    }));
  });

  it('types "den", picks "Call the dentist", and files it in its space with its label and priority', async () => {
    await mountOpen();

    await act(async () => {
      fireEvent.change(sentence(), { target: { value: 'den' } });
      await new Promise((wake) => setTimeout(wake, 250));
    });

    expect(screen.getByText('suggestionsHeading')).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByText('Call the dentist'));
    });
    await act(async () => {
      await new Promise((wake) => setTimeout(wake, 20));
    });

    expect(sentence().value).toBe('Call the dentist #Urgent !2 /Marketing ');

    await act(async () => {
      submitQuickAdd();
    });
    await act(async () => {
      await new Promise((wake) => setTimeout(wake, 20));
    });

    expect(posts).toHaveLength(1);
    expect(posts[0].url).toBe('/spaces/7/items');
    expect(posts[0].body).toMatchObject({ title: 'Call the dentist', label_ids: [9], priority: 'high' });
    expect(posts[0].body).not.toHaveProperty('new_labels');
  });
});
