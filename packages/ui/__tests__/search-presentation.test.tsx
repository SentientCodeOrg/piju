import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { SearchPresentation } from '../components/app/search/SearchPresentation';

describe('SearchPresentation', () => {
  it('moves between prompt, empty, results and capped states', () => {
    const common = { prompt: 'Type two letters', empty: 'Nothing found', renderItem: (item: string) => <span key={item}>{item}</span> };
    const { rerender } = render(<SearchPresentation {...common} state="prompt" groups={[]} />);
    expect(screen.getByText('Type two letters')).toBeTruthy();

    rerender(<SearchPresentation {...common} state="empty" groups={[]} />);
    expect(screen.getByText('Nothing found')).toBeTruthy();

    rerender(<SearchPresentation {...common} state="results" groups={[{ key: 'tasks', label: 'Tasks', count: 2, items: ['One', 'Two'] }]} capped="More results exist" />);
    expect(screen.getByText('Tasks')).toBeTruthy();
    expect(screen.getByText('One')).toBeTruthy();
    expect(screen.getByTestId('search-capped').textContent).toBe('More results exist');
  });

  it('uses a host callback for an empty action without requiring an href', () => {
    const act = vi.fn();
    render(<SearchPresentation state="empty" prompt="Prompt" empty="No tasks" groups={[]} emptyAction={{ label: 'Change filters', onPress: act }} renderItem={() => null} />);
    fireEvent.click(screen.getByTestId('search-empty-action'));
    expect(act).toHaveBeenCalledOnce();
    expect(screen.getByTestId('search-empty-action').getAttribute('href')).toBeNull();
  });

  it('insets the group headings only when the host asks (phone)', () => {
    const groups = [{ key: 'tasks', label: 'Tasks', items: ['One'] }];
    const common = { state: 'results' as const, prompt: '', empty: '', groups, renderItem: (item: string) => <span key={item}>{item}</span> };
    const { rerender } = render(<SearchPresentation {...common} />);

    expect(screen.getByTestId('search-group-heading-tasks').style.paddingLeft).toBe('');

    rerender(<SearchPresentation {...common} headingInset={16} />);

    expect(screen.getByTestId('search-group-heading-tasks').style.paddingLeft).toBe('16px');
  });
});
