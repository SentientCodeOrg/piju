/**
 * `BlockRepeatDialogHost` — the overlay: the portal, `role="dialog"`,
 * Escape, the backdrop press, the focus trap, the `inert` sweep, the
 * `t()`-resolved sentences, the `document.documentElement.lang`-derived
 * weekday names, and `ask`'s own `labels`-gated publish. `BlockRepeatDialog
 * .test.tsx` covers what the box itself does with the props this file
 * computes for it; `blockRepeatStore.test.ts` covers the pure arithmetic —
 * `PromptDialogHost.test.tsx`'s own three-way split, restated for this
 * dialog.
 *
 * ⚠️ NOT MOUNTED BY `Shell.tsx` YET, so every test below renders this host
 * explicitly with its own `labels` prop — see this file's own top docblock.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ⚠️ `usePage` IS MOCKED, NOT INERTIA — `PromptDialogHost.test.tsx`'s own shape.
const { pageUrl } = vi.hoisted(() => ({ pageUrl: { value: '/spaces' } }));
// `usePage().props.reader.region` — plan §5. `24h`/Monday, which reproduces
// every existing expectation in this file unchanged.
vi.mock('@inertiajs/react', () => ({
  usePage: () => ({ url: pageUrl.value, props: { reader: { region: { weekStart: 1, clock: '24h' } } } }),
}));

import { BlockRepeatDialogHost } from '../BlockRepeatDialogHost';
import {
  askBlockRepeat,
  forgetPendingBlockRepeat,
  publishBlockRepeatAsk,
  readPendingBlockRepeat,
  type BlockRepeatAskOptions,
} from '../blockRepeatStore';
import type { BlockRepeatLabels } from '@piju/ui/components/app/blockRepeatSpec';
import { openOverlay } from '../overlayInert';

const LABELS: BlockRepeatLabels = {
  repeat: 'Repeat',
  repeatDaily: 'Every day',
  repeatWeekly: 'Every week',
  repeatMonthly: 'Every month',
  repeatYearly: 'Every year',
  repeatEvery: 'Every',
  repeatOnDays: 'On these days',
  repeatEndsOn: 'Until',
  repeatEndsNever: 'Never',
};

beforeEach(() => {
  document.body.innerHTML = '';
  document.documentElement.lang = 'en';
  forgetPendingBlockRepeat();
  publishBlockRepeatAsk(false);
  pageUrl.value = '/spaces';
});

afterEach(() => {
  forgetPendingBlockRepeat();
  publishBlockRepeatAsk(false);
});

/** Opens a question inside `act`, so the store's notify is flushed before the caller looks at the DOM. */
function open(options: BlockRepeatAskOptions = { editing: false, rule: null }): Promise<unknown> {
  let promise!: Promise<unknown>;

  act(() => {
    promise = askBlockRepeat(options);
  });

  return promise;
}

function intervalField(): HTMLInputElement {
  return screen.getByTestId('piju-block-repeat-interval') as HTMLInputElement;
}

function endsField(): HTMLInputElement {
  return screen.getByTestId('piju-block-repeat-ends') as HTMLInputElement;
}

describe('while nothing is pending', () => {
  it('renders nothing', () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('with no labels, even a pending question renders nothing', () => {
  it('draws no dialog at all', () => {
    render(<BlockRepeatDialogHost labels={null} />);
    open();

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the portal', () => {
  it('mounts a labelled dialog into document.body once a question is open', () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    open();

    const dialog = screen.getByRole('dialog');

    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const labelledBy = dialog.getAttribute('aria-labelledby');
    expect(labelledBy).toBeTruthy();
    expect(document.getElementById(labelledBy as string)).toBeTruthy();
  });

  it('carries the shared overlay marker every sweep spares', () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    open();

    expect(document.querySelector('[data-piju-overlay]')).not.toBeNull();
  });

  it('paints at layer 1240, the same as PromptDialogHost and DeleteDialogHost', () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    open();

    const backdrop = screen.getByTestId('piju-block-repeat-backdrop');

    expect(Number(backdrop.style.zIndex)).toBe(1240);
  });
});

describe('ask is published only when labels is not null', () => {
  function shim(): { ask?: unknown } {
    return (window as unknown as { TasksBlockRepeat: { ask?: unknown } }).TasksBlockRepeat;
  }

  it('is absent while labels is null', () => {
    render(<BlockRepeatDialogHost labels={null} />);

    expect(shim().ask).toBeUndefined();
  });

  it('is present once labels is given', () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);

    expect(typeof shim().ask).toBe('function');
  });

  it('is withdrawn when labels goes back to null on a re-render', () => {
    const { rerender } = render(<BlockRepeatDialogHost labels={LABELS} />);
    expect(typeof shim().ask).toBe('function');

    act(() => {
      rerender(<BlockRepeatDialogHost labels={null} />);
    });

    expect(shim().ask).toBeUndefined();
  });

  it('is withdrawn when the host unmounts', () => {
    const { unmount } = render(<BlockRepeatDialogHost labels={LABELS} />);
    expect(typeof shim().ask).toBe('function');

    unmount();

    expect(shim().ask).toBeUndefined();
  });

  it('answers a vanilla caller’s ask, {editing, rule}, once published', async () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);

    let answered: Promise<unknown> | undefined;

    act(() => {
      answered = (shim().ask as (options: BlockRepeatAskOptions) => Promise<unknown>)({
        editing: false,
        rule: '{"frequency":"daily"}',
      });
    });

    expect(screen.getByText('Every day')).toBeTruthy();

    act(() => {
      fireEvent.click(screen.getByTestId('piju-block-repeat-go'));
    });

    expect(await answered).toEqual({ frequency: 'daily', interval: 1, weekdays: '', ends_on: '' });
  });
});

describe('defaults with no PijuT loaded', () => {
  it('renders the new-series sentences and buttons as their own keys', () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    open({ editing: false });

    expect(screen.getByText('time_block_recur_new_title')).toBeTruthy();
    expect(screen.getByText('time_block_recur_new_body')).toBeTruthy();
    expect(screen.getByText('prompt_go')).toBeTruthy();
    expect(screen.getByText('confirm_cancel')).toBeTruthy();
    expect(screen.getByLabelText('close')).toBeTruthy();
  });

  it('renders the editing sentences for an editing ask', () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    open({ editing: true, rule: '{"frequency":"weekly"}' });

    expect(screen.getByText('time_block_recur_edit_title')).toBeTruthy();
    expect(screen.getByText('time_block_recur_edit_body')).toBeTruthy();
  });
});

describe('closing without answering resolves null', () => {
  it('Escape', async () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    const promise = open();

    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });

    expect(await promise).toBeNull();
  });

  /**
   * The wiring of `overlayInert.ts`'s own open-overlay stack, proved through
   * this host rather than through the module: with an overlay opened ABOVE
   * this one, Escape is not this host's to answer, and what it draws stays on
   * screen until that overlay gives the top of the stack back. Two real
   * dialogs are driven against each other in `overlayEscapeStack.test.tsx`;
   * this is the per-host half, and it is what fails the day this file's own
   * host stops consulting the stack and answers every Escape it sees again.
   */
  it('leaves Escape to an overlay opened above it, and answers again once that one closes', async () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    const promise = open();
    const releaseAbove = openOverlay(() => {});

    try {
      act(() => {
        fireEvent.keyDown(document, { key: 'Escape' });
      });

      // ⚠️ THE `finally` IS NOT DECORATION. The stack is module state: a
      // failure on the line above would otherwise leave a dead entry on top
      // of it for every test after this one in this file, and the real
      // failure would arrive buried in a wall of unrelated 5000ms timeouts.
      expect(screen.getByTestId('piju-block-repeat-dialog')).toBeTruthy();
    } finally {
      releaseAbove();
    }

    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });

    expect(await promise).toBeNull();
  });

  it('a backdrop click', async () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    const promise = open();

    act(() => {
      fireEvent.mouseDown(screen.getByTestId('piju-block-repeat-backdrop'));
    });

    expect(await promise).toBeNull();
  });

  it('the ✕', async () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    const promise = open();

    act(() => {
      fireEvent.click(screen.getByTestId('piju-block-repeat-close'));
    });

    expect(await promise).toBeNull();
  });

  it('Cancel', async () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    const promise = open();

    act(() => {
      fireEvent.click(screen.getByTestId('piju-block-repeat-cancel'));
    });

    expect(await promise).toBeNull();
  });
});

describe('editing and saving end to end', () => {
  it('changing the frequency, the interval, a weekday and the end date all reach the resolved payload', async () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    const promise = open({ editing: false, rule: null });

    fireEvent.click(screen.getByTestId('piju-block-repeat-frequency-control'));
    act(() => {
      fireEvent.click(screen.getByTestId('piju-block-repeat-frequency-option-weekly'));
    });

    fireEvent.change(intervalField(), { target: { value: '2' } });
    act(() => {
      fireEvent.blur(intervalField());
    });

    act(() => {
      fireEvent.click(screen.getByTestId('piju-block-repeat-day-3'));
    });

    fireEvent.change(endsField(), { target: { value: '2099-01-01' } });
    act(() => {
      fireEvent.blur(endsField());
    });

    act(() => {
      fireEvent.click(screen.getByTestId('piju-block-repeat-go'));
    });

    expect(await promise).toEqual({ frequency: 'weekly', interval: 2, weekdays: '3', ends_on: '2099-01-01' });
  });

  it('switching to monthly hides the weekday row and drops any chosen days', () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    open({ editing: false, rule: '{"frequency":"weekly","weekdays":"1,3"}' });

    expect(screen.getByTestId('piju-block-repeat-days')).toBeTruthy();

    fireEvent.click(screen.getByTestId('piju-block-repeat-frequency-control'));
    act(() => {
      fireEvent.click(screen.getByTestId('piju-block-repeat-frequency-option-monthly'));
    });

    expect(screen.queryByTestId('piju-block-repeat-days')).toBeNull();
  });

  it('a refusal keeps the dialog open and shows the resolved sentence, then clears once fixed', async () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    const promise = open({ editing: false, rule: null });

    fireEvent.change(endsField(), { target: { value: '2020-01-01' } });
    act(() => {
      fireEvent.blur(endsField());
    });

    act(() => {
      fireEvent.click(screen.getByTestId('piju-block-repeat-go'));
    });

    expect(screen.getByText('time_block_recur_err_ends_past')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeTruthy();

    // block-repeat.js:579-583's own `refuse(why); ends.focus();` — reference
    // shot `repeat--error-ends-in-the-past` shows the field focused. Without
    // this a keyboard reader has to Shift-Tab back past Cancel to reach the
    // field the error is about.
    expect(document.activeElement).toBe(endsField());

    fireEvent.change(endsField(), { target: { value: '' } });
    act(() => {
      fireEvent.blur(endsField());
    });

    expect(screen.queryByText('time_block_recur_err_ends_past')).toBeNull();

    act(() => {
      fireEvent.click(screen.getByTestId('piju-block-repeat-go'));
    });

    expect(await promise).toEqual({ frequency: 'weekly', interval: 1, weekdays: '', ends_on: '' });
  });
});

describe('the seven weekday discs', () => {
  it('are named from Intl, Monday first, ISO order', () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    open({ editing: false, rule: '{"frequency":"weekly"}' });

    expect(screen.getByTestId('piju-block-repeat-day-1').getAttribute('aria-label')).toMatch(/Mon/);
    expect(screen.getByTestId('piju-block-repeat-day-7').getAttribute('aria-label')).toMatch(/Sun/);
  });
});

describe('initial focus', () => {
  it('lands on the frequency field', () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    open();

    expect(document.activeElement).toBe(screen.getByTestId('piju-block-repeat-frequency-control'));
  });
});

describe('the focus trap', () => {
  it('cycles Tab and Shift+Tab within the dialog', () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    open();

    const close = screen.getByTestId('piju-block-repeat-close');
    const go = screen.getByTestId('piju-block-repeat-go');

    go.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(close);

    close.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(go);
  });
});

describe('the body scroll lock and the opener', () => {
  it('locks scroll while open and restores it, and the opener’s focus, on close', async () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();

    render(<BlockRepeatDialogHost labels={LABELS} />);
    const promise = open();

    expect(document.body.style.overflow).toBe('hidden');

    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    await promise;

    expect(document.body.style.overflow).toBe('');
    expect(document.activeElement).toBe(opener);
  });
});

describe('the inert sweep', () => {
  // ⚠️ THE SPARED SIBLING IS `[data-piju-confirm]`, NOT `[uk-modal]`, SINCE
  // ROUND 5 (2026-09-18). The rule is unchanged — a dialog raised from a
  // control on THIS host is a direct child of `<body>` too, and inerting it
  // would make the question unanswerable while the only way out closed the
  // host that asked it — but `isOverlayExempt()`'s `[uk-modal]` clause went
  // with its last subject, `#tasks-merge-modal`, when the vanilla task
  // drawer's Blade partial was deleted. Nothing in the product carries the
  // bare attribute now; a fixture that still wore it would be testing an
  // exemption no live node can claim.
  it('marks siblings inert while open, sparing a dialog raised from inside it', () => {
    const page = document.createElement('div');
    page.id = 'app-root';
    document.body.appendChild(page);

    const raised = document.createElement('div');
    raised.setAttribute('data-piju-confirm', '');
    document.body.appendChild(raised);

    render(<BlockRepeatDialogHost labels={LABELS} />);
    open();

    expect(page.hasAttribute('inert')).toBe(true);
    expect(raised.hasAttribute('inert')).toBe(false);
  });
});

describe('a pending question does not survive an Inertia navigation', () => {
  it('resolves null and clears the store when the address changes underneath it', async () => {
    const { rerender } = render(<BlockRepeatDialogHost labels={LABELS} />);
    const promise = open({ editing: false, rule: '{"frequency":"daily"}' });

    expect(screen.getByText('Every day')).toBeTruthy();

    pageUrl.value = '/mine';
    act(() => {
      rerender(<BlockRepeatDialogHost labels={LABELS} />);
    });

    expect(await promise).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('labels going null while a question is open', () => {
  it('cancels the pending question rather than wedging the store forever', async () => {
    const { rerender } = render(<BlockRepeatDialogHost labels={LABELS} />);
    const promise = open({ editing: false, rule: null });

    act(() => {
      rerender(<BlockRepeatDialogHost labels={null} />);
    });

    // Cancelled synchronously by the effect, not merely eventually — a
    // dialog that has already vanished must not leave a question open behind
    // it for nothing to ever answer.
    expect(readPendingBlockRepeat()).toBeNull();
    expect(await promise).toBeNull();

    // And the store is free again: a later ask is a genuine new question,
    // never refused as though one were still pending.
    act(() => {
      askBlockRepeat({ editing: false, rule: null });
    });

    expect(readPendingBlockRepeat()).not.toBeNull();
  });
});

/**
 * `block-repeat.blade.php:119-126`'s own note: *"An empty date is how 'never'
 * is said — which a date input has no way of showing, so the tooltip says
 * it."* The partial answered that with `uk-tooltip`, and the reference shot
 * `repeat--error-ends-in-the-past` has the bubble on screen.
 *
 * ⚠️ A `placeholder` IS NOT AN ANSWER TO IT, WHICH IS THE WHOLE POINT OF
 * THESE TESTS. No browser paints a placeholder on `<input type="date">`, and
 * it is not the accessible name either — so the word
 * `BlockRepeatChrome::labels()` resolves and the chrome prop carries the
 * length of the product reached no reader at all, while a green assertion on
 * `.placeholder` said it had. Asked here on the ATTRIBUTE A BROWSER ACTS ON.
 */
describe('the "never" hint', () => {
  it('reaches a reader as a tooltip on the real date control, not as a placeholder nothing paints', () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    open();

    expect(endsField().type).toBe('date');
    expect(endsField().getAttribute('title')).toBe('Never');
  });

  // The hint is not the field's NAME — "Until" is, and a screen reader that
  // announced "Never" as the name of the end-date field would be saying the
  // opposite of what the field is for.
  it('is carried beside the field’s own name, never instead of it', () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    open();

    expect(endsField().getAttribute('aria-label')).toBe('Until');
    expect(screen.getByTestId('piju-block-repeat-label-ends').textContent).toBe('Until');
  });

  it('shows whatever the draft says, and Return in it submits as the partial’s form did', async () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    const promise = open({ editing: false, rule: '{"frequency":"daily","ends_on":"2099-03-04"}' });

    expect(endsField().value).toBe('2099-03-04');

    act(() => {
      fireEvent.keyDown(endsField(), { key: 'Enter' });
    });

    expect(await promise).toEqual({ frequency: 'daily', interval: 1, weekdays: '', ends_on: '2099-03-04' });
  });
});

/**
 * The keystroke the `<select>` substitution cost. A native `<select>` swallows
 * Escape while its popover is down; `Select`'s inline `role="listbox"` cannot,
 * and this host binds Escape on `window` in CAPTURE — ahead of every element
 * handler there is — so Escape aimed at the open list cancelled the editor and
 * took the draft with it. `overlayInert.ts`'s own stack is what the list takes
 * its turn on now.
 */
describe('Escape inside the open frequency list', () => {
  it('shuts the list alone, leaving the dialog standing and the draft intact', async () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    const promise = open({ editing: false, rule: '{"frequency":"weekly"}' });

    // A draft worth losing: an interval the reader typed and two weekdays.
    fireEvent.change(intervalField(), { target: { value: '2' } });
    act(() => {
      fireEvent.blur(intervalField());
    });
    act(() => {
      fireEvent.click(screen.getByTestId('piju-block-repeat-day-2'));
    });
    act(() => {
      fireEvent.click(screen.getByTestId('piju-block-repeat-day-4'));
    });

    act(() => {
      fireEvent.click(screen.getByTestId('piju-block-repeat-frequency-control'));
    });
    expect(screen.getByTestId('piju-block-repeat-frequency-list')).toBeTruthy();

    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });

    expect(screen.queryByTestId('piju-block-repeat-frequency-list')).toBeNull();
    expect(screen.getByTestId('piju-block-repeat-dialog')).toBeTruthy();
    expect(intervalField().value).toBe('2');
    expect(screen.getByTestId('piju-block-repeat-day-2').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('piju-block-repeat-day-4').getAttribute('aria-pressed')).toBe('true');

    // And every field of it still reaches the payload, which is the half a
    // "the dialog is still on screen" assertion alone would not prove.
    act(() => {
      fireEvent.click(screen.getByTestId('piju-block-repeat-go'));
    });

    expect(await promise).toEqual({ frequency: 'weekly', interval: 2, weekdays: '2,4', ends_on: '' });
  });

  // The list gives the top of the stack straight back: the NEXT Escape is
  // the dialog's again, exactly as it was before the list was ever opened.
  it('hands Escape back to the dialog the moment the list is down', async () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    const promise = open();

    act(() => {
      fireEvent.click(screen.getByTestId('piju-block-repeat-frequency-control'));
    });
    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });

    expect(await promise).toBeNull();
  });

  // Picking an option closes the list too, which is the other way it leaves —
  // and it must give the stack back the same way, or the dialog goes deaf to
  // Escape for the rest of its life.
  it('gives the stack back when the list closes by a pick rather than by Escape', async () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    const promise = open();

    act(() => {
      fireEvent.click(screen.getByTestId('piju-block-repeat-frequency-control'));
    });
    act(() => {
      fireEvent.click(screen.getByTestId('piju-block-repeat-frequency-option-monthly'));
    });
    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });

    expect(await promise).toBeNull();
  });
});

/**
 * `block-repeat.js`'s own contract through the REAL store and the REAL clamp:
 * the number in the box is the number that will be stored. See
 * `BlockRepeatDialog.test.tsx` for the same three cases against a stand-in
 * host, and the component's own docblock for why `key={draft.interval}` alone
 * could not keep it.
 */
describe('the interval box never shows a number Save will not post', () => {
  it('an emptied box, committed by blurring, reads back as the 1 that will be saved', async () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    const promise = open({ editing: false, rule: null });

    fireEvent.change(intervalField(), { target: { value: '' } });
    act(() => {
      fireEvent.blur(intervalField());
    });

    expect(intervalField().value).toBe('1');

    act(() => {
      fireEvent.click(screen.getByTestId('piju-block-repeat-go'));
    });

    expect(await promise).toEqual({ frequency: 'weekly', interval: 1, weekdays: '', ends_on: '' });
  });

  it('1000 reads back as the 365 ceiling the service clamps it to', async () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    const promise = open({ editing: false, rule: null });

    fireEvent.change(intervalField(), { target: { value: '1000' } });
    act(() => {
      fireEvent.blur(intervalField());
    });

    expect(intervalField().value).toBe('365');

    act(() => {
      fireEvent.click(screen.getByTestId('piju-block-repeat-go'));
    });

    expect(await promise).toEqual({ frequency: 'weekly', interval: 365, weekdays: '', ends_on: '' });
  });

  // …and it stays right across the two acts `paint()` itself covered.
  it('stays right after a frequency change and a weekday press', () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    open({ editing: false, rule: '{"frequency":"weekly"}' });

    fireEvent.change(intervalField(), { target: { value: '0' } });
    act(() => {
      fireEvent.blur(intervalField());
    });

    act(() => {
      fireEvent.click(screen.getByTestId('piju-block-repeat-day-3'));
    });

    expect(intervalField().value).toBe('1');
  });
});

/**
 * `.tasks-prompt-modal .tasks-prompt-dialog { width: 24rem }`
 * (`app-drawer.css:4830`) — 384px against UIkit's own `html { font-size:
 * 16px }`. The prompt and the delete dialog this window borrows its whole
 * shell from draw that column exactly, and the partial's own note says why a
 * second set of measurements is how two dialogs come to be two different
 * sizes.
 */
describe('the column', () => {
  it('is the 24rem the prompt and delete dialogs are', () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    open();

    expect(screen.getByTestId('piju-block-repeat-dialog').style.maxWidth).toBe('min(384px, 100%)');
  });

  /**
   * ⚠️ 14 IS BOTH REFERENCES' ANSWER, NOT A PREFERENCE BETWEEN THEM.
   * `.tasks-prompt-modal .tasks-prompt-dialog` is `border-radius: 14px`
   * (`app-drawer.css:4834`), and `PromptDialogHost.tsx` and
   * `EventDetailDialogHost.tsx` already draw it. This window borrows the
   * prompt's whole shell (see the column above), so the 12 it shipped with
   * was a port miss with nothing behind it — unlike the three numbers
   * `EventDetailDialog.test.tsx`'s own "the box" describe pins, which ARE a
   * ruling on React's sizing over the Blade's.
   *
   * Nothing pinned it before this, which is how the hosts came to disagree
   * at all.
   */
  it('rounds its panel at the family’s 14, not the 12 it shipped with', () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    open();

    expect(screen.getByTestId('piju-block-repeat-dialog').style.borderRadius).toBe('14px');
  });
});

/**
 * `.tasks-schedule-input:focus` (`app-drawer.css:3803-3807`): the accent as
 * the border and a 2px tint halo behind it. The React had `outline: none` and
 * nothing in its place, which is a field with NO focus indicator at all — and
 * the reference shot of the refusal is a shot of this ring, on the field the
 * refusal sent the caret back to.
 */
describe('the Until field’s focus ring', () => {
  it('is the product’s accent, not the platform’s outline and not nothing', () => {
    render(<BlockRepeatDialogHost labels={LABELS} />);
    open();

    expect(endsField().style.outline).toBe('none');
    expect(endsField().style.border).toContain('var(--line)');

    act(() => {
      fireEvent.focus(endsField());
    });

    expect(endsField().style.border).toContain('var(--accent)');
    expect(endsField().style.boxShadow).toContain('var(--accent)');
  });
});
