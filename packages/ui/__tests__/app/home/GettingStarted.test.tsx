import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { GettingStarted, type GettingStartedShape } from '../../../components/app/home/GettingStarted';

const icon = (glyph: string) => <span data-testid={`icon:${glyph}`} />;
const data: GettingStartedShape = { title: 'Getting started', doneCount: '1 of 2', dismiss: 'Dismiss', steps: [
  { key: 'space', label: 'Create a space', done: true, href: '/spaces' },
  { key: 'task', label: 'Add a task', done: false, href: '/mine' },
] };

describe('GettingStarted', () => {
  it('ticks done steps and links the rest', () => {
    const { container } = render(<GettingStarted data={data} icon={icon} onDismiss={vi.fn()} />);
    expect(container.querySelector('[data-getting-started]')).not.toBeNull();
    expect(screen.getByText('1 of 2')).toBeTruthy();
    expect(screen.getByText('✓')).toBeTruthy();
    expect(screen.getByText('Add a task').closest('a')?.getAttribute('href')).toBe('/mine');
    expect(screen.getByText('Create a space').closest('a')).toBeNull();
  });

  it('dismisses, and opens through onOpen when given', () => {
    const onDismiss = vi.fn(); const onOpen = vi.fn();
    render(<GettingStarted data={data} icon={icon} onDismiss={onDismiss} onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onDismiss).toHaveBeenCalled();
    fireEvent.click(screen.getByText('Add a task'));
    expect(onOpen).toHaveBeenCalledWith('/mine');
  });

  it('draws the guide line, a link or an onOpen press', () => {
    const withGuide = { ...data, guide: { label: 'Read the guide', href: '/guide' } };
    const onOpen = vi.fn();
    const { unmount } = render(<GettingStarted data={withGuide} icon={icon} onDismiss={vi.fn()} />);
    expect(screen.getByText('Read the guide').closest('a')?.getAttribute('href')).toBe('/guide');
    unmount();
    render(<GettingStarted data={withGuide} icon={icon} onDismiss={vi.fn()} onOpen={onOpen} />);
    fireEvent.click(screen.getByText('Read the guide'));
    expect(onOpen).toHaveBeenCalledWith('/guide');
  });
});

describe('GettingStarted as the day sheet\'s one-line strip', () => {
  const line = 'Getting set up: 1 of 2 done.';
  const withLine = { ...data, line, guide: { label: 'Read the guide', href: '/guide' } };

  it('draws the line, a button for the first undone step and the guide link', () => {
    const { container } = render(<GettingStarted data={withLine} icon={icon} onDismiss={vi.fn()} />);

    expect(screen.getByText(line)).toBeTruthy();
    const next = container.querySelector('[data-getting-started-step]') as HTMLElement;
    expect(next.getAttribute('data-getting-started-step')).toBe('task');
    expect(next.textContent).toBe('Add a task');
    expect(next.closest('a')?.getAttribute('href') ?? next.getAttribute('href')).toBe('/mine');
    expect(screen.getByText('Read the guide').closest('a')?.getAttribute('href')).toBe('/guide');
    // the card's own heading and tick marks are not drawn in the strip
    expect(screen.queryByText('Getting started')).toBeNull();
    expect(screen.queryByText('✓')).toBeNull();
  });

  it('opens the step through onOpen when given', () => {
    const onOpen = vi.fn();
    render(<GettingStarted data={withLine} icon={icon} onDismiss={vi.fn()} onOpen={onOpen} />);

    fireEvent.click(screen.getByText('Add a task'));

    expect(onOpen).toHaveBeenCalledWith('/mine');
  });

  it('draws no step button once every step is done', () => {
    const { container } = render(<GettingStarted data={{ ...withLine, steps: data.steps.map((step) => ({ ...step, done: true })) }} icon={icon} onDismiss={vi.fn()} />);

    expect(screen.getByText(line)).toBeTruthy();
    expect(container.querySelector('[data-getting-started-step]')).toBeNull();
  });

  it('dismisses', () => {
    const onDismiss = vi.fn();
    render(<GettingStarted data={withLine} icon={icon} onDismiss={onDismiss} />);

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));

    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('draws the card, not the strip, without a line', () => {
    const { container } = render(<GettingStarted data={data} icon={icon} onDismiss={vi.fn()} />);

    expect(screen.getByText('Getting started')).toBeTruthy();
    expect(screen.getByText('1 of 2')).toBeTruthy();
    // the card has a row per step; the strip has one button for the next step
    expect(container.querySelectorAll('[data-getting-started-step]')).toHaveLength(2);
  });
});

describe('GettingStarted line: wrap protection', () => {
  // Native flex shrinks a Text in a wrapping row to its leftover width; a basis AND a min width keep the sentence readable.
  it('keeps the sentence from shrinking into a sliver beside the buttons', () => {
    render(<GettingStarted data={{ ...data, line: 'Getting set up: 1 of 2 done.' }} onDismiss={() => {}} icon={icon} />);

    const line = getComputedStyle(screen.getByText('Getting set up: 1 of 2 done.'));
    expect(line.flexBasis).toBe('200px');
    expect(line.minWidth).toBe('180px');
  });
});
