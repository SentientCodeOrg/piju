/**
 * `BlockRepeatDialog` — the box only. The overlay, Escape, the backdrop, the
 * `t()` calls, the weekday-name computation and `window.TasksBlockRepeat`
 * are `BlockRepeatDialogHost.test.tsx`'s to cover — `PromptDialog.test.tsx`'s
 * own split, restated for this dialog.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../../resources/js/tokens';
import { BlockRepeatDialog, type BlockRepeatDialogProps } from '../../components/app/BlockRepeatDialog';
import { rem } from '../rem';
import type { BlockRepeatDraft, BlockRepeatLabels } from '../../components/app/blockRepeatSpec';

/** jsdom normalises an inline `color` to `rgb(…)`, whatever hex string set it. */
function rgb(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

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

const WEEKDAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function draft(overrides: Partial<BlockRepeatDraft> = {}): BlockRepeatDraft {
  return { frequency: 'weekly', interval: 1, weekdays: '', ends_on: '', ...overrides };
}

function props(overrides: Partial<BlockRepeatDialogProps> = {}): BlockRepeatDialogProps {
  return {
    titleId: 'block-repeat-title-id',
    title: 'Repeat this time block',
    body: 'This time block is the first of the series.',
    labels: LABELS,
    frequencies: ['daily', 'weekly', 'monthly', 'yearly'],
    draft: draft(),
    weekdayNames: WEEKDAY_NAMES,
    error: null,
    goLabel: 'Save',
    cancelLabel: 'Cancel',
    closeLabel: 'Close',
    icon: <i data-testid="the-icon" />,
    onFrequencyChange: vi.fn(),
    onIntervalCommit: vi.fn(),
    onToggleWeekday: vi.fn(),
    onEndsCommit: vi.fn(),
    onSubmit: vi.fn(),
    onCancel: vi.fn(),
    busy: false,
    testID: 'piju-block-repeat',
    ...overrides,
  };
}

function intervalField(): HTMLInputElement {
  return screen.getByTestId('piju-block-repeat-interval') as HTMLInputElement;
}

function endsField(): HTMLInputElement {
  return screen.getByTestId('piju-block-repeat-ends') as HTMLInputElement;
}

function caption(which: 'repeat' | 'every' | 'days' | 'ends'): HTMLElement {
  return screen.getByTestId(`piju-block-repeat-label-${which}`);
}

describe('the title and body', () => {
  it('carries the id the host needs for aria-labelledby', () => {
    render(<BlockRepeatDialog {...props({ titleId: 'my-title-id', title: 'Change how this repeats' })} />);

    expect(screen.getByTestId('piju-block-repeat-title').id).toBe('my-title-id');
    expect(screen.getByTestId('piju-block-repeat-title').textContent).toBe('Change how this repeats');
  });

  it('draws the body sentence the host resolved', () => {
    render(<BlockRepeatDialog {...props({ body: 'The next two weeks appear as soon as you save.' })} />);

    expect(screen.getByTestId('piju-block-repeat-body').textContent).toBe('The next two weeks appear as soon as you save.');
  });

  it('draws no body paragraph when there is nothing to say', () => {
    render(<BlockRepeatDialog {...props({ body: '' })} />);

    expect(screen.queryByTestId('piju-block-repeat-body')).toBeNull();
  });
});

describe('the frequency field', () => {
  it('names itself with labels.repeat and opens on the draft value', () => {
    render(<BlockRepeatDialog {...props({ draft: draft({ frequency: 'monthly' }) })} />);

    expect(caption('repeat').textContent).toBe('Repeat');
    expect(screen.getByText('Every month')).toBeTruthy();
  });

  // The caption is this file's own `Text`, and `Select` is told to keep its
  // own off the canvas — see the component's own note at the call site. The
  // field is still NAMED for a screen reader, which is the half `hideLabel`
  // exists to keep.
  it('names the combobox for a screen reader as well as drawing the caption', () => {
    render(<BlockRepeatDialog {...props()} />);

    expect(screen.getByTestId('piju-block-repeat-frequency-control').getAttribute('aria-label')).toBe('Repeat');
  });

  it('draws all four of the server’s frequencies, named from labels', () => {
    render(<BlockRepeatDialog {...props()} />);

    fireEvent.click(screen.getByTestId('piju-block-repeat-frequency-control'));

    expect(screen.getByTestId('piju-block-repeat-frequency-option-daily')).toBeTruthy();
    expect(screen.getByTestId('piju-block-repeat-frequency-option-weekly')).toBeTruthy();
    expect(screen.getByTestId('piju-block-repeat-frequency-option-monthly')).toBeTruthy();
    expect(screen.getByTestId('piju-block-repeat-frequency-option-yearly')).toBeTruthy();
  });

  it('picking an option calls onFrequencyChange with its value', () => {
    const onFrequencyChange = vi.fn();

    render(<BlockRepeatDialog {...props({ onFrequencyChange })} />);
    fireEvent.click(screen.getByTestId('piju-block-repeat-frequency-control'));
    fireEvent.click(screen.getByTestId('piju-block-repeat-frequency-option-monthly'));

    expect(onFrequencyChange).toHaveBeenCalledWith('monthly');
  });
});

describe('the interval field', () => {
  it('opens on the draft value', () => {
    render(<BlockRepeatDialog {...props({ draft: draft({ interval: 3 }) })} />);

    expect(intervalField().value).toBe('3');
  });

  // block-repeat.blade.php:94-95's own `<input type="number" min="1"
  // max="365">` — `inputMode="numeric"` alone is only a mobile keyboard
  // hint: no spinner, no ↑/↓ stepping, and pasting `12abc` leaves it on
  // screen while the payload silently clamps to 1.
  it('is a real DOM number field, clamped 1..365', () => {
    render(<BlockRepeatDialog {...props()} />);

    expect(intervalField().type).toBe('number');
    expect(intervalField().min).toBe('1');
    expect(intervalField().max).toBe('365');
  });

  it('commits on blur when the value moved', () => {
    const onIntervalCommit = vi.fn();

    render(<BlockRepeatDialog {...props({ onIntervalCommit })} />);
    fireEvent.change(intervalField(), { target: { value: '9' } });
    fireEvent.blur(intervalField());

    expect(onIntervalCommit).toHaveBeenCalledWith('9');
  });

  it('does not commit on blur when the value did not move', () => {
    const onIntervalCommit = vi.fn();

    render(<BlockRepeatDialog {...props({ onIntervalCommit, draft: draft({ interval: 1 }) })} />);
    fireEvent.blur(intervalField());

    expect(onIntervalCommit).not.toHaveBeenCalled();
  });

  // block-repeat.blade.php: "Return inside the interval field submits the form it is in".
  it('Return commits the value AND submits the whole dialog', () => {
    const onIntervalCommit = vi.fn();
    const onSubmit = vi.fn();

    render(<BlockRepeatDialog {...props({ onIntervalCommit, onSubmit })} />);
    fireEvent.change(intervalField(), { target: { value: '12' } });
    fireEvent.keyDown(intervalField(), { key: 'Enter' });

    expect(onIntervalCommit).toHaveBeenCalledWith('12');
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe('the weekday row', () => {
  it('is drawn on a weekly rule, one disc per day, Monday first', () => {
    render(<BlockRepeatDialog {...props({ draft: draft({ frequency: 'weekly' }) })} />);

    expect(screen.getByTestId('piju-block-repeat-days')).toBeTruthy();

    for (const iso of [1, 2, 3, 4, 5, 6, 7]) {
      expect(screen.getByTestId(`piju-block-repeat-day-${iso}`)).toBeTruthy();
    }
  });

  // ⚠️ HIDDEN, NEVER DISABLED — block-repeat.js's own reason: a weekday list
  // makes no sense on any other frequency, so the row is not drawn at all.
  it('is not drawn at all on any non-weekly frequency', () => {
    for (const frequency of ['daily', 'monthly', 'yearly'] as const) {
      const { unmount } = render(<BlockRepeatDialog {...props({ draft: draft({ frequency }) })} />);

      expect(screen.queryByTestId('piju-block-repeat-days')).toBeNull();
      expect(screen.queryByTestId('piju-block-repeat-day-1')).toBeNull();

      unmount();
    }
  });

  it('marks the chosen days pressed, from the draft’s CSV', () => {
    render(<BlockRepeatDialog {...props({ draft: draft({ weekdays: '1,3' }) })} />);

    expect(screen.getByTestId('piju-block-repeat-day-1').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('piju-block-repeat-day-3').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('piju-block-repeat-day-2').getAttribute('aria-pressed')).toBe('false');
  });

  it('pressing a disc calls onToggleWeekday with its ISO number', () => {
    const onToggleWeekday = vi.fn();

    render(<BlockRepeatDialog {...props({ onToggleWeekday, draft: draft({ weekdays: '1,3' }) })} />);
    fireEvent.click(screen.getByTestId('piju-block-repeat-day-5'));

    expect(onToggleWeekday).toHaveBeenCalledWith(5);
  });

  it('names each disc for a screen reader from weekdayNames, Monday first', () => {
    render(<BlockRepeatDialog {...props({ weekdayNames: ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'] })} />);

    expect(screen.getByTestId('piju-block-repeat-day-1').getAttribute('aria-label')).toBe('Lundi');
    expect(screen.getByTestId('piju-block-repeat-day-1').textContent).toBe('Lu');
  });
});

describe('the ends-on field', () => {
  // ⚠️ THE SLOT IS THE REAL FIELD AND THE FALLBACK IS THE PORTABLE ONE — see
  // the component's own docblock. On the web the host fills the slot with an
  // `<input type="date">` carrying the "never" hint as a TOOLTIP, which is
  // the only place that word is reachable at all; these are the fallback's
  // own questions, and a plain text field is exactly where a `placeholder`
  // still works. `BlockRepeatDialogHost.test.tsx` owns the real one.
  it('gives the slot the whole field when the host supplies a date control', () => {
    render(
      <BlockRepeatDialog
        {...props({ endsOnPicker: <input data-testid="piju-block-repeat-ends" type="date" title="Never" readOnly /> })}
      />
    );

    expect(endsField().type).toBe('date');
    expect(endsField().title).toBe('Never');
  });

  it('falls back to a plain Y-m-d field, where the "never" hint is a placeholder that renders', () => {
    render(<BlockRepeatDialog {...props({ draft: draft({ ends_on: '2026-12-31' }) })} />);

    expect(endsField().value).toBe('2026-12-31');
    expect(endsField().type).toBe('text');
    expect(endsField().placeholder).toBe('Never');
  });

  it('commits on blur when the value moved', () => {
    const onEndsCommit = vi.fn();

    render(<BlockRepeatDialog {...props({ onEndsCommit })} />);
    fireEvent.change(endsField(), { target: { value: '2026-10-01' } });
    fireEvent.blur(endsField());

    expect(onEndsCommit).toHaveBeenCalledWith('2026-10-01');
  });

  it('Return commits the value AND submits the whole dialog', () => {
    const onEndsCommit = vi.fn();
    const onSubmit = vi.fn();

    render(<BlockRepeatDialog {...props({ onEndsCommit, onSubmit })} />);
    fireEvent.change(endsField(), { target: { value: '2026-10-01' } });
    fireEvent.keyDown(endsField(), { key: 'Enter' });

    expect(onEndsCommit).toHaveBeenCalledWith('2026-10-01');
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe('the refusal paragraph', () => {
  it('is drawn when error is given', () => {
    render(<BlockRepeatDialog {...props({ error: 'An end date must be after today.' })} />);

    expect(screen.getByTestId('piju-block-repeat-error').textContent).toBe('An end date must be after today.');
  });

  it('is absent when error is null', () => {
    render(<BlockRepeatDialog {...props({ error: null })} />);

    expect(screen.queryByTestId('piju-block-repeat-error')).toBeNull();
  });
});

describe('the foot', () => {
  it('Cancel calls onCancel', () => {
    const onCancel = vi.fn();

    render(<BlockRepeatDialog {...props({ onCancel, cancelLabel: 'Never mind' })} />);
    fireEvent.click(screen.getByText('Never mind'));

    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('the Go button calls onSubmit and always carries the given icon', () => {
    const onSubmit = vi.fn();

    render(<BlockRepeatDialog {...props({ onSubmit, goLabel: 'Save this repeat' })} />);

    expect(screen.getByTestId('the-icon')).toBeTruthy();
    expect(screen.getByTestId('piju-block-repeat-go').textContent).toContain('Save this repeat');

    fireEvent.click(screen.getByTestId('piju-block-repeat-go'));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe('the close control', () => {
  it('answers exactly like Cancel', () => {
    const onCancel = vi.fn();
    const onSubmit = vi.fn();

    render(<BlockRepeatDialog {...props({ onCancel, onSubmit })} />);
    fireEvent.click(screen.getByTestId('piju-block-repeat-close'));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('is named for a screen reader by closeLabel', () => {
    render(<BlockRepeatDialog {...props({ closeLabel: 'Chiudi' })} />);

    expect(screen.getByLabelText('Chiudi')).toBeTruthy();
  });
});

describe('busy', () => {
  it('disables Cancel, Go and the close control alike', () => {
    const onSubmit = vi.fn();
    const onCancel = vi.fn();

    render(<BlockRepeatDialog {...props({ busy: true, onSubmit, onCancel })} />);

    fireEvent.click(screen.getByTestId('piju-block-repeat-go'));
    fireEvent.click(screen.getByTestId('piju-block-repeat-cancel'));
    fireEvent.click(screen.getByTestId('piju-block-repeat-close'));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('shades the interval and ends-on fields read-only', () => {
    render(<BlockRepeatDialog {...props({ busy: true })} />);

    expect(intervalField().readOnly).toBe(true);
    expect(endsField().readOnly).toBe(true);
  });
});

/**
 * `.tasks-schedule-field > label` / `> .tasks-drawer-label`
 * (`app-drawer.css:3782-3791`) — the one rule all four of the partial's
 * captions matched, and the reason they read as field names rather than as
 * headings: `font-size: .64rem` = 10.24px against UIkit's own `html {
 * font-size: 16px }`, `font-weight: 700`, `letter-spacing: .04em` = 0.41px,
 * `text-transform: uppercase`, the faint ink. The rule sets no line height,
 * so it takes the page's own 1.5 = 15.36px.
 *
 * ⚠️ NOT `EventDetailDialog.tsx`'s NUMBERS, WHICH ARE A DIFFERENT RULE.
 * `.tasks-event-label` is `.72rem`/600; these two captions look alike on
 * screen and are not the same size, which is why this was measured from the
 * selector the partial actually matched rather than copied from the dialog
 * next door.
 */
describe('the four field captions', () => {
  it('draw small, uppercase, letter-spaced and faint, as the partial drew them', () => {
    render(<BlockRepeatDialog {...props()} />);

    for (const which of ['repeat', 'every', 'days', 'ends'] as const) {
      const { style } = caption(which);

      expect(style.fontSize).toBe(rem(10.24));
      expect(style.lineHeight).toBe(rem(15.36));
      expect(style.fontWeight).toBe('700');
      expect(style.letterSpacing).toBe('0.41px');
      expect(style.textTransform).toBe('uppercase');
      expect(style.color).toBe(rgb(light.faint));
    }
  });

  /**
   * `.tasks-prompt-note` (`app-drawer.css:4868`): `.76rem` = 12.16px,
   * `line-height: 1.4` = 17.02px, the faint ink. It is the small print under
   * the title — the half of what a save will do that the form cannot show —
   * and it had been drawn a size up and near-black, which reads as the
   * dialog's first sentence rather than as its footnote.
   */
  it('draws the body sentence as small print, not as a paragraph of the dialog', () => {
    render(<BlockRepeatDialog {...props()} />);

    const { style } = screen.getByTestId('piju-block-repeat-body');

    expect(style.fontSize).toBe(rem(12.16));
    expect(style.lineHeight).toBe(rem(17.02));
    expect(style.color).toBe(rgb(light.faint));
  });
});

/**
 * `block-repeat.js`'s own contract, restored: the number in the box is the
 * number that will be stored. Its `paint()` wrote `interval.value` back from
 * the draft on every frequency change and every weekday press; the React had
 * only `key={draft.interval}`, which never moves when a commit is clamped
 * BACK to the value the draft already holds — see the component's own
 * docblock.
 *
 * ⚠️ THE CLAMP IS THE HOST'S, SO THE HOST IS STOOD IN FOR HERE. This is the
 * box-only suite; `BlockRepeatDialogHost.test.tsx` drives the same three
 * cases through the real `blockRepeatStore.ts`.
 */
describe('the interval box never shows a number that will not be saved', () => {
  /** `blockRepeatStore.ts`'s own `draftFrom()` clamp, and nothing else. */
  function Clamping(): React.ReactElement {
    const [interval, setInterval] = React.useState(1);

    return (
      <BlockRepeatDialog
        {...props({
          draft: draft({ interval }),
          onIntervalCommit: (text: string) => {
            const parsed = Number.parseInt(text, 10);

            setInterval(Number.isFinite(parsed) ? Math.max(1, Math.min(365, parsed)) : 1);
          },
        })}
      />
    );
  }

  it('rewrites the box when the commit clamps back to the value the draft already held', () => {
    render(<Clamping />);

    fireEvent.change(intervalField(), { target: { value: '' } });
    fireEvent.blur(intervalField());

    expect(intervalField().value).toBe('1');
  });

  it('rewrites the box when a 0 is clamped up to 1', () => {
    render(<Clamping />);

    fireEvent.change(intervalField(), { target: { value: '0' } });
    fireEvent.blur(intervalField());

    expect(intervalField().value).toBe('1');
  });

  it('rewrites the box when 1000 is clamped down to the 365 ceiling', () => {
    render(<Clamping />);

    fireEvent.change(intervalField(), { target: { value: '1000' } });
    fireEvent.blur(intervalField());

    expect(intervalField().value).toBe('365');
  });

  // `paint()`'s other two call sites (`block-repeat.js:497` and `:561`):
  // changing the frequency and pressing a weekday both wrote the box back
  // from the draft as well.
  it('rewrites the box on a frequency change, as paint() did', () => {
    render(<Clamping />);

    fireEvent.change(intervalField(), { target: { value: '7' } });
    fireEvent.click(screen.getByTestId('piju-block-repeat-frequency-control'));
    fireEvent.click(screen.getByTestId('piju-block-repeat-frequency-option-monthly'));

    expect(intervalField().value).toBe('1');
  });
});

/**
 * The keystroke the `<select>` substitution cost, and the seam that pays it
 * back — see the component's own docblock. The box only proves the seam is
 * WIRED: that the list registers on open and gives its place back on close.
 * `BlockRepeatDialogHost.test.tsx` proves what it actually buys, which is
 * that Escape inside the list does not destroy the draft.
 */
describe('the frequency list takes its own turn at a dismiss gesture', () => {
  it('registers while the list is down and releases when it closes again', () => {
    const release = vi.fn();
    const onFrequencyListOpen = vi.fn().mockReturnValue(release);

    render(<BlockRepeatDialog {...props({ onFrequencyListOpen })} />);

    expect(onFrequencyListOpen).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('piju-block-repeat-frequency-control'));
    expect(onFrequencyListOpen).toHaveBeenCalledTimes(1);
    expect(release).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('piju-block-repeat-frequency-control'));
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('the registered callback is what shuts the list', () => {
    let close: (() => void) | null = null;
    const onFrequencyListOpen = (given: () => void): (() => void) => {
      close = given;

      return () => {
        close = null;
      };
    };

    render(<BlockRepeatDialog {...props({ onFrequencyListOpen })} />);
    fireEvent.click(screen.getByTestId('piju-block-repeat-frequency-control'));

    expect(screen.getByTestId('piju-block-repeat-frequency-list')).toBeTruthy();

    act(() => {
      (close as unknown as () => void)();
    });

    expect(screen.queryByTestId('piju-block-repeat-frequency-list')).toBeNull();
  });
});

describe('bare', () => {
  it('draws no title, no ✕ and no Cancel, but keeps the body and Save', () => {
    render(<BlockRepeatDialog {...props({ bare: true })} />);

    expect(screen.queryByTestId('piju-block-repeat-title')).toBeNull();
    expect(screen.queryByTestId('piju-block-repeat-close')).toBeNull();
    expect(screen.queryByTestId('piju-block-repeat-cancel')).toBeNull();
    expect(screen.getByTestId('piju-block-repeat-body')).toBeTruthy();
    expect(screen.getByTestId('piju-block-repeat-go')).toBeTruthy();
  });

  it('without it the head and Cancel are still drawn', () => {
    render(<BlockRepeatDialog {...props()} />);

    expect(screen.getByTestId('piju-block-repeat-close')).toBeTruthy();
    expect(screen.getByTestId('piju-block-repeat-cancel')).toBeTruthy();
  });
});
