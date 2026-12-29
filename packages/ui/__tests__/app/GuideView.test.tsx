/**
 * `GuideView`: contents, the current page's sections, title, body, pager.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { GuideView, type GuideViewProps } from '../../components/app/GuideView';

function props(overrides: Partial<GuideViewProps> = {}): GuideViewProps {
  return {
    pages: [
      { key: 'index', title: 'PiJu Guide', href: '/guide' },
      { key: 'tasks', title: 'Tasks', href: '/guide/tasks' },
      { key: 'habits', title: 'Habits', href: '/guide/habits' },
    ],
    page: { key: 'tasks', title: 'Tasks', headings: [{ level: 2, id: 'due-dates', text: 'Due dates' }, { level: 3, id: 'deep', text: 'Deep' }] },
    prev: { title: 'PiJu Guide', href: '/guide' },
    next: { title: 'Habits', href: '/guide/habits' },
    labels: { title: 'PiJu Guide', contents: 'Guide', onThisPage: 'On this page', previous: 'Previous', next: 'Next', readOnWeb: 'Read on piju.app' },
    websiteUrl: 'https://piju.app/guide/tasks/',
    body: <p data-testid="body">Prose</p>,
    onNavigate: vi.fn(),
    onHeading: vi.fn(),
    onOpenWebsite: vi.fn(),
    ...overrides,
  };
}

describe('GuideView', () => {
  it('draws the title, the body node and the sections of the current page only', () => {
    render(<GuideView {...props()} />);

    expect(screen.getByTestId('guide-title').textContent).toBe('Tasks');
    expect(screen.getByTestId('body')).toBeTruthy();
    expect(screen.getByTestId('guide-heading-due-dates')).toBeTruthy();
    expect(screen.queryByTestId('guide-heading-deep')).toBeNull();
  });

  it('navigates from the contents, the pager and a section', () => {
    const p = props();
    render(<GuideView {...p} />);

    fireEvent.click(screen.getByTestId('guide-page-habits'));
    fireEvent.click(screen.getByTestId('guide-prev'));
    fireEvent.click(screen.getByTestId('guide-next'));
    fireEvent.click(screen.getByTestId('guide-heading-due-dates'));

    expect(p.onNavigate).toHaveBeenNthCalledWith(1, '/guide/habits');
    expect(p.onNavigate).toHaveBeenNthCalledWith(2, '/guide');
    expect(p.onNavigate).toHaveBeenNthCalledWith(3, '/guide/habits');
    expect(p.onHeading).toHaveBeenCalledWith('due-dates');
  });

  it('omits the missing neighbour and opens the public page', () => {
    const p = props({ next: null });
    render(<GuideView {...p} />);

    expect(screen.queryByTestId('guide-next')).toBeNull();
    fireEvent.click(screen.getByTestId('guide-web'));
    expect(p.onOpenWebsite).toHaveBeenCalledWith('https://piju.app/guide/tasks/');
  });
});
