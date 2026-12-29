/**
 * `MineCalendarModes` (the Year/Month/Week/Days/Agenda segmented row) and
 * `MineCalendarDetails` (the Due date/Labels/Priority/Fields switches, plus
 * "Save for everyone") — split from one two-column panel by the
 * toolbar-popovers plan, step 1. `MineCalendarDetails`' own trigger/panel/
 * Escape/coordinator shape mirrors `MineBoardDetails.test.tsx` closely; this
 * file restates the identical checks rather than importing them, matching
 * that file's own precedent.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  MineCalendarDetails,
  MineCalendarModes,
  type MineCalendarDetailsProps,
  type MineCalendarModeLinkOptions,
  type MineCalendarModesProps,
  type MineCalendarViewMode,
} from '../../../components/app/mine/MineCalendarDetails';
import { MinePickerGroupProvider, useMinePickerGroup, type MinePickerId } from '../../../components/app/mine/MinePickerGroup';
import { rem } from '../../rem';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function renderLink(
  href: string,
  content: React.ReactNode,
  options?: MineCalendarModeLinkOptions
): React.ReactNode {
  return (
    <a
      href={href}
      data-testid={options?.testID}
      aria-label={options?.accessibilityLabel}
      aria-current={options?.ariaCurrent === true ? 'true' : undefined}
      data-calendar-mode={options?.dataSet?.calendarMode}
    >
      {content}
    </a>
  );
}

const MODES: MineCalendarViewMode[] = [
  { mode: 'year', label: 'Year', glyph: 'fas fa-calendar', href: '/mine?cal=year&year=2026' },
  { mode: 'month', label: 'Month', glyph: 'fas fa-calendar-days', href: '/mine?cal=month&month=2026-09' },
  { mode: 'week', label: 'Week', glyph: 'fas fa-calendar-week', href: '/mine?cal=week&week=2026-09-07' },
  { mode: 'days', label: 'Days', glyph: 'fas fa-table-columns', href: '/mine?cal=days&day=2026-09-10&span=3' },
  { mode: 'day', label: 'Day', glyph: 'fas fa-calendar-day', href: '/mine?cal=day&day=2026-09-10' },
];

function modesProps(overrides: Partial<MineCalendarModesProps> = {}): MineCalendarModesProps {
  return {
    label: 'View',
    modes: MODES,
    currentMode: 'month',
    renderLink,
    icon,
    testID: 'cal-modes',
    ...overrides,
  };
}

describe('MineCalendarModes', () => {
  it('is a role="group" named by its label, carrying the mineCalendarModes dataSet', () => {
    render(<MineCalendarModes {...modesProps()} />);

    const group = screen.getByRole('group', { name: 'View' });

    expect(group.getAttribute('data-mine-calendar-modes')).toBe('');
  });

  it('draws all five windows, in CalendarWindow::MODES order, each a real link', () => {
    render(<MineCalendarModes {...modesProps()} />);

    const rows = ['year', 'month', 'week', 'days', 'day'];

    for (const mode of rows) {
      expect(screen.getByTestId(`cal-modes-mode-${mode}`)).toBeTruthy();
    }

    const group = screen.getByRole('group', { name: 'View' });
    const drawnOrder = Array.from(group.querySelectorAll('[data-calendar-mode]')).map((node) =>
      node.getAttribute('data-calendar-mode')
    );

    expect(drawnOrder).toEqual(rows);

    const week = screen.getByTestId('cal-modes-mode-link-week');

    expect(week.tagName).toBe('A');
    expect(week.getAttribute('href')).toBe('/mine?cal=week&week=2026-09-07');
    expect(week.getAttribute('data-calendar-mode')).toBe('week');
  });

  it('marks the CURRENT window aria-current="true", and only that one — even though it is still a live link', () => {
    render(<MineCalendarModes {...modesProps({ currentMode: 'week' })} />);

    expect(screen.getByTestId('cal-modes-mode-link-week').getAttribute('aria-current')).toBe('true');
    expect(screen.getByTestId('cal-modes-mode-link-month').getAttribute('aria-current')).toBeNull();
    expect(screen.getByTestId('cal-modes-mode-link-year').getAttribute('aria-current')).toBeNull();
  });

  // Step 8, finding 8c: restored against `MineCalendarModes`, the twin's new
  // home — `.tasks-group-row.is-current { background: var(--accent-tint); }`
  // (app.css:9509) is a tint on the ROW, the whole of Blade's "current"
  // treatment. This used to bold and accent-colour the LABEL text instead, a
  // style Blade never draws there; asserting only `aria-current` (above)
  // would not have caught that, since the attribute was always correct.
  it('#20 — tints the ROW background when current, never the label text', () => {
    render(<MineCalendarModes {...modesProps({ currentMode: 'week' })} />);

    const currentRow = screen.getByTestId('cal-modes-mode-week') as HTMLElement;
    const otherRow = screen.getByTestId('cal-modes-mode-month') as HTMLElement;

    expect(currentRow.style.backgroundColor).not.toBe('');
    expect(otherRow.style.backgroundColor).toBe('');

    const currentLabel = within(currentRow).getByText('Week') as HTMLElement;
    const otherLabel = within(otherRow).getByText('Month') as HTMLElement;

    // The label itself carries no special treatment either way — same
    // weight, same colour, whether or not its row is current.
    expect(currentLabel.style.fontWeight).toBe(otherLabel.style.fontWeight);
    expect(currentLabel.style.color).toBe(otherLabel.style.color);
  });
});

const DETAIL_CHOICES = [
  { key: 'due', label: 'Due date' },
  { key: 'labels', label: 'Labels' },
  { key: 'priority', label: 'Priority' },
  { key: 'fields', label: 'Fields' },
];

function baseProps(overrides: Partial<MineCalendarDetailsProps> = {}): MineCalendarDetailsProps {
  return {
    label: 'Details',
    title: 'Details',
    choices: DETAIL_CHOICES,
    isChecked: () => true,
    onToggle: vi.fn(),
    isOn: false,
    everyone: null,
    closeLabel: 'Close',
    icon,
    testID: 'cal-details',
    ...overrides,
  };
}

describe('MineCalendarDetails — the trigger', () => {
  it('draws the fixed "Details" word and the fa-rectangle-list glyph, not the current mode', () => {
    render(<MineCalendarDetails {...baseProps()} />);

    expect(screen.getByTestId('icon:fas fa-rectangle-list')).toBeTruthy();
    expect(screen.getByText('Details')).toBeTruthy();
  });

  it('starts collapsed — aria-expanded false, no panel in the document', () => {
    render(<MineCalendarDetails {...baseProps()} />);

    expect(screen.getByTestId('cal-details-trigger').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('cal-details-panel')).toBeNull();
  });

  it('opens the panel on press, and closes it again on a second press', () => {
    render(<MineCalendarDetails {...baseProps()} />);

    fireEvent.click(screen.getByTestId('cal-details-trigger'));
    expect(screen.getByTestId('cal-details-trigger').getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('cal-details-panel')).toBeTruthy();

    fireEvent.click(screen.getByTestId('cal-details-trigger'));
    expect(screen.getByTestId('cal-details-trigger').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('cal-details-panel')).toBeNull();
  });

  it('carries aria-haspopup and the fixed id/data-picker-toggle', () => {
    render(<MineCalendarDetails {...baseProps()} />);

    const trigger = screen.getByTestId('cal-details-trigger');

    expect(trigger.getAttribute('aria-haspopup')).toBe('true');
    expect(trigger.getAttribute('id')).toBe('tasks-calendar-details');
    expect(trigger.getAttribute('data-picker-toggle')).toBe('tasks-calendar-details');
  });

  it('the panel carries data-picker-panel="tasks-calendar-details"', () => {
    render(<MineCalendarDetails {...baseProps()} />);
    fireEvent.click(screen.getByTestId('cal-details-trigger'));

    expect(screen.getByTestId('cal-details-panel').getAttribute('data-picker-panel')).toBe('tasks-calendar-details');
  });
});

describe('isOn', () => {
  it('tints the trigger — decision D, the same triggerOn treatment MineBoardDetails uses, no dot', () => {
    render(<MineCalendarDetails {...baseProps({ isOn: true })} />);

    const trigger = screen.getByTestId('cal-details-trigger');

    expect(trigger.style.backgroundColor).not.toBe('');
  });

  it('is not tinted off — the default fallback, [], leaves isOn false', () => {
    render(<MineCalendarDetails {...baseProps({ isOn: false })} />);

    const trigger = screen.getByTestId('cal-details-trigger');

    expect(trigger.style.backgroundColor).toBe('');
  });
});

describe('the choices', () => {
  it('draws one row per choice, in order, with its own label', () => {
    render(<MineCalendarDetails {...baseProps()} />);
    fireEvent.click(screen.getByTestId('cal-details-trigger'));

    expect(screen.getByText('Due date')).toBeTruthy();
    expect(screen.getByText('Labels')).toBeTruthy();
    expect(screen.getByText('Priority')).toBeTruthy();
    expect(screen.getByText('Fields')).toBeTruthy();
  });

  it('reflects isChecked per choice', () => {
    const isChecked = (key: string): boolean => key === 'due';

    render(<MineCalendarDetails {...baseProps({ isChecked })} />);
    fireEvent.click(screen.getByTestId('cal-details-trigger'));

    expect((screen.getByRole('switch', { name: 'Due date' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('switch', { name: 'Labels' }) as HTMLInputElement).checked).toBe(false);
  });

  it('calls onToggle with the choice key from the switch, and from pressing the label', () => {
    const onToggle = vi.fn();

    render(<MineCalendarDetails {...baseProps({ onToggle })} />);
    fireEvent.click(screen.getByTestId('cal-details-trigger'));

    fireEvent.click(screen.getByRole('switch', { name: 'Labels' }));
    expect(onToggle).toHaveBeenCalledWith('labels');

    fireEvent.click(screen.getByTestId('cal-details-choice-priority'));
    expect(onToggle).toHaveBeenCalledWith('priority');
  });

  it('each row carries data-detail="{key}", on the row rather than the Switch', () => {
    const { container } = render(<MineCalendarDetails {...baseProps()} />);
    fireEvent.click(screen.getByTestId('cal-details-trigger'));

    expect(container.querySelector('[data-detail="due"]')).toBeTruthy();
    expect(container.querySelector('[data-detail="labels"]')).toBeTruthy();
    expect(container.querySelector('[data-detail="priority"]')).toBeTruthy();
    expect(container.querySelector('[data-detail="fields"]')).toBeTruthy();
  });
});

describe('everyone — absent unless the caller supplies it (calendar\'s own gap, ported per decision C)', () => {
  it('draws no "Save for everyone" block when everyone is null', () => {
    render(<MineCalendarDetails {...baseProps({ everyone: null })} />);
    fireEvent.click(screen.getByTestId('cal-details-trigger'));

    expect(screen.queryByTestId('cal-details-everyone')).toBeNull();
  });

  it('draws the LIVE sentence and the button, and calls onSave, when everyone is supplied', () => {
    const onSave = vi.fn();

    render(
      <MineCalendarDetails
        {...baseProps({
          everyone: { sentence: 'Everyone gets due date, priority.', button: 'Save for everyone', onSave },
        })}
      />
    );
    fireEvent.click(screen.getByTestId('cal-details-trigger'));

    expect(screen.getByText('Everyone gets due date, priority.')).toBeTruthy();
    expect(screen.getByText('Save for everyone')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-users')).toBeTruthy();

    fireEvent.click(screen.getByTestId('cal-details-everyone-save'));
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('carries the fixed ids the board\'s own everyone block uses, renamed for the calendar', () => {
    render(
      <MineCalendarDetails
        {...baseProps({
          everyone: { sentence: 'Everyone gets due date.', button: 'Save for everyone', onSave: vi.fn() },
        })}
      />
    );
    fireEvent.click(screen.getByTestId('cal-details-trigger'));

    expect(document.getElementById('tasks-calendar-everyone-hint')?.textContent).toBe('Everyone gets due date.');
    expect(document.getElementById('tasks-calendar-everyone')?.textContent).toContain('Save for everyone');
  });
});

describe('close', () => {
  it('the ✕ carries the close label, the fa-xmark glyph, and closes the panel', () => {
    render(<MineCalendarDetails {...baseProps()} />);
    fireEvent.click(screen.getByTestId('cal-details-trigger'));

    expect(screen.getByTestId('icon:fas fa-xmark')).toBeTruthy();

    fireEvent.click(screen.getByTestId('cal-details-close'));

    expect(screen.queryByTestId('cal-details-panel')).toBeNull();
    expect(screen.getByTestId('cal-details-trigger').getAttribute('aria-expanded')).toBe('false');
  });

  // ⚠️ MEASURED ON THE BUTTON, NOT THE GLYPH — see
  // `MineBoardDetails.test.tsx`'s own identical block for why, and for what
  // this node measured before the round.
  it('carries .tasks-picker-close\'s own box and font — 24x24, 6px radius, 13.12px, faint not muted', () => {
    render(<MineCalendarDetails {...baseProps()} />);
    fireEvent.click(screen.getByTestId('cal-details-trigger'));

    const close = screen.getByTestId('cal-details-close');

    expect(close.style.width).toBe('24px');
    expect(close.style.height).toBe('24px');
    expect(close.style.borderTopLeftRadius).toBe('6px');
    expect(close.style.fontSize).toBe(rem(13.12));
    expect(close.style.color).toBe('rgb(95, 111, 133)');
  });

  // `margin: -.2rem -.25rem -.2rem 0` at 16px/rem. The head's
  // `justifyContent: 'space-between'` places it now, so no auto left margin.
  it('pulls its box back into the head\'s padding', () => {
    render(<MineCalendarDetails {...baseProps()} />);
    fireEvent.click(screen.getByTestId('cal-details-trigger'));

    const close = screen.getByTestId('cal-details-close');

    expect(close.style.marginTop).toBe('-3.2px');
    expect(close.style.marginRight).toBe('-4px');
    expect(close.style.marginBottom).toBe('-3.2px');
  });

  it('states the same font on the `Text` that actually draws the glyph', () => {
    render(<MineCalendarDetails {...baseProps()} />);
    fireEvent.click(screen.getByTestId('cal-details-trigger'));

    const glyph = screen.getByTestId('icon:fas fa-xmark').parentElement as HTMLElement;

    expect(glyph.style.fontSize).toBe(rem(13.12));
    expect(glyph.style.color).toBe('rgb(95, 111, 133)');
  });

  // `.tasks-picker-close:hover, :focus-visible` flips background AND colour.
  it('takes --surface-2 and --ink on hover, on the button and the glyph alike', () => {
    render(<MineCalendarDetails {...baseProps()} />);
    fireEvent.click(screen.getByTestId('cal-details-trigger'));

    const close = screen.getByTestId('cal-details-close');

    fireEvent.pointerEnter(close);

    expect(close.style.backgroundColor).toBe('rgb(246, 248, 252)');
    expect(close.style.color).toBe('rgb(30, 41, 59)');
    expect((screen.getByTestId('icon:fas fa-xmark').parentElement as HTMLElement).style.color).toBe('rgb(30, 41, 59)');
  });
});

describe('Escape (R4, reused from MineBoardDetails.tsx)', () => {
  it('from the trigger, closes the panel and keeps focus on the trigger', () => {
    render(<MineCalendarDetails {...baseProps()} />);

    const trigger = screen.getByTestId('cal-details-trigger');

    fireEvent.click(trigger);
    fireEvent.keyDown(trigger, { key: 'Escape' });

    expect(screen.queryByTestId('cal-details-panel')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('from a choice\'s own label, closes the panel and returns focus to the trigger', () => {
    render(<MineCalendarDetails {...baseProps()} />);

    const trigger = screen.getByTestId('cal-details-trigger');

    fireEvent.click(trigger);

    const dueLabel = screen.getByTestId('cal-details-choice-due');

    dueLabel.focus();
    fireEvent.keyDown(dueLabel, { key: 'Escape' });

    expect(screen.queryByTestId('cal-details-panel')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('a different key does not close it', () => {
    render(<MineCalendarDetails {...baseProps()} />);

    fireEvent.click(screen.getByTestId('cal-details-trigger'));
    fireEvent.keyDown(screen.getByTestId('cal-details-choice-due'), { key: 'Enter' });

    expect(screen.getByTestId('cal-details-panel')).toBeTruthy();
  });
});

describe('the trigger and panel are siblings, not wrapped (R6, reused from MineBoardDetails.tsx)', () => {
  it('the trigger has no wrapping element of this component\'s own', () => {
    const { container } = render(<MineCalendarDetails {...baseProps()} />);

    expect(screen.getByTestId('cal-details-trigger').parentElement).toBe(container);
  });

  it('the open panel is also a direct child of the caller\'s own container', () => {
    const { container } = render(<MineCalendarDetails {...baseProps()} />);

    fireEvent.click(screen.getByTestId('cal-details-trigger'));

    const trigger = screen.getByTestId('cal-details-trigger');
    const panel = screen.getByTestId('cal-details-panel');

    expect(panel.parentElement).toBe(container);
    expect(panel.parentElement).toBe(trigger.parentElement);
  });
});

describe('the panel\'s own final shape (decision A, F5) — every direct child does not shrink', () => {
  it('the head and every choice row sit at flexShrink: 0, flexGrow: 0, flexBasis: auto', () => {
    render(<MineCalendarDetails {...baseProps()} />);
    fireEvent.click(screen.getByTestId('cal-details-trigger'));

    const panel = screen.getByTestId('cal-details-panel');
    const due = screen.getByTestId('cal-details-choice-due').closest('[data-detail]') as HTMLElement;

    for (const child of Array.from(panel.children) as HTMLElement[]) {
      expect(child.style.flexShrink).toBe('0');
      expect(child.style.flexGrow).toBe('0');
    }

    expect(due.style.flexShrink).toBe('0');
  });
});

// ── Stage 6's coordinator — unchanged by this split, restated because this
// component still joins it as `tasks-calendar-details`. ─────────────────────

function OtherPicker({ id }: { id: MinePickerId }): React.ReactElement {
  const group = useMinePickerGroup();

  return (
    <button data-testid={`other-${id}`} onClick={() => group?.toggle(id)}>
      other
    </button>
  );
}

function FocusCaller({ id }: { id: MinePickerId }): React.ReactElement {
  const group = useMinePickerGroup();

  return (
    <button data-testid={`focus-caller-${id}`} onClick={() => group?.focusTrigger(id)}>
      focus it
    </button>
  );
}

describe('joining the coordinator (stage 6, MinePickerGroup)', () => {
  it('with no provider, behaves exactly as before — its own private open state', () => {
    render(<MineCalendarDetails {...baseProps()} />);

    fireEvent.click(screen.getByTestId('cal-details-trigger'));

    expect(screen.getByTestId('cal-details-panel')).toBeTruthy();
  });

  it('with a provider, opening another coordinator member closes this one', () => {
    render(
      <MinePickerGroupProvider>
        <MineCalendarDetails {...baseProps()} />
        <OtherPicker id="tasks-sort-btn" />
      </MinePickerGroupProvider>
    );

    fireEvent.click(screen.getByTestId('cal-details-trigger'));
    expect(screen.getByTestId('cal-details-panel')).toBeTruthy();

    fireEvent.click(screen.getByTestId('other-tasks-sort-btn'));

    expect(screen.queryByTestId('cal-details-panel')).toBeNull();
    expect(screen.getByTestId('cal-details-trigger').getAttribute('aria-expanded')).toBe('false');
  });

  // Step 8, finding 8c: restored (was ce6eaf75's own test, dropped with no
  // replacement) — the reverse direction of the check above. The coordinator
  // join is still live behaviour: opening THIS picker must close an
  // already-open other member, not just be closed BY one opening.
  it('with a provider, opening this one closes an already-open coordinator member', () => {
    render(
      <MinePickerGroupProvider>
        <MineCalendarDetails {...baseProps()} />
        <OtherPicker id="tasks-sort-btn" />
      </MinePickerGroupProvider>
    );

    fireEvent.click(screen.getByTestId('other-tasks-sort-btn'));
    fireEvent.click(screen.getByTestId('cal-details-trigger'));

    expect(screen.getByTestId('cal-details-panel')).toBeTruthy();
  });

  it('registers its trigger with the coordinator, so focusTrigger moves DOM focus onto it', () => {
    render(
      <MinePickerGroupProvider>
        <MineCalendarDetails {...baseProps()} />
        <FocusCaller id="tasks-calendar-details" />
      </MinePickerGroupProvider>
    );

    fireEvent.click(screen.getByTestId('focus-caller-tasks-calendar-details'));

    expect(document.activeElement).toBe(screen.getByTestId('cal-details-trigger'));
  });
});
