import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  DayPriorityRow, HomeIntentions, type DayFocusData, type HomeIntentionsProps,
} from '../../../components/app/home/HomeIntentions';

const words = {
  priorityLabel: "Today's top priority", priorityEmpty: "Set today's top priority", placeholder: 'One sentence',
  unlink: 'Unlink the task', save: 'Save', close: 'Close', markComplete: 'Mark complete',
  weekLabel: 'What this week is for', weekEmpty: 'Nothing written down for this week yet.',
};
const icon = (glyph: string) => <i data-glyph={glyph} />;
const data = (over: Partial<DayFocusData['today']> = {}, titles: string[] = []): DayFocusData => ({
  today: { title: null, task: null, ...over }, week: { titles },
});

function draw(over: Partial<HomeIntentionsProps> = {}) {
  const props: HomeIntentionsProps = {
    data: data(), words, max: 160, editable: true, icon,
    onSavePriority: vi.fn().mockResolvedValue(null), onTick: vi.fn(), onOpenWeek: vi.fn(), testID: 'i', ...over,
  };

  return { props, ...render(<HomeIntentions {...props} />) };
}

const priorityText = () => screen.getByTestId('i-priority').textContent;

describe('HomeIntentions: empty and set', () => {
  it('draws both quiet prompts when nothing is written', () => {
    draw();

    expect(screen.getByText(words.priorityEmpty)).toBeTruthy();
    expect(screen.getByText(words.weekEmpty)).toBeTruthy();
  });

  it('draws the sentence under a gold flag and every title on one line each', () => {
    draw({ data: data({ title: 'Send the update' }, ['One', 'Two', 'Three']) });

    expect(screen.getByText('Send the update')).toBeTruthy();
    for (const one of ['One', 'Two', 'Three']) {
      expect(getComputedStyle(screen.getByText(one)).whiteSpace).toBe('nowrap');
    }
    const flag = document.querySelector('[data-glyph="fas fa-flag"]')!.parentElement as HTMLElement;
    const bookmark = document.querySelector('[data-glyph="fas fa-bookmark"]')!.parentElement as HTMLElement;
    expect(getComputedStyle(flag).color).not.toBe(getComputedStyle(bookmark).color);
  });

  it('starts each row’s text with its hidden label', () => {
    draw({ data: data({ title: 'Send the update' }, ['One']) });

    expect(priorityText()!.startsWith(words.priorityLabel)).toBe(true);
    expect(screen.getByTestId('i-week').textContent!.startsWith(words.weekLabel)).toBe(true);
  });

  it('draws nothing without data', () => {
    const { container } = draw({ data: null });

    expect(container.textContent).toBe('');
  });

  it('keeps every row 44px tall', () => {
    draw({ data: data({ title: 'x', task: { id: 7, done: false, canTick: true } }, ['a']) });

    expect(getComputedStyle(screen.getByTestId('i-priority')).minHeight).toBe('44px');
    expect(getComputedStyle(screen.getByTestId('i-priority-said')).minHeight).toBe('44px');
    expect(getComputedStyle(screen.getByTestId('i-priority-tick')).height).toBe('44px');
    expect(getComputedStyle(screen.getByTestId('i-week')).minHeight).toBe('44px');
  });
});

describe('HomeIntentions: editing the priority', () => {
  it('opens the field on a press, with the label, and saves the typed text on Enter', async () => {
    const { props } = draw({ data: data({ title: 'Old' }) });

    fireEvent.click(screen.getByTestId('i-priority-said'));
    const field = screen.getByPlaceholderText(words.placeholder) as HTMLInputElement;

    expect(field.value).toBe('Old');
    expect(field.maxLength).toBe(160);
    expect(screen.getByText(words.priorityLabel)).toBeTruthy();

    fireEvent.change(field, { target: { value: 'New one' } });
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });

    expect(props.onSavePriority).toHaveBeenCalledWith('New one', false);
    expect(screen.queryByPlaceholderText(words.placeholder)).toBeNull();
  });

  it('sends an empty save as an empty string', async () => {
    const { props } = draw({ data: data({ title: 'Old' }) });

    fireEvent.click(screen.getByTestId('i-priority-said'));
    fireEvent.change(screen.getByPlaceholderText(words.placeholder), { target: { value: '' } });
    await act(async () => { fireEvent.click(screen.getByTestId('i-priority-save')); });

    expect(props.onSavePriority).toHaveBeenCalledWith('', false);
  });

  it('shows the refusal and keeps the draft', async () => {
    const onSavePriority = vi.fn().mockResolvedValue('Could not save');

    draw({ onSavePriority });
    fireEvent.click(screen.getByTestId('i-priority-said'));
    fireEvent.change(screen.getByPlaceholderText(words.placeholder), { target: { value: 'Keep me' } });
    await act(async () => { fireEvent.click(screen.getByTestId('i-priority-save')); });

    expect(screen.getByText('Could not save')).toBeTruthy();
    expect((screen.getByPlaceholderText(words.placeholder) as HTMLInputElement).value).toBe('Keep me');
  });

  it('closes without saving', () => {
    const { props } = draw({ data: data({ title: 'Old' }) });

    fireEvent.click(screen.getByTestId('i-priority-said'));
    fireEvent.click(screen.getByTestId('i-priority-close'));

    expect(props.onSavePriority).not.toHaveBeenCalled();
    expect(screen.getByText('Old')).toBeTruthy();
  });

  it('offers Unlink only when linked, and saves the draft with unlink true', async () => {
    const { props, unmount } = draw({ data: data({ title: 'Plain' }) });

    fireEvent.click(screen.getByTestId('i-priority-said'));
    expect(screen.queryByText(words.unlink)).toBeNull();
    unmount();

    const linked = draw({ data: data({ title: 'Ship it', task: { id: 7, done: false, canTick: true } }) });

    fireEvent.click(screen.getByTestId('i-priority-said'));
    await act(async () => { fireEvent.click(screen.getByText(words.unlink)); });

    expect(linked.props.onSavePriority).toHaveBeenCalledWith('Ship it', true);
    expect(props.onSavePriority).not.toHaveBeenCalled();
  });

  it('offers Unlink for a link the host knows of, though the task is not drawn', () => {
    draw({ data: data({ title: 'Ship it' }), linked: true });

    fireEvent.click(screen.getByTestId('i-priority-said'));

    expect(screen.getByText(words.unlink)).toBeTruthy();
  });
});

describe('HomeIntentions: the tick', () => {
  const linked = (over: { done?: boolean; canTick?: boolean } = {}) =>
    data({ title: 'Ship it', task: { id: 7, done: false, canTick: true, ...over } });

  it('is drawn only with a task that may be ticked', () => {
    const { unmount } = draw({ data: data({ title: 'Plain' }) });
    expect(screen.queryByTestId('i-priority-tick')).toBeNull();
    unmount();

    const second = draw({ data: linked({ canTick: false }) });
    expect(screen.queryByTestId('i-priority-tick')).toBeNull();
    second.unmount();

    draw({ data: linked() });
    const tick = screen.getByTestId('i-priority-tick');
    expect(tick.getAttribute('role')).toBe('checkbox');
    expect(tick.getAttribute('aria-checked')).toBe('false');
    expect(tick.getAttribute('title')).toBe(words.markComplete);
    expect(tick.getAttribute('aria-label')).toBe(words.markComplete);
    expect(tick.hasAttribute('data-priority-tick')).toBe(true);
    expect(tick.getAttribute('data-complete')).toBe('7');
  });

  it('is checked when done and calls onTick with the opposite', () => {
    const { props } = draw({ data: linked({ done: true }) });
    const tick = screen.getByTestId('i-priority-tick');

    expect(tick.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(tick);

    expect(props.onTick).toHaveBeenCalledWith(false);
  });

  it('is not inside the sentence’s press target: each opens only its own thing', () => {
    const { props } = draw({ data: linked() });
    const tick = screen.getByTestId('i-priority-tick');
    const said = screen.getByTestId('i-priority-said');

    expect(said.contains(tick)).toBe(false);
    expect(tick.contains(said)).toBe(false);

    fireEvent.click(tick);
    expect(props.onTick).toHaveBeenCalledWith(true);
    expect(screen.queryByPlaceholderText(words.placeholder)).toBeNull();

    fireEvent.click(said);
    expect(props.onTick).toHaveBeenCalledTimes(1);
    expect(screen.getByPlaceholderText(words.placeholder)).toBeTruthy();
  });
});

describe('HomeIntentions: the week row and editable false', () => {
  it('opens the week editor on a press', () => {
    const { props } = draw({ data: data({}, ['One']) });

    fireEvent.click(screen.getByTestId('i-week'));

    expect(props.onOpenWeek).toHaveBeenCalledTimes(1);
  });

  it('draws no press and no tick when not editable', () => {
    const { props } = draw({ editable: false, data: data({ title: 'Ship it', task: { id: 7, done: false, canTick: true } }, ['One']) });

    expect(screen.queryByTestId('i-priority-tick')).toBeNull();
    fireEvent.click(screen.getByTestId('i-priority-said'));
    fireEvent.click(screen.getByTestId('i-week'));

    expect(screen.queryByPlaceholderText(words.placeholder)).toBeNull();
    expect(props.onOpenWeek).not.toHaveBeenCalled();
    expect(screen.getByTestId('i-priority-said').tagName).not.toBe('BUTTON');
  });
});

describe('DayPriorityRow alone', () => {
  it('draws no week row', () => {
    render(<DayPriorityRow data={data({ title: 'Ship it' }, ['One'])} words={words} max={160} editable icon={icon} onSavePriority={vi.fn()} testID="p" />);

    expect(screen.getByText('Ship it')).toBeTruthy();
    expect(screen.queryByText('One')).toBeNull();
    expect(screen.queryByTestId('p-week')).toBeNull();
  });
});
